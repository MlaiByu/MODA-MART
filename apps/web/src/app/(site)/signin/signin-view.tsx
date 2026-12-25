"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, LockKeyhole, Mail, Sparkles, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";

import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/use-me";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const DEMO = { email: "demo@modamart.shop", password: "moda12345" };

export function SignInView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get("redirect") ?? "/";
  const redirectTo = redirectParam.startsWith("/") ? redirectParam : "/";
  const queryClient = useQueryClient();
  const { data: me } = useMe();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!email.trim() || !password) {
      setError("请输入邮箱和密码。");
      return;
    }
    if (mode === "signup" && !name.trim()) {
      setError("请输入姓名。");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      setError("密码至少 6 位。");
      return;
    }
    setPending(true);
    try {
      if (mode === "signin") {
        await api.post("/api/auth/login", { email: email.trim(), password });
      } else {
        await api.post("/api/auth/register", { email: email.trim(), password, name: name.trim() });
      }
      await queryClient.invalidateQueries();
      router.replace(redirectTo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "操作失败，请稍后重试。");
      setPending(false);
    }
  }

  return (
    <section className="mm-container flex flex-col items-center py-12 sm:py-16">
      <div className="w-full max-w-[420px]">
        <div className="flex items-center gap-2.5">
          <span className="grid size-[18px] grid-cols-2 gap-[2px]" aria-hidden>
            <span className="rounded-[1px] bg-ink" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-ink" />
          </span>
          <span className="font-display text-[15px] font-extrabold tracking-[-0.02em]">
            MODA MART
          </span>
        </div>

        <h1 className="mt-5 font-display text-[28px] font-extrabold tracking-[-0.03em] text-ink">
          {me ? `已登录，${me.name}` : mode === "signin" ? "登录 MODA MART" : "注册 MODA MART 账号"}
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-subtle">
          {me
            ? "返回购物袋完成结算，或继续逛逛。"
            : "登录后自动同步购物袋、下单自提并查看核销码。"}
        </p>

        {me ? (
          <button
            type="button"
            onClick={() => router.replace(redirectTo)}
            className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand text-[14px] font-medium text-white transition-colors hover:bg-brand-hover"
          >
            继续 <ArrowRight className="size-4" />
          </button>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-tile p-1">
              {(["signin", "signup"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setMode(item);
                    setError(null);
                  }}
                  className={cn(
                    "h-9 rounded-lg text-[13px] font-medium transition-colors",
                    mode === item ? "bg-white text-ink shadow-sm" : "text-subtle hover:text-ink",
                  )}
                >
                  {item === "signin" ? "登录" : "注册账号"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="mt-5 space-y-3.5">
              {mode === "signup" && (
                <label className="block">
                  <span className="text-[12px] font-medium text-ink">姓名</span>
                  <div className="relative mt-1.5">
                    <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
                    <Input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="请输入姓名"
                      autoComplete="name"
                      className="h-11 rounded-xl bg-white pr-3 pl-9 text-[13.5px]"
                    />
                  </div>
                </label>
              )}
              <label className="block">
                <span className="text-[12px] font-medium text-ink">邮箱</span>
                <div className="relative mt-1.5">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
                  <Input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="请输入邮箱"
                    autoComplete="email"
                    className="h-11 rounded-xl bg-white pr-3 pl-9 text-[13.5px]"
                  />
                </div>
              </label>
              <label className="block">
                <span className="text-[12px] font-medium text-ink">密码</span>
                <div className="relative mt-1.5">
                  <LockKeyhole className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === "signup" ? "至少 6 位" : "请输入密码"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    className="h-11 rounded-xl bg-white pr-3 pl-9 text-[13.5px]"
                  />
                </div>
              </label>

              {error && (
                <p className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12.5px] text-[#B91C1C]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={pending}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand text-[14px] font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
              >
                {pending ? "请稍候…" : mode === "signin" ? "登录" : "注册并登录"}
                {!pending && <ArrowRight className="size-4" />}
              </button>
            </form>

            <div className="mt-5 rounded-xl border border-dashed border-line bg-[#FAFBFC] p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink">
                    <Sparkles className="size-3.5 text-brand" /> 演示账号
                  </p>
                  <p className="mt-1 font-mono text-[11.5px] text-subtle">
                    {DEMO.email} / {DEMO.password}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setEmail(DEMO.email);
                    setPassword(DEMO.password);
                    setError(null);
                  }}
                  className="shrink-0 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-ink transition-colors hover:border-brand/50 hover:text-brand"
                >
                  填入演示账号
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
