"""类目、门店、商品 SPU/SKU 与门店实时库存的读取。

首页与类目走 Redis 缓存（TTL 300s），商品/门店数据变更时调用 invalidate_cache 主动删除。
"""

from collections.abc import Sequence

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import redis as redis_store
from app.core import storage
from app.models import Category, Product, ProductSku, Store, StoreInventory
from app.schemas.catalog import (
    CategoryOut,
    HeroImages,
    HomePage,
    ProductCard,
    ProductDetail,
    SkuOut,
    StoreOut,
)

FULFILLMENT_LABELS = {"in_store": "In-Store Pickup", "same_day": "Same-Day Pickup", "delivery": "Delivery"}

HOME_CACHE_KEY = redis_store.cache_key("home")
CATEGORIES_CACHE_KEY = redis_store.cache_key("categories")

PRODUCT_FILTERS = ("featured", "pickup", "trending", "exclusive")
PRODUCT_SORTS = ("featured", "price_asc", "price_desc", "newest")


async def invalidate_cache() -> None:
    await redis_store.cache_delete(HOME_CACHE_KEY, CATEGORIES_CACHE_KEY)


def product_content_text(product: Product) -> str:
    """写入 ProductEmbedding.content_text 的文本：商品名 + 品牌 + 类目 + 卖点 + 楼层描述。"""
    highlights = "、".join(product.highlights or [])
    return (
        f"商品名：{product.name}。品牌：{product.brand}。类目：{product.category.name}。"
        f"卖点：{highlights or '暂无'}。所在位置：{product.store.floor} · {product.store.name}。"
        f"简介：{product.description}"
    )


def to_card(product: Product, stock: int) -> ProductCard:
    return ProductCard(
        id=product.id,
        slug=product.slug,
        name=product.name,
        brand=product.brand,
        price=float(product.price),
        image_url=product.image_url,
        category=product.category.name,
        category_slug=product.category.slug,
        store_id=product.store_id,
        store_name=product.store.name,
        floor=product.store.floor,
        pickup_type=product.pickup_type,
        fulfillment_label=FULFILLMENT_LABELS.get(product.pickup_type, product.pickup_type),
        stock=stock,
        default_sku_id=next((sku.id for sku in product.skus if sku.is_active), None),
        is_featured=product.is_featured,
        is_trending=product.is_trending,
        is_exclusive=product.is_exclusive,
    )


async def available_stock_map(db: AsyncSession, product_ids: Sequence[int]) -> dict[int, int]:
    """每个商品在各门店的实时可售库存之和（stock - reserved_stock）。"""
    ids = list(product_ids)
    if not ids:
        return {}
    stmt = (
        select(
            ProductSku.product_id,
            func.coalesce(func.sum(StoreInventory.stock - StoreInventory.reserved_stock), 0),
        )
        .join(StoreInventory, StoreInventory.sku_id == ProductSku.id)
        .where(ProductSku.product_id.in_(ids), ProductSku.is_active.is_(True))
        .group_by(ProductSku.product_id)
    )
    return {product_id: int(total) for product_id, total in (await db.execute(stmt)).all()}


async def cards_for(db: AsyncSession, products: Sequence[Product]) -> list[ProductCard]:
    stocks = await available_stock_map(db, [p.id for p in products])
    return [to_card(p, stocks.get(p.id, 0)) for p in products]


async def list_categories(db: AsyncSession) -> list[CategoryOut]:
    cached = await redis_store.cache_get(CATEGORIES_CACHE_KEY)
    if cached:
        return [CategoryOut.model_validate(item) for item in cached]
    rows = (await db.execute(select(Category).order_by(Category.sort_order, Category.id))).scalars().all()
    out = [CategoryOut.model_validate(row) for row in rows]
    await redis_store.cache_set(CATEGORIES_CACHE_KEY, [item.model_dump(mode="json") for item in out])
    return out


async def list_stores(db: AsyncSession, floor: str | None = None) -> list[StoreOut]:
    stmt = select(Store).order_by(Store.floor_order, Store.name)
    if floor:
        stmt = stmt.where(Store.floor.ilike(f"%{floor}%"))
    rows = (await db.execute(stmt)).scalars().all()
    return [StoreOut.model_validate(row) for row in rows]


async def get_store(db: AsyncSession, slug: str) -> Store | None:
    stmt = select(Store).where(Store.slug == slug)
    return (await db.execute(stmt)).scalar_one_or_none()


