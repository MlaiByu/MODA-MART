"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { FilterBar } from "@/components/products/filter-bar";
import { ProductGrid } from "@/components/products/product-grid";
import { api, qs, type ProductListPage } from "@/lib/api";
import type { ProductFilter, ProductSort } from "@/lib/types";

export default function OffersPage() {
  const [filter, setFilter] = useState<ProductFilter>("exclusive");
  const [sort, setSort] = useState<ProductSort>("featured");

  const products = useQuery({
    queryKey: ["products", { offers: true, filter, sort }],
    queryFn: () =>
      api.get<ProductListPage>(
        `/api/products${qs({
          filter: filter === "featured" ? undefined : filter,
          sort,
          page_size: 24,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  return (
    <section className="mm-container pt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
            优惠活动
          </p>
          <h1 className="mt-1.5 font-display text-[30px] font-extrabold tracking-[-0.03em] text-ink sm:text-[36px]">
            旗舰限定
          </h1>
          <p className="mt-2 max-w-[520px] text-[13.5px] leading-relaxed text-subtle">
            汇集各旗舰门店的限定配色与商场独家单品。MODA Club 会员生日当月享双倍积分。
          </p>
        </div>
        <p className="text-[12.5px] tabular-nums text-subtle">
          {products.data ? `${products.data.total} exclusive items` : ""}
        </p>
      </div>
      <div className="mt-6">
        <FilterBar filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />
      </div>
      <div className="mt-5">
        <ProductGrid products={products.data?.items ?? []} loading={products.isLoading} skeletonCount={4} />
      </div>
    </section>
  );
}
