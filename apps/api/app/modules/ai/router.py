"""AI 客服与导购接口。

POST /api/ai/chat 返回 text/event-stream：
  event: meta         {session_id, mode, logged_in, product}
  event: tool_status  {tool, label}            正在查库存 / 查订单 / 建工单
  event: delta        {text}                   逐字文本流
  event: cards        {type: product_cards | store_cards | order_card, ...}
  event: done         {session_id, mode}
"""

import asyncio
import logging

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import redis as redis_store
from app.core.config import settings
from app.core.db import get_db
from app.core.rate_limit import rate_limit
from app.modules.ai import agent, memory, tools
from app.modules.auth.deps import get_current_user, get_optional_user
from app.schemas.ai import ChatRequest, TicketOut, TicketRequest
from app.schemas.auth import AuthUser

logger = logging.getLogger("moda.ai")
router = APIRouter(prefix="/ai", tags=["ai"])

SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",  # nginx 不缓冲该响应
}


async def _stream(payload: ChatRequest, user: AuthUser | None):
    """生成器内部自行管理数据库会话，不依赖请求级依赖（响应开始后依赖可能已释放）。"""
    try:
        async with asyncio.timeout(120):
            async for chunk in agent.run_chat(payload.message, payload.session_id, user, payload.current_product_slug):
                yield chunk
    except TimeoutError:
        yield agent.sse("error", {"message": "响应超时，请稍后重试"})
    except Exception:  # noqa: BLE001
        logger.exception("AI 对话异常")
        yield agent.sse("error", {"message": "服务暂时不可用，请稍后重试"})


@router.post("/chat", summary="AI 客服 / 导购对话（SSE 流式）")
async def chat(
    payload: ChatRequest,
    request: Request,
    _: None = Depends(rate_limit("ai_chat", settings.rate_limit_ai_chat_per_minute)),
) -> StreamingResponse:
    user = await get_optional_user(request)
    return StreamingResponse(
        _stream(payload, user),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


@router.get("/sessions/{session_id}", summary="会话历史（Redis，最近 10 轮）")
async def session_history(session_id: str) -> dict:
    return {"session_id": session_id, "messages": await memory.load(session_id)}


@router.delete("/sessions/{session_id}", status_code=204, summary="清空对话")
async def clear_session(session_id: str) -> None:
    await memory.clear(session_id)


@router.post("/tickets", response_model=TicketOut, status_code=201, summary="转人工：创建客服工单")
async def create_ticket(
    payload: TicketRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TicketOut:
    user = await get_optional_user(request)
    ticket = await tools.create_ticket(db, user.id if user else None, payload.session_id, payload.issue_summary, payload.contact_info)
    return TicketOut(ticket_no=ticket.ticket_no, status=ticket.status)


@router.get("/config", summary="当前 AI 配置（模式 / 模型 / 是否配置 Key）")
async def ai_config(user: AuthUser = Depends(get_current_user)) -> dict:
    try:
        redis_ok = await redis_store.ping()
    except Exception:  # noqa: BLE001
        redis_ok = False
    return {
        "mode": "llm" if settings.llm_enabled else "rule",
        "llm_model": settings.llm_model,
        "llm_configured": settings.llm_enabled,
        "embedding_mode": "mock" if settings.use_mock_embedding else "openai",
        "embedding_model": settings.embedding_model,
        "embedding_dim": settings.embedding_dim,
        "session_memory": "redis" if redis_ok else "memory",
    }
