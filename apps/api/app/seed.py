"""一键初始化：门店、商品 SKU、门店库存、演示账号、FAQ 知识库、向量索引与搜索索引。

用法（在 apps/api 下，使用虚拟环境）：
  python -m app.seed            # 幂等，可重复执行
  python -m app.seed --reset    # 清空业务数据后重建

配置了 LLM_API_KEY 时自动调用 Embedding 接口写入 pgvector；
未配置时使用 Mock Embedding，并给出清晰的降级提示，保证本地无 Key 也能跑通。
"""

import asyncio
import shutil
import sys
from pathlib import Path

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import storage
from app.core.config import SEED_ASSET_DIR, settings
from app.core.db import AsyncSessionLocal
from app.core.security import hash_password
from app.models import Category, KnowledgeDoc, Product, ProductSku, Store, StoreInventory, User
from app.models.user import ROLE_ADMIN, ROLE_OPERATOR
from app.modules.ai.jobs import reindex_catalog

DEMO_EMAIL = "demo@modamart.shop"
DEMO_PASSWORD = "moda12345"

CATEGORIES = [
    ("women", "Women", 1),
    ("men", "Men", 2),
    ("home", "Home", 3),
    ("electronics", "Electronics", 4),
    ("beauty", "Beauty", 5),
]

# 门店：楼层 / 铺位 / 营业时间 / 是否支持自提
STORES = [
    {
        "slug": "nord-studio",
        "name": "Nord Studio",
        "floor": "Level 2",
        "floor_order": 2,
        "unit_code": "2-18",
        "category": "Fashion",
        "tagline": "Quiet tailoring for everyday life",
        "description": "北欧极简剪裁的男女服饰与配饰，主打风衣、大衣与针织。",
    },
    {
        "slug": "terra-home",
        "name": "Terra Home",
        "floor": "Level 1",
        "floor_order": 1,
        "unit_code": "1-06",
        "category": "Home & Living",
        "tagline": "Objects with a sense of place",
        "description": "手作陶瓷、灯饰与家品，适合自用也适合送礼。",
    },
    {
        "slug": "audio-lab",
        "name": "Audio Lab",
        "floor": "Level 3",
        "floor_order": 3,
        "unit_code": "3-21",
        "category": "Electronics",
        "tagline": "Listen closely",
        "description": "耳机、音箱与便携音频设备，支持当日自提与现场试听。",
    },
    {
        "slug": "aura-beauty",
        "name": "Aura Beauty",
        "floor": "Ground Floor",
        "floor_order": 0,
        "unit_code": "G-04",
        "category": "Beauty",
        "tagline": "Skincare rooted in botany",
        "description": "植萃护肤与香氛，提供肤质检测与礼盒包装。",
    },
    {
        "slug": "kinfolk-apparel",
        "name": "Kinfolk Apparel",
        "floor": "Level 2",
        "floor_order": 2,
        "unit_code": "2-33",
        "category": "Fashion",
        "tagline": "Wardrobe essentials, made to last",
        "description": "男士休闲与通勤服饰，以及皮具配饰。",
    },
    {
        "slug": "lumen-living",
        "name": "Lumen Living",
        "floor": "Level 1",
        "floor_order": 1,
        "unit_code": "1-22",
        "category": "Home & Living",
        "tagline": "Light for living well",
        "description": "灯具、地毯与空间香氛，打造安静柔和的居家氛围。",
    },
    {
        "slug": "maison-scent",
        "name": "Maison Scent",
        "floor": "Ground Floor",
        "floor_order": 0,
        "unit_code": "G-11",
        "category": "Fragrance & Gifts",
        "tagline": "Scents worth gifting",
        "description": "小众香水、香薰蜡烛与伴手礼，提供免费礼品包装。",
    },
    {
        "slug": "birch-cafe",
        "name": "Birch Café",
        "floor": "Ground Floor",
        "floor_order": 0,
        "unit_code": "G-20",
        "category": "Café",
        "tagline": "Slow coffee, quick stop",
        "description": "精品咖啡与轻食，购物间隙的休息站。",
        "supports_pickup": False,
    },
]

SIZES = ["XS", "S", "M", "L", "XL"]
ONE_SIZE = ["One Size"]

