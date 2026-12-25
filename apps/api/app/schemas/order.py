from datetime import datetime

from pydantic import BaseModel, Field, model_validator

from app.schemas.common import ORMModel


class OrderItemIn(BaseModel):
    sku_id: int
    quantity: int = Field(default=1, ge=1, le=99)


class CheckoutRequest(BaseModel):
    # pickup（到店自提）/ delivery（配送）
    fulfillment_type: str = "pickup"
    store_id: int | None = None
    contact_name: str = Field(min_length=1, max_length=64)
    contact_phone: str = Field(min_length=5, max_length=32)
    address: dict | None = None
    # 为空时结算整个购物袋
    items: list[OrderItemIn] | None = None

    @model_validator(mode="after")
    def _check(self) -> "CheckoutRequest":
        if self.fulfillment_type not in {"pickup", "delivery"}:
            raise ValueError("fulfillment_type 只支持 pickup 或 delivery")
        if self.fulfillment_type == "delivery" and not self.address:
            raise ValueError("配送订单必须填写收货地址")
        return self


class OrderItemOut(BaseModel):
    id: int
    product_id: int
    product_name: str
    sku_attrs: dict
    unit_price: float
    quantity: int
    line_total: float
    store_id: int | None
    image_url: str | None


class OrderOut(ORMModel):
    order_no: str
    status: str
    status_label: str
    fulfillment_type: str
    fulfillment_label: str
    store_id: int | None
    store_name: str | None
    floor: str | None
    store_address_hint: str | None
    pickup_code: str | None
    contact_name: str
    contact_phone: str
    address: dict | None
    total_amount: float
    shipping_fee: float = 0.0
    item_count: int
    items: list[OrderItemOut]
    created_at: datetime
    expires_at: datetime
    paid_at: datetime | None
    cancelled_at: datetime | None
    picked_at: datetime | None


class OrderListOut(BaseModel):
    items: list[OrderOut]


class RedeemRequest(BaseModel):
    pickup_code: str = Field(min_length=6, max_length=6)


class PayResponse(BaseModel):
    order: OrderOut
    pickup_code: str | None
