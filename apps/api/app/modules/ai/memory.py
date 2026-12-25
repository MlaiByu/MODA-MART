"""AI 会话记忆：每个 session_id 保留最近 10 轮，存 Redis List，TTL 24 小时。

只保存 user / assistant 的最终文本（不存工具调用细节），足够支撑多轮追问。
Redis 不可用时退化为进程内字典，功能不中断。
"""

import json
from collections import deque

from app.core import redis as redis_store
from app.core.config import settings

_fallback: dict[str, deque[dict]] = {}


def _limit() -> int:
    return 2 * settings.ai_session_max_turns


async def load(session_id: str) -> list[dict]:
    try:
        raw = await redis_store.redis_client.lrange(redis_store.session_key(session_id), 0, -1)
        return [json.loads(item) for item in raw]
    except Exception:  # noqa: BLE001
        return list(_fallback.get(session_id, []))


async def append(session_id: str, messages: list[dict]) -> None:
    keep = _limit()
    key = redis_store.session_key(session_id)
    try:
        pipe = redis_store.redis_client.pipeline()
        pipe.rpush(key, *[json.dumps(m, ensure_ascii=False) for m in messages])
        pipe.ltrim(key, -keep, -1)
        pipe.expire(key, settings.ai_session_ttl_seconds)
        await pipe.execute()
    except Exception:  # noqa: BLE001
        queue = _fallback.setdefault(session_id, deque(maxlen=keep))
        queue.extend(messages)


async def clear(session_id: str) -> None:
    _fallback.pop(session_id, None)
    try:
        await redis_store.redis_client.delete(redis_store.session_key(session_id))
    except Exception:  # noqa: BLE001
        pass
