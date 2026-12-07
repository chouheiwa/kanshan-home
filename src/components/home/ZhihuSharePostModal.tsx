"use client";

// Item #195: Zero-login-wall Zhihu Anti-Pitfall Review Post & Share Poster Modal.
// Bidirectional Zhihu Ecosystem Closed Loop:
//   (1) Zhihu high-upvote pitfalls -> (2) 3D engineering takeoff & audit -> (3) 1-click publishable Zhihu post + PNG poster.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fmtCurrencyAmount,
  generateZhihuSharePost,
  PUBLIC_EXPERIENCE_URL,
  type ZhihuPostMode,
} from "@/lib/home/zhihuSharePost";
import { renderZhihuSharePosterDataUrl } from "@/lib/home/zhihuSharePoster";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { FengshuiReport } from "@/lib/home/fengshui";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { PetAuditReport } from "@/lib/home/petHome";
import type { Budget, ComplianceIssue, Design, Floorplan, Lang } from "@/lib/home/types";

const MODAL_COPY = {
  title: {
    en: "Generate Zhihu Anti-Pitfall Review & Share Card",
    "zh-Hans": "一键生成知乎避坑复盘帖 / 晒家想法卡",
    "zh-Hant": "一鍵生成知乎避坑復盤帖 / 曬家想法卡",
    ja: "知乎リフォーム実録・シェアカード作成",
  },
  subtitle: {
    en: "100% deterministic metrics from your live 3D plan — no login required to preview, copy, or export PNG.",
    "zh-Hans": "100% 基于当前 3D 方案真实算量实时生成，无需登录即可预览、复制并导出高清晒家图。",
    "zh-Hant": "100% 基於目前 3D 方案真實算量實時生成，無需登入即可預覽、複製並匯出高清曬家圖。",
    ja: "現在の 3D プラン実測データから即時生成。ログイン不要でプレビュー・コピー・PNG書き出し可能。",
  },
  loopStep1: {
    en: "① Zhihu Verified Pitfalls In",
    "zh-Hans": "① 知乎高赞避坑入库",
    "zh-Hant": "① 知乎高讚避坑入庫",
    ja: "① 知乎の実体験を取込",
  },
  loopStep2: {
    en: "② 3D Engineering Takeoff",
    "zh-Hans": "② 3D 工程算量核验",
    "zh-Hant": "② 3D 工程算量核驗",
    ja: "② 3D エンジニア積算",
  },
  loopStep3: {
    en: "③ Publish Back to Zhihu",
    "zh-Hans": "③ 一键生成复盘帖反哺知乎社区",
    "zh-Hant": "③ 一鍵生成復盤帖反哺知乎社區",
    ja: "③ 知乎コミュニティへ還元",
  },
  tabArticle: {
    en: "Zhihu Article / Answer (Markdown)",
    "zh-Hans": "知乎长文 / 回答体",
    "zh-Hant": "知乎長文 / 回答體",
    ja: "知乎 長文・回答形式 (MD)",
  },
  tabPin: {
    en: "Zhihu Pin / Short Card",
    "zh-Hans": "知乎想法 / 晒家短帖体",
    "zh-Hant": "知乎想法 / 曬家短帖體",
    ja: "知乎 ピン / 短文シェア",
  },
  articleHint: {
    en: "Structured Markdown — paste directly into Zhihu Answer or Column editor.",
    "zh-Hans": "Markdown 结构化干货，可直接粘贴到知乎回答或专栏编辑器完美渲染",
    "zh-Hant": "Markdown 結構化乾貨，可直接貼上至知乎回答或專欄編輯器完美渲染",
    ja: "構造化 Markdown 形式。知乎の回答・コラムエディタにそのまま貼り付け可能",
  },
  pinHint: {
    en: "Conversational 220–360 char post with hashtags — ready for Zhihu Pin.",
    "zh-Hans": "220–360 字精炼口语化晒家体（含话题标签），一键粘贴直发知乎想法",
    "zh-Hant": "220–360 字精煉口語化曬家體（含話題標籤），一鍵貼上直發知乎想法",
    ja: "ハッシュタグ付きの簡潔な体験共有文。知乎ピンにすぐ投稿可能",
  },
  charCount: {
    en: "{n} chars",
    "zh-Hans": "共 {n} 字",
    "zh-Hant": "共 {n} 字",
    ja: "{n} 文字",
  },
  resetDraft: {
    en: "Reset to engine data",
    "zh-Hans": "重置原稿",
    "zh-Hant": "重設原稿",
    ja: "原文に戻す",
  },
  posterTitle: {
    en: "High-Res Zhihu Share Poster (PNG)",
    "zh-Hans": "高清晒家对比分享图（PNG 实时预览）",
    "zh-Hant": "高清曬家對比分享圖（PNG 實時預覽）",
    ja: "高解像度シェアポスター（PNG プレビュー）",
  },
  posterLive3d: {
    en: "Real 3D WebGL Capture",
    "zh-Hans": "真实 3D 渲染实拍",
    "zh-Hant": "真實 3D 渲染實拍",
    ja: "3D 実景キャプチャ",
  },
  posterVector: {
    en: "Vector Blueprint Card",
    "zh-Hans": "高清矢量户型图",
    "zh-Hant": "高清矢量戶型圖",
    ja: "ベクター間取り図",
  },
  refreshShot: {
    en: "Refresh 3D View",
    "zh-Hans": "刷新 3D 截图",
    "zh-Hant": "重新擷取 3D",
    ja: "3D視点を再取得",
  },
  generatingPoster: {
    en: "Rendering 1080×1620 PNG card…",
    "zh-Hans": "正在渲染 1080×1620 高清晒家图…",
    "zh-Hant": "正在渲染 1080×1620 高清曬家圖…",
    ja: "1080×1620 高解像度ポスターを生成中…",
  },
  copyArticleBtn: {
    en: "Copy Zhihu Article",
    "zh-Hans": "一键复制知乎长文",
    "zh-Hant": "一鍵複製知乎長文",
    ja: "知乎長文をコピー",
  },
  copyPinBtn: {
    en: "Copy Zhihu Pin",
    "zh-Hans": "一键复制知乎想法",
    "zh-Hant": "一鍵複製知乎想法",
    ja: "知乎ピン短文をコピー",
  },
  copiedState: {
    en: "✓ Copied — ready to paste into Zhihu",
    "zh-Hans": "✓ 已复制到剪贴板，可直接粘贴至知乎",
    "zh-Hant": "✓ 已複製到剪貼簿，可直接貼上至知乎",
    ja: "✓ コピー完了 — 知乎にそのまま貼付可能",
  },
  downloadPngBtn: {
    en: "Download Share Poster (PNG)",
    "zh-Hans": "下载高清晒家图 PNG",
    "zh-Hant": "下載高清曬家圖 PNG",
    ja: "高画質ポスターを保存 (PNG)",
  },
  downloadedState: {
    en: "✓ PNG Saved",
    "zh-Hans": "✓ 晒家图已下载",
    "zh-Hant": "✓ 曬家圖已下載",
    ja: "✓ PNG を保存しました",
  },
  openZhihuPinBtn: {
    en: "Post on Zhihu Pin ↗",
    "zh-Hans": "前往知乎发布想法 ↗",
    "zh-Hant": "前往知乎發佈想法 ↗",
    ja: "知乎でピンを投稿 ↗",
  },
  openZhihuArticleBtn: {
    en: "Publish on Zhihu ↗",
    "zh-Hans": "前往知乎发布回答/专栏 ↗",
    "zh-Hant": "前往知乎發佈回答/專欄 ↗",
    ja: "知乎で回答・記事を投稿 ↗",
  },
  close: {
    en: "Close",
    "zh-Hans": "关闭",
    "zh-Hant": "關閉",
    ja: "閉じる",
  },
  kpiArea: { en: "Area", "zh-Hans": "套内面积", "zh-Hant": "套內面積", ja: "面積" },
  kpiTotal: { en: "4-Stage Total", "zh-Hans": "四阶段总预算", "zh-Hant": "四階段總預算", ja: "4段階総額" },
  kpiSave: { en: "Foshan Direct", "zh-Hans": "佛山直采约省", "zh-Hant": "佛山直採約慳", ja: "仏山直採節約" },
  kpiChecks: { en: "Checks", "zh-Hans": "工程避坑项", "zh-Hant": "工程避坑項", ja: "検証項目" },
} satisfies Record<string, Record<Lang, string>>;

