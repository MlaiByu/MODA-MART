from pydantic import BaseModel, Field

from app.core.storage import public_url

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}


class PresignRequest(BaseModel):
    file_name: str = Field(min_length=1, max_length=255)
    content_type: str = "image/jpeg"


class PresignResponse(BaseModel):
    # 客户端直接 PUT 文件到该地址
    upload_url: str
    object_name: str
    public_url: str
    expires_in: int


class AssetUrlRequest(BaseModel):
    object_name: str = Field(min_length=1, max_length=512)


class AssetUrlResponse(BaseModel):
    object_name: str
    public_url: str

    @classmethod
    def build(cls, object_name: str) -> "AssetUrlResponse":
        return cls(object_name=object_name, public_url=public_url(object_name))