# 商品：品牌即门店，价格单位为美元
PRODUCTS = [
    {
        "slug": "tailored-autumn-trench-coat",
        "name": "Tailored Autumn Trench Coat",
        "brand": "Nord Studio",
        "category": "women",
        "store": "nord-studio",
        "price": 240,
        "pickup_type": "in_store",
        "flags": ("featured", "trending"),
        "description": "经典双排扣风衣，棉质嘎巴甸面料带防泼水涂层，腰带与肩章细节，适合春秋通勤。",
        "highlights": ["防泼水棉质面料", "双排扣十粒扣设计", "可拆式腰带", "秋季通勤外套"],
        "sizes": SIZES,
        "stock": 24,
    },
    {
        "slug": "scandi-ceramic-sculptural-vase",
        "name": "Scandi Ceramic Sculptural Vase",
        "brand": "Terra Home",
        "category": "home",
        "store": "terra-home",
        "price": 85,
        "pickup_type": "in_store",
        "flags": ("featured",),
        "description": "手工拉坯的哑光陶瓷花瓶，葫芦形双肚轮廓，无论单独摆放还是插花都很有存在感。",
        "highlights": ["手工拉坯陶瓷", "哑光米白釉面", "葫芦形雕塑感轮廓", "家居摆件与送礼"],
        "sizes": ONE_SIZE,
        "stock": 30,
    },
    {
        "slug": "studio-wireless-headphones-anc",
        "name": "Studio Wireless Headphones ANC",
        "brand": "Audio Lab",
        "category": "electronics",
        "store": "audio-lab",
        "price": 320,
        "pickup_type": "same_day",
        "flags": ("featured", "trending"),
        "description": "头戴式无线降噪耳机，自适应主动降噪与 40 小时续航，可折叠收纳，支持当日自提。",
        "highlights": ["自适应主动降噪", "40 小时续航", "蓝牙 5.4 多点连接", "可折叠便携设计"],
        "sizes": ONE_SIZE,
        "stock": 18,
    },
    {
        "slug": "botanical-restoring-facial-serum",
        "name": "Botanical Restoring Facial Serum",
        "brand": "Aura Beauty",
        "category": "beauty",
        "store": "aura-beauty",
        "price": 110,
        "pickup_type": "same_day",
        "flags": ("featured",),
        "description": "植萃修护精华，含积雪草与烟酰胺，清爽不粘腻，帮助稳定肌肤与提亮肤色。",
        "highlights": ["积雪草 + 5% 烟酰胺", "清爽不粘腻质地", "修护屏障提亮肤色", "30ml"],
        "sizes": ONE_SIZE,
        "stock": 26,
    },
    {
        "slug": "merino-wool-oversized-coat",
        "name": "Merino Wool Oversized Coat",
        "brand": "Nord Studio",
        "category": "women",
        "store": "nord-studio",
        "price": 310,
        "pickup_type": "in_store",
        "flags": ("trending", "exclusive"),
        "description": "驼色美利奴羊毛廓形大衣，单排扣戗驳领，宽松剪裁，温暖而有垂坠感。",
        "highlights": ["100% 美利奴羊毛", "廓形宽松剪裁", "戗驳领单排扣", "商场限定色"],
        "sizes": SIZES,
        "stock": 14,
    },
    {
        "slug": "cashmere-crewneck-sweater",
        "name": "Cashmere Crewneck Sweater",
        "brand": "Kinfolk Apparel",
        "category": "men",
        "store": "kinfolk-apparel",
        "price": 165,
        "pickup_type": "in_store",
        "flags": ("trending",),
        "description": "羊绒圆领毛衣，米白色，罗纹袖口与下摆，柔软亲肤，是秋冬衣橱的基础款。",
        "highlights": ["100% 山羊绒", "米白色基础款", "罗纹袖口下摆", "男士秋冬针织"],
        "sizes": SIZES,
        "stock": 20,
    },
    {
        "slug": "silk-twill-neck-scarf",
        "name": "Silk Twill Neck Scarf",
        "brand": "Nord Studio",
        "category": "women",
        "store": "nord-studio",
        "price": 95,
        "pickup_type": "in_store",
        "flags": ("exclusive",),
        "description": "酒红色真丝斜纹丝巾，手工卷边，65×65cm，可系于颈间或手袋上。",
        "highlights": ["100% 桑蚕丝", "65×65cm 方巾", "手工卷边", "商场限定色"],
        "sizes": ONE_SIZE,
        "stock": 32,
    },
    {
        "slug": "japanese-ceramic-tea-set",
        "name": "Japanese Ceramic Tea Set",
        "brand": "Terra Home",
        "category": "home",
        "store": "terra-home",
        "price": 128,
        "pickup_type": "in_store",
        "flags": ("trending",),
        "description": "日式粗陶茶具一套，含一壶两杯，砂色斑点釉面，质朴温润。",
        "highlights": ["一壶两杯三件套", "手工粗陶釉面", "可用洗碗机", "家居送礼"],
        "sizes": ONE_SIZE,
        "stock": 16,
    },
    {
        "slug": "oak-wood-table-lamp",
        "name": "Sculptural Oak Table Lamp",
        "brand": "Lumen Living",
        "category": "home",
        "store": "lumen-living",
        "price": 189,
        "pickup_type": "same_day",
        "flags": ("featured",),
        "description": "白橡木雕塑感台灯，亚麻灯罩，三档触控调光，营造柔和的暖色光线。",
        "highlights": ["实木白橡木底座", "亚麻灯罩", "三档触控调光", "暖光氛围灯"],
        "sizes": ONE_SIZE,
        "stock": 12,
    },
    {
        "slug": "portable-bluetooth-speaker",
        "name": "Portable Bluetooth Speaker",
        "brand": "Audio Lab",
        "category": "electronics",
        "store": "audio-lab",
        "price": 149,
        "pickup_type": "same_day",
        "flags": ("trending",),
        "description": "便携蓝牙音箱，石板灰金属网罩与织物提手，IP67 防水，12 小时续航。",
        "highlights": ["IP67 防水防尘", "12 小时续航", "360° 环绕声", "轻便可携"],
        "sizes": ONE_SIZE,
        "stock": 22,
    },
    {
        "slug": "wireless-earbuds-pro",
        "name": "Wireless Earbuds Pro",
        "brand": "Audio Lab",
        "category": "electronics",
        "store": "audio-lab",
        "price": 179,
        "pickup_type": "same_day",
        "flags": (),
        "description": "真无线入耳式耳机，主动降噪，佩戴贴合，充电盒可提供共 30 小时续航。",
        "highlights": ["主动降噪", "无线充电盒", "30 小时总续航", "蓝牙 5.4"],
        "sizes": ONE_SIZE,
        "stock": 28,
    },
    {
        "slug": "hydra-calming-face-cream",
        "name": "Hydra Calming Face Cream",
        "brand": "Aura Beauty",
        "category": "beauty",
        "store": "aura-beauty",
        "price": 92,
        "pickup_type": "same_day",
        "flags": (),
        "description": "舒缓保湿面霜，含神经酰胺与红没药醇，适合干燥与敏感肌。",
        "highlights": ["神经酰胺 + 红没药醇", "敏感肌适用", "50ml", "保湿舒缓"],
        "sizes": ONE_SIZE,
        "stock": 21,
    },
    {
        "slug": "cedar-amber-scented-candle",
        "name": "Cedar & Amber Scented Candle",
        "brand": "Maison Scent",
        "category": "home",
        "store": "maison-scent",
        "price": 58,
        "pickup_type": "same_day",
        "flags": ("featured",),
        "description": "雪松与琥珀调香薰蜡烛，天然大豆蜡，燃烧约 45 小时，琥珀色玻璃杯可重复使用。",
        "highlights": ["雪松琥珀调", "天然大豆蜡", "燃烧约 45 小时", "香薰与送礼"],
        "sizes": ONE_SIZE,
        "stock": 35,
    },
    {
        "slug": "white-tea-eau-de-parfum",
        "name": "White Tea Eau de Parfum",
        "brand": "Maison Scent",
        "category": "beauty",
        "store": "maison-scent",
        "price": 128,
        "pickup_type": "same_day",
        "flags": ("exclusive",),
        "description": "白茶淡香水，清新木质调，前调佛手柑、中调白茶、尾调麝香，50ml。",
        "highlights": ["白茶木质调", "50ml 淡香精", "男女皆宜", "商场限定香"],
        "sizes": ONE_SIZE,
        "stock": 19,
    },
    {
        "slug": "tailored-wool-blazer",
        "name": "Tailored Wool Blazer",
        "brand": "Kinfolk Apparel",
        "category": "men",
        "store": "kinfolk-apparel",
        "price": 275,
        "pickup_type": "in_store",
        "flags": ("trending",),
        "description": "炭灰色羊毛西装外套，平驳领双粒扣，修身但不紧绷，适合通勤与正式场合。",
        "highlights": ["羊毛混纺面料", "平驳领双粒扣", "修身剪裁", "男士通勤西装"],
        "sizes": SIZES,
        "stock": 11,
    },
    {
        "slug": "full-grain-leather-tote",
        "name": "Full-Grain Leather Tote",
        "brand": "Kinfolk Apparel",
        "category": "men",
        "store": "kinfolk-apparel",
        "price": 220,
        "pickup_type": "in_store",
        "flags": ("exclusive", "trending"),
        "description": "头层牛皮手提包，棕褐色，结构挺括，可容纳 14 英寸笔记本，内设两个隔层。",
        "highlights": ["头层牛皮", "可放 14 英寸笔记本", "两个内隔层", "男女通用"],
        "sizes": ONE_SIZE,
        "stock": 15,
    },
]

