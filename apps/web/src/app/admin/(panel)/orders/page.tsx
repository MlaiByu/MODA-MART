"use client";

import { useQuery } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  Card,
  PageHeader,
  Pagination,
  TableState,
  btnGhost,
  btnSmall,
  inputCls,
  tdCls,
  thCls,
} from "@/components/admin/ui";
import { useDebounced } from "@/hooks/use-debounced";
import {
  api,
  qs,
  type AdminOrderListOut,
  type StoreOut,
} from "@/lib/api";
import { FULFILLMENT_TYPE_OPTIONS, ORDER_STATUS_OPTIONS } from "@/lib/admin";
import { dateLabel, fulfillmentLabel, money, STATUS_TONE, statusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

export default function AdminOrdersPage() {
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q.trim(), 250);
  const [status, setStatus] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState("");
  const [storeId, setStoreId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, status, fulfillmentType, storeId, dateFrom, dateTo]);

  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => api.get<StoreOut[]>("/api/stores"),
    staleTime: 5 * 60_000,
  });
  const orders = useQuery({
    queryKey: [
      "admin-orders",
      { q: debouncedQ, status, fulfillmentType, storeId, dateFrom, dateTo, page },
    ],
    queryFn: () =>
      api.get<AdminOrderListOut>(
        `/api/admin/orders${qs({
          q: debouncedQ || undefined,
          status: status || undefined,
          fulfillment_type: fulfillmentType || undefined,
          store_id: storeId || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          page,
          page_size: PAGE_SIZE,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  function resetFilters() {
    setQ("");
    setStatus("");
    setFulfillmentType("");
    setStoreId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  }

  const items = orders.data?.items ?? [];
  const total = orders.data?.total ?? 0;
  const hasFilter = Boolean(q || status || fulfillmentType || storeId || dateFrom || dateTo);

  return (
    <>
      <PageHeader
        title="订单管理"
        description="按状态、履约方式、门店与日期检索订单；待支付订单可取消并释放库存，已支付订单可完成自提核销或配送送达。"
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="订单号 / 联系人 / 手机号"
            className={cn(inputCls, "w-full sm:w-[210px]")}
          />
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className={cn(inputCls, "w-[110px]")}
            aria-label="按状态筛选"
          >
            <option value="">全部状态</option>
            {ORDER_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            value={fulfillmentType}
            onChange={(event) => setFulfillmentType(event.target.value)}
            className={cn(inputCls, "w-[120px]")}
            aria-label="按履约方式筛选"
          >
            <option value="">全部履约</option>
            {FULFILLMENT_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            value={storeId}
            onChange={(event) => setStoreId(event.target.value)}
            className={cn(inputCls, "w-[150px]")}
            aria-label="按门店筛选"
          >
            <option value="">全部门店</option>
            {(stores.data ?? []).map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className={cn(inputCls, "w-[138px]")}
            aria-label="开始日期"
          />
          <span className="text-[12px] text-subtle">至</span>
          <input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className={cn(inputCls, "w-[138px]")}
            aria-label="结束日期"
          />
          {hasFilter && (
            <button type="button" className={btnGhost} onClick={resetFilters}>
              <RotateCcw className="size-3.5" /> 重置
            </button>
          )}
          <span className="ml-auto text-[12px] tabular-nums text-subtle">
            {orders.data ? `共 ${total} 笔订单` : "加载中…"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1060px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>订单号</th>
                <th className={thCls}>下单时间</th>
                <th className={thCls}>联系人</th>
                <th className={thCls}>履约方式</th>
                <th className={thCls}>门店</th>
                <th className={thCls}>件数</th>
                <th className={thCls}>金额</th>
                <th className={thCls}>状态</th>
                <th className={thCls}>操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.isLoading ? (
                <TableState colSpan={9} loading rows={6} />
              ) : orders.isError ? (
                <TableState colSpan={9} text="订单列表加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={9} text="没有匹配的订单" />
              ) : (
                items.map((order) => (
                  <tr key={order.order_no}>
                    <td className={tdCls}>
                      <Link
                        href={`/admin/orders/${encodeURIComponent(order.order_no)}`}
                        className="font-mono text-[12.5px] font-semibold text-ink hover:text-brand"
                      >
                        {order.order_no}
                      </Link>
                    </td>
                    <td className={`${tdCls} text-[12px] whitespace-nowrap text-subtle`}>
                      {dateLabel(order.created_at, true)}
                    </td>
                    <td className={tdCls}>
                      <p className="font-medium text-ink">{order.contact_name}</p>
                      <p className="text-[11.5px] text-subtle">{order.contact_phone}</p>
                    </td>
                    <td className={`${tdCls} text-[12.5px]`}>
                      {fulfillmentLabel(order.fulfillment_type, order.fulfillment_label)}
                    </td>
                    <td className={`${tdCls} text-[12.5px] text-subtle`}>{order.store_name ?? "—"}</td>
                    <td className={`${tdCls} tabular-nums`}>{order.item_count}</td>
                    <td className={`${tdCls} tabular-nums`}>{money(order.total_amount)}</td>
                    <td className={tdCls}>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${STATUS_TONE[order.status] ?? "bg-tile text-subtle"}`}
                      >
                        {statusLabel(order.status, order.fulfillment_type, order.status_label)}
                      </span>
                    </td>
                    <td className={tdCls}>
                      <Link
                        href={`/admin/orders/${encodeURIComponent(order.order_no)}`}
                        className={btnSmall}
                      >
                        查看详情
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </Card>
    </>
  );
}
