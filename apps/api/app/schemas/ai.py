from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    # 为空时由服务端新建会话并在 meta 事件中返回
    session_id: str | None = Field(default=None, max_length=64)
    # 在商品详情页打开 AI 时传入，直接针对当前商品答疑
    current_product_slug: str | None = Field(default=None, max_length=160)


class TicketRequest(BaseModel):
    issue_summary: str = Field(min_length=2, max_length=2000)
    contact_info: str | None = Field(default=None, max_length=255)
    session_id: str | None = Field(default=None, max_length=64)


class TicketOut(BaseModel):
    ticket_no: str
    status: str


class ChatEvent(BaseModel):
    """SSE 事件：tool_status / delta / cards / done，附带 meta。"""

    event: Literal["meta", "tool_status", "delta", "cards", "done", "error"]
    data: dict[str, Any] = Field(default_factory=dict)
