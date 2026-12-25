"""后台订单管理：检索、详情、取消未支付、完成自提核销 / 配送送达。"""

from datetime import UTC, date, datetime, time, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.exceptions import BadRequest, Conflict, NotFound
from app.models import Order, User
from app.modules.admin.deps import get_current_admin
from app.modules.admin.schemas import AdminOrderListOut, OrderCompleteRequest
from app.modules.cart_order import service as cart_service
from app.schemas.order import OrderOut

router = APIRouter(prefix="/orders", tags=["admin"])

STATUS_PATTERN = "^(pending_payment|paid|picked_up|cancelled)$"
FULFILLMENT_PATTERN = "^(pickup|delivery)$"


async def _find_order(db: AsyncSession, order_no: str) -> Order:
    order = (await db.execute(select(Order).where(Order.order_no == order_no))).scalar_one_or_none()
    if order is None:
        raise NotFound("订单不存在")
    return order


async def _reload_order(db: AsyncSession, order_id: int) -> Order:
    stmt = select(Order).where(Order.id == order_id).execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one()


@router.get("", response_model=AdminOrderListOut, summary="订单列表（状态 / 履约 / 门店 / 日期 / 关键词）")
async def list_orders(
    status: str | None = Query(default=None, pattern=STATUS_PATTERN),
    fulfillment_type: str | None = Query(default=None, pattern=FULFILLMENT_PATTERN),
    store_id: int | None = Query(default=None),
    q: str | None = Query(default=None, max_length=64),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminOrderListOut:
    conditions = []
    if status:
        conditions.append(Order.status == status)
    if fulfillment_type:
        conditions.append(Order.fulfillment_type == fulfillment_type)
    if store_id:
        conditions.append(Order.store_id == store_id)
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                Order.order_no.ilike(like),
                Order.contact_name.ilike(like),
                Order.contact_phone.ilike(like),
            )
        )
    if date_from:
        conditions.append(Order.created_at >= datetime.combine(date_from, time.min, tzinfo=UTC))
    if date_to:
        conditions.append(
            Order.created_at < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=UTC)
        )

    count_stmt = select(func.count(Order.id))
    base = select(Order)
    if conditions:
        count_stmt = count_stmt.where(*conditions)
        base = base.where(*conditions)
    total = int((await db.execute(count_stmt)).scalar_one())
    rows = (
        (
            await db.execute(
                base.order_by(Order.id.desc()).offset((page - 1) * page_size).limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return AdminOrderListOut(
        items=[cart_service.to_out(order) for order in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get("/{order_no}", response_model=OrderOut, summary="订单详情")
async def order_detail(
    order_no: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    return cart_service.to_out(await _find_order(db, order_no))


@router.post("/{order_no}/cancel", response_model=OrderOut, summary="取消待支付订单并释放预占库存")
async def cancel_order(
    order_no: str,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    order = await _find_order(db, order_no)
    if order.status != cart_service.STATUS_PENDING:
        raise Conflict("仅待支付订单可以取消")
    result = await cart_service.cancel_expired_order(db, order.id)
    if result != "cancelled":
        raise Conflict("当前状态不支持取消")
    return cart_service.to_out(await _reload_order(db, order.id))


@router.post("/{order_no}/complete", response_model=OrderOut, summary="完成订单：自提核销（校验核销码）或配送送达")
async def complete_order(
    order_no: str,
    payload: OrderCompleteRequest | None = None,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> OrderOut:
    order = await _find_order(db, order_no)
    if order.status != cart_service.STATUS_PAID:
        raise Conflict("仅已支付订单可完成")

    conditions = [Order.id == order.id, Order.status == cart_service.STATUS_PAID]
    if order.fulfillment_type == "pickup":
        code = ((payload.pickup_code if payload else None) or "").strip()
        if not code:
            raise BadRequest("自提订单需提供自提核销码")
        conditions.append(Order.pickup_code == code)

    try:
        changed = (
            await db.execute(
                update(Order)
                .where(*conditions)
                .values(status=cart_service.STATUS_PICKED_UP, picked_at=datetime.now(UTC))
            )
        ).rowcount
        if not changed:
            raise Conflict("核销码不正确或订单状态已变化")
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    return cart_service.to_out(await _reload_order(db, order.id))
