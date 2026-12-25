"""对话编排：LLM Tool-Calling Agent；未配置 Key 或模型故障时降级为本地规则 Agent。

两种模式输出同一套 SSE 事件：meta / tool_status / delta / cards / done，
前端无需关心当前是哪种模式。
"""

import asyncio
import json
import logging
import re
import uuid
from collections.abc import AsyncIterator
from typing import Any

from openai import AsyncOpenAI
from sqlalchemy import select

from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.models import Product
from app.modules.ai import memory, tools
from app.modules.ai.prompts import SYSTEM_PROMPT, TOOL_LABELS, TOOL_SCHEMAS
from app.modules.cart_order.service import STATUS_LABELS
from app.schemas.auth import AuthUser

logger = logging.getLogger("moda.ai")

Event = tuple[str, dict[str, Any]]

# 规则模式下，知识库命中距离超过该值视为「没有可靠答案」
POLICY_MAX_DISTANCE = 0.92


def sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"


# ================================================================ 入口


async def run_chat(
    message: str,
    session_id: str | None,
    user: AuthUser | None,
    current_product_slug: str | None,
) -> AsyncIterator[str]:
    session_id = (session_id or uuid.uuid4().hex)[:64]
    history = await memory.load(session_id)
    async with AsyncSessionLocal() as db:
        product = None
        if current_product_slug:
            product = (
                await db.execute(select(Product).where(Product.slug == current_product_slug))
            ).scalar_one_or_none()
        ctx = tools.ToolContext(db=db, user_id=user.id if user else None, session_id=session_id, product=product)

        mode = "llm" if settings.llm_enabled else "rule"
        yield sse(
            "meta",
            {
                "session_id": session_id,
                "mode": mode,
                "logged_in": user is not None,
                "product": {"slug": product.slug, "name": product.name} if product else None,
            },
        )

        answer_parts: list[str] = []
        used_mode = mode
        if mode == "llm":
            try:
                async for event, data in run_llm_turn(ctx, message, history):
                    if event == "delta":
                        answer_parts.append(data["text"])
                    yield sse(event, data)
            except Exception as exc:  # noqa: BLE001
                logger.warning("LLM 调用失败，切换本地规则模式：%s", exc)
                if answer_parts:
                    # 已经输出了一部分，不能再拼接规则答案，直接提示重试
                    yield sse("error", {"message": "回答被中断，请稍后重试"})
                    async for chunk in _finish(session_id, message, "".join(answer_parts), used_mode):
                        yield chunk
                    return
                yield sse("tool_status", {"tool": "fallback", "label": "模型服务暂不可用，已切换本地规则模式…"})
                used_mode = "rule"
        if used_mode == "rule":
            async for event, data in run_rule_turn(ctx, message, history):
                if event == "delta":
                    answer_parts.append(data["text"])
                yield sse(event, data)

        async for chunk in _finish(session_id, message, "".join(answer_parts), used_mode):
            yield chunk


async def _finish(session_id: str, message: str, answer: str, mode: str) -> AsyncIterator[str]:
    await memory.append(
        session_id,
        [{"role": "user", "content": message}, {"role": "assistant", "content": answer}],
    )
    yield sse("done", {"session_id": session_id, "mode": mode})


# ================================================================ LLM Tool-Calling


_llm_client: AsyncOpenAI | None = None


def llm_client() -> AsyncOpenAI:
    global _llm_client
    if _llm_client is None:
        _llm_client = AsyncOpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key,
            timeout=settings.llm_timeout,
            max_retries=1,
        )
    return _llm_client


def build_messages(message: str, history: list[dict], product: Product | None) -> list[dict]:
    system = SYSTEM_PROMPT
    if product is not None:
        system += (
            f"\n\n当前用户正在浏览商品「{product.name}」（{product.brand}，${float(product.price):.2f}，"
            f"{product.store.floor} · {product.store.name}）。用户的问题很可能与它有关，回答时优先围绕该商品。"
        )
    return [{"role": "system", "content": system}, *history, {"role": "user", "content": message}]


