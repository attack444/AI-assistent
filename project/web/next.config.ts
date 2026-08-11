import type { NextConfig } from "next";

const apiUrl = process.env.API_INTERNAL_URL || "http://127.0.0.1:8502";
// Baked in at build time (see project/web/Dockerfile) so the panel can live
// under a path prefix, e.g. "/console" on a domain that also hosts another
// app at "/" (neobrain.site). Empty string keeps the old root-mounted
// behaviour (e.g. local dev, or IP-only access with no other app sharing it).
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "standalone",
  ...(basePath ? { basePath } : {}),
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
