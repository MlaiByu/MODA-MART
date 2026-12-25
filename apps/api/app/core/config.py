"""应用配置：所有环境差异通过环境变量 / .env 注入，密钥不入库。"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# apps/api/app/core/config.py -> apps/api/app/core -> app -> api -> apps -> 仓库根
API_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = API_DIR.parents[1]
# 种子图片素材（随仓库分发，seed 时上传到 MinIO）
SEED_ASSET_DIR = API_DIR / "seed_assets"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", API_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ---------- 应用 ----------
    app_name: str = "moda-mart"
    app_env: str = "dev"
    debug: bool = True
    api_prefix: str = "/api"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ---------- PostgreSQL 16 + pgvector ----------
    database_url: str = "postgresql+asyncpg://moda:moda@127.0.0.1:5432/moda_mart"
    # 向量维度，必须与 EMBEDDING_MODEL 的输出维度一致
    embedding_dim: int = 1536

    # ---------- Redis 7 ----------
    redis_url: str = "redis://127.0.0.1:6379/0"
    cache_ttl: int = 300

    # ---------- Meilisearch ----------
    meili_host: str = "http://127.0.0.1:7700"
    meili_master_key: str = ""

    # ---------- RabbitMQ ----------
    rabbitmq_url: str = "amqp://moda:moda@127.0.0.1:5672/"

    # ---------- MinIO ----------
    minio_endpoint: str = "127.0.0.1:9000"
    minio_access_key: str = "moda"
    minio_secret_key: str = "moda12345"
    minio_bucket: str = "moda-assets"
    minio_secure: bool = False
    # 对外访问路径：nginx 将 /assets/* 反代到 minio:9000/<bucket>/*
    minio_public_path: str = "/assets"

    # ---------- 大模型（OpenAI 兼容端点：OpenAI / DeepSeek / 通义千问 / Gemini） ----------
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"
    llm_temperature: float = 0.3
    llm_timeout: float = 60.0
    embedding_model: str = "text-embedding-3-small"
    embedding_timeout: float = 30.0
    # auto：未配置 LLM_API_KEY 时自动启用 Mock Embedding；true：强制 Mock；false：必须用真实接口
    embedding_mock: str = "auto"

    # ---------- JWT Access / Refresh ----------
    jwt_secret_key: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 15
    jwt_refresh_token_expire_days: int = 7
    bcrypt_rounds: int = 12

    # ---------- 后台账号（seed 初始化：admin 全量 / operator 日常运营） ----------
    admin_email: str = "admin@modamart.shop"
    admin_password: str = "moda-admin-123"
    operator_email: str = "operator@modamart.shop"
    operator_password: str = "moda-operator-123"

    # ---------- 业务参数 ----------
    # 未支付自动关单时长（死信延迟消息 TTL）：15 分钟
    order_cancel_delay_seconds: int = 900
    rate_limit_login_per_minute: int = 10
    rate_limit_ai_chat_per_minute: int = 20
    # AI 会话记忆：保留最近 10 轮，24 小时过期
    ai_session_max_turns: int = 10
    ai_session_ttl_seconds: int = 86400
    # 单轮对话内最多执行几轮工具调用
    ai_max_tool_rounds: int = 4

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() == "prod"

    @property
    def llm_enabled(self) -> bool:
        return bool(self.llm_api_key)

    @property
    def use_mock_embedding(self) -> bool:
        flag = self.embedding_mock.strip().lower()
        if flag == "true":
            return True
        if flag == "false":
            return False
        return not self.llm_api_key


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
