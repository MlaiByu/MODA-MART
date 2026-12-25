"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Card,
  PageHeader,
  Pagination,
  Pill,
  TableState,
  btnSmall,
  inputCls,
  tdCls,
  thCls,
} from "@/components/admin/ui";
import { useDebounced } from "@/hooks/use-debounced";
import {
  api,
  ApiError,
  qs,
  type AdminInventoryListOut,
  type AdminInventoryOut,
  type StoreOut,
} from "@/lib/api";
import { attrsLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

function StockEditor({ row }: { row: AdminInventoryOut }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(String(row.stock));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(String(row.stock));
  }, [row.stock]);

  async function save() {
    if (saving) return;
    const stock = Number(value);
    if (!Number.isInteger(stock) || stock < 0) {
      toast.error("在库数必须是非负整数");
      return;
    }
    if (stock === row.stock) {
      toast.info("在库数没有变化");
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/api/admin/inventories/${row.store_id}/${row.sku_id}`, { stock });
      toast.success(`已更新为 ${stock} 件，首页缓存已刷新`);
      void queryClient.invalidateQueries({ queryKey: ["admin-inventories"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "调整失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <input
        type="number"
        min={0}
        step={1}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label="在库数"
        className={cn(inputCls, "h-8 w-[76px] px-2 text-[12.5px] tabular-nums")}
      />
      <button type="button" className={btnSmall} disabled={saving} onClick={() => void save()}>
        {saving ? "保存中…" : "保存"}
      </button>
    </div>
  );
}

function InventoryView() {
  const searchParams = useSearchParams();
  const [lowStock, setLowStock] = useState(searchParams.get("low_stock") === "1");
  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q.trim(), 250);
  const [storeId, setStoreId] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ, storeId, lowStock]);

  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => api.get<StoreOut[]>("/api/stores"),
    staleTime: 5 * 60_000,
  });
  const inventories = useQuery({
    queryKey: ["admin-inventories", { q: debouncedQ, storeId, lowStock, page }],
    queryFn: () =>
      api.get<AdminInventoryListOut>(
        `/api/admin/inventories${qs({
          q: debouncedQ || undefined,
          store_id: storeId || undefined,
          low_stock: lowStock ? true : undefined,
          threshold: lowStock ? 5 : undefined,
          page,
          page_size: PAGE_SIZE,
        })}`,
      ),
    placeholderData: (previous) => previous,
  });

  const items = inventories.data?.items ?? [];
  const total = inventories.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="库存管理"
        description="按门店 × SKU 维护在库数；调整使用与下单相同的库存锁，不得低于预占数，保存后首页缓存立即刷新。"
      />

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索商品名 / 品牌 / SKU 编码"
            className={cn(inputCls, "w-full sm:w-[250px]")}
          />
          <select
            value={storeId}
            onChange={(event) => setStoreId(event.target.value)}
            className={cn(inputCls, "w-[170px]")}
            aria-label="按门店筛选"
          >
            <option value="">全部门店</option>
            {(stores.data ?? []).map((store) => (
              <option key={store.id} value={store.id}>
                {store.name}
              </option>
            ))}
          </select>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 text-[12.5px] text-ink">
            <input
              type="checkbox"
              checked={lowStock}
              onChange={(event) => setLowStock(event.target.checked)}
              className="size-3.5 accent-[#2563EB]"
            />
            仅看低库存（可售 ≤ 5）
          </label>
          <span className="ml-auto text-[12px] tabular-nums text-subtle">
            {inventories.data ? `共 ${total} 条库存` : "加载中…"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>商品 / SKU</th>
                <th className={thCls}>门店</th>
                <th className={thCls}>在库</th>
                <th className={thCls}>预占</th>
                <th className={thCls}>可售</th>
                <th className={thCls}>状态</th>
                <th className={thCls}>调整在库数</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {inventories.isLoading ? (
                <TableState colSpan={7} loading rows={6} />
              ) : inventories.isError ? (
                <TableState colSpan={7} text="库存列表加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={7} text="没有匹配的库存记录" />
              ) : (
                items.map((row) => (
                  <tr key={`${row.store_id}-${row.sku_id}`}>
                    <td className={tdCls}>
                      <p className="max-w-[240px] truncate font-medium text-ink">{row.product_name}</p>
                      <p className="max-w-[240px] truncate text-[11.5px] text-subtle">
                        {row.brand} · <span className="font-mono">{row.sku_code}</span>
                        {attrsLabel(row.attrs) ? ` · ${attrsLabel(row.attrs)}` : ""}
                      </p>
                    </td>
                    <td className={`${tdCls} text-[12.5px] text-subtle`}>{row.store_name}</td>
                    <td className={`${tdCls} tabular-nums`}>{row.stock}</td>
                    <td className={`${tdCls} tabular-nums text-subtle`}>{row.reserved_stock}</td>
                    <td className={tdCls}>
                      <Pill tone={row.available <= 0 ? "red" : row.available <= 5 ? "amber" : "green"}>
                        {row.available}
                      </Pill>
                    </td>
                    <td className={tdCls}>
                      {!row.product_active ? (
                        <Pill tone="gray">商品已下架</Pill>
                      ) : !row.sku_active ? (
                        <Pill tone="amber">SKU 已停用</Pill>
                      ) : (
                        <Pill tone="green">在售</Pill>
                      )}
                    </td>
                    <td className={tdCls}>
                      <StockEditor row={row} />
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

export default function AdminInventoryPage() {
  return (
    <Suspense fallback={<p className="text-[13px] text-subtle">加载中…</p>}>
      <InventoryView />
    </Suspense>
  );
}
