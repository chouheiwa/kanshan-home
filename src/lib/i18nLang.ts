// Shared pure language detection & resolution helpers (safe for both SSR Server Components & Client Components).
// Strict priority:
//   1. Explicit URL ?lang= query param (zh-Hans | zh-Hant | en | ja)
//   2. Explicit user-saved preference (localStorage "kanshan-lang" / cookie "kanshan_lang")
//   3. Browser language list (SSR Accept-Language q-value weights / client navigator.languages)
//   4. Default fallback: "zh-Hans" (never hardcoded "en").
import { LANGS, type Lang } from "@/lib/home/types";

export const LANG_COOKIE = "kanshan_lang";
export const LANG_STORAGE_KEY = "kanshan-lang";
export const DEFAULT_LANG: Lang = "zh-Hans";

export function isValidLang(raw: string | null | undefined): raw is Lang {
  return typeof raw === "string" && (LANGS as readonly string[]).includes(raw);
}

/** Map a single BCP-47 language tag to one of our 4 supported Lang values, or null if unsupported. */
export function mapLanguageTag(rawTag: string | null | undefined): Lang | null {
  if (!rawTag) return null;
  const tag = rawTag.trim().toLowerCase().replace(/_/g, "-");
  if (!tag || tag === "*") return null;

  // Traditional Chinese: zh-Hant, zh-Hant-*, zh-TW, zh-HK, zh-MO
  if (
    tag === "zh-hant" ||
    tag.startsWith("zh-hant-") ||
    tag === "zh-tw" ||
    tag.startsWith("zh-tw-") ||
    tag === "zh-hk" ||
    tag.startsWith("zh-hk-") ||
    tag === "zh-mo" ||
    tag.startsWith("zh-mo-")
  ) {
    return "zh-Hant";
  }

  // All other Chinese variants: zh, zh-CN, zh-SG, zh-Hans, zh-Hans-*, zh-*
  if (tag === "zh" || tag.startsWith("zh-")) {
    return "zh-Hans";
  }

  // Japanese
  if (tag === "ja" || tag.startsWith("ja-")) {
    return "ja";
  }

  // English
  if (tag === "en" || tag.startsWith("en-")) {
    return "en";
  }

  return null;
}

/** Parse HTTP Accept-Language header into a supported Lang (respecting q-value weights & declaration order). */
export function parseAcceptLanguage(header: string | null | undefined): Lang | null {
  if (!header || !header.trim()) return null;
  const weighted = header
    .split(",")
    .map((part, idx) => {
      const [rawTag, ...params] = part.trim().split(";");
      const tag = (rawTag ?? "").trim().toLowerCase();
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([0-9.]+)$/i);
        if (m) {
          const parsed = Number(m[1]);
          if (Number.isFinite(parsed)) q = parsed;
        }
      }
      return { tag, q, idx };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q || a.idx - b.idx);

  for (const { tag } of weighted) {
    const mapped = mapLanguageTag(tag);
    if (mapped) return mapped;
  }
  return null;
}

/** Match an ordered list of browser languages (e.g. navigator.languages) into a supported Lang. */
export function matchBrowserLanguages(languages: readonly string[] | null | undefined): Lang | null {
  if (!languages || !languages.length) return null;
  for (const raw of languages) {
    const mapped = mapLanguageTag(raw);
    if (mapped) return mapped;
  }
  return null;
}

/** Pure deterministic language resolver shared by SSR, client hydration, and unit tests. */
export function resolvePreferredLang(input: {
  queryLang?: string | null;
  savedLang?: string | null;
  cookieLang?: string | null;
  acceptLanguage?: string | null;
  browserLanguages?: readonly string[] | null;
  fallback?: Lang;
}): Lang {
  if (isValidLang(input.queryLang)) return input.queryLang;
  if (isValidLang(input.savedLang)) return input.savedLang;
  if (isValidLang(input.cookieLang)) return input.cookieLang;
  const fromHeader = parseAcceptLanguage(input.acceptLanguage);
  if (fromHeader) return fromHeader;
  const fromBrowser = matchBrowserLanguages(input.browserLanguages);
  if (fromBrowser) return fromBrowser;
  return input.fallback ?? DEFAULT_LANG;
}

/** Canonical HTML `lang` attribute value for each supported UI language. */
export function htmlLangAttr(lang: Lang): string {
  switch (lang) {
    case "zh-Hans":
      return "zh-CN";
    case "zh-Hant":
      return "zh-TW";
    case "ja":
      return "ja";
    case "en":
      return "en";
  }
}