async def list_products(
    db: AsyncSession,
    *,
    category: str | None = None,
    filter: str | None = None,  # noqa: A002
    sort: str = "featured",
    q: str | None = None,
    store_id: int | None = None,
    page: int = 1,
    page_size: int = 12,
) -> tuple[list[ProductCard], int]:
    conditions = [Product.is_active.is_(True)]
    if category:
        conditions.append(Category.slug == category)
    if store_id:
        conditions.append(Product.store_id == store_id)
    if filter == "featured":
        conditions.append(Product.is_featured.is_(True))
    elif filter == "trending":
        conditions.append(Product.is_trending.is_(True))
    elif filter == "exclusive":
        conditions.append(Product.is_exclusive.is_(True))
    elif filter == "pickup":
        # 有任一门店存在可售库存且该门店支持自提
        conditions.append(
            select(ProductSku.id)
            .join(StoreInventory, StoreInventory.sku_id == ProductSku.id)
            .join(Store, Store.id == StoreInventory.store_id)
            .where(
                ProductSku.product_id == Product.id,
                ProductSku.is_active.is_(True),
                Store.supports_pickup.is_(True),
                StoreInventory.stock - StoreInventory.reserved_stock > 0,
            )
            .exists()
        )
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(Product.name.ilike(like), Product.brand.ilike(like), Product.description.ilike(like))
        )

    base = select(Product, Store).join(Store, Store.id == Product.store_id).join(Category, Category.id == Product.category_id)
    count_stmt = select(func.count(Product.id)).join(Store, Store.id == Product.store_id).join(
        Category, Category.id == Product.category_id
    )
    if conditions:
        base = base.where(*conditions)
        count_stmt = count_stmt.where(*conditions)

    if sort == "price_asc":
        base = base.order_by(Product.price, Product.id)
    elif sort == "price_desc":
        base = base.order_by(Product.price.desc(), Product.id)
    elif sort == "newest":
        base = base.order_by(Product.created_at.desc(), Product.id)
    else:
        base = base.order_by(Product.sort_order, Product.id)

    total = int((await db.execute(count_stmt)).scalar_one())
    page = max(page, 1)
    rows = (await db.execute(base.offset((page - 1) * page_size).limit(page_size))).scalars().all()
    products = list(rows)
    stocks = await available_stock_map(db, [p.id for p in products])
    return [to_card(p, stocks.get(p.id, 0)) for p in products], total


async def get_product(db: AsyncSession, slug: str) -> ProductDetail | None:
    product = (await db.execute(select(Product).where(Product.slug == slug))).scalar_one_or_none()
    if product is None or not product.is_active:
        return None
    sku_ids = [sku.id for sku in product.skus]
    rows = (
        (await db.execute(select(StoreInventory).where(StoreInventory.sku_id.in_(sku_ids)))).scalars().all()
        if sku_ids
        else []
    )
    available: dict[int, int] = {}
    for row in rows:
        available[row.sku_id] = available.get(row.sku_id, 0) + row.available
    skus = [
        SkuOut(
            id=sku.id,
            sku_code=sku.sku_code,
            attrs=sku.attrs or {},
            price=float(product.price + sku.price_delta),
            available=available.get(sku.id, 0),
            is_active=sku.is_active,
        )
        for sku in product.skus
    ]
    card = to_card(product, sum(available.values()))
    return ProductDetail(
        **card.model_dump(),
        description=product.description or "",
        highlights=list(product.highlights or []),
        skus=skus,
        store=StoreOut.model_validate(product.store),
    )


async def home(db: AsyncSession) -> HomePage:
    cached = await redis_store.cache_get(HOME_CACHE_KEY)
    if cached:
        return HomePage.model_validate(cached)
    categories = await list_categories(db)
    stores = await list_stores(db)
    featured, _ = await list_products(db, filter="featured", page_size=8)
    trending, _ = await list_products(db, filter="trending", page_size=4)
    hero = HeroImages(
        image_left=await storage.seed_asset_url("hero/hero-mall-atrium.jpg"),
        image_right=await storage.seed_asset_url("hero/hero-trench-look.jpg"),
    )
    out = HomePage(hero=hero, categories=categories, stores=stores, featured=featured, trending=trending)
    await redis_store.cache_set(HOME_CACHE_KEY, out.model_dump(mode="json"))
    return out
