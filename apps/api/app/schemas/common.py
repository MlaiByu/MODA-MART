"""Pydantic v2 DTO（请求 / 响应模型）。"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class HealthOut(BaseModel):
    status: str
    database: bool
    redis: bool
    meilisearch: bool
    rabbitmq: bool
    minio: bool
    llm: str
    embedding: str
    time: datetime = Field(default_factory=datetime.now)
