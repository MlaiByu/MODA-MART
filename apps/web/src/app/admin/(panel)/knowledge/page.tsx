"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ButtonSpinner,
  Card,
  Field,
  PageHeader,
  Pagination,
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
import { useDebounced } from "@/hooks/use-debounced";
import {
  api,
  ApiError,
  qs,
  type AdminKnowledgeListOut,
  type AdminKnowledgeOut,
  type KnowledgeCreate,
  type KnowledgeUpdate,
} from "@/lib/api";
import { KNOWLEDGE_CATEGORY_LABELS } from "@/lib/admin";
import { dateLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

type KnowledgeDraft = { title: string; category: string; content: string; keywords: string };

const EMPTY_KNOWLEDGE: KnowledgeDraft = {
  title: "",
  category: "services",
  content: "",
  keywords: "",
};

export default function AdminKnowledgePage() {
  const queryClient = useQueryClient();
  const { data: me } = useAdminMe();
  const isAdmin = me?.role === "admin";

  const [q, setQ] = useState("");
  const debouncedQ = useDebounced(q.trim(), 250);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AdminKnowledgeOut | "new" | null>(null);
  const [draft, setDraft] = useState<KnowledgeDraft>(EMPTY_KNOWLEDGE);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedQ]);

  const knowledge = useQuery({
    queryKey: ["admin-knowledge", { q: debouncedQ, page }],
    queryFn: () =>
      api.get<AdminKnowledgeListOut>(
        `/api/admin/knowledge${qs({ q: debouncedQ || undefined, page, page_size: PAGE_SIZE })}`,
      ),
    placeholderData: (previous) => previous,
  });

  function openCreate() {
    setEditing("new");
    setDraft(EMPTY_KNOWLEDGE);
  }

  function openEdit(doc: AdminKnowledgeOut) {
    setEditing(doc);
    setDraft({ title: doc.title, category: doc.category, content: doc.content, keywords: doc.keywords });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !editing) return;
    if (!draft.title.trim() || !draft.category.trim() || !draft.content.trim()) {
      toast.error("请填写标题、分类与内容");
      return;
    }
    setSaving(true);
    try {
      if (editing === "new") {
        const payload: KnowledgeCreate = {
          title: draft.title.trim(),
          category: draft.category.trim(),
          content: draft.content.trim(),
          keywords: draft.keywords.trim(),
        };
        await api.post<AdminKnowledgeOut>("/api/admin/knowledge", payload);
        toast.success("FAQ 已新增，向量将在后台异步重算");
      } else {
        const payload: KnowledgeUpdate = {
          title: draft.title.trim(),
          category: draft.category.trim(),
          content: draft.content.trim(),
          keywords: draft.keywords.trim(),
        };
        await api.patch<AdminKnowledgeOut>(`/api/admin/knowledge/${editing.id}`, payload);
        toast.success("FAQ 已保存，向量将在后台异步重算");
      }
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ["admin-knowledge"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function removeDoc(doc: AdminKnowledgeOut) {
    if (!isAdmin || deletingId) return;
    if (!window.confirm(`确认删除「${doc.title}」？删除后 AI 客服将不再引用该条目。`)) return;
    setDeletingId(doc.id);
    try {
      await api.delete(`/api/admin/knowledge/${doc.id}`);
      toast.success("FAQ 已删除");
      void queryClient.invalidateQueries({ queryKey: ["admin-knowledge"] });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "删除失败，请稍后重试");
    } finally {
      setDeletingId(null);
    }
  }

  const items = knowledge.data?.items ?? [];
  const total = knowledge.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="知识库"
        description="维护 AI 客服 FAQ：营业时间、停车收费、自提核销、退换货、配送等；保存后向量在后台异步重算。"
        actions={
          <button type="button" className={btnPrimary} onClick={openCreate}>
            <Plus className="size-4" /> 新增 FAQ
          </button>
        }
      />

      {editing && (
        <Card className="mb-5">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="text-[13.5px] font-semibold text-ink">
              {editing === "new" ? "新增 FAQ" : `编辑 FAQ · ${editing.title}`}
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
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="标题 *">
                <input
                  value={draft.title}
                  onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                  placeholder="如：商场营业时间"
                  className={inputCls}
                />
              </Field>
              <Field label="分类 *" hint="如 hours / parking / returns / pickup / delivery / invoice / services">
                <input
                  value={draft.category}
                  onChange={(event) => setDraft((prev) => ({ ...prev, category: event.target.value }))}
                  placeholder="services"
                  list="knowledge-category-options"
                  className={`${inputCls} font-mono text-[12.5px]`}
                />
                <datalist id="knowledge-category-options">
                  {Object.entries(KNOWLEDGE_CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field label="关键词" hint="用于 AI 检索召回，空格分隔" className="sm:col-span-2">
                <input
                  value={draft.keywords}
                  onChange={(event) => setDraft((prev) => ({ ...prev, keywords: event.target.value }))}
                  placeholder="如：营业时间 开门 闭店 hours"
                  className={inputCls}
                />
              </Field>
              <Field label="内容 *" className="sm:col-span-2">
                <textarea
                  rows={5}
                  value={draft.content}
                  onChange={(event) => setDraft((prev) => ({ ...prev, content: event.target.value }))}
                  placeholder="AI 客服会引用这段内容回答顾客，请写清楚、可核验的事实。"
                  className={textareaCls}
                />
              </Field>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-4">
              <button type="button" className={btnGhost} onClick={() => setEditing(null)} disabled={saving}>
                取消
              </button>
              <button type="submit" className={btnPrimary} disabled={saving}>
                {saving ? <ButtonSpinner label="保存中…" /> : "保存 FAQ"}
              </button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="搜索标题 / 内容 / 关键词"
            className={cn(inputCls, "w-full sm:w-[260px]")}
          />
          <span className="ml-auto text-[12px] tabular-nums text-subtle">
            {knowledge.data ? `共 ${total} 条 FAQ` : "加载中…"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[#FAFBFC]">
                <th className={thCls}>标题 / 关键词</th>
                <th className={thCls}>分类</th>
                <th className={thCls}>内容</th>
                <th className={thCls}>更新时间</th>
                <th className={thCls}>操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {knowledge.isLoading ? (
                <TableState colSpan={5} loading rows={6} />
              ) : knowledge.isError ? (
                <TableState colSpan={5} text="知识库加载失败，请稍后重试" />
              ) : items.length === 0 ? (
                <TableState colSpan={5} text="没有匹配的 FAQ" />
              ) : (
                items.map((doc) => (
                  <tr key={doc.id}>
                    <td className={tdCls}>
                      <p className="max-w-[230px] truncate font-medium text-ink">{doc.title}</p>
                      <p className="max-w-[230px] truncate text-[11.5px] text-subtle">
                        {doc.keywords || "—"}
                      </p>
                    </td>
                    <td className={tdCls}>
                      <Pill tone="blue">{KNOWLEDGE_CATEGORY_LABELS[doc.category] ?? doc.category}</Pill>
                    </td>
                    <td className={`${tdCls} text-[12.5px] leading-relaxed text-subtle`}>
                      <p className="line-clamp-2 max-w-[360px]">{doc.content}</p>
                    </td>
                    <td className={`${tdCls} text-[12px] whitespace-nowrap text-subtle`}>
                      {dateLabel(doc.updated_at, true)}
                    </td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" className={btnSmall} onClick={() => openEdit(doc)}>
                          <Pencil className="size-3" /> 编辑
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            className={btnDanger}
                            disabled={deletingId === doc.id}
                            onClick={() => void removeDoc(doc)}
                          >
                            <Trash2 className="size-3" /> {deletingId === doc.id ? "删除中…" : "删除"}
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
