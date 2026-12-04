// Unified server-side language resolver (SSR <-> client useLang() cookie sync).
// Priority: ?lang= query param -> kanshan_lang cookie -> Accept-Language header -> fallback ("zh-Hans").
import { cookies, headers } from "next/headers";
import { LANGS, type Lang } from "@/lib/home/types";

export const LANG_COOKIE = "kanshan_lang";

export function isValidLang(raw: string | null | undefined): raw is Lang {
  return typeof raw === "string" && (LANGS as readonly string[]).includes(raw);
}

/** Parse HTTP Accept-Language header into a supported Lang (respecting quality weights). */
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
    if (tag === "zh-hant" || tag.startsWith("zh-hant-") || tag === "zh-tw" || tag === "zh-hk" || tag === "zh-mo") {
      return "zh-Hant";
    }
    if (tag === "zh" || tag === "zh-hans" || tag.startsWith("zh-hans-") || tag === "zh-cn" || tag === "zh-sg") {
      return "zh-Hans";
    }
    if (tag === "ja" || tag.startsWith("ja-")) {
      return "ja";
    }
    if (tag === "en" || tag.startsWith("en-")) {
      return "en";
    }
  }
  return null;
}

/** Pure deterministic language resolver for SSR and unit tests. */
export function resolvePreferredLang(input: {
  queryLang?: string | null;
  cookieLang?: string | null;
  acceptLanguage?: string | null;
  fallback?: Lang;
}): Lang {
  if (isValidLang(input.queryLang)) return input.queryLang;
  if (isValidLang(input.cookieLang)) return input.cookieLang;
  const fromHeader = parseAcceptLanguage(input.acceptLanguage);
  if (fromHeader) return fromHeader;
  return input.fallback ?? "zh-Hans";
}

/** Server Component helper reading Next.js cookies() and headers(). */
export async function resolveServerLang(
  queryLang?: string | null,
  fallback: Lang = "zh-Hans",
): Promise<Lang> {
  const [cookieStore, hdrs] = await Promise.all([cookies(), headers()]);
  return resolvePreferredLang({
    queryLang,
    cookieLang: cookieStore.get(LANG_COOKIE)?.value ?? null,
    acceptLanguage: hdrs.get("accept-language"),
    fallback,
  });
}
