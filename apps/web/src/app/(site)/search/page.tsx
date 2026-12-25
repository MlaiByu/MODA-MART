import { Suspense } from "react";

import { SearchView } from "./search-view";

export default function SearchPage() {
  return (
    <Suspense
      fallback={<div className="mm-container py-16 text-[13px] text-subtle">搜索中…</div>}
    >
      <SearchView />
    </Suspense>
  );
}