async def run_llm_turn(ctx: tools.ToolContext, message: str, history: list[dict]) -> AsyncIterator[Event]:
    messages = build_messages(message, history, ctx.product)
    client = llm_client()
    for _ in range(settings.ai_max_tool_rounds):
        stream = await client.chat.completions.create(
            model=settings.llm_model,
            messages=messages,  # type: ignore[arg-type]
            tools=TOOL_SCHEMAS,  # type: ignore[arg-type]
            tool_choice="auto",
            temperature=settings.llm_temperature,
            stream=True,
        )
        content = ""
        calls: dict[int, dict[str, str]] = {}
        async for chunk in stream:
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            if delta is None:
                continue
            if delta.content:
                content += delta.content
                yield ("delta", {"text": delta.content})
            for tool_call in delta.tool_calls or []:
                slot = calls.setdefault(tool_call.index, {"id": "", "name": "", "arguments": ""})
                if tool_call.id:
                    slot["id"] = tool_call.id
                if tool_call.function and tool_call.function.name:
                    slot["name"] += tool_call.function.name
                if tool_call.function and tool_call.function.arguments:
                    slot["arguments"] += tool_call.function.arguments

        if not calls:
            return
        messages.append(
            {
                "role": "assistant",
                "content": content or None,
                "tool_calls": [
                    {
                        "id": call["id"],
                        "type": "function",
                        "function": {"name": call["name"], "arguments": call["arguments"]},
                    }
                    for call in calls.values()
                ],
            }
        )
        for call in calls.values():
            yield ("tool_status", {"tool": call["name"], "label": TOOL_LABELS.get(call["name"], "正在查询…")})
            try:
                arguments = json.loads(call["arguments"] or "{}")
            except json.JSONDecodeError:
                arguments = {}
            result = await tools.execute_tool(ctx, call["name"], arguments)
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call["id"],
                    "content": json.dumps(result, ensure_ascii=False, default=str),
                }
            )
            for card in tools.cards_from_tool(call["name"], result):
                yield ("cards", card)
    yield ("delta", {"text": "已为你查到以上信息，如需继续了解请告诉我。"})


# ================================================================ 本地规则 Agent（无 Key 降级）


HANDOFF_RE = re.compile(r"人工|投诉|举报|转人工|客服电话|差评|太差|不满|道歉|complaint|human agent|real person", re.I)
ORDER_RE = re.compile(r"订单|自提码|核销码|取货码|取货|我的单|订单号|order", re.I)
STORE_STRONG_RE = re.compile(r"品牌|门店|专柜|柜台|铺位|几楼|哪[一层]|楼层|store|brand", re.I)
PRODUCT_STRONG_RE = re.compile(
    r"推荐|挑|买|外套|风衣|大衣|毛衣|针织|围巾|衬衫|花瓶|耳机|音箱|香氛|香水|精华|面霜|口红|预算|recommend|under|within|below|以内|以下|\$\s*\d",
    re.I,
)
POLICY_RE = re.compile(
    r"营业|几点|开门|关门|停车|收费|车库|充电|免费|核销|退换|退货|退款|发票|会员|积分|wi-?fi|寄存|婴儿|轮椅|宠物|失物|丢失|parking|hours|return|refund|怎么|如何|流程|规则",
    re.I,
)
PRICE_RE = re.compile(r"\$\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:美元|美金|刀|dollars?)", re.I)
ORDER_NO_RE = re.compile(r"\bMM\d{12}\b", re.I)


def parse_max_price(text: str) -> float | None:
    if not re.search(r"以内|以下|不超过|最多|至多|under|within|below|less than|预算|\$", text, re.I):
        return None
    prices = [float(a or b) for a, b in PRICE_RE.findall(text)]
    return max(prices) if prices else None


def split_questions(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"[？?。；;!！\n]", text) if p.strip()]
    return parts or [text.strip()]


