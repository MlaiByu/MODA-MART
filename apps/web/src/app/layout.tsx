import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "MODA MART — 秋冬系列与商场限定",
  description:
    "MODA MART 现代商场：精选商品与旗舰限定、门店导览、到店自提，以及 24 小时 AI 智能导购与客服。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
