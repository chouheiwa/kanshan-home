"use client";

// 房屋页、新增房屋页、工作台共用的小组件。
import { useEffect, useState } from "react";
import { T } from "./i18n";
import { LANGS, type Floorplan, type Lang, type Room } from "@/lib/home/types";
import type { PlanOutline } from "@/lib/home/summary";

export const LANG_LABEL: Record<Lang, string> = { en: "EN", "zh-Hans": "简中", "zh-Hant": "繁中", ja: "日本語" };
const LANG_KEY = "kanshan-lang";
/** 新增房屋时填的第一句需求，进工作台后自动发给看山师傅 */
export const BRIEF_KEY = (designId: string) => `kanshan-brief:${designId}`;

export type Translate = (k: keyof typeof T) => string;

/** 界面语言：记在本机，方案里的语言另外存（决定看山师傅用什么语言回复）。 */
export function useLang(): [Lang, (l: Lang) => void, Translate] {
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY) as Lang | null;
      if (saved && LANGS.includes(saved)) setLang(saved);
    } catch {}
  }, []);
  const change = (l: Lang) => {
    setLang(l);
    rememberLang(l);
  };
  return [lang, change, (k) => T[k][lang]];
}

export function rememberLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {}
}

export function Brand({ href = "/", label }: { href?: string; label?: string }) {
  return (
    <a className="brand-mark" href={href} aria-label={label}>
      <span aria-hidden="true">山</span>
    </a>
  );
}

export function LangSwitch({ lang, onChange, disabled }: { lang: Lang; onChange: (l: Lang) => void; disabled?: boolean }) {
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button key={l} type="button" aria-pressed={l === lang} disabled={disabled} onClick={() => onChange(l)}>
          {LANG_LABEL[l]}
        </button>
      ))}
    </div>
  );
}

const ROOM_FILL: Record<Room["kind"], string> = {
  living: "#dfe7d8", bedroom: "#efe2cc", kitchen: "#e8ddd0", bathroom: "#dde5e8", balcony: "#e9eee2", other: "#ece6dc",
};

export function toOutline(fp: Floorplan): PlanOutline {
  return { rooms: fp.rooms.map((r) => ({ kind: r.kind, polygon: r.polygon.map((p) => [p.x, p.z] as [number, number]) })), bounds: fp.bounds, area: Math.round(fp.rooms.reduce((s, r) => s + r.area, 0)) };
}

/** 户型轮廓：房间按类型上色，深色描边当墙 */
export function PlanOutlineSvg({ outline, label, className }: { outline: PlanOutline; label?: string; className?: string }) {
  const { minX, maxX, minZ, maxZ } = outline.bounds;
  const pad = Math.max(maxX - minX, maxZ - minZ) * 0.04;
  const w = maxX - minX + pad * 2;
  const h = maxZ - minZ + pad * 2;
  const stroke = Math.max(w, h) / 90;
  return (
    <svg className={className} viewBox={`${minX - pad} ${minZ - pad} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {outline.rooms.map((r, i) => (
        <polygon key={i} points={r.polygon.map(([x, z]) => `${x},${z}`).join(" ")} fill={ROOM_FILL[r.kind]} stroke="#241c16" strokeWidth={stroke} strokeLinejoin="round" />
      ))}
    </svg>
  );
}

/** 数量 + 单位；英文单数去掉词尾 s */
export function count(n: number, unit: string, lang: Lang) {
  return lang === "en" ? `${n} ${n === 1 ? unit.replace(/s$/, "") : unit}` : lang === "ja" ? `${n}${unit}` : `${n} ${unit}`;
}

/** 检查结果的标签：有风险 > 有提醒 > 全部通过 */
export function checkLabel(risks: number, warns: number, lang: Lang, t: Translate): { text: string; tone: "risk" | "warn" | "ok" } {
  if (risks) return { text: count(risks, t("risksN"), lang), tone: "risk" };
  if (warns) return { text: count(warns, t("checksN"), lang), tone: "warn" };
  return { text: t("allClear"), tone: "ok" };
}

export function money(currency: string, value: number) {
  return `${currency} ${Math.round(value).toLocaleString("en")}`;
}

export function ago(ts: number, lang: Lang) {
  const rtf = new Intl.RelativeTimeFormat(lang === "zh-Hant" ? "zh-HK" : lang, { numeric: "auto" });
  const s = (ts - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [["day", 86400], ["hour", 3600], ["minute", 60]];
  for (const [u, n] of units) if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
  return rtf.format(0, "minute");
}

export function Icon({ name, size = 16 }: { name: "plus" | "arrow" | "back" | "download" | "upload" | "send" | "more" | "home" | "bolt" | "plan" | "chevron"; size?: number }) {
  const paths: Record<typeof name, React.ReactNode> = {
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    arrow: <><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>,
    back: <path d="M15 6l-6 6 6 6" />,
    download: <><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></>,
    upload: <><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M4 16v4h16v-4" /></>,
    send: <><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    home: <><path d="M4 21V9l8-6 8 6v12" /><path d="M10 21v-6h4v6" /></>,
    bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
    plan: <><rect x="3" y="3" width="18" height="18" /><path d="M3 12h9V3" /></>,
    chevron: <path d="M6 9l6 6 6-6" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
