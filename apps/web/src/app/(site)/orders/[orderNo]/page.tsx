"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  Clock3,
  Loader2,
  MapPin,
  Package,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/use-me";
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
import { cn } from "@/lib/utils";

function ExpiryCountdown({
  expiresAt,
  onExpire,
}: {
  expiresAt: string;
  onExpire: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  const target = new Date(expiresAt).getTime();

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, target - now);
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);

  useEffect(() => {
    if (remaining <= 0 && !fired.current) {
      fired.current = true;
      onExpire();
    }
  }, [remaining, onExpire]);

  return (
    <span className="font-semibold tabular-nums text-ink">
      {String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}
    </span>
  );
}

function Timeline({ order }: { order: OrderOut }) {
  const isPickup = order.fulfillment_type === "pickup";
  const cancelled = order.status === "cancelled";
  const steps = [
    { label: "订单已提交", at: order.created_at, done: true, muted: false },
    {
      label: "已支付",
      at: order.paid_at,
      done: Boolean(order.paid_at),
      muted: cancelled && !order.paid_at,
    },
    {
      label: isPickup ? "已取货" : "已送达",
      at: order.picked_at,
      done: Boolean(order.picked_at),
      muted: cancelled,
    },
  ];

  return (
    <ol className="mt-4 space-y-0">
      {steps.map((step, index) => (
        <li key={step.label} className="relative flex gap-3 pb-5 last:pb-0">
          {index < steps.length - 1 && (
            <span
              className={cn(
                "absolute top-5 left-[11px] h-[calc(100%-16px)] w-px",
                step.done && !step.muted ? "bg-brand/40" : "bg-line",
              )}
            />
          )}
          <span
            className={cn(
              "relative z-10 grid size-[22px] shrink-0 place-items-center rounded-full border",
              step.done && !step.muted
                ? "border-brand bg-brand text-white"
                : "border-line bg-white text-subtle",
            )}
          >
            {step.done && !step.muted ? <Check className="size-3" strokeWidth={3} /> : null}
          </span>
          <div className="min-w-0">
            <p
              className={cn(
                "text-[13px] font-medium",
                step.done && !step.muted ? "text-ink" : "text-subtle",
              )}
            >
              {step.label}
            </p>
            <p className="mt-0.5 text-[11.5px] text-subtle">
              {step.at ? dateLabel(step.at, true) : step.muted ? "不适用" : "待完成"}
            </p>
          </div>
        </li>
      ))}
      {cancelled && (
        <li className="relative flex gap-3">
          <span className="grid size-[22px] shrink-0 place-items-center rounded-full border border-[#E5E7EB] bg-[#F3F4F6] text-[#6B7280]">
            <XCircle className="size-3.5" />
          </span>
          <div>
            <p className="text-[13px] font-medium text-ink">已取消</p>
            <p className="mt-0.5 text-[11.5px] text-subtle">
              {order.cancelled_at ? dateLabel(order.cancelled_at, true) : "—"}
            </p>
          </div>
        </li>
      )}
    </ol>
  );
}

