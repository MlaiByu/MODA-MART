"""Agent 工具：价格、库存、门店、订单等事实全部来自数据库与检索层的真实返回值。

每个工具返回可 JSON 序列化的 dict；需要展示卡片的结果由 cards_from_tool 转成 cards 事件。
"""

import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Category, Order, Product, Store, SupportTicket
from app.modules.ai import retrieval
from app.modules.cart_order.service import STATUS_LABELS
from app.modules.catalog.service import FULFILLMENT_LABELS, available_stock_map
from app.modules.search import service as search_service


@dataclass
class ToolContext:
    """一次对话请求的上下文。user_id 只来自 JWT，绝不来自模型入参。"""

    db: AsyncSession
    user_id: int | None
    session_id: str
    product: Product | None = None


CATEGORY_ALIASES = {
    "women": "women",
    "womens": "women",
    "女装": "women",
    "女士": "women",
    "女款": "women",
    "men": "men",
    "mens": "men",
    "男装": "men",
    "男士": "men",
    "home": "home",
    "家居": "home",
    "家品": "home",
    "electronics": "electronics",
    "电子": "electronics",
    "数码": "electronics",
    "beauty": "beauty",
    "美妆": "beauty",
    "护肤": "beauty",
}

# Ground Floor 是一层，Level 1 是二层，依此类推
FLOOR_ALIASES = {
    "ground floor": ("ground", "gf", "g层", "一层", "一楼", "1层", "1楼", "1f", "首层", "底层"),
    "level 1": ("level 1", "level1", "l1", "二层", "二楼", "2层", "2楼", "2f"),
    "level 2": ("level 2", "level2", "l2", "三层", "三楼", "3层", "3楼", "3f"),
    "level 3": ("level 3", "level3", "l3", "四层", "四楼", "4层", "4楼", "4f"),
}

# 中文品类词 -> 索引中的英文词
KEYWORD_ALIASES = {
    "家居": "home",
    "家品": "home",
    "香氛": "fragrance",
    "香水": "fragrance",
    "送礼": "gift",
    "礼物": "gift",
    "伴手礼": "gift",
    "美妆": "beauty",
    "护肤": "beauty",
    "彩妆": "beauty",
    "电子": "electronics",
    "数码": "electronics",
    "男装": "men",
    "女装": "women",
    "服饰": "fashion",
    "咖啡": "cafe",
    "餐饮": "dining",
}


def normalize_floor(text: str | None) -> str | None:
    if not text:
        return None
    lowered = re.sub(r"\s+", " ", text.strip().lower())
    for floor, aliases in FLOOR_ALIASES.items():
        if lowered == floor or lowered in aliases or any(alias in lowered for alias in aliases if len(alias) > 2):
            return floor
    return None


def floors_in(text: str) -> list[str]:
    """从自然语言里找出提到的全部楼层（如「一楼和二楼」）。"""
    found: list[str] = []
    for floor, aliases in FLOOR_ALIASES.items():
        if any(alias in text.lower() for alias in aliases):
            found.append(floor)
    return found


def expand_keyword(keyword: str | None) -> list[str]:
    if not keyword:
        return []
    words = [w for w in re.split(r"[\s,/，、]|或者|或|and|or", keyword.lower()) if w]
    return [KEYWORD_ALIASES.get(w, w) for w in words]


async def normalize_category(db: AsyncSession, value: str | None) -> str | None:
    if not value:
        return None
    key = value.strip().lower()
    if key in CATEGORY_ALIASES:
        return CATEGORY_ALIASES[key]
    row = (
        await db.execute(select(Category).where((Category.slug == key) | (Category.name.ilike(f"%{key}%"))))
    ).scalar_one_or_none()
    return row.slug if row else None


# ---------------------------------------------------------------- 工具实现


