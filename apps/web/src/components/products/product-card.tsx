"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useState } from "react";

import { useCart } from "@/hooks/use-cart";
import type { ProductCard as ProductCardData } from "@/lib/api";
import { fulfillmentLabel, floorName, money } from "@/lib/format";

export function ProductCard({ product }: { product: ProductCardData }) {
  const { add } = useCart();
  const [adding, setAdding] = useState(false);
  const defaultSkuId = product.default_sku_id ?? null;
  const soldOut = product.stock <= 0 || defaultSkuId === null;
  const href = `/products/${product.slug}`;

  async function quickAdd() {
    if (soldOut || adding || defaultSkuId === null) return;
    setAdding(true);
    try {
      await add({
        skuId: defaultSkuId,
        slug: product.slug,
        name: product.name,
        imageUrl: product.image_url ?? null,
        unitPrice: product.price,
        storeName: product.store_name,
        floor: product.floor,
        available: product.stock,
        fulfillmentLabel: product.fulfillment_label,
      });
    } catch {
      // 提示已由 useCart 弹出
    } finally {
      setAdding(false);
    }
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-line bg-white transition-all duration-200 hover:border-[#D6DBE2] hover:shadow-[0_18px_40px_-24px_rgba(17,24,39,0.35)]">
      <div className="relative aspect-[4/3] overflow-hidden bg-tile">
        <Link href={href} className="absolute inset-0 block" aria-label={product.name}>
          <img
            src={product.image_url ?? ""}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.045]"
          />
        </Link>
        <button
          type="button"
          onClick={() => void quickAdd()}
          disabled={soldOut || adding}
          className="absolute bottom-3 left-1/2 z-10 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-white px-4 text-[12.5px] font-semibold text-ink opacity-100 shadow-[0_10px_24px_-12px_rgba(17,24,39,0.45)] transition-all duration-200 hover:border-brand hover:bg-brand hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:focus-visible:translate-y-0 sm:focus-visible:opacity-100"
        >
          <Plus className="size-3.5" strokeWidth={2.4} />
          {soldOut ? "已售罄" : adding ? "加购中…" : "快速加购"}
        </button>
      </div>

      <div className="flex flex-1 flex-col px-4 pb-4 pt-3">
        <p className="truncate text-[12px] text-subtle">
          {floorName(product.floor)} · {product.store_name}
        </p>
        <Link
          href={href}
          className="mt-1 line-clamp-1 text-[15px] font-semibold tracking-[-0.01em] text-ink transition-colors hover:text-brand"
        >
          {product.name}
        </Link>
        <p className="mt-1.5 text-[15px] font-semibold tabular-nums text-ink">
          {money(product.price)}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-subtle">
          <span
            className={`size-1.5 rounded-full ${soldOut ? "bg-[#D1D5DB]" : "bg-brand"}`}
            aria-hidden
          />
          {soldOut ? "暂时缺货" : fulfillmentLabel(product.pickup_type, product.fulfillment_label)}
        </p>
      </div>
    </article>
  );
}
