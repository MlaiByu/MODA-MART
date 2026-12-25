"use client";

import Link from "next/link";
import { Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useCart, type CartLine } from "@/hooks/use-cart";
import { attrsLabel, floorName, money } from "@/lib/format";
import { useLocalCart } from "@/store/cart";

function QuantityStepper({
  line,
  onChange,
}: {
  line: CartLine;
  onChange: (quantity: number) => void;
}) {
  const atMax = line.quantity >= line.available;
  return (
    <div className="inline-flex h-8 items-center rounded-lg border border-line">
      <button
        type="button"
        aria-label="减少数量"
        onClick={() => onChange(line.quantity - 1)}
        className="grid size-8 place-items-center text-subtle transition-colors hover:text-ink disabled:opacity-40"
      >
        <Minus className="size-3.5" />
      </button>
      <span className="w-7 text-center text-[13px] font-medium tabular-nums">{line.quantity}</span>
      <button
        type="button"
        aria-label="增加数量"
        disabled={atMax}
        title={atMax ? "已达到库存上限" : undefined}
        onClick={() => onChange(line.quantity + 1)}
        className="grid size-8 place-items-center text-subtle transition-colors hover:text-ink disabled:opacity-40"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export function CartDrawer() {
  const open = useLocalCart((state) => state.drawerOpen);
  const setOpen = useLocalCart((state) => state.setDrawerOpen);
  const { lines, count, subtotal, isLoading, setQuantity, remove } = useCart();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 border-line bg-white p-0 sm:max-w-[420px]"
      >
        <SheetTitle className="sr-only">购物袋</SheetTitle>
        <SheetDescription className="sr-only">已选商品</SheetDescription>

        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-semibold text-ink">
            我的购物袋
            <span className="ml-2 text-[12.5px] font-normal text-subtle tabular-nums">
              {count} 件
            </span>
          </h2>
          <SheetClose asChild>
            <button
              type="button"
              aria-label="关闭购物袋"
              className="grid size-8 place-items-center rounded-lg text-subtle transition-colors hover:bg-tile hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </SheetClose>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <div className="space-y-5">
              {[0, 1].map((index) => (
                <div key={index} className="flex gap-3">
                  <Skeleton className="size-[76px] rounded-lg" />
                  <div className="flex-1 space-y-2 py-1">
                    <Skeleton className="h-3.5 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-8 w-24 rounded-lg" />
                  </div>
                </div>
              ))}
            </div>
          ) : lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-16 text-center">
              <span className="grid size-14 place-items-center rounded-full bg-tile text-subtle">
                <ShoppingBag className="size-6" strokeWidth={1.7} />
              </span>
              <p className="mt-4 text-[14px] font-medium text-ink">购物袋还是空的</p>
              <p className="mt-1.5 max-w-[240px] text-[12.5px] leading-relaxed text-subtle">
                去逛逛秋冬精选，或让 AI 智能导购帮你挑一件。
              </p>
              <SheetClose asChild>
                <Button
                  asChild
                  className="mt-5 h-10 rounded-lg bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover"
                >
                  <Link href="/">继续逛逛</Link>
                </Button>
              </SheetClose>
            </div>
          ) : (
            <ul className="space-y-5">
              {lines.map((line) => (
                <li key={line.key} className="flex gap-3">
                  <Link
                    href={`/products/${line.slug}`}
                    onClick={() => setOpen(false)}
                    className="block size-[76px] shrink-0 overflow-hidden rounded-lg bg-tile"
                  >
                    <img
                      src={line.imageUrl ?? ""}
                      alt={line.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/products/${line.slug}`}
                        onClick={() => setOpen(false)}
                        className="line-clamp-1 text-[13.5px] font-medium text-ink hover:text-brand"
                      >
                        {line.name}
                      </Link>
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">
                        {money(line.unitPrice * line.quantity)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-subtle">
                      {[attrsLabel(line.attrs), `${floorName(line.floor)} · ${line.storeName}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between">
                      <QuantityStepper
                        line={line}
                        onChange={(quantity) => {
                          if (quantity <= 0) void remove(line);
                          else void setQuantity(line, quantity);
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`移除 ${line.name}`}
                        onClick={() => void remove(line)}
                        className="grid size-8 place-items-center rounded-lg text-subtle transition-colors hover:bg-tile hover:text-[#B91C1C]"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <div className="space-y-3 border-t border-line px-5 py-4">
            <div className="flex items-center justify-between text-[13.5px]">
              <span className="text-subtle">商品小计</span>
              <span className="font-semibold tabular-nums text-ink">{money(subtotal)}</span>
            </div>
            <p className="text-[11.5px] leading-relaxed text-subtle">
              到店自提免运费；未支付订单将在 15 分钟后自动取消并释放库存。
            </p>
            <Button
              asChild
              className="h-11 w-full rounded-xl bg-brand text-[14px] font-medium text-white hover:bg-brand-hover"
            >
              <Link href="/checkout" onClick={() => setOpen(false)}>
                去结算 · {money(subtotal)}
              </Link>
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
