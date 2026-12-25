"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type LocalLine = {
  skuId: number;
  quantity: number;
  slug: string;
  name: string;
  imageUrl: string | null;
  unitPrice: number;
  attrs: Record<string, string>;
  storeName: string;
  floor: string;
  available: number;
  fulfillmentLabel: string;
};

type LocalCartState = {
  drawerOpen: boolean;
  lines: LocalLine[];
  setDrawerOpen: (open: boolean) => void;
  addLocal: (line: LocalLine) => void;
  setQty: (skuId: number, quantity: number) => void;
  removeLocal: (skuId: number) => void;
  clearLocal: () => void;
};

/** 游客购物袋（localStorage）；登录后由 GuestCartSync 合并到服务端购物袋并清空。 */
export const useLocalCart = create<LocalCartState>()(
  persist(
    (set) => ({
      drawerOpen: false,
      lines: [],
      setDrawerOpen: (open) => set({ drawerOpen: open }),
      addLocal: (line) =>
        set((state) => {
          const index = state.lines.findIndex((item) => item.skuId === line.skuId);
          if (index === -1) return { lines: [...state.lines, line] };
          const next = [...state.lines];
          next[index] = {
            ...next[index],
            quantity: Math.min(next[index].quantity + line.quantity, Math.max(line.available, 1)),
            available: line.available,
          };
          return { lines: next };
        }),
      setQty: (skuId, quantity) =>
        set((state) => ({
          lines:
            quantity <= 0
              ? state.lines.filter((item) => item.skuId !== skuId)
              : state.lines.map((item) => (item.skuId === skuId ? { ...item, quantity } : item)),
        })),
      removeLocal: (skuId) => set((state) => ({ lines: state.lines.filter((item) => item.skuId !== skuId) })),
      clearLocal: () => set({ lines: [] }),
    }),
    { name: "mm-cart", partialize: (state) => ({ lines: state.lines }) },
  ),
);
