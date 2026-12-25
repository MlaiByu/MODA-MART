"""异步数据库引擎与会话。

pgvector 说明：未安装 numpy 时，pgvector 的 SQLAlchemy Vector 类型会把 embedding
以字符串形式写入、读出时解析为 list[float]，asyncpg 无需额外注册编解码器。
"""

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings

engine = create_async_engine(
    settings.database_url,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
)

AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    """FastAPI 依赖：请求级会话。

    注意：SSE 流式接口不使用本依赖，而是在生成器内部自行开会话（见 modules/ai/router.py）。
    """
    async with AsyncSessionLocal() as session:
        yield session
