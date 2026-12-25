"""运营后台接口 DTO。"""

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.catalog import StoreOut
from app.schemas.common import ORMModel
from app.schemas.order import OrderOut

PickupType = Literal["in_store", "same_day", "delivery"]
TicketStatus = Literal["open", "in_progress", "resolved"]


# ---------------------------------------------------------------- 工作台


class LowStockItem(BaseModel):
    store_id: int
    store_name: str
    sku_id: int
    sku_code: str
    product_id: int
    product_name: str
    attrs: dict
    stock: int
    reserved_stock: int
    available: int


class DashboardOut(BaseModel):
    orders_today: int
    revenue_today: float
    total_orders: int
    total_revenue: float
    pending_pickup: int
    pending_delivery: int
    open_tickets: int
    active_products: int
    total_products: int
    low_stock_count: int
    low_stock_items: list[LowStockItem]
    recent_orders: list[OrderOut]


# ---------------------------------------------------------------- 商品 / SKU


class AdminSkuIn(BaseModel):
    id: int | None = None
    sku_code: str | None = Field(default=None, max_length=64)
    attrs: dict = Field(default_factory=dict)
    price_delta: Decimal = Field(default=Decimal("0"), max_digits=10, decimal_places=2)
    is_active: bool = True
    # 仅新建 SKU 时作为该门店的初始在库数；编辑已有 SKU 时忽略
    stock: int | None = Field(default=None, ge=0)


class AdminSkuListUpdate(BaseModel):
    skus: list[AdminSkuIn] = Field(min_length=1)


class AdminSkuOut(BaseModel):
    id: int
    sku_code: str
    attrs: dict
    price_delta: float
    price: float
    is_active: bool
    stock: int
    reserved_stock: int
    available: int


class AdminProductSummary(BaseModel):
    id: int
    slug: str
    name: str
    brand: str
    category_id: int
    category_name: str
    store_id: int
    store_name: str
    price: float
    image_url: str | None
    pickup_type: str
    is_featured: bool
    is_trending: bool
    is_exclusive: bool
    is_active: bool
    sort_order: int
    sku_count: int
    stock: int
    created_at: datetime
    updated_at: datetime


class AdminProductDetail(AdminProductSummary):
    description: str
    highlights: list[str]
    skus: list[AdminSkuOut]


class AdminProductListOut(BaseModel):
    items: list[AdminProductSummary]
    total: int
    page: int
    page_size: int


class ProductCreate(BaseModel):
    slug: str = Field(min_length=1, max_length=160)
    name: str = Field(min_length=1, max_length=160)
    brand: str = Field(min_length=1, max_length=64)
    category_id: int
    store_id: int
    description: str = ""
    highlights: list[str] = Field(default_factory=list)
    price: Decimal = Field(gt=0, max_digits=10, decimal_places=2)
    image_url: str | None = Field(default=None, max_length=512)
    pickup_type: PickupType = "in_store"
    is_featured: bool = False
    is_trending: bool = False
    is_exclusive: bool = False
    is_active: bool = True
    sort_order: int = 0
    skus: list[AdminSkuIn] = Field(min_length=1)


class ProductUpdate(BaseModel):
    slug: str | None = Field(default=None, min_length=1, max_length=160)
    name: str | None = Field(default=None, min_length=1, max_length=160)
    brand: str | None = Field(default=None, min_length=1, max_length=64)
    category_id: int | None = None
    description: str | None = None
    highlights: list[str] | None = None
    price: Decimal | None = Field(default=None, gt=0, max_digits=10, decimal_places=2)
    image_url: str | None = Field(default=None, max_length=512)
    pickup_type: PickupType | None = None
    is_featured: bool | None = None
    is_trending: bool | None = None
    is_exclusive: bool | None = None
    is_active: bool | None = None
    sort_order: int | None = None


class ProductStatusRequest(BaseModel):
    is_active: bool


# ---------------------------------------------------------------- 库存


class AdminInventoryOut(BaseModel):
    store_id: int
    store_name: str
    sku_id: int
    sku_code: str
    product_id: int
    product_name: str
    brand: str
    attrs: dict
    stock: int
    reserved_stock: int
    available: int
    sku_active: bool
    product_active: bool


class AdminInventoryListOut(BaseModel):
    items: list[AdminInventoryOut]
    total: int
    page: int
    page_size: int


class InventoryUpdateRequest(BaseModel):
    stock: int = Field(ge=0)


# ---------------------------------------------------------------- 订单


class AdminOrderListOut(BaseModel):
    items: list[OrderOut]
    total: int
    page: int
    page_size: int


class OrderCompleteRequest(BaseModel):
    pickup_code: str | None = Field(default=None, max_length=16)


# ---------------------------------------------------------------- 门店


class StoreCreate(BaseModel):
    slug: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=64)
    floor: str = Field(min_length=1, max_length=32)
    floor_order: int = 0
    unit_code: str = Field(min_length=1, max_length=32)
    open_hours: str = Field(min_length=1, max_length=64)
    supports_pickup: bool = True
    category: str | None = Field(default=None, max_length=32)
    tagline: str | None = Field(default=None, max_length=255)
    description: str | None = None
    logo_url: str | None = Field(default=None, max_length=512)
    cover_url: str | None = Field(default=None, max_length=512)


class StoreUpdate(BaseModel):
    slug: str | None = Field(default=None, min_length=1, max_length=64)
    name: str | None = Field(default=None, min_length=1, max_length=64)
    floor: str | None = Field(default=None, min_length=1, max_length=32)
    floor_order: int | None = None
    unit_code: str | None = Field(default=None, min_length=1, max_length=32)
    open_hours: str | None = Field(default=None, min_length=1, max_length=64)
    supports_pickup: bool | None = None
    category: str | None = Field(default=None, max_length=32)
    tagline: str | None = Field(default=None, max_length=255)
    description: str | None = None
    logo_url: str | None = Field(default=None, max_length=512)
    cover_url: str | None = Field(default=None, max_length=512)


class AdminStoreOut(StoreOut):
    product_count: int = 0


class AdminStoreListOut(BaseModel):
    items: list[AdminStoreOut]
    total: int


# ---------------------------------------------------------------- 知识库 / 工单


class AdminKnowledgeOut(ORMModel):
    id: int
    title: str
    category: str
    content: str
    keywords: str
    updated_at: datetime


class AdminKnowledgeListOut(BaseModel):
    items: list[AdminKnowledgeOut]
    total: int
    page: int
    page_size: int


class KnowledgeCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    category: str = Field(min_length=1, max_length=32)
    content: str = Field(min_length=1)
    keywords: str = ""


class KnowledgeUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    category: str | None = Field(default=None, min_length=1, max_length=32)
    content: str | None = Field(default=None, min_length=1)
    keywords: str | None = None


class AdminTicketOut(ORMModel):
    id: int
    ticket_no: str
    user_id: int | None
    session_id: str | None
    issue_summary: str
    contact_info: str | None
    status: str
    created_at: datetime


class AdminTicketListOut(BaseModel):
    items: list[AdminTicketOut]
    total: int
    page: int
    page_size: int


class TicketUpdateRequest(BaseModel):
    status: TicketStatus
