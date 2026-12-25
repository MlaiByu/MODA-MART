"""端到端冒烟脚本：商城主链路 + AI 导购 / 客服链路（无需 pytest）。

用法（先启动中间件、API 与 Worker）：
    cd apps/api && .venv/Scripts/python.exe -m scripts.smoke [--base http://127.0.0.1:8000]
"""

import argparse
import asyncio
import json
import sys
import time
import uuid
from typing import Any

import httpx

CHECKS: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: Any = "") -> None:
    CHECKS.append((ok, label))
    print(f"  {'PASS' if ok else 'FAIL'}  {label}" + (f"  -> {detail}" if detail != "" else ""))


class Stream:
    """解析 text/event-stream：按空行切分事件，返回 (event, data)。"""

    def __init__(self, lines: list[str]):
        self.events: list[tuple[str, dict[str, Any]]] = []
        event, data_lines = "message", []
        for line in lines:
            if not line.strip():
                if data_lines:
                    self.events.append((event, json.loads("\n".join(data_lines))))
                event, data_lines = "message", []
            elif line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            self.events.append((event, json.loads("\n".join(data_lines))))

    def of(self, name: str) -> list[dict[str, Any]]:
        return [data for event, data in self.events if event == name]

    def text(self) -> str:
        return "".join(item["text"] for item in self.of("delta"))


