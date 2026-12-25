"""异步索引任务：重算 Embedding 写入 pgvector，并同步 Meilisearch。

Worker 消费 catalog.reindex 时调用；RabbitMQ 不可用时 API 进程内兜底执行。
"""

import asyncio
import logging
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.messaging import ROUTING_REINDEX, bus
from app.models import KnowledgeDoc, Product, ProductEmbedding
from app.modules.ai.embeddings import embedder
from app.modules.catalog.service import invalidate_cache, product_content_text
from app.modules.search import service as search_service

logger = logging.getLogger("moda.ai.jobs")


async def reindex_products(db: AsyncSession, product_ids: list[int] | None = None) -> int:
    stmt = select(Product)
    if product_ids:
        stmt = stmt.where(Product.id.in_(product_ids))
    products = (await db.execute(stmt)).scalars().all()
    if not products:
        return 0
    texts = [product_content_text(product) for product in products]
    vectors = await embedder.embed(texts)
    values = [
        {"product_id": product.id, "content_text": text, "embedding": vector}
        for product, text, vector in zip(products, texts, vectors, strict=True)
    ]
    stmt = pg_insert(ProductEmbedding).values(values)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=[ProductEmbedding.product_id],
            set_={"content_text": stmt.excluded.content_text, "embedding": stmt.excluded.embedding, "updated_at": func.now()},
        )
    )
    await db.commit()
    await search_service.sync_products(db)
    await invalidate_cache()
    return len(products)


async def reindex_knowledge(db: AsyncSession, doc_ids: list[int] | None = None) -> int:
    stmt = select(KnowledgeDoc)
    if doc_ids:
        stmt = stmt.where(KnowledgeDoc.id.in_(doc_ids))
    docs = (await db.execute(stmt)).scalars().all()
    if not docs:
        return 0
    texts = [f"{doc.title}。{doc.keywords}。{doc.content}" for doc in docs]
    vectors = await embedder.embed(texts)
    for doc, _text, vector in zip(docs, texts, vectors, strict=True):
        doc.embedding = vector
    await db.commit()
    return len(docs)


async def reindex_catalog(db: AsyncSession, payload: dict[str, Any] | None = None) -> dict[str, int]:
    """catalog.reindex 消费者入口：kind = products | knowledge | all。"""
    kind = (payload or {}).get("kind", "all")
    ids = (payload or {}).get("ids")
    done: dict[str, int] = {}
    if kind in {"products", "all"}:
        done["products"] = await reindex_products(db, ids if kind == "products" else None)
    if kind in {"knowledge", "all"}:
        done["knowledge"] = await reindex_knowledge(db, ids if kind == "knowledge" else None)
    if kind == "all":
        await search_service.sync_stores(db)
    return done


async def schedule_reindex(kind: str, ids: list[int] | None = None) -> bool:
    """商品或 FAQ 变更后发布异步重建任务；RabbitMQ 不可用时进程内执行。"""
    payload = {"kind": kind, "ids": ids}
    if await bus.publish(ROUTING_REINDEX, payload):
        return True

    async def _fallback() -> None:
        from app.core.db import AsyncSessionLocal

        async with AsyncSessionLocal() as session:
            try:
                await reindex_catalog(session, payload)
            except Exception as exc:  # noqa: BLE001
                logger.warning("进程内重建索引失败：%s", exc)

    asyncio.create_task(_fallback())
    return False
