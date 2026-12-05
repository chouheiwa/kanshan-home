// Unified server-side language resolver (SSR <-> client useLang() cookie sync).
// Priority: ?lang= query param -> kanshan_lang cookie -> Accept-Language header -> fallback ("zh-Hans").
import { cookies, headers } from "next/headers";
import type { Lang } from "@/lib/home/types";
import {
  DEFAULT_LANG,
  LANG_COOKIE,
  htmlLangAttr,
  isValidLang,
  mapLanguageTag,
  matchBrowserLanguages,
  parseAcceptLanguage,
  resolvePreferredLang,
} from "./i18nLang";

export {
  DEFAULT_LANG,
  LANG_COOKIE,
  htmlLangAttr,
  isValidLang,
  mapLanguageTag,
  matchBrowserLanguages,
  parseAcceptLanguage,
  resolvePreferredLang,
};

/** Server Component helper reading Next.js cookies() and headers(). */
export async function resolveServerLang(
  queryLang?: string | null,
  fallback: Lang = DEFAULT_LANG,
): Promise<Lang> {
  const [cookieStore, hdrs] = await Promise.all([cookies(), headers()]);
  return resolvePreferredLang({
    queryLang,
    cookieLang: cookieStore.get(LANG_COOKIE)?.value ?? null,
    acceptLanguage: hdrs.get("accept-language"),
    fallback,
  });
}
