# MODA MART — O2O 商场全栈（Next.js 15 + FastAPI + AI 客服 / 导购）

按《MODA MART 全栈 + AI 客服导购开发提示词包》落地的现代商场项目：**极简瑞士网格商城**（纯白底、冷灰卡片、钴蓝主色）+ **pgvector 检索** + **Tool-Calling AI 导购 Agent** + **SSE 流式对话**。
后端 FastAPI（Python 3.12，异步）；前端 Next.js 15 App Router；中间件（PostgreSQL 16 + pgvector、Redis 7、Meilisearch、RabbitMQ 3、MinIO、Nginx）由 `docker-compose.yml` 一键编排。
另提供 **`/admin` 运营后台**（工作台、商品/SKU、门店库存、订单、门店、AI 知识库、客服工单），复用同一套 FastAPI 与 Next.js 仓库（见「八、运营后台」）。

## 页面预览

| 首页（1:1 设计稿） | 商品详情 |
|---|---|
| ![首页](docs/screenshots/01-home.png) | ![商品详情](docs/screenshots/02-product.jpg) |

| 商场门店导览 `/stores` | AI Concierge 抽屉（空状态） |
|---|---|
| ![门店](docs/screenshots/03-stores.jpg) | ![AI 抽屉](docs/screenshots/04-ai-drawer.jpg) |

| AI 导购：SSE 流式 + 商品卡片（一键加购） | 购物袋抽屉 |
|---|---|
| ![AI 导购](docs/screenshots/05-ai-product-cards.jpg) | ![购物袋](docs/screenshots/06-cart-drawer.jpg) |

| 结算页 `/checkout` | 订单追踪：自提核销码 + 二维码 |
|---|---|
| ![结算](docs/screenshots/07-checkout.jpg) | ![核销码](docs/screenshots/09-order-pickup.jpg) |

| 待支付订单（15 分钟倒计时） | 我的订单 |
|---|---|
| ![待支付](docs/screenshots/08-order-pending.jpg) | ![订单列表](docs/screenshots/10-orders.jpg) |

| 运营后台工作台 | 商品管理 |
|---|---|
| ![工作台](docs/screenshots/admin-02-dashboard.png) | ![商品管理](docs/screenshots/admin-03-products.png) |

| 商品编辑（SKU / 标签） | 订单详情（自提核销 / 完成配送） |
|---|---|
| ![商品编辑](docs/screenshots/admin-04-product-edit.png) | ![订单详情](docs/screenshots/admin-08-order-detail.png) |

---

## 一、技术栈

| 层 | 选型 |
|---|---|
| 前端 `apps/web` | Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 · shadcn/ui（Radix）· Zustand · TanStack Query · lucide-react · `openapi-typescript` 类型同步 |
| 后端 `apps/api` | FastAPI · SQLAlchemy 2.0 Async (`asyncpg`) · Alembic · Pydantic v2 · uv 管理依赖（`uv.lock`） |
| Worker `apps/worker` | 独立 `aio-pika` 消费者进程，复用 `apps/api` 的 models / services / jobs |
| 数据库 | PostgreSQL 16 + `pgvector`（一库两用：业务表 + `ProductEmbedding` / `KnowledgeDoc` 向量表，HNSW 余弦索引） |
| 缓存 / 限流 / 会话 | Redis 7（AOF）：首页与类目缓存 TTL 300s、Lua 滑动窗口限流、库存分布式锁、AI 会话记忆（最近 10 轮，24h） |
| 搜索 | Meilisearch：`products` / `stores` 两个索引，中英文容错搜索 + 分面过滤，同时作为 AI 导购的关键词召回源 |
| 消息队列 | RabbitMQ 3（Management 15672）：`order.delayed` 死信延迟队列 → `order.cancel`；`pickup.code`；`catalog.reindex` |
| 对象存储 | MinIO：公共读桶 `moda-assets`，商品图与 Hero 图，预签名上传接口 |
| 网关 | Nginx：`/` → web:3000，`/api/*` → api:8000，`/assets/*` → minio:9000；`/api/ai/chat` 关闭缓冲（`proxy_buffering off`） |

## 二、目录结构

