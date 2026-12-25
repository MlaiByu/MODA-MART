import { Suspense } from "react";

import { SignInView } from "./signin-view";

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="mm-container py-20 text-[13px] text-subtle">加载中…</div>}>
      <SignInView />
    </Suspense>
  );
}
