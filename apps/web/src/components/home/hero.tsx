import Link from "next/link";

import type { HeroImages } from "@/lib/api";

export function Hero({ hero }: { hero?: HeroImages }) {
  return (
    <section>
      <div className="mm-container grid items-start gap-8 pb-8 pt-8 lg:grid-cols-2 lg:gap-6 lg:pb-[44px] lg:pt-14">
        <div className="lg:pt-7">
          <span className="inline-flex h-7 items-center rounded-full bg-brand px-3 text-[10.5px] font-semibold tracking-[0.1em] text-white">
            新季上新
          </span>
          <h1 className="mt-5 font-display text-[36px] leading-[1.08] font-extrabold tracking-[-0.035em] text-ink sm:text-[40px] lg:text-[44px]">
            秋冬系列与
            <br />
            商场限定
          </h1>
          <p className="mt-4 max-w-[440px] text-[14.5px] leading-[1.65] text-subtle">
            甄选设计师秋冬新品、旗舰限定单品，支持门店当日自提，到店即取，轻松逛完整座商场。
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <a
              href="#collection"
              className="inline-flex h-11 items-center rounded-md bg-brand px-5 text-[14px] font-medium text-white transition-colors hover:bg-brand-hover"
            >
              选购系列
            </a>
            <Link
              href="/stores"
              className="inline-flex h-11 items-center rounded-md border border-line bg-white px-5 text-[14px] font-medium text-ink transition-colors hover:border-[#CBD5E1] hover:bg-[#FAFBFC]"
            >
              探索商场门店
            </Link>
          </div>
        </div>

        <div className="grid h-[280px] grid-cols-[45fr_55fr] gap-[3px] overflow-hidden rounded-2xl bg-tile sm:h-[330px] lg:h-[360px]">
          {hero ? (
            <>
              <img
                src={hero.image_left}
                alt="MODA MART 玻璃穹顶商场中庭"
                className="h-full w-full object-cover"
                fetchPriority="high"
              />
              <img
                src={hero.image_right}
                alt="秋冬穿搭——米色风衣"
                className="h-full w-full object-cover"
                fetchPriority="high"
              />
            </>
          ) : (
            <>
              <div className="h-full w-full animate-pulse bg-[#EEF1F5]" />
              <div className="h-full w-full animate-pulse bg-[#E9ECF1]" />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
