"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, LockKeyhole, Package } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/use-me";
import { api, type OrderListOut, type OrderOut } from "@/lib/api";
import { dateLabel, money, STATUS_TONE, statusLabel } from "@/lib/format";

function OrderRow({ order }: { order: OrderOut }) {
  const thumb = order.items.find((item) => item.image_url)?.image_url ?? null;
  const total = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const names = order.items
    .slice(0, 2)
    .map((item) => item.product_name)
    .join("、");
  return (
    <Link
      href={`/orders/${order.order_no}`}
      className="flex items-center gap-4 rounded-2xl border border-line bg-white p-4 transition-all hover:border-[#D6DBE2] hover:shadow-[0_18px_40px_-26px_rgba(17,24,39,0.4)]"
    >
      <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-tile">
        {thumb ? (
          <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <span className="grid h-full w-full place-items-center text-subtle">
            <Package className="size-5" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[13px] font-semibold text-ink">{order.order_no}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${STATUS_TONE[order.status] ?? "bg-tile text-subtle"}`}
          >
            {statusLabel(order.status, order.fulfillment_type, order.status_label)}
          </span>
        </div>
        <p className="mt-1 truncate text-[12px] text-subtle">
          {dateLabel(order.created_at, true)} · {names}
          {order.items.length > 2 ? ` 等 ${total} 件` : total > order.items.length ? ` ×${total}` : ""}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[14px] font-semibold tabular-nums text-ink">{money(order.total_amount)}</p>
        <p className="mt-0.5 inline-flex items-center gap-0.5 text-[11.5px] text-subtle">
          查看详情 <ChevronRight className="size-3.5" />
        </p>
      </div>
    </Link>
  );
}

export default function OrdersPage() {
  const { data: me, isLoading: meLoading } = useMe();
  const orders = useQuery({
    queryKey: ["orders"],
    queryFn: () => api.get<OrderListOut>("/api/orders"),
    enabled: Boolean(me),
  });

  if (meLoading) {
    return (
      <div className="mm-container space-y-4 py-8">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </div>
    );
  }

  if (!me) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-brand-soft text-brand">
          <LockKeyhole className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-[26px] font-extrabold tracking-[-0.03em] text-ink">
          登录后查看订单
        </h1>
        <p className="mt-2 max-w-[360px] text-[13px] leading-relaxed text-subtle">
          订单与自提核销码仅对下单账号可见。
        </p>
        <Button
          asChild
          className="mt-6 h-11 rounded-xl bg-brand px-5 text-[13.5px] font-medium text-white hover:bg-brand-hover"
        >
          <Link href="/signin?redirect=/orders">登录</Link>
        </Button>
      </section>
    );
  }

  const items = orders.data?.items ?? [];

  return (
    <section className="mm-container py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
            订单追踪
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-extrabold tracking-[-0.03em] text-ink sm:text-[32px]">
            我的订单
          </h1>
        </div>
        {orders.data && (
          <p className="text-[12.5px] tabular-nums text-subtle">{items.length} orders</p>
        )}
      </div>

      <div className="mt-6 space-y-3">
        {orders.isLoading ? (
          [0, 1].map((index) => <Skeleton key={index} className="h-20 w-full rounded-2xl" />)
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-line bg-[#FAFBFC] px-6 py-16 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-white text-subtle ring-1 ring-line">
              <Package className="size-6" />
            </span>
            <p className="mt-4 text-[14px] font-medium text-ink">还没有订单</p>
            <p className="mt-1.5 max-w-[300px] text-[12.5px] leading-relaxed text-subtle">
              去逛逛秋冬精选，或让 AI 智能导购帮你推荐。
            </p>
            <Button asChild className="mt-5 h-10 rounded-lg bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover">
              <Link href="/">去逛逛</Link>
            </Button>
          </div>
        ) : (
          items.map((order) => <OrderRow key={order.order_no} order={order} />)
        )}
      </div>
    </section>
  );
}
