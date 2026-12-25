"""Redis 客户端：缓存、分布式锁、限流、AI 会话记忆共用一个连接池。

所有工具函数对连接失败"软降级"（返回 None / False 并记录一次警告），
保证 Redis 未启动时核心交易链路仍可运行，只是失去缓存与限流。
"""

import json
import logging
from typing import Any

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import settings

logger = logging.getLogger("moda.redis")
_warned = False

redis_client: Redis = Redis.from_url(
    settings.redis_url,
    encoding="utf-8",
    decode_responses=True,
    max_connections=50,
)


def cache_key(*parts: object) -> str:
    return "mm:cache:" + ":".join(str(p) for p in parts)


def session_key(session_id: str) -> str:
    return f"mm:ai:session:{session_id}:messages"


def _warn(exc: Exception) -> None:
    global _warned
    if not _warned:
        logger.warning("Redis 不可用，缓存/限流/会话记忆降级为关闭：%s", exc)
        _warned = True


async def ping() -> bool:
    try:
        return await redis_client.ping()
    except (RedisError, OSError) as exc:
        _warn(exc)
        return False


async def cache_get(key: str) -> Any | None:
    try:
        raw = await redis_client.get(key)
    except (RedisError, OSError) as exc:
        _warn(exc)
        return None
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


async def cache_set(key: str, value: Any, ttl: int | None = None) -> None:
    try:
        await redis_client.set(key, json.dumps(value, ensure_ascii=False, default=str), ex=ttl or settings.cache_ttl)
    except (RedisError, OSError) as exc:
        _warn(exc)


async def cache_delete(*keys: str) -> None:
    if not keys:
        return
    try:
        await redis_client.delete(*keys)
    except (RedisError, OSError) as exc:
        _warn(exc)
