"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Hero } from "@/components/home/hero";
import { FilterBar } from "@/components/products/filter-bar";
import { ProductGrid } from "@/components/products/product-grid";
import { api, qs, type HomePage, type ProductListPage } from "@/lib/api";
import type { ProductFilter, ProductSort } from "@/lib/types";

export default function HomePageRoute() {
  const [filter, setFilter] = useState<ProductFilter>("featured");
  const [sort, setSort] = useState<ProductSort>("featured");

  const home = useQuery({
    queryKey: ["home"],
    queryFn: () => api.get<HomePage>("/api/home"),
    staleTime: 5 * 60_000,
  });

  const products = useQuery({
    queryKey: ["products", { filter, sort }],
    queryFn: () =>
      api.get<ProductListPage>(
        // 「All Featured」展示全部精选并按精选顺序排列；其余芯片对应 API 的筛选条件
        `/api/products${qs({
          filter: filter === "featured" ? undefined : filter,
          sort,
          page_size: 16,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  return (
    <>
      <Hero hero={home.data?.hero} />
      <section id="collection" className="mm-container scroll-mt-32 pb-4">
        <FilterBar filter={filter} sort={sort} onFilter={setFilter} onSort={setSort} />
        <div className="mt-5">
          <ProductGrid products={products.data?.items ?? []} loading={products.isLoading} />
        </div>
      </section>
    </>
  );
}
