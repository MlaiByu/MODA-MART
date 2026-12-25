"""购物袋与订单：下单事务、库存预占（Redis 锁 + 行锁）、模拟支付、自提核销。"""

import asyncio
import logging
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import redis as redis_store
from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.core.exceptions import BadRequest, Conflict, NotFound
from app.core.messaging import QUEUE_DELAYED, ROUTING_PICKUP_CODE, bus
from app.models import CartItem, Order, OrderItem, Product, ProductSku, StoreInventory
from app.schemas.cart import CartItemOut, CartOut
from app.schemas.order import CheckoutRequest, OrderItemOut, OrderOut

logger = logging.getLogger("moda.orders")

STATUS_PENDING = "pending_payment"
STATUS_PAID = "paid"
STATUS_PICKED_UP = "picked_up"
STATUS_CANCELLED = "cancelled"

STATUS_LABELS = {
    STATUS_PENDING: "待支付",
    STATUS_PAID: "待取货",
    STATUS_PICKED_UP: "已完成",
    STATUS_CANCELLED: "已取消",
}
FULFILLMENT_LABELS = {"pickup": "In-Store Pickup", "delivery": "Delivery"}


def inventory_lock_key(store_id: int, sku_id: int) -> str:
    return f"lock:inv:{store_id}:{sku_id}"


def new_order_no() -> str:
    return f"MM{datetime.now(UTC):%y%m%d}{secrets.token_hex(3).upper()}"


# ---------------------------------------------------------------- 购物袋


async def _cart_lines(db: AsyncSession, user_id: int) -> list[CartItemOut]:
    stmt = (
        select(CartItem, ProductSku, Product)
        .join(ProductSku, ProductSku.id == CartItem.sku_id)
        .join(Product, Product.id == ProductSku.product_id)
        .where(CartItem.user_id == user_id)
        .order_by(CartItem.id)
    )
    rows = (await db.execute(stmt)).all()
    if not rows:
        return []
    inv_rows = (
        (
            await db.execute(
                select(StoreInventory).where(
                    StoreInventory.sku_id.in_([cart_item.sku_id for cart_item, _, _ in rows])
                )
            )
        )
        .scalars()
        .all()
    )
    available = {(r.store_id, r.sku_id): r.available for r in inv_rows}
    lines = []
    for cart_item, sku, product in rows:
        unit_price = product.price + sku.price_delta
        lines.append(
            CartItemOut(
                id=cart_item.id,
                sku_id=sku.id,
                product_id=product.id,
                slug=product.slug,
                name=product.name,
                image_url=product.image_url,
                attrs=sku.attrs or {},
                unit_price=float(unit_price),
                quantity=cart_item.quantity,
                line_total=float(unit_price * cart_item.quantity),
                store_id=product.store_id,
                store_name=product.store.name,
                floor=product.store.floor,
                available=available.get((product.store_id, sku.id), 0),
            )
        )
    return lines


def _to_cart(lines: list[CartItemOut]) -> CartOut:
    return CartOut(
        items=lines,
        item_count=sum(line.quantity for line in lines),
        subtotal=round(sum(line.line_total for line in lines), 2),
    )


async def get_cart(db: AsyncSession, user_id: int) -> CartOut:
    return _to_cart(await _cart_lines(db, user_id))


async def _owned_item(db: AsyncSession, user_id: int, item_id: int) -> CartItem:
    item = await db.get(CartItem, item_id)
    if item is None or item.user_id != user_id:
        raise NotFound("购物袋中没有这件商品")
    return item