async def recommend_products(
    ctx: ToolContext,
    query: str,
    max_price: float | None = None,
    category: str | None = None,
    pickup_only: bool = False,
) -> dict[str, Any]:
    """向量检索（pgvector 余弦相似度）+ 关键词检索（Meilisearch），再 JOIN 实时库存过滤。"""
    db = ctx.db
    rank: dict[int, float] = {}
    if query.strip():
        # Reciprocal Rank Fusion：两路召回各贡献 1 / (60 + 排名)
        for position, (product_id, _distance) in enumerate(await retrieval.search_products(db, query, limit=50)):
            rank[product_id] = rank.get(product_id, 0.0) + 1.0 / (60 + position)
        for position, hit in enumerate(await search_service.keyword_product_hits(query, limit=20)):
            product_id = int(hit["id"])
            rank[product_id] = rank.get(product_id, 0.0) + 1.0 / (60 + position)
    if not rank:
        return {"items": [], "count": 0, "note": "没有找到与需求相关的商品"}

    conditions = [Product.id.in_(list(rank)), Product.is_active.is_(True)]
    if max_price is not None:
        conditions.append(Product.price <= max_price)
    category_slug = await normalize_category(db, category)
    if category_slug:
        conditions.append(Category.slug == category_slug)
    rows = (
        await db.execute(select(Product).join(Category, Category.id == Product.category_id).where(*conditions))
    ).scalars().all()
    stocks = await available_stock_map(db, [product.id for product in rows])

    items: list[dict[str, Any]] = []
    for product in sorted(rows, key=lambda p: rank.get(p.id, 0.0), reverse=True):
        stock = stocks.get(product.id, 0)
        if pickup_only and (stock <= 0 or product.pickup_type == "delivery"):
            continue
        default_sku = next((sku for sku in product.skus if sku.is_active), None)
        items.append(
            {
                "id": product.id,
                "slug": product.slug,
                "name": product.name,
                "brand": product.brand,
                "price": float(product.price),
                "image_url": product.image_url,
                "category": product.category.slug,
                "store_id": product.store_id,
                "store_name": product.store.name,
                "floor": product.store.floor,
                "stock": stock,
                "pickup_type": product.pickup_type,
                "fulfillment_label": FULFILLMENT_LABELS.get(product.pickup_type, product.pickup_type),
                "sku_id": default_sku.id if default_sku else None,
                "sku_attrs": default_sku.attrs if default_sku else {},
            }
        )
        if len(items) >= 6:
            break
    return {
        "items": items,
        "count": len(items),
        "filters": {"max_price": max_price, "category": category_slug, "pickup_only": pickup_only},
    }


async def stores_matching(
    db: AsyncSession, floors: list[str] | None = None, keyword: str | None = None
) -> dict[str, Any]:
    stmt = select(Store).order_by(Store.floor_order, Store.name)
    if floors:
        # 楼层规范名是小写（ground floor / level 1…），数据库里存的是展示名（Ground Floor / Level 1）
        stmt = stmt.where(func.lower(Store.floor).in_([floor.lower() for floor in floors]))
    rows = list((await db.execute(stmt)).scalars().all())
    if keyword:
        words = expand_keyword(keyword)
        if words:
            hits = {int(hit["id"]) for hit in await search_service.keyword_store_hits(" ".join(words), limit=20)}
            rows = [
                store
                for store in rows
                if store.id in hits
                or any(word in f"{store.name} {store.category or ''} {store.tagline or ''}".lower() for word in words)
            ]
    return {
        "stores": [
            {
                "id": store.id,
                "slug": store.slug,
                "name": store.name,
                "floor": store.floor,
                "unit_code": store.unit_code,
                "open_hours": store.open_hours,
                "supports_pickup": store.supports_pickup,
                "category": store.category,
                "tagline": store.tagline,
                "logo_url": store.logo_url,
            }
            for store in rows
        ],
        "count": len(rows),
        "floors": floors,
    }


async def search_mall_stores(
    ctx: ToolContext,
    floor: str | None = None,
    keyword: str | None = None,
    floors: list[str] | None = None,
) -> dict:
    """floors 供本地规则 Agent 一次传多个楼层；LLM 调用只传 floor（支持「Ground Floor, Level 1」写法）。"""
    resolved: list[str] = [item for item in (floors or []) if item]
    if not resolved and floor:
        single = normalize_floor(floor)
        if single:
            resolved = [single]
        else:
            for part in re.split(r"[,;/、]|和|与|and", floor, flags=re.I):
                matched = normalize_floor(part)
                if matched and matched not in resolved:
                    resolved.append(matched)
    return await stores_matching(ctx.db, resolved or None, keyword)


async def search_mall_policy(ctx: ToolContext, question: str) -> dict[str, Any]:
    hits = await retrieval.search_knowledge(ctx.db, question, limit=3)
    return {
        "answers": [
            {
                "title": doc.title,
                "category": doc.category,
                "content": doc.content,
                "score": round(1.0 - distance, 4),
            }
            for doc, distance in hits
        ],
        "best_distance": hits[0][1] if hits else None,
    }


