"""系统健康检查：各中间件连通性 + 当前 AI 模式。"""

from datetime import UTC, datetime

from fastapi import APIRouter
from sqlalchemy import text

from app.core import redis as redis_store
from app.core import storage
from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.core.messaging import bus
from app.modules.search import indexes as search_indexes
from app.schemas.common import HealthOut

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthOut, summary="健康检查")
async def health() -> HealthOut:
    database = False
    try:
        async with AsyncSessionLocal() as session:
            await session.execute(text("SELECT 1"))
            database = True
    except Exception:  # noqa: BLE001
        pass
    return HealthOut(
        status="ok" if database else "degraded",
        database=database,
        redis=await redis_store.ping(),
        meilisearch=bool(search_indexes.health().get("ok")),
        rabbitmq=await bus.connect(timeout=3),
        minio=bool(storage.health().get("ok")),
        llm="llm" if settings.llm_enabled else "rule",
        embedding="mock" if settings.use_mock_embedding else "openai",
        time=datetime.now(UTC),
    )
