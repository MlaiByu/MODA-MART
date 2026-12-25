"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  LogOut,
  Package,
  ReceiptText,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  UserRound,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCart } from "@/hooks/use-cart";
import { useDebounced } from "@/hooks/use-debounced";
import { useMe } from "@/hooks/use-me";
import { api, qs, type SearchResponse, type UserOut } from "@/lib/api";
import { floorAnchor, floorName, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAi } from "@/store/ai";
import { useLocalCart } from "@/store/cart";

const CATEGORY_TABS = [
  { slug: "women", label: "女装" },
  { slug: "men", label: "男装" },
  { slug: "home", label: "家居" },
  { slug: "electronics", label: "数码" },
  { slug: "beauty", label: "美妆" },
];

const UTILITY_LINKS = [
  { href: "/stores#map", label: "楼层与营业时间" },
  { href: "/orders", label: "订单追踪" },
  { href: "/offers", label: "优惠活动" },
];

function HeaderSearch({ className }: { className?: string }) {
  const router = useRouter();
  const openDrawer = useAi((state) => state.openDrawer);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const debounced = useDebounced(query.trim(), 180);

  const { data, isFetching } = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => api.get<SearchResponse>(`/api/search${qs({ q: debounced, limit: 6 })}`),
    enabled: focused && debounced.length > 0,
    staleTime: 15_000,
  });

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setFocused(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const open = focused && query.trim().length > 0;
  const products = data?.products ?? [];
  const stores = data?.stores ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    setFocused(false);
    router.push(`/search${qs({ q })}`);
  }

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <form onSubmit={submit} className="relative" role="search">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-subtle"
          strokeWidth={2}
        />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setFocused(true);
          }}
          onFocus={() => setFocused(true)}
          placeholder="搜索品牌、商品或门店…"
          aria-label="搜索品牌、商品或门店"
          className="h-10 w-full rounded-full border border-transparent bg-tile pl-10 pr-4 text-[13.5px] text-ink outline-none transition-colors placeholder:text-subtle focus:border-line focus:bg-white focus:ring-4 focus:ring-brand/10"
        />
      </form>

      {open && (
        <div className="mm-fade-up absolute inset-x-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-line bg-white shadow-[0_24px_60px_-20px_rgba(17,24,39,0.35)]">
          {products.length === 0 && stores.length === 0 ? (
            <div className="px-4 py-5 text-[13px] text-subtle">
              {isFetching ? "搜索中…" : "没有匹配的商品或门店"}
            </div>
          ) : (
            <ul className="max-h-[340px] overflow-y-auto py-1.5">
              {products.map((product) => (
                <li key={`product-${product.id}`}>
                  <Link
                    href={`/products/${product.slug}`}
                    onClick={() => setFocused(false)}
                    className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-tile"
                  >
                    <span className="size-10 shrink-0 overflow-hidden rounded-lg bg-tile">
                      <img
                        src={product.image_url ?? ""}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">
                        {product.name}
                      </span>
                      <span className="block text-[11.5px] text-subtle">
                        {floorName(product.floor)} · {product.store_name}
                      </span>
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums text-ink">
                      {money(product.price)}
                    </span>
                  </Link>
                </li>
              ))}
              {stores.map((store) => (
                <li key={`store-${store.id}`}>
                  <Link
                    href={`/stores#${floorAnchor(store.floor)}`}
                    onClick={() => setFocused(false)}
                    className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-tile"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                      <Store className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">
                        {store.name}
                      </span>
                      <span className="block text-[11.5px] text-subtle">
                        {floorName(store.floor)} · {store.unit_code} 铺 · {store.open_hours}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => {
              const q = query.trim();
              setFocused(false);
              openDrawer({ prompt: q ? `推荐和「${q}」相关的商品` : undefined });
            }}
            className="flex w-full items-center gap-2 border-t border-line bg-[#FAFBFC] px-4 py-3 text-left text-[12.5px] font-medium text-brand transition-colors hover:bg-brand-soft"
          >
            <Sparkles className="size-3.5" />
            找不到？直接问 AI 导购 →
          </button>
        </div>
      )}
    </div>
  );
}

function TabLink({
  href,
  active,
  icon,
  children,
}: {
  href: string;
  active: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium transition-colors sm:px-3",
        active ? "border-brand text-ink" : "border-transparent text-subtle hover:text-ink",
      )}
    >
      {icon}
      {children}
    </Link>
  );
}

