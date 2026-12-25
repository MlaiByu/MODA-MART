"""后台门店管理：查询对运营开放，写操作与删除仅管理员。

写操作统一挂一致性钩子：
- 门店索引同步（Meilisearch stores）；
- 清首页 / 类目缓存，并重算商品文档（门店名与楼层参与商品搜索与向量文本）；
- 删除时清理门店索引文档。
"""

from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.exceptions import Conflict, NotFound
from app.models import Order, Product, Store, StoreInventory, User
from app.modules.admin.deps import get_current_admin, require_admin
from app.modules.admin.schemas import AdminStoreListOut, AdminStoreOut, StoreCreate, StoreUpdate
from app.modules.ai.jobs import schedule_reindex
from app.modules.catalog.service import invalidate_cache
from app.modules.search import indexes as search_indexes
from app.modules.search import service as search_service
from app.schemas.catalog import StoreOut

router = APIRouter(prefix="/stores", tags=["admin"])

_NULLABLE_STORE_FIELDS = {"category", "tagline", "description", "logo_url", "cover_url"}


async def _store_out(db: AsyncSession, store: Store) -> AdminStoreOut:
    product_count = int(
        (
            await db.execute(select(func.count(Product.id)).where(Product.store_id == store.id))
        ).scalar_one()
    )
    return AdminStoreOut(**StoreOut.model_validate(store).model_dump(), product_count=product_count)


async def _ensure_store_unique(
    db: AsyncSession, slug: str, name: str, exclude_id: int | None = None
) -> None:
    stmt = select(Store.id).where(or_(Store.slug == slug, Store.name == name))
    if exclude_id is not None:
        stmt = stmt.where(Store.id != exclude_id)
    if (await db.execute(stmt)).first() is not None:
        raise Conflict("门店 slug 或名称已存在")


async def _refresh_store_index(db: AsyncSession) -> None:
    await search_service.sync_stores(db)
    await invalidate_cache()
    await schedule_reindex("products")


@router.get("", response_model=AdminStoreListOut, summary="门店列表（含商品数）")
async def list_stores(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminStoreListOut:
    stores = (await db.execute(select(Store).order_by(Store.floor_order, Store.name))).scalars().all()
    counts = dict(
        (await db.execute(select(Product.store_id, func.count(Product.id)).group_by(Product.store_id))).all()
    )
    return AdminStoreListOut(
        items=[
            AdminStoreOut(
                **StoreOut.model_validate(store).model_dump(),
                product_count=int(counts.get(store.id, 0)),
            )
            for store in stores
        ],
        total=len(stores),
    )


@router.post("", response_model=AdminStoreOut, status_code=201, summary="新建门店（仅管理员）")
async def create_store(
    payload: StoreCreate,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminStoreOut:
    await _ensure_store_unique(db, payload.slug, payload.name)
    store = Store(**payload.model_dump())
    db.add(store)
    await db.commit()
    await db.refresh(store)
    await _refresh_store_index(db)
    return await _store_out(db, store)


@router.patch("/{store_id}", response_model=AdminStoreOut, summary="编辑门店（仅管理员）")
async def update_store(
    store_id: int,
    payload: StoreUpdate,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminStoreOut:
    store = await db.get(Store, store_id)
    if store is None:
        raise NotFound("门店不存在")
    data = payload.model_dump(exclude_unset=True)
    if not data:
        return await _store_out(db, store)

    if data.get("slug") and data["slug"] != store.slug:
        await _ensure_store_unique(db, data["slug"], data.get("name") or store.name, exclude_id=store.id)
    elif data.get("name") and data["name"] != store.name:
        await _ensure_store_unique(db, data.get("slug") or store.slug, data["name"], exclude_id=store.id)

    for key, value in data.items():
        if value is None and key not in _NULLABLE_STORE_FIELDS:
            continue
        setattr(store, key, value)

    await db.commit()
    await db.refresh(store)
    await _refresh_store_index(db)
    return await _store_out(db, store)


@router.delete("/{store_id}", status_code=204, summary="删除门店（仅管理员；有商品 / 订单 / 库存则拒绝）")
async def delete_store(
    store_id: int,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    store = await db.get(Store, store_id)
    if store is None:
        raise NotFound("门店不存在")

    product_count = int(
        (await db.execute(select(func.count(Product.id)).where(Product.store_id == store_id))).scalar_one()
    )
    if product_count:
        raise Conflict(f"该门店下仍有 {product_count} 件商品，不能删除")
    order_count = int(
        (await db.execute(select(func.count(Order.id)).where(Order.store_id == store_id))).scalar_one()
    )
    if order_count:
        raise Conflict("该门店已有订单记录，不能删除")
    inventory_count = int(
        (
            await db.execute(
                select(func.count(StoreInventory.id)).where(StoreInventory.store_id == store_id)
            )
        ).scalar_one()
    )
    if inventory_count:
        raise Conflict("该门店仍有库存记录，不能删除")

    await db.delete(store)
    await db.commit()
    await search_service.sync_stores(db)
    await search_indexes.delete_document(search_indexes.STORES_INDEX, store_id)
    await invalidate_cache()
