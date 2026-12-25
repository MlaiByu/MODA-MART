"""工作台：今日概览、待处理事项、低库存与最近订单。"""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.models import Order, Product, ProductSku, Store, StoreInventory, SupportTicket, User
from app.modules.admin.deps import get_current_admin
from app.modules.admin.schemas import DashboardOut, LowStockItem
from app.modules.cart_order import service as cart_service

router = APIRouter(prefix="/dashboard", tags=["admin"])

LOW_STOCK_THRESHOLD = 5


async def _count(db: AsyncSession, stmt) -> int:
    return int((await db.execute(stmt)).scalar_one() or 0)


async def _sum(db: AsyncSession, stmt) -> float:
    return float((await db.execute(stmt)).scalar_one() or 0)


@router.get("", response_model=DashboardOut, summary="工作台概览（今日订单 / 营收 / 待处理 / 低库存）")
async def dashboard(_: User = Depends(get_current_admin), db: AsyncSession = Depends(get_db)) -> DashboardOut:
    today_start = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)

    orders_today = await _count(db, select(func.count(Order.id)).where(Order.created_at >= today_start))
    revenue_today = await _sum(
        db, select(func.coalesce(func.sum(Order.total_amount), 0)).where(Order.paid_at >= today_start)
    )
    total_orders = await _count(db, select(func.count(Order.id)))
    total_revenue = await _sum(
        db,
        select(func.coalesce(func.sum(Order.total_amount), 0)).where(
            Order.status.in_((cart_service.STATUS_PAID, cart_service.STATUS_PICKED_UP))
        ),
    )
    pending_pickup = await _count(
        db,
        select(func.count(Order.id)).where(
            Order.status == cart_service.STATUS_PAID, Order.fulfillment_type == "pickup"
        ),
    )
    pending_delivery = await _count(
        db,
        select(func.count(Order.id)).where(
            Order.status == cart_service.STATUS_PAID, Order.fulfillment_type == "delivery"
        ),
    )
    open_tickets = await _count(
        db, select(func.count(SupportTicket.id)).where(SupportTicket.status == "open")
    )
    total_products = await _count(db, select(func.count(Product.id)))
    active_products = await _count(db, select(func.count(Product.id)).where(Product.is_active.is_(True)))

    available_expr = StoreInventory.stock - StoreInventory.reserved_stock
    low_stock_conditions = (
        Product.is_active.is_(True),
        ProductSku.is_active.is_(True),
        available_expr <= LOW_STOCK_THRESHOLD,
    )
    low_stock_count = await _count(
        db,
        select(func.count(StoreInventory.id))
        .join(ProductSku, ProductSku.id == StoreInventory.sku_id)
        .join(Product, Product.id == ProductSku.product_id)
        .where(*low_stock_conditions),
    )
    low_rows = (
        await db.execute(
            select(StoreInventory, ProductSku, Product, Store)
            .join(ProductSku, ProductSku.id == StoreInventory.sku_id)
            .join(Product, Product.id == ProductSku.product_id)
            .join(Store, Store.id == StoreInventory.store_id)
            .where(*low_stock_conditions)
            .order_by(available_expr, StoreInventory.id)
            .limit(5)
        )
    ).all()
    low_stock_items = [
        LowStockItem(
            store_id=store.id,
            store_name=store.name,
            sku_id=sku.id,
            sku_code=sku.sku_code,
            product_id=product.id,
            product_name=product.name,
            attrs=sku.attrs or {},
            stock=inventory.stock,
            reserved_stock=inventory.reserved_stock,
            available=inventory.available,
        )
        for inventory, sku, product, store in low_rows
    ]

    recent = (await db.execute(select(Order).order_by(Order.id.desc()).limit(5))).scalars().all()
    return DashboardOut(
        orders_today=orders_today,
        revenue_today=revenue_today,
        total_orders=total_orders,
        total_revenue=total_revenue,
        pending_pickup=pending_pickup,
        pending_delivery=pending_delivery,
        open_tickets=open_tickets,
        active_products=active_products,
        total_products=total_products,
        low_stock_count=low_stock_count,
        low_stock_items=low_stock_items,
        recent_orders=[cart_service.to_out(order) for order in recent],
    )
