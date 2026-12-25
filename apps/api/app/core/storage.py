"""MinIO 对象存储：公共读桶 moda-assets、预签名上传、资产 URL。

minio 客户端是同步库，异步代码中通过 asyncio.to_thread 调用。
显式传入不带代理的连接池，避免本机 / 内网地址被系统代理劫持。
"""

import asyncio
import json
import logging
import re
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

import urllib3
from minio import Minio

from app.core.config import settings

logger = logging.getLogger("moda.storage")

READ_ONLY_POLICY = {
    "Version": "2012-10-17",
    "Statement": [
        {
            "Effect": "Allow",
            "Principal": {"AWS": ["*"]},
            "Action": ["s3:GetObject"],
            "Resource": [f"arn:aws:s3:::{settings.minio_bucket}/*"],
        }
    ],
}

_client: Minio | None = None
# MinIO 不可用时 seed 图片的本地兜底目录（由 /api/static/seed/ 对外提供）
LOCAL_SEED_DIR = Path(__file__).resolve().parents[2] / "static" / "seed"


def _get_client() -> Minio:
    global _client
    if _client is None:
        _client = Minio(
            settings.minio_endpoint,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure,
            http_client=urllib3.PoolManager(
                timeout=urllib3.Timeout(connect=3, read=20), retries=False, cert_reqs="CERT_NONE"
            ),
        )
    return _client


def public_url(object_name: str) -> str:
    """资产 URL：/assets/<object>，由 nginx（或 next dev 代理）转发到 MinIO。"""
    return f"{settings.minio_public_path}/{object_name.lstrip('/')}"


def _ensure_bucket() -> bool:
    client = _get_client()
    if not client.bucket_exists(settings.minio_bucket):
        client.make_bucket(settings.minio_bucket)
        client.set_bucket_policy(settings.minio_bucket, json.dumps(READ_ONLY_POLICY))
    return True


async def ensure_bucket() -> bool:
    """确保公共读桶存在（启动时与 seed 时调用，幂等）。"""
    try:
        return await asyncio.to_thread(_ensure_bucket)
    except Exception as exc:  # noqa: BLE001
        logger.warning("MinIO 不可用：%s", exc)
        return False


async def is_available() -> bool:
    return await ensure_bucket()


def _presigned_put(object_name: str, expires: int) -> str:
    _ensure_bucket()
    return _get_client().presigned_put_object(settings.minio_bucket, object_name, expires=timedelta(seconds=expires))


async def presigned_put_url(object_name: str, expires_seconds: int = 900) -> str:
    return await asyncio.to_thread(_presigned_put, object_name, expires_seconds)


def _upload_file(local_path: Path, object_name: str) -> bool:
    client = _get_client()
    _ensure_bucket()
    try:
        client.stat_object(settings.minio_bucket, object_name)
        return True  # 已存在则跳过，seed 可重复执行
    except Exception:  # noqa: BLE001
        pass
    content_type = "image/jpeg" if local_path.suffix.lower() in {".jpg", ".jpeg"} else "image/png"
    client.fput_object(settings.minio_bucket, object_name, str(local_path), content_type=content_type)
    return True


async def upload_file(local_path: Path, object_name: str) -> bool:
    try:
        return await asyncio.to_thread(_upload_file, local_path, object_name)
    except Exception as exc:  # noqa: BLE001
        logger.warning("上传 %s 失败：%s", object_name, exc)
        return False


def object_name_for(file_name: str, prefix: str = "uploads") -> str:
    """由原始文件名生成全局唯一、URL 安全的对象名。"""
    safe = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(file_name).name).strip("-") or "file"
    return f"{prefix}/{uuid.uuid4().hex[:12]}-{safe}"


def health() -> dict[str, Any]:
    try:
        _get_client().list_buckets()
        return {"ok": True}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


def _object_exists(object_name: str) -> bool:
    try:
        _get_client().stat_object(settings.minio_bucket, object_name)
        return True
    except Exception:  # noqa: BLE001
        return False


async def seed_asset_url(object_name: str) -> str:
    """种子资产（如首页 Hero 图）的访问地址：MinIO 中存在则走 /assets/...，否则回退到本地静态目录。"""
    try:
        if await asyncio.to_thread(_object_exists, object_name):
            return public_url(object_name)
    except Exception:  # noqa: BLE001
        pass
    if (LOCAL_SEED_DIR / object_name).exists():
        return f"{settings.api_prefix}/static/seed/{object_name}"
    return public_url(object_name)
