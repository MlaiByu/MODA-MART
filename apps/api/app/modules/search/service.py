"""统一搜索接口：Meilisearch 毫秒级容错搜索，故障时降级为数据库模糊查询。

同一套 keyword_* 方法也是 AI 导购 Agent 的关键词检索工具。
"""

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Product, Store
from app.modules.catalog import service as catalog_service
from app.modules.search import indexes
from app.schemas.catalog import ProductCard, StoreOut
from app.schemas.search import SearchResponse

SEARCHABLE_PRODUCT_FIELDS = (Product.name, Product.brand, Product.description)


def product_document(product: Product) -> dict:
    return {
        "id": product.id,
        "slug": product.slug,
        "name": product.name,
        "brand": product.brand,
        "description": (product.description or "")[:500],
        "category": product.category.slug,
        "category_name": product.category.name,
        "store_id": product.store_id,
        "store_name": product.store.name,
        "floor": product.store.floor,
        "price": float(product.price),
        "pickup_type": product.pickup_type,
        "fulfillment_type": product.pickup_type,
        "image_url": product.image_url,
        "is_featured": product.is_featured,
        "is_trending": product.is_trending,
        "is_exclusive": product.is_exclusive,
        "is_active": product.is_active,
        "created_at": int(product.created_at.timestamp()),
    }


def store_document(store: Store) -> dict:
    return {
        "id": store.id,
        "slug": store.slug,
        "name": store.name,
        "category": store.category or "",
        "tagline": store.tagline or "",
        "floor": store.floor,
        "floor_order": store.floor_order,
        "unit_code": store.unit_code,
        "open_hours": store.open_hours,
        "supports_pickup": store.supports_pickup,
    }


async def product_documents(db: AsyncSession) -> list[dict]:
    rows = (await db.execute(select(Product))).scalars().all()
    return [product_document(product) for product in rows]


async def store_documents(db: AsyncSession) -> list[dict]:
    rows = (await db.execute(select(Store))).scalars().all()
    return [store_document(store) for store in rows]


async def sync_products(db: AsyncSession) -> bool:
    return await indexes.replace_documents(indexes.PRODUCTS_INDEX, await product_documents(db))


async def sync_stores(db: AsyncSession) -> bool:
    return await indexes.replace_documents(indexes.STORES_INDEX, await store_documents(db))


async def sync_all(db: AsyncSession) -> bool:
    """商品与门店索引全量同步（seed 与 Worker 的 catalog.reindex 任务共用）。"""
    ok_stores = await sync_stores(db)
    ok_products = await sync_products(db)
    return ok_products and ok_stores


# ---------------------------------------------------------------- 关键词检索（供搜索接口与 AI 工具共用）


async def keyword_product_hits(query: str, limit: int = 20) -> list[dict]:
    try:
        # 只召回已上架商品（下架商品由后台 is_active=false 标记）
        return await indexes.raw_search(
            indexes.PRODUCTS_INDEX, query, limit, filter="is_active = true"
        )
    except Exception:  # noqa: BLE001
        return []


async def keyword_store_hits(query: str, limit: int = 10) -> list[dict]:
    try:
        return await indexes.raw_search(indexes.STORES_INDEX, query, limit)
    except Exception:  # noqa: BLE001
        return []


async def _fallback_products(db: AsyncSession, query: str, limit: int) -> list[Product]:
    like = f"%{query}%"
    stmt = (
        select(Product)
        .where(Product.is_active.is_(True), or_(*[field.ilike(like) for field in SEARCHABLE_PRODUCT_FIELDS]))
        .order_by(Product.sort_order, Product.id)
        .limit(limit)
    )
    return list((await db.execute(stmt)).scalars().all())


async def _fallback_stores(db: AsyncSession, query: str, limit: int) -> list[Store]:
    like = f"%{query}%"
    stmt = select(Store).where(or_(Store.name.ilike(like), Store.category.ilike(like))).limit(limit)
    return list((await db.execute(stmt)).scalars().all())


async def _load_products_in_order(db: AsyncSession, ids: list[int]) -> list[Product]:
    if not ids:
        return []
    rows = (await db.execute(select(Product).where(Product.id.in_(ids)))).scalars().all()
    by_id = {product.id: product for product in rows}
    return [by_id[product_id] for product_id in ids if product_id in by_id]


async def search(db: AsyncSession, query: str, limit: int = 6) -> SearchResponse:
    query = query.strip()
    if not query:
        return SearchResponse(query=query, products=[], stores=[], engine="meilisearch")

    product_hits = await keyword_product_hits(query, limit)
    store_hits = await keyword_store_hits(query, max(limit // 2, 3))
    if not product_hits and not store_hits:
        # Meilisearch 不可用（或确实无结果）：用数据库兜底，保证搜索框可用
        products = await _fallback_products(db, query, limit)
        stores = await _fallback_stores(db, query, max(limit // 2, 3))
        engine = "postgres"
    else:
        product_ids = [int(hit["id"]) for hit in product_hits if "id" in hit]
        store_ids = [int(hit["id"]) for hit in store_hits if "id" in hit]
        products = await _load_products_in_order(db, product_ids)
        stores = list((await db.execute(select(Store).where(Store.id.in_(store_ids)))).scalars().all()) if store_ids else []
        by_id = {store.id: store for store in stores}
        stores = [by_id[sid] for sid in store_ids if sid in by_id]
        engine = "meilisearch"

    cards: list[ProductCard] = await catalog_service.cards_for(db, products)
    return SearchResponse(
        query=query,
        products=cards,
        stores=[StoreOut.model_validate(store) for store in stores],
        engine=engine,
    )
