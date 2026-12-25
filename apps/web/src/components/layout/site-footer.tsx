import Link from "next/link";

const COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "选购",
    links: [
      { href: "/category/women", label: "女装" },
      { href: "/category/men", label: "男装" },
      { href: "/category/home", label: "家居" },
      { href: "/category/electronics", label: "数码" },
      { href: "/category/beauty", label: "美妆" },
      { href: "/offers", label: "旗舰限定" },
    ],
  },
  {
    title: "逛商场",
    links: [
      { href: "/stores", label: "商场门店与导览" },
      { href: "/stores#map", label: "楼层与营业时间" },
      { href: "/stores#services", label: "停车与设施" },
    ],
  },
  {
    title: "客户服务",
    links: [
      { href: "/orders", label: "订单追踪" },
      { href: "/signin", label: "登录" },
      { href: "/checkout", label: "去结算" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-line bg-white">
      <div className="mm-container grid gap-10 py-12 md:grid-cols-[1.5fr_repeat(3,1fr)]">
        <div>
          <Link href="/" className="flex items-center gap-2.5" aria-label="MODA MART home">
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
          <p className="mt-4 max-w-[330px] text-[13px] leading-relaxed text-subtle">
            O2O 旗舰商场——甄选设计师秋冬新品与商场限定，覆盖四个楼层的便捷到店自提。
          </p>
          <p className="mt-4 text-[12.5px] text-subtle">
            每日 10:00 – 22:00 · 一楼至四楼
          </p>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">
              {column.title}
            </h3>
            <ul className="mt-4 space-y-2.5">
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-[13px] text-ink/80 transition-colors hover:text-brand"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line/80">
        <div className="mm-container flex flex-col gap-2 py-5 text-[12px] text-subtle sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 MODA MART · O2O 旗舰商场</span>
          <span>24 小时 AI 智能导购 · 6 位自提核销码 · 订单保留 15 分钟</span>
        </div>
      </div>
    </footer>
  );
}