# 商场客服 FAQ 知识库（category 对应 prompts 中提到的 parking / returns / hours / pickup 等）
FAQ = [
    (
        "商场营业时间",
        "hours",
        "MODA MART 每日 10:00 开门，22:00 闭店，全年无休；节假日如有调整会在正门与小程序公告。餐饮层（Ground Floor）营业至 22:30。",
        "营业时间 几点 开门 关门 闭店 营业到几点 商场几点关门 hours opening closing",
    ),
    (
        "停车收费标准",
        "parking",
        "地下车库位于 B1、B2 两层，24 小时开放。停车收费：首 30 分钟免费，之后每小时 $2，当日最高 $30。在商场任意门店消费满 $100 可免 2 小时停车费，满 $300 当日停车免费，结算时向店员出示小票即可。",
        "停车 收费 车库 停车费 停车场 停车怎么收费 停车多少钱 parking",
    ),
    (
        "充电桩说明",
        "parking",
        "B2 层设有 20 个 120kW 直流快充桩，支持主流新能源车型，充电费按 $0.5/kWh 计。充电期间免收前 2 小时停车费，超出部分按停车标准收费。",
        "充电 充电桩 新能源 电动车 快充 充电怎么收费 charging",
    ),
    (
        "到店自提流程与核销规则",
        "pickup",
        "下单并完成支付后，系统会为订单生成 6 位自提核销码（可在 Order Tracking 页面查看）。请前往商品所在门店，向店员出示核销码或二维码，店员核销后即可取货。自提商品会为你保留 7 天，逾期未取的订单将自动取消并原路退款。",
        "自提 到店自提 取货 核销码 自提码 取货码 怎么自提 自提流程 pickup",
    ),
    (
        "当日自提时效",
        "pickup",
        "标注 Same-Day Pickup 的商品，18:00 前完成支付的订单约 2 小时后可到店取货，18:00 后支付的订单次日 10:00 起可取。取货前会通过短信通知你备货完成。",
        "当日自提 今天取 什么时候能取 多久能取 备货 same-day pickup",
    ),
    (
        "7 天无理由退换货",
        "returns",
        "签收或取货之日起 7 天内，商品未使用、吊牌完整、不影响二次销售的，可凭订单到原购买门店办理退换货。定制类、贴身衣物、已拆封的化妆品与食品不支持无理由退换。退款将在 3–5 个工作日内原路退回。",
        "退货 退换 换货 退款 无理由 7 天 怎么退 returns refund",
    ),
    (
        "发票与收据",
        "invoice",
        "支付成功后系统自动开具电子收据，可在 Order Tracking 页面下载。需要正式发票的，可在支付后 30 天内携带订单号到 Level 1 的服务中心开具纸质发票，或在小程序申请电子发票。",
        "发票 收据 报销 开票 invoice receipt",
    ),
    (
        "礼品包装服务",
        "services",
        "Maison Scent（Ground Floor）与 Level 1 服务中心提供免费基础礼品包装；高端礼盒包装收取 $3。在线下单时可在备注中注明「需要礼品包装」。",
        "礼品包装 礼盒 包装 送礼 gift wrapping",
    ),
    (
        "Wi-Fi 与寄存柜",
        "services",
        "全场免费 Wi-Fi，网络名称 MODA-GUEST，连接后短信验证即可上网。B1 与 Ground Floor 设有智能寄存柜，前 2 小时免费，之后每小时 $1，当日最高 $8。",
        "Wi-Fi 无线 网络 寄存 储物柜 存包 locker wifi",
    ),
    (
        "母婴与儿童设施",
        "services",
        "每层均设有母婴室，配备尿布台与温奶器；Ground Floor 的服务中心提供免费婴儿车租借（押金 $20）。Level 3 设有儿童游乐区，营业时间与商场一致。",
        "母婴 母婴室 婴儿车 儿童 孩子 亲子 stroller",
    ),
    (
        "无障碍服务",
        "services",
        "商场各层均设有无障碍电梯与无障碍卫生间；Level 1 服务中心提供免费轮椅租借，数量有限，建议提前致电预留。导盲犬等工作犬可进入全场。",
        "无障碍 轮椅 残障 行动不便 电梯 accessible",
    ),
    (
        "失物招领",
        "services",
        "遗失物品请前往 Level 1 服务中心登记，或拨打服务中心电话 +800-555-0199。拾获的物品会保存 30 天，贵重物品需凭有效证件领取。",
        "失物 招领 丢失 遗失 找回 lost and found",
    ),
    (
        "宠物入店规定",
        "services",
        "小型宠物装入宠物包或推车后可进入商场公共区域与多数门店；餐饮区与美妆区不可携带宠物。服务中心提供免费宠物推车租借。",
        "宠物 猫 狗 带狗 宠物推车 pets",
    ),
    (
        "会员与积分",
        "services",
        "加入 MODA Club 会员免费，每消费 $1 累积 1 积分，100 积分可抵扣 $1。会员生日当月消费双倍积分，并在指定门店享受免费停车 2 小时。",
        "会员 积分 MODA Club 优惠 抵扣 membership",
    ),
    (
        "配送范围与费用",
        "delivery",
        "支持配送的商品覆盖商场周边 15 公里，当日 16:00 前支付的订单次日送达，运费 $6，订单满 $150 免运费。配送订单可在 Order Tracking 页面查看状态。",
        "配送 送货 外卖 运费 快递 多久送到 delivery shipping",
    ),
]


