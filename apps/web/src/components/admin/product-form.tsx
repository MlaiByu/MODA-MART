"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ImagePlus, Plus, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  ButtonSpinner,
  Card,
  CheckboxRow,
  Field,
  PageHeader,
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
  type AdminProductDetail,
  type AdminSkuIn,
  type AdminSkuOut,
  type CategoryOut,
  type ProductCreate,
  type ProductUpdate,
  type StoreOut,
} from "@/lib/api";
import { PICKUP_TYPE_OPTIONS, attrsToText, textToAttrs } from "@/lib/admin";
import { cn } from "@/lib/utils";

type SkuDraft = {
  key: string;
  id?: number;
  sku_code: string;
  attrsText: string;
  price_delta: string;
  is_active: boolean;
  stock: string;
  current?: { stock: number; reserved_stock: number; available: number };
};

type ProductDraft = {
  name: string;
  slug: string;
  brand: string;
  category_id: string;
  store_id: string;
  price: string;
  pickup_type: ProductCreate["pickup_type"];
  sort_order: string;
  is_featured: boolean;
  is_trending: boolean;
  is_exclusive: boolean;
  is_active: boolean;
  description: string;
  highlightsText: string;
  image_url: string;
};

const EMPTY_PRODUCT: ProductDraft = {
  name: "",
  slug: "",
  brand: "",
  category_id: "",
  store_id: "",
  price: "",
  pickup_type: "in_store",
  sort_order: "0",
  is_featured: false,
  is_trending: false,
  is_exclusive: false,
  is_active: true,
  description: "",
  highlightsText: "",
  image_url: "",
};

function newSkuDraft(): SkuDraft {
  return {
    key: `new-${Math.random().toString(36).slice(2)}`,
    sku_code: "",
    attrsText: "",
    price_delta: "0",
    is_active: true,
    stock: "0",
  };
}

function skuToDraft(sku: AdminSkuOut): SkuDraft {
  return {
    key: `sku-${sku.id}`,
    id: sku.id,
    sku_code: sku.sku_code,
    attrsText: attrsToText(sku.attrs),
    price_delta: String(sku.price_delta),
    is_active: sku.is_active,
    stock: String(sku.stock),
    current: { stock: sku.stock, reserved_stock: sku.reserved_stock, available: sku.available },
  };
}

