import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AuthProvider, type InitialAuthSnapshot } from "@/components/auth/AuthProvider";
import { LangProvider } from "@/components/home/langContext";
import { AUTH_COOKIE, isJudgeUser, resolveAccountScope, resolveAuthToken } from "@/lib/auth";
import { resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { htmlLangAttr, resolveServerLang } from "@/lib/i18nServer";
import "./globals.css";

export const dynamic = "force-dynamic";

const S3_TITLE = "看山家装：AI 3D全屋设计与佛山直采";
const S3_DESC =
  "看山家装：AI 3D全屋设计与佛山直采 — AI 只做设计决策、确定性引擎算账、佛山源头工厂直供（同步支持国内家装）。支持新加坡 HDB/海外跨境 9% GST 到岸价核算、1220×2440 CNC 开料与知乎过来人原话逐字核验。";

function resolveMetadataBase(): URL {
  const raw = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.NODE_ENV === "production" ? "https://kanshanhome.chouheiwa.top" : "http://localhost:3000")
  ).trim();
  try {
    return new URL(raw);
  } catch {
    return new URL("https://kanshanhome.chouheiwa.top");
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: S3_TITLE,
  description: S3_DESC,
  openGraph: {
    title: S3_TITLE,
    description: S3_DESC,
    type: "website",
    locale: "zh_CN",
    siteName: "看山家装",
    images: [
      {
        url: "/og-s3.png",
        width: 1200,
        height: 630,
        alt: S3_TITLE,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: S3_TITLE,
    description: S3_DESC,
    images: ["/og-s3.png"],
  },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const initialLang = await resolveServerLang(undefined, "zh-Hans");
  const cookieStore = await cookies();
  const authToken = cookieStore.get(AUTH_COOKIE)?.value;
  const user = resolveAuthToken(authToken);
  const facSession = user ? resolveFactorySessionFromUser(user) : null;
  const initialAuth: InitialAuthSnapshot = {
    hydrated: true,
    user,
    isJudge: isJudgeUser(user),
    accountScope: resolveAccountScope(user),
    factory: facSession
      ? {
          id: facSession.factory.id,
          name: facSession.factory.name,
          role: facSession.member.role,
        }
      : null,
  };
  return (
    <html lang={htmlLangAttr(initialLang)}>
      <body>
        <LangProvider initialLang={initialLang}>
          <AuthProvider initialAuth={initialAuth}>{children}</AuthProvider>
        </LangProvider>
      </body>
    </html>
  );
}
