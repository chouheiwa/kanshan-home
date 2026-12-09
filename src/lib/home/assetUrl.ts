// Centralized static public asset CDN URL resolver (Item #208).
// Offloads heavy static assets (/models/*, /demos/*, /showcase/*, /kanshan/*)
// to NEXT_PUBLIC_ASSET_CDN_URL when configured, with 100% graceful fallback to local relative paths
// when unset (dev, offline, CI, and unit tests).
// Note: /pdf.worker.min.mjs MUST stay same-origin (excluded from CDN rewriting) because browsers
// reject cross-origin `new Worker(url, { type: "module" })` with SecurityError.

const CDN_ELIGIBLE_PREFIXES = [
  "/models/",
  "/demos/",
  "/showcase/",
  "/kanshan/",
] as const;

const CDN_ELIGIBLE_EXACT_PATHS = new Set<string>();

const ABSOLUTE_OR_INLINE_RE = /^(?:https?:|data:|blob:)/i;

/**
 * Returns normalized NEXT_PUBLIC_ASSET_CDN_URL without trailing slashes,
 * or empty string when unset.
 */
export function getAssetBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_ASSET_CDN_URL;
  if (!raw) return "";
  return raw.trim().replace(/\/+$/, "");
}

/**
 * Resolves a public static asset path against NEXT_PUBLIC_ASSET_CDN_URL when configured.
 * Leaves absolute URLs (http/https/data/blob), API routes (/api/...), and app page routes untouched.
 */
export function resolvePublicAssetUrl(path: string): string {
  if (!path) return path;
  if (ABSOLUTE_OR_INLINE_RE.test(path)) return path;

  const baseUrl = getAssetBaseUrl();
  if (!baseUrl) return path;

  if (
    CDN_ELIGIBLE_EXACT_PATHS.has(path) ||
    CDN_ELIGIBLE_PREFIXES.some((prefix) => path.startsWith(prefix))
  ) {
    return `${baseUrl}${path}`;
  }

  return path;
}