async def reset(db: AsyncSession) -> None:
    """清空业务表（保留表结构），用于 --reset。"""
    for table in (
        "order_items",
        "orders",
        "cart_items",
        "support_tickets",
        "store_inventories",
        "product_embeddings",
        "product_skus",
        "products",
        "knowledge_docs",
        "users",
        "stores",
        "categories",
    ):
        await db.execute(text(f"TRUNCATE TABLE {table} RESTART IDENTITY CASCADE"))
    await db.commit()


async def seed_categories(db: AsyncSession) -> dict[str, Category]:
    result: dict[str, Category] = {}
    for slug, name, order in CATEGORIES:
        row = (await db.execute(select(Category).where(Category.slug == slug))).scalar_one_or_none()
        if row is None:
            row = Category(slug=slug, name=name, sort_order=order)
            db.add(row)
        else:
            row.name, row.sort_order = name, order
        result[slug] = row
    await db.commit()
    return result


STORE_DEFAULTS = {"open_hours": "10:00 - 22:00", "supports_pickup": True}


async def seed_stores(db: AsyncSession) -> dict[str, Store]:
    result: dict[str, Store] = {}
    for item in STORES:
        fields = {**STORE_DEFAULTS, **item}
        row = (await db.execute(select(Store).where(Store.slug == item["slug"]))).scalar_one_or_none()
        if row is None:
            row = Store(**fields)
            db.add(row)
        else:
            for key, value in fields.items():
                setattr(row, key, value)
        result[item["slug"]] = row
    await db.commit()
    return result


