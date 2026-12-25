"""运营后台接口：鉴权、工作台、商品 / 库存 / 订单 / 门店 / 知识库 / 工单。"""

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.core.exceptions import Forbidden, Unauthorized
from app.core.rate_limit import rate_limit
from app.models import User
from app.models.user import ADMIN_ROLES
from app.modules.admin import catalog, content, dashboard, orders, stores
from app.modules.admin.deps import get_current_admin
from app.modules.auth import service as auth_service
from app.modules.auth.deps import _extract_token
from app.schemas.auth import LoginRequest, UserOut

router = APIRouter(prefix="/admin", tags=["admin"])
auth_router = APIRouter(prefix="/auth", tags=["admin"])


@auth_router.post("/login", response_model=UserOut, summary="后台登录（仅 admin / operator）")
async def admin_login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    _: None = Depends(rate_limit("admin_login", settings.rate_limit_login_per_minute)),
) -> UserOut:
    user = await auth_service.authenticate(db, payload.email, payload.password)
    if user is None:
        raise Unauthorized("邮箱或密码错误")
    if user.role not in ADMIN_ROLES:
        raise Forbidden("该账号无后台访问权限")
    auth_service.issue_cookies(response, user)
    return UserOut.model_validate(user)


@auth_router.post("/logout", status_code=204, summary="后台登出：清除 cookie 并吊销当前 Access Token")
async def admin_logout(request: Request, response: Response) -> None:
    await auth_service.revoke_access_token(_extract_token(request))
    auth_service.clear_cookies(response)


@auth_router.get("/me", response_model=UserOut, summary="当前后台登录用户（每次请求查库校验角色与状态）")
async def admin_me(admin: User = Depends(get_current_admin)) -> UserOut:
    return UserOut.model_validate(admin)


router.include_router(auth_router)
router.include_router(dashboard.router)
router.include_router(catalog.products_router)
router.include_router(catalog.inventory_router)
router.include_router(orders.router)
router.include_router(stores.router)
router.include_router(content.knowledge_router)
router.include_router(content.tickets_router)