function UserMenu({ user }: { user: UserOut }) {
  const queryClient = useQueryClient();
  const router = useRouter();

  async function signOut() {
    try {
      await api.post("/api/auth/logout");
    } catch {
      // 即使服务端吊销失败也清理本地状态
    }
    queryClient.clear();
    router.push("/");
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-9 items-center gap-2 rounded-full pl-1 pr-2.5 text-[13px] font-medium text-ink transition-colors hover:bg-tile"
          aria-label="账户菜单"
        >
          <span className="grid size-7 place-items-center rounded-full bg-ink text-[11px] font-semibold text-white">
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="hidden max-w-[96px] truncate sm:inline">{user.name}</span>
          <ChevronDown className="size-3.5 text-subtle" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 rounded-xl p-1.5">
        <DropdownMenuLabel className="px-2 py-1.5 font-normal">
          <span className="block text-[13px] font-medium text-ink">{user.name}</span>
          <span className="block truncate text-[11.5px] text-subtle">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
          <Link href="/orders">
            <Package className="size-4" /> 我的订单
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
          <Link href="/checkout">
            <ReceiptText className="size-4" /> 去结算
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => void signOut()}
          className="rounded-lg px-2 py-1.5 text-[13px] text-[#B91C1C] focus:text-[#B91C1C]"
        >
          <LogOut className="size-4" /> 退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const { count } = useCart();
  const openBag = useLocalCart((state) => state.setDrawerOpen);

  const activeTab =
    pathname === "/" || pathname.startsWith("/stores")
      ? "mall-stores"
      : pathname.startsWith("/category/")
        ? (pathname.split("/")[2] ?? "")
        : "";

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur supports-backdrop-filter:bg-white/90">
      <div className="mm-container flex h-16 items-center gap-4 lg:h-20 lg:gap-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="MODA MART 首页">
          <span className="grid size-[18px] grid-cols-2 gap-[2px]" aria-hidden>
            <span className="rounded-[1px] bg-ink" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-brand" />
            <span className="rounded-[1px] bg-ink" />
          </span>
          <span className="font-display text-[17px] font-extrabold tracking-[-0.02em] text-ink">
            MODA MART
          </span>
        </Link>

        <div className="hidden min-w-0 flex-1 md:block">
          <HeaderSearch className="mx-auto w-full max-w-[540px]" />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          {me ? (
            <UserMenu user={me} />
          ) : (
            <Button
              asChild
              variant="ghost"
              className="h-9 rounded-full px-3 text-[13px] font-medium text-ink hover:bg-tile"
            >
              <Link href="/signin">
                <UserRound className="size-4" /> 登录
              </Link>
            </Button>
          )}
          <button
            type="button"
            onClick={() => openBag(true)}
            aria-label={`购物袋，${count} 件商品`}
            className="relative grid size-10 place-items-center rounded-full text-ink transition-colors hover:bg-tile"
          >
            <ShoppingBag className="size-[19px]" strokeWidth={1.9} />
            {count > 0 && (
              <span className="absolute right-0 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="mm-container pb-2.5 md:hidden">
        <HeaderSearch />
      </div>

      <div className="border-t border-line/80">
        <div className="mm-container flex h-11 items-center justify-between gap-4">
          <nav
            aria-label="商品类目"
            className="no-scrollbar -mb-px flex h-full items-stretch gap-0.5 overflow-x-auto sm:gap-1"
          >
            {CATEGORY_TABS.map((tab) => (
              <TabLink key={tab.slug} href={`/category/${tab.slug}`} active={activeTab === tab.slug}>
                {tab.label}
              </TabLink>
            ))}
            <TabLink
              href="/stores"
              active={activeTab === "mall-stores"}
              icon={<Store className="size-3.5" />}
            >
              商场门店
            </TabLink>
          </nav>
          <div className="hidden shrink-0 items-center gap-5 lg:flex">
            {UTILITY_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-[12.5px] text-subtle transition-colors hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </header>
  );
}
