"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import Link from "next/link";

import { Card, PageHeader, Pill, TableState, btnGhost, tdCls, thCls } from "@/components/admin/ui";
import { api, type DashboardOut } from "@/lib/api";
import { attrsLabel, dateLabel, money, STATUS_TONE, statusLabel } from "@/lib/format";

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-[12px] text-subtle">{label}</p>
      <p className="mt-2 font-display text-[28px] leading-none font-extrabold tracking-[-0.02em] tabular-nums text-ink">
        {value}
      </p>
      {hint && <p className="mt-2 text-[11.5px] text-subtle">{hint}</p>}
    </div>
  );
}

function MiniStat({
  label,
  value,
  href,
  hint,
}: {
  label: string;
  value: string;
  href?: string;
  hint?: string;
}) {
  const body = (
    <div className="flex h-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 transition-colors hover:border-[#D6DBE2]">
      <div className="min-w-0">
        <p className="text-[12px] text-subtle">{label}</p>
        <p className="mt-1 text-[18px] font-semibold tabular-nums text-ink">{value}</p>
        {hint && <p className="mt-0.5 text-[11px] text-subtle">{hint}</p>}
      </div>
      {href && <ArrowUpRight className="size-4 shrink-0 text-subtle" />}
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

export default function AdminDashboardPage() {
  const dashboard = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: () => api.get<DashboardOut>("/api/admin/dashboard"),
  });
  const data = dashboard.data;

  return (
    <>
      <PageHeader
        title="工作台"
        description="今日经营概览、待处理事项与库存预警。"
        actions={
          <button
            type="button"
            className={btnGhost}
            onClick={() => void dashboard.refetch()}
            disabled={dashboard.isFetching}
          >
            <RefreshCw className={`size-3.5 ${dashboard.isFetching ? "animate-spin" : ""}`} /> 刷新
          </button>
        }
      />

      {dashboard.isError && !data ? (
        <Card className="p-8 text-center">
          <p className="text-[13px] text-subtle">工作台数据加载失败，请确认后台服务已启动。</p>
          <button type="button" className={`${btnGhost} mt-4`} onClick={() => void dashboard.refetch()}>
            重试
          </button>
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="今日订单" value={data ? String(data.orders_today) : "—"} hint="今日 00:00 起创建" />
            <Kpi label="今日营收" value={data ? money(data.revenue_today) : "—"} hint="今日支付成功金额" />
            <Kpi label="待取货（自提）" value={data ? String(data.pending_pickup) : "—"} hint="已支付待核销的自提单" />
            <Kpi label="待完成配送" value={data ? String(data.pending_delivery) : "—"} hint="已支付待送达的配送单" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MiniStat label="累计订单" value={data ? String(data.total_orders) : "—"} href="/admin/orders" />
            <MiniStat label="累计营收" value={data ? money(data.total_revenue) : "—"} hint="已支付 + 已完成订单" />
            <MiniStat
              label="在售商品"
              value={data ? `${data.active_products} / ${data.total_products}` : "—"}
              href="/admin/products"
              hint="在售 / 全部商品"
            />
            <MiniStat
              label="待处理工单"
              value={data ? String(data.open_tickets) : "—"}
              href="/admin/tickets"
              hint="状态为待处理"
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-ink">库存预警</h2>
                  <p className="mt-0.5 text-[11.5px] text-subtle">
                    可售库存 ≤ 5 的 SKU{data ? ` · 共 ${data.low_stock_count} 条` : ""}
                  </p>
                </div>
                <Link
                  href="/admin/inventory?low_stock=1"
                  className="inline-flex items-center gap-0.5 text-[12px] font-medium text-brand hover:text-brand-hover"
                >
                  去库存管理 <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-[#FAFBFC]">
                      <th className={thCls}>商品</th>
                      <th className={thCls}>门店 / SKU</th>
                      <th className={thCls}>在库</th>
                      <th className={thCls}>预占</th>
                      <th className={thCls}>可售</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {!data ? (
                      <TableState colSpan={5} loading rows={4} />
                    ) : data.low_stock_items.length === 0 ? (
                      <TableState colSpan={5} text="库存充足，暂无预警" />
                    ) : (
                      data.low_stock_items.map((item) => (
                        <tr key={`${item.store_id}-${item.sku_id}`}>
                          <td className={tdCls}>
                            <p className="max-w-[180px] truncate font-medium">{item.product_name}</p>
                            <p className="text-[11.5px] text-subtle">
                              {attrsLabel(item.attrs) || item.sku_code}
                            </p>
                          </td>
                          <td className={`${tdCls} text-[12px] text-subtle`}>{item.store_name}</td>
                          <td className={`${tdCls} tabular-nums`}>{item.stock}</td>
                          <td className={`${tdCls} tabular-nums text-subtle`}>{item.reserved_stock}</td>
                          <td className={tdCls}>
                            <Pill tone={item.available <= 0 ? "red" : "amber"}>{item.available}</Pill>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-ink">最近订单</h2>
                  <p className="mt-0.5 text-[11.5px] text-subtle">最新 5 笔订单</p>
                </div>
                <Link
                  href="/admin/orders"
                  className="inline-flex items-center gap-0.5 text-[12px] font-medium text-brand hover:text-brand-hover"
                >
                  全部订单 <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line bg-[#FAFBFC]">
                      <th className={thCls}>订单号</th>
                      <th className={thCls}>下单时间</th>
                      <th className={thCls}>金额</th>
                      <th className={thCls}>状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {!data ? (
                      <TableState colSpan={4} loading rows={4} />
                    ) : data.recent_orders.length === 0 ? (
                      <TableState colSpan={4} text="暂无订单" />
                    ) : (
                      data.recent_orders.map((order) => (
                        <tr key={order.order_no}>
                          <td className={tdCls}>
                            <Link
                              href={`/admin/orders/${encodeURIComponent(order.order_no)}`}
                              className="font-mono text-[12.5px] font-semibold text-ink hover:text-brand"
                            >
                              {order.order_no}
                            </Link>
                            <p className="text-[11.5px] text-subtle">
                              {order.contact_name} · {order.item_count} 件
                            </p>
                          </td>
                          <td className={`${tdCls} text-[12px] whitespace-nowrap text-subtle`}>
                            {dateLabel(order.created_at, true)}
                          </td>
                          <td className={`${tdCls} tabular-nums`}>{money(order.total_amount)}</td>
                          <td className={tdCls}>
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATUS_TONE[order.status] ?? "bg-tile text-subtle"}`}
                            >
                              {statusLabel(order.status, order.fulfillment_type, order.status_label)}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
