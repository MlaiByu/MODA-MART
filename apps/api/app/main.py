"""MODA MART API 入口：O2O 商场 + AI 客服 / 导购。"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.core import redis as redis_store
from app.core import storage
from app.core.config import API_DIR, settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import setup_logging
from app.core.messaging import bus
from app.modules.admin import router as admin_router
from app.modules.ai import router as ai_router
from app.modules.assets import router as assets_router
from app.modules.auth import router as auth_router
from app.modules.cart_order import router as cart_order_router
from app.modules.catalog import router as catalog_router
from app.modules.search import indexes as search_indexes
from app.modules.search import router as search_router
from app.modules.system import router as system_router

setup_logging()

# 生产环境禁止使用默认 JWT 密钥
if settings.is_production and settings.jwt_secret_key == "change-me-in-production":
    raise RuntimeError("生产环境必须配置 JWT_SECRET_KEY，禁止使用默认值")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # 中间件均为「尽力连接」：任一不可用只记录警告并降级，核心交易链路仍可启动
    await redis_store.ping()
    await search_indexes.ensure_indexes()
    await bus.connect()
    await storage.ensure_bucket()
    yield
    await bus.close()
    try:
        await redis_store.redis_client.aclose()
    except Exception:  # noqa: BLE001
        pass


app = FastAPI(
    title="MODA MART API",
    description="O2O 商场后端：商品 / 门店 / 库存 / 订单 / 搜索 / AI 客服与导购（SSE）。",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=f"{settings.api_prefix}/docs",
    redoc_url=None,
    openapi_url=f"{settings.api_prefix}/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
register_exception_handlers(app)

prefix = settings.api_prefix
app.include_router(system_router.router, prefix=prefix)
app.include_router(auth_router.router, prefix=prefix)
app.include_router(admin_router.router, prefix=prefix)
app.include_router(catalog_router.router, prefix=prefix)
app.include_router(cart_order_router.cart_router, prefix=prefix)
app.include_router(cart_order_router.router, prefix=prefix)
app.include_router(search_router.router, prefix=prefix)
app.include_router(ai_router.router, prefix=prefix)
app.include_router(assets_router.router, prefix=prefix)

# 本地兜底静态资源：MinIO 不可用时 seed 会把图片放到 static/seed/
static_dir = API_DIR / "static"
static_dir.mkdir(parents=True, exist_ok=True)
app.mount(f"{prefix}/static", StaticFiles(directory=static_dir), name="static")