```
.
├── apps/
│   ├── web/                     # Next.js 15 前端
│   │   ├── src/app/(site)/      # 商城前台：/ /category/[slug] /offers /search /products/[slug] /stores /signin /checkout /orders /orders/[orderNo]
│   │   ├── src/app/admin/       # 运营后台：/admin/login 与 (panel) 下的工作台 / 商品 / 库存 / 订单 / 门店 / 知识库 / 工单
│   │   ├── src/components/      # layout(site-header/footer) home/hero products/* cart/* ai/ai-concierge admin/* ui/(shadcn)
│   │   ├── src/hooks/ src/store/ src/lib/   # use-me / use-admin-me / use-cart / cart+ai(zustand) / api.ts / admin.ts / api-types.ts(openapi-typescript)
│   │   └── Dockerfile
│   ├── api/                     # FastAPI
│   │   ├── app/core/            # config / db / security(JWT Access+Refresh) / redis / rate_limit / messaging / storage / exceptions
│   │   ├── app/models/ schemas/ # ORM（含 pgvector 向量表）与 Pydantic DTO
│   │   ├── app/modules/         # auth / admin / catalog / cart_order / search / ai / assets / system
│   │   ├── app/seed.py          # 一键初始化：门店、商品、库存、FAQ、演示账号、后台管理员/运营、向量、搜索索引、MinIO 图片
│   │   ├── scripts/smoke.py     # 端到端冒烟（商城 + AI 导购/客服，27 项）
│   │   ├── scripts/admin_smoke.py # 运营后台冒烟（权限隔离 / CRUD / 库存 / 订单 / 索引同步，70 项）
│   │   ├── alembic/             # 3 个版本：初始 schema（含 HNSW） / orders.shipping_fee / users.role + products.is_active
│   │   └── seed_assets/         # 商品图 16 张 + Hero 2 张（seed 时上传 MinIO）
│   └── worker/main.py           # RabbitMQ 消费者：关单 / 自提码 / 重建索引
├── docker/postgres/init.sql     # CREATE EXTENSION IF NOT EXISTS vector
├── docker-compose.yml           # 中间件一键起；--profile full 追加 api/worker/web/nginx
├── nginx.conf
├── .env.example
└── docs/screenshots/
```

## 三、快速开始（本地开发）

> 约定：Python 虚拟环境使用 `D:\python\python312`（Python 3.12.10）创建；Docker Desktop 需已手动启动。

### 1. 中间件与配置

```powershell
# 仓库根目录
copy .env.example .env          # 默认值即可跑通本地开发；填 LLM_API_KEY 后 AI 切换为真实模型
docker compose up -d            # postgres / redis / meilisearch / rabbitmq / minio + minio-init(建桶)
```

### 2. 后端（FastAPI + Worker）

```powershell
cd apps\api
D:\python\python312\python.exe -m venv .venv
uv sync --python D:\python\python312\python.exe     # 或 .venv\Scripts\python.exe -m pip install -e . 的等价依赖
.\.venv\Scripts\python.exe -m alembic upgrade head   # 建表 + 启用 vector + HNSW 索引
.\.venv\Scripts\python.exe -m app.seed               # 8 门店 / 16 商品 / 15 条 FAQ / 向量 / Meilisearch / MinIO（幂等）
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# 另开一个终端：Worker（延迟关单 / 自提码 / 重建索引）
cd apps
.\api\.venv\Scripts\python.exe -m worker.main
```

- Swagger：http://127.0.0.1:8000/api/docs ｜ 健康检查：`GET /api/health`
- 演示账号（商城顾客）：`demo@modamart.shop` / `moda12345`
- 后台账号（seed 初始化）：管理员 `admin@modamart.shop` / `moda-admin-123`；运营 `operator@modamart.shop` / `moda-operator-123`
- 一键冒烟（API 与 Worker 均已启动时）：`cd apps\api && .\.venv\Scripts\python.exe -m scripts.smoke`（27 项全过）与 `scripts.admin_smoke`（70 项全过）

### 3. 前端

```powershell
cd apps\web
npm install
npm run dev        # http://localhost:3000（/api、/assets 由 next.config.ts rewrites 代理到 8000 / 9000）
# 商城前台 http://localhost:3000 ｜ 运营后台 http://localhost:3000/admin
```

