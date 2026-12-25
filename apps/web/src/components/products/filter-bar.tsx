"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FILTER_CHIPS, SORT_OPTIONS, type ProductFilter, type ProductSort } from "@/lib/types";
import { cn } from "@/lib/utils";

export function FilterBar({
  filter,
  sort,
  onFilter,
  onSort,
}: {
  filter: ProductFilter;
  sort: ProductSort;
  onFilter: (filter: ProductFilter) => void;
  onSort: (sort: ProductSort) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="精选系列">
        {FILTER_CHIPS.map((chip) => (
          <button
            key={chip.key}
            type="button"
            role="tab"
            aria-selected={filter === chip.key}
            onClick={() => onFilter(chip.key)}
            className={cn(
              "h-9 rounded-full px-4 text-[13px] font-medium transition-all",
              filter === chip.key
                ? "bg-brand text-white shadow-[0_8px_18px_-10px_rgba(37,99,235,0.95)] hover:bg-brand-hover"
                : "border border-line bg-white text-ink hover:border-[#CBD5E1] hover:bg-[#FAFBFC]",
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3.5 text-[13px] font-medium text-ink transition-colors hover:border-[#CBD5E1] hover:bg-[#FAFBFC]"
          >
            <SlidersHorizontal className="size-3.5 text-subtle" />
            筛选与排序
            <ChevronDown className="size-3.5 text-subtle" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
          <DropdownMenuLabel className="px-2 py-1.5 text-[11px] font-medium tracking-wide text-subtle uppercase">
            排序方式
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={sort} onValueChange={(value) => onSort(value as ProductSort)}>
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.key} value={option.key} className="rounded-lg text-[13px]">
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
