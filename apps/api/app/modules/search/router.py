from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.modules.search import service
from app.schemas.search import SearchResponse

router = APIRouter(tags=["search"])


@router.get("/search", response_model=SearchResponse, summary="搜索商品与门店（Meilisearch）")
async def search(q: str = Query(min_length=1, max_length=100), limit: int = Query(default=6, ge=1, le=24), db: AsyncSession = Depends(get_db)) -> SearchResponse:
    return await service.search(db, q, limit)