生产构建：`npm run build`（standalone 输出）｜ 同步接口类型：`npm run gen:api`（从 `http://127.0.0.1:8000/api/openapi.json` 生成 `src/lib/api-types.ts`）。

### 4. 一键全栈（可选，走 Nginx 80）

```powershell
docker compose --profile full up -d --build   # 额外启动 api / worker / web / nginx
```

打开 http://localhost（运营后台 http://localhost/admin）。Nginx 对 `/api/ai/chat` 关闭了缓冲，SSE 逐字输出；生产环境（`APP_ENV=prod`）必须替换 `JWT_SECRET_KEY`。

## 四、环境变量（`.env`）

| 变量 | 说明 | 默认 |
|---|---|---|
| `DATABASE_URL` | PostgreSQL 连接串（asyncpg） | `postgresql+asyncpg://moda:moda@127.0.0.1:5432/moda_mart` |
| `EMBEDDING_DIM` | 向量维度，必须与 Embedding 模型一致（`text-embedding-3-small`=1536，`text-embedding-v3`=1024） | `1536` |
| `REDIS_URL` / `MEILI_HOST` / `MEILI_MASTER_KEY` / `RABBITMQ_URL` | 中间件地址 | 本机默认值 |
| `MINIO_ENDPOINT` / `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` / `MINIO_BUCKET` | 对象存储；默认镜像为 Bitnami 打包的 MinIO（`bitnamilegacy/minio:latest`，官方 `minio/minio` 在部分网络被拒） | `127.0.0.1:9000` / `moda-assets` |
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | 任意 OpenAI 兼容端点（OpenAI / DeepSeek / 通义千问 / Gemini） | 留空 = 规则模式 |
| `EMBEDDING_MODEL` / `EMBEDDING_MOCK` | `auto`：未配 Key 时自动用 Mock Embedding（确定性哈希向量）；`true`/`false` 强制 | `auto` |
| `JWT_SECRET_KEY` | 生产必须替换（`prod` 下用默认值直接拒绝启动） | `change-me-in-production` |
| `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` / `JWT_REFRESH_TOKEN_EXPIRE_DAYS` | Access 15 分钟 / Refresh 7 天（均为 httpOnly Cookie） | `15` / `7` |
| `ORDER_CANCEL_DELAY_SECONDS` | 未支付自动关单延迟消息 TTL | `900`（15 分钟） |
| `RATE_LIMIT_LOGIN_PER_MINUTE` / `RATE_LIMIT_AI_CHAT_PER_MINUTE` | Redis Lua 滑动窗口限流 | `10` / `20` |
| `AI_SESSION_MAX_TURNS` / `AI_SESSION_TTL_SECONDS` | AI 会话记忆保留轮数与 TTL | `10` / `86400` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | seed 初始化的后台管理员账号（admin 全量权限） | `admin@modamart.shop` / `moda-admin-123` |
| `OPERATOR_EMAIL` / `OPERATOR_PASSWORD` | seed 初始化的运营账号（日常运营；门店写操作、删除仅 admin） | `operator@modamart.shop` / `moda-operator-123` |

> 没有 `LLM_API_KEY` 也能完整演示：Embedding 自动走 Mock，对话走本地规则 Agent（同样输出 `tool_status / delta / cards / done` 事件）。
> 填入 Key 即自动切换为真实模型的 Tool-Calling 流式对话，前端零改动。DeepSeek 无 Embedding 接口，可单独把 `EMBEDDING_*` 指向通义/OpenAI；换 `EMBEDDING_DIM` 后需重建迁移索引并重跑 `app.seed`。

## 五、AI 客服与导购引擎（`apps/api/app/modules/ai/`）

- **Tool-Calling Agent**：OpenAI SDK 异步流式；系统提示词明确禁止编造价格/库存/楼层/订单，事实必须来自工具返回值。
- **5 个工具**（`tools.py`）：
  - `recommend_products(query, max_price, category, pickup_only)`：pgvector 余弦检索 + Meilisearch 关键词 RRF 融合，再 JOIN `StoreInventory` 只返回**真实有货**商品；
  - `search_mall_stores(floor, keyword)`：楼层（一楼 = Ground Floor … 四楼 = Level 3）与品牌/品类关键词；
  - `search_mall_policy(question)`：`KnowledgeDoc` 向量 RAG（停车收费、充电桩、营业时间、自提核销、7 天退换、发票…）；
  - `get_user_order_status(order_no)`：用户身份只取自 JWT，绝不信任模型入参；未登录返回 `AUTH_REQUIRED` 引导登录；
  - `create_support_ticket(issue_summary, contact_info)`：投诉 / 无法处理时建工单并返回工单号。
