import type { Metadata } from "next";
import HelpPage from "@/components/home/HelpPage";
import { LangProvider } from "@/components/home/ui";
import { isValidLang } from "@/lib/i18nLang";

export const metadata: Metadata = {
  title: "功能指南与帮助手册 · 看山家装：AI 3D全屋设计与佛山直采",
  description:
    "3 分钟上手看山家装（AI 3D全屋设计与佛山直采）：30 秒极简建房与智能识图、样板工地级 3D 水电 X 光、激光测距与单面材质刷、成长儿童房与宠物友好、全屋定制柜双核价、施工控费指挥台与看山师傅 AI 副驾完整指南。",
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
        <HelpPage />
      </LangProvider>
    );
  }
  return <HelpPage />;
}
