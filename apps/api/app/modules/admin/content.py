"""后台内容管理：AI 知识库 FAQ 与人工客服工单。

FAQ 写操作后发布 catalog.reindex(knowledge) 异步重算向量；新增时先写零向量占位（embedding NOT NULL）。
"""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.config import settings
from app.core.db import get_db
from app.core.exceptions import NotFound
from app.models import KnowledgeDoc, SupportTicket, User
from app.modules.admin.deps import get_current_admin, require_admin
from app.modules.admin.schemas import (
    AdminKnowledgeListOut,
    AdminKnowledgeOut,
    AdminTicketListOut,
    AdminTicketOut,
    KnowledgeCreate,
    KnowledgeUpdate,
    TicketUpdateRequest,
)
from app.modules.ai.jobs import schedule_reindex

knowledge_router = APIRouter(prefix="/knowledge", tags=["admin"])
tickets_router = APIRouter(prefix="/tickets", tags=["admin"])

TICKET_STATUS_PATTERN = "^(open|in_progress|resolved)$"


# ---------------------------------------------------------------- 知识库 FAQ


@knowledge_router.get("", response_model=AdminKnowledgeListOut, summary="知识库 FAQ 列表")
async def list_knowledge(
    q: str | None = Query(default=None, max_length=100),
    category: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminKnowledgeListOut:
    conditions = []
    if category:
        conditions.append(KnowledgeDoc.category == category)
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                KnowledgeDoc.title.ilike(like),
                KnowledgeDoc.content.ilike(like),
                KnowledgeDoc.keywords.ilike(like),
            )
        )
    count_stmt = select(func.count(KnowledgeDoc.id))
    base = select(KnowledgeDoc).options(defer(KnowledgeDoc.embedding))
    if conditions:
        count_stmt = count_stmt.where(*conditions)
        base = base.where(*conditions)

    total = int((await db.execute(count_stmt)).scalar_one())
    rows = (
        (
            await db.execute(
                base.order_by(KnowledgeDoc.id.desc()).offset((page - 1) * page_size).limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return AdminKnowledgeListOut(
        items=[AdminKnowledgeOut.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@knowledge_router.post("", response_model=AdminKnowledgeOut, status_code=201, summary="新增 FAQ（异步重算向量）")
async def create_knowledge(
    payload: KnowledgeCreate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminKnowledgeOut:
    doc = KnowledgeDoc(
        title=payload.title.strip(),
        category=payload.category.strip(),
        content=payload.content.strip(),
        keywords=payload.keywords.strip(),
        # embedding 为 NOT NULL：先写零向量占位，由 catalog.reindex 异步重算
        embedding=[0.0] * settings.embedding_dim,
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)
    await schedule_reindex("knowledge", [doc.id])
    return AdminKnowledgeOut.model_validate(doc)


@knowledge_router.patch("/{doc_id}", response_model=AdminKnowledgeOut, summary="编辑 FAQ（异步重算向量）")
async def update_knowledge(
    doc_id: int,
    payload: KnowledgeUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminKnowledgeOut:
    doc = await db.get(KnowledgeDoc, doc_id)
    if doc is None:
        raise NotFound("FAQ 不存在")
    data = payload.model_dump(exclude_unset=True)
    changed = False
    for key, value in data.items():
        if value is None:
            continue
        cleaned = value.strip()
        if getattr(doc, key) != cleaned:
            setattr(doc, key, cleaned)
            changed = True
    if changed:
        await db.commit()
        await db.refresh(doc)
        await schedule_reindex("knowledge", [doc.id])
    return AdminKnowledgeOut.model_validate(doc)


@knowledge_router.delete("/{doc_id}", status_code=204, summary="删除 FAQ（仅管理员）")
async def delete_knowledge(
    doc_id: int,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> None:
    doc = await db.get(KnowledgeDoc, doc_id)
    if doc is None:
        raise NotFound("FAQ 不存在")
    await db.delete(doc)
    await db.commit()


# ---------------------------------------------------------------- 客服工单


@tickets_router.get("", response_model=AdminTicketListOut, summary="客服工单列表")
async def list_tickets(
    status: str | None = Query(default=None, pattern=TICKET_STATUS_PATTERN),
    q: str | None = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminTicketListOut:
    conditions = []
    if status:
        conditions.append(SupportTicket.status == status)
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                SupportTicket.ticket_no.ilike(like),
                SupportTicket.issue_summary.ilike(like),
                SupportTicket.contact_info.ilike(like),
            )
        )
    count_stmt = select(func.count(SupportTicket.id))
    base = select(SupportTicket)
    if conditions:
        count_stmt = count_stmt.where(*conditions)
        base = base.where(*conditions)

    total = int((await db.execute(count_stmt)).scalar_one())
    rows = (
        (
            await db.execute(
                base.order_by(SupportTicket.id.desc()).offset((page - 1) * page_size).limit(page_size)
            )
        )
        .scalars()
        .all()
    )
    return AdminTicketListOut(
        items=[AdminTicketOut.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@tickets_router.patch("/{ticket_id}", response_model=AdminTicketOut, summary="更新工单状态")
async def update_ticket(
    ticket_id: int,
    payload: TicketUpdateRequest,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminTicketOut:
    ticket = await db.get(SupportTicket, ticket_id)
    if ticket is None:
        raise NotFound("工单不存在")
    ticket.status = payload.status
    await db.commit()
    await db.refresh(ticket)
    return AdminTicketOut.model_validate(ticket)
