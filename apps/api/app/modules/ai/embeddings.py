"""Embedding：优先调用 OpenAI 兼容的 /embeddings；未配置 Key 时使用确定性 Mock 向量。

Mock 向量是「词袋哈希」：英文按词、中文按字与二字组合做带符号的特征哈希，再 L2 归一化。
它没有语义泛化能力，但能让 pgvector 检索链路在本地无 Key 时完整跑通；
配置 LLM_API_KEY 后自动切换为真实模型（EMBEDDING_MOCK=auto）。
"""

import asyncio
import hashlib
import logging
import math
import re

from openai import AsyncOpenAI

from app.core.config import settings

logger = logging.getLogger("moda.embeddings")

_WORD_RE = re.compile(r"[a-z0-9]+")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]+")


def _bucket(feature: str, dim: int) -> tuple[int, float]:
    digest = hashlib.md5(feature.encode("utf-8")).digest()
    value = int.from_bytes(digest[:8], "big")
    return value % dim, (1.0 if value >> 31 & 1 else -1.0)


def mock_embedding(text: str) -> list[float]:
    dim = settings.embedding_dim
    counts: dict[int, float] = {}

    def add(feature: str, weight: float) -> None:
        index, sign = _bucket(feature, dim)
        counts[index] = counts.get(index, 0.0) + weight * sign

    lowered = text.lower()
    for word in _WORD_RE.findall(lowered):
        add("w:" + word, 1.5)
    for run in _CJK_RE.findall(lowered):
        for char in run:
            add("c:" + char, 0.5)
        for left, right in zip(run, run[1:], strict=False):
            add("b:" + left + right, 1.5)

    norm = math.sqrt(sum(value * value for value in counts.values())) or 1.0
    vector = [0.0] * dim
    for index, value in counts.items():
        vector[index] = value / norm
    if not counts:
        vector[0] = 1.0
    return vector


class EmbeddingClient:
    def __init__(self) -> None:
        self._client: AsyncOpenAI | None = None

    @property
    def mode(self) -> str:
        return "mock" if settings.use_mock_embedding else "openai"

    def _openai(self) -> AsyncOpenAI:
        if self._client is None:
            self._client = AsyncOpenAI(
                base_url=settings.llm_base_url,
                api_key=settings.llm_api_key or "not-set",
                timeout=settings.embedding_timeout,
                max_retries=1,
            )
        return self._client

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if self.mode == "mock":
            return [mock_embedding(text) for text in texts]
        last_error: Exception | None = None
        for _ in range(2):
            try:
                response = await asyncio.wait_for(
                    self._openai().embeddings.create(model=settings.embedding_model, input=texts),
                    timeout=settings.embedding_timeout,
                )
                vectors = [item.embedding for item in sorted(response.data, key=lambda item: item.index)]
                if len(vectors) != len(texts) or len(vectors[0]) != settings.embedding_dim:
                    raise RuntimeError(
                        f"Embedding 维度 {len(vectors[0])} 与 EMBEDDING_DIM={settings.embedding_dim} 不一致，"
                        "请修改 EMBEDDING_DIM 或更换 EMBEDDING_MODEL"
                    )
                return vectors
            except Exception as exc:  # noqa: BLE001
                last_error = exc
        raise RuntimeError(
            f"Embedding 调用失败：{last_error}。请检查 LLM_API_KEY / EMBEDDING_MODEL，"
            "或设置 EMBEDDING_MOCK=true 使用 Mock 向量"
        ) from last_error


embedder = EmbeddingClient()
