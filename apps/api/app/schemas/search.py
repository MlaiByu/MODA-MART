from pydantic import BaseModel

from app.schemas.catalog import ProductCard, StoreOut


class SearchResponse(BaseModel):
    query: str
    products: list[ProductCard]
    stores: list[StoreOut]
    engine: str  # meilisearch | postgres
