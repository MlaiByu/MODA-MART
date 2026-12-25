"""pgvector 余弦相似度检索：商品向量与知识库向量。"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import KnowledgeDoc, ProductEmbedding
from app.modules.ai.embeddings import embedder


async def search_products(db: AsyncSession, query: str, limit: int = 50) -> list[tuple[int, float]]:
    """返回 (product_id, 余弦距离)，距离越小越相似。"""
    vector = (await embedder.embed([query]))[0]
    distance = ProductEmbedding.embedding.cosine_distance(vector)
    stmt = (
        select(ProductEmbedding.product_id, distance.label("distance"))
        .order_by(distance)
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    return [(int(product_id), float(dist)) for product_id, dist in rows]


async def search_knowledge(db: AsyncSession, question: str, limit: int = 3) -> list[tuple[KnowledgeDoc, float]]:
    vector = (await embedder.embed([question]))[0]
    distance = KnowledgeDoc.embedding.cosine_distance(vector)
    stmt = select(KnowledgeDoc, distance.label("distance")).order_by(distance).limit(limit)
    rows = (await db.execute(stmt)).all()
    return [(doc, float(dist)) for doc, dist in rows]
