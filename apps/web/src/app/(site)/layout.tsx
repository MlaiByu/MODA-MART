import { AiConcierge } from "@/components/ai/ai-concierge";
import { GuestCartSync } from "@/components/cart/guest-cart-sync";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";

/** 商城前台（C 端）布局：站点头尾、购物袋抽屉、AI 导购与游客购物袋同步。 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="min-h-[62vh]">{children}</main>
      <SiteFooter />
      <CartDrawer />
      <AiConcierge />
      <GuestCartSync />
    </>
  );
}
