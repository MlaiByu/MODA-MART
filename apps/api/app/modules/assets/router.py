"""资产：MinIO 预签名上传与 URL 生成。"""

from fastapi import APIRouter, Depends

from app.core import storage
from app.core.exceptions import BadRequest
from app.modules.auth.deps import get_current_user
from app.schemas.assets import (
    ALLOWED_CONTENT_TYPES,
    AssetUrlRequest,
    AssetUrlResponse,
    PresignRequest,
    PresignResponse,
)
from app.schemas.auth import AuthUser

router = APIRouter(prefix="/assets", tags=["assets"])


@router.post("/presign", response_model=PresignResponse, summary="获取预签名上传地址（客户端直接 PUT 到 MinIO）")
async def presign_upload(payload: PresignRequest, _user: AuthUser = Depends(get_current_user)) -> PresignResponse:
    if payload.content_type not in ALLOWED_CONTENT_TYPES:
        raise BadRequest("仅支持 JPG / PNG / WebP 图片")
    object_name = storage.object_name_for(payload.file_name, prefix="uploads")
    expires_in = 900
    try:
        upload_url = await storage.presigned_put_url(object_name, expires_in)
    except Exception as exc:  # noqa: BLE001
        raise BadRequest(f"对象存储暂不可用：{exc}") from exc
    return PresignResponse(
        upload_url=upload_url,
        object_name=object_name,
        public_url=storage.public_url(object_name),
        expires_in=expires_in,
    )


@router.post("/url", response_model=AssetUrlResponse, summary="由对象名生成对外访问 URL")
async def asset_url(payload: AssetUrlRequest) -> AssetUrlResponse:
    return AssetUrlResponse.build(payload.object_name)
