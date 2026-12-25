"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, ShoppingBag, Truck, XCircle } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
  ButtonSpinner,
  Card,
  PageHeader,
  TableState,
  btnDanger,
  btnGhost,
  btnPrimary,
  inputCls,
  tdCls,
  thCls,
} from "@/components/admin/ui";
import { api, ApiError, type OrderOut } from "@/lib/api";
import {
  attrsLabel,
  dateLabel,
  floorName,
  fulfillmentLabel,
  money,
  STATUS_TONE,
  statusLabel,
  storeHint,
  toAttrs,
} from "@/lib/format";

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span className="shrink-0 text-[12px] text-subtle">{label}</span>
      <span className="min-w-0 text-right text-[12.5px] text-ink">{children}</span>
    </div>
  );
}

export default function AdminOrderDetailPage() {
  const params = useParams<{ orderNo: string }>();
  const orderNo = decodeURIComponent(params.orderNo);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<"cancel" | "complete" | null>(null);
  const [pickupCode, setPickupCode] = useState("");

  const order = useQuery({
    queryKey: ["admin-order", orderNo],
    queryFn: () => api.get<OrderOut>(`/api/admin/orders/${encodeURIComponent(orderNo)}`),
  });
  const data = order.data;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["admin-order", orderNo] });
    void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-inventories"] });
  }

  async function cancelOrder() {
    if (busy) return;
    if (!window.confirm("确认取消该待支付订单？取消后预占库存会被释放。")) return;
    setBusy("cancel");
    try {
      await api.post(`/api/admin/orders/${encodeURIComponent(orderNo)}/cancel`);
      toast.success("订单已取消，预占库存已释放");
      refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "取消失败，请稍后重试");
    } finally {
      setBusy(null);
    }
  }

  async function completeOrder() {
    if (busy || !data) return;
    const isPickup = data.fulfillment_type === "pickup";
    const code = pickupCode.trim();
    if (isPickup && !/^\d{6}$/.test(code)) {
      toast.error("请输入 6 位自提核销码");
      return;
    }
    const confirmText = isPickup
      ? `确认核销订单 ${data.order_no}？`
      : `确认订单 ${data.order_no} 已送达并完成配送？`;
    if (!window.confirm(confirmText)) return;
    setBusy("complete");
    try {
      await api.post(
        `/api/admin/orders/${encodeURIComponent(orderNo)}/complete`,
        isPickup ? { pickup_code: code } : {},
      );
      toast.success(isPickup ? "核销成功，订单已完成" : "已完成配送");
      setPickupCode("");
      refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "操作失败，请稍后重试");
    } finally {
      setBusy(null);
    }
  }

  if (order.isLoading) {
    return (
      <>
        <PageHeader title="订单详情" description="正在加载订单信息…" />
        <Card className="space-y-3 p-5">
          <div className="h-8 w-1/2 animate-pulse rounded-lg bg-tile" />
          <div className="h-24 w-full animate-pulse rounded-lg bg-tile" />
        </Card>
      </>
    );
  }

  if (order.isError || !data) {
    return (
      <>
        <PageHeader title="订单详情" />
        <Card className="p-8 text-center">
          <p className="text-[13px] text-subtle">订单不存在或加载失败。</p>
          <Link href="/admin/orders" className={`${btnGhost} mt-4`}>
            返回订单列表
          </Link>
        </Card>
      </>
    );
  }

  const isPickup = data.fulfillment_type === "pickup";
  const address = toAttrs(data.address);
  const canCancel = data.status === "pending_payment";
  const canComplete = data.status === "paid";

  return (
    <>
      <PageHeader
        title={`订单 ${data.order_no}`}
        description={`${dateLabel(data.created_at, true)} 下单 · ${fulfillmentLabel(data.fulfillment_type, data.fulfillment_label)} · 共 ${data.item_count} 件`}
        actions={
          <>
            <Link href="/admin/orders" className={btnGhost}>
              <ArrowLeft className="size-3.5" /> 返回列表
            </Link>
            {canCancel && (
              <button
                type="button"
                className={`${btnDanger} h-9 px-3 text-[13px]`}
                disabled={busy !== null}
                onClick={() => void cancelOrder()}
              >
                {busy === "cancel" ? <ButtonSpinner label="处理中…" /> : <><XCircle className="size-3.5" /> 取消订单并释放库存</>}
              </button>
            )}
            {canComplete && isPickup && (
              <div className="flex items-center gap-1.5">
                <input
                  value={pickupCode}
                  onChange={(event) => setPickupCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6 位核销码"
                  inputMode="numeric"
                  aria-label="自提核销码"
                  className={`${inputCls} h-9 w-[120px] text-center font-mono tracking-[0.2em]`}
                />
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={busy !== null}
                  onClick={() => void completeOrder()}
                >
                  {busy === "complete" ? <ButtonSpinner label="核销中…" /> : <><CheckCircle2 className="size-3.5" /> 核销取货</>}
                </button>
              </div>
            )}
            {canComplete && !isPickup && (
              <button
                type="button"
                className={btnPrimary}
                disabled={busy !== null}
                onClick={() => void completeOrder()}
              >
                {busy === "complete" ? <ButtonSpinner label="处理中…" /> : <><Truck className="size-3.5" /> 完成配送</>}
              </button>
            )}
          </>
        }
      />

      <div className="space-y-5">
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex rounded-full px-2.5 py-1 text-[12px] font-medium ${STATUS_TONE[data.status] ?? "bg-tile text-subtle"}`}
            >
              {statusLabel(data.status, data.fulfillment_type, data.status_label)}
            </span>
            <span className="text-[12.5px] text-subtle">
              {canCancel && `等待支付，${dateLabel(data.expires_at, true)} 自动关闭`}
              {canComplete && isPickup && (data.pickup_code ? `自提核销码 ${data.pickup_code}` : "自提核销码生成中…")}
              {canComplete && !isPickup && "已支付，等待完成配送"}
              {data.status === "picked_up" && (isPickup ? `已核销取货（${dateLabel(data.picked_at, true)}）` : `已送达完成（${dateLabel(data.picked_at, true)}）`)}
              {data.status === "cancelled" && `订单已取消（${dateLabel(data.cancelled_at, true)}）`}
            </span>
          </div>
          <span className="text-[12px] text-subtle">顾客：{data.contact_name} · {data.contact_phone}</span>
        </Card>

        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="p-4">
            <h2 className="text-[13.5px] font-semibold text-ink">顾客与收货信息</h2>
            <div className="mt-2 divide-y divide-line/70">
              <InfoRow label="联系人">{data.contact_name}</InfoRow>
              <InfoRow label="联系电话">{data.contact_phone}</InfoRow>
              <InfoRow label="履约方式">
                {fulfillmentLabel(data.fulfillment_type, data.fulfillment_label)}
              </InfoRow>
              {address && Object.keys(address).length > 0 ? (
                <InfoRow label="配送地址">
                  <span className="block text-left">
                    {Object.values(address).filter(Boolean).join(" · ")}
                  </span>
                </InfoRow>
              ) : (
                <InfoRow label="配送地址">—</InfoRow>
              )}
            </div>
          </Card>

          <Card className="p-4">
            <h2 className="text-[13.5px] font-semibold text-ink">门店与金额</h2>
            <div className="mt-2 divide-y divide-line/70">
              <InfoRow label="取货门店">{data.store_name ?? "—"}</InfoRow>
              <InfoRow label="门店位置">
                {storeHint(data.store_address_hint, data.floor) ||
                  (data.floor ? floorName(data.floor) : "—")}
              </InfoRow>
              <InfoRow label="自提核销码">
                <span className="font-mono">{data.pickup_code ?? "—"}</span>
              </InfoRow>
              <InfoRow label="商品件数">{data.item_count} 件</InfoRow>
              <InfoRow label="运费">{money(data.shipping_fee)}</InfoRow>
              <InfoRow label="订单合计">
                <span className="font-semibold tabular-nums">{money(data.total_amount)}</span>
              </InfoRow>
            </div>
          </Card>

          <Card className="p-4">
            <h2 className="text-[13.5px] font-semibold text-ink">时间线</h2>
            <div className="mt-2 divide-y divide-line/70">
              <InfoRow label="下单时间">{dateLabel(data.created_at, true)}</InfoRow>
              <InfoRow label="支付截止">{dateLabel(data.expires_at, true)}</InfoRow>
              <InfoRow label="支付时间">{dateLabel(data.paid_at, true)}</InfoRow>
              <InfoRow label="取消时间">{dateLabel(data.cancelled_at, true)}</InfoRow>
              <InfoRow label="完成时间">{dateLabel(data.picked_at, true)}</InfoRow>
            </div>
          </Card>
        </div>

        <Card>
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <ShoppingBag className="size-4 text-subtle" />
            <h2 className="text-[13.5px] font-semibold text-ink">商品明细</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-[#FAFBFC]">
                  <th className={thCls}>商品</th>
                  <th className={thCls}>规格</th>
                  <th className={thCls}>单价</th>
                  <th className={thCls}>数量</th>
                  <th className={thCls}>小计</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.length === 0 ? (
                  <TableState colSpan={5} text="暂无商品明细" />
                ) : (
                  data.items.map((item) => (
                    <tr key={item.id}>
                      <td className={tdCls}>
                        <div className="flex items-center gap-3">
                          <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-tile">
                            {item.image_url ? (
                              <img
                                src={item.image_url}
                                alt=""
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : null}
                          </span>
                          <span className="max-w-[280px] truncate font-medium">{item.product_name}</span>
                        </div>
                      </td>
                      <td className={`${tdCls} text-[12px] text-subtle`}>
                        {attrsLabel(item.sku_attrs) || "—"}
                      </td>
                      <td className={`${tdCls} tabular-nums`}>{money(item.unit_price)}</td>
                      <td className={`${tdCls} tabular-nums`}>{item.quantity}</td>
                      <td className={`${tdCls} tabular-nums`}>{money(item.line_total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
