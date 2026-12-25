"use client";

import { useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, MapPin, Minus, Plus, ShoppingBag, Store, Trash2, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCart, type CartLine } from "@/hooks/use-cart";
import { useMe } from "@/hooks/use-me";
import { api, ApiError, type OrderOut } from "@/lib/api";
import { attrsLabel, floorName, money } from "@/lib/format";
import { cn } from "@/lib/utils";

function newIdemKey(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid
    ? `ord-${uuid}`
    : `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function CheckoutLine({
  line,
  onQuantity,
  onRemove,
}: {
  line: CartLine;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex gap-3 py-4 first:pt-0 last:pb-0">
      <Link
        href={`/products/${line.slug}`}
        className="block size-[72px] shrink-0 overflow-hidden rounded-lg bg-tile"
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
          <div className="min-w-0">
            <Link
              href={`/products/${line.slug}`}
              className="line-clamp-1 text-[13.5px] font-medium text-ink hover:text-brand"
            >
              {line.name}
            </Link>
            <p className="mt-0.5 text-[11.5px] text-subtle">
              {[attrsLabel(line.attrs), `${floorName(line.floor)} · ${line.storeName}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <span className="shrink-0 text-[13.5px] font-semibold tabular-nums text-ink">
            {money(line.unitPrice * line.quantity)}
          </span>
        </div>
        <div className="mt-2.5 flex items-center justify-between">
          <div className="inline-flex h-8 items-center rounded-lg border border-line">
            <button
              type="button"
              aria-label="减少数量"
              onClick={() => onQuantity(line.quantity - 1)}
              className="grid size-8 place-items-center text-subtle transition-colors hover:text-ink"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-7 text-center text-[13px] font-medium tabular-nums">
              {line.quantity}
            </span>
            <button
              type="button"
              aria-label="增加数量"
              disabled={line.quantity >= line.available}
              onClick={() => onQuantity(line.quantity + 1)}
              className="grid size-8 place-items-center text-subtle transition-colors hover:text-ink disabled:opacity-40"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
          <button
            type="button"
            aria-label={`移除 ${line.name}`}
            onClick={onRemove}
            className="grid size-8 place-items-center rounded-lg text-subtle transition-colors hover:bg-tile hover:text-[#B91C1C]"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </div>
    </li>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="text-[12px] font-medium text-ink">{label}</span>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="mt-1.5 h-10 rounded-lg bg-white text-[13px]"
      />
    </label>
  );
}

