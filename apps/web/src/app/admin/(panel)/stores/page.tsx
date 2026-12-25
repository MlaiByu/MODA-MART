"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import {
  ButtonSpinner,
  Card,
  CheckboxRow,
  Field,
  PageHeader,
  Pill,
  TableState,
  btnDanger,
  btnGhost,
  btnPrimary,
  btnSmall,
  inputCls,
  tdCls,
  textareaCls,
  thCls,
} from "@/components/admin/ui";
import { useAdminMe } from "@/hooks/use-admin-me";
import {
  api,
  ApiError,
  type AdminStoreListOut,
  type AdminStoreOut,
  type StoreCreate,
  type StoreUpdate,
} from "@/lib/api";
import { FLOOR_OPTIONS } from "@/lib/admin";
import { floorName, storeCategoryName } from "@/lib/format";

type StoreDraft = {
  slug: string;
  name: string;
  floor: string;
  floor_order: string;
  unit_code: string;
  open_hours: string;
  supports_pickup: boolean;
  category: string;
  tagline: string;
  description: string;
  logo_url: string;
  cover_url: string;
};

const EMPTY_STORE: StoreDraft = {
  slug: "",
  name: "",
  floor: "Level 1",
  floor_order: "1",
  unit_code: "",
  open_hours: "10:00 - 22:00",
  supports_pickup: true,
  category: "",
  tagline: "",
  description: "",
  logo_url: "",
  cover_url: "",
};

function storeToDraft(store: AdminStoreOut): StoreDraft {
  return {
    slug: store.slug,
    name: store.name,
    floor: store.floor,
    floor_order: String(store.floor_order),
    unit_code: store.unit_code,
    open_hours: store.open_hours,
    supports_pickup: store.supports_pickup,
    category: store.category ?? "",
    tagline: store.tagline ?? "",
    description: store.description ?? "",
    logo_url: store.logo_url ?? "",
    cover_url: store.cover_url ?? "",
  };
}