async def add_item(db: AsyncSession, user_id: int, sku_id: int, quantity: int) -> CartOut:
    sku = (await db.execute(select(ProductSku).where(ProductSku.id == sku_id))).scalar_one_or_none()
    if sku is None or not sku.is_active or not sku.product.is_active:
        raise NotFound("商品规格不存在或已下架")
    inventory = (
        await db.execute(
            select(StoreInventory).where(
                StoreInventory.sku_id == sku.id, StoreInventory.store_id == sku.product.store_id
            )
        )
    ).scalar_one_or_none()
    available = inventory.available if inventory else 0

    item = (
        await db.execute(
            select(CartItem).where(CartItem.user_id == user_id, CartItem.sku_id == sku_id)
        )
    ).scalar_one_or_none()
    target = quantity if item is None else item.quantity + quantity
    if target > available:
        raise Conflict(f"「{sku.product.name}」门店库存仅剩 {available} 件")

    if item is None:
        db.add(CartItem(user_id=user_id, sku_id=sku_id, quantity=quantity))
    else:
        item.quantity = target
    await db.commit()
    return await get_cart(db, user_id)


async def update_item(db: AsyncSession, user_id: int, item_id: int, quantity: int) -> CartOut:
    item = await _owned_item(db, user_id, item_id)
    if quantity <= 0:
        await db.delete(item)
    else:
        item.quantity = quantity
    await db.commit()
    return await get_cart(db, user_id)


async def remove_item(db: AsyncSession, user_id: int, item_id: int) -> CartOut:
    item = await _owned_item(db, user_id, item_id)
    await db.delete(item)
    await db.commit()
    return await get_cart(db, user_id)


async def clear_cart(db: AsyncSession, user_id: int, sku_ids: list[int] | None = None) -> None:
    stmt = select(CartItem).where(CartItem.user_id == user_id)
    if sku_ids:
        stmt = stmt.where(CartItem.sku_id.in_(sku_ids))
    for item in (await db.execute(stmt)).scalars().all():
        await db.delete(item)
    await db.commit()


# ---------------------------------------------------------------- 库存


@asynccontextmanager
async def _inventory_locks(keys: list[tuple[int, int]]) -> AsyncIterator[None]:
    """按固定顺序获取 Redis 分布式库存锁（lock:inv:{store_id}:{sku_id}），避免死锁。

    Redis 不可用时跳过分布式锁，仅依赖数据库行锁，仍能防止并发超卖。
    """
    locks = []
    try:
        for store_id, sku_id in sorted(set(keys)):
            lock = redis_store.redis_client.lock(inventory_lock_key(store_id, sku_id), timeout=10, blocking_timeout=3)
            try:
                if await lock.acquire():
                    locks.append(lock)
            except Exception:  # noqa: BLE001
                continue
        yield
    finally:
        for lock in locks:
            try:
                await lock.release()
            except Exception:  # noqa: BLE001
                pass


async def _reserve(db: AsyncSession, lines: list[tuple[ProductSku, Product, int]]) -> None:
    """同一事务内对库存行加排他锁并增加预占；任一规格不足则整体回滚。"""
    rows = (
        await db.execute(
            select(StoreInventory)
            .where(
                StoreInventory.sku_id.in_([sku.id for sku, _, _ in lines]),
                StoreInventory.store_id.in_([product.store_id for _, product, _ in lines]),
            )
            .order_by(StoreInventory.store_id, StoreInventory.sku_id)
            .with_for_update()
        )
    ).scalars().all()
    by_key = {(row.store_id, row.sku_id): row for row in rows}
    for sku, product, quantity in lines:
        row = by_key.get((product.store_id, sku.id))
        if row is None or row.available < quantity:
            raise Conflict(f"「{product.name}」库存不足，请减少数量或选择其他商品")
        row.reserved_stock += quantity


async def _release_reserved(db: AsyncSession, items: list[tuple[int | None, int | None, int]]) -> None:
    for store_id, sku_id, quantity in items:
        if store_id is None or sku_id is None:
            continue
        await db.execute(
            update(StoreInventory)
            .where(
                StoreInventory.store_id == store_id,
                StoreInventory.sku_id == sku_id,
                StoreInventory.reserved_stock >= quantity,
            )
            .values(reserved_stock=StoreInventory.reserved_stock - quantity)
        )


