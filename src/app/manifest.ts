import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "看山家装：AI 3D全屋设计与佛山直采",
    short_name: "看山家装",
    description:
      "AI 3D 全屋设计与佛山源头工厂直采工作台：确定性引擎算账、1220×2440 CNC 开料与知乎原话核验。",
    start_url: "/",
    display: "standalone",
    background_color: "#070B14",
    theme_color: "#0066FF",
    icons: [
      {
        src: "/kanshan/brand-icon-128.png",
        sizes: "128x128",
        type: "image/png",
      },
      {
        src: "/kanshan/brand-icon.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
