"use client";

// 零 C 端大词典依赖的轻量语言上下文与 Brand 组件（避免 RootLayout 与 /factory 拉入 150KB+ C 端 i18n.ts）
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { KanshanLogo } from "./KanshanLogo";
import type { Lang } from "@/lib/home/types";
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

type LangContextValue = {
  lang: Lang;
  setLang: (l: Lang) => void;
};

export const LangContext = createContext<LangContextValue | null>(null);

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

/** 轻量语言 Hook（不引入 C 端大词典 i18n.ts，供 B2B /factory 等独立词典页面使用） */
export function useLangValue(): [Lang, (l: Lang) => void] {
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
  return [lang, change];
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