async def _deduct_sold(db: AsyncSession, items: list[tuple[int | None, int | None, int]]) -> None:
    for store_id, sku_id, quantity in items:
        if store_id is None or sku_id is None:
            continue
        await db.execute(
            update(StoreInventory)
            .where(
                StoreInventory.store_id == store_id,
                StoreInventory.sku_id == sku_id,
                StoreInventory.reserved_stock >= quantity,
                StoreInventory.stock >= quantity,
            )
            .values(stock=StoreInventory.stock - quantity, reserved_stock=StoreInventory.reserved_stock - quantity)
        )


# ---------------------------------------------------------------- 订单


def _item_triples(order: Order) -> list[tuple[int | None, int | None, int]]:
    return [(item.store_id, item.sku_id, item.quantity) for item in order.items]


def to_out(order: Order) -> OrderOut:
    store = order.store
    return OrderOut(
        order_no=order.order_no,
        status=order.status,
        status_label=STATUS_LABELS.get(order.status, order.status),
        fulfillment_type=order.fulfillment_type,
        fulfillment_label=FULFILLMENT_LABELS.get(order.fulfillment_type, order.fulfillment_type),
        store_id=order.store_id,
        store_name=store.name if store else None,
        floor=store.floor if store else None,
        store_address_hint=f"{store.floor} · Unit {store.unit_code} · {store.open_hours}" if store else None,
        pickup_code=order.pickup_code,
        contact_name=order.contact_name,
        contact_phone=order.contact_phone,
        address=order.address,
        total_amount=float(order.total_amount),
        shipping_fee=float(order.shipping_fee),
        item_count=order.item_count,
        items=[
            OrderItemOut(
                id=item.id,
                product_id=item.product_id,
                product_name=item.product_name,
                sku_attrs=item.sku_attrs or {},
                unit_price=float(item.unit_price),
                quantity=item.quantity,
                line_total=float(item.unit_price * item.quantity),
                store_id=item.store_id,
                image_url=item.image_url,
            )
            for item in order.items
        ],
        created_at=order.created_at,
        expires_at=order.expires_at,
        paid_at=order.paid_at,
        cancelled_at=order.cancelled_at,
        picked_at=order.picked_at,
    )


async def _owned_order(db: AsyncSession, user_id: int, order_no: str) -> Order:
    order = (
        await db.execute(select(Order).where(Order.order_no == order_no, Order.user_id == user_id))
    ).scalar_one_or_none()
    if order is None:
        raise NotFound("订单不存在")
    return order


async def get_order(db: AsyncSession, user_id: int, order_no: str) -> OrderOut:
    return to_out(await _owned_order(db, user_id, order_no))


async def list_orders(db: AsyncSession, user_id: int, limit: int = 20) -> list[OrderOut]:
    rows = (
        await db.execute(select(Order).where(Order.user_id == user_id).order_by(Order.id.desc()).limit(limit))
    ).scalars().all()
    return [to_out(order) for order in rows]


async def _checkout_lines(db: AsyncSession, user_id: int, payload: CheckoutRequest):
    """返回 (行, sku_id 列表)；items 为空时结算整个购物袋。"""
    lines: list[tuple[ProductSku, Product, int]] = []
    sku_ids: list[int] = []
    if payload.items:
        for item in payload.items:
            sku = (await db.execute(select(ProductSku).where(ProductSku.id == item.sku_id))).scalar_one_or_none()
            if sku is None or not sku.is_active or not sku.product.is_active:
                raise NotFound("商品规格不存在或已下架")
            lines.append((sku, sku.product, item.quantity))
            sku_ids.append(sku.id)
        return lines, sku_ids

    rows = (
        await db.execute(select(CartItem).where(CartItem.user_id == user_id).order_by(CartItem.id))
    ).scalars().all()
    for cart_item in rows:
        sku = await db.get(ProductSku, cart_item.sku_id)
        if sku is None or not sku.is_active or not sku.product.is_active:
            raise NotFound("购物袋中有已下架的商品，请先移除")
        lines.append((sku, sku.product, cart_item.quantity))
        sku_ids.append(sku.id)
    if not lines:
        raise BadRequest("购物袋是空的")
    return lines, sku_ids


