"""RabbitMQ 消费者进程（共用 apps/api 的核心模块）。

消费三个队列：
- order.cancel      下单 15 分钟后仍未支付：自动关单并释放 reserved_stock
                    （消息在 order.delayed 队列中到期后，经死信交换机投递到这里）
- pickup.code       支付成功后：异步生成 6 位自提核销码并触发通知
- catalog.reindex   商品 / FAQ 变更后：异步重算 Embedding 写入 pgvector，并同步 Meilisearch

运行（在 apps/api 的虚拟环境中，仓库根目录下）：
    cd apps/api && .venv/Scripts/python.exe -m worker.main
"""

import asyncio
import json
import logging
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

# 共用 apps/api 的 app 包（models / services / jobs）
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

import aio_pika  # noqa: E402
from aio_pika.abc import AbstractIncomingMessage  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.db import AsyncSessionLocal  # noqa: E402
from app.core.logging import setup_logging  # noqa: E402
from app.core.messaging import (  # noqa: E402
    QUEUE_CANCEL,
    QUEUE_PICKUP_CODE,
    QUEUE_REINDEX,
    declare_topology,
)
from app.modules.ai.jobs import reindex_catalog  # noqa: E402
from app.modules.cart_order.service import (  # noqa: E402
    cancel_expired_order,
    generate_pickup_code,
)

logger = logging.getLogger("moda.worker")

Handler = Callable[[dict[str, Any]], Awaitable[object]]


async def handle_cancel(payload: dict[str, Any]) -> str:
    async with AsyncSessionLocal() as db:
        result = await cancel_expired_order(db, int(payload["order_id"]))
    logger.info("延迟关单 order_id=%s -> %s", payload.get("order_id"), result)
    return str(result)


async def handle_pickup_code(payload: dict[str, Any]) -> None:
    async with AsyncSessionLocal() as db:
        code = await generate_pickup_code(db, int(payload["order_id"]))
    logger.info("自提核销码 order_id=%s -> %s", payload.get("order_id"), code or "skipped")


async def handle_reindex(payload: dict[str, Any]) -> None:
    async with AsyncSessionLocal() as db:
        result = await reindex_catalog(db, payload)
    logger.info("索引重建 %s -> %s", payload, result)


HANDLERS: dict[str, Handler] = {
    QUEUE_CANCEL: handle_cancel,
    QUEUE_PICKUP_CODE: handle_pickup_code,
    QUEUE_REINDEX: handle_reindex,
}


def make_consumer(queue_name: str) -> Callable[[AbstractIncomingMessage], Awaitable[None]]:
    handler = HANDLERS[queue_name]

    async def consume(message: AbstractIncomingMessage) -> None:
        try:
            payload = json.loads(message.body or b"{}")
        except json.JSONDecodeError:
            logger.exception("消息格式错误，丢弃：%s", message.body[:200])
            await message.reject(requeue=False)
            return
        try:
            await handler(payload)
            await message.ack()
        except Exception:  # noqa: BLE001
            # 任务均幂等且有进程内兜底，失败不重入队列，避免死循环
            logger.exception("处理队列 %s 的消息失败：%s", queue_name, payload)
            await message.nack(requeue=False)

    return consume


async def main() -> None:
    setup_logging()
    connection = await aio_pika.connect_robust(settings.rabbitmq_url, reconnect_interval=3)
    channel = await connection.channel()
    await channel.set_qos(prefetch_count=4)
    queues = await declare_topology(channel)
    for queue_name, queue in queues.items():
        if queue_name in HANDLERS:
            await queue.consume(make_consumer(queue_name))
    logger.info("Worker 已启动，监听队列：%s", ", ".join(HANDLERS))
    await asyncio.Future()  # 常驻


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("Worker 已停止")
