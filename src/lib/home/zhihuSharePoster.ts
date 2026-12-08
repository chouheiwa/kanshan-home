// Item #195: Pure client-side Canvas 2D high-res Zhihu Share Poster generator (1080×1620).
// Embeds the live WebGL 3D scene screenshot when available, or gracefully renders a crisp
// architectural vector floorplan fallback using the real room polygons — zero blank/black frames.

import { fmtCurrencyAmount, type ZhihuSharePostMetrics } from "./zhihuSharePost";
import { resolvePublicAssetUrl } from "./assetUrl";
import type { Floorplan, Lang, Placement } from "./types";

const POSTER_W = 1080;
const POSTER_H = 1620;
const OFFICIAL_BRAND_ICON_URL = "/kanshan/brand-icon-128.png";
const FALLBACK_BRAND_ICON_URL = "/icon.png";

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", Arial, sans-serif';

const POSTER_COPY = {
  brand: {
    en: "Kanshan Home",
    "zh-Hans": "看山家装",
    "zh-Hant": "看山家裝",
    ja: "看山ホーム",
  },
  hackathonBadge: {
    en: "Zhihu Hackathon S3 · AI 3D Verified Ledger",
    "zh-Hans": "知乎黑客松 S3 · AI 3D 实测复盘",
    "zh-Hant": "知乎黑客松 S3 · AI 3D 實測復盤",
    ja: "知乎ハッカソン S3 · AI 3D 実測レビュー",
  },
  live3dTag: {
    en: "Live 3D Scene · True-Scale Takeoff",
    "zh-Hans": "3D 实景直出 · 真实毫米级算量",
    "zh-Hant": "3D 實景直出 · 真實毫米級算量",
    ja: "3D 実景キャプチャ · 実寸法積算",
  },
  blueprintTag: {
    en: "Architectural Blueprint · True-Scale Layout",
    "zh-Hans": "真实户型向量图 · 四阶段确定性算量",
    "zh-Hant": "真實戶型向量圖 · 四階段確定性算量",
    ja: "実測間取り図 · 4段階確定積算",
  },
  kpiArea: {
    en: "Floor Area",
    "zh-Hans": "套内面积",
    "zh-Hant": "套內面積",
    ja: "延床面積",
  },
  kpiTotal: {
    en: "4-Stage Budget",
    "zh-Hans": "四阶段总预算",
    "zh-Hant": "四階段總預算",
    ja: "4段階総予算",
  },
  kpiSave: {
    en: "Foshan Direct",
    "zh-Hans": "佛山直采预计省",
    "zh-Hant": "佛山直採預計慳",
    ja: "仏山直採の節約",
  },
  kpiChecks: {
    en: "Pitfalls Checked",
    "zh-Hans": "工程避坑核验",
    "zh-Hant": "工程避坑核驗",
    ja: "リスク事前検証",
  },
  savePrefix: {
    en: "Save ~",
    "zh-Hans": "约省 ",
    "zh-Hant": "約慳 ",
    ja: "約 ",
  },
  saveSuffix: {
    en: "%",
    "zh-Hans": "%",
    "zh-Hant": "%",
    ja: "% 節約",
  },
  checksUnit: {
    en: " verified",
    "zh-Hans": " 项已核验",
    "zh-Hant": " 項已核驗",
    ja: " 件検証済",
  },
  fourStageHeading: {
    en: "4-Stage Renovation Budget Breakdown",
    "zh-Hans": "四阶段全屋落地总账（毛坯 → 硬装 → 软装 → 家具入场）",
    "zh-Hant": "四階段全屋落地總賬（毛坯 → 硬裝 → 軟裝 → 傢俬入場）",
    ja: "4段階リフォーム総予算（スケルトン → 内装 → 軟装 → 家具搬入）",
  },
  checksHeading: {
    en: "Top 3 Verified Anti-Pitfall Engineering Checks",
    "zh-Hans": "Top 3 真实工程避坑核验清单",
    "zh-Hant": "Top 3 真實工程避坑核驗清單",
    ja: "Top 3 エンジニアリング事前検証チェック",
  },
  footerTagline: {
    en: "AI understands decisions; deterministic code verifies every millimeter & every dollar",
    "zh-Hans": "用 AI 理解决策，用确定性代码算清每一毫米与每一分钱",
    "zh-Hant": "用 AI 理解決策，用確定性代碼算清每一毫米與每一分錢",
    ja: "AIで意思決定を支援し、確定コードで1mm・1円まで正確に積算",
  },
} satisfies Record<string, Record<Lang, string>>;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitTextSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines - 1) {
        const rest = chars.slice(i).join("");
        lines.push(fitTextSingleLine(ctx, rest, maxWidth));
        return lines;
      }
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src || typeof Image === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (img.naturalWidth > 32 && img.naturalHeight > 32) resolve(img);
      else resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const ROOM_FILL_PALETTE: Record<string, string> = {
  living: "#E8F1FF",
  bedroom: "#EFF6FF",
  kitchen: "#FEF3C7",
  bathroom: "#E0F2FE",
  balcony: "#ECFDF5",
  other: "#F1F5F9",
};