async def chat(client: httpx.AsyncClient, message: str, session_id: str | None = None) -> Stream:
    payload: dict[str, Any] = {"message": message}
    if session_id:
        payload["session_id"] = session_id
    started = time.perf_counter()
    lines: list[str] = []
    async with client.stream("POST", "/api/ai/chat", json=payload, timeout=60) as response:
        response.raise_for_status()
        first = True
        async for line in response.aiter_lines():
            if first:
                # 首个事件到达耗时：用于确认流式输出没有等到全部生成才返回
                print(f"      [sse] first event after {time.perf_counter() - started:.2f}s")
                first = False
            lines.append(line)
    return Stream(lines)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    parser.add_argument("--email", default="demo@modamart.shop")
    parser.add_argument("--password", default="moda12345")
    args = parser.parse_args()

    async with httpx.AsyncClient(base_url=args.base) as client:
        print("== 1. 健康检查与首页 ==")
        health = (await client.get("/api/health")).json()
        check(all(health[k] for k in ("database", "redis", "meilisearch", "rabbitmq", "minio")), "中间件全部连通", health)
        home = (await client.get("/api/home")).json()
        check(len(home["featured"]) >= 4 and home["hero"]["image_left"], "首页返回精选商品与 Hero 图")

        print("== 2. 搜索（Meilisearch）==")
        search = (await client.get("/api/search", params={"q": "headphon"})).json()
        check(search["engine"] == "meilisearch" and any("Headphones" in p["name"] for p in search["products"]), "容错搜索 headphon -> Headphones")

        print("== 3. 登录 / 购物袋 / 下单 / 支付 / 核销 ==")
        response = await client.post("/api/auth/login", json={"email": args.email, "password": args.password})
        check(response.status_code == 200, "登录（httpOnly cookie）")
        coat = (await client.get("/api/products/tailored-autumn-trench-coat")).json()
        vase = (await client.get("/api/products/scandi-ceramic-sculptural-vase")).json()
        before = vase["skus"][0]["available"]
        await client.post("/api/cart/items", json={"sku_id": coat["skus"][2]["id"], "quantity": 1})
        await client.post("/api/cart/items", json={"sku_id": vase["skus"][0]["id"], "quantity": 2})
        over = await client.post("/api/cart/items", json={"sku_id": vase["skus"][0]["id"], "quantity": 999})
        check(over.status_code == 409, "超出库存加购被拒绝（409）")

        key = uuid.uuid4().hex
        body = {"fulfillment_type": "pickup", "contact_name": "Ava Chen", "contact_phone": "13800000000"}
        first = await client.post("/api/orders", json=body, headers={"Idempotency-Key": key})
        second = await client.post("/api/orders", json=body, headers={"Idempotency-Key": key})
        check(first.status_code == 201 and second.json()["order_no"] == first.json()["order_no"], "幂等键重复提交返回同一订单")
        order_no = first.json()["order_no"]

        reserved = (await client.get("/api/products/scandi-ceramic-sculptural-vase")).json()["skus"][0]["available"]
        check(reserved == before - 2, "下单后预占库存", f"{before} -> {reserved}")

        paid = (await client.post(f"/api/orders/{order_no}/pay")).json()
        check(paid["status"] == "paid", "模拟支付 pending_payment -> paid")
        pickup_code = None
        for _ in range(20):
            pickup_code = (await client.get(f"/api/orders/{order_no}")).json().get("pickup_code")
            if pickup_code:
                break
            await asyncio.sleep(0.5)
        check(bool(pickup_code and len(pickup_code) == 6), "Worker 异步生成 6 位自提核销码", pickup_code)
        sold = (await client.get("/api/products/scandi-ceramic-sculptural-vase")).json()["skus"][0]["available"]
        check(sold == before - 2, "支付后预占转为实际扣减", f"{reserved} -> {sold}")
        redeemed = await client.post(f"/api/orders/{order_no}/redeem", json={"pickup_code": pickup_code})
        check(redeemed.status_code == 200 and redeemed.json()["status"] == "picked_up", "自提核销 paid -> picked_up")
        bad = await client.post(f"/api/orders/{order_no}/redeem", json={"pickup_code": "000000"})
        check(bad.status_code == 409, "错误核销码被拒绝")

        print("== 4. 超时未支付自动关单（延迟队列 -> 死信 -> Worker）==")
        await client.post("/api/cart/items", json={"sku_id": coat["skus"][1]["id"], "quantity": 1})
        pending = (await client.post("/api/orders", json=body)).json()
        check(pending["status"] == "pending_payment" and pending["expires_at"], "下单进入待支付并带关单时间")

        sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))
        import aio_pika  # noqa: PLC0415
        from sqlalchemy import select  # noqa: PLC0415

        from app.core.config import settings  # noqa: PLC0415
        from app.core.db import AsyncSessionLocal  # noqa: PLC0415
        from app.core.messaging import EXCHANGE_DLX, QUEUE_CANCEL, QUEUE_DELAYED  # noqa: PLC0415
        from app.models import Order  # noqa: PLC0415

        # 4.1 下单后 order.delayed 队列应收到一条带 TTL 的消息（RabbitMQ 管理接口核对）
        rabbit_host = settings.rabbitmq_url.split("@")[-1].rsplit(":", 1)[0]
        try:
            # RabbitMQ 管理接口的队列统计有数秒延迟：轮询等待，避免队列刚清空时读到 0
            delayed_ready = 0
            for _ in range(12):
                queues = (await client.get(f"http://{rabbit_host}:15672/api/queues", auth=("moda", "moda"))).json()
                delayed_ready = next(q for q in queues if q["name"] == QUEUE_DELAYED)["messages_ready"]
                if delayed_ready >= 1:
                    break
                await asyncio.sleep(0.6)
            check(delayed_ready >= 1, "下单后 order.delayed 队列收到带 TTL 的延迟消息", delayed_ready)
        except Exception as exc:  # noqa: BLE001
            print(f"  SKIP  RabbitMQ 管理接口不可用：{exc}")

        # 4.2 所有订单的 TTL 相同（900s），到期的判定按队头顺序自然成立；
        #     为了几秒内验证「到期 -> 死信 -> Worker 关单并释放库存」，这里直接向死信交换机
        #     moda.dlx 投递 order.cancel —— 正是消息 TTL 到期后 RabbitMQ 自动执行的动作。
        async with AsyncSessionLocal() as session:
            pending_id = (
                await session.execute(select(Order.id).where(Order.order_no == pending["order_no"]))
            ).scalar_one()
        connection = await aio_pika.connect_robust(settings.rabbitmq_url)
        channel = await connection.channel()
        dlx = await channel.declare_exchange(EXCHANGE_DLX, aio_pika.ExchangeType.DIRECT, durable=True)
        await dlx.publish(
            aio_pika.Message(json.dumps({"order_id": int(pending_id)}).encode()),
            routing_key=QUEUE_CANCEL,
        )
        await connection.close()

        cancelled = None
        for _ in range(16):
            await asyncio.sleep(0.5)
            cancelled = (await client.get(f"/api/orders/{pending['order_no']}")).json()
            if cancelled["status"] == "cancelled":
                break
        check(cancelled["status"] == "cancelled", "死信投递到 order.cancel 后 Worker 自动关单", cancelled["status"])
        released = (await client.get("/api/products/tailored-autumn-trench-coat")).json()["skus"][1]["available"]
        check(released == coat["skus"][1]["available"], "关单后释放 reserved_stock", f"{coat['skus'][1]['available']} -> {released}")

        print("== 5. AI 导购：推荐 + 真实商品卡片 ==")
        stream = await chat(client, "帮我挑一件 $300 以内的秋季外套，要支持今天到店自提")
        tools_used = [item["tool"] for item in stream.of("tool_status")]
        cards = [card for card in stream.of("cards") if card.get("type") == "product_cards"]
        items = cards[0]["items"] if cards else []
        check("recommend_products" in tools_used, "触发 recommend_products 工具", tools_used)
        check(bool(items) and all(item["price"] <= 300 for item in items), "返回真实商品卡片且价格不超过 $300", [i["name"][:22] for i in items[:3]])
        check(all(i["stock"] > 0 for i in items), "卡片商品均有真实库存")
        check(bool(stream.text()) and stream.of("done"), "SSE 逐字输出并以 done 结束", stream.text()[:40] + "…")

        print("== 6. AI 导购：多楼层门店查询 ==")
        stream = await chat(client, "一楼和二楼有哪些适合送礼的家居或香氛品牌？")
        stores = [s for card in stream.of("cards") if card.get("type") == "store_cards" for s in card["items"]]
        check({s["floor"] for s in stores} <= {"Ground Floor", "Level 1"} and bool(stores), "门店卡片限定在一楼和二楼", [s["name"] for s in stores])
        follow = await chat(client, "那四楼呢？", stream.of("meta")[0]["session_id"])
        stores3 = [s for card in follow.of("cards") if card.get("type") == "store_cards" for s in card["items"]]
        check({s["floor"] for s in stores3} == {"Level 3"}, "多轮记忆：追问「那四楼呢」只返回四楼（Level 3）门店", [s["name"] for s in stores3])

        print("== 7. AI 客服：知识库 RAG ==")
        stream = await chat(client, "商场营业到几点？开车来怎么收费？")
        text = stream.text()
        check("10:00" in text and "$2" in text, "命中营业时间与停车收费两条 FAQ", text[:60] + "…")

        print("== 8. AI 客服：查单鉴权 ==")
        anon = httpx.AsyncClient(base_url=args.base)
        stream = await chat(anon, "查询我最近一笔订单的自提码和状态")
        check("登录" in stream.text() and not stream.of("cards"), "未登录查单被引导登录且不返回订单卡片")
        await anon.aclose()
        stream = await chat(client, "查询我最近一笔订单的自提码和状态")
        order_cards = [card for card in stream.of("cards") if card.get("type") == "order_card"]
        check(bool(order_cards) and order_cards[0]["order"]["order_no"].startswith("MM"), "登录后返回本人真实订单卡片", order_cards[0]["order"]["order_no"] if order_cards else None)

        print("== 9. 转人工工单 ==")
        stream = await chat(client, "我要投诉，刚才店员态度很差，帮我转人工客服")
        check(any("T" in line for line in stream.text().split("\n")) and "工单" in stream.text(), "创建人工客服工单并返回工单号", stream.text()[:50] + "…")

        print("== 10. 限流（/api/ai/chat 20 次/分钟）==")
        limited = 0
        for _ in range(24):
            # 单独用一个“客户端 IP”桶，避免把本机 127.0.0.1 的额度耗光影响后续手工试用
            response = await client.post(
                "/api/ai/chat",
                json={"message": "你好"},
                headers={"X-Forwarded-For": "203.0.113.77"},
            )
            if response.status_code == 429:
                limited += 1
        check(limited > 0, "超过阈值返回 429", f"{limited} 次 429")

    failed = [label for ok, label in CHECKS if not ok]
    print(f"\n共 {len(CHECKS)} 项，通过 {len(CHECKS) - len(failed)}，失败 {len(failed)}")
    for label in failed:
        print(f"  - {label}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
