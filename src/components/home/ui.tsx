"use client";

// 房屋页、新增房屋页、工作台共用的小组件。
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { T } from "./i18n";
import { KanshanLogo } from "./KanshanLogo";
import { LANGS, type Floorplan, type Lang, type Room } from "@/lib/home/types";
import type { PlanOutline } from "@/lib/home/summary";
import {
  DEFAULT_LANG,
  LANG_COOKIE,
  LANG_STORAGE_KEY,
  htmlLangAttr,
  isValidLang,
  resolvePreferredLang,
} from "@/lib/i18nLang";

export const LANG_LABEL: Record<Lang, string> = { en: "EN", "zh-Hans": "简中", "zh-Hant": "繁中", ja: "日本語" };
export const LANG_FULL_LABEL: Record<Lang, string> = {
  en: "English",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  ja: "日本語",
};
const LANG_KEY = LANG_STORAGE_KEY;
const LANG_EVENT = "kanshan:lang";
/** 新增房屋时填的第一句需求，进工作台后自动发给看山师傅 */
export const BRIEF_KEY = (designId: string) => `kanshan-brief:${designId}`;

export type Translate = (k: keyof typeof T) => string;

function readLangCookie(): Lang | null {
  if (typeof document === "undefined") return null;
  try {
    for (const part of document.cookie.split(";")) {
      const eq = part.indexOf("=");
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() === LANG_COOKIE) {
        const val = decodeURIComponent(part.slice(eq + 1).trim());
        if (isValidLang(val)) return val;
      }
    }
  } catch {}
  return null;
}

function readLangLocalStorage(): Lang | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (isValidLang(saved)) return saved;
  } catch {}
  return null;
}

function readQueryLang(): Lang | null {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (isValidLang(q)) return q;
  } catch {}
  return null;
}

function readBrowserLanguages(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return navigator.language ? [navigator.language] : [];
}

/** 读取用户手动保存的显式语言偏好（仅 localStorage 或 kanshan_lang Cookie；不含自动探测结果）。 */
export function readSavedLang(): Lang | null {
  return readLangLocalStorage() ?? readLangCookie();
}

/** 按优先级解析当前客户端语言：?lang= -> 显式保存偏好 -> 浏览器语言列表 -> 简体中文兜底。 */
export function detectClientLang(fallback: Lang = DEFAULT_LANG): Lang {
  return resolvePreferredLang({
    queryLang: readQueryLang(),
    savedLang: readLangLocalStorage(),
    cookieLang: readLangCookie(),
    browserLanguages: readBrowserLanguages(),
    fallback,
  });
}

