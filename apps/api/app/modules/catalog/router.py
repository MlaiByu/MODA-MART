from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.exceptions import NotFound
from app.modules.catalog import service
from app.schemas.catalog import CategoryOut, HomePage, ProductDetail, ProductListPage, StoreOut

router = APIRouter(tags=["catalog"])


@router.get("/home", response_model=HomePage, summary="首页（类目 + 门店 + 精选 + 热门，Redis 缓存 300s）")
async def home(db: AsyncSession = Depends(get_db)) -> HomePage:
    return await service.home(db)


@router.get("/categories", response_model=list[CategoryOut], summary="类目列表")
async def categories(db: AsyncSession = Depends(get_db)) -> list[CategoryOut]:
    return await service.list_categories(db)


@router.get("/stores", response_model=list[StoreOut], summary="门店列表（可按楼层过滤）")
async def stores(floor: str | None = Query(default=None), db: AsyncSession = Depends(get_db)) -> list[StoreOut]:
    return await service.list_stores(db, floor)


@router.get("/stores/{slug}", response_model=StoreOut, summary="门店详情")
async def store_detail(slug: str, db: AsyncSession = Depends(get_db)) -> StoreOut:
    store = await service.get_store(db, slug)
    if store is None:
        raise NotFound("门店不存在")
    return StoreOut.model_validate(store)


@router.get("/products", response_model=ProductListPage, summary="商品列表（类目 / 筛选 / 排序 / 关键词）")
async def products(
    category: str | None = Query(default=None, description="类目 slug，如 women"),
    filter: str | None = Query(default=None, description="featured | pickup | trending | exclusive"),  # noqa: A002
    sort: str = Query(default="featured", description="featured | price_asc | price_desc | newest"),
    q: str | None = Query(default=None, max_length=100),
    store_id: int | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=48),
    db: AsyncSession = Depends(get_db),
) -> ProductListPage:
    if filter and filter not in service.PRODUCT_FILTERS:
        raise NotFound("不支持的筛选条件")
    if sort not in service.PRODUCT_SORTS:
        raise NotFound("不支持的排序方式")
    items, total = await service.list_products(
        db, category=category, filter=filter, sort=sort, q=q, store_id=store_id, page=page, page_size=page_size
    )
    return ProductListPage(items=items, total=total, page=page, page_size=page_size)


@router.get("/products/{slug}", response_model=ProductDetail, summary="商品详情（SKU 与门店实时库存）")
async def product_detail(slug: str, db: AsyncSession = Depends(get_db)) -> ProductDetail:
    detail = await service.get_product(db, slug)
    if detail is None:
        raise NotFound("商品不存在或已下架")
    return detail
