"use client";

import { Skeleton } from "@/components/ui/skeleton";
import type { ProductCard as ProductCardData } from "@/lib/api";

import { ProductCard } from "./product-card";

function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2 px-4 pb-4 pt-3">
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-3 w-2/5" />
      </div>
    </div>
  );
}

export function ProductGrid({
  products,
  loading,
  skeletonCount = 8,
  emptyText = "当前筛选下暂无商品，换个系列或条件试试。",
}: {
  products: ProductCardData[];
  loading?: boolean;
  skeletonCount?: number;
  emptyText?: string;
}) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-6 lg:grid-cols-4">
        {Array.from({ length: skeletonCount }).map((_, index) => (
          <CardSkeleton key={index} />
        ))}
      </div>
    );
  }
  if (products.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-[#FAFBFC] px-6 py-16 text-center text-[13px] text-subtle">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-6 lg:grid-cols-4">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
