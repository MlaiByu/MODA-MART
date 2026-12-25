import type { NextConfig } from "next";

// 本地开发：/api 与 /assets 由 Next 反向代理到 FastAPI 与 MinIO；
// 生产（docker compose --profile full）由 nginx 直接分流，这两条 rewrite 不会被命中。
const API_PROXY_URL = process.env.API_PROXY_URL ?? "http://127.0.0.1:8000";
const ASSETS_PROXY_URL = process.env.ASSETS_PROXY_URL ?? "http://127.0.0.1:9000";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${API_PROXY_URL}/api/:path*` },
      { source: "/assets/:path*", destination: `${ASSETS_PROXY_URL}/moda-assets/:path*` },
    ];
  },
};

export default nextConfig;
