"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";

import { ButtonSpinner } from "@/components/admin/ui";
import { useAdminMe } from "@/hooks/use-admin-me";
import { api, ApiError, type UserOut } from "@/lib/api";

const DEMO_ACCOUNTS = [
  { label: "管理员", email: "admin@modamart.shop", password: "moda-admin-123" },
  { label: "运营", email: "operator@modamart.shop", password: "moda-operator-123" },
];

export default function AdminLoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: me, isLoading: meLoading } = useAdminMe();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "后台登录 — MODA MART";
  }, []);

  useEffect(() => {
    if (me) router.replace("/admin");
  }, [me, router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!email.trim() || !password) {
      setError("请输入邮箱和密码。");
      return;
    }
    setPending(true);
    try {
      const user = await api.post<UserOut>("/api/admin/auth/login", {
        email: email.trim(),
        password,
      });
      queryClient.setQueryData(["admin-me"], user);
      router.replace("/admin");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "登录失败，请稍后重试。");
      setPending(false);
    }
  }

  if (meLoading || me) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#F7F8FA] px-4">
        <p className="text-[13px] text-subtle">{me ? "已登录，正在进入运营后台…" : "正在加载…"}</p>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen place-items-center bg-[#F7F8FA] px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="flex items-center gap-2.5">
          <span className="grid size-[18px] grid-cols-2 gap-[2px]" aria-hidden>
            <span className="rounded-[1px] bg-ink" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-ink" />
          </span>
          <span className="font-display text-[16px] font-extrabold tracking-[-0.02em] text-ink">
            MODA MART
          </span>
          <span className="rounded-full bg-tile px-2 py-0.5 text-[10.5px] font-medium tracking-wide text-subtle">
            运营后台
          </span>
        </div>

        <div className="mt-6 rounded-2xl border border-line bg-white p-6 shadow-[0_24px_60px_-36px_rgba(17,24,39,0.35)]">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
            <ShieldCheck className="size-5" />
          </span>
          <h1 className="mt-4 font-display text-[22px] font-extrabold tracking-[-0.02em] text-ink">
            运营后台登录
          </h1>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-subtle">
            仅管理员与运营账号可进入；普通商城账号无后台访问权限。
          </p>

          <form onSubmit={submit} className="mt-5 space-y-3.5">
            <label className="block">
              <span className="text-[12px] font-medium text-ink">邮箱</span>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="请输入后台账号邮箱"
                  autoComplete="username"
                  className="h-11 w-full rounded-xl border border-line bg-white pr-3 pl-9 text-[13.5px] text-ink outline-none transition-colors placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </label>
            <label className="block">
              <span className="text-[12px] font-medium text-ink">密码</span>
              <div className="relative mt-1.5">
                <LockKeyhole className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="请输入密码"
                  autoComplete="current-password"
                  className="h-11 w-full rounded-xl border border-line bg-white pr-3 pl-9 text-[13.5px] text-ink outline-none transition-colors placeholder:text-subtle focus:border-brand focus:ring-2 focus:ring-brand/15"
                />
              </div>
            </label>

            {error && (
              <p className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12.5px] text-[#B91C1C]">{error}</p>
            )}

            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand text-[14px] font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
            >
              {pending ? <ButtonSpinner label="登录中…" /> : "登录后台"}
              {!pending && <ArrowRight className="size-4" />}
            </button>
          </form>

          {process.env.NODE_ENV !== "production" && (
            <div className="mt-5 rounded-xl border border-dashed border-line bg-[#FAFBFC] p-3.5">
              <p className="text-[12px] font-medium text-ink">本地演示账号（seed 初始化）</p>
              <div className="mt-2 space-y-1.5">
                {DEMO_ACCOUNTS.map((account) => (
                  <div key={account.email} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-mono text-[11.5px] text-subtle">
                      {account.email} / {account.password}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(account.email);
                        setPassword(account.password);
                        setError(null);
                      }}
                      className="shrink-0 rounded-lg border border-line bg-white px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:border-brand/50 hover:text-brand"
                    >
                      填入{account.label}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between text-[12px] text-subtle">
          <span>MODA MART 商场运营</span>
          <Link href="/" className="transition-colors hover:text-ink">
            ← 返回前台商城
          </Link>
        </div>
      </div>
    </div>
  );
}
