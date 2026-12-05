import type { Metadata } from "next";
import HelpPage from "@/components/home/HelpPage";

export const metadata: Metadata = {
  title: "功能指南与帮助手册 · 看山家装：AI 3D全屋设计与佛山直采",
  description:
    "3 分钟上手看山家装（AI 3D全屋设计与佛山直采）：户型水电、风格换装、精细排砖、全屋定制柜双核价、光影日照、720° 漫游、报价避坑、6 联施工图与本地 MCP 完整指南。",
};

export default function Page() {
  return <HelpPage />;
}
