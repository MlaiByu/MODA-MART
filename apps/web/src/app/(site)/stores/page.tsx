"use client";

import { useQuery } from "@tanstack/react-query";
import { Car, ChevronRight, Clock3, Info, MapPin, PackageCheck, PlugZap, Wifi } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { api, type StoreOut } from "@/lib/api";
import { floorAnchor, floorName, storeCategoryName } from "@/lib/format";

const FLOOR_ORDER = ["Level 3", "Level 2", "Level 1", "Ground Floor"];

const FLOOR_NOTES: Record<string, string> = {
  "Ground Floor": "美妆、香氛、礼品与咖啡",
  "Level 1": "家居生活",
  "Level 2": "服饰与定制剪裁",
  "Level 3": "数码与影音",
};

const SERVICES = [
  {
    icon: Car,
    title: "停车",
    text: "B1 – B2 地下车库 24 小时开放。首 30 分钟免费，之后 $2/小时，每日封顶 $30；消费满 $100 免 2 小时停车费。",
  },
  {
    icon: PlugZap,
    title: "新能源充电",
    text: "B2 层设有 20 个 120kW 快充桩，$0.5/kWh；充电期间前 2 小时免停车费。",
  },
  {
    icon: Wifi,
    title: "免费 Wi-Fi",
    text: "全场覆盖 MODA-GUEST，短信验证即可连接上网。",
  },
  {
    icon: Info,
    title: "服务中心",
    text: "二楼服务中心提供婴儿车、轮椅借还、礼品包装与失物招领，每日 10:00 – 22:00。",
  },
];

export default function StoresPage() {
  const stores = useQuery({
    queryKey: ["stores"],
    queryFn: () => api.get<StoreOut[]>("/api/stores"),
    staleTime: 5 * 60_000,
  });

  const floors = useMemo(() => {
    const grouped = new Map<string, StoreOut[]>();
    for (const store of stores.data ?? []) {
      const bucket = grouped.get(store.floor) ?? [];
      bucket.push(store);
      grouped.set(store.floor, bucket);
    }
    return FLOOR_ORDER.filter((name) => grouped.has(name)).map((name) => ({
      name,
      stores: [...(grouped.get(name) ?? [])].sort((a, b) => a.unit_code.localeCompare(b.unit_code)),
    }));
  }, [stores.data]);

  const totalStores = stores.data?.length ?? 0;

  return (
    <div>
      <section className="mm-container pt-8">
        <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
          商场导览
        </p>
        <h1 className="mt-1.5 font-display text-[32px] font-extrabold tracking-[-0.03em] text-ink sm:text-[40px]">
          门店、楼层与营业时间
        </h1>
        <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-subtle">
          {totalStores > 0 ? `${totalStores} 家品牌门店，分布在四个楼层` : "四个楼层的精选品牌"}——每日 10:00 – 22:00 营业。标注「支持自提」的门店，凭 6 位核销码即可到店取货。
        </p>

        <div id="services" className="mt-7 grid scroll-mt-32 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map((service) => (
            <div key={service.title} className="rounded-2xl border border-line bg-white p-4">
              <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand">
                <service.icon className="size-[18px]" />
              </span>
              <p className="mt-3 text-[13.5px] font-semibold text-ink">{service.title}</p>
              <p className="mt-1 text-[12px] leading-relaxed text-subtle">{service.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="map" className="mm-container mt-10 scroll-mt-32">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.16em] text-subtle uppercase">
              楼层平面图
            </p>
            <h2 className="mt-1 font-display text-[22px] font-extrabold tracking-[-0.02em] text-ink">
              按楼层查看
            </h2>
          </div>
          <p className="hidden text-[12px] text-subtle sm:block">由高到低 · 点击铺位跳转</p>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-white">
          {stores.isLoading
            ? [0, 1, 2, 3].map((index) => (
                <div key={index} className="flex gap-5 border-b border-line p-4 last:border-b-0">
                  <Skeleton className="h-5 w-24" />
                  <div className="flex flex-1 flex-wrap gap-2">
                    {[0, 1, 2].map((cell) => (
                      <Skeleton key={cell} className="h-11 w-36 rounded-lg" />
                    ))}
                  </div>
                </div>
              ))
            : floors.map((floor) => (
                <div
                  key={floor.name}
                  className="flex flex-col gap-3 border-b border-line p-4 last:border-b-0 sm:flex-row sm:gap-6"
                >
                  <div className="w-32 shrink-0">
                    <p className="text-[13px] font-semibold text-ink">{floorName(floor.name)}</p>
                    <p className="mt-0.5 text-[11px] text-subtle">{FLOOR_NOTES[floor.name] ?? ""}</p>
                  </div>
                  <div className="grid flex-1 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
                    {floor.stores.map((store) => (
                      <Link
                        key={store.id}
                        href={`#${floorAnchor(store.floor)}`}
                        className="rounded-lg border border-line bg-[#FAFBFC] px-2.5 py-2 transition-colors hover:border-brand/40 hover:bg-brand-soft"
                      >
                        <span className="block font-mono text-[10px] tracking-wide text-subtle">
                          {store.unit_code}
                        </span>
                        <span className="block truncate text-[12px] font-medium text-ink">
                          {store.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
        </div>
      </section>

      <section className="mm-container mt-12">
        <div className="space-y-10">
          {floors.map((floor) => (
            <div key={floor.name} id={floorAnchor(floor.name)} className="scroll-mt-32">
              <div className="flex items-end justify-between gap-3">
                <h2 className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-ink">
                  {floorName(floor.name)}
                  <span className="ml-2 text-[12px] font-normal text-subtle">
                    {FLOOR_NOTES[floor.name] ?? ""}
                  </span>
                </h2>
                <span className="text-[12px] tabular-nums text-subtle">
                  {floor.stores.length} 家门店
                </span>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {floor.stores.map((store) => (
                  <article
                    key={store.id}
                    className="flex flex-col rounded-2xl border border-line bg-white p-4 transition-all hover:border-[#D6DBE2] hover:shadow-[0_18px_40px_-26px_rgba(17,24,39,0.4)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-[16px] font-bold text-ink">{store.name}</h3>
                      <span className="shrink-0 rounded-full bg-tile px-2 py-0.5 text-[10.5px] font-medium text-subtle">
                        {storeCategoryName(store.category)}
                      </span>
                    </div>
                    {store.tagline && (
                      <p className="mt-1 text-[12px] text-brand italic">“{store.tagline}”</p>
                    )}
                    <p className="mt-2 text-[12.5px] leading-relaxed text-subtle">
                      {store.description}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-subtle">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3" /> {store.unit_code} 铺位
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="size-3" /> {store.open_hours}
                      </span>
                      {store.supports_pickup && (
                        <span className="inline-flex items-center gap-1 text-brand">
                          <PackageCheck className="size-3" /> 支持自提
                        </span>
                      )}
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-line/80 pt-3">
                      <span className="text-[11.5px] text-subtle">{floorName(store.floor)}</span>
                      <Link
                        href={`/search?q=${encodeURIComponent(store.name)}`}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
                      >
                        逛这家店 <ChevronRight className="size-3.5" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