- **SSE 事件协议（`POST /api/ai/chat`，`text/event-stream`）**：

| event | data | 前端 |
|---|---|---|
| `meta` | `{session_id, mode, logged_in, product}` | 记录会话、显示模式 |
| `tool_status` | `{tool, label}` | 气泡顶部加载胶囊「正在检索商品并核对门店实时库存…」 |
| `delta` | `{text}` | 逐字追加（打字机） |
| `cards` | `{type: product_cards \| store_cards \| order_card, ...}` | 渲染商品/门店/订单富卡片，商品卡可一键加购 |
| `done` | `{session_id, mode}` | 结束态 |

- **会话记忆**：Redis List `mm:ai:session:{id}:messages`（最近 10 轮，24h），Redis 不可用时降级进程内字典；`DELETE /api/ai/sessions/{id}` 清空。
- **降级**：模型调用失败自动切规则 Agent；未配 Key 直接规则模式（`meta.mode = "rule"`，抽屉标题旁显示 `rule` 标记）。
- **安全**：`/api/ai/chat` 限流 20 次/分钟；查询订单等私有数据只认 JWT。

## 六、异步任务（Worker）

| 队列 | 触发 | 处理 |
|---|---|---|
| `order.cancel` | 下单写入 `order.delayed`（消息 TTL=15 分钟）→ 到期死信到 `moda.dlx` → `order.cancel` | 仍为 `pending_payment` 则置 `cancelled` 并释放 `reserved_stock`；已支付/已取消跳过（幂等） |
| `pickup.code` | 支付成功（只对自提订单） | 生成 6 位自提核销码写回订单（前端订单页轮询自动出现） |
| `catalog.reindex` | 商品 / FAQ 变更 | 重算 Embedding 写入 pgvector + 同步 Meilisearch + 清缓存 |

RabbitMQ 不可用时 API 进程内兜底（`asyncio.create_task` 定时关单 / 同步生成核销码 / 进程内重建索引），不阻塞主流程。
说明：同一队列的消息 TTL 相同时到期顺序与入队顺序一致，这正是「统一 15 分钟关单」的场景；若未来出现不同 TTL 混用，应拆成多个固定 TTL 的队列。

## 七、验证

> 本机若开启了系统代理，先让本地地址绕过代理，避免 `httpx` 被代理劫持出现 502 / 超时：`$env:NO_PROXY = "127.0.0.1,localhost"; $env:no_proxy = "127.0.0.1,localhost"`（`admin_smoke` 已内置 `trust_env=False`；`smoke.py` 未改请求方式，运行前设置该环境变量即可）。

```powershell
cd apps\api
.\.venv\Scripts\python.exe -m scripts.smoke        # 商城 + AI 冒烟，27 项
.\.venv\Scripts\python.exe -m scripts.admin_smoke  # 运营后台冒烟，70 项
```

- `smoke`：健康检查/首页、Meilisearch 容错搜索、登录 Cookie、超库存 409、幂等下单、库存预占/扣减、支付、Worker 异步自提码、自提核销与错误码拒绝、延迟队列→死信→Worker 关单并释放库存、AI 推荐（真实卡片、价格过滤、有货）、多楼层门店查询与多轮追问、FAQ RAG、未登录查单引导登录/登录后返回本人订单、转人工工单、限流 429 —— 共 27 项。
- `admin_smoke`：匿名 401 / 顾客 403 / 管理员与运营 200、工作台概览、商品新建/编辑/上下架/删除与 slug 冲突、改商品后 Meilisearch 与 pgvector 异步同步、下架后前台详情/列表/加购/搜索过滤、库存调整与预占不变量（低于预占 409）、首页缓存即时刷新、订单取消/自提核销（缺码 400 / 错码 409）/配送完成、门店与 FAQ 写操作（运营 403）、FAQ 向量异步重算、工单状态流转、运营权限边界与清理 —— 共 70 项。

