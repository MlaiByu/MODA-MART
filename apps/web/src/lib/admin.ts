/** 运营后台共用常量与小工具（选项、标签、SKU 规格文本互转）。 */

export const ROLE_LABELS: Record<string, string> = {
  admin: "管理员",
  operator: "运营",
};

export const ORDER_STATUS_OPTIONS = [
  { value: "pending_payment", label: "待支付" },
  { value: "paid", label: "已支付" },
  { value: "picked_up", label: "已完成" },
  { value: "cancelled", label: "已取消" },
];

export const FULFILLMENT_TYPE_OPTIONS = [
  { value: "pickup", label: "到店自提" },
  { value: "delivery", label: "配送" },
];

export const PICKUP_TYPE_OPTIONS = [
  { value: "in_store", label: "门店自提" },
  { value: "same_day", label: "当日自提" },
  { value: "delivery", label: "配送到家" },
];

export const TICKET_STATUS_OPTIONS = [
  { value: "open", label: "待处理" },
  { value: "in_progress", label: "处理中" },
  { value: "resolved", label: "已解决" },
];

export const TICKET_STATUS_TONE: Record<string, string> = {
  open: "bg-[#FEF3C7] text-[#92400E]",
  in_progress: "bg-brand-soft text-brand",
  resolved: "bg-[#DCFCE7] text-[#166534]",
};

export const KNOWLEDGE_CATEGORY_LABELS: Record<string, string> = {
  hours: "营业时间",
  parking: "停车与充电",
  returns: "退换货",
  pickup: "自提与核销",
  delivery: "配送与运费",
  invoice: "发票",
  services: "会员与服务",
  membership: "会员积分",
};

export const FLOOR_OPTIONS = [
  { value: "Ground Floor", label: "一楼（Ground Floor）", order: 0 },
  { value: "Level 1", label: "二楼（Level 1）", order: 1 },
  { value: "Level 2", label: "三楼（Level 2）", order: 2 },
  { value: "Level 3", label: "四楼（Level 3）", order: 3 },
];

/** 规格 JSONB（{"Size": "M"}）转成可编辑文本：Size: M, Color: Beige */
export function attrsToText(attrs: unknown): string {
  if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) return "";
  return Object.entries(attrs as Record<string, unknown>)
    .filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== "")
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(", ");
}

/** 把 "Size: M, Color: Beige" / 换行 / 中文逗号分隔的文本解析回规格对象。 */
export function textToAttrs(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of text.split(/[,，;；\n]+/)) {
    const piece = part.trim();
    if (!piece) continue;
    const index = piece.search(/[:：=]/);
    if (index <= 0) continue;
    const key = piece.slice(0, index).trim();
    const value = piece.slice(index + 1).trim();
    if (key && value) result[key] = value;
  }
  return result;
}
