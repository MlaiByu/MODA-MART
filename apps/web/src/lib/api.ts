import type { components } from "./api-types";

export type Schemas = components["schemas"];
export type UserOut = Schemas["UserOut"];
export type CategoryOut = Schemas["CategoryOut"];
export type StoreOut = Schemas["StoreOut"];
export type SkuOut = Schemas["SkuOut"];
export type ProductCard = Schemas["ProductCard"];
export type ProductDetail = Schemas["ProductDetail"];
export type ProductListPage = Schemas["ProductListPage"];
export type HomePage = Schemas["HomePage"];
export type HeroImages = Schemas["HeroImages"];
export type CartItemOut = Schemas["CartItemOut"];
export type CartOut = Schemas["CartOut"];
export type OrderOut = Schemas["OrderOut"];
export type OrderListOut = Schemas["OrderListOut"];
export type SearchResponse = Schemas["SearchResponse"];
export type TicketOut = Schemas["TicketOut"];

// ---------- 运营后台 ----------
export type DashboardOut = Schemas["DashboardOut"];
export type LowStockItem = Schemas["LowStockItem"];
export type AdminProductSummary = Schemas["AdminProductSummary"];
export type AdminProductDetail = Schemas["AdminProductDetail"];
export type AdminProductListOut = Schemas["AdminProductListOut"];
export type AdminSkuOut = Schemas["AdminSkuOut"];
export type AdminSkuIn = Schemas["AdminSkuIn"];
export type ProductCreate = Schemas["ProductCreate"];
export type ProductUpdate = Schemas["ProductUpdate"];
export type AdminInventoryOut = Schemas["AdminInventoryOut"];
export type AdminInventoryListOut = Schemas["AdminInventoryListOut"];
export type AdminOrderListOut = Schemas["AdminOrderListOut"];
export type AdminStoreOut = Schemas["AdminStoreOut"];
export type AdminStoreListOut = Schemas["AdminStoreListOut"];
export type StoreCreate = Schemas["StoreCreate"];
export type StoreUpdate = Schemas["StoreUpdate"];
export type AdminKnowledgeOut = Schemas["AdminKnowledgeOut"];
export type AdminKnowledgeListOut = Schemas["AdminKnowledgeListOut"];
export type KnowledgeCreate = Schemas["KnowledgeCreate"];
export type KnowledgeUpdate = Schemas["KnowledgeUpdate"];
export type AdminTicketOut = Schemas["AdminTicketOut"];
export type AdminTicketListOut = Schemas["AdminTicketListOut"];

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Json = Record<string, unknown> | unknown[] | string | number | boolean | null;

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  if (init?.body !== undefined) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(input, { credentials: "same-origin", cache: "no-store", ...init, headers });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "无法连接服务，请确认后端服务已启动");
  }

  if (response.status === 204) return undefined as T;

  const contentType = response.headers.get("content-type") ?? "";
  const payload: Json = contentType.includes("json")
    ? await response.json().catch(() => null)
    : await response.text();

  if (!response.ok) {
    const body = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as {
      code?: unknown;
      message?: unknown;
    };
    throw new ApiError(
      response.status,
      typeof body.code === "string" ? body.code : `HTTP_${response.status}`,
      typeof body.message === "string" ? body.message : "请求失败，请稍后重试",
    );
  }
  return payload as T;
}

export const api = {
  get<T>(url: string): Promise<T> {
    return request<T>(url);
  },
  post<T>(url: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
    return request<T>(url, {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: extraHeaders,
    });
  },
  patch<T>(url: string, body?: unknown): Promise<T> {
    return request<T>(url, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) });
  },
  put<T>(url: string, body?: unknown): Promise<T> {
    return request<T>(url, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) });
  },
  delete<T>(url: string): Promise<T> {
    return request<T>(url, { method: "DELETE" });
  },
};

/** 拼查询串，自动跳过空值 */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const result = search.toString();
  return result ? `?${result}` : "";
}
