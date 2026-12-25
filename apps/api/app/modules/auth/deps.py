"""FastAPI 鉴权依赖：从 httpOnly cookie 或 Bearer 头解析 Access Token。

只信任 JWT 签名与有效期，不信任任何请求体里的 user_id。
"""

from fastapi import Depends, Request

from app.core import redis as redis_store
from app.core.exceptions import Unauthorized
from app.core.security import TOKEN_TYPE_ACCESS, decode_token, revocation_key
from app.schemas.auth import AuthUser


def _extract_token(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        return header[7:].strip()
    return request.cookies.get("access_token")


async def get_optional_user(request: Request) -> AuthUser | None:
    token = _extract_token(request)
    if not token:
        return None
    payload = decode_token(token, TOKEN_TYPE_ACCESS)
    if payload is None:
        return None
    try:  # 登出后的令牌进入吊销名单；Redis 不可用时跳过检查
        if await redis_store.redis_client.exists(revocation_key(payload["jti"])):
            return None
    except Exception:  # noqa: BLE001
        pass
    return AuthUser(id=int(payload["sub"]), name=str(payload.get("name", "")))


async def get_current_user(user: AuthUser | None = Depends(get_optional_user)) -> AuthUser:
    if user is None:
        raise Unauthorized("请先登录")
    return user