async def create_order(db: AsyncSession, user_id: int, payload: CheckoutRequest, idempotency_key: str | None) -> OrderOut:
    idem_key = f"mm:idem:{user_id}:{idempotency_key}" if idempotency_key else None
    if idem_key:
        try:
            first = await redis_store.redis_client.set(idem_key, "", nx=True, ex=600)
            if not first:
                existing_no = await redis_store.redis_client.get(idem_key)
                if existing_no:
                    return await get_order(db, user_id, existing_no)
                raise Conflict("订单正在处理中，请勿重复提交")
        except Conflict:
            raise
        except Exception:  # noqa: BLE001
            idem_key = None  # Redis 不可用时退化为无幂等保护

    lines, sku_ids = await _checkout_lines(db, user_id, payload)
    pickup_store_id = payload.store_id or next(
        (product.store_id for _, product, _ in lines if payload.fulfillment_type == "pickup"), None
    )
    now = datetime.now(UTC)
    items_total = sum((product.price + sku.price_delta) * quantity for sku, product, quantity in lines)
    # 配送订单：满 $150 免运费，否则 $6；自提免运费（与商场 FAQ 口径一致）
    shipping_fee = (
        Decimal("6") if payload.fulfillment_type == "delivery" and items_total < Decimal("150") else Decimal("0")
    )
    total = items_total + shipping_fee
    order = Order(
        order_no=new_order_no(),
        user_id=user_id,
        status=STATUS_PENDING,
        fulfillment_type=payload.fulfillment_type,
        store_id=pickup_store_id,
        contact_name=payload.contact_name,
        contact_phone=payload.contact_phone,
        address=payload.address,
        total_amount=total.quantize(Decimal("0.01")),
        shipping_fee=shipping_fee,
        item_count=sum(quantity for _, _, quantity in lines),
        expires_at=now + timedelta(seconds=settings.order_cancel_delay_seconds),
    )
    try:
        async with _inventory_locks([(product.store_id, sku.id) for sku, product, _ in lines]):
            await _reserve(db, lines)
            db.add(order)
            await db.flush()
            for sku, product, quantity in lines:
                db.add(
                    OrderItem(
                        order_id=order.id,
                        product_id=product.id,
                        sku_id=sku.id,
                        product_name=product.name,
                        sku_attrs=sku.attrs or {},
                        unit_price=product.price + sku.price_delta,
                        quantity=quantity,
                        store_id=product.store_id,
                        image_url=product.image_url,
                    )
                )
            await db.commit()
    except Exception:
        await db.rollback()
        if idem_key:
            try:
                await redis_store.redis_client.delete(idem_key)
            except Exception:  # noqa: BLE001
                pass
        raise
    if not payload.items:
        await clear_cart(db, user_id, sku_ids)
    await schedule_cancel(order.id)
    if idem_key:
        try:
            await redis_store.redis_client.set(idem_key, order.order_no, keepttl=True)
        except Exception:  # noqa: BLE001
            pass
    return to_out(await _reload_order(db, order.id))


async def schedule_cancel(order_id: int) -> None:
    """下单后发送 15 分钟死信延迟消息；RabbitMQ 不可用时退化为进程内定时任务。"""
    delay = settings.order_cancel_delay_seconds
    if await bus.publish_delayed(QUEUE_DELAYED, {"order_id": order_id}, delay):
        return

    async def _fallback() -> None:
        await asyncio.sleep(delay)
        async with AsyncSessionLocal() as session:
            await cancel_expired_order(session, order_id)

    asyncio.create_task(_fallback())


async def _reload_order(db: AsyncSession, order_id: int) -> Order:
    """用 populate_existing 重新查询：覆盖 SQL UPDATE 后身份映射里的旧属性，并重跑 selectin 关系加载。"""
    stmt = select(Order).where(Order.id == order_id).execution_options(populate_existing=True)
    return (await db.execute(stmt)).scalar_one()


