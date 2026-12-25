"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  ExternalLink,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Package,
  ReceiptText,
  Store,
  Warehouse,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAdminMe } from "@/hooks/use-admin-me";
import { ROLE_LABELS } from "@/lib/admin";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/admin", label: "工作台", icon: LayoutDashboard, exact: true },
  { href: "/admin/products", label: "商品管理", icon: Package },
  { href: "/admin/inventory", label: "库存管理", icon: Warehouse },
  { href: "/admin/orders", label: "订单管理", icon: ReceiptText },
  { href: "/admin/stores", label: "门店管理", icon: Store },
  { href: "/admin/knowledge", label: "知识库", icon: BookOpen },
  { href: "/admin/tickets", label: "客服工单", icon: LifeBuoy },
];

function BrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-[18px] grid-cols-2 gap-[2px]" aria-hidden>
        <span className="rounded-[1px] bg-ink" />
        <span className="rounded-[1px] bg-brand" />
        <span className="rounded-[1px] bg-brand" />
        <span className="rounded-[1px] bg-ink" />
      </span>
      <div className="leading-none">
        <p className="font-display text-[15px] font-extrabold tracking-[-0.02em] text-ink">
          MODA MART
        </p>
        <p className="mt-1 text-[10.5px] font-medium tracking-[0.14em] text-subtle uppercase">
          运营后台
        </p>
      </div>
    </div>
  );
}

/** 后台外壳：登录态守卫（401/403 跳登录）+ 左侧导航 + 顶栏身份与退出。 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: me, isLoading, isError, refetch } = useAdminMe();

  useEffect(() => {
    if (!isLoading && !me) router.replace("/admin/login");
  }, [isLoading, me, router]);

  useEffect(() => {
    document.title = "运营后台 — MODA MART";
  }, []);

  async function logout() {
    try {
      await api.post("/api/admin/auth/logout");
    } catch {
      // 服务端吊销失败也清理本地状态
    }
    queryClient.clear();
    router.replace("/admin/login");
  }

  if (isLoading || !me) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#F7F8FA] px-4 text-center">
        {isError ? (
          <div>
            <p className="text-[13px] text-subtle">后台服务暂时不可用</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-3 rounded-lg border border-line bg-white px-3 py-1.5 text-[12.5px] text-ink"
            >
              重试
            </button>
          </div>
        ) : (
          <p className="text-[13px] text-subtle">正在验证后台身份…</p>
        )}
      </div>
    );
  }

  const isActive = (item: (typeof NAV)[number]) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-ink">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[220px] flex-col border-r border-line bg-white lg:flex">
        <div className="flex h-16 items-center px-5">
          <Link href="/admin" aria-label="运营后台首页">
            <BrandMark />
          </Link>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label="后台导航">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-lg px-3 text-[13px] font-medium transition-colors",
                  active ? "bg-brand-soft text-brand" : "text-subtle hover:bg-tile hover:text-ink",
                )}
              >
                <Icon className="size-[17px]" strokeWidth={1.9} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-3">
          <Link
            href="/"
            target="_blank"
            className="flex h-9 items-center gap-2 rounded-lg px-3 text-[12.5px] text-subtle transition-colors hover:bg-tile hover:text-ink"
          >
            <ExternalLink className="size-3.5" /> 打开前台商城
          </Link>
        </div>
      </aside>

      <div className="lg:pl-[220px]">
        <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur supports-backdrop-filter:bg-white/90">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <Link href="/admin" className="lg:hidden" aria-label="运营后台首页">
              <BrandMark />
            </Link>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-right sm:block">
                <span className="block text-[12.5px] leading-tight font-medium text-ink">{me.name}</span>
                <span className="block text-[11px] leading-tight text-subtle">{me.email}</span>
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-medium",
                  me.role === "admin" ? "bg-ink text-white" : "bg-brand-soft text-brand",
                )}
              >
                {ROLE_LABELS[me.role] ?? me.role}
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12px] font-medium text-ink transition-colors hover:border-[#D6DBE2] hover:bg-[#FAFBFC]"
              >
                <LogOut className="size-3.5" /> 退出
              </button>
            </div>
          </div>
          <nav
            className="no-scrollbar flex gap-1 overflow-x-auto border-t border-line/70 px-3 py-1.5 lg:hidden"
            aria-label="后台导航"
          >
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "shrink-0 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition-colors",
                  isActive(item) ? "bg-brand-soft text-brand" : "text-subtle hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
