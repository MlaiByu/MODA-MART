"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/* ---------- 共用类名（后台表单 / 表格保持同一套密度与描边） ---------- */

export const inputCls =
  "h-9 w-full min-w-0 rounded-lg border border-line bg-white px-3 text-[13px] text-ink outline-none transition-colors placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-tile disabled:text-subtle";

export const textareaCls =
  "w-full rounded-lg border border-line bg-white px-3 py-2 text-[13px] leading-relaxed text-ink outline-none transition-colors placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-tile disabled:text-subtle";

export const thCls = "px-4 py-2.5 text-left text-[11.5px] font-medium tracking-wide whitespace-nowrap text-subtle";
export const tdCls = "px-4 py-3 align-middle text-[13px] text-ink";

export const btnPrimary =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-55";
export const btnGhost =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[13px] font-medium text-ink transition-colors hover:border-[#D6DBE2] hover:bg-[#FAFBFC] disabled:cursor-not-allowed disabled:opacity-55";
export const btnSmall =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-line bg-white px-2.5 text-[12px] font-medium text-ink transition-colors hover:border-brand/40 hover:text-brand disabled:cursor-not-allowed disabled:opacity-55";
export const btnDanger =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#FECACA] bg-white px-2.5 text-[12px] font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:cursor-not-allowed disabled:opacity-55";

/* ---------- 基础组件 ---------- */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-[24px] font-extrabold tracking-[-0.02em] text-ink">{title}</h1>
        {description && <p className="mt-1 text-[12.5px] leading-relaxed text-subtle">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-xl border border-line bg-white", className)}>{children}</div>
  );
}

const TONES: Record<string, string> = {
  gray: "bg-[#F3F4F6] text-subtle",
  blue: "bg-brand-soft text-brand",
  green: "bg-[#DCFCE7] text-[#166534]",
  amber: "bg-[#FEF3C7] text-[#92400E]",
  red: "bg-[#FEE2E2] text-[#B91C1C]",
  dark: "bg-ink text-white",
};

export function Pill({
  tone = "gray",
  children,
  className,
}: {
  tone?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        TONES[tone] ?? TONES.gray,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function TableState({
  colSpan,
  loading,
  text = "暂无数据",
  rows = 4,
}: {
  colSpan: number;
  loading?: boolean;
  text?: string;
  rows?: number;
}) {
  if (loading) {
    return (
      <>
        {Array.from({ length: rows }).map((_, index) => (
          <tr key={index}>
            <td colSpan={colSpan} className="px-4 py-3">
              <div className="h-5 w-full animate-pulse rounded-md bg-tile" />
            </td>
          </tr>
        ))}
      </>
    );
  }
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-14 text-center text-[13px] text-subtle">
        {text}
      </td>
    </tr>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
      <span className="text-[12px] tabular-nums text-subtle">
        共 {total} 条 · 第 {page} / {pages} 页
      </span>
      <div className="flex items-center gap-1.5">
        <button type="button" className={btnSmall} disabled={page <= 1} onClick={() => onChange(page - 1)}>
          <ChevronLeft className="size-3.5" /> 上一页
        </button>
        <button
          type="button"
          className={btnSmall}
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          下一页 <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ButtonSpinner({ label = "处理中…" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Loader2 className="size-3.5 animate-spin" />
      {label}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[12px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] leading-relaxed text-subtle">{hint}</span>}
    </label>
  );
}

export function CheckboxRow({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line px-3 py-2.5 transition-colors hover:border-[#D6DBE2]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 accent-[#2563EB]"
      />
      <span className="min-w-0">
        <span className="block text-[12.5px] font-medium text-ink">{title}</span>
        {description && <span className="mt-0.5 block text-[11.5px] leading-relaxed text-subtle">{description}</span>}
      </span>
    </label>
  );
}
