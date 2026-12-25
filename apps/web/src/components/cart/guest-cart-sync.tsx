"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api";
import { useLocalCart } from "@/store/cart";

/** 登录后把游客本地购物袋逐条并入服务端购物袋，成功后清空本地。 */
export function GuestCartSync() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const syncing = useRef(false);

  useEffect(() => {
    if (!me || syncing.current) return;
    const pending = useLocalCart.getState().lines;
    if (!pending.length) return;
    syncing.current = true;
    void (async () => {
      for (const line of pending) {
        try {
          await api.post("/api/cart/items", { sku_id: line.skuId, quantity: line.quantity });
        } catch {
          // 已下架或库存不足的条目跳过，不影响其余条目合并
        }
      }
      useLocalCart.getState().clearLocal();
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
      syncing.current = false;
    })();
  }, [me, queryClient]);

  return null;
}
