"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";

import { FilterBar } from "@/components/products/filter-bar";
import { ProductGrid } from "@/components/products/product-grid";
import { api, qs, type CategoryOut, type ProductListPage } from "@/lib/api";
import { categoryName } from "@/lib/format";
import type { ProductFilter, ProductSort } from "@/lib/types";

export default function CategoryPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params.slug ?? "");
  const [filter, setFilter] = useState<ProductFilter>("featured");
  const [sort, setSort] = useState<ProductSort>("featured");

  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<CategoryOut[]>("/api/categories"),
    staleTime: 5 * 60_000,
  });
  const name = categoryName(slug, categories.data?.find((category) => category.slug === slug)?.name);

  const products = useQuery({
    queryKey: ["products", { category: slug, filter, sort }],
    queryFn: () =>
      api.get<ProductListPage>(
        `/api/products${qs({
          category: slug,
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
            精选系列
          </p>
          <h1 className="mt-1.5 font-display text-[30px] font-extrabold tracking-[-0.03em] text-ink sm:text-[36px]">
            {name}
          </h1>
        </div>
        <p className="text-[12.5px] tabular-nums text-subtle">
          {products.data ? `${products.data.total} items` : ""}
        </p>
      </div>
      <div className="mt-6">
        <FilterBar filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />
      </div>
      <div className="mt-5">
        <ProductGrid products={products.data?.items ?? []} loading={products.isLoading} skeletonCount={8} />
      </div>
    </section>
  );
}