export default function CheckoutPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me, isLoading: meLoading } = useMe();
  const { lines, count, subtotal, setQuantity, remove, loggedIn, isLoading } = useCart();

  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState({ line1: "", city: "", postal: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 幂等键在组件生命周期内保持不变：失败重试复用同一个键，成功后才轮换
  const idemKeyRef = useRef(newIdemKey());

  useEffect(() => {
    if (me?.name) setContactName((prev) => prev || me.name);
  }, [me]);

  const shippingFee = fulfillment === "delivery" && subtotal < 150 ? 6 : 0;
  const total = subtotal + shippingFee;

  async function placeOrder(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    if (!contactName.trim() || phone.trim().length < 5) {
      setError("请填写联系人与手机号（至少 5 位）。");
      return;
    }
    if (
      fulfillment === "delivery" &&
      (!address.line1.trim() || !address.city.trim() || !address.postal.trim())
    ) {
      setError("请填写完整的配送地址。");
      return;
    }
    setSubmitting(true);
    try {
      const order = await api.post<OrderOut>(
        "/api/orders",
        {
          fulfillment_type: fulfillment,
          contact_name: contactName.trim(),
          contact_phone: phone.trim(),
          address: fulfillment === "delivery" ? { ...address } : undefined,
        },
        { "Idempotency-Key": idemKeyRef.current },
      );
      idemKeyRef.current = newIdemKey();
      await queryClient.invalidateQueries({ queryKey: ["cart"] });
      router.push(`/orders/${order.order_no}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "下单失败，请稍后重试。");
      setSubmitting(false);
    }
  }

  if (meLoading) {
    return (
      <div className="mm-container grid gap-8 py-8 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-brand-soft text-brand">
          <LockKeyhole className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-[26px] font-extrabold tracking-[-0.03em] text-ink">
          登录后结算
        </h1>
        <p className="mt-2 max-w-[380px] text-[13px] leading-relaxed text-subtle">
          购物袋已保存在本机。登录或注册后将自动合并购物袋并完成下单。
        </p>
        <Button
          asChild
          className="mt-6 h-11 rounded-xl bg-brand px-5 text-[13.5px] font-medium text-white hover:bg-brand-hover"
        >
          <Link href="/signin?redirect=/checkout">登录 / 注册</Link>
        </Button>
      </section>
    );
  }

  if (isLoading) {
    return (
      <div className="mm-container grid gap-8 py-8 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (lines.length === 0) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-tile text-subtle">
          <ShoppingBag className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-[24px] font-extrabold tracking-[-0.03em] text-ink">
          购物袋还是空的
        </h1>
        <p className="mt-2 text-[13px] text-subtle">先去秋冬精选里挑一件吧。</p>
        <Button asChild className="mt-6 h-11 rounded-xl bg-brand px-5 text-[13.5px] font-medium text-white hover:bg-brand-hover">
          <Link href="/">继续逛逛</Link>
        </Button>
      </section>
    );
  }

  return (
    <form onSubmit={placeOrder} className="mm-container py-8">
      <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">结算</p>
      <h1 className="mt-1.5 font-display text-[28px] font-extrabold tracking-[-0.03em] text-ink sm:text-[32px]">
        提交订单
      </h1>

      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-[14px] font-semibold text-ink">
              商品 <span className="ml-1 text-[12px] font-normal text-subtle">({count})</span>
            </h2>
            <ul className="mt-4 divide-y divide-line/80">
              {lines.map((line) => (
                <CheckoutLine
                  key={line.key}
                  line={line}
                  onQuantity={(quantity) => {
                    if (quantity <= 0) void remove(line);
                    else void setQuantity(line, quantity);
                  }}
                  onRemove={() => void remove(line)}
                />
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-[14px] font-semibold text-ink">履约方式</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setFulfillment("pickup")}
                className={cn(
                  "rounded-xl border p-3.5 text-left transition-colors",
                  fulfillment === "pickup"
                    ? "border-brand bg-brand-soft/60 ring-2 ring-brand/15"
                    : "border-line bg-white hover:border-[#CBD5E1]",
                )}
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                  <Store className="size-4 text-brand" /> 到店自提
                </span>
                <span className="mt-1 block text-[12px] leading-relaxed text-subtle">
                  免费 · 支付后凭 6 位核销码到对应门店取货。
                </span>
              </button>
              <button
                type="button"
                onClick={() => setFulfillment("delivery")}
                className={cn(
                  "rounded-xl border p-3.5 text-left transition-colors",
                  fulfillment === "delivery"
                    ? "border-brand bg-brand-soft/60 ring-2 ring-brand/15"
                    : "border-line bg-white hover:border-[#CBD5E1]",
                )}
              >
                <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                  <Truck className="size-4 text-brand" /> 配送到家
                </span>
                <span className="mt-1 block text-[12px] leading-relaxed text-subtle">
                  运费 $6 · 满 $150 免运费 · 商场周边 15 公里次日送达。
                </span>
              </button>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field
                label="联系人"
                value={contactName}
                onChange={setContactName}
                placeholder="请输入姓名"
                autoComplete="name"
              />
              <Field
                label="手机号"
                value={phone}
                onChange={setPhone}
                placeholder="请输入手机号"
                type="tel"
                autoComplete="tel"
              />
            </div>

            {fulfillment === "delivery" && (
              <div className="mt-4 space-y-3 rounded-xl bg-[#FAFBFC] p-3.5">
                <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                  <MapPin className="size-3.5 text-brand" /> 收货地址
                </p>
                <Field
                  label="详细地址"
                  value={address.line1}
                  onChange={(value) => setAddress((prev) => ({ ...prev, line1: value }))}
                  placeholder="街道、门牌号"
                  autoComplete="street-address"
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="城市"
                    value={address.city}
                    onChange={(value) => setAddress((prev) => ({ ...prev, city: value }))}
                    autoComplete="address-level2"
                  />
                  <Field
                    label="邮编"
                    value={address.postal}
                    onChange={(value) => setAddress((prev) => ({ ...prev, postal: value }))}
                    autoComplete="postal-code"
                  />
                </div>
              </div>
            )}

            {fulfillment === "pickup" && (
              <p className="mt-4 text-[12px] leading-relaxed text-subtle">
                支付后系统自动生成 6 位自提核销码，到店出示即可取货；商品为你保留 7 天。
              </p>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-32">
          <div className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-[14px] font-semibold text-ink">订单摘要</h2>
            <dl className="mt-4 space-y-2.5 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-subtle">商品（{count} 件）</dt>
                <dd className="tabular-nums text-ink">{money(subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-subtle">
                  {fulfillment === "pickup" ? "到店自提" : "配送运费"}
                </dt>
                <dd className="tabular-nums text-ink">
                  {fulfillment === "pickup" || shippingFee === 0 ? "免费" : money(shippingFee)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2.5 text-[15px] font-semibold">
                <dt>合计</dt>
                <dd className="tabular-nums">{money(total)}</dd>
              </div>
            </dl>

            <Button
              type="submit"
              disabled={submitting}
              className="mt-5 h-12 w-full rounded-xl bg-brand text-[14px] font-medium text-white hover:bg-brand-hover"
            >
              {submitting ? "Placing order…" : `提交订单 · ${money(total)}`}
            </Button>

            {error && (
              <p className="mt-3 rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C]">
                {error}
              </p>
            )}

            <p className="mt-3 text-[11.5px] leading-relaxed text-subtle">
              未支付订单保留 15 分钟，超时后自动取消并释放预占库存。
            </p>
          </div>
        </aside>
      </div>
    </form>
  );
}
