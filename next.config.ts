import type { NextConfig } from "next";

const IMMUTABLE_CACHE = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // 允许把生产构建输出到别的目录，避免和正在运行的开发服务器抢 .next
  distDir: process.env.NEXT_DIST_DIR || ".next",
  compress: true,
  experimental: {
    optimizePackageImports: ["@react-three/drei", "three"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/models/:path*", headers: IMMUTABLE_CACHE },
      { source: "/hdri/:path*", headers: IMMUTABLE_CACHE },
    ];
  },
};

export default nextConfig;
