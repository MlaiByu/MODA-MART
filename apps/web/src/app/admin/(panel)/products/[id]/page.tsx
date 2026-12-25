"use client";

import { useParams } from "next/navigation";

import { ProductForm } from "@/components/admin/product-form";

export default function EditProductPage() {
  const params = useParams<{ id: string }>();
  const productId = Number(params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return <p className="text-[13px] text-subtle">无效的商品 ID</p>;
  }
  return <ProductForm productId={productId} />;
}
