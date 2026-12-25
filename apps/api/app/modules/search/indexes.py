"""Meilisearch 索引管理：products / stores 两个索引。

支持中英文模糊匹配，以及 floor、fulfillment_type、price、category 等分面过滤。
"""

import asyncio
import logging
import os
from collections.abc import Callable
from urllib.parse import urlparse

from meilisearch import Client

from app.core.config import settings

logger = logging.getLogger("moda.search")

PRODUCTS_INDEX = "products"
STORES_INDEX = "stores"

INDEX_SETTINGS: dict[str, dict[str, list[str]]] = {
    PRODUCTS_INDEX: {
        "searchableAttributes": ["name", "brand", "store_name", "category_name", "description"],
        "filterableAttributes": [
            "category",
            "floor",
            "price",
            "fulfillment_type",
            "store_id",
            "is_featured",
            "is_trending",
            "is_exclusive",
            "is_active",
        ],
        "sortableAttributes": ["price", "created_at", "id"],
    },
    STORES_INDEX: {
        "searchableAttributes": ["name", "category", "tagline", "floor"],
        "filterableAttributes": ["floor", "supports_pickup", "category"],
        "sortableAttributes": ["floor_order"],
    },
}


def get_client() -> Client:
    return Client(settings.meili_host, settings.meili_master_key or None)


async def run[T](fn: Callable[..., T], *args: object) -> T:
    """meilisearch 客户端是同步 HTTP 库，统一放到线程池执行。"""
    return await asyncio.to_thread(fn, *args)


def _ensure() -> bool:
    client = get_client()
    for uid, options in INDEX_SETTINGS.items():
        try:
            client.get_index(uid)
        except Exception:  # noqa: BLE001
            client.create_index(uid, options={"primaryKey": "id"})
        index = client.index(uid)
        for setter, value in (
            ("update_searchable_attributes", options["searchableAttributes"]),
            ("update_filterable_attributes", options["filterableAttributes"]),
            ("update_sortable_attributes", options["sortableAttributes"]),
        ):
            getattr(index, setter)(value)
    return True


async def ensure_indexes() -> bool:
    """创建并配置索引（幂等）。Meilisearch 不可用时返回 False。"""
    try:
        return await run(_ensure)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Meilisearch 不可用，搜索降级为数据库模糊查询：%s", exc)
        return False


async def replace_documents(index_uid: str, documents: list[dict]) -> bool:
    if not documents:
        return True
    try:
        await run(lambda: get_client().index(index_uid).add_documents(documents, primary_key="id"))
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("写入 Meilisearch 索引 %s 失败：%s", index_uid, exc)
        return False


async def delete_document(index_uid: str, document_id: int) -> bool:
    try:
        await run(lambda: get_client().index(index_uid).delete_document(document_id))
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("删除 Meilisearch 文档 %s/%s 失败：%s", index_uid, document_id, exc)
        return False


async def raw_search(index_uid: str, query: str, limit: int, **params) -> list[dict]:
    """返回命中文档列表（已去掉 _matchesPosition 等高亮信息）。"""

    def _search() -> list[dict]:
        result = get_client().index(index_uid).search(query, {"limit": limit, **params})
        hits = result.get("hits", []) if isinstance(result, dict) else []
        return [{k: v for k, v in hit.items() if not k.startswith("_")} for hit in hits]

    return await run(_search)


def health() -> dict[str, object]:
    try:
        return {"ok": True, "indexes": len(get_client().get_indexes())}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)}


def _bypass_proxy() -> None:
    """本机 / 内网的 Meilisearch 不走系统代理。"""
    host = urlparse(settings.meili_host).hostname
    if not host:
        return
    current = os.environ.get("NO_PROXY", os.environ.get("no_proxy", ""))
    if host not in {item.strip() for item in current.split(",")}:
        os.environ["NO_PROXY"] = f"{current},{host}" if current else host


_bypass_proxy()
