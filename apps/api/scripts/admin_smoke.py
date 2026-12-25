"""后台管理端到端冒烟脚本（无需 pytest）。

用法（先启动中间件、API 与 Worker，且已执行 app.seed 初始化后台账号）：
    cd apps/api && .venv/Scripts/python.exe -m scripts.admin_smoke [--base http://127.0.0.1:8000]

覆盖：权限隔离（匿名 401 / 顾客 403 / operator 与 admin 200 / operator 危险操作 403）、
工作台、商品 CRUD 与上下架、改商品后搜索与向量同步、库存调整与预占不变量、首页缓存刷新、
订单取消 / 自提核销 / 配送完成、门店与 FAQ 写操作、工单状态流转。
"""

import argparse
import asyncio
import sys
import uuid
from typing import Any

import httpx

CHECKS: list[tuple[bool, str]] = []


def check(ok: bool, label: str, detail: Any = "") -> None:
    CHECKS.append((bool(ok), label))
    suffix = f"  -> {detail}" if detail != "" else ""
    print(f"  {'PASS' if ok else 'FAIL'}  {label}{suffix}")


async def _wait_for(predicate, timeout_steps: int = 30, interval: float = 0.5):
    """轮询直到 predicate 返回真值；超时返回最后一次结果。"""
    result = None
    for _ in range(timeout_steps):
        result = await predicate()
        if result:
            return result
        await asyncio.sleep(interval)
    return result


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    args = parser.parse_args()

    sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))
    from sqlalchemy import select  # noqa: PLC0415

    from app.core.config import settings  # noqa: PLC0415
    from app.core.db import AsyncSessionLocal  # noqa: PLC0415
    from app.models import KnowledgeDoc, ProductEmbedding  # noqa: PLC0415

    suffix = uuid.uuid4().hex[:8]
    # trust_env=False：本机接口不走系统代理（Windows 注册表代理会劫持 127.0.0.1 请求）
    anon = httpx.AsyncClient(base_url=args.base, timeout=15, trust_env=False)
    admin = httpx.AsyncClient(base_url=args.base, timeout=15, trust_env=False)
    operator = httpx.AsyncClient(base_url=args.base, timeout=15, trust_env=False)
    customer = httpx.AsyncClient(base_url=args.base, timeout=15, trust_env=False)

    try:
        print("== 1. 权限隔离（匿名 401 / 顾客 403 / admin、operator 200）==")
        check((await anon.get("/api/admin/dashboard")).status_code == 401, "匿名访问后台 -> 401")
        customer_login = await customer.post(
            "/api/auth/login", json={"email": "demo@modamart.shop", "password": "moda12345"}
        )
        check(customer_login.status_code == 200, "顾客 C 端登录（回归）", customer_login.status_code)
        check((await customer.get("/api/admin/dashboard")).status_code == 403, "顾客访问后台 -> 403")
        admin_login = await admin.post(
            "/api/admin/auth/login",
            json={"email": settings.admin_email, "password": settings.admin_password},
        )
        check(
            admin_login.status_code == 200 and admin_login.json().get("role") == "admin",
            "管理员登录 -> 200 role=admin",
            admin_login.status_code,
        )
        operator_login = await operator.post(
            "/api/admin/auth/login",
            json={"email": settings.operator_email, "password": settings.operator_password},
        )
        check(
            operator_login.status_code == 200 and operator_login.json().get("role") == "operator",
            "运营登录 -> 200 role=operator",
            operator_login.status_code,
        )
        check((await anon.get("/api/admin/products")).status_code == 401, "匿名访问商品管理 -> 401")

        categories = (await anon.get("/api/categories")).json()
        stores = (await anon.get("/api/stores")).json()
        category_id = categories[0]["id"]
        store_id = stores[0]["id"]

        print("== 2. 工作台 ==")
        dash = await admin.get("/api/admin/dashboard")
        data = dash.json() if dash.status_code == 200 else {}
        check(
            dash.status_code == 200
            and {"orders_today", "pending_pickup", "pending_delivery", "low_stock_items", "recent_orders"} <= set(data),
            "工作台返回概览数据",
            f"今日订单 {data.get('orders_today')} / 商品 {data.get('active_products')}/{data.get('total_products')}",
        )
        check((await operator.get("/api/admin/dashboard")).status_code == 200, "运营可访问工作台")

        print("== 3. 商品 CRUD + 上下架 + 搜索 / 向量 / 首页缓存同步 ==")
        slug = f"smoke-admin-{suffix}"
        brand = f"SmokeBrand{suffix}"
        name = f"后台冒烟商品 {suffix}"
        payload = {
            "slug": slug,
            "name": name,
            "brand": brand,
            "category_id": category_id,
            "store_id": store_id,
            "description": "后台冒烟专用商品",
            "highlights": ["自动化验证"],
            "price": 88.5,
            "pickup_type": "in_store",
            "is_featured": True,
            "is_active": True,
            "sort_order": -1,
            "skus": [
                {"attrs": {"Size": "M"}, "stock": 7},
                {"attrs": {"Size": "L"}, "stock": 3, "price_delta": 2},
            ],
        }
        created = await admin.post("/api/admin/products", json=payload)
        product = created.json() if created.status_code == 201 else {}
        pid = product.get("id")
        skus = product.get("skus", [])
        sku_m = next((s for s in skus if s["attrs"].get("Size") == "M"), None)
        sku_l = next((s for s in skus if s["attrs"].get("Size") == "L"), None)
        check(
            created.status_code == 201 and len(skus) == 2 and product.get("stock") == 10,
            "新建商品 + 2 个 SKU + 初始库存 10",
            f"{created.status_code} id={pid} stock={product.get('stock')}",
        )
        check(
            bool(sku_m and sku_l) and sku_m["price"] == 88.5 and sku_l["price"] == 90.5,
            "SKU 价格 = 基准价 + 差价",
            [s["price"] for s in skus],
        )
        check((await admin.post("/api/admin/products", json=payload)).status_code == 409, "重复 slug 新建 -> 409")

        new_name = f"后台冒烟商品已更新 {suffix}"
        edited = await admin.patch(
            f"/api/admin/products/{pid}",
            json={"name": new_name, "highlights": ["已更新"], "price": 99.0},
        )
        check(
            edited.status_code == 200 and edited.json()["name"] == new_name and edited.json()["skus"][0]["price"] == 99.0,
            "编辑商品名称 / 卖点 / 价格",
            edited.status_code,
        )

        home = (await anon.get("/api/home")).json()
        home_item = next((p for p in home["featured"] if p["id"] == pid), None)
        check(
            bool(home_item) and home_item["name"] == new_name and home_item["stock"] == 10,
            "编辑后首页缓存即时刷新（featured 含新品且名称已更新）",
            home_item and (home_item["name"], home_item["stock"]),
        )

        async def _meili_hit() -> bool:
            resp = await anon.get("/api/search", params={"q": brand, "limit": 10})
            body = resp.json()
            return body.get("engine") == "meilisearch" and any(p["slug"] == slug for p in body.get("products", []))

        check(await _wait_for(_meili_hit), "改商品后 Meilisearch 索引异步同步（可搜到新名称）")

        async def _vector_updated() -> bool:
            async with AsyncSessionLocal() as session:
                text = (
                    await session.execute(
                        select(ProductEmbedding.content_text).where(ProductEmbedding.product_id == pid)
                    )
                ).scalar_one_or_none() or ""
            return new_name in text

        check(await _wait_for(_vector_updated), "改商品后 pgvector 向量文本异步重算", new_name)

        down = await admin.post(f"/api/admin/products/{pid}/status", json={"is_active": False})
        check(down.status_code == 200 and down.json()["is_active"] is False, "下架商品 -> is_active=false")
        check((await anon.get(f"/api/products/{slug}")).status_code == 404, "下架后前台详情 -> 404")
        listing = (await anon.get("/api/products", params={"q": brand})).json()
        check(listing["total"] == 0, "下架后前台列表不返回该商品", listing["total"])
        check(
            (await customer.post("/api/cart/items", json={"sku_id": sku_m["id"], "quantity": 1})).status_code == 404,
            "下架后加购 -> 404",
        )

        async def _meili_hidden() -> bool:
            resp = await anon.get("/api/search", params={"q": brand, "limit": 10})
            body = resp.json()
            return not any(p["slug"] == slug for p in body.get("products", []))

        check(await _wait_for(_meili_hidden), "下架后搜索不再召回（Meilisearch is_active 过滤）")

        up = await admin.post(f"/api/admin/products/{pid}/status", json={"is_active": True})
        check(up.status_code == 200 and up.json()["is_active"] is True, "重新上架")
        back = await anon.get(f"/api/products/{slug}")
        check(back.status_code == 200 and back.json()["name"] == new_name, "上架后前台详情恢复")
        check(
            bool(await _wait_for(_meili_hit)),
            "重新上架后搜索恢复召回",
        )

        print("== 4. 库存调整 + 预占不变量 + 首页缓存刷新 ==")
        inv_list = (await admin.get("/api/admin/inventories", params={"store_id": store_id, "q": brand})).json()
        check(
            inv_list["total"] == 2 and all(i["product_id"] == pid for i in inv_list["items"]),
            "库存列表按关键词命中 2 条 SKU",
            inv_list["total"],
        )
        adjusted = await admin.patch(f"/api/admin/inventories/{store_id}/{sku_m['id']}", json={"stock": 20})
        check(
            adjusted.status_code == 200 and adjusted.json()["stock"] == 20 and adjusted.json()["available"] == 20,
            "调整 SKU 在库数 7 -> 20",
            adjusted.status_code,
        )
        home = (await anon.get("/api/home")).json()
        home_item = next((p for p in home["featured"] if p["id"] == pid), None)
        check(
            bool(home_item) and home_item["stock"] == 23,
            "调整库存后首页缓存立即刷新（10 -> 23）",
            home_item and home_item["stock"],
        )

        pickup_body = {
            "fulfillment_type": "pickup",
            "store_id": store_id,
            "contact_name": "Smoke Admin",
            "contact_phone": "13800000000",
            "items": [{"sku_id": sku_m["id"], "quantity": 1}],
        }
        pending = await customer.post("/api/orders", json=pickup_body)
        check(pending.status_code == 201, "顾客下单预占 1 件库存", pending.status_code)
        pending_no = pending.json().get("order_no")

        inv_after = (await admin.get("/api/admin/inventories", params={"store_id": store_id, "q": brand})).json()
        row_m = next((i for i in inv_after["items"] if i["sku_id"] == sku_m["id"]), None)
        check(
            bool(row_m) and row_m["reserved_stock"] == 1 and row_m["available"] == 19,
            "预占后 reserved=1 / available=19",
            row_m and (row_m["stock"], row_m["reserved_stock"], row_m["available"]),
        )
        too_low = await admin.patch(f"/api/admin/inventories/{store_id}/{sku_m['id']}", json={"stock": 0})
        check(too_low.status_code == 409, "在库数低于预占数 -> 409", too_low.status_code)
        at_floor = await admin.patch(f"/api/admin/inventories/{store_id}/{sku_m['id']}", json={"stock": 1})
        check(
            at_floor.status_code == 200 and at_floor.json()["available"] == 0,
            "允许调到等于预占数（available=0）",
            at_floor.status_code,
        )
        restored = await admin.patch(f"/api/admin/inventories/{store_id}/{sku_m['id']}", json={"stock": 20})
        check(restored.status_code == 200, "恢复库存 20")

        print("== 5. 订单管理：取消未支付 / 自提核销 / 配送完成 ==")
        cancelled = await admin.post(f"/api/admin/orders/{pending_no}/cancel")
        check(
            cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled",
            "后台取消待支付订单 -> cancelled",
            cancelled.status_code,
        )
        inv_released = (await admin.get("/api/admin/inventories", params={"store_id": store_id, "q": brand})).json()
        row_m = next((i for i in inv_released["items"] if i["sku_id"] == sku_m["id"]), None)
        check(bool(row_m) and row_m["reserved_stock"] == 0, "取消后释放预占库存")

        pickup_order = (await customer.post("/api/orders", json=pickup_body)).json()
        pickup_no = pickup_order["order_no"]
        paid = await customer.post(f"/api/orders/{pickup_no}/pay")
        check(paid.status_code == 200 and paid.json()["status"] == "paid", "顾客支付自提订单 -> paid")
        check((await admin.post(f"/api/admin/orders/{pickup_no}/cancel")).status_code == 409, "已支付订单后台取消 -> 409")

        async def _pickup_code() -> str | None:
            detail = await admin.get(f"/api/admin/orders/{pickup_no}")
            return detail.json().get("pickup_code") if detail.status_code == 200 else None

        pickup_code = await _wait_for(_pickup_code, timeout_steps=20)
        check(
            bool(pickup_code and len(pickup_code) == 6),
            "后台订单详情可见自提核销码",
            pickup_code,
        )
        check(
            (await admin.post(f"/api/admin/orders/{pickup_no}/complete", json={})).status_code == 400,
            "自提完成缺少核销码 -> 400",
        )
        check(
            (await admin.post(f"/api/admin/orders/{pickup_no}/complete", json={"pickup_code": "000000"})).status_code == 409,
            "自提完成错误核销码 -> 409",
        )
        redeemed = await admin.post(f"/api/admin/orders/{pickup_no}/complete", json={"pickup_code": pickup_code})
        check(
            redeemed.status_code == 200
            and redeemed.json()["status"] == "picked_up"
            and redeemed.json()["picked_at"],
            "后台核销自提订单 -> picked_up",
            redeemed.status_code,
        )

        delivery_body = {
            "fulfillment_type": "delivery",
            "contact_name": "Smoke Delivery",
            "contact_phone": "13900000000",
            "address": {"line1": "Smoke Road 1", "city": "Shanghai"},
            "items": [{"sku_id": sku_l["id"], "quantity": 1}],
        }
        delivery = await customer.post("/api/orders", json=delivery_body)
        delivery_no = delivery.json().get("order_no")
        check(
            delivery.status_code == 201 and delivery.json()["fulfillment_type"] == "delivery",
            "顾客创建配送订单",
            delivery_no,
        )
        paid2 = await customer.post(f"/api/orders/{delivery_no}/pay")
        check(paid2.status_code == 200 and paid2.json()["status"] == "paid", "配送订单支付 -> paid")
        completed = await admin.post(f"/api/admin/orders/{delivery_no}/complete")
        check(
            completed.status_code == 200
            and completed.json()["status"] == "picked_up"
            and completed.json()["picked_at"],
            "后台完成配送 -> picked_up（不再停在 paid）",
            completed.status_code,
        )
        filtered = (
            await admin.get(
                "/api/admin/orders",
                params={"status": "picked_up", "fulfillment_type": "delivery", "q": delivery_no},
            )
        ).json()
        check(
            filtered["total"] == 1 and filtered["items"][0]["order_no"] == delivery_no,
            "订单列表按状态 / 履约 / 关键词筛选",
            filtered["total"],
        )
        check((await admin.get("/api/admin/orders", params={"status": "nope"})).status_code == 422, "非法状态筛选 -> 422")

        print("== 6. 门店管理（写操作仅 admin）==")
        store_payload = {
            "slug": f"smoke-store-{suffix}",
            "name": f"Smoke Store {suffix}",
            "floor": "Level 3",
            "floor_order": 3,
            "unit_code": "3-99",
            "open_hours": "10:00 - 22:00",
            "supports_pickup": True,
            "category": "Fashion",
        }
        check(
            (await operator.post("/api/admin/stores", json=store_payload)).status_code == 403,
            "operator 新建门店 -> 403",
        )
        created_store = await admin.post("/api/admin/stores", json=store_payload)
        store = created_store.json() if created_store.status_code == 201 else {}
        sid = store.get("id")
        check(
            created_store.status_code == 201 and store.get("product_count") == 0,
            "管理员新建门店 -> 201",
            created_store.status_code,
        )
        renamed = f"Smoke Store 已更新 {suffix}"
        updated = await admin.patch(f"/api/admin/stores/{sid}", json={"name": renamed, "open_hours": "09:00 - 21:00"})
        check(updated.status_code == 200 and updated.json()["name"] == renamed, "编辑门店")
        public_stores = (await anon.get("/api/stores")).json()
        check(any(s["id"] == sid and s["name"] == renamed for s in public_stores), "前台门店列表已反映新门店")
        check((await operator.delete(f"/api/admin/stores/{sid}")).status_code == 403, "operator 删除门店 -> 403")
        check(
            (await admin.delete(f"/api/admin/stores/{store_id}")).status_code == 409,
            "删除仍有商品的门店 -> 409",
        )
        check((await admin.delete(f"/api/admin/stores/{sid}")).status_code == 204, "管理员删除空门店 -> 204")
        public_stores = (await anon.get("/api/stores")).json()
        check(not any(s["id"] == sid for s in public_stores), "删除后前台门店列表不再包含")

        print("== 7. 知识库 FAQ 与工单 ==")
        faq_payload = {
            "title": f"冒烟FAQ {suffix}",
            "category": "smoke",
            "content": f"smoke-faq-{suffix}：这是后台冒烟创建的测试知识。",
            "keywords": f"smoke faq {suffix}",
        }
        faq = await admin.post("/api/admin/knowledge", json=faq_payload)
        faq_data = faq.json() if faq.status_code == 201 else {}
        fid = faq_data.get("id")
        check(
            faq.status_code == 201 and faq_data.get("title") == faq_payload["title"],
            "新增 FAQ -> 201",
            faq.status_code,
        )
        faq_list = (await admin.get("/api/admin/knowledge", params={"q": f"smoke-faq-{suffix}"})).json()
        check(faq_list["total"] == 1 and faq_list["items"][0]["id"] == fid, "FAQ 搜索命中")
        faq_updated = await admin.patch(
            f"/api/admin/knowledge/{fid}", json={"content": f"smoke-faq-{suffix}：内容已更新。"}
        )
        check(
            faq_updated.status_code == 200 and "内容已更新" in faq_updated.json()["content"],
            "编辑 FAQ",
        )

        async def _vector_recomputed() -> int:
            async with AsyncSessionLocal() as session:
                vector = (
                    await session.execute(select(KnowledgeDoc.embedding).where(KnowledgeDoc.id == fid))
                ).scalar_one_or_none()
            if vector is None:
                return 0
            return sum(1 for value in vector if abs(value) > 1e-9)

        nonzero_dims = await _wait_for(_vector_recomputed)
        check(bool(nonzero_dims), "FAQ 向量已由 Worker 异步重算（非零向量）", f"非零维度 {nonzero_dims}")

        check(
            (await operator.delete(f"/api/admin/knowledge/{fid}")).status_code == 403,
            "operator 删除 FAQ -> 403",
        )
        check((await admin.delete(f"/api/admin/knowledge/{fid}")).status_code == 204, "管理员删除 FAQ -> 204")
        check(
            (await admin.get("/api/admin/knowledge", params={"q": f"smoke-faq-{suffix}"})).json()["total"] == 0,
            "删除后 FAQ 列表不再包含",
        )

        ticket_created = await anon.post(
            "/api/ai/tickets",
            json={"issue_summary": f"smoke ticket {suffix} 测试工单", "contact_info": f"smoke-{suffix}@example.com"},
        )
        ticket_no = ticket_created.json().get("ticket_no") if ticket_created.status_code == 201 else None
        check(ticket_created.status_code == 201 and bool(ticket_no), "顾客侧创建客服工单", ticket_no)
        ticket_list = (await admin.get("/api/admin/tickets", params={"q": ticket_no})).json()
        check(
            ticket_list["total"] == 1 and ticket_list["items"][0]["status"] == "open",
            "后台工单列表按工单号命中",
            ticket_list["total"],
        )
        ticket_id = ticket_list["items"][0]["id"]
        ticket_updated = await operator.patch(f"/api/admin/tickets/{ticket_id}", json={"status": "in_progress"})
        check(
            ticket_updated.status_code == 200 and ticket_updated.json()["status"] == "in_progress",
            "运营更新工单状态 -> in_progress",
        )
        ticket_resolved = await operator.patch(f"/api/admin/tickets/{ticket_id}", json={"status": "resolved"})
        check(
            ticket_resolved.status_code == 200 and ticket_resolved.json()["status"] == "resolved",
            "运营更新工单状态 -> resolved",
        )

        print("== 8. 运营权限边界与删除清理 ==")
        check(
            (await operator.patch(f"/api/admin/products/{pid}", json={"description": "运营可编辑"})).status_code == 200,
            "operator 可编辑商品",
        )
        replace_payload = {
            "skus": [
                {"id": sku_m["id"], "sku_code": sku_m["sku_code"], "attrs": sku_m["attrs"], "price_delta": 0, "is_active": True},
                {"id": sku_l["id"], "sku_code": sku_l["sku_code"], "attrs": sku_l["attrs"], "price_delta": 2, "is_active": True},
                {"sku_code": f"SMOKE-{suffix}", "attrs": {"Size": "XL"}, "price_delta": 4, "stock": 5},
            ]
        }
        replaced = await operator.put(f"/api/admin/products/{pid}/skus", json=replace_payload)
        check(
            replaced.status_code == 200
            and len(replaced.json()["skus"]) == 3
            and next(s for s in replaced.json()["skus"] if s["sku_code"] == f"SMOKE-{suffix}")["stock"] == 5,
            "operator 保存 SKU 列表（新增 SKU 带初始库存）",
            replaced.status_code,
        )
        check((await operator.delete(f"/api/admin/products/{pid}")).status_code == 403, "operator 删除商品 -> 403")
        check((await admin.delete(f"/api/admin/products/{pid}")).status_code == 204, "管理员删除商品 -> 204")
        check((await admin.get(f"/api/admin/products/{pid}")).status_code == 404, "删除后后台详情 -> 404")
        check((await anon.get(f"/api/products/{slug}")).status_code == 404, "删除后前台详情 -> 404")

        async def _meili_removed() -> bool:
            resp = await anon.get("/api/search", params={"q": brand, "limit": 10})
            body = resp.json()
            return not any(p["slug"] == slug for p in body.get("products", []))

        check(await _wait_for(_meili_removed, timeout_steps=20), "删除后搜索不再出现该商品")
    finally:
        await anon.aclose()
        await admin.aclose()
        await operator.aclose()
        await customer.aclose()

    passed = sum(1 for ok, _ in CHECKS if ok)
    print(f"\n共 {len(CHECKS)} 项，通过 {passed}，失败 {len(CHECKS) - passed}")
    sys.exit(0 if passed == len(CHECKS) else 1)


if __name__ == "__main__":
    asyncio.run(main())
