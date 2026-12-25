from pydantic import BaseModel

from app.schemas.common import ORMModel


class CategoryOut(ORMModel):
    id: int
    slug: str
    name: str
    sort_order: int


class StoreOut(ORMModel):
    id: int
    slug: str
    name: str
    floor: str
    floor_order: int
    unit_code: str
    open_hours: str
    supports_pickup: bool
    category: str | None
    tagline: str | None
    description: str | None
    logo_url: str | None
    cover_url: str | None


class SkuOut(BaseModel):
    id: int
    sku_code: str
    attrs: dict
    price: float
    available: int
    is_active: bool


class ProductCard(BaseModel):
    id: int
    slug: str
    name: str
    brand: str
    price: float
    image_url: str | None
    category: str
    category_slug: str
    store_id: int
    store_name: str
    floor: str
    # in_store / same_day / delivery
    pickup_type: str
    # 展示文案：In-Store Pickup / Same-Day Pickup / Delivery
    fulfillment_label: str
    stock: int
    # 列表/搜索卡片一键加购使用的默认 SKU（第一个启用规格）
    default_sku_id: int | None = None
    is_featured: bool
    is_trending: bool
    is_exclusive: bool


class ProductDetail(ProductCard):
    description: str
    highlights: list[str]
    skus: list[SkuOut]
    store: StoreOut


class ProductListPage(BaseModel):
    items: list[ProductCard]
    total: int
    page: int
    page_size: int


class HeroImages(BaseModel):
    image_left: str
    image_right: str


class HomePage(BaseModel):
    hero: HeroImages
    categories: list[CategoryOut]
    stores: list[StoreOut]
    featured: list[ProductCard]
    trending: list[ProductCard]