export type ZhihuSharePostModalProps = {
  open: boolean;
  onClose: () => void;
  design: Design;
  floorplan: Floorplan;
  lang: Lang;
  homeName?: string;
  budget?: Budget;
  compliance?: ComplianceIssue[];
  electrical?: ElectricalPlan | null;
  heating?: HeatingPlan | null;
  fengshui?: FengshuiReport | null;
  petAudit?: PetAuditReport | null;
  shareUrl?: string;
  initialSnapshotDataUrl?: string | null;
  onCaptureSnapshot?: () => string | null;
  onNotify?: (message: string) => void;
};

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ZhihuSharePostModal({
  open,
  onClose,
  design,
  floorplan,
  lang,
  homeName,
  budget,
  compliance,
  electrical,
  heating,
  fengshui,
  petAudit,
  shareUrl,
  initialSnapshotDataUrl,
  onCaptureSnapshot,
  onNotify,
}: ZhihuSharePostModalProps) {
  const [mode, setMode] = useState<ZhihuPostMode>("article");
  const [customArticle, setCustomArticle] = useState<string | null>(null);
  const [customPin, setCustomPin] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<ZhihuPostMode | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(initialSnapshotDataUrl ?? null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [posterLoading, setPosterLoading] = useState(false);

  // Sync latest snapshot whenever modal opens
  useEffect(() => {
    if (!open) return;
    setCopiedMode(null);
    setDownloaded(false);
    setCustomArticle(null);
    setCustomPin(null);
    if (initialSnapshotDataUrl) {
      setSnapshotUrl(initialSnapshotDataUrl);
    } else if (onCaptureSnapshot) {
      setSnapshotUrl(onCaptureSnapshot());
    } else {
      setSnapshotUrl(null);
    }
  }, [open, initialSnapshotDataUrl, onCaptureSnapshot]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const bundle = useMemo(() => {
    if (!open) return null;
    return generateZhihuSharePost({
      design,
      floorplan,
      lang,
      homeName,
      budget,
      compliance,
      electrical,
      heating,
      fengshui,
      petAudit,
      shareUrl: shareUrl || PUBLIC_EXPERIENCE_URL,
    });
  }, [open, design, floorplan, lang, homeName, budget, compliance, electrical, heating, fengshui, petAudit, shareUrl]);

  // Render Canvas 2D poster asynchronously whenever modal is open & metrics/snapshot change
  useEffect(() => {
    if (!open || !bundle) return;
    let cancelled = false;
    setPosterLoading(true);
    renderZhihuSharePosterDataUrl({
      metrics: bundle.metrics,
      floorplan,
      placements: design.placements,
      lang,
      snapshotDataUrl: snapshotUrl,
    })
      .then((url) => {
        if (!cancelled) {
          setPosterUrl(url || null);
          setPosterLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPosterLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, bundle, floorplan, design.placements, lang, snapshotUrl]);

  const activeText = useMemo(() => {
    if (!bundle) return "";
    if (mode === "article") return customArticle ?? bundle.article.markdown;
    return customPin ?? bundle.pin.text;
  }, [bundle, mode, customArticle, customPin]);

  const isEdited = mode === "article" ? customArticle !== null : customPin !== null;

  const handleCopy = useCallback(async () => {
    if (!activeText) return;
    const ok = await copyTextSafe(activeText);
    if (ok) {
      setCopiedMode(mode);
      onNotify?.(MODAL_COPY.copiedState[lang]);
      window.setTimeout(() => setCopiedMode((prev) => (prev === mode ? null : prev)), 2800);
    }
  }, [activeText, mode, lang, onNotify]);

  const handleDownloadPoster = useCallback(() => {
    if (!posterUrl || !bundle) return;
    const a = document.createElement("a");
    a.href = posterUrl;
    a.download = `kanshan-zhihu-share-${bundle.metrics.areaSqm}sqm-${bundle.metrics.marketCode.toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setDownloaded(true);
    onNotify?.(MODAL_COPY.downloadedState[lang]);
    window.setTimeout(() => setDownloaded(false), 2600);
  }, [posterUrl, bundle, lang, onNotify]);

  const handleRefresh3D = useCallback(() => {
    if (!onCaptureSnapshot) return;
    const next = onCaptureSnapshot();
    if (next) setSnapshotUrl(next);
  }, [onCaptureSnapshot]);

  if (!open || !bundle) return null;

  const { metrics } = bundle;
  const zhihuPublishUrl = mode === "pin" ? "https://www.zhihu.com/pin" : "https://www.zhihu.com/";

  return (
    <div
      className="zsp-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zsp-modal-title"
      data-testid="zhihu-share-post-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="zsp-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <header className="zsp-header">
          <div className="zsp-header-copy">
            <div className="zsp-eyebrow-row">
              <span className="zsp-zhihu-badge">知乎生态双向闭环</span>
              <span className="zsp-free-pill">
                {lang === "en" ? "Free · No Login Required" : lang === "ja" ? "無料・ログイン不要" : lang === "zh-Hant" ? "免登入立即可用" : "免登录立即可用"}
              </span>
            </div>
            <h2 id="zsp-modal-title" className="zsp-title">
              {MODAL_COPY.title[lang]}
            </h2>
            <p className="zsp-subtitle">{MODAL_COPY.subtitle[lang]}</p>
          </div>
          <button
            type="button"
            className="zsp-close-btn"
            aria-label={MODAL_COPY.close[lang]}
            data-testid="zsp-close-btn"
            onClick={onClose}
          >
            ✕
          </button>
        </header>

        {/* 3-Step Zhihu Bidirectional Loop Strip */}
        <div className="zsp-loop-strip" data-testid="zsp-loop-strip">
          <span className="zsp-loop-step">{MODAL_COPY.loopStep1[lang]}</span>
          <span className="zsp-loop-arrow" aria-hidden="true">→</span>
          <span className="zsp-loop-step">{MODAL_COPY.loopStep2[lang]}</span>
          <span className="zsp-loop-arrow" aria-hidden="true">→</span>
          <span className="zsp-loop-step is-active">{MODAL_COPY.loopStep3[lang]}</span>
        </div>

        {/* Real-Data KPI Strip */}
        <div className="zsp-kpi-strip">
          <div className="zsp-kpi">
            <span>{MODAL_COPY.kpiArea[lang]}</span>
            <b>{metrics.areaSqm}㎡</b>
          </div>
          <div className="zsp-kpi">
            <span>{MODAL_COPY.kpiTotal[lang]}</span>
            <b>{fmtCurrencyAmount(metrics.currency, metrics.wholeHomeTotalLocal)}</b>
          </div>
          <div className="zsp-kpi is-blue">
            <span>{MODAL_COPY.kpiSave[lang]}</span>
            <b>~{metrics.savingPct}% ({fmtCurrencyAmount(metrics.currency, metrics.savingLocal)})</b>
          </div>
          <div className="zsp-kpi is-green">
            <span>{MODAL_COPY.kpiChecks[lang]}</span>
            <b>{metrics.pitfallCount} {lang === "en" ? "verified" : lang === "ja" ? "件" : "项核验"}</b>
          </div>
        </div>

        {/* Main 2-Column Body */}
        <div className="zsp-body">
          {/* Left Column: Mode Switch + Editable Draft */}
          <div className="zsp-draft-col">
            <div className="zsp-mode-tabs" role="tablist" aria-label={MODAL_COPY.title[lang]}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "article"}
                className={`zsp-mode-tab${mode === "article" ? " is-active" : ""}`}
                data-testid="zsp-tab-article"
                onClick={() => setMode("article")}
              >
                📝 {MODAL_COPY.tabArticle[lang]}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "pin"}
                className={`zsp-mode-tab${mode === "pin" ? " is-active" : ""}`}
                data-testid="zsp-tab-pin"
                onClick={() => setMode("pin")}
              >
                💡 {MODAL_COPY.tabPin[lang]}
              </button>
            </div>

            <div className="zsp-draft-meta">
              <span className="zsp-hint">
                {mode === "article" ? MODAL_COPY.articleHint[lang] : MODAL_COPY.pinHint[lang]}
              </span>
              <span className="zsp-meta-right">
                <span className="zsp-char-count" data-testid="zsp-char-count">
                  {MODAL_COPY.charCount[lang].replace("{n}", String(activeText.length))}
                </span>
                {isEdited && (
                  <button
                    type="button"
                    className="zsp-reset-btn"
                    onClick={() => {
                      if (mode === "article") setCustomArticle(null);
                      else setCustomPin(null);
                    }}
                  >
                    {MODAL_COPY.resetDraft[lang]}
                  </button>
                )}
              </span>
            </div>

            <textarea
              className={`zsp-textarea${mode === "pin" ? " is-pin" : ""}`}
              value={activeText}
              data-testid="zsp-draft-textarea"
              aria-label={mode === "article" ? MODAL_COPY.tabArticle[lang] : MODAL_COPY.tabPin[lang]}
              onChange={(e) => {
                if (mode === "article") setCustomArticle(e.target.value);
                else setCustomPin(e.target.value);
              }}
            />

            <div className="zsp-tag-row">
              {(mode === "article" ? bundle.article.tags : bundle.pin.tags).map((tag) => (
                <span key={tag} className="zsp-tag">
                  {tag}
                </span>
              ))}
            </div>
          </div>

          {/* Right Column: Live Canvas 2D Poster Preview */}
          <div className="zsp-poster-col">
            <div className="zsp-poster-head">
              <div>
                <div className="zsp-poster-title">{MODAL_COPY.posterTitle[lang]}</div>
                <div className="zsp-poster-sub">
                  <span className="zsp-source-dot" data-live={snapshotUrl ? "true" : "false"} />
                  {snapshotUrl ? MODAL_COPY.posterLive3d[lang] : MODAL_COPY.posterVector[lang]} · 1080×1620
                </div>
              </div>
              {onCaptureSnapshot && (
                <button
                  type="button"
                  className="zsp-refresh-btn"
                  data-testid="zsp-refresh-3d-btn"
                  onClick={handleRefresh3D}
                >
                  ↻ {MODAL_COPY.refreshShot[lang]}
                </button>
              )}
            </div>

            <div className="zsp-poster-stage">
              {posterUrl ? (
                <img
                  src={posterUrl}
                  alt={MODAL_COPY.posterTitle[lang]}
                  className="zsp-poster-img"
                  data-testid="zsp-poster-preview-img"
                />
              ) : (
                <div className="zsp-poster-loading">
                  {posterLoading ? MODAL_COPY.generatingPoster[lang] : MODAL_COPY.posterTitle[lang]}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer with 3 Primary Action Buttons */}
        <footer className="zsp-footer">
          <button
            type="button"
            className={`zsp-btn zsp-btn-primary${copiedMode === mode ? " is-copied" : ""}`}
            data-testid="zsp-copy-btn"
            onClick={() => void handleCopy()}
          >
            {copiedMode === mode
              ? MODAL_COPY.copiedState[lang]
              : mode === "article"
                ? `📋 ${MODAL_COPY.copyArticleBtn[lang]}`
                : `📋 ${MODAL_COPY.copyPinBtn[lang]}`}
          </button>

          <button
            type="button"
            className="zsp-btn zsp-btn-secondary"
            disabled={!posterUrl}
            data-testid="zsp-download-png-btn"
            onClick={handleDownloadPoster}
          >
            {downloaded ? MODAL_COPY.downloadedState[lang] : `🖼 ${MODAL_COPY.downloadPngBtn[lang]}`}
          </button>

          <a
            href={zhihuPublishUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="zsp-btn zsp-btn-zhihu-link"
            data-testid="zsp-open-zhihu-link"
          >
            {mode === "pin" ? MODAL_COPY.openZhihuPinBtn[lang] : MODAL_COPY.openZhihuArticleBtn[lang]}
          </a>
        </footer>
      </div>
    </div>
  );
}

/**
 * Reusable Entry Card (used inside Delivery & Export center / ExportView.tsx and Studio Delivery panel).
 * Zero login wall — guests & logged-in users can immediately open the modal.
 */
export function ZhihuSharePostEntryCard({
  design,
  floorplan,
  lang,
  homeName,
  budget,
  compliance,
  electrical,
  heating,
  shareUrl,
  variant = "banner",
  testId = "export-zhihu-share-card",
}: {
  design: Design;
  floorplan: Floorplan;
  lang: Lang;
  homeName?: string;
  budget?: Budget;
  compliance?: ComplianceIssue[];
  electrical?: ElectricalPlan | null;
  heating?: HeatingPlan | null;
  shareUrl?: string;
  variant?: "banner" | "compact";
  testId?: string;
}) {
  const [open, setOpen] = useState(false);

  const label = {
    en: "Zhihu Renovation Review Post & Share Poster",
    "zh-Hans": "知乎晒家复盘帖 & 高清对比分享图",
    "zh-Hant": "知乎曬家復盤帖 & 高清對比分享圖",
    ja: "知乎リフォーム実録＆シェアポスター",
  }[lang];

  const desc = {
    en: "Turn your real 3D takeoff, 4-stage budget, and engineering anti-pitfall checks into a ready-to-post Zhihu Article / Pin + PNG card (no login needed).",
    "zh-Hans": "一键将真实 3D 算量、四阶段总账、水电/定制柜零堵门避坑核验与佛山直采省钱对账，转为可直接发布的知乎长文/想法 + 高清晒家图（免登录立即可用）。",
    "zh-Hant": "一鍵將真實 3D 算量、四階段總賬、水電/訂造櫃避坑核驗與佛山直採對賬，轉為可直接發佈的知乎長文/想法 + 高清曬家圖（免登入立即可用）。",
    ja: "実測 3D 積算・4段階予算・設備検証と仏山直採比較をワンクリックで知乎投稿文＋高画質PNGカードに変換（ログイン不要）。",
  }[lang];

  const cta = {
    en: "✨ Generate Zhihu Post & PNG",
    "zh-Hans": "✨ 一键生成知乎复盘帖",
    "zh-Hant": "✨ 一鍵生成知乎復盤帖",
    ja: "✨ 知乎レビュー・PNGを生成",
  }[lang];

  return (
    <>
      <div
        className={`zsp-entry-card${variant === "compact" ? " is-compact" : ""} no-print`}
        data-testid={testId}
      >
        <div className="zsp-entry-copy">
          <div className="zsp-entry-eyebrow">
            <span className="zsp-zhihu-badge">知乎生态双向闭环</span>
            <span className="zsp-entry-meta">
              {lang === "en" ? "Article · Pin · 1080×1620 PNG" : "知乎长文 · 晒家想法 · 高清分享图"}
            </span>
          </div>
          <h3 className="zsp-entry-title">{label}</h3>
          <p className="zsp-entry-desc">{desc}</p>
        </div>
        <button
          type="button"
          className="zsp-entry-btn"
          data-testid={`${testId}-btn`}
          onClick={() => setOpen(true)}
        >
          {cta}
        </button>
      </div>

      <ZhihuSharePostModal
        open={open}
        onClose={() => setOpen(false)}
        design={design}
        floorplan={floorplan}
        lang={lang}
        homeName={homeName}
        budget={budget}
        compliance={compliance}
        electrical={electrical}
        heating={heating}
        shareUrl={shareUrl}
      />
    </>
  );
}