async def get_user_order_status(ctx: ToolContext, order_no: str | None = None) -> dict[str, Any]:
    if ctx.user_id is None:
        return {
            "error": "AUTH_REQUIRED",
            "message": "用户尚未登录。请礼貌引导用户点击右上角 Sign In 登录后再次查询，不要猜测任何订单信息。",
        }
    stmt = select(Order).where(Order.user_id == ctx.user_id)
    if order_no:
        stmt = stmt.where(Order.order_no == order_no.strip().upper())
    order = (await ctx.db.execute(stmt.order_by(Order.id.desc()).limit(1))).scalar_one_or_none()
    if order is None:
        return {"error": "NOT_FOUND", "message": "没有找到这笔订单" if order_no else "您还没有下过订单"}
    return {
        "order": {
            "order_no": order.order_no,
            "status": order.status,
            "status_label": STATUS_LABELS.get(order.status, order.status),
            "fulfillment_type": order.fulfillment_type,
            "total_amount": float(order.total_amount),
            "pickup_code": order.pickup_code,
            "store_id": order.store_id,
            "store_name": order.store.name if order.store else None,
            "floor": order.store.floor if order.store else None,
            "items": [{"name": item.product_name, "quantity": item.quantity} for item in order.items],
            "created_at": order.created_at.isoformat() if order.created_at else None,
            "paid_at": order.paid_at.isoformat() if order.paid_at else None,
            "expires_at": order.expires_at.isoformat() if order.expires_at else None,
        }
    }


async def create_ticket(
    db: AsyncSession,
    user_id: int | None,
    session_id: str | None,
    issue_summary: str,
    contact_info: str | None = None,
) -> SupportTicket:
    ticket = SupportTicket(
        ticket_no=f"T{datetime.now(UTC):%y%m%d}{secrets.token_hex(2).upper()}",
        user_id=user_id,
        session_id=session_id,
        issue_summary=issue_summary.strip()[:2000],
        contact_info=(contact_info or "").strip()[:255] or None,
    )
    db.add(ticket)
    await db.commit()
    await db.refresh(ticket)
    return ticket


async def create_support_ticket(
    ctx: ToolContext, issue_summary: str, contact_info: str | None = None
) -> dict[str, Any]:
    ticket = await create_ticket(ctx.db, ctx.user_id, ctx.session_id, issue_summary, contact_info)
    return {"ticket_no": ticket.ticket_no, "status": ticket.status, "created_at": ticket.created_at.isoformat()}


TOOL_IMPLEMENTATIONS = {
    "recommend_products": recommend_products,
    "search_mall_stores": search_mall_stores,
    "search_mall_policy": search_mall_policy,
    "get_user_order_status": get_user_order_status,
    "create_support_ticket": create_support_ticket,
}


async def execute_tool(ctx: ToolContext, name: str, arguments: dict[str, Any] | None) -> dict[str, Any]:
    implementation = TOOL_IMPLEMENTATIONS.get(name)
    if implementation is None:
        return {"error": "UNKNOWN_TOOL", "message": f"未知工具 {name}"}
    arguments = arguments or {}
    if name == "recommend_products":
        max_price = arguments.get("max_price")
        return await implementation(
            ctx,
            query=str(arguments.get("query", "")),
            max_price=float(max_price) if max_price is not None else None,
            category=arguments.get("category"),
            pickup_only=bool(arguments.get("pickup_only", False)),
        )
    if name == "search_mall_stores":
        return await implementation(
            ctx,
            floor=arguments.get("floor"),
            keyword=arguments.get("keyword"),
            floors=arguments.get("floors"),
        )
    if name == "search_mall_policy":
        return await implementation(ctx, question=str(arguments.get("question", "")))
    if name == "get_user_order_status":
        return await implementation(ctx, order_no=arguments.get("order_no"))
    return await implementation(
        ctx,
        issue_summary=str(arguments.get("issue_summary", "用户请求转人工客服")),
        contact_info=arguments.get("contact_info"),
    )


# ---------------------------------------------------------------- 富交互卡片


def cards_from_tool(name: str, result: dict[str, Any]) -> list[dict[str, Any]]:
    """把工具结果转成前端可渲染的卡片事件：product_cards / store_cards / order_card。"""
    cards: list[dict[str, Any]] = []
    if name == "recommend_products" and result.get("items"):
        cards.append({"type": "product_cards", "items": result["items"]})
    elif name == "search_mall_stores" and result.get("stores"):
        cards.append({"type": "store_cards", "items": result["stores"]})
    elif name == "get_user_order_status" and result.get("order"):
        cards.append({"type": "order_card", "order": result["order"]})
    return cards
