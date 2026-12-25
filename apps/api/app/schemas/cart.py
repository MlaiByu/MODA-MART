from pydantic import BaseModel


class CartItemOut(BaseModel):
    id: int
    sku_id: int
    product_id: int
    slug: str
    name: str
    image_url: str | None
    attrs: dict
    unit_price: float
    quantity: int
    line_total: float
    store_id: int
    store_name: str
    floor: str
    available: int


class CartOut(BaseModel):
    items: list[CartItemOut]
    item_count: int
    subtotal: float


class AddCartItemRequest(BaseModel):
    sku_id: int
    quantity: int = 1


class UpdateCartItemRequest(BaseModel):
    quantity: int
