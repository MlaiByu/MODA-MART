from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.modules.auth.deps import get_current_user
from app.modules.cart_order import service
from app.schemas.auth import AuthUser
from app.schemas.cart import AddCartItemRequest, CartOut, UpdateCartItemRequest
from app.schemas.order import CheckoutRequest, OrderListOut, OrderOut, RedeemRequest

cart_router = APIRouter(prefix="/cart", tags=["cart"])
router = APIRouter(prefix="/orders", tags=["orders"])


# ---------------------------------------------------------------- 购物袋


@cart_router.get("", response_model=CartOut, summary="购物袋")
async def get_bag(user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> CartOut:
    return await service.get_cart(db, user.id)


@cart_router.post("/items", response_model=CartOut, status_code=201, summary="加入购物袋")
async def add_bag_item(
    payload: AddCartItemRequest,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    return await service.add_item(db, user.id, payload.sku_id, payload.quantity)


@cart_router.patch("/items/{item_id}", response_model=CartOut, summary="修改数量")
async def update_bag_item(
    item_id: int,
    payload: UpdateCartItemRequest,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartOut:
    return await service.update_item(db, user.id, item_id, payload.quantity)


@cart_router.delete("/items/{item_id}", response_model=CartOut, summary="移除商品")
async def remove_bag_item(
    item_id: int, user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> CartOut:
    return await service.remove_item(db, user.id, item_id)


@cart_router.delete("", status_code=204, summary="清空购物袋")
async def clear_bag(user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> None:
    await service.clear_cart(db, user.id)


# ---------------------------------------------------------------- 订单


@router.post("", response_model=OrderOut, status_code=201, summary="下单（库存预占 + 15 分钟延迟关单）")
async def create_order(
    payload: CheckoutRequest,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    idempotency_key: str | None = Header(default=None, max_length=128),
) -> OrderOut:
    return await service.create_order(db, user.id, payload, idempotency_key)


@router.get("", response_model=OrderListOut, summary="我的订单")
async def list_orders(
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=20, ge=1, le=100),
) -> OrderListOut:
    return OrderListOut(items=await service.list_orders(db, user.id, limit))


@router.get("/{order_no}", response_model=OrderOut, summary="订单详情（含自提核销码）")
async def order_detail(
    order_no: str, user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> OrderOut:
    return await service.get_order(db, user.id, order_no)


@router.post("/{order_no}/pay", response_model=OrderOut, summary="模拟支付")
async def pay_order(
    order_no: str, user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> OrderOut:
    return await service.pay_order(db, user.id, order_no)


@router.post("/{order_no}/cancel", response_model=OrderOut, summary="取消未支付订单并释放库存")
async def cancel_order(
    order_no: str, user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> OrderOut:
    return await service.cancel_by_user(db, user.id, order_no)


@router.post("/{order_no}/redeem", response_model=OrderOut, summary="自提核销")
async def redeem_order(
    order_no: str,
    payload: RedeemRequest,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    return await service.redeem_order(db, user.id, order_no, payload.pickup_code)
