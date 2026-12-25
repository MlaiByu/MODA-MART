"""基于 Redis Lua 滑动窗口的限流依赖。

用法：Depends(rate_limit("ai_chat", limit=settings.rate_limit_ai_chat_per_minute))
以「维度 + 客户端 IP」为 key，窗口内超过 limit 次即返回 429。
"""

import time
import uuid
from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request

from app.core import redis as redis_store
from app.core.exceptions import RateLimited

# KEYS[1] 限流 key；ARGV: 窗口毫秒、上限、当前毫秒、唯一成员
_SLIDING_WINDOW_LUA = """
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, tonumber(ARGV[3]) - tonumber(ARGV[1]))
local count = redis.call('ZCARD', KEYS[1])
if count < tonumber(ARGV[2]) then
  redis.call('ZADD', KEYS[1], ARGV[3], ARGV[4])
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  return 1
end
return 0
"""


def client_ip(request: Request) -> str:
    """取代理链中最后一个地址（nginx $proxy_add_x_forwarded_for 追加的真实客户端 IP）。

    不能取第一个：客户端可以伪造 X-Forwarded-For 的首段来绕过限流。
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    parts = [part.strip() for part in forwarded.split(",") if part.strip()]
    if parts:
        return parts[-1]
    return request.client.host if request.client else "unknown"


def rate_limit(scope: str, limit: int, window_seconds: int = 60) -> Callable[..., Coroutine[Any, Any, None]]:
    async def dependency(request: Request) -> None:
        key = f"mm:rl:{scope}:{client_ip(request)}"
        now_ms = int(time.time() * 1000)
        try:
            allowed = await redis_store.redis_client.eval(
                _SLIDING_WINDOW_LUA, 1, key, window_seconds * 1000, limit, now_ms, uuid.uuid4().hex
            )
        except Exception as exc:  # Redis 不可用时放行，不因限流组件故障阻断业务
            redis_store._warn(exc)
            return
        if not allowed:
            raise RateLimited("请求过于频繁，请稍后再试", headers={"Retry-After": str(window_seconds)})

    return dependency