function drawArchitecturalFallbackHero(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fp: Floorplan,
  placements: Placement[],
  lang: Lang,
) {
  // Subtle blueprint gradient background
  const bg = ctx.createLinearGradient(x, y, x + w, y + h);
  bg.addColorStop(0, "#F8FAFF");
  bg.addColorStop(1, "#EBF3FF");
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Architectural drafting grid
  ctx.strokeStyle = "rgba(0, 102, 255, 0.06)";
  ctx.lineWidth = 1;
  for (let gx = x + 32; gx < x + w; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + 32; gy < y + h; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  const allPts = fp.rooms.flatMap((r) => r.polygon);
  if (allPts.length < 3) return;

  const minX = Math.min(...allPts.map((p) => p.x));
  const maxX = Math.max(...allPts.map((p) => p.x));
  const minZ = Math.min(...allPts.map((p) => p.z));
  const maxZ = Math.max(...allPts.map((p) => p.z));
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);

  const padX = 72;
  const padTop = 44;
  const padBottom = 84;
  const scale = Math.min((w - padX * 2) / spanX, (h - padTop - padBottom) / spanZ);
  const drawW = spanX * scale;
  const drawH = spanZ * scale;
  const offX = x + (w - drawW) / 2 - minX * scale;
  const offY = y + padTop + (h - padTop - padBottom - drawH) / 2 - minZ * scale;

  const tx = (px: number) => offX + px * scale;
  const ty = (pz: number) => offY + pz * scale;

  // Draw rooms
  for (const room of fp.rooms) {
    if (room.polygon.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(tx(room.polygon[0].x), ty(room.polygon[0].z));
    for (let i = 1; i < room.polygon.length; i++) {
      ctx.lineTo(tx(room.polygon[i].x), ty(room.polygon[i].z));
    }
    ctx.closePath();
    ctx.fillStyle = ROOM_FILL_PALETTE[room.kind] ?? "#F1F5F9";
    ctx.fill();
    ctx.strokeStyle = "#1E3A8A";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Draw furniture footprints as refined blueprint dots/blocks
  for (const pl of placements.slice(0, 45)) {
    const cx = tx(pl.x);
    const cz = ty(pl.z);
    ctx.fillStyle = "rgba(0, 102, 255, 0.22)";
    drawRoundedRect(ctx, cx - 10, cz - 7, 20, 14, 4);
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 102, 255, 0.55)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Room labels
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const room of fp.rooms) {
    if (room.polygon.length < 3) continue;
    const cx = room.polygon.reduce((s, p) => s + p.x, 0) / room.polygon.length;
    const cz = room.polygon.reduce((s, p) => s + p.z, 0) / room.polygon.length;
    const rx = tx(cx);
    const ry = ty(cz);

    const label = room.name[lang] || room.name["zh-Hans"];
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.fillStyle = "#0F172A";
    ctx.fillText(fitTextSingleLine(ctx, label, 130), rx, ry - 9);
    ctx.font = `500 14px ${FONT_SANS}`;
    ctx.fillStyle = "#475569";
    ctx.fillText(`${Math.round(room.area)}㎡`, rx, ry + 11);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

export type RenderZhihuPosterInput = {
  metrics: ZhihuSharePostMetrics;
  floorplan: Floorplan;
  placements: Placement[];
  lang: Lang;
  snapshotDataUrl?: string | null;
};

function drawLiuKanshanFallbackIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.27));
  const bg = ctx.createLinearGradient(x, y, x + size, y + size);
  bg.addColorStop(0, "#0066FF");
  bg.addColorStop(1, "#003EB3");
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  const cx = x + size * 0.5;
  const cy = y + size * 0.57;

  // Minimalist cute Liu Kanshan arctic fox silhouette (ears + rounded face + eyes + nose)
  ctx.fillStyle = "#FFFFFF";
  // Left pointed fox ear
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.24, cy - size * 0.08);
  ctx.lineTo(cx - size * 0.19, cy - size * 0.36);
  ctx.lineTo(cx - size * 0.04, cy - size * 0.16);
  ctx.closePath();
  ctx.fill();

  // Right pointed fox ear
  ctx.beginPath();
  ctx.moveTo(cx + size * 0.24, cy - size * 0.08);
  ctx.lineTo(cx + size * 0.19, cy - size * 0.36);
  ctx.lineTo(cx + size * 0.04, cy - size * 0.16);
  ctx.closePath();
  ctx.fill();

  // Soft white arctic fox head & muzzle
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.27, size * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle light-blue AR visor tint across eyes
  drawRoundedRect(ctx, cx - size * 0.19, cy - size * 0.09, size * 0.38, size * 0.11, size * 0.05);
  ctx.fillStyle = "rgba(125, 211, 252, 0.72)";
  ctx.fill();

  // Two crisp dark eyes
  ctx.fillStyle = "#0F172A";
  ctx.beginPath();
  ctx.arc(cx - size * 0.09, cy - size * 0.035, size * 0.028, 0, Math.PI * 2);
  ctx.arc(cx + size * 0.09, cy - size * 0.035, size * 0.028, 0, Math.PI * 2);
  ctx.fill();

  // Signature round dark arctic fox nose
  ctx.beginPath();
  ctx.ellipse(cx, cy + size * 0.075, size * 0.065, size * 0.048, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Renders a crisp 1080×1620 vertical Zhihu Share Poster PNG data URL entirely on Canvas 2D.
 */
export async function renderZhihuSharePosterDataUrl(
  input: RenderZhihuPosterInput,
): Promise<string> {
  if (typeof document === "undefined") return "";
  const { metrics: m, floorplan, placements, lang, snapshotDataUrl } = input;

  // Load live 3D screenshot + official Kanshan Home / Liu Kanshan brand icon concurrently
  const [heroImg, primaryBrandImg] = await Promise.all([
    snapshotDataUrl ? loadImage(snapshotDataUrl) : Promise.resolve(null),
    loadImage(resolvePublicAssetUrl(OFFICIAL_BRAND_ICON_URL)),
  ]);
  const brandImg = primaryBrandImg ?? (await loadImage(FALLBACK_BRAND_ICON_URL));

  const canvas = document.createElement("canvas");
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  // 1. Clean Zhihu Blue-White canvas backdrop
  const outerGrad = ctx.createLinearGradient(0, 0, 0, POSTER_H);
  outerGrad.addColorStop(0, "#EEF5FF");
  outerGrad.addColorStop(0.45, "#F6F9FE");
  outerGrad.addColorStop(1, "#EDF3FC");
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // Subtle decorative Zhihu-blue ambient glow top-right
  const glow = ctx.createRadialGradient(POSTER_W - 120, 80, 20, POSTER_W - 120, 80, 420);
  glow.addColorStop(0, "rgba(0, 102, 255, 0.12)");
  glow.addColorStop(1, "rgba(0, 102, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, POSTER_W, 560);

  // 2. Main elevated white card
  const cardX = 40;
  const cardY = 38;
  const cardW = POSTER_W - 80;
  const cardH = POSTER_H - 76;

  ctx.save();
  ctx.shadowColor = "rgba(15, 23, 42, 0.08)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.strokeStyle = "rgba(0, 102, 255, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const innerX = cardX + 44;
  const innerW = cardW - 88;
  let cursorY = cardY + 44;

  // 3. Top Brand Bar: Official Kanshan Home / Liu Kanshan Brand Icon + Zhihu Hackathon S3 badge
  const iconSize = 52;
  if (brandImg) {
    ctx.save();
    drawRoundedRect(ctx, innerX, cursorY - 2, iconSize, iconSize, 14);
    ctx.clip();
    ctx.drawImage(brandImg, innerX, cursorY - 2, iconSize, iconSize);
    ctx.restore();
    drawRoundedRect(ctx, innerX, cursorY - 2, iconSize, iconSize, 14);
    ctx.strokeStyle = "rgba(0, 102, 255, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else {
    drawLiuKanshanFallbackIcon(ctx, innerX, cursorY - 2, iconSize);
  }

  ctx.fillStyle = "#0F172A";
  ctx.font = `700 28px ${FONT_SANS}`;
  ctx.fillText(POSTER_COPY.brand[lang], innerX + 66, cursorY + 34);

  // Right Hackathon S3 Pill
  const badgeText = POSTER_COPY.hackathonBadge[lang];
  ctx.font = `600 19px ${FONT_SANS}`;
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = Math.min(480, badgeTextW + 34);
  const badgeX = innerX + innerW - badgeW;
  drawRoundedRect(ctx, badgeX, cursorY + 6, badgeW, 38, 19);
  ctx.fillStyle = "#EBF3FF";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 102, 255, 0.25)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#0052CC";
  ctx.textAlign = "center";
  ctx.fillText(fitTextSingleLine(ctx, badgeText, badgeW - 24), badgeX + badgeW / 2, cursorY + 31);
  ctx.textAlign = "left";

  cursorY += 72;

  // 4. Hero 3D Visual Frame (912 × 548)
  const heroH = 548;
  const img = heroImg;

  ctx.save();
  drawRoundedRect(ctx, innerX, cursorY, innerW, heroH, 22);
  ctx.clip();

  if (img) {
    // Cover-crop the live 3D screenshot cleanly
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio = innerW / heroH;
    let drawW = innerW;
    let drawH = heroH;
    let dx = innerX;
    let dy = cursorY;
    if (imgRatio > boxRatio) {
      drawH = heroH;
      drawW = heroH * imgRatio;
      dx = innerX - (drawW - innerW) / 2;
    } else {
      drawW = innerW;
      drawH = innerW / imgRatio;
      dy = cursorY - (drawH - heroH) / 2;
    }
    ctx.drawImage(img, dx, dy, drawW, drawH);
  } else {
    drawArchitecturalFallbackHero(ctx, innerX, cursorY, innerW, heroH, floorplan, placements, lang);
  }

  // Bottom translucent legibility scrim + caption bar
  const scrim = ctx.createLinearGradient(0, cursorY + heroH - 128, 0, cursorY + heroH);
  scrim.addColorStop(0, "rgba(15, 23, 42, 0)");
  scrim.addColorStop(1, "rgba(15, 23, 42, 0.72)");
  ctx.fillStyle = scrim;
  ctx.fillRect(innerX, cursorY + heroH - 128, innerW, 128);

  // Top-left floating tag inside hero
  const tagTxt = img ? POSTER_COPY.live3dTag[lang] : POSTER_COPY.blueprintTag[lang];
  ctx.font = `600 17px ${FONT_SANS}`;
  const tagW = ctx.measureText(tagTxt).width + 28;
  drawRoundedRect(ctx, innerX + 20, cursorY + 20, tagW, 34, 17);
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText(tagTxt, innerX + 34, cursorY + 43);

  // Hero bottom title + room composition
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 28px ${FONT_SANS}`;
  ctx.fillText(fitTextSingleLine(ctx, m.planTitle, innerW - 48), innerX + 24, cursorY + heroH - 52);
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.font = `500 19px ${FONT_SANS}`;
  const subMeta = `${m.marketName} · ${m.areaSqm}㎡ · ${m.roomComposition} · ${m.standardShortLabel}`;
  ctx.fillText(fitTextSingleLine(ctx, subMeta, innerW - 48), innerX + 24, cursorY + heroH - 22);
  ctx.restore();

  // Subtle hero border
  drawRoundedRect(ctx, innerX, cursorY, innerW, heroH, 22);
  ctx.strokeStyle = "rgba(15, 23, 42, 0.08)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  cursorY += heroH + 30;

  // 5. 4-Column KPI Strip
  const kpiGap = 16;
  const kpiW = (innerW - kpiGap * 3) / 4;
  const kpiH = 124;
  const kpis = [
    {
      label: POSTER_COPY.kpiArea[lang],
      value: `${m.areaSqm}㎡`,
      sub: `${m.roomCount} ${lang === "en" ? "zones" : lang === "ja" ? "区画" : "空间"}`,
      accent: "#0F172A",
      bg: "#F8FAFC",
      border: "#E2E8F0",
    },
    {
      label: POSTER_COPY.kpiTotal[lang],
      value: fmtCurrencyAmount(m.currency, m.wholeHomeTotalLocal),
      sub: m.currency,
      accent: "#0F172A",
      bg: "#F8FAFC",
      border: "#E2E8F0",
    },
    {
      label: POSTER_COPY.kpiSave[lang],
      value: `${POSTER_COPY.savePrefix[lang]}${m.savingPct}${POSTER_COPY.saveSuffix[lang]}`,
      sub: fmtCurrencyAmount(m.currency, m.savingLocal),
      accent: "#0066FF",
      bg: "#EEF5FF",
      border: "#BFDBFE",
    },
    {
      label: POSTER_COPY.kpiChecks[lang],
      value: `${m.pitfallCount}${POSTER_COPY.checksUnit[lang]}`,
      sub: `${m.circuitCount} ${lang === "en" ? "circuits" : lang === "ja" ? "回路" : "路强弱电"}`,
      accent: "#059669",
      bg: "#ECFDF5",
      border: "#A7F3D0",
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = innerX + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, kx, cursorY, kpiW, kpiH, 16);
    ctx.fillStyle = k.bg;
    ctx.fill();
    ctx.strokeStyle = k.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#64748B";
    ctx.font = `600 16px ${FONT_SANS}`;
    ctx.fillText(fitTextSingleLine(ctx, k.label, kpiW - 24), kx + 14, cursorY + 30);

    ctx.fillStyle = k.accent;
    ctx.font = `700 26px ${FONT_SANS}`;
    ctx.fillText(fitTextSingleLine(ctx, k.value, kpiW - 24), kx + 14, cursorY + 69);

    ctx.fillStyle = "#64748B";
    ctx.font = `500 15px ${FONT_SANS}`;
    ctx.fillText(fitTextSingleLine(ctx, k.sub, kpiW - 24), kx + 14, cursorY + 96);
  });

  cursorY += kpiH + 34;

  // 6. Four-Stage Budget Visual Bar Section
  ctx.fillStyle = "#0F172A";
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText(fitTextSingleLine(ctx, POSTER_COPY.fourStageHeading[lang], innerW), innerX, cursorY);
  cursorY += 20;

  // Proportional segmented bar
  const barH = 22;
  ctx.save();
  drawRoundedRect(ctx, innerX, cursorY, innerW, barH, 11);
  ctx.clip();
  const totalStageAmt = Math.max(
    1,
    m.fourStages.reduce((s, x) => s + Math.max(0, x.amountLocal), 0),
  );
  let segX = innerX;
  m.fourStages.forEach((st, idx) => {
    const rawW = (Math.max(0, st.amountLocal) / totalStageAmt) * innerW;
    const segW = idx === m.fourStages.length - 1 ? innerX + innerW - segX : Math.max(18, rawW);
    ctx.fillStyle = st.accentColor;
    ctx.fillRect(segX, cursorY, segW, barH);
    if (idx < m.fourStages.length - 1) {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(segX + segW - 2, cursorY, 2, barH);
    }
    segX += segW;
  });
  ctx.restore();

  cursorY += barH + 18;

  // Four-stage legend cards
  const stGap = 14;
  const stW = (innerW - stGap * 3) / 4;
  const stH = 100;
  m.fourStages.forEach((st, idx) => {
    const sx = innerX + idx * (stW + stGap);
    drawRoundedRect(ctx, sx, cursorY, stW, stH, 14);
    ctx.fillStyle = "#F8FAFC";
    ctx.fill();
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Color dot + stage label
    ctx.beginPath();
    ctx.arc(sx + 18, cursorY + 26, 6, 0, Math.PI * 2);
    ctx.fillStyle = st.accentColor;
    ctx.fill();

    ctx.fillStyle = "#334155";
    ctx.font = `600 17px ${FONT_SANS}`;
    ctx.fillText(fitTextSingleLine(ctx, st.label, stW - 40), sx + 32, cursorY + 32);

    ctx.fillStyle = "#0F172A";
    ctx.font = `700 20px ${FONT_SANS}`;
    ctx.fillText(
      fitTextSingleLine(ctx, fmtCurrencyAmount(m.currency, st.amountLocal), stW - 24),
      sx + 14,
      cursorY + 62,
    );

    ctx.fillStyle = "#64748B";
    ctx.font = `600 14px ${FONT_SANS}`;
    ctx.fillText(`${st.sharePct}%`, sx + 14, cursorY + 82);
  });

  cursorY += stH + 34;

  // 7. Top 3 Verified Anti-Pitfall Checks Block
  const checksBoxH = 328;
  drawRoundedRect(ctx, innerX, cursorY, innerW, checksBoxH, 20);
  ctx.fillStyle = "#F7FAFF";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 102, 255, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#0052CC";
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText(
    fitTextSingleLine(ctx, POSTER_COPY.checksHeading[lang], innerW - 48),
    innerX + 24,
    cursorY + 42,
  );

  let rowY = cursorY + 72;
  m.topPosterChecks.slice(0, 3).forEach((checkText) => {
    // White pill row inside block
    drawRoundedRect(ctx, innerX + 20, rowY, innerW - 40, 68, 14);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.strokeStyle = "rgba(15, 23, 42, 0.06)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Emerald checkmark circle
    ctx.beginPath();
    ctx.arc(innerX + 48, rowY + 34, 15, 0, Math.PI * 2);
    ctx.fillStyle = "#ECFDF5";
    ctx.fill();
    ctx.strokeStyle = "#10B981";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.strokeStyle = "#059669";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(innerX + 41, rowY + 34);
    ctx.lineTo(innerX + 46, rowY + 39);
    ctx.lineTo(innerX + 55, rowY + 28);
    ctx.stroke();

    // Check text (up to 2 lines cleanly centered)
    ctx.fillStyle = "#1E293B";
    ctx.font = `600 18.5px ${FONT_SANS}`;
    const wrapped = wrapLines(ctx, checkText, innerW - 122, 2);
    if (wrapped.length === 1) {
      ctx.fillText(wrapped[0], innerX + 74, rowY + 40);
    } else {
      ctx.fillText(wrapped[0], innerX + 74, rowY + 28);
      ctx.fillText(wrapped[1], innerX + 74, rowY + 53);
    }
    rowY += 78;
  });

  // 8. Footer Watermark Bar
  const footY = cardY + cardH - 102;
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footY);
  ctx.lineTo(innerX + innerW, footY);
  ctx.stroke();

  ctx.fillStyle = "#0066FF";
  ctx.font = `700 22px ${FONT_SANS}`;
  ctx.fillText("kanshanhome.chouheiwa.top", innerX, footY + 38);

  ctx.fillStyle = "#475569";
  ctx.font = `500 17px ${FONT_SANS}`;
  ctx.fillText(
    fitTextSingleLine(ctx, POSTER_COPY.footerTagline[lang], innerW - 180),
    innerX,
    footY + 70,
  );

  // Right-aligned Zhihu Loop Badge
  const loopPill =
    lang === "en"
      ? "Zhihu Loop · Free 3D"
      : lang === "ja"
        ? "知乎連携 · 3D試算"
        : lang === "zh-Hant"
          ? "知乎雙向閉環"
          : "知乎双向闭环";
  ctx.font = `700 16px ${FONT_SANS}`;
  const lpW = ctx.measureText(loopPill).width + 28;
  drawRoundedRect(ctx, innerX + innerW - lpW, footY + 24, lpW, 38, 19);
  ctx.fillStyle = "#0066FF";
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.fillText(loopPill, innerX + innerW - lpW / 2, footY + 49);
  ctx.textAlign = "left";

  return canvas.toDataURL("image/png");
}