export default function OrderDetailPage() {
  const params = useParams<{ orderNo: string }>();
  const orderNo = String(params.orderNo ?? "");
  const queryClient = useQueryClient();
  const { data: me, isLoading: meLoading } = useMe();

  const order = useQuery({
    queryKey: ["order", orderNo],
    queryFn: () => api.get<OrderOut>(`/api/orders/${encodeURIComponent(orderNo)}`),
    enabled: Boolean(me),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      if (data.status === "pending_payment") return 4000;
      if (data.status === "paid" && data.fulfillment_type === "pickup" && !data.pickup_code) {
        return 1500;
      }
      return false;
    },
  });

  const [busy, setBusy] = useState<"pay" | "cancel" | "redeem" | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const data = order.data;

  useEffect(() => {
    const code = data?.pickup_code;
    if (!code || !data) {
      setQr(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(JSON.stringify({ order: data.order_no, code }), {
      margin: 1,
      width: 260,
      errorCorrectionLevel: "M",
      color: { dark: "#111827", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["order", orderNo] });
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
  };

  async function act(kind: "pay" | "cancel" | "redeem") {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === "pay") {
        await api.post<OrderOut>(`/api/orders/${orderNo}/pay`);
        toast.success("支付成功（模拟），正在生成自提核销码。");
      } else if (kind === "cancel") {
        await api.post<OrderOut>(`/api/orders/${orderNo}/cancel`);
        toast.success("订单已取消，预占库存已释放。");
      } else {
        const code = data?.pickup_code;
        if (!code) return;
        await api.post<OrderOut>(`/api/orders/${orderNo}/redeem`, { pickup_code: code });
        toast.success("核销成功，祝你购物愉快！");
      }
      refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "操作失败，请稍后重试");
    } finally {
      setBusy(null);
    }
  }

  if (meLoading) {
    return (
      <div className="mm-container grid gap-6 py-6 lg:grid-cols-[1.5fr_1fr]">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (!me) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <h1 className="font-display text-[26px] font-extrabold tracking-[-0.03em] text-ink">
          登录后查看订单
        </h1>
        <p className="mt-2 max-w-[360px] text-[13px] leading-relaxed text-subtle">
          订单与自提核销码仅对下单账号可见。
        </p>
        <Button
          asChild
          className="mt-6 h-11 rounded-xl bg-brand px-5 text-[13.5px] font-medium text-white hover:bg-brand-hover"
        >
          <Link href={`/signin?redirect=/orders/${orderNo}`}>登录</Link>
        </Button>
      </section>
    );
  }

  if (order.isLoading) {
    return (
      <div className="mm-container grid gap-6 py-6 lg:grid-cols-[1.5fr_1fr]">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (order.isError || !data) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-tile text-subtle">
          <Package className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-[24px] font-extrabold tracking-[-0.03em] text-ink">
          未找到订单
        </h1>
        <p className="mt-2 text-[13px] text-subtle">
          {order.error instanceof ApiError && order.error.status === 404
            ? `当前账号下没有订单 ${orderNo}。`
            : "加载订单失败，请稍后重试。"}
        </p>
        <Button asChild className="mt-6 h-10 rounded-lg bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover">
          <Link href="/orders">返回我的订单</Link>
        </Button>
      </section>
    );
  }

  const isPickup = data.fulfillment_type === "pickup";
  const address = toAttrs(data.address);
  const itemsTotal =
    Math.round(data.items.reduce((sum, item) => sum + item.line_total, 0) * 100) / 100;
  const totalQty = data.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <section className="mm-container py-6">
      <Link
        href="/orders"
        className="inline-flex items-center gap-1.5 text-[12.5px] text-subtle transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" /> 我的订单
      </Link>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="font-display text-[26px] font-extrabold tracking-[-0.03em] text-ink sm:text-[30px]">
          订单 <span className="font-mono text-[21px] sm:text-[25px]">{data.order_no}</span>
        </h1>
        <span
          className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium ${STATUS_TONE[data.status] ?? "bg-tile text-subtle"}`}
        >
          {statusLabel(data.status, data.fulfillment_type, data.status_label)}
        </span>
      </div>
      <p className="mt-1.5 text-[12.5px] text-subtle">
        下单时间：{dateLabel(data.created_at, true)} · {fulfillmentLabel(data.fulfillment_type, data.fulfillment_label)} · 共 {totalQty} 件
      </p>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          {data.status === "cancelled" ? (
            <div className="rounded-2xl border border-line bg-[#FAFBFC] p-6">
              <div className="flex items-start gap-3">
                <XCircle className="mt-0.5 size-5 shrink-0 text-subtle" />
                <div>
                  <p className="text-[15px] font-semibold text-ink">订单已取消</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-subtle">
                    {dateLabel(data.cancelled_at, true)} ，预占库存已释放。随时可以重新下单。
                  </p>
                  <Button
                    asChild
                    className="mt-4 h-10 rounded-lg bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover"
                  >
                    <Link href="/">返回精选商品</Link>
                  </Button>
                </div>
              </div>
            </div>
          ) : isPickup && data.pickup_code ? (
            <div className="rounded-2xl border border-line bg-white p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
                    {data.status === "picked_up" ? "已取货" : "自提核销码"}
                  </p>
                  <p
                    className={cn(
                      "mt-2 text-[34px] leading-none font-semibold tracking-[0.3em] tabular-nums sm:text-[40px]",
                      data.status === "picked_up" ? "text-subtle line-through" : "text-ink",
                    )}
                  >
                    {data.pickup_code}
                  </p>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-subtle">
                    {data.status === "picked_up"
                      ? `已于 ${dateLabel(data.picked_at, true)} 完成核销，感谢光临 MODA MART。`
                      : "请到门店出示此核销码或二维码取货，商品为你保留 7 天。"}
                  </p>
                  <div className="mt-4 flex items-start gap-2 rounded-xl bg-[#FAFBFC] p-3">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-brand" />
                    <div className="text-[12.5px] leading-relaxed">
                      <p className="font-medium text-ink">
                        {floorName(data.floor)} · {data.store_name}
                      </p>
                      <p className="text-subtle">{storeHint(data.store_address_hint, data.floor)}</p>
                    </div>
                  </div>
                  {data.status === "paid" && (
                    <Button
                      type="button"
                      onClick={() => void act("redeem")}
                      disabled={busy !== null}
                      className="mt-4 h-11 rounded-xl bg-brand px-5 text-[13.5px] font-medium text-white hover:bg-brand-hover"
                    >
                      {busy === "redeem" ? "Verifying…" : "我已到店 · 核销取货"}
                    </Button>
                  )}
                  <p className="mt-2 text-[11px] text-subtle">
                    演示提示：此按钮调用与门店店员相同的核销接口。
                  </p>
                </div>
                {qr && (
                  <div className="shrink-0 rounded-xl border border-line bg-white p-2">
                    <img src={qr} alt={`Pickup QR for ${data.order_no}`} className="size-[148px]" />
                  </div>
                )}
              </div>
            </div>
          ) : isPickup && data.status === "paid" ? (
            <div className="flex items-start gap-3 rounded-2xl border border-line bg-white p-6">
              <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-brand" />
              <div>
                <p className="text-[15px] font-semibold text-ink">正在生成自提核销码…</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-subtle">
                  队列 Worker 正在生成 6 位核销码，页面会自动刷新，通常一秒内完成。
                </p>
              </div>
            </div>
          ) : data.status === "pending_payment" ? (
            <div className="rounded-2xl border border-line bg-white p-6">
              <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
                待支付
              </p>
              <p className="mt-2 text-[15px] leading-relaxed text-ink">
                完成支付后即可锁定商品并收到自提核销码。本订单将在{" "}
                <ExpiryCountdown expiresAt={data.expires_at} onExpire={refresh} /> 后自动取消。
              </p>
              <p className="mt-1.5 text-[12px] text-subtle">
                关单时间：{dateLabel(data.expires_at, true)}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  onClick={() => void act("pay")}
                  disabled={busy !== null}
                  className="h-11 rounded-xl bg-brand px-6 text-[14px] font-medium text-white hover:bg-brand-hover"
                >
                  {busy === "pay" ? "支付中…" : `立即支付 · ${money(data.total_amount)}`}
                </Button>
                <button
                  type="button"
                  onClick={() => void act("cancel")}
                  disabled={busy !== null}
                  className="inline-flex h-11 items-center rounded-xl border border-line bg-white px-4 text-[13px] font-medium text-ink transition-colors hover:border-[#CBD5E1] hover:bg-[#FAFBFC] disabled:opacity-50"
                >
                  {busy === "cancel" ? "取消中…" : "取消订单"}
                </button>
              </div>
              <p className="mt-3 inline-flex items-center gap-1.5 text-[11.5px] text-subtle">
                <ShieldCheck className="size-3.5" /> 演示环境模拟支付，不会产生真实扣款。
              </p>
            </div>
          ) : isPickup ? (
            <div className="rounded-2xl border border-line bg-white p-6">
              <p className="text-[15px] font-semibold text-ink">已取货</p>
              <p className="mt-1 text-[12.5px] text-subtle">
                已于 {dateLabel(data.picked_at, true)} 取货。
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-line bg-white p-6">
              <p className="text-[15px] font-semibold text-ink">
                {data.status === "paid" ? "备货配送中" : "配送订单"}
              </p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-subtle">
                {data.status === "paid"
                  ? `商品将送至 ${address.line1 || "收货地址"}，${address.city} ${address.postal}。16:00 前支付的订单次日送达。`
                  : `已支付订单将于次日发往 ${address.line1 || "收货地址"}。`}
              </p>
              {data.address && (
                <div className="mt-4 flex items-start gap-2 rounded-xl bg-[#FAFBFC] p-3 text-[12.5px]">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-brand" />
                  <div>
                    <p className="font-medium text-ink">{data.contact_name}</p>
                    <p className="text-subtle">
                      {address.line1}, {address.city} {address.postal}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-[14px] font-semibold text-ink">
              商品 <span className="ml-1 text-[12px] font-normal text-subtle">({totalQty})</span>
            </h2>
            <ul className="mt-4 divide-y divide-line/80">
              {data.items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="size-14 shrink-0 overflow-hidden rounded-lg bg-tile">
                    {item.image_url ? (
                      <img
                        src={item.image_url}
                        alt={item.product_name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : null}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-[13px] font-medium text-ink">
                      {item.product_name}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-subtle">
                      {[attrsLabel(item.sku_attrs), `× ${item.quantity}`, money(item.unit_price)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink">
                    {money(item.line_total)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <aside className="space-y-6">
          <div className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-[14px] font-semibold text-ink">订单摘要</h2>
            <dl className="mt-4 space-y-2.5 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-subtle">商品金额</dt>
                <dd className="tabular-nums text-ink">{money(itemsTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-subtle">{isPickup ? "到店自提" : "配送运费"}</dt>
                <dd className="tabular-nums text-ink">
                  {data.shipping_fee > 0 ? money(data.shipping_fee) : "免费"}
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2.5 text-[15px] font-semibold">
                <dt>合计</dt>
                <dd className="tabular-nums">{money(data.total_amount)}</dd>
              </div>
            </dl>
            <div className="mt-4 border-t border-line pt-4 text-[12.5px]">
              <p className="text-subtle">联系人</p>
              <p className="mt-1 font-medium text-ink">{data.contact_name}</p>
              <p className="text-subtle">{data.contact_phone}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-white p-5">
            <h2 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-ink">
              <Clock3 className="size-4 text-brand" /> 订单进度
            </h2>
            <Timeline order={data} />
          </div>

          <div className="flex items-start gap-2 rounded-2xl border border-dashed border-line bg-[#FAFBFC] p-4 text-[12px] leading-relaxed text-subtle">
            <Package className="mt-0.5 size-4 shrink-0 text-subtle" />
            自提订单支付后自动生成 6 位核销码；未支付订单 15 分钟后由队列 Worker 自动取消并释放预占库存。
          </div>
        </aside>
      </div>
    </section>
  );
}
