"""安全鉴权：bcrypt 密码哈希 + JWT Access / Refresh 双令牌。

Access 放在 httpOnly cookie（也可用 Authorization: Bearer），Refresh 只放 httpOnly cookie。
令牌中的 user_id 是查询订单等私有数据时的唯一身份来源，绝不信任模型入参。
"""

import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import settings

TOKEN_TYPE_ACCESS = "access"
TOKEN_TYPE_REFRESH = "refresh"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt(rounds=settings.bcrypt_rounds)).decode()


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], password_hash.encode("utf-8"))
    except ValueError:
        return False


def _encode(user_id: int, token_type: str, lifetime: timedelta, extra: dict | None = None) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + lifetime).timestamp()),
        "jti": uuid.uuid4().hex,
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def create_access_token(user_id: int, name: str = "") -> str:
    return _encode(
        user_id,
        TOKEN_TYPE_ACCESS,
        timedelta(minutes=settings.jwt_access_token_expire_minutes),
        {"name": name},
    )


def create_refresh_token(user_id: int) -> str:
    return _encode(user_id, TOKEN_TYPE_REFRESH, timedelta(days=settings.jwt_refresh_token_expire_days))


def decode_token(token: str, expected_type: str) -> dict | None:
    """校验签名、有效期与类型；返回 payload，失败返回 None。"""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "sub", "type"]},
        )
    except jwt.PyJWTError:
        return None
    if payload.get("type") != expected_type or not str(payload.get("sub", "")).isdigit():
        return None
    return payload


def revocation_key(jti: str) -> str:
    """登出后剩余有效期的吊销标记，由 auth 模块写入 Redis。"""
    return f"mm:jwt:revoked:{jti}"
