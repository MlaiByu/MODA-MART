"""RabbitMQ 消息总线（aio-pika）。

拓扑（API 与 Worker 共用 declare_topology，幂等）：
- moda.events (direct)  : pickup.code / catalog.reindex 等即时任务
- order.delayed         : 无消费者，消息带 TTL；到期后死信到 moda.dlx
- moda.dlx (direct)     : 以 routing key order.cancel 投递到 order.cancel 队列，由 Worker 消费

连接失败时发布方法返回 False，调用方走进程内降级，保证 RabbitMQ 未启动也能下单。
"""

import asyncio
import json
import logging
import time
from datetime import timedelta
from typing import Any

import aio_pika
from aio_pika import DeliveryMode, ExchangeType, Message

from app.core.config import settings

logger = logging.getLogger("moda.messaging")

EXCHANGE_EVENTS = "moda.events"
EXCHANGE_DLX = "moda.dlx"
QUEUE_DELAYED = "order.delayed"
QUEUE_CANCEL = "order.cancel"
QUEUE_PICKUP_CODE = "pickup.code"
QUEUE_REINDEX = "catalog.reindex"

ROUTING_PICKUP_CODE = "pickup.code"
ROUTING_REINDEX = "catalog.reindex"


async def declare_topology(channel: aio_pika.abc.AbstractChannel) -> dict[str, aio_pika.abc.AbstractQueue]:
    dlx = await channel.declare_exchange(EXCHANGE_DLX, ExchangeType.DIRECT, durable=True)
    events = await channel.declare_exchange(EXCHANGE_EVENTS, ExchangeType.DIRECT, durable=True)

    delayed = await channel.declare_queue(
        QUEUE_DELAYED,
        durable=True,
        arguments={"x-dead-letter-exchange": EXCHANGE_DLX, "x-dead-letter-routing-key": QUEUE_CANCEL},
    )
    cancel = await channel.declare_queue(QUEUE_CANCEL, durable=True)
    await cancel.bind(dlx, routing_key=QUEUE_CANCEL)

    pickup_code = await channel.declare_queue(QUEUE_PICKUP_CODE, durable=True)
    await pickup_code.bind(events, routing_key=ROUTING_PICKUP_CODE)

    reindex = await channel.declare_queue(QUEUE_REINDEX, durable=True)
    await reindex.bind(events, routing_key=ROUTING_REINDEX)
    # 以队列名为 key 返回，API 与 Worker 都按队列名取用
    return {
        QUEUE_DELAYED: delayed,
        QUEUE_CANCEL: cancel,
        QUEUE_PICKUP_CODE: pickup_code,
        QUEUE_REINDEX: reindex,
    }


def _message(payload: dict[str, Any], delay_seconds: int | None = None) -> Message:
    message = Message(
        json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8"),
        delivery_mode=DeliveryMode.PERSISTENT,
        content_type="application/json",
        timestamp=int(time.time()),
    )
    if delay_seconds is not None:
        message.expiration = timedelta(seconds=delay_seconds)
    return message


class MessageBus:
    def __init__(self) -> None:
        self._connection: aio_pika.abc.AbstractRobustConnection | None = None
        self._channel: aio_pika.abc.AbstractChannel | None = None
        self._lock = asyncio.Lock()
        self._warned = False

    @property
    def available(self) -> bool:
        return self._channel is not None and not self._channel.is_closed

    async def connect(self, timeout: float = 5.0) -> bool:
        async with self._lock:
            if self.available:
                return True
            try:
                connection = await asyncio.wait_for(
                    aio_pika.connect_robust(settings.rabbitmq_url, reconnect_interval=3),
                    timeout=timeout,
                )
                channel = await connection.channel()
                await declare_topology(channel)
                self._connection, self._channel = connection, channel
                logger.info("RabbitMQ 已连接：%s", settings.rabbitmq_url.split("@")[-1])
                return True
            except Exception as exc:
                if not self._warned:
                    logger.warning("RabbitMQ 不可用，异步任务降级为进程内执行：%s", exc)
                    self._warned = True
                self._connection = self._channel = None
                return False

    async def close(self) -> None:
        if self._connection is not None:
            try:
                await self._connection.close()
            except Exception:  # noqa: BLE001
                pass
        self._connection = self._channel = None

    async def publish(self, routing_key: str, payload: dict[str, Any]) -> bool:
        """经 moda.events 交换机发布即时任务。"""
        if not self.available and not await self.connect():
            return False
        try:
            exchange = await self._channel.declare_exchange(EXCHANGE_EVENTS, ExchangeType.DIRECT, durable=True)
            await exchange.publish(_message(payload), routing_key=routing_key)
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning("消息发布失败（%s）：%s", routing_key, exc)
            self._channel = self._connection = None
            return False

    async def publish_delayed(self, queue: str, payload: dict[str, Any], delay_seconds: int) -> bool:
        """投递到无消费者的延迟队列，TTL 到期后死信到目标队列。"""
        if not self.available and not await self.connect():
            return False
        try:
            await self._channel.default_exchange.publish(
                _message(payload, delay_seconds=delay_seconds), routing_key=queue
            )
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning("延迟消息发布失败（%s）：%s", queue, exc)
            self._channel = self._connection = None
            return False


bus = MessageBus()
