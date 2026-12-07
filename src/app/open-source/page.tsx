import type { Metadata } from "next";
import OpenSourceCreditsPage from "@/components/home/OpenSourceCreditsPage";
import { LangProvider } from "@/components/home/ui";
import { isValidLang } from "@/lib/i18nLang";

export const metadata: Metadata = {
  title: "开源贡献与致谢 · 看山家装：AI 3D全屋设计与佛山直采",
  description:
    "站在开源巨人的肩膀上：看山家装完整开源依赖、SPDX 许可证清单与开源生态致谢，以及看山家装 MIT 全量开源声明与社区共建指南。",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const sp = await searchParams;
  if (isValidLang(sp.lang)) {
    return (
      <LangProvider initialLang={sp.lang}>
        <OpenSourceCreditsPage />
      </LangProvider>
    );
  }
  return <OpenSourceCreditsPage />;
}