## 八、运营后台（/admin）

- 入口：`http://localhost:3000/admin`（未登录自动跳 `/admin/login`）；仅 `admin` / `operator` 角色可登录，普通商城账号会被拒绝（403）。
- 账号：seed 初始化 `admin@modamart.shop`（管理员）与 `operator@modamart.shop`（运营），可通过 `ADMIN_*` / `OPERATOR_*` 环境变量覆盖；登录页的本地演示账号提示仅在开发模式显示。
- 权限：角色不写入 JWT，`get_current_admin` 每次请求查库校验 `role` + `is_active`，降权 / 停用立即生效；`require_admin` 进一步限制门店增删改、商品删除、FAQ 删除仅管理员可执行。
- 页面（截图见 `docs/screenshots/admin-*.png`）：

| 页面 | 能力 |
|---|---|
| `/admin` 工作台 | 今日订单 / 营收、待取货（自提）、待完成配送、累计订单 / 营收、在售商品、待处理工单、低库存预警、最近订单 |
| `/admin/products` 商品管理 | 搜索 / 类目 / 门店 / 上下架筛选、分页、上架 / 下架、删除（仅 admin）、新建与编辑（SKU 列表、初始库存、标签、图片 URL / 预签名上传） |
| `/admin/inventory` 库存管理 | 门店 × SKU 库存查询、低库存筛选（`?low_stock=1`）、行内调整在库数 |
| `/admin/orders` 订单管理 | 状态 / 履约方式 / 门店 / 日期 / 关键词检索、详情、取消待支付（释放预占）、自提核销（校验 6 位码）、完成配送 |
| `/admin/stores` 门店管理 | 门店列表（含商品数）、新建 / 编辑 / 删除面板（写操作仅 admin） |
| `/admin/knowledge` 知识库 | AI 客服 FAQ 增删改（删除仅 admin），保存后异步重算向量 |
| `/admin/tickets` 客服工单 | 工单筛选、行内更新状态（待处理 / 处理中 / 已解决） |

写操作的一致性钩子（复用现有服务）：

- 商品 / SKU 变更 → `invalidate_cache()` 立即清首页与类目缓存 + `catalog.reindex(products)` 异步重算 pgvector 向量并同步 Meilisearch；
- 门店变更 → 同步 `stores` 索引、清缓存并重算商品文档；删除时移除对应 Meilisearch 文档；
- 库存调整 → 复用下单库存锁 `lock:inv:{store_id}:{sku_id}` + 行锁，`stock ≥ reserved_stock`，提交后清首页缓存（首页含库存快照）；
- FAQ 变更 → 先写零向量占位（`embedding NOT NULL`）再异步重算知识库向量；
- 商品下架（`products.is_active=false`）→ 前台列表 / 详情 / 搜索（Meilisearch `is_active = true` 过滤 + 数据库兜底）/ AI 推荐 / 加购 / 结算统一过滤；历史订单为快照不受影响；
- 配送订单支付后没有自提码，后台「完成配送」直接 `paid → picked_up`，补齐原先永远停在 `paid` 的缺口。

## 九、常见问题

- **`docker desktop start` 后报 `wsl.exe --version: Access is denied`**：Docker Desktop 需手动从开始菜单启动（从受限终端拉起会继承受限上下文，无法访问 WSL）。启动后 `docker compose up -d` 即可。
- **`minio/minio` 镜像拉取 `denied`**：部分网络下 Docker Hub 拒绝 MinIO 官方仓库；默认改用 Bitnami 打包的同款 MinIO（`bitnamilegacy/minio:latest`，内置 `mc`，参数仍是 `MINIO_ROOT_USER/PASSWORD`）。能拉官方镜像时在 `.env` 设 `MINIO_IMAGE=minio/minio:latest`。
- **端口冲突**：本机已有 PostgreSQL/Redis 占用 5432/6379 时先停掉本机服务，或修改 `docker-compose.yml` 的宿主端口映射并同步 `.env`。
- **`alembic.ini` 编码**：Windows 中文环境下 `alembic.ini` 只能写 ASCII，中文说明请放注释之外的文件。
