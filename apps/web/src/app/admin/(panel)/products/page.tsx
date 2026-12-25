"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Card,
  PageHeader,
  Pagination,
  Pill,
  TableState,
  btnDanger,
  btnPrimary,
  btnSmall,
  inputCls,
  tdCls,
  thCls,
} from "@/components/admin/ui";
import { useAdminMe } from "@/hooks/use-admin-me";
import { useDebounced } from "@/hooks/use-debounced";
import {
  api,
  ApiError,
  qs,
  type AdminProductListOut,
  type AdminProductSummary,
  type CategoryOut,
  type StoreOut,
} from "@/lib/api";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

export default function AdminProductsPage() {
  const queryClient = useQueryClient();
  const { data: me } = useAdminMe();
  const isAdmin = me?.role === "admin";

  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q.trim(), 250);
  const [category, setCategory] = useState("");
  const [storeId, setStoreId] = useState("");
  const [activeState, setActiveState] = useState("");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, category, storeId, activeState]);

  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<CategoryOut[]>("/api/categories"),
    staleTime: 5 * 60_000,
  });
  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => api.get<StoreOut[]>("/api/stores"),
    staleTime: 5 * 60_000,
  });
  const products = useQuery({
    queryKey: ["admin-products", { q: debouncedQ, category, storeId, activeState, page }],
    queryFn: () =>
      api.get<AdminProductListOut>(
        `/api/admin/products${qs({
          q: debouncedQ || undefined,
          category: category || undefined,
          store_id: storeId || undefined,
          is_active: activeState || undefined,
          page,
          page_size: PAGE_SIZE,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  const refreshList = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
  };

  async function toggleStatus(item: AdminProductSummary) {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await api.post(`/api/admin/products/${item.id}/status`, { is_active: !item.is_active });
      toast.success(item.is_active ? `已下架「${item.name}」` : `已上架「${item.name}」`);
      refreshList();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "操作失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  async function removeProduct(item: AdminProductSummary) {
    if (busyId) return;
    if (!window.confirm(`确认删除「${item.name}」？删除后前台不再展示，历史订单快照不受影响。`)) return;
    setBusyId(item.id);
    try {
      await api.delete(`/api/admin/products/${item.id}`);
      toast.success(`已删除「${item.name}」`);
      refreshList();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "删除失败，请稍后重试");
    } finally {
      setBusyId(null);
    }
  }

  const items = products.data?.items ?? [];
  const total = products.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="商品管理"
        description="维护商品信息、SKU、上下架与首页标签；保存后搜索与向量索引会在后台异步同步。"
        actions={
          <Link href="/admin/products/new" className={btnPrimary}>
            <Plus className="size-4" /> 新建商品
          </Link>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索商品名 / 品牌 / slug"
            className={cn(inputCls, "w-full sm:w-[230px]")}
          />
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={cn(inputCls, "w-[130px]")}
            aria-label="按类目筛选"
          >
            <option value="">全部类目</option>
            {(categories.data ?? []).map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
          </select>
          <select
            value={storeId}
            onChange={(event) => setStoreId(event.target.value)}
            className={cn(inputCls, "w-[160px]")}
            aria-label="按门店筛选"
          >
            <option value="">全部门店</option>
            {(stores.data ?? []).map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
              </option>
            ))}
          </select>
          <select
            value={activeState}
            onChange={(event) => setActiveState(event.target.value)}
            className={cn(inputCls, "w-[120px]")}
            aria-label="按上下架筛选"
          >
            <option value="">全部状态</option>
            <option value="true">在售</option>
            <option value="false">已下架</option>
          </select>
          <span className="ml-auto text-[12px] tabular-nums text-subtle">
            {products.data ? `共 ${total} 件商品` : "加载中…"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>商品</th>
                <th className={thCls}>类目</th>
                <th className={thCls}>门店</th>
                <th className={thCls}>价格</th>
                <th className={thCls}>库存</th>
                <th className={thCls}>SKU</th>
                <th className={thCls}>首页标签</th>
                <th className={thCls}>状态</th>
                <th className={thCls}>操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {products.isLoading ? (
                <TableState colSpan={9} loading rows={5} />
              ) : products.isError ? (
                <TableState colSpan={9} text="商品列表加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={9} text="没有匹配的商品" />
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td className={tdCls}>
                      <div className="flex items-center gap-3">
                        <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-tile">
                          {item.image_url ? (
                            <img
                              src={item.image_url}
                              alt=""
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          ) : null}
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[220px] truncate font-medium text-ink">{item.name}</p>
                          <p className="max-w-[220px] truncate text-[11.5px] text-subtle">
                            {item.brand} · <span className="font-mono">{item.slug}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className={tdCls}>{item.category_name}</td>
                    <td className={`${tdCls} text-[12.5px] text-subtle`}>{item.store_name}</td>
                    <td className={`${tdCls} tabular-nums`}>{money(item.price)}</td>
                    <td className={tdCls}>
                      <span
                        className={
                          item.stock <= 0
                            ? "font-medium tabular-nums text-[#B91C1C]"
                            : "tabular-nums"
                        }
                      >
                        {item.stock}
                      </span>
                    </td>
                    <td className={`${tdCls} tabular-nums text-subtle`}>{item.sku_count}</td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap gap-1">
                        {item.is_featured && <Pill tone="blue">精选</Pill>}
                        {item.is_trending && <Pill tone="amber">热门</Pill>}
                        {item.is_exclusive && <Pill tone="dark">限定</Pill>}
                        {!item.is_featured && !item.is_trending && !item.is_exclusive && (
                          <span className="text-[12px] text-subtle">—</span>
                        )}
                      </div>
                    </td>
                    <td className={tdCls}>
                      {item.is_active ? <Pill tone="green">在售</Pill> : <Pill tone="gray">已下架</Pill>}
                    </td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link href={`/admin/products/${item.id}`} className={btnSmall}>
                          编辑
                        </Link>
                        <button
                          type="button"
                          className={btnSmall}
                          disabled={busyId === item.id}
                          onClick={() => void toggleStatus(item)}
                        >
                          {busyId === item.id ? "处理中…" : item.is_active ? "下架" : "上架"}
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            className={btnDanger}
                            disabled={busyId === item.id}
                            onClick={() => void removeProduct(item)}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </Card>
    </>
  );
}