async def cancel_expired_order(db: AsyncSession, order_id: int) -> str:
    """超时未支付：置为 cancelled 并释放 reserved_stock。已支付 / 已取消则跳过（幂等）。"""
    try:
        order = (
            await db.execute(select(Order).where(Order.id == order_id).with_for_update())
        ).scalar_one_or_none()
        if order is None:
            await db.rollback()
            return "missing"
        if order.status != STATUS_PENDING:
            await db.rollback()
            return "skipped"
        triples = _item_triples(order)
        order.status = STATUS_CANCELLED
        order.cancelled_at = datetime.now(UTC)
        await _release_reserved(db, triples)
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    logger.info("订单 %s 超时未支付，已自动关单并释放库存", order_id)
    return "cancelled"


async def cancel_by_user(db: AsyncSession, user_id: int, order_no: str) -> OrderOut:
    order = await _owned_order(db, user_id, order_no)
    triples = _item_triples(order)
    try:
        changed = (
            await db.execute(
                update(Order)
                .where(Order.id == order.id, Order.status == STATUS_PENDING)
                .values(status=STATUS_CANCELLED, cancelled_at=datetime.now(UTC))
            )
        ).rowcount
        if not changed:
            await db.rollback()
            raise Conflict("当前状态不支持取消")
        await _release_reserved(db, triples)
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    return to_out(await _reload_order(db, order.id))


async def pay_order(db: AsyncSession, user_id: int, order_no: str) -> OrderOut:
    """模拟支付：pending_payment -> paid，并把预占库存转为实际扣减。"""
    order = await _owned_order(db, user_id, order_no)
    triples = _item_triples(order)
    try:
        changed = (
            await db.execute(
                update(Order)
                .where(Order.id == order.id, Order.status == STATUS_PENDING)
                .values(status=STATUS_PAID, paid_at=datetime.now(UTC))
            )
        ).rowcount
        if not changed:
            await db.rollback()
            raise Conflict("订单已支付或已关闭")
        await _deduct_sold(db, triples)
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    fresh = await _reload_order(db, order.id)

    # 支付成功后异步生成 6 位自提核销码（Worker 消费 pickup.code）；队列不可用时同步兜底
    if fresh.fulfillment_type == "pickup" and not await bus.publish(
        ROUTING_PICKUP_CODE, {"order_id": fresh.id}
    ):
        await generate_pickup_code(db, fresh.id)
        fresh = await _reload_order(db, fresh.id)
    return to_out(fresh)


async def generate_pickup_code(db: AsyncSession, order_id: int) -> str | None:
    order = await db.get(Order, order_id)
    if order is None or order.status != STATUS_PAID or order.fulfillment_type != "pickup":
        return None
    if order.pickup_code:
        return order.pickup_code
    order.pickup_code = f"{secrets.randbelow(1000000):06d}"
    await db.commit()
    # 通知渠道预留：此处接入短信 / 邮件 / 小程序订阅消息
    logger.info("订单 %s 的自提核销码已生成，可通知顾客", order.order_no)
    return order.pickup_code


async def redeem_order(db: AsyncSession, user_id: int, order_no: str, pickup_code: str) -> OrderOut:
    """自提核销：已支付且核销码一致 -> picked_up。"""
    order = await _owned_order(db, user_id, order_no)
    try:
        changed = (
            await db.execute(
                update(Order)
                .where(
                    Order.id == order.id,
                    Order.status == STATUS_PAID,
                    Order.pickup_code == pickup_code.strip(),
                )
                .values(status=STATUS_PICKED_UP, picked_at=datetime.now(UTC))
            )
        ).rowcount
        if not changed:
            await db.rollback()
            raise Conflict("核销失败：订单状态不支持核销或自提码不正确")
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    return to_out(await _reload_order(db, order.id))
