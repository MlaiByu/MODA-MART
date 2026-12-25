"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Clock3,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCart } from "@/hooks/use-cart";
import { api, type ProductDetail } from "@/lib/api";
import {
  attrsLabel,
  categoryName,
  floorAnchor,
  floorName,
  fulfillmentLabel,
  money,
  toAttrs,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAi } from "@/store/ai";

export default function ProductDetailPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params.slug ?? "");
  const router = useRouter();
  const openAi = useAi((state) => state.openDrawer);
  const { add } = useCart();

  const [skuId, setSkuId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [adding, setAdding] = useState(false);

  const detail = useQuery({
    queryKey: ["product", slug],
    queryFn: () => api.get<ProductDetail>(`/api/products/${slug}`),
    retry: false,
  });
  const product = detail.data;

  const selectedSku = useMemo(() => {
    if (!product) return null;
    return (
      product.skus.find((sku) => sku.id === skuId) ??
      product.skus.find((sku) => sku.is_active && sku.available > 0) ??
      product.skus[0] ??
      null
    );
  }, [product, skuId]);

  async function addToBag(goCheckout = false) {
    if (!product || !selectedSku || adding) return;
    if (!selectedSku.is_active || selectedSku.available <= 0) {
      toast.error("该规格暂时缺货，试试其他规格");
      return;
    }
    setAdding(true);
    try {
      await add({
        skuId: selectedSku.id,
        slug: product.slug,
        name: product.name,
        imageUrl: product.image_url ?? null,
        unitPrice: selectedSku.price,
        attrs: toAttrs(selectedSku.attrs),
        storeName: product.store_name,
        floor: product.floor,
        available: selectedSku.available,
        fulfillmentLabel: product.fulfillment_label,
        quantity,
      });
      if (goCheckout) router.push("/checkout");
    } catch {
      // 提示已由 useCart 弹出
    } finally {
      setAdding(false);
    }
  }

  if (detail.isLoading) {
    return (
      <section className="mm-container grid gap-8 py-8 lg:grid-cols-[1.05fr_1fr] lg:gap-12">
        <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
        <div className="space-y-4 pt-2">
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </section>
    );
  }

  if (detail.isError || !product) {
    return (
      <section className="mm-container flex flex-col items-center py-24 text-center">
        <h1 className="font-display text-2xl font-extrabold text-ink">商品不存在</h1>
        <p className="mt-2 text-[13px] text-subtle">
          该商品可能已下架或暂时无法购买。
        </p>
        <Button asChild className="mt-6 h-10 rounded-lg bg-brand px-4 text-[13px] text-white hover:bg-brand-hover">
          <Link href="/">返回首页</Link>
        </Button>
      </section>
    );
  }

  const available = selectedSku?.available ?? 0;
  const price = selectedSku?.price ?? product.price;
  const soldOut = !selectedSku || !selectedSku.is_active || available <= 0;

  return (
    <section className="mm-container py-6">
      <nav aria-label="面包屑导航" className="flex items-center gap-1.5 text-[12px] text-subtle">
        <Link href="/" className="transition-colors hover:text-ink">
          首页
        </Link>
        <ChevronRight className="size-3.5" />
        <Link href={`/category/${product.category_slug}`} className="transition-colors hover:text-ink">
          {categoryName(product.category_slug, product.category)}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="truncate text-ink">{product.name}</span>
      </nav>

      <div className="mt-5 grid gap-8 lg:grid-cols-[1.05fr_1fr] lg:gap-12">
        <div>
          <div className="overflow-hidden rounded-2xl border border-line bg-tile">
            <img
              src={product.image_url ?? ""}
              alt={product.name}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[
              { icon: Store, title: fulfillmentLabel(product.pickup_type, product.fulfillment_label), text: "免费自提" },
              { icon: RotateCcw, title: "7 天无理由退换", text: "未穿着且吊牌完整" },
              { icon: ShieldCheck, title: "官方正品", text: "专柜质保" },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-line bg-white px-3 py-3 text-[12px] text-subtle"
              >
                <item.icon className="size-4 text-brand" />
                <p className="mt-1.5 font-medium text-ink">{item.title}</p>
                <p className="mt-0.5">{item.text}</p>
              </div>
            ))}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold tracking-[0.14em] text-subtle uppercase">
            {categoryName(product.category_slug, product.category)} · {product.brand}
          </p>
          <h1 className="mt-2 font-display text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-ink sm:text-[34px]">
            {product.name}
          </h1>

          <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-[26px] font-semibold tabular-nums text-ink">{money(price)}</span>
            <span className={cn("text-[12px]", soldOut ? "text-[#B91C1C]" : "text-[#15803D]")}>
              {soldOut
                ? "本门店暂时缺货"
                : `有货 · 剩余 ${available} 件`}
            </span>
          </div>

          <p className="mt-4 text-[14px] leading-[1.75] text-subtle">{product.description}</p>

          {product.highlights.length > 0 && (
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {product.highlights.map((highlight) => (
                <li key={highlight} className="flex items-start gap-2 text-[13px] text-ink">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-brand" />
                  {highlight}
                </li>
              ))}
            </ul>
          )}

          {product.skus.length > 1 && (
            <div className="mt-6">
              <p className="text-[12px] font-medium text-ink">
                规格
                {selectedSku && attrsLabel(selectedSku.attrs) ? (
                  <span className="ml-2 font-normal text-subtle">
                    {attrsLabel(selectedSku.attrs)}
                  </span>
                ) : null}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {product.skus.map((sku) => {
                  const selected = selectedSku?.id === sku.id;
                  const unavailable = !sku.is_active || sku.available <= 0;
                  return (
                    <button
                      key={sku.id}
                      type="button"
                      onClick={() => {
                        setSkuId(sku.id);
                        setQuantity(1);
                      }}
                      className={cn(
                        "inline-flex h-10 min-w-[52px] items-center justify-center rounded-lg border px-3 text-[13px] font-medium transition-colors",
                        selected
                          ? "border-brand bg-brand text-white"
                          : "border-line bg-white text-ink hover:border-[#CBD5E1]",
                        unavailable && !selected && "text-subtle line-through",
                      )}
                      aria-pressed={selected}
                      title={unavailable ? "暂时缺货" : undefined}
                    >
                      {attrsLabel(sku.attrs) || "标准规格"}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="inline-flex h-12 items-center rounded-xl border border-line bg-white">
              <button
                type="button"
                aria-label="减少数量"
                onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                disabled={quantity <= 1}
                className="grid h-12 w-11 place-items-center text-subtle transition-colors hover:text-ink disabled:opacity-40"
              >
                <Minus className="size-4" />
              </button>
              <span className="w-8 text-center text-[14px] font-medium tabular-nums text-ink">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="增加数量"
                onClick={() => setQuantity((value) => Math.min(Math.max(available, 1), value + 1))}
                disabled={soldOut || quantity >= available}
                className="grid h-12 w-11 place-items-center text-subtle transition-colors hover:text-ink disabled:opacity-40"
              >
                <Plus className="size-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => void addToBag(false)}
              disabled={soldOut || adding}
              className="inline-flex h-12 flex-1 basis-44 items-center justify-center gap-2 rounded-xl bg-brand px-6 text-[14px] font-medium text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {adding ? "加购中…" : soldOut ? "暂时缺货" : "加入购物袋"}
            </button>
            <button
              type="button"
              onClick={() => void addToBag(true)}
              disabled={soldOut || adding}
              className="inline-flex h-12 items-center justify-center rounded-xl border border-line bg-white px-5 text-[14px] font-medium text-ink transition-colors hover:border-[#CBD5E1] hover:bg-[#FAFBFC] disabled:cursor-not-allowed disabled:opacity-50"
            >
              立即购买
            </button>
          </div>

          <div className="mt-4 rounded-xl border border-line bg-[#FAFBFC] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-brand" />
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    自提门店：{floorName(product.floor)} · {product.store_name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-subtle">
                    <Clock3 className="size-3.5" />
                    {fulfillmentLabel(product.pickup_type, product.fulfillment_label)} · 免费 ·{" "}
                    {soldOut ? "补货中" : "支付后生成自提码"}
                  </p>
                </div>
              </div>
              <Link
                href={`/stores#${floorAnchor(product.floor)}`}
                className="shrink-0 text-[12px] font-medium text-brand hover:underline"
              >
                查看门店
              </Link>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openAi({ product: { slug: product.slug, name: product.name } })}
            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-brand/40 bg-brand-soft/60 text-[13.5px] font-medium text-brand transition-colors hover:border-brand hover:bg-brand-soft"
          >
            <Sparkles className="size-4" />
            问问 AI 智能导购这款商品
          </button>
        </div>
      </div>
    </section>
  );
}
