"""后台鉴权依赖：查库校验角色与账号状态。

角色不写入 JWT：每次后台请求都查库确认 role 与 is_active，降权 / 停用立即生效。
"""

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import redis as redis_store
from app.core.db import get_db
from app.core.exceptions import Forbidden, Unauthorized
from app.core.security import TOKEN_TYPE_ACCESS, decode_token, revocation_key
from app.models import User
from app.models.user import ADMIN_ROLES, ROLE_ADMIN
from app.modules.auth.deps import _extract_token


async def get_current_admin(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    token = _extract_token(request)
    if not token:
        raise Unauthorized("请先登录后台")
    payload = decode_token(token, TOKEN_TYPE_ACCESS)
    if payload is None:
        raise Unauthorized("登录已过期，请重新登录")

    revoked = False
    try:  # 登出后的令牌进入吊销名单；Redis 不可用时跳过检查
        revoked = bool(await redis_store.redis_client.exists(revocation_key(payload["jti"])))
    except Exception:  # noqa: BLE001
        pass
    if revoked:
        raise Unauthorized("登录已过期，请重新登录")

    user = await db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        raise Unauthorized("账号不存在或已停用")
    if user.role not in ADMIN_ROLES:
        raise Forbidden("无后台访问权限")
    return user


async def require_admin(admin: User = Depends(get_current_admin)) -> User:
    """更严格的后台鉴权：仅 admin 可执行门店写操作、删除等危险动作。"""
    if admin.role != ROLE_ADMIN:
        raise Forbidden("仅管理员可执行该操作")
    return admin
