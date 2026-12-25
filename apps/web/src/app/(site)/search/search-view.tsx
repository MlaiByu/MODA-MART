"use client";

import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { ProductGrid } from "@/components/products/product-grid";
import { api, qs, type SearchResponse } from "@/lib/api";
import { floorAnchor, floorName } from "@/lib/format";
import { useAi } from "@/store/ai";

export function SearchView() {
  const searchParams = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const openDrawer = useAi((state) => state.openDrawer);

  const results = useQuery({
    queryKey: ["search-page", query],
    queryFn: () => api.get<SearchResponse>(`/api/search${qs({ q: query, limit: 24 })}`),
    enabled: Boolean(query),
    staleTime: 15_000,
  });

  const products = results.data?.products ?? [];
  const stores = results.data?.stores ?? [];

  return (
    <section className="mm-container pt-8">
      <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">搜索</p>
      <div className="mt-1.5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-[28px] font-extrabold tracking-[-0.03em] text-ink sm:text-[34px]">
          {query ? `Results for “${query}”` : "搜索 MODA MART"}
        </h1>
        {query && results.data && (
          <p className="text-[12.5px] tabular-nums text-subtle">
            {products.length} products · {stores.length} stores · via {results.data.engine}
          </p>
        )}
      </div>

      {query && stores.length > 0 && (
        <div className="mt-6">
          <h2 className="text-[11px] font-semibold tracking-[0.14em] text-subtle uppercase">
            相关门店
          </h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {stores.map((store) => (
              <Link
                key={store.id}
                href={`/stores#${floorAnchor(store.floor)}`}
                className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-white px-3.5 text-[12.5px] font-medium text-ink transition-colors hover:border-brand/50 hover:text-brand"
              >
                <span className="text-[11px] text-subtle">{floorName(store.floor)}</span>
                {store.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <ProductGrid
          products={products}
          loading={Boolean(query) && results.isLoading}
          skeletonCount={4}
          emptyText={
            query
              ? `没有找到与“${query}”匹配的商品，换个关键词，或让 AI 智能导购帮你挑。`
              : "请在上方搜索框输入关键词。"
          }
        />
      </div>

      {query && !results.isLoading && (
        <div className="mt-8 flex flex-col items-start gap-3 rounded-2xl border border-line bg-[#FAFBFC] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-subtle">
            找不到合适的？让 AI 导购根据你的预算和楼层帮你挑。
          </p>
          <button
            type="button"
            onClick={() => openDrawer({ prompt: `推荐和「${query}」相关的商品` })}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-brand px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-brand-hover"
          >
            <Sparkles className="size-3.5" />
            问问 AI 导购
          </button>
        </div>
      )}
    </section>
  );
}
