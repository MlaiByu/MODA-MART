"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useMe } from "@/hooks/use-me";
import { api, ApiError, type CartOut } from "@/lib/api";
import { toAttrs } from "@/lib/format";
import { useLocalCart, type LocalLine } from "@/store/cart";

export type CartLine = LocalLine & { key: string; itemId?: number };

export type AddToCartInput = {
  skuId: number;
  slug: string;
  name: string;
  imageUrl: string | null;
  unitPrice: number;
  attrs?: Record<string, string>;
  storeName: string;
  floor: string;
  available: number;
  fulfillmentLabel: string;
  quantity?: number;
};

/** 统一购物袋：登录后走服务端（/api/cart），游客走本地 localStorage。 */
export function useCart() {
  const { data: me } = useMe();
  const loggedIn = Boolean(me);
  const queryClient = useQueryClient();
  const local = useLocalCart();

  const serverQuery = useQuery({
    queryKey: ["cart"],
    queryFn: () => api.get<CartOut>("/api/cart"),
    enabled: loggedIn,
    staleTime: 15_000,
  });

  const lines: CartLine[] = loggedIn
    ? (serverQuery.data?.items ?? []).map((item) => ({
        key: `s-${item.id}`,
        itemId: item.id,
        skuId: item.sku_id,
        quantity: item.quantity,
        slug: item.slug,
        name: item.name,
        imageUrl: item.image_url ?? null,
        unitPrice: item.unit_price,
        attrs: toAttrs(item.attrs),
        storeName: item.store_name,
        floor: item.floor,
        available: item.available,
        fulfillmentLabel: "",
      }))
    : local.lines.map((line) => ({ ...line, key: `l-${line.skuId}` }));

  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = Math.round(lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0) * 100) / 100;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["cart"] });
  }

  async function add(input: AddToCartInput) {
    const quantity = input.quantity ?? 1;
    if (loggedIn) {
      try {
        await api.post<CartOut>("/api/cart/items", { sku_id: input.skuId, quantity });
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "加入购物袋失败");
        throw error;
      }
      await refresh();
      toast.success(`已加入购物袋 · ${input.name}`, { description: `${input.floor} · ${input.storeName}` });
      return;
    }
    const existing = local.lines.find((line) => line.skuId === input.skuId);
    const target = (existing?.quantity ?? 0) + quantity;
    if (target > input.available) {
      toast.error(`库存仅剩 ${Math.max(input.available, 0)} 件`);
      throw new Error("OUT_OF_STOCK");
    }
    local.addLocal({
      skuId: input.skuId,
      quantity,
      slug: input.slug,
      name: input.name,
      imageUrl: input.imageUrl,
      unitPrice: input.unitPrice,
      attrs: input.attrs ?? {},
      storeName: input.storeName,
      floor: input.floor,
      available: input.available,
      fulfillmentLabel: input.fulfillmentLabel,
    });
    toast.success(`已加入购物袋 · ${input.name}`, { description: `${input.floor} · ${input.storeName}` });
  }

  async function setQuantity(line: CartLine, quantity: number) {
    if (loggedIn && line.itemId) {
      try {
        await api.patch<CartOut>(`/api/cart/items/${line.itemId}`, { quantity });
      } catch (error) {
        toast.error(error instanceof ApiError ? error.message : "更新数量失败");
      }
      await refresh();
      return;
    }
    local.setQty(line.skuId, quantity);
  }

  async function remove(line: CartLine) {
    if (loggedIn && line.itemId) {
      try {
        await api.delete<CartOut>(`/api/cart/items/${line.itemId}`);
      } catch {
        // 已删除或会话过期时忽略，刷新后以服务端为准
      }
      await refresh();
      return;
    }
    local.removeLocal(line.skuId);
  }

  return {
    lines,
    count,
    subtotal,
    loggedIn,
    isLoading: loggedIn && serverQuery.isLoading,
    add,
    setQuantity,
    remove,
    refresh,
  };
}