function writeLangCookie(l: Lang) {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${LANG_COOKIE}=${encodeURIComponent(l)}; Path=/; SameSite=Lax; Max-Age=31536000`;
  } catch {}
}

type LangContextValue = {
  lang: Lang;
  setLang: (l: Lang) => void;
};

const LangContext = createContext<LangContextValue | null>(null);

/**
 * 全局语言上下文：接收 SSR 根据 Cookie / Accept-Language / ?lang= 算出的 initialLang，
 * 保证首次渲染与客户端水合零闪烁、零 Hydration mismatch。
 * 自动探测结果不会覆写 localStorage / Cookie，仅在用户主动切换语言时持久化。
 */
export function LangProvider({
  initialLang = DEFAULT_LANG,
  children,
}: {
  initialLang?: Lang;
  children: ReactNode;
}) {
  const [lang, setLangState] = useState<Lang>(initialLang);

  useEffect(() => {
    const queryLang = readQueryLang();
    const savedLocal = readLangLocalStorage();
    const savedCookie = readLangCookie();

    // Sync explicit user preferences across localStorage <-> cookie without writing auto-detected browser langs
    if (savedLocal && !savedCookie) {
      writeLangCookie(savedLocal);
    } else if (savedCookie && !savedLocal) {
      try {
        localStorage.setItem(LANG_KEY, savedCookie);
      } catch {}
    }

    const resolved = resolvePreferredLang({
      queryLang,
      savedLang: savedLocal,
      cookieLang: savedCookie,
      browserLanguages: readBrowserLanguages(),
      fallback: initialLang,
    });
    setLangState((prev) => (prev === resolved ? prev : resolved));
    try {
      document.documentElement.lang = htmlLangAttr(resolved);
    } catch {}

    const onLang = (ev: Event) => {
      const next = (ev as CustomEvent<Lang>).detail;
      if (isValidLang(next)) {
        setLangState(next);
        try {
          document.documentElement.lang = htmlLangAttr(next);
        } catch {}
      }
    };
    window.addEventListener(LANG_EVENT, onLang);
    return () => window.removeEventListener(LANG_EVENT, onLang);
  }, [initialLang]);

  const setLang = (l: Lang) => {
    setLangState(l);
    rememberLang(l);
  };

  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

/** 界面语言：优先继承 RootLayout/Page 的 SSR LangProvider，主动切换时持久化并同步写入 kanshan_lang Cookie。 */
export function useLang(): [Lang, (l: Lang) => void, Translate] {
  const ctx = useContext(LangContext);
  const [fallbackLang, setFallbackLang] = useState<Lang>(DEFAULT_LANG);

  useEffect(() => {
    if (ctx) return;
    const resolved = detectClientLang(DEFAULT_LANG);
    setFallbackLang((prev) => (prev === resolved ? prev : resolved));
    const onLang = (ev: Event) => {
      const next = (ev as CustomEvent<Lang>).detail;
      if (isValidLang(next)) setFallbackLang(next);
    };
    window.addEventListener(LANG_EVENT, onLang);
    return () => window.removeEventListener(LANG_EVENT, onLang);
  }, [ctx]);

  const lang = ctx ? ctx.lang : fallbackLang;
  const change = (l: Lang) => {
    if (ctx) {
      ctx.setLang(l);
    } else {
      setFallbackLang(l);
      rememberLang(l);
    }
  };
  return [lang, change, (k) => T[k][lang]];
}

export function rememberLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {}
  writeLangCookie(l);
  try {
    if (typeof document !== "undefined") {
      document.documentElement.lang = htmlLangAttr(l);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent<Lang>(LANG_EVENT, { detail: l }));
    }
  } catch {}
}

export function Brand({
  href = "/",
  label,
  size = 34,
  animated = true,
}: {
  href?: string;
  label?: string;
  size?: number;
  animated?: boolean;
}) {
  return (
    <a className="brand-mark brand-mark-kanshan" href={href} aria-label={label}>
      <KanshanLogo size={size} variant="badge" animated={animated} />
    </a>
  );
}

export function LangSwitch({
  lang,
  onChange,
  disabled,
  variant = "dropdown",
}: {
  lang: Lang;
  onChange: (l: Lang) => void;
  disabled?: boolean;
  variant?: "dropdown" | "segmented";
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (variant === "segmented") {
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

  return (
    <div className={`lang-dropdown${open ? " open" : ""}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="lang-dropdown-trigger"
        aria-label="Language"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        data-testid="lang-switch-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="tour" size={14} />
        <span className="lang-dropdown-code">{LANG_LABEL[lang]}</span>
        <span className="lang-dropdown-caret" aria-hidden="true">
          <Icon name="chevron" size={12} />
        </span>
      </button>
      {open && (
        <div className="lang-dropdown-menu" role="menu" aria-label="Language" data-testid="lang-switch-menu">
          {LANGS.map((l) => {
            const active = l === lang;
            return (
              <button
                key={l}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`lang-dropdown-item${active ? " active" : ""}`}
                data-lang-option={l}
                onClick={() => {
                  setOpen(false);
                  if (l !== lang) onChange(l);
                }}
              >
                <span>{LANG_FULL_LABEL[l]}</span>
                {active ? (
                  <span className="lang-dropdown-check" aria-hidden="true">
                    <Icon name="check" size={13} />
                  </span>
                ) : (
                  <span className="lang-dropdown-short">{LANG_LABEL[l]}</span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Server-rendered pages (ExportView, Estate Pooling) compact language dropdown using ?lang= navigation */
export function LangLinkDropdown({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={`lang-dropdown no-print${open ? " open" : ""}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="lang-dropdown-trigger"
        aria-label="Language"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="lang-switch-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="tour" size={14} />
        <span className="lang-dropdown-code">{LANG_LABEL[lang]}</span>
        <span className="lang-dropdown-caret" aria-hidden="true">
          <Icon name="chevron" size={12} />
        </span>
      </button>
      {open && (
        <div className="lang-dropdown-menu" role="menu" aria-label="Language" data-testid="lang-switch-menu">
          {LANGS.map((l) => {
            const active = l === lang;
            return (
              <a
                key={l}
                role="menuitemradio"
                aria-checked={active}
                className={`lang-dropdown-item${active ? " active" : ""}`}
                data-lang-option={l}
                href={`?lang=${l}`}
                onClick={() => {
                  rememberLang(l);
                  setOpen(false);
                }}
              >
                <span>{LANG_FULL_LABEL[l]}</span>
                {active ? (
                  <span className="lang-dropdown-check" aria-hidden="true">
                    <Icon name="check" size={13} />
                  </span>
                ) : (
                  <span className="lang-dropdown-short">{LANG_LABEL[l]}</span>
                )}
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}

const ROOM_FILL: Record<Room["kind"], string> = {
  living: "#EFF6FF",
  dining: "#EEF2FF",
  bedroom: "#F1F5F9",
  washitsu: "#ECFCCB",
  study: "#F5F3FF",
  kitchen: "#ECFDF5",
  bathroom: "#E0F2FE",
  laundry: "#E0F7FA",
  balcony: "#F0FDF4",
  terrace: "#ECFDF5",
  courtyard: "#DCFCE7",
  basement: "#E2E8F0",
  garage: "#E5E7EB",
  genkan: "#FEF3C7",
  stairwell: "#E2E8F0",
  void: "#DBEAFE",
  other: "#F8FAFC",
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
        <polygon key={i} points={r.polygon.map(([x, z]) => `${x},${z}`).join(" ")} fill={ROOM_FILL[r.kind]} stroke="#0F172A" strokeWidth={stroke} strokeLinejoin="round" />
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

/** 内置示例 / 演示 / 样板间房屋名称的四语映射：切换界面语言时同步切换显示名称，自定义命名原样保留 */
const BUILTIN_HOME_NAMES: readonly Record<Lang, string>[] = [
  {
    en: "[Demo] Multi-Gen Family · Tengah 4-Room",
    "zh-Hans": "[工厂演示] 三代同堂 · 登加四房",
    "zh-Hant": "[工廠演示] 三代同堂 · 登加四房",
    ja: "[デモ] 三世代家族・テンガ 4-Room",
  },
  {
    en: "[Demo] Young Couple · Tengah 4-Room",
    "zh-Hans": "[工厂演示] 年轻夫妇 · 登加四房",
    "zh-Hant": "[工廠演示] 年輕夫婦 · 登加四房",
    ja: "[デモ] 若い夫婦・テンガ 4-Room",
  },
  {
    en: "[Demo] Modern Style · Tengah 5-Room",
    "zh-Hans": "[工厂演示] 现代风 · 登加五房",
    "zh-Hant": "[工廠演示] 現代風 · 登加五房",
    ja: "[デモ] モダン・テンガ 5-Room",
  },
  {
    en: "[Demo] Family with Baby · US",
    "zh-Hans": "[工厂演示] 有娃家庭 · 美国",
    "zh-Hant": "[工廠演示] 有娃家庭 · 美國",
    ja: "[デモ] 子育て世帯・アメリカ",
  },
  {
    en: "[Demo] Tight Move-in · Australia",
    "zh-Hans": "[工厂演示] 赶入住 · 澳洲",
    "zh-Hant": "[工廠演示] 趕入住 · 澳洲",
    ja: "[デモ] 急ぎ入居・オーストラリア",
  },
  {
    en: "QA: Large Family · Tengah",
    "zh-Hans": "验收：大家庭 Tengah",
    "zh-Hant": "驗收：大家庭 Tengah",
    ja: "検証：大家族 Tengah",
  },
  {
    en: "QA · Tengah",
    "zh-Hans": "验收用 Tengah",
    "zh-Hant": "驗收用 Tengah",
    ja: "検証用 Tengah",
  },
  {
    en: "Neighbor A",
    "zh-Hans": "邻居 A",
    "zh-Hant": "鄰居 A",
    ja: "ご近所 A",
  },
  {
    en: "[E2E] Singapore 4-Room Test Home",
    "zh-Hans": "[E2E] 新加坡四房式测试屋",
    "zh-Hant": "[E2E] 新加坡四房式測試屋",
    ja: "[E2E] シンガポール 4-Room テスト住宅",
  },
  T.sr1Title,
  T.sr2Title,
  T.sr3Title,
];

const DEMO_PREFIX: Record<Lang, string> = {
  en: "[Demo]",
  "zh-Hans": "[工厂演示]",
  "zh-Hant": "[工廠演示]",
  ja: "[デモ]",
};

export function displayHomeName(name: string | undefined, planName: Record<string, string> | undefined, lang: Lang, fallback: string): string {
  const raw = name?.trim();
  if (!raw) return planName?.[lang] || fallback;
  for (const entry of BUILTIN_HOME_NAMES) {
    if (Object.values(entry).includes(raw)) return entry[lang];
  }
  if (raw.startsWith("[工厂演示]")) return `${DEMO_PREFIX[lang]}${raw.slice("[工厂演示]".length)}`;
  return raw;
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

export type IconName =
  | "plus"
  | "arrow"
  | "back"
  | "download"
  | "upload"
  | "send"
  | "more"
  | "home"
  | "bolt"
  | "plan"
  | "chevron"
  | "palette"
  | "layers"
  | "cabinet"
  | "sun"
  | "wallet"
  | "settings"
  | "close"
  | "expand"
  | "collapse"
  | "chat"
  | "cube"
  | "tour"
  | "camera"
  | "fullscreen"
  | "undo"
  | "cutaway"
  | "help"
  | "search"
  | "copy"
  | "check"
  | "shield"
  | "spark"
  | "door"
  | "terminal"
  | "compass"
  | "walk"
  | "kids"
  | "paw"
  | "hardhat";

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    arrow: <><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>,
    back: <path d="M15 6l-6 6 6 6" />,
    download: <><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></>,
    upload: <><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M4 16v4h16v-4" /></>,
    send: <><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    home: <><path d="M4 21V9l8-6 8 6v12" /><path d="M10 21v-6h4v6" /></>,
    bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
    plan: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 12h9V3" /></>,
    chevron: <path d="M6 9l6 6 6-6" />,
    palette: <><circle cx="12" cy="12" r="9" /><circle cx="9" cy="10" r="1" /><circle cx="15" cy="10" r="1" /><circle cx="12" cy="15" r="1" /></>,
    layers: <><path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z" /><path d="M3 12l9 4.5 9-4.5" /><path d="M3 16.5l9 4.5 9-4.5" /></>,
    cabinet: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 3v18" /><path d="M9 11v2" /><path d="M15 11v2" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="M4.93 4.93l1.41 1.41" /><path d="M17.66 17.66l1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="M6.34 17.66l-1.41 1.41" /><path d="M19.07 4.93l-1.41 1.41" /></>,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18" /><path d="M16 14h2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>,
    close: <><path d="M18 6L6 18" /><path d="M6 6l12 12" /></>,
    expand: <><path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="M3 21l7-7" /></>,
    collapse: <><path d="M4 14h6v6" /><path d="M20 10h-6V4" /><path d="M14 10l7-7" /><path d="M3 21l7-7" /></>,
    chat: <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />,
    cube: <><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><path d="M3.27 6.96L12 12.01l8.73-5.05" /><path d="M12 22.08V12" /></>,
    tour: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a14 14 0 0 1 0 18" /><path d="M12 3a14 14 0 0 0 0 18" /></>,
    camera: <><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" /></>,
    fullscreen: <><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></>,
    undo: <><path d="M9 14L4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></>,
    cutaway: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 12h18" /><path d="M12 12v8" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.1-2.5 3.6" /><circle cx="12" cy="17.2" r="0.6" fill="currentColor" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.6-3.6" /></>,
    copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>,
    check: <path d="M20 6L9 17l-5-5" />,
    shield: <><path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z" /><path d="M9 12l2 2 4-4" /></>,
    spark: <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />,
    door: <><rect x="4" y="3" width="16" height="18" rx="1.5" /><path d="M10 3v18" /><circle cx="13.5" cy="12" r="0.8" fill="currentColor" /></>,
    terminal: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3" /><path d="M13 15h4" /></>,
    compass: <><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2.2 5-5 2.2 2.2-5 5-2.2z" /><circle cx="12" cy="12" r="0.6" fill="currentColor" /></>,
    walk: <><circle cx="13" cy="5" r="2" /><path d="M10 17l-2 4" /><path d="M14 14l2 7" /><path d="M9 12l2-3 3 2 3-1" /><path d="M11 9l-1 5 4 2" /></>,
    kids: <><circle cx="12" cy="8" r="4" /><path d="M6 20a6 6 0 0 1 12 0" /><path d="M9.5 7.5h.01M14.5 7.5h.01" /><path d="M10 10a2.5 2.5 0 0 0 4 0" /></>,
    paw: <><circle cx="7.5" cy="8.5" r="1.7" /><circle cx="12" cy="6.2" r="1.7" /><circle cx="16.5" cy="8.5" r="1.7" /><circle cx="5.2" cy="13" r="1.5" /><circle cx="18.8" cy="13" r="1.5" /><path d="M8.2 15.8c0-2.1 1.7-3.6 3.8-3.6s3.8 1.5 3.8 3.6c0 1.6-1.3 2.7-2.8 2.4-.7-.1-1.3-.1-2 0-1.5.3-2.8-.8-2.8-2.4z" /></>,
    hardhat: <><path d="M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v2z" /><path d="M10 10V5a2 2 0 0 1 4 0v5" /><path d="M4 15v-3a8 8 0 0 1 16 0v3" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