async def run_rule_turn(ctx: tools.ToolContext, message: str, history: list[dict]) -> AsyncIterator[Event]:
    text = message.strip()
    floors = tools.floors_in(text)
    plan: list[tuple[str, dict]] = []

    if HANDOFF_RE.search(text):
        plan.append(("create_support_ticket", {}))
    if ORDER_RE.search(text):
        match = ORDER_NO_RE.search(text)
        plan.append(("get_user_order_status", {"order_no": match.group(0) if match else None}))
    if floors or STORE_STRONG_RE.search(text):
        plan.append(("search_mall_stores", {"floors": floors or None, "keyword": _store_keyword(text)}))
    # 明确在问「有哪些品牌 / 门店」时，除非同时出现购买意图词，否则不再叠加商品推荐
    store_intent = bool(floors) or bool(STORE_STRONG_RE.search(text))
    buy_intent = bool(re.search(r"推荐|帮我挑|挑一|买|预算|外套|风衣|recommend|under|within|\$", text, re.I))
    if PRODUCT_STRONG_RE.search(text) and (buy_intent or not store_intent):
        plan.append(
            (
                "recommend_products",
                {
                    "query": _product_query(text),
                    "max_price": parse_max_price(text),
                    "category": None,
                    "pickup_only": bool(re.search(r"自提|到店|取货|pick\s*up", text, re.I)),
                },
            )
        )
    policy_questions = [q for q in split_questions(text) if POLICY_RE.search(q)]
    if policy_questions:
        plan.extend(("search_mall_policy", {"question": q}) for q in policy_questions[:3])

    if not plan:
        # 兜底：先查知识库，仍无可靠答案再引导
        plan.append(("search_mall_policy", {"question": text}))

    results: list[tuple[str, dict]] = []
    for name, arguments in plan:
        yield ("tool_status", {"tool": name, "label": TOOL_LABELS.get(name, "正在查询…")})
        result = await tools.execute_tool(ctx, name, arguments)
        results.append((name, result))
        for card in tools.cards_from_tool(name, result):
            yield ("cards", card)

    answer = compose_rule_answer(message, results, logged_in=ctx.user_id is not None)
    # 按短句切片输出，让前端打字机效果与 LLM 模式一致
    for piece in re.split(r"(?<=[。！？!?；;\n])", answer):
        if piece:
            yield ("delta", {"text": piece})
            await asyncio.sleep(0.03)


def _store_keyword(text: str) -> str | None:
    """从中文问句里抽取品类词（家居 / 香氛 / 送礼 …），映射成索引里的英文词；再补充英文实词。

    不能按「连续汉字段」切词：中文没有空格，「一楼和二楼有哪些适合送礼的家居」会连成一整段，
    拿去检索门店索引永远 0 命中。
    """
    words: list[str] = []
    for zh, en in tools.KEYWORD_ALIASES.items():
        if zh in text and en not in words:
            words.append(en)
    for word in re.findall(r"[a-zA-Z]{2,}", text.lower()):
        if word not in {"the", "and", "for", "store", "stores", "floor", "level"} and word not in words:
            words.append(word)
    return " ".join(words) or None


def _product_query(text: str) -> str:
    cleaned = re.sub(r"\$\s*\d+(?:\.\d+)?|\d+\s*(?:美元|美金|刀|元)|以内|以下|不超过|最多|under|within|below", " ", text)
    return re.sub(r"\s+", " ", cleaned).strip()[:200] or text[:200]


# 规则模式下楼层规范名（小写）-> 展示名；履约方式 -> 中文
FLOOR_DISPLAY = {"ground floor": "一楼", "level 1": "二楼", "level 2": "三楼", "level 3": "四楼"}
FULFILLMENT_DISPLAY = {"in_store": "门店自提", "same_day": "当日自提", "delivery": "配送到家"}


