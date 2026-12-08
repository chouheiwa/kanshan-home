// 只读分享页：/s/<token>。和导出页同一套内容，但不显示方案 id、询价单和编辑入口。
// S3 社区传播裂变入口：顶部呈现只读浏览与知乎登录后同款体验 CTA，帮助知乎/微信读者一键转化。
import { notFound } from "next/navigation";
import { loadDesign, resolveShareToken } from "@/lib/home/store";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";
import ExportView from "@/components/home/ExportView";
import { type Lang } from "@/lib/home/types";
import { resolveServerLang } from "@/lib/i18nServer";

export const dynamic = "force-dynamic";

const VIRAL_CTA_COPY: Record<
  Lang,
  { badge: string; headline: string; primaryCta: string; secondaryCta: string }
> = {
  "zh-Hans": {
    badge: "看山家装 · 知乎黑客松 S3",
    headline: "喜欢这套 3D 全屋方案与佛山直采预算？30 秒逛同款 3D 样板间，知乎登录后上传自家户型图",
    primaryCta: "✨ 30 秒体验同款 3D 样板间",
    secondaryCta: "知乎登录上传我家户型图 →",
  },
  "zh-Hant": {
    badge: "看山家裝 · 知乎黑客松 S3",
    headline: "喜歡這套 3D 全屋方案與佛山直採預算？30 秒逛同款 3D 樣板間，知乎登入後上傳自家戶型圖",
    primaryCta: "✨ 30 秒體驗同款 3D 樣板間",
    secondaryCta: "知乎登入上傳我家戶型圖 →",
  },
  en: {
    badge: "Kanshan Home · Zhihu Hackathon S3",
    headline: "Like this 3D whole-home plan & Foshan factory-direct quote? Explore a live 3D demo in 30s — no login needed",
    primaryCta: "✨ Try a 3D Demo Home in 30s",
    secondaryCta: "Sign In with Zhihu & Upload Floorplan →",
  },
  ja: {
    badge: "看山ホーム · 知乎ハッカソン S3",
    headline: "この3D住まいプランと仏山工場直結見積が気に入りましたか？ログイン不要・30秒で3Dモデルルームを体験",
    primaryCta: "✨ 30秒で同スタイルの3Dモデルルームを体験",
    secondaryCta: "知乎ログインで間取りをアップロード →",
  },
};

export default async function SharePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const token = (await params).token;
  const sp = await searchParams;
  const id = resolveShareToken(token);
  const d = id ? await loadDesign(id) : null;
  if (!d || d.awaitingFloorplan) notFound();
  const lang = await resolveServerLang(sp.lang, d.lang ?? "zh-Hans");
  const copy = VIRAL_CTA_COPY[lang];

  return (
    <>
      <div
        className="no-print"
        data-testid="share-viral-banner"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          background: "linear-gradient(90deg, #EFF6FF 0%, #FFFFFF 55%, #F0FDF4 100%)",
          borderBottom: "1px solid #DBEAFE",
          padding: "10px 16px",
        }}
      >
        <div
          style={{
            maxWidth: "1120px",
            margin: "0 auto",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px 14px",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "3px 9px 3px 4px",
                borderRadius: "999px",
                background: "#DBEAFE",
                color: "#1D4ED8",
                fontSize: "11px",
                fontWeight: 700,
                whiteSpace: "nowrap",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolvePublicAssetUrl("/kanshan/brand-icon-128.png")}
                alt=""
                width={18}
                height={18}
                style={{ borderRadius: "5px", display: "block", flexShrink: 0 }}
              />
              {copy.badge}
            </span>
            <span style={{ fontSize: "13px", fontWeight: 600, color: "#0F172A", lineHeight: 1.4 }}>
              {copy.headline}
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
            <a
              href="/?demo=1"
              data-testid="share-viral-cta"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 14px",
                borderRadius: "999px",
                background: "#2563EB",
                color: "#FFFFFF",
                fontSize: "12.5px",
                fontWeight: 700,
                textDecoration: "none",
                boxShadow: "0 2px 8px rgba(37, 99, 235, 0.28)",
                whiteSpace: "nowrap",
              }}
            >
              {copy.primaryCta}
            </a>
            <a
              href="/login?next=/homes/new"
              data-testid="share-viral-new-home"
              style={{
                display: "inline-flex",
                alignItems: "center",
                padding: "6px 12px",
                borderRadius: "999px",
                border: "1px solid #CBD5E1",
                background: "#FFFFFF",
                color: "#1E293B",
                fontSize: "12px",
                fontWeight: 600,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              {copy.secondaryCta}
            </a>
          </div>
        </div>
      </div>
      <ExportView d={d} langParam={lang} mode="share" shareToken={token} />
    </>
  );
}
