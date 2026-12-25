export function money(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? `$${rounded}` : `$${rounded.toFixed(2)}`;
}

/** OpenAPI 里 dict 字段是 unknown，这里统一收敛成字符串键值（规格属性、地址快照等）。 */
export function toAttrs(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === null || item === undefined) continue;
    result[key] = String(item);
  }
  return result;
}

export function attrsLabel(attrs: unknown): string {
  return Object.values(toAttrs(attrs)).filter(Boolean).join(" / ");
}

export function dateLabel(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const day = date.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
  return withTime
    ? `${day} ${date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}`
    : day;
}

export const STATUS_TONE: Record<string, string> = {
  pending_payment: "bg-[#FEF3C7] text-[#92400E]",
  paid: "bg-brand-soft text-brand",
  picked_up: "bg-[#DCFCE7] text-[#166534]",
  cancelled: "bg-[#F3F4F6] text-subtle",
};

const STATUS_LABELS: Record<string, string> = {
  pending_payment: "待支付",
  picked_up: "已取货",
  cancelled: "已取消",
};

export function statusLabel(status: string, fulfillmentType?: string | null, fallback?: string | null): string {
  if (status === "paid") {
    return fulfillmentType === "delivery" ? "已支付 · 备货配送中" : "已支付 · 待取货";
  }
  return STATUS_LABELS[status] ?? fallback ?? status;
}

const FLOOR_NAMES: Record<string, string> = {
  "ground floor": "一楼",
  "level 1": "二楼",
  "level 2": "三楼",
  "level 3": "四楼",
};

/** 数据库里的楼层展示名 -> 中文楼层 */
export function floorName(floor: string | null | undefined): string {
  if (!floor) return "";
  return FLOOR_NAMES[floor.toLowerCase()] ?? floor;
}

const CATEGORY_NAMES: Record<string, string> = {
  women: "女装",
  men: "男装",
  home: "家居",
  electronics: "数码",
  beauty: "美妆",
};

export function categoryName(slug: string | null | undefined, fallback?: string | null): string {
  if (!slug) return fallback ?? "";
  return CATEGORY_NAMES[slug.toLowerCase()] ?? fallback ?? slug;
}

const STORE_CATEGORY_NAMES: Record<string, string> = {
  Fashion: "服饰",
  "Home & Living": "家居生活",
  Electronics: "数码电子",
  Beauty: "美妆护肤",
  "Fragrance & Gifts": "香氛礼品",
  Café: "咖啡轻食",
};

export function storeCategoryName(value: string | null | undefined): string {
  if (!value) return "品牌专柜";
  return STORE_CATEGORY_NAMES[value] ?? value;
}

const FULFILLMENT_NAMES: Record<string, string> = {
  in_store: "门店自提",
  same_day: "当日自提",
  delivery: "配送到家",
  pickup: "到店自提",
};

export function fulfillmentLabel(value: string | null | undefined, fallback?: string | null): string {
  if (!value) return fallback ?? "";
  return FULFILLMENT_NAMES[value.toLowerCase()] ?? fallback ?? value;
}

/** 把后端拼接的英文门店提示（Level 2 · Unit 2-18 · 10:00 - 22:00）转成中文 */
export function storeHint(hint: string | null | undefined, floor?: string | null): string {
  if (!hint) return "";
  const parts = hint.split("·").map((part) => part.trim());
  const floorCn = floorName(floor) || floorName(parts[0]);
  const unit = parts.find((part) => part.toLowerCase().startsWith("unit "));
  const hours = parts.find((part) => part.includes(":"));
  return [floorCn, unit ? `${unit.replace(/^Unit\s*/i, "")} 铺位` : "", hours]
    .filter(Boolean)
    .join(" · ");
}

/** 门店楼层在 /stores 页面的锚点 id（保持英文 key，和 URL 兼容） */
export function floorAnchor(floor: string): string {
  return `floor-${floor.toLowerCase().replace(/\s+/g, "-")}`;
}