export default function AdminStoresPage() {
  const queryClient = useQueryClient();
  const { data: me } = useAdminMe();
  const isAdmin = me?.role === "admin";

  const [editing, setEditing] = useState<AdminStoreOut | "new" | null>(null);
  const [draft, setDraft] = useState<StoreDraft>(EMPTY_STORE);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const stores = useQuery({
    queryKey: ["admin-stores"],
    queryFn: () => api.get<AdminStoreListOut>("/api/admin/stores"),
  });

  function setField<K extends keyof StoreDraft>(key: K, value: StoreDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function openCreate() {
    if (!isAdmin) return;
    setEditing("new");
    setDraft(EMPTY_STORE);
  }

  function openEdit(store: AdminStoreOut) {
    if (!isAdmin) return;
    setEditing(store);
    setDraft(storeToDraft(store));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !editing) return;
    if (!draft.slug.trim() || !draft.name.trim() || !draft.unit_code.trim() || !draft.open_hours.trim()) {
      toast.error("请填写 slug、名称、铺位与营业时间");
      return;
    }
    const floorOrder = Number(draft.floor_order || 0);
    if (!Number.isInteger(floorOrder)) {
      toast.error("楼层排序必须是整数");
      return;
    }
    const payload: StoreCreate = {
      slug: draft.slug.trim(),
      name: draft.name.trim(),
      floor: draft.floor,
      floor_order: floorOrder,
      unit_code: draft.unit_code.trim(),
      open_hours: draft.open_hours.trim(),
      supports_pickup: draft.supports_pickup,
      category: draft.category.trim() || null,
      tagline: draft.tagline.trim() || null,
      description: draft.description.trim() || null,
      logo_url: draft.logo_url.trim() || null,
      cover_url: draft.cover_url.trim() || null,
    };
    setSaving(true);
    try {
      if (editing === "new") {
        await api.post<AdminStoreOut>("/api/admin/stores", payload);
        toast.success("门店已创建，门店索引与商品文档将在后台同步");
      } else {
        const update: StoreUpdate = payload;
        await api.patch<AdminStoreOut>(`/api/admin/stores/${editing.id}`, update);
        toast.success("门店已保存，门店索引与商品文档将在后台同步");
      }
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["stores"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function removeStore(store: AdminStoreOut) {
    if (!isAdmin || deletingId) return;
    if (!window.confirm(`确认删除门店「${store.name}」？有商品、库存或订单记录的门店无法删除。`)) return;
    setDeletingId(store.id);
    try {
      await api.delete(`/api/admin/stores/${store.id}`);
      toast.success("门店已删除");
      void queryClient.invalidateQueries({ queryKey: ["admin-stores"] });
      void queryClient.invalidateQueries({ queryKey: ["stores"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "删除失败，请稍后重试");
    } finally {
      setDeletingId(null);
    }
  }

  const items = stores.data?.items ?? [];

  return (
    <>
      <PageHeader
        title="门店管理"
        description="维护商场门店的楼层、铺位、营业时间与自提能力；写操作仅管理员可用。"
        actions={
          isAdmin ? (
            <button type="button" className={btnPrimary} onClick={openCreate}>
              <Plus className="size-4" /> 新建门店
            </button>
          ) : (
            <span className="text-[12px] text-subtle">当前为运营角色：门店写操作仅管理员可用</span>
          )
        }
      />

      {editing && (
        <Card className="mb-5">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="text-[13.5px] font-semibold text-ink">
              {editing === "new" ? "新建门店" : `编辑门店 · ${editing.name}`}
            </h2>
            <button
              type="button"
              aria-label="关闭编辑面板"
              className="grid size-8 place-items-center rounded-lg text-subtle transition-colors hover:bg-tile hover:text-ink"
              onClick={() => setEditing(null)}
            >
              <X className="size-4" />
            </button>
          </div>
          <form onSubmit={save} className="p-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Field label="门店名称 *">
                <input
                  value={draft.name}
                  onChange={(event) => setField("name", event.target.value)}
                  placeholder="如：Nord Studio"
                  className={inputCls}
                />
              </Field>
              <Field label="slug *" hint="唯一标识，用于前台门店详情接口 /api/stores/{slug}">
                <input
                  value={draft.slug}
                  onChange={(event) => setField("slug", event.target.value)}
                  placeholder="如：nord-studio"
                  className={`${inputCls} font-mono text-[12.5px]`}
                />
              </Field>
              <Field label="楼层 *">
                <select
                  value={draft.floor}
                  onChange={(event) => {
                    const option = FLOOR_OPTIONS.find((item) => item.value === event.target.value);
                    setDraft((prev) => ({
                      ...prev,
                      floor: event.target.value,
                      floor_order: String(option?.order ?? prev.floor_order),
                    }));
                  }}
                  className={inputCls}
                >
                  {FLOOR_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="铺位号 *">
                <input
                  value={draft.unit_code}
                  onChange={(event) => setField("unit_code", event.target.value)}
                  placeholder="如：2-18"
                  className={inputCls}
                />
              </Field>
              <Field label="营业时间 *">
                <input
                  value={draft.open_hours}
                  onChange={(event) => setField("open_hours", event.target.value)}
                  placeholder="如：10:00 - 22:00"
                  className={inputCls}
                />
              </Field>
              <Field label="楼层排序" hint="数字越小越靠前；一楼 = 0，二楼 = 1 …">
                <input
                  type="number"
                  step="1"
                  value={draft.floor_order}
                  onChange={(event) => setField("floor_order", event.target.value)}
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
              <Field label="品类">
                <input
                  value={draft.category}
                  onChange={(event) => setField("category", event.target.value)}
                  placeholder="Fashion / Home & Living / Electronics …"
                  className={inputCls}
                />
              </Field>
              <Field label="门店标语" className="sm:col-span-2 xl:col-span-2">
                <input
                  value={draft.tagline}
                  onChange={(event) => setField("tagline", event.target.value)}
                  placeholder="一句话介绍品牌调性"
                  className={inputCls}
                />
              </Field>
              <Field label="门店描述" className="sm:col-span-2 xl:col-span-3">
                <textarea
                  rows={3}
                  value={draft.description}
                  onChange={(event) => setField("description", event.target.value)}
                  placeholder="门店详情页展示的描述"
                  className={textareaCls}
                />
              </Field>
              <Field label="Logo URL">
                <input
                  value={draft.logo_url}
                  onChange={(event) => setField("logo_url", event.target.value)}
                  placeholder="/assets/… 或 https://…"
                  className={inputCls}
                />
              </Field>
              <Field label="封面图 URL" className="sm:col-span-1">
                <input
                  value={draft.cover_url}
                  onChange={(event) => setField("cover_url", event.target.value)}
                  placeholder="/assets/… 或 https://…"
                  className={inputCls}
                />
              </Field>
              <div className="sm:col-span-2 xl:col-span-1">
                <CheckboxRow
                  checked={draft.supports_pickup}
                  onChange={(checked) => setField("supports_pickup", checked)}
                  title="支持门店自提"
                  description="关闭后该门店商品不参与「商场自提」筛选"
                />
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
              <button type="button" className={btnGhost} onClick={() => setEditing(null)} disabled={saving}>
                取消
              </button>
              <button type="submit" className={btnPrimary} disabled={saving}>
                {saving ? <ButtonSpinner label="保存中…" /> : "保存门店"}
              </button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>门店</th>
                <th className={thCls}>楼层</th>
                <th className={thCls}>铺位</th>
                <th className={thCls}>营业时间</th>
                <th className={thCls}>自提</th>
                <th className={thCls}>品类</th>
                <th className={thCls}>商品数</th>
                <th className={thCls}>操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stores.isLoading ? (
                <TableState colSpan={8} loading rows={5} />
              ) : stores.isError ? (
                <TableState colSpan={8} text="门店列表加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={8} text="暂无门店" />
              ) : (
                items.map((store) => (
                  <tr key={store.id}>
                    <td className={tdCls}>
                      <p className="font-medium text-ink">{store.name}</p>
                      <p className="max-w-[240px] truncate text-[11.5px] text-subtle">
                        <span className="font-mono">{store.slug}</span>
                        {store.tagline ? ` · ${store.tagline}` : ""}
                      </p>
                    </td>
                    <td className={`${tdCls} text-[12.5px] whitespace-nowrap`}>
                      {floorName(store.floor)}
                      <span className="ml-1 text-[11px] text-subtle">({store.floor})</span>
                    </td>
                    <td className={`${tdCls} text-[12.5px]`}>{store.unit_code}</td>
                    <td className={`${tdCls} text-[12.5px] whitespace-nowrap text-subtle`}>
                      {store.open_hours}
                    </td>
                    <td className={tdCls}>
                      {store.supports_pickup ? <Pill tone="green">支持</Pill> : <Pill tone="gray">不支持</Pill>}
                    </td>
                    <td className={`${tdCls} text-[12.5px] text-subtle`}>
                      {storeCategoryName(store.category)}
                    </td>
                    <td className={`${tdCls} tabular-nums`}>{store.product_count}</td>
                    <td className={tdCls}>
                      {isAdmin ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button type="button" className={btnSmall} onClick={() => openEdit(store)}>
                            <Pencil className="size-3" /> 编辑
                          </button>
                          <button
                            type="button"
                            className={btnDanger}
                            disabled={deletingId === store.id}
                            onClick={() => void removeStore(store)}
                          >
                            <Trash2 className="size-3" /> {deletingId === store.id ? "删除中…" : "删除"}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[12px] text-subtle">仅管理员</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
