# apps/api Dockerfile —— API 与 Worker 共用同一镜像
# 构建上下文为仓库根目录：docker compose --profile full build
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    UV_COMPILE_BYTECODE=1

WORKDIR /app

RUN pip install --no-cache-dir uv

# 先装依赖（利用 Docker 层缓存），再拷贝源码
COPY apps/api/pyproject.toml apps/api/uv.lock ./apps/api/
RUN cd apps/api && uv sync --frozen --no-install-project --no-dev

COPY apps/api ./apps/api
COPY apps/worker ./apps/worker

ENV PATH="/app/apps/api/.venv/bin:$PATH" \
    PYTHONPATH="/app/apps/api:/app/apps/worker"

WORKDIR /app/apps/api
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
