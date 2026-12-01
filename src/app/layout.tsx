import type { Metadata } from "next";
import { AuthProvider } from "@/components/auth/AuthProvider";
import "./globals.css";

const S3_TITLE = "看山家装 · 海外华人/新加坡 HDB 3D 设计 ⇄ 佛山源头工厂直供 · 知乎原话核验（同步支持国内家装）";
const S3_DESC =
  "AI 只做设计决策、确定性引擎算账、中文生产单直发佛山（同步支持国内家装）。支持新加坡 HDB/海外跨境 9% GST 到岸价核算、1220×2440 CNC 开料与知乎过来人原话逐字核验。";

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
    siteName: "看山家装 · Kanshan Home",
    images: [
      {
        url: "/og-s3.png",
        width: 1200,
        height: 630,
        alt: "看山家装 · 知乎黑客松 S3",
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