async def seed_products(db: AsyncSession, categories: dict[str, Category], stores: dict[str, Store], image_urls: dict[str, str]) -> int:
    for index, item in enumerate(PRODUCTS):
        slug = item["slug"]
        store = stores[item["store"]]
        category = categories[item["category"]]
        product = (await db.execute(select(Product).where(Product.slug == slug))).scalar_one_or_none()
        if product is None:
            product = Product(slug=slug, name=item["name"], brand=item["brand"], category_id=category.id, store_id=store.id, price=item["price"])
            db.add(product)
            await db.flush()
        product.name = item["name"]
        product.brand = item["brand"]
        product.category_id = category.id
        product.store_id = store.id
        product.price = item["price"]
        product.description = item["description"]
        product.highlights = list(item["highlights"])
        product.pickup_type = item["pickup_type"]
        product.is_featured = "featured" in item["flags"]
        product.is_trending = "trending" in item["flags"]
        product.is_exclusive = "exclusive" in item["flags"]
        product.sort_order = index
        product.image_url = image_urls.get(slug, product.image_url)

        for size_index, size in enumerate(item["sizes"]):
            code = f"{slug}-{size_index + 1}"
            sku = (await db.execute(select(ProductSku).where(ProductSku.sku_code == code))).scalar_one_or_none()
            if sku is None:
                sku = ProductSku(product_id=product.id, sku_code=code, attrs={"Size": size} if size != "One Size" else {})
                db.add(sku)
                await db.flush()
            inventory = (
                await db.execute(
                    select(StoreInventory).where(
                        StoreInventory.store_id == store.id, StoreInventory.sku_id == sku.id
                    )
                )
            ).scalar_one_or_none()
            if inventory is None:
                db.add(
                    StoreInventory(
                        store_id=store.id,
                        sku_id=sku.id,
                        stock=item["stock"] + size_index * 2,
                        reserved_stock=0,
                    )
                )
    await db.commit()
    return len(PRODUCTS)


