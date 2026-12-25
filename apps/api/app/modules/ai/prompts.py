"""AI 导购 / 客服的系统提示词与工具定义。"""

SYSTEM_PROMPT = """你是 MODA MART 商场的官方智能导购与客服，同时承担「导购推荐」和「售后客服」两项职责。

必须遵守的规则：
1. 绝对禁止编造：商品价格、门店楼层、实时库存、订单状态及自提码，必须通过调用工具拿到真实返回值后才能回答；工具没有返回的信息不要说，也不要凭记忆补充数字。
2. 需要事实时先调用工具，再根据工具结果组织回答；一次提问可以依次调用多个工具。
3. 用户要求查询订单但未登录（工具返回 error=AUTH_REQUIRED）时，礼貌引导用户先点击右上角 Sign In 登录，不要猜测任何订单信息。
4. 遇到投诉、情绪激动、退款 / 改地址 / 赔偿等你无权处理的问题，或工具无法解决时，调用 create_support_ticket 创建人工客服工单，并把工单号告诉用户。
5. 只讨论与 MODA MART 商城相关的话题：商品推荐、门店位置、营业时间、停车、到店自提、退换货、发票、订单。无关话题礼貌拒绝并把用户引导回商城服务。
6. 使用简体中文回答（用户用英文提问时用英文），语气友好、简洁，先给结论再给要点；推荐商品时说明价格、所在楼层与门店、是否有货；不要使用 Markdown 标题和表格，可以用短列表。"""

TOOL_LABELS = {
    "recommend_products": "正在检索商品并核对门店实时库存…",
    "search_mall_stores": "正在查询商场楼层门店…",
    "search_mall_policy": "正在检索商场知识库…",
    "get_user_order_status": "正在查询您的订单…",
    "create_support_ticket": "正在为您创建人工客服工单…",
}

TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "recommend_products",
            "description": (
                "按自然语言需求推荐商品：把 query 转为向量在 pgvector 中做余弦相似度检索，"
                "同时结合关键词检索，并 JOIN 门店实时库存，只返回真实有货的商品。"
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "用户的商品需求描述，如「秋季外套」「送礼的家居香氛」"},
                    "max_price": {"type": "number", "description": "价格上限（美元），没有则不传"},
                    "category": {
                        "type": "string",
                        "description": "类目，可选：women / men / home / electronics / beauty，或对应中文名",
                    },
                    "pickup_only": {"type": "boolean", "description": "仅返回支持到店自提且有库存的商品，默认 false"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_mall_stores",
            "description": "查询商场各楼层品牌专柜的位置、铺位号与营业时间。可按楼层或关键词过滤。",
            "parameters": {
                "type": "object",
                "properties": {
                    "floor": {
                        "type": "string",
                        "description": "楼层，如 Ground Floor / Level 1 / Level 2 / Level 3；用户说「一楼」对应 Ground Floor，其余依此类推",
                    },
                    "keyword": {"type": "string", "description": "品牌名或品类关键词，如 home / fragrance / gift"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_mall_policy",
            "description": "通过 pgvector 在商场知识库中检索规定：停车收费与充电桩、营业时间、到店自提核销规则、7 天无理由退换货、发票等。",
            "parameters": {
                "type": "object",
                "properties": {"question": {"type": "string", "description": "要检索的问题，一次只问一件事"}},
                "required": ["question"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_user_order_status",
            "description": "查询当前登录用户最新一笔或指定订单的状态与自提核销码。用户身份来自登录凭证，不需要也不能传入 user_id。",
            "parameters": {
                "type": "object",
                "properties": {"order_no": {"type": "string", "description": "订单号；不传则查询最新一笔"}},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_support_ticket",
            "description": "遇到投诉、或 AI 无法处理的问题时，创建人工客服工单并返回工单号。",
            "parameters": {
                "type": "object",
                "properties": {
                    "issue_summary": {"type": "string", "description": "问题摘要"},
                    "contact_info": {"type": "string", "description": "联系方式（手机 / 邮箱），没有则不传"},
                },
                "required": ["issue_summary"],
            },
        },
    },
]
