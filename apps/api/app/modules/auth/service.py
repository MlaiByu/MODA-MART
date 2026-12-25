"""注册 / 登录 / 刷新 / 登出。

Access 与 Refresh 均放在 httpOnly cookie：前端 JS 读不到，XSS 无法窃取；
脚本调试可用 Authorization: Bearer <access_token>。
"""

import asyncio
import time

from fastapi import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import redis as redis_store
from app.core.config import settings
from app.core.exceptions import Conflict
from app.core.security import (
    TOKEN_TYPE_ACCESS,
    TOKEN_TYPE_REFRESH,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    revocation_key,
    verify_password,
)
from app.models import User
from app.schemas.auth import RegisterRequest

ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"


async def register(db: AsyncSession, payload: RegisterRequest) -> User:
    existing = (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none()
    if existing is not None:
        raise Conflict("该邮箱已注册，请直接登录")
    user = User(email=payload.email, password_hash=hash_password(payload.password), name=payload.name.strip())
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


_DUMMY_HASH: str | None = None


async def authenticate(db: AsyncSession, email: str, password: str) -> User | None:
    """校验邮箱与密码；bcrypt 校验放到线程池，避免阻塞事件循环。"""
    global _DUMMY_HASH
    user = (await db.execute(select(User).where(User.email == email.strip().lower()))).scalar_one_or_none()
    if user is not None and not user.is_active:
        return None
    if _DUMMY_HASH is None:
        _DUMMY_HASH = await asyncio.to_thread(hash_password, "moda-mart-dummy-password")
    # 用户不存在时也做一次等价耗时的校验，避免通过响应时间枚举邮箱
    matched = await asyncio.to_thread(verify_password, password, user.password_hash if user else _DUMMY_HASH)
    return user if (user is not None and matched) else None


def issue_cookies(response: Response, user: User) -> None:
    response.set_cookie(
        ACCESS_COOKIE,
        create_access_token(user.id, user.name),
        max_age=settings.jwt_access_token_expire_minutes * 60,
        httponly=True,
        secure=settings.is_production,
        samesite="lax",
        path="/",
    )
    # Refresh 只允许发往 /api/auth/*，缩小暴露面
    response.set_cookie(
        REFRESH_COOKIE,
        create_refresh_token(user.id),
        max_age=settings.jwt_refresh_token_expire_days * 86400,
        httponly=True,
        secure=settings.is_production,
        samesite="lax",
        path="/api/auth",
    )


def clear_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")


async def user_from_refresh_token(db: AsyncSession, refresh_token: str) -> User | None:
    payload = decode_token(refresh_token, TOKEN_TYPE_REFRESH)
    if payload is None:
        return None
    user = await db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        return None
    return user


def token_ttl(token: str) -> int:
    """Access Token 的剩余有效秒数（用作吊销标记的过期时间）。"""
    payload = decode_token(token, TOKEN_TYPE_ACCESS)
    if payload is None:
        return 60
    return max(int(payload["exp"] - time.time()), 1)


async def revoke_access_token(token: str | None) -> None:
    """登出：把 Access Token 的 jti 写入 Redis 吊销名单，直到其自然过期。"""
    payload = decode_token(token, TOKEN_TYPE_ACCESS) if token else None
    if payload is None:
        return
    try:
        await redis_store.redis_client.set(revocation_key(payload["jti"]), "1", ex=token_ttl(token or ""))
    except Exception:  # noqa: BLE001
        pass  # Redis 不可用时仅清除 cookie
