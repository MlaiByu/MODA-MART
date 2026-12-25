"""后台商品 / SKU / 门店库存管理。

写操作统一挂一致性钩子：
- 商品 / SKU 变更 -> 清首页与类目缓存，并发布商品向量与 Meilisearch 重建任务；
- 库存调整 -> 复用下单的库存锁（lock:inv:{store_id}:{sku_id}），并清首页缓存（含库存快照）。
"""

import secrets

from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.exceptions import BadRequest, Conflict, NotFound
from app.models import Category, Product, ProductSku, Store, StoreInventory, User
from app.modules.admin.deps import get_current_admin, require_admin
from app.modules.admin.schemas import (
    AdminInventoryListOut,
    AdminInventoryOut,
    AdminProductDetail,
    AdminProductListOut,
    AdminProductSummary,
    AdminSkuListUpdate,
    AdminSkuOut,
    InventoryUpdateRequest,
    ProductCreate,
    ProductStatusRequest,
    ProductUpdate,
)
from app.modules.ai.jobs import schedule_reindex
from app.modules.cart_order.service import _inventory_locks
from app.modules.catalog.service import available_stock_map, invalidate_cache
from app.modules.search import indexes as search_indexes

products_router = APIRouter(prefix="/products", tags=["admin"])
inventory_router = APIRouter(prefix="/inventories", tags=["admin"])

# 不允许通过 PATCH 置空的商品字段
_NON_NULLABLE_PRODUCT_FIELDS = {
    "slug",
    "name",
    "brand",
    "category_id",
    "description",
    "highlights",
    "price",
    "pickup_type",
    "is_featured",
    "is_trending",
    "is_exclusive",
    "is_active",
    "sort_order",
}


def _new_sku_code() -> str:
    return f"SKU-{secrets.token_hex(4).upper()}"


def _summary(product: Product, stock: int, sku_count: int) -> AdminProductSummary:
    return AdminProductSummary(
        id=product.id,
        slug=product.slug,
        name=product.name,
        brand=product.brand,
        category_id=product.category_id,
        category_name=product.category.name,
        store_id=product.store_id,
        store_name=product.store.name,
        price=float(product.price),
        image_url=product.image_url,
        pickup_type=product.pickup_type,
        is_featured=product.is_featured,
        is_trending=product.is_trending,
        is_exclusive=product.is_exclusive,
        is_active=product.is_active,
        sort_order=product.sort_order,
        sku_count=sku_count,
        stock=stock,
        created_at=product.created_at,
        updated_at=product.updated_at,
    )


async def _get_product(db: AsyncSession, product_id: int) -> Product:
    product = await db.get(Product, product_id)
    if product is None:
        raise NotFound("商品不存在")
    return product