export function ProductForm({ productId }: { productId?: number }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me } = useAdminMe();
  const isAdmin = me?.role === "admin";
  const editing = productId !== undefined;
  const hydratedRef = useRef<number | null>(null);

  const [form, setForm] = useState<ProductDraft>(EMPTY_PRODUCT);
  const [skuDrafts, setSkuDrafts] = useState<SkuDraft[]>([newSkuDraft()]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);

  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.get<CategoryOut[]>("/api/categories"),
    staleTime: 5 * 60_000,
  });
  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => api.get<StoreOut[]>("/api/stores"),
    staleTime: 5 * 60_000,
    enabled: !editing,
  });
  const detail = useQuery({
    queryKey: ["admin-product", productId],
    queryFn: () => api.get<AdminProductDetail>(`/api/admin/products/${productId}`),
    enabled: editing,
  });

  useEffect(() => {
    if (!productId || !detail.data || hydratedRef.current === productId) return;
    hydratedRef.current = productId;
    const product = detail.data;
    setForm({
      name: product.name,
      slug: product.slug,
      brand: product.brand,
      category_id: String(product.category_id),
      store_id: String(product.store_id),
      price: String(product.price),
      pickup_type: product.pickup_type as ProductDraft["pickup_type"],
      sort_order: String(product.sort_order),
      is_featured: product.is_featured,
      is_trending: product.is_trending,
      is_exclusive: product.is_exclusive,
      is_active: product.is_active,
      description: product.description ?? "",
      highlightsText: (product.highlights ?? []).join("\n"),
      image_url: product.image_url ?? "",
    });
    setSkuDrafts(product.skus.map(skuToDraft));
  }, [productId, detail.data]);

  function setField<K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateSku(key: string, patch: Partial<SkuDraft>) {
    setSkuDrafts((prev) => prev.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  }

  async function uploadImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("仅支持 JPG / PNG / WebP 图片");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("图片不能超过 5MB");
      return;
    }
    setUploading(true);
    try {
      const presign = await api.post<{ upload_url: string; public_url: string }>("/api/assets/presign", {
        file_name: file.name,
        content_type: file.type,
      });
      const response = await fetch(presign.upload_url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!response.ok) throw new Error(`上传失败（HTTP ${response.status}）`);
      setField("image_url", presign.public_url);
      toast.success("图片已上传");
    } catch (error) {
      toast.error(
        error instanceof Error ? `上传失败：${error.message}，可改用图片 URL` : "上传失败，请改用图片 URL",
      );
    } finally {
      setUploading(false);
    }
  }

  function buildPayload(): { shared: Omit<ProductCreate, "store_id" | "skus">; skus: AdminSkuIn[] } {
    if (!form.name.trim()) throw new Error("请填写商品名称");
    if (!form.slug.trim()) throw new Error("请填写商品 slug");
    if (!form.brand.trim()) throw new Error("请填写品牌");
    if (!form.category_id) throw new Error("请选择类目");
    if (!editing && !form.store_id) throw new Error("请选择门店");
    const price = Number(form.price);
    if (!Number.isFinite(price) || price <= 0) throw new Error("价格必须是大于 0 的数字");
    const sortOrder = Number(form.sort_order || 0);
    if (!Number.isInteger(sortOrder)) throw new Error("排序必须是整数");
    if (skuDrafts.length === 0) throw new Error("至少保留一个 SKU");

    const skus: AdminSkuIn[] = skuDrafts.map((draft, index) => {
      const priceDelta = Number(draft.price_delta || 0);
      if (!Number.isFinite(priceDelta)) throw new Error(`第 ${index + 1} 个 SKU 的差价格式不正确`);
      if (!draft.id) {
        const stock = Number(draft.stock || 0);
        if (!Number.isInteger(stock) || stock < 0) throw new Error(`第 ${index + 1} 个 SKU 的初始库存必须是非负整数`);
      }
      return {
        ...(draft.id ? { id: draft.id } : {}),
        sku_code: draft.sku_code.trim() || null,
        attrs: textToAttrs(draft.attrsText),
        price_delta: priceDelta,
        is_active: draft.is_active,
        ...(draft.id ? {} : { stock: Number(draft.stock || 0) }),
      };
    });

    return {
      shared: {
        slug: form.slug.trim(),
        name: form.name.trim(),
        brand: form.brand.trim(),
        category_id: Number(form.category_id),
        description: form.description,
        highlights: form.highlightsText
          .split(/[\n,，]+/)
          .map((item) => item.trim())
          .filter(Boolean),
        price,
        image_url: form.image_url.trim() || null,
        pickup_type: form.pickup_type,
        is_featured: form.is_featured,
        is_trending: form.is_trending,
        is_exclusive: form.is_exclusive,
        is_active: form.is_active,
        sort_order: sortOrder,
      },
      skus,
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const { shared, skus } = buildPayload();
      if (productId) {
        const updateBody: ProductUpdate = shared;
        await api.patch<AdminProductDetail>(`/api/admin/products/${productId}`, updateBody);
        const saved = await api.put<AdminProductDetail>(`/api/admin/products/${productId}/skus`, {
          skus,
        });
        queryClient.setQueryData(["admin-product", productId], saved);
        hydratedRef.current = productId;
        setSkuDrafts(saved.skus.map(skuToDraft));
        toast.success("商品已保存，搜索与向量将在后台异步同步");
      } else {
        const createBody: ProductCreate = { ...shared, store_id: Number(form.store_id), skus };
        const created = await api.post<AdminProductDetail>("/api/admin/products", createBody);
        toast.success("商品已创建");
        void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
        router.replace(`/admin/products/${created.id}`);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    } catch (error) {
      toast.error(error instanceof ApiError || error instanceof Error ? error.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function removeProduct() {
    if (!productId || deleting) return;
    if (!window.confirm("确认删除该商品？删除后前台不再展示，历史订单快照不受影响。")) return;
    setDeleting(true);
    try {
      await api.delete(`/api/admin/products/${productId}`);
      toast.success("商品已删除");
      void queryClient.invalidateQueries({ queryKey: ["admin-products"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
      router.replace("/admin/products");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "删除失败，请稍后重试");
      setDeleting(false);
    }
  }

  if (editing && detail.isLoading) {
    return (
      <>
        <PageHeader title="编辑商品" description="正在加载商品信息…" />
        <Card className="space-y-3 p-5">
          <div className="h-8 w-1/2 animate-pulse rounded-lg bg-tile" />
          <div className="h-8 w-full animate-pulse rounded-lg bg-tile" />
          <div className="h-24 w-full animate-pulse rounded-lg bg-tile" />
        </Card>
      </>
    );
  }

  if (editing && (detail.isError || !detail.data)) {
    return (
      <>
        <PageHeader title="编辑商品" />
        <Card className="p-8 text-center">
          <p className="text-[13px] text-subtle">商品不存在或加载失败。</p>
          <Link href="/admin/products" className={`${btnGhost} mt-4`}>
            返回商品列表
          </Link>
        </Card>
      </>
    );
  }

  return (
    <form onSubmit={submit}>
      <PageHeader
        title={editing ? `编辑商品 · ${detail.data?.name ?? ""}` : "新建商品"}
        description={
          editing
            ? "修改商品信息与 SKU；已有 SKU 的库存请到库存管理页调整。"
            : "填写商品信息与至少一个 SKU；初始库存可在此直接录入。"
        }
        actions={
          <>
            <Link href="/admin/products" className={btnGhost}>
              <ArrowLeft className="size-3.5" /> 返回列表
            </Link>
            {editing && isAdmin && (
              <button
                type="button"
                className={`${btnDanger} h-9 px-3 text-[13px]`}
                disabled={deleting || saving}
                onClick={() => void removeProduct()}
              >
                <Trash2 className="size-3.5" /> {deleting ? "删除中…" : "删除商品"}
              </button>
            )}
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? <ButtonSpinner label="保存中…" /> : <><Save className="size-3.5" /> 保存</>}
            </button>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_290px]">
        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="text-[13.5px] font-semibold text-ink">基本信息</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="商品名称 *">
                <input
                  value={form.name}
                  onChange={(event) => setField("name", event.target.value)}
                  placeholder="如：Tailored Autumn Trench Coat"
                  className={inputCls}
                />
              </Field>
              <Field label="品牌 *">
                <input
                  value={form.brand}
                  onChange={(event) => setField("brand", event.target.value)}
                  placeholder="如：Nord Studio"
                  className={inputCls}
                />
              </Field>
              <Field label="商品 slug *" hint="前台详情页地址：/products/{slug}，需全局唯一">
                <input
                  value={form.slug}
                  onChange={(event) => setField("slug", event.target.value)}
                  placeholder="如：tailored-autumn-trench-coat"
                  className={cn(inputCls, "font-mono text-[12.5px]")}
                />
              </Field>
              <Field label="类目 *">
                <select
                  value={form.category_id}
                  onChange={(event) => setField("category_id", event.target.value)}
                  className={inputCls}
                >
                  <option value="">请选择类目</option>
                  {(categories.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>
              {editing ? (
                <Field label="所属门店" hint="所属门店暂不支持修改">
                  <input value={detail.data?.store_name ?? ""} disabled className={inputCls} />
                </Field>
              ) : (
                <Field label="所属门店 *">
                  <select
                    value={form.store_id}
                    onChange={(event) => setField("store_id", event.target.value)}
                    className={inputCls}
                  >
                    <option value="">请选择门店</option>
                    {(stores.data ?? []).map((store) => (
                      <option key={store.id} value={store.id}>
                        {store.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="基准价（$）*">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  onChange={(event) => setField("price", event.target.value)}
                  placeholder="如：189.00"
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
              <Field label="履约方式">
                <select
                  value={form.pickup_type}
                  onChange={(event) =>
                    setField("pickup_type", event.target.value as ProductDraft["pickup_type"])
                  }
                  className={inputCls}
                >
                  {PICKUP_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="图片" hint="可粘贴图片 URL，或上传到对象存储（JPG / PNG / WebP，≤ 5MB）" className="sm:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={form.image_url}
                    onChange={(event) => setField("image_url", event.target.value)}
                    placeholder="https://… 或 /assets/…"
                    className={`${inputCls} flex-1`}
                  />
                  <label className={`${btnGhost} cursor-pointer`}>
                    {uploading ? <ButtonSpinner label="上传中…" /> : <><ImagePlus className="size-3.5" /> 上传图片</>}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploading}
                      onChange={(event) => void uploadImage(event)}
                    />
                  </label>
                  {form.image_url && (
                    <img
                      src={form.image_url}
                      alt=""
                      className="size-9 rounded-lg border border-line bg-tile object-cover"
                    />
                  )}
                </div>
              </Field>
              <Field label="卖点（每行一条）" className="sm:col-span-2">
                <textarea
                  rows={3}
                  value={form.highlightsText}
                  onChange={(event) => setField("highlightsText", event.target.value)}
                  placeholder={"100% 羊毛面料\n附可拆卸腰带"}
                  className={textareaCls}
                />
              </Field>
              <Field label="商品描述" className="sm:col-span-2">
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(event) => setField("description", event.target.value)}
                  placeholder="商品详情页展示的描述文案"
                  className={textareaCls}
                />
              </Field>
            </div>
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 className="text-[13.5px] font-semibold text-ink">SKU 规格与库存</h2>
                <p className="mt-0.5 text-[11.5px] text-subtle">
                  规格写成「Key: Value」，多个用逗号分隔，如 Size: M, Color: Beige；无规格可留空。
                </p>
              </div>
              <button
                type="button"
                className={btnSmall}
                onClick={() => setSkuDrafts((prev) => [...prev, newSkuDraft()])}
              >
                <Plus className="size-3.5" /> 添加 SKU
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-[#FAFBFC]">
                    <th className={thCls}>规格</th>
                    <th className={thCls}>SKU 编码</th>
                    <th className={thCls}>差价（$）</th>
                    <th className={thCls}>状态</th>
                    <th className={thCls}>在库</th>
                    <th className={thCls}>预占 / 可售</th>
                    <th className={thCls}>操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {skuDrafts.map((draft) => (
                    <tr key={draft.key}>
                      <td className={tdCls}>
                        <input
                          value={draft.attrsText}
                          onChange={(event) => updateSku(draft.key, { attrsText: event.target.value })}
                          placeholder="Size: M, Color: Beige"
                          className={cn(inputCls, "min-w-[128px]")}
                        />
                      </td>
                      <td className={tdCls}>
                        <input
                          value={draft.sku_code}
                          onChange={(event) => updateSku(draft.key, { sku_code: event.target.value })}
                          placeholder="留空自动生成"
                          className={cn(inputCls, "min-w-[148px] font-mono text-[12px]")}
                        />
                      </td>
                      <td className={tdCls}>
                        <input
                          type="number"
                          step="0.01"
                          value={draft.price_delta}
                          onChange={(event) => updateSku(draft.key, { price_delta: event.target.value })}
                          className={cn(inputCls, "w-[80px] tabular-nums")}
                        />
                      </td>
                      <td className={tdCls}>
                        <label className="inline-flex items-center gap-1.5 text-[12px] whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={draft.is_active}
                            onChange={(event) => updateSku(draft.key, { is_active: event.target.checked })}
                            className="size-3.5 accent-[#2563EB]"
                          />
                          启用
                        </label>
                      </td>
                      <td className={tdCls}>
                        {draft.id ? (
                          <span className="text-[12px] tabular-nums text-subtle">
                            {draft.current?.stock ?? 0}
                          </span>
                        ) : (
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={draft.stock}
                            onChange={(event) => updateSku(draft.key, { stock: event.target.value })}
                            className={cn(inputCls, "w-[72px] tabular-nums")}
                          />
                        )}
                      </td>
                      <td className={tdCls}>
                        {draft.id ? (
                          <span className="text-[12px] whitespace-nowrap tabular-nums text-subtle">
                            预占 {draft.current?.reserved_stock ?? 0} · 可售 {draft.current?.available ?? 0}
                          </span>
                        ) : (
                          <span className="text-[12px] text-subtle">新建 SKU</span>
                        )}
                      </td>
                      <td className={tdCls}>
                        {draft.id ? (
                          <span className="text-[12px] text-subtle">—</span>
                        ) : (
                          <button
                            type="button"
                            aria-label="移除 SKU"
                            className={btnDanger}
                            onClick={() =>
                              setSkuDrafts((prev) => prev.filter((item) => item.key !== draft.key))
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line px-4 py-2.5 text-[11.5px] text-subtle">
              未启用或移除的旧 SKU 保存后会保留记录但停用；已有 SKU 的库存请到「库存管理」调整（不低于预占数）。
            </p>
          </Card>
        </div>

        <div className="space-y-5">
          <Card className="p-5">
            <h2 className="text-[13.5px] font-semibold text-ink">状态与标签</h2>
            <div className="mt-3 space-y-2">
              <CheckboxRow
                checked={form.is_active}
                onChange={(checked) => setField("is_active", checked)}
                title="上架在售"
                description="下架后前台列表、详情、搜索与 AI 推荐不再展示"
              />
              <CheckboxRow
                checked={form.is_featured}
                onChange={(checked) => setField("is_featured", checked)}
                title="首页精选"
                description="出现在首页「精选系列」"
              />
              <CheckboxRow
                checked={form.is_trending}
                onChange={(checked) => setField("is_trending", checked)}
                title="热门推荐"
                description="出现在首页热门推荐"
              />
              <CheckboxRow
                checked={form.is_exclusive}
                onChange={(checked) => setField("is_exclusive", checked)}
                title="旗舰限定"
                description="出现在优惠活动 / 旗舰限定"
              />
            </div>
            <Field label="排序权重" hint="数字越小越靠前，可为负数" className="mt-4">
              <input
                type="number"
                step="1"
                value={form.sort_order}
                onChange={(event) => setField("sort_order", event.target.value)}
                className={cn(inputCls, "tabular-nums")}
              />
            </Field>
          </Card>

          {editing && detail.data && (
            <Card className="p-4 text-[12px] leading-relaxed text-subtle">
              <p>
                创建于 {new Date(detail.data.created_at).toLocaleString("zh-CN")}
              </p>
              <p className="mt-1">
                最近更新 {new Date(detail.data.updated_at).toLocaleString("zh-CN")}
              </p>
            </Card>
          )}
        </div>
      </div>
    </form>
  );
}
