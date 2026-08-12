import type { NextConfig } from "next";
import path from "path";

const apiProxy =
  process.env.API_PROXY_TARGET || "http://127.0.0.1:8080";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname),
  async rewrites() {
    // Локально Next проксирует /api → Express web.
    // В Docker/nginx /api идёт напрямую на web, rewrite не мешает.
    return [
      {
        source: "/api/:path*",
        destination: `${apiProxy}/api/:path*`,
      },
      {
        source: "/health",
        destination: `${apiProxy}/health`,
      },
    ];
  },
};

export default nextConfig;