async def _product_detail(db: AsyncSession, product_id: int) -> AdminProductDetail:
    product = (
        await db.execute(
            select(Product).where(Product.id == product_id).execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if product is None:
        raise NotFound("商品不存在")

    sku_ids = [sku.id for sku in product.skus]
    rows = (
        (
            await db.execute(
                select(StoreInventory).where(
                    StoreInventory.sku_id.in_(sku_ids), StoreInventory.store_id == product.store_id
                )
            )
        )
        .scalars()
        .all()
        if sku_ids
        else []
    )
    inventory_by_sku = {row.sku_id: row for row in rows}

    skus: list[AdminSkuOut] = []
    total_stock = 0
    for sku in product.skus:
        inventory = inventory_by_sku.get(sku.id)
        stock = inventory.stock if inventory else 0
        reserved = inventory.reserved_stock if inventory else 0
        available = max(stock - reserved, 0)
        if sku.is_active:
            total_stock += available
        skus.append(
            AdminSkuOut(
                id=sku.id,
                sku_code=sku.sku_code,
                attrs=sku.attrs or {},
                price_delta=float(sku.price_delta),
                price=float(product.price + sku.price_delta),
                is_active=sku.is_active,
                stock=stock,
                reserved_stock=reserved,
                available=available,
            )
        )

    summary = _summary(product, total_stock, len(product.skus))
    return AdminProductDetail(
        **summary.model_dump(),
        description=product.description or "",
        highlights=list(product.highlights or []),
        skus=skus,
    )


async def _check_refs(db: AsyncSession, category_id: int | None, store_id: int | None) -> None:
    if category_id is not None and await db.get(Category, category_id) is None:
        raise BadRequest("类目不存在")
    if store_id is not None and await db.get(Store, store_id) is None:
        raise BadRequest("门店不存在")


async def _ensure_slug_free(db: AsyncSession, slug: str, exclude_id: int | None = None) -> None:
    stmt = select(Product.id).where(Product.slug == slug)
    if exclude_id is not None:
        stmt = stmt.where(Product.id != exclude_id)
    if (await db.execute(stmt)).first() is not None:
        raise Conflict(f"商品 slug 已存在：{slug}")


async def _after_product_change(db: AsyncSession, product_id: int | None = None) -> None:
    """商品变更后：立即清首页 / 类目缓存，异步重算向量与 Meilisearch 文档。"""
    await invalidate_cache()
    await schedule_reindex("products", [product_id] if product_id is not None else None)


@products_router.get("", response_model=AdminProductListOut, summary="商品列表（含下架商品，支持类目 / 门店 / 上下架筛选）")
async def list_products(
    q: str | None = Query(default=None, max_length=100),
    category: str | None = Query(default=None, description="类目 slug"),
    store_id: int | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductListOut:
    conditions = []
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(Product.name.ilike(like), Product.brand.ilike(like), Product.slug.ilike(like))
        )
    if category:
        conditions.append(Category.slug == category)
    if store_id:
        conditions.append(Product.store_id == store_id)
    if is_active is not None:
        conditions.append(Product.is_active.is_(is_active))

    base = (
        select(Product)
        .join(Store, Store.id == Product.store_id)
        .join(Category, Category.id == Product.category_id)
    )
    count_stmt = (
        select(func.count(Product.id))
        .select_from(Product)
        .join(Store, Store.id == Product.store_id)
        .join(Category, Category.id == Product.category_id)
    )
    if conditions:
        base = base.where(*conditions)
        count_stmt = count_stmt.where(*conditions)

    total = int((await db.execute(count_stmt)).scalar_one())
    rows = (
        (
            await db.execute(
                base.order_by(Product.sort_order, Product.id)
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    stocks = await available_stock_map(db, [product.id for product in rows])
    items = [_summary(product, stocks.get(product.id, 0), len(product.skus)) for product in rows]
    return AdminProductListOut(items=items, total=total, page=page, page_size=page_size)


@products_router.post("", response_model=AdminProductDetail, status_code=201, summary="新建商品（含 SKU 与初始库存）")
async def create_product(
    payload: ProductCreate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductDetail:
    await _check_refs(db, payload.category_id, payload.store_id)
    await _ensure_slug_free(db, payload.slug)

    codes = [(item.sku_code or "").strip() or _new_sku_code() for item in payload.skus]
    if len(set(codes)) != len(codes):
        raise Conflict("SKU 编码重复")
    occupied = (await db.execute(select(ProductSku.sku_code).where(ProductSku.sku_code.in_(codes)))).scalars().all()
    if occupied:
        raise Conflict(f"SKU 编码已存在：{occupied[0]}")

    try:
        product = Product(
            slug=payload.slug,
            name=payload.name,
            brand=payload.brand,
            category_id=payload.category_id,
            store_id=payload.store_id,
            description=payload.description,
            highlights=list(payload.highlights),
            price=payload.price,
            image_url=payload.image_url,
            pickup_type=payload.pickup_type,
            is_featured=payload.is_featured,
            is_trending=payload.is_trending,
            is_exclusive=payload.is_exclusive,
            is_active=payload.is_active,
            sort_order=payload.sort_order,
        )
        db.add(product)
        await db.flush()
        for item, code in zip(payload.skus, codes, strict=True):
            sku = ProductSku(
                product_id=product.id,
                sku_code=code,
                attrs=item.attrs,
                price_delta=item.price_delta,
                is_active=item.is_active,
            )
            db.add(sku)
            await db.flush()
            db.add(
                StoreInventory(
                    store_id=product.store_id,
                    sku_id=sku.id,
                    stock=item.stock or 0,
                    reserved_stock=0,
                )
            )
        await db.commit()
    except Exception:
        await db.rollback()
        raise

    await _after_product_change(db, product.id)
    return await _product_detail(db, product.id)


@products_router.get("/{product_id}", response_model=AdminProductDetail, summary="商品详情（含 SKU 与门店库存）")
async def product_detail(
    product_id: int,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductDetail:
    return await _product_detail(db, product_id)


@products_router.patch("/{product_id}", response_model=AdminProductDetail, summary="编辑商品")
async def update_product(
    product_id: int,
    payload: ProductUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductDetail:
    product = await _get_product(db, product_id)
    data = payload.model_dump(exclude_unset=True)
    if not data:
        return await _product_detail(db, product.id)

    await _check_refs(db, data.get("category_id"), None)
    if data.get("slug") and data["slug"] != product.slug:
        await _ensure_slug_free(db, data["slug"], exclude_id=product.id)

    for key, value in data.items():
        if value is None and key in _NON_NULLABLE_PRODUCT_FIELDS:
            continue
        setattr(product, key, value)

    await db.commit()
    await _after_product_change(db, product.id)
    return await _product_detail(db, product.id)


@products_router.delete("/{product_id}", status_code=204, summary="删除商品（仅管理员；订单快照不受影响）")
async def delete_product(
    product_id: int,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    product = await _get_product(db, product_id)
    # SKU / 库存 / 购物车 / 向量表均有级联删除，订单行是快照不关联外键
    await db.execute(
        delete(Product).where(Product.id == product.id).execution_options(synchronize_session=False)
    )
    await db.commit()
    db.expire_all()
    await search_indexes.delete_document(search_indexes.PRODUCTS_INDEX, product_id)
    await invalidate_cache()


@products_router.post("/{product_id}/status", response_model=AdminProductDetail, summary="上架 / 下架商品")
async def set_product_status(
    product_id: int,
    payload: ProductStatusRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductDetail:
    product = await _get_product(db, product_id)
    product.is_active = payload.is_active
    await db.commit()
    await _after_product_change(db, product.id)
    return await _product_detail(db, product.id)


@products_router.put("/{product_id}/skus", response_model=AdminProductDetail, summary="保存商品 SKU 列表（未提交的旧 SKU 自动停用）")
async def replace_skus(
    product_id: int,
    payload: AdminSkuListUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminProductDetail:
    product = await _get_product(db, product_id)
    existing = {sku.id: sku for sku in product.skus}

    seen_ids: set[int] = set()
    for item in payload.skus:
        if item.id is None:
            continue
        if item.id not in existing:
            raise BadRequest("SKU 不属于该商品")
        if item.id in seen_ids:
            raise BadRequest("SKU 重复提交")
        seen_ids.add(item.id)

    codes: list[str] = []
    for item in payload.skus:
        code = (item.sku_code or "").strip()
        if not code:
            code = existing[item.id].sku_code if item.id is not None else _new_sku_code()
        codes.append(code)
    if len(set(codes)) != len(codes):
        raise Conflict("SKU 编码重复")
    occupied_rows = (
        await db.execute(select(ProductSku.id, ProductSku.sku_code).where(ProductSku.sku_code.in_(codes)))
    ).all()
    occupied = [code for sku_id, code in occupied_rows if sku_id not in seen_ids]
    if occupied:
        raise Conflict(f"SKU 编码已被占用：{occupied[0]}")

    try:
        for item, code in zip(payload.skus, codes, strict=True):
            if item.id is not None:
                sku = existing[item.id]
                sku.sku_code = code
                sku.attrs = item.attrs
                sku.price_delta = item.price_delta
                sku.is_active = item.is_active
            else:
                sku = ProductSku(
                    product_id=product.id,
                    sku_code=code,
                    attrs=item.attrs,
                    price_delta=item.price_delta,
                    is_active=item.is_active,
                )
                db.add(sku)
                await db.flush()
                db.add(
                    StoreInventory(
                        store_id=product.store_id,
                        sku_id=sku.id,
                        stock=item.stock or 0,
                        reserved_stock=0,
                    )
                )
        for sku_id, sku in existing.items():
            if sku_id not in seen_ids:
                sku.is_active = False
        await db.commit()
    except Exception:
        await db.rollback()
        raise

    await _after_product_change(db, product.id)
    return await _product_detail(db, product.id)


# ---------------------------------------------------------------- 门店库存


def _inventory_out(
    inventory: StoreInventory, sku: ProductSku, product: Product, store: Store
) -> AdminInventoryOut:
    return AdminInventoryOut(
        store_id=store.id,
        store_name=store.name,
        sku_id=sku.id,
        sku_code=sku.sku_code,
        product_id=product.id,
        product_name=product.name,
        brand=product.brand,
        attrs=sku.attrs or {},
        stock=inventory.stock,
        reserved_stock=inventory.reserved_stock,
        available=inventory.available,
        sku_active=sku.is_active,
        product_active=product.is_active,
    )


def _inventory_joins():
    return (
        select(StoreInventory, ProductSku, Product, Store)
        .join(ProductSku, ProductSku.id == StoreInventory.sku_id)
        .join(Product, Product.id == ProductSku.product_id)
        .join(Store, Store.id == StoreInventory.store_id)
    )


@inventory_router.get("", response_model=AdminInventoryListOut, summary="门店库存列表（门店 / 关键词 / 低库存筛选）")
async def list_inventories(
    store_id: int | None = Query(default=None),
    q: str | None = Query(default=None, max_length=100),
    low_stock: bool = Query(default=False),
    threshold: int = Query(default=5, ge=0, le=9999),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminInventoryListOut:
    conditions = []
    if store_id:
        conditions.append(StoreInventory.store_id == store_id)
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                Product.name.ilike(like),
                Product.brand.ilike(like),
                ProductSku.sku_code.ilike(like),
            )
        )
    if low_stock:
        conditions.append(StoreInventory.stock - StoreInventory.reserved_stock <= threshold)

    base = _inventory_joins()
    count_stmt = (
        select(func.count(StoreInventory.id))
        .select_from(StoreInventory)
        .join(ProductSku, ProductSku.id == StoreInventory.sku_id)
        .join(Product, Product.id == ProductSku.product_id)
        .join(Store, Store.id == StoreInventory.store_id)
    )
    if conditions:
        base = base.where(*conditions)
        count_stmt = count_stmt.where(*conditions)

    total = int((await db.execute(count_stmt)).scalar_one())
    rows = (
        await db.execute(
            base.order_by(StoreInventory.stock - StoreInventory.reserved_stock, StoreInventory.id)
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return AdminInventoryListOut(
        items=[_inventory_out(*row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@inventory_router.patch("/{store_id}/{sku_id}", response_model=AdminInventoryOut, summary="调整门店在库数（带库存锁，不得低于预占数）")
async def update_inventory(
    store_id: int,
    sku_id: int,
    payload: InventoryUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminInventoryOut:
    async with _inventory_locks([(store_id, sku_id)]):
        inventory = (
            await db.execute(
                select(StoreInventory)
                .where(StoreInventory.store_id == store_id, StoreInventory.sku_id == sku_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if inventory is None:
            raise NotFound("库存记录不存在")
        reserved_stock = inventory.reserved_stock
        if payload.stock < reserved_stock:
            await db.rollback()
            raise Conflict(f"在库数不能低于预占数 {reserved_stock}")
        inventory.stock = payload.stock
        await db.commit()

    await invalidate_cache()
    row = (
        await db.execute(
            _inventory_joins().where(
                StoreInventory.store_id == store_id, StoreInventory.sku_id == sku_id
            )
        )
    ).one()
    return _inventory_out(*row)