def compose_rule_answer(message: str, results: list[tuple[str, dict]], *, logged_in: bool) -> str:
    lines: list[str] = []
    for name, result in results:
        if name == "recommend_products":
            items = result.get("items") or []
            if not items:
                lines.append("没有找到符合条件且门店有货的商品，可以换个预算或类别再试试。")
                continue
            lines.append(f"为你找到 {len(items)} 件符合条件的商品：")
            for item in items:
                stock_text = "有货" if item["stock"] > 0 else "暂时缺货"
                lines.append(
                    f"{item['name']}，${item['price']:.0f}，位于 {FLOOR_DISPLAY.get(item['floor'].lower(), item['floor'])} · {item['store_name']}，{stock_text}，支持 {FULFILLMENT_DISPLAY.get(item['pickup_type'], item['fulfillment_label'])}。"
                )
            lines.append("点击下方卡片的「加购」即可加入购物袋。")
        elif name == "search_mall_stores":
            stores = result.get("stores") or []
            if not stores:
                lines.append("这个区域暂时没有匹配的门店，可以换个楼层或关键词。")
                continue
            scope = "、".join(
                FLOOR_DISPLAY.get(item, item.title()) for item in (result.get("floors") or [])
            ) or "、".join(sorted({store["floor"] for store in stores}))
            lines.append(f"{scope} 共有 {len(stores)} 家相关门店：")
            store_category_cn = {
                "Fashion": "服饰",
                "Home & Living": "家居生活",
                "Electronics": "数码电子",
                "Beauty": "美妆护肤",
                "Fragrance & Gifts": "香氛礼品",
                "Café": "咖啡轻食",
            }
            for store in stores:
                gift = "，适合送礼" if store.get("category") in {"Home & Living", "Fragrance & Gifts"} else ""
                floor_cn = FLOOR_DISPLAY.get(store["floor"].lower(), store["floor"])
                category_cn = store_category_cn.get(store.get("category") or "", store.get("category") or "品牌专柜")
                lines.append(
                    f"{store['name']}（{floor_cn} · {store['unit_code']} 铺位，{store['open_hours']}，{category_cn}{gift}）。"
                )
        elif name == "search_mall_policy":
            answers = result.get("answers") or []
            best = result.get("best_distance")
            if not answers or (best is not None and best > POLICY_MAX_DISTANCE):
                lines.append("这个问题我暂时没有查到明确规定，可以为你转接人工客服。")
                continue
            lines.append(f"{answers[0]['title']}：{answers[0]['content']}")
        elif name == "get_user_order_status":
            if result.get("error") == "AUTH_REQUIRED":
                lines.append("查询订单需要先登录。请点击右上角 Sign In 登录后，再问我一次订单情况。")
            elif result.get("error") == "NOT_FOUND":
                lines.append("没有找到这笔订单。你可以在 Order Tracking 页面查看全部订单。")
            else:
                order = result["order"]
                status = STATUS_LABELS.get(order["status"], order["status"])
                detail = f"订单 {order['order_no']} 当前状态：{status}，共 {len(order['items'])} 件商品，合计 ${order['total_amount']:.2f}"
                if order.get("store_name"):
                    detail += f"，自提门店：{FLOOR_DISPLAY.get(order['floor'].lower(), order['floor'])} · {order['store_name']}"
                lines.append(detail + "。")
                if order.get("pickup_code"):
                    lines.append(f"你的自提核销码是 {order['pickup_code']}，到店出示即可取货。")
                elif order["status"] == "pending_payment":
                    lines.append("这笔订单还未支付，完成支付后会生成自提核销码。")
        elif name == "create_support_ticket":
            lines.append(f"已为你创建人工客服工单 {result['ticket_no']}，客服会尽快与你联系。")
    if not lines:
        lines.append("我是 MODA MART 的 AI 导购，可以帮你挑商品、查门店楼层、解答停车与自提等商场规定，也可以查询订单。你想了解哪一类？")
    return "\n".join(lines)
