export type AiProductItem = {
  id: number;
  slug: string;
  name: string;
  brand: string;
  price: number;
  image_url: string | null;
  category: string;
  store_id: number;
  store_name: string;
  floor: string;
  stock: number;
  pickup_type: string;
  fulfillment_label: string;
  sku_id: number | null;
  sku_attrs: Record<string, string>;
};

export type AiStoreItem = {
  id: number;
  slug: string;
  name: string;
  floor: string;
  unit_code: string;
  open_hours: string;
  supports_pickup: boolean;
  category: string | null;
  tagline: string | null;
  logo_url: string | null;
};

export type AiOrder = {
  order_no: string;
  status: string;
  status_label: string;
  fulfillment_type: string;
  total_amount: number;
  pickup_code: string | null;
  store_id: number | null;
  store_name: string | null;
  floor: string | null;
  items: { name: string; quantity: number }[];
  created_at: string | null;
  paid_at: string | null;
  expires_at: string | null;
};

export type AiCard =
  | { type: "product_cards"; items: AiProductItem[] }
  | { type: "store_cards"; items: AiStoreItem[] }
  | { type: "order_card"; order: AiOrder };

export type AiMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  status?: string | null;
  cards: AiCard[];
  streaming?: boolean;
  error?: string | null;
  mode?: string | null;
};

export type ProductFilter = "featured" | "pickup" | "trending" | "exclusive";
export type ProductSort = "featured" | "price_asc" | "price_desc" | "newest";

export const FILTER_CHIPS: { key: ProductFilter; label: string }[] = [
  { key: "featured", label: "全部精选" },
  { key: "pickup", label: "商场自提" },
  { key: "trending", label: "热门推荐" },
  { key: "exclusive", label: "旗舰限定" },
];

export const SORT_OPTIONS: { key: ProductSort; label: string }[] = [
  { key: "featured", label: "精选排序" },
  { key: "price_asc", label: "价格从低到高" },
  { key: "price_desc", label: "价格从高到低" },
  { key: "newest", label: "最新上架" },
];

export const QUICK_PROMPTS: string[] = [
  "帮我挑一件 $300 以内的秋季外套，要支持今天到店自提",
  "一楼和二楼有哪些适合送礼的家居或香氛品牌？",
  "商场营业到几点？开车来怎么收费？",
  "查询我最近一笔订单的自提码和状态",
];