async def seed_demo_user(db: AsyncSession) -> User:
    user = (await db.execute(select(User).where(User.email == DEMO_EMAIL))).scalar_one_or_none()
    if user is None:
        user = User(email=DEMO_EMAIL, password_hash=hash_password(DEMO_PASSWORD), name="Ava Chen")
        db.add(user)
        await db.commit()
    return user


async def seed_staff_users(db: AsyncSession) -> None:
    """初始化后台账号（幂等）：管理员与运营，已存在则确保角色正确。"""
    accounts = (
        (settings.admin_email, settings.admin_password, "商场管理员", ROLE_ADMIN),
        (settings.operator_email, settings.operator_password, "商场运营", ROLE_OPERATOR),
    )
    for raw_email, password, name, role in accounts:
        email = raw_email.strip().lower()
        user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if user is None:
            user = User(email=email, password_hash=hash_password(password), name=name, role=role)
            db.add(user)
        elif user.role != role:
            user.role = role
    await db.commit()


async def seed_knowledge(db: AsyncSession) -> int:
    for title, category, content, keywords in FAQ:
        doc = (await db.execute(select(KnowledgeDoc).where(KnowledgeDoc.title == title))).scalar_one_or_none()
        if doc is None:
            doc = KnowledgeDoc(title=title, category=category, content=content, keywords=keywords, embedding=[0.0] * settings.embedding_dim)
            db.add(doc)
        else:
            doc.category, doc.content, doc.keywords = category, content, keywords
    await db.commit()
    return len(FAQ)


async def upload_seed_images() -> dict[str, str]:
    """把 seed_assets 下的图片上传到 MinIO；MinIO 不可用时复制到 API 本地静态目录。"""
    minio_ok = await storage.ensure_bucket()
    local_dir = storage.LOCAL_SEED_DIR
    urls: dict[str, str] = {}
    for folder in ("products", "hero"):
        for file in sorted((SEED_ASSET_DIR / folder).glob("*.jpg")):
            object_name = f"{folder}/{file.name}"
            if minio_ok and await storage.upload_file(file, object_name):
                urls[object_name] = storage.public_url(object_name)
                continue
            target = local_dir / folder
            target.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file, target / file.name)
            urls[object_name] = f"{settings.api_prefix}/static/seed/{object_name}"
    return urls


async def run(reset_data: bool) -> None:
    async with AsyncSessionLocal() as db:
        if reset_data:
            await reset(db)
            print("已清空业务数据")
        image_urls = await upload_seed_images()
        product_urls = {Path(name).stem: url for name, url in image_urls.items() if name.startswith("products/")}
        categories = await seed_categories(db)
        stores = await seed_stores(db)
        products = await seed_products(db, categories, stores, product_urls)
        await seed_demo_user(db)
        await seed_staff_users(db)
        docs = await seed_knowledge(db)

        # 向量索引（pgvector）+ 搜索索引（Meilisearch）
        mode = "Mock Embedding（未配置 LLM_API_KEY）" if settings.use_mock_embedding else f"真实 Embedding（{settings.embedding_model}）"
        print(f"Embedding 模式：{mode}")
        result = await reindex_catalog(db, {"kind": "all"})

        print(
            f"完成：{len(categories)} 个类目，{len(stores)} 家门店，{products} 件商品，"
            f"{docs} 条 FAQ，商品向量 {result.get('products', 0)} 条，知识库向量 {result.get('knowledge', 0)} 条"
        )
        print(f"演示账号：{DEMO_EMAIL} / {DEMO_PASSWORD}")
        print(f"后台管理员：{settings.admin_email} / {settings.admin_password}")
        print(f"后台运营：{settings.operator_email} / {settings.operator_password}")
        print(f"图片：{'MinIO' if any(u.startswith(settings.minio_public_path) for u in image_urls.values()) else '本地静态目录（MinIO 不可用）'}")


def main() -> None:
    reset_data = "--reset" in sys.argv
    asyncio.run(run(reset_data))


if __name__ == "__main__":
    main()
