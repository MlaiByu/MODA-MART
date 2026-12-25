from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.exceptions import Unauthorized
from app.core.rate_limit import rate_limit
from app.models import User
from app.modules.auth import service
from app.modules.auth.deps import _extract_token, get_current_user
from app.schemas.auth import AuthUser, LoginRequest, RegisterRequest, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


async def _to_out(db: AsyncSession, user_id: int) -> UserOut:
    entity = await db.get(User, user_id)
    if entity is None:
        raise Unauthorized("请先登录")
    return UserOut.model_validate(entity)


@router.post("/register", response_model=UserOut, status_code=201, summary="注册并登录")
async def register(payload: RegisterRequest, response: Response, db: AsyncSession = Depends(get_db)):
    user = await service.register(db, payload)
    service.issue_cookies(response, user)
    return UserOut.model_validate(user)


@router.post("/login", response_model=UserOut, summary="登录（Redis 滑动窗口限流保护）")
async def login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    _: None = Depends(rate_limit("login", settings.rate_limit_login_per_minute)),
):
    user = await service.authenticate(db, payload.email, payload.password)
    if user is None:
        raise Unauthorized("邮箱或密码错误")
    service.issue_cookies(response, user)
    return UserOut.model_validate(user)


@router.post("/refresh", response_model=UserOut, summary="用 Refresh Token 换发新的 Access / Refresh")
async def refresh(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    token = request.cookies.get(service.REFRESH_COOKIE)
    user = await service.user_from_refresh_token(db, token) if token else None
    if user is None:
        raise Unauthorized("登录已过期，请重新登录")
    service.issue_cookies(response, user)
    return UserOut.model_validate(user)


@router.post("/logout", status_code=204, summary="登出：清除 cookie 并吊销当前 Access Token")
async def logout(request: Request, response: Response) -> None:
    await service.revoke_access_token(_extract_token(request))
    service.clear_cookies(response)


@router.get("/me", response_model=UserOut, summary="当前登录用户")
async def me(user: AuthUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return await _to_out(db, user.id)
