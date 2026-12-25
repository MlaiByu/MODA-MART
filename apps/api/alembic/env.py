"""Alembic 迁移环境：复用应用的异步引擎与模型元数据。"""

import asyncio
from logging.config import fileConfig

from alembic import context
from pgvector.sqlalchemy import VECTOR
from sqlalchemy import pool, text
from sqlalchemy.engine import Connection

from app import models  # noqa: F401  确保全部模型注册到 metadata
from app.core.config import settings
from app.core.db import engine
from app.models.base import Base

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def render_item(type_: str, obj, autogen_context) -> str | bool | None:
    """把 pgvector 的 Vector 类型渲染为可导入的写法；其余类型返回 False 走默认渲染。"""
    if type_ == "type" and isinstance(obj, VECTOR):
        autogen_context.imports.add("from pgvector.sqlalchemy import Vector")
        return f"Vector({obj.dim})"
    return False


def run_migrations_offline() -> None:
    context.configure(
        url=settings.database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_item=render_item,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        render_item=render_item,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    async with engine.connect() as connection:
        # 数据卷已存在时 docker 的 init.sql 不会重跑，这里兜底开启 pgvector。
        # 必须先提交：否则 Alembic 会把它当作「外部事务」，迁移结束时整体回滚。
        await connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await connection.commit()
        await connection.run_sync(do_run_migrations)
    await engine.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
