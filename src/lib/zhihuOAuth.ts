// 知乎黑客松 S3 官方 OAuth 2.0 适配层（严格对齐 openapi.zhihu.com 官方规范与实测协议偏差）。
// 零硬编码密钥，支持单测注入 fetchImpl；兼容 Migration v13/v14/v17 users 表结构。
import crypto from "node:crypto";
import {
  createAuthSession,
  hashPassword,
  isHttpsRequest,
  isJudgeUser,
  resolveAuthSession,
  safeNextPath,
  withAuthCookie,
  type AuthUser,
} from "./auth";
import { db } from "./db";
import { claimAnonymousHomesForUser, migrateJudgeHomesToUser } from "./home/store";
import { readSessionId } from "./session";

export const ZHIHU_INTENT_COOKIE = "kanshan_zhihu_oauth_intent";
/** Backwards-compatible alias for ZHIHU_INTENT_COOKIE. */
export const ZHIHU_STATE_COOKIE = ZHIHU_INTENT_COOKIE;
export const ZHIHU_STATE_TTL_SEC = 600; // 10 minutes
export const ZHIHU_MAX_CONCURRENT_INTENTS = 4; // Bounded sliding window for concurrent tabs / WeChat XWEB double-nav
export const DEFAULT_ZHIHU_AUTHORIZE_URL = "https://openapi.zhihu.com/authorize";
export const DEFAULT_ZHIHU_TOKEN_URL = "https://openapi.zhihu.com/access_token";
export const DEFAULT_ZHIHU_USERINFO_URL = "https://openapi.zhihu.com/user";
export const DEFAULT_ZHIHU_SCOPE = "";

export type ZhihuOAuthConfig = {
  appId: string;
  appKey: string;
  /** Backwards-compatible alias for appKey. */
  appSecret: string;
  redirectUri: string;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
  scope: string;
};

export type ZhihuOAuthStatus = {
  configured: boolean;
  missingEnv: string[];
  authorizeBase: string;
  redirectUri: string;
  redirectUriConfigured: boolean;
};

export type ZhihuTokenResponse = {
  accessToken: string;
  tokenType?: string;
  expiresIn?: number;
  scope?: string;
  openId?: string;
};

export type ZhihuUserProfile = {
  /** Lossless int64 string uid (or hash_id fallback if uid absent). */
  uid: string;
  hashId?: string;
  urlToken?: string;
  fullname: string;
  /** Backwards-compatible alias for fullname. */
  name: string;
  gender?: string;
  headline?: string;
  description?: string;
  avatarPath?: string;
  /** Backwards-compatible alias for avatarPath. */
  avatarUrl?: string;
  profileUrl?: string;
};

export type ZhihuIntentEntry = {
  nonce: string;
  next: string;
  issuedAt: number;
  exp: number;
};

export type ZhihuIntentPayload = {
  nonce: string;
  /** Backwards-compatible alias for nonce. */
  state: string;
  next: string;
  issuedAt: number;
  exp: number;
  /** Bounded sliding window of concurrent non-expired login intents (prevents WeChat XWEB / double-click clobbering). */
  recent?: ZhihuIntentEntry[];
};

/** Backwards-compatible alias for ZhihuIntentPayload. */
export type ZhihuStatePayload = ZhihuIntentPayload;

function isValidHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.hash;
  } catch {
    return false;
  }
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.toString();
    }
  } catch {
    // ignore malformed avatar URL
  }
  return undefined;
}

export type EnvMap = Record<string, string | undefined>;

function resolveRequestOrigin(req?: Request): string {
  if (!req) return "";
  try {
    const xfHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = xfHost || req.headers.get("host")?.trim();
    if (host) {
      const xfProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
      const proto = xfProto === "https" || xfProto === "http" ? xfProto : new URL(req.url).protocol.replace(/:$/, "");
      const candidate = `${proto}://${host}`;
      if (isValidHttpUrl(candidate)) return candidate.replace(/\/$/, "");
    }
    const u = new URL(req.url);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return u.origin.replace(/\/$/, "");
    }
  } catch {
    // ignore invalid request URLs
  }
  return "";
}

export function getZhihuOAuthConfig(env: EnvMap = process.env, req?: Request): ZhihuOAuthConfig {
  const appId = (env.ZHIHU_OAUTH_APP_ID || env.ZHIHU_OAUTH_CLIENT_ID || "").trim();
  const appKey = (
    env.ZHIHU_OAUTH_APP_KEY ||
    env.ZHIHU_OAUTH_CLIENT_SECRET ||
    env.ZHIHU_OAUTH_APP_SECRET ||
    ""
  ).trim();
  const explicitRedirect = (env.ZHIHU_OAUTH_REDIRECT_URI ?? "").trim();
  const siteUrl = (env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/$/, "");
  const originFallback = appId && appKey ? resolveRequestOrigin(req) : "";
  const redirectUri =
    explicitRedirect ||
    (siteUrl ? `${siteUrl}/api/auth/zhihu/callback` : originFallback ? `${originFallback}/api/auth/zhihu/callback` : "");

  return {
    appId,
    appKey,
    appSecret: appKey,
    redirectUri,
    authorizeUrl: (env.ZHIHU_OAUTH_AUTHORIZE_URL ?? "").trim() || DEFAULT_ZHIHU_AUTHORIZE_URL,
    tokenUrl: (env.ZHIHU_OAUTH_TOKEN_URL ?? "").trim() || DEFAULT_ZHIHU_TOKEN_URL,
    userinfoUrl: (env.ZHIHU_OAUTH_USERINFO_URL ?? "").trim() || DEFAULT_ZHIHU_USERINFO_URL,
    scope: (env.ZHIHU_OAUTH_SCOPE ?? "").trim() || DEFAULT_ZHIHU_SCOPE,
  };
}

/** 对外暴露的配置健康状态：绝不泄露 appKey、appSecret 或 ZHIHU_ACCESS_SECRET。 */
export function getZhihuOAuthStatus(env: EnvMap = process.env, req?: Request): ZhihuOAuthStatus {
  const cfg = getZhihuOAuthConfig(env, req);
  const missingEnv: string[] = [];
  if (!cfg.appId) missingEnv.push("ZHIHU_OAUTH_APP_ID");
  if (!cfg.appKey) missingEnv.push("ZHIHU_OAUTH_APP_KEY");
  if (!cfg.redirectUri) missingEnv.push("ZHIHU_OAUTH_REDIRECT_URI");
  const redirectUriConfigured = isValidHttpUrl(cfg.redirectUri);
  let authorizeBase = DEFAULT_ZHIHU_AUTHORIZE_URL;
  try {
    const u = new URL(cfg.authorizeUrl);
    authorizeBase = `${u.origin}${u.pathname}`;
  } catch {
    authorizeBase = DEFAULT_ZHIHU_AUTHORIZE_URL;
  }
  return {
    configured: missingEnv.length === 0 && redirectUriConfigured && isValidHttpUrl(cfg.authorizeUrl),
    missingEnv,
    authorizeBase,
    redirectUri: redirectUriConfigured ? cfg.redirectUri : "",
    redirectUriConfigured,
  };
}

export function isZhihuOAuthConfigured(env: EnvMap = process.env, req?: Request): boolean {
  return getZhihuOAuthStatus(env, req).configured;
}

/** 严格站内相对路径校验，阻断所有开放重定向（//evil、/\evil、协议头、控制字符等）。 */
export function sanitizeNextPath(next: string | null | undefined): string {
  if (!next || typeof next !== "string") return "/";
  const trimmed = next.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return "/";
  const basic = safeNextPath(trimmed);
  if (basic === "/" && trimmed !== "/") return "/";
  try {
    const parsed = new URL(basic, "https://kanshan.local");
    if (parsed.origin !== "https://kanshan.local") return "/";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

/**
 * 构造知乎官方 S3 授权页面 URL：
 * `https://openapi.zhihu.com/authorize?redirect_uri={encoded}&app_id={app_id}&response_type=code`
 * 若传入 16+ 位密码学随机数 state，一并附带以支持平台未来回传 state 时严格核验。
 */
export function buildZhihuAuthorizeUrl(
  state?: string,
  nextPath?: string | null,
  opts?: { expectedRedirectUri?: string; env?: EnvMap; req?: Request },
): { url: string; nextPath: string } {
  const env = opts?.env ?? process.env;
  const cfg = getZhihuOAuthConfig(env, opts?.req);
  const status = getZhihuOAuthStatus(env, opts?.req);
  if (!status.configured) {
    throw new Error(`Zhihu OAuth is not configured (missing: ${status.missingEnv.join(", ") || "invalid redirect URI"})`);
  }
  if (state !== undefined && state.trim().length < 16) {
    throw new Error("OAuth state must be a cryptographic nonce of at least 16 characters.");
  }
  if (opts?.expectedRedirectUri !== undefined && opts.expectedRedirectUri !== cfg.redirectUri) {
    throw new Error("redirect_uri mismatch: exact match with ZHIHU_OAUTH_REDIRECT_URI is required.");
  }
  const safeNext = sanitizeNextPath(nextPath);
  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("app_id", cfg.appId);
  url.searchParams.set("response_type", "code");
  if (cfg.scope) {
    url.searchParams.set("scope", cfg.scope);
  }
  if (state !== undefined) {
    url.searchParams.set("state", state.trim());
  }
  return { url: url.toString(), nextPath: safeNext };
}

function isValidIntentTimestamps(issuedAt: unknown, exp: unknown, now: number): { issuedAt: number; exp: number } | null {
  const ttlMs = ZHIHU_STATE_TTL_SEC * 1000;
  const hasIssuedAt = typeof issuedAt === "number" && Number.isFinite(issuedAt);
  const hasExp = typeof exp === "number" && Number.isFinite(exp);
  if (!hasIssuedAt && !hasExp) return null;
  if (hasIssuedAt) {
    if (issuedAt > now + 5_000) return null;
    if (now - issuedAt >= ttlMs) return null;
  }
  if (hasExp && exp <= now) return null;
  const normIssuedAt = hasIssuedAt ? issuedAt : (exp as number) - ttlMs;
  const normExp = hasExp ? (exp as number) : normIssuedAt + ttlMs;
  return { issuedAt: normIssuedAt, exp: normExp };
}

function normalizeRecentEntries(
  entries: readonly Partial<ZhihuIntentEntry>[] | undefined,
  now: number,
): ZhihuIntentEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const seen = new Set<string>();
  const valid: ZhihuIntentEntry[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const nonce = typeof raw.nonce === "string" && raw.nonce.length >= 16 ? raw.nonce : "";
    if (!nonce || seen.has(nonce)) continue;
    const ts = isValidIntentTimestamps(raw.issuedAt, raw.exp, now);
    if (!ts) continue;
    seen.add(nonce);
    valid.push({
      nonce,
      next: sanitizeNextPath(raw.next),
      issuedAt: ts.issuedAt,
      exp: ts.exp,
    });
  }
  valid.sort((a, b) => a.issuedAt - b.issuedAt);
  return valid.slice(-ZHIHU_MAX_CONCURRENT_INTENTS);
}

export function encodeZhihuIntentCookie(
  nonce: string,
  nextPath: string,
  now = Date.now(),
  env: EnvMap = process.env,
  priorEntries?: readonly ZhihuIntentEntry[],
): string {
  const safeNext = sanitizeNextPath(nextPath);
  const exp = now + ZHIHU_STATE_TTL_SEC * 1000;
  const currentEntry: ZhihuIntentEntry = { nonce, next: safeNext, issuedAt: now, exp };
  const mergedRecent = normalizeRecentEntries([...(priorEntries ?? []), currentEntry], now);
  const payload: ZhihuIntentPayload = {
    nonce,
    state: nonce,
    next: safeNext,
    issuedAt: now,
    exp,
    ...(mergedRecent.length > 1 ? { recent: mergedRecent } : {}),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = signZhihuStatePayload(payloadB64, env);
  return `${payloadB64}.${sigB64}`;
}

/** Backwards-compatible alias for encodeZhihuIntentCookie. */
export const encodeZhihuStateCookie = encodeZhihuIntentCookie;

export function decodeZhihuIntentCookie(
  raw: string | null | undefined,
  now = Date.now(),
  env: EnvMap = process.env,
): ZhihuIntentPayload | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0 || dot !== raw.lastIndexOf(".")) return null;
  const payloadB64 = raw.slice(0, dot);
  const sigB64 = raw.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;
  if (!verifyZhihuStateSignature(payloadB64, sigB64, env)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<ZhihuIntentPayload>;
    const nonce =
      typeof parsed.nonce === "string" && parsed.nonce.length >= 16
        ? parsed.nonce
        : typeof parsed.state === "string" && parsed.state.length >= 16
          ? parsed.state
          : "";
    if (!nonce) return null;

    const topTs = isValidIntentTimestamps(parsed.issuedAt, parsed.exp, now);
    const recentValid = normalizeRecentEntries(parsed.recent, now);
    if (!topTs && recentValid.length === 0) return null;

    const topEntry: ZhihuIntentEntry = topTs
      ? {
          nonce,
          next: sanitizeNextPath(parsed.next),
          issuedAt: topTs.issuedAt,
          exp: topTs.exp,
        }
      : recentValid[recentValid.length - 1];

    const allValid = normalizeRecentEntries([...recentValid, ...(topTs ? [topEntry] : [])], now);
    return {
      nonce: topEntry.nonce,
      state: topEntry.nonce,
      next: topEntry.next,
      issuedAt: topEntry.issuedAt,
      exp: topEntry.exp,
      ...(allValid.length > 1 ? { recent: allValid } : {}),
    };
  } catch {
    return null;
  }
}

/** Backwards-compatible alias for decodeZhihuIntentCookie. */
export const decodeZhihuStateCookie = decodeZhihuIntentCookie;

const FALLBACK_SECRET_KEY = "zhihu_oauth_fallback_secret";
let cachedFallbackSecret: string | null = null;
let cachedFallbackDbRef: unknown = null;

/**
 * 未配置显式 OAuth HMAC 密钥时，生成密码学随机 32 字节密钥并持久化写入 SQLite kv_store 表，
 * 避免依赖可预测的 process.cwd() 哈希，且重启或多进程间保持一致。
 */
export function getPersistedOAuthFallbackSecret(): string {
  try {
    const conn = db();
    if (cachedFallbackSecret && cachedFallbackDbRef === conn) {
      return cachedFallbackSecret;
    }
    conn.exec(
      "CREATE TABLE IF NOT EXISTS kv_store (key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at INTEGER NOT NULL)",
    );
    const existing = conn
      .prepare("SELECT value FROM kv_store WHERE key = ?")
      .get(FALLBACK_SECRET_KEY) as { value?: string } | undefined;
    if (existing?.value && existing.value.length >= 64) {
      cachedFallbackSecret = String(existing.value);
      cachedFallbackDbRef = conn;
      return cachedFallbackSecret;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    conn
      .prepare("INSERT OR IGNORE INTO kv_store (key, value, created_at) VALUES (?, ?, ?)")
      .run(FALLBACK_SECRET_KEY, generated, Date.now());
    const saved = conn
      .prepare("SELECT value FROM kv_store WHERE key = ?")
      .get(FALLBACK_SECRET_KEY) as { value?: string } | undefined;
    const secret = saved?.value ? String(saved.value) : generated;
    cachedFallbackSecret = secret;
    cachedFallbackDbRef = conn;
    return secret;
  } catch {
    if (!cachedFallbackSecret) {
      cachedFallbackSecret = crypto.randomBytes(32).toString("hex");
    }
    return cachedFallbackSecret;
  }
}

function stateSigningSecret(env: EnvMap = process.env): string {
  const explicit = (
    env.ZHIHU_OAUTH_STATE_SECRET ||
    env.AUTH_SESSION_SECRET ||
    env.ZHIHU_OAUTH_APP_KEY ||
    env.ZHIHU_OAUTH_CLIENT_SECRET ||
    env.ZHIHU_OAUTH_APP_SECRET ||
    ""
  ).trim();
  return explicit || getPersistedOAuthFallbackSecret();
}

function signZhihuStatePayload(payloadB64: string, env: EnvMap = process.env): string {
  return crypto
    .createHmac("sha256", stateSigningSecret(env))
    .update(payloadB64, "utf8")
    .digest("base64url");
}

function verifyZhihuStateSignature(payloadB64: string, sigB64: string, env: EnvMap = process.env): boolean {
  try {
    const expected = crypto
      .createHmac("sha256", stateSigningSecret(env))
      .update(payloadB64, "utf8")
      .digest();
    const provided = Buffer.from(sigB64, "base64url");
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  } catch {
    return false;
  }
}

export function verifyZhihuState(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length < 16) return false;
  return crypto.timingSafeEqual(a, b);
}

export function readAllCookiesFromHeader(cookieHeader: string | null | undefined, name: string): string[] {
  if (!cookieHeader) return [];
  const out: string[] = [];
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) out.push(part.slice(eq + 1).trim());
  }
  return out;
}

export function readCookieFromHeader(cookieHeader: string | null | undefined, name: string): string | null {
  return readAllCookiesFromHeader(cookieHeader, name)[0] ?? null;
}

function collectValidIntentEntriesFromRequest(
  req: Request,
  now: number,
  env: EnvMap,
): ZhihuIntentEntry[] {
  const rawValues = readAllCookiesFromHeader(req.headers.get("cookie"), ZHIHU_INTENT_COOKIE);
  const collected: ZhihuIntentEntry[] = [];
  for (const raw of rawValues) {
    const decoded = decodeZhihuIntentCookie(raw, now, env);
    if (!decoded) continue;
    if (decoded.recent?.length) {
      collected.push(...decoded.recent);
    } else {
      collected.push({
        nonce: decoded.nonce,
        next: decoded.next,
        issuedAt: decoded.issuedAt,
        exp: decoded.exp,
      });
    }
  }
  return normalizeRecentEntries(collected, now);
}

/** Detect speculative browser/WeChat XWEB prefetch or HEAD probes so they never overwrite or consume single-use OAuth state/code. */
export function isOAuthPrefetchRequest(req: Request): boolean {
  if (req.method === "HEAD") return true;
  const purpose = (
    req.headers.get("sec-purpose") ||
    req.headers.get("purpose") ||
    req.headers.get("x-purpose") ||
    req.headers.get("x-moz") ||
    ""
  ).toLowerCase();
  return purpose.includes("prefetch") || purpose.includes("preview") || purpose.includes("prerender");
}

function intentSecureFlag(req?: Request, env: EnvMap = process.env): string {
  const override = env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "1" || override === "true") return "; Secure";
  if (override === "0" || override === "false") return "";
  return isHttpsRequest(req) ? "; Secure" : "";
}

export function zhihuIntentSetCookie(
  nonce: string,
  nextPath: string,
  env: EnvMap = process.env,
  req?: Request,
  priorEntries?: readonly ZhihuIntentEntry[],
): string {
  const val = encodeZhihuIntentCookie(nonce, nextPath, Date.now(), env, priorEntries);
  const secure = intentSecureFlag(req, env);
  return `${ZHIHU_INTENT_COOKIE}=${val}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${ZHIHU_STATE_TTL_SEC}`;
}

/** Backwards-compatible alias for zhihuIntentSetCookie. */
export const zhihuStateSetCookie = zhihuIntentSetCookie;

export function clearZhihuIntentSetCookie(req?: Request, env: EnvMap = process.env): string {
  const secure = intentSecureFlag(req, env);
  return `${ZHIHU_INTENT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=0`;
}

/** Backwards-compatible alias for clearZhihuIntentSetCookie. */
export const clearZhihuStateSetCookie = clearZhihuIntentSetCookie;

/**
 * 换取知乎 OAuth Access Token：
 * - POST https://openapi.zhihu.com/access_token
 * - Content-Type: application/x-www-form-urlencoded
 * - 表单字段：app_id、app_key、grant_type=authorization_code、redirect_uri、code
 * - 实测协议偏差 #3：code=20000 表示成功，优先检查 access_token 是否存在！
 */
export async function exchangeZhihuCodeForToken(
  code: string,
  fetchImpl: typeof fetch = fetch,
  env: EnvMap = process.env,
  req?: Request,
): Promise<ZhihuTokenResponse> {
  const cfg = getZhihuOAuthConfig(env, req);
  if (!isZhihuOAuthConfigured(env, req)) {
    throw new Error("Zhihu OAuth is not configured.");
  }
  const cleanCode = code.trim();
  if (!cleanCode) {
    throw new Error("Authorization code is required.");
  }
  const body = new URLSearchParams({
    app_id: cfg.appId,
    app_key: cfg.appKey,
    grant_type: "authorization_code",
    redirect_uri: cfg.redirectUri,
    code: cleanCode,
  });
  const res = await fetchImpl(cfg.tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`Zhihu token exchange failed (HTTP ${res.status}).`);
  }
  let raw: Record<string, unknown>;
  try {
    const parsed = await res.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("non-object token payload");
    }
    raw = parsed as Record<string, unknown>;
  } catch {
    throw new Error("Zhihu token response is not valid JSON.");
  }

  const nestedData =
    raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : null;
  const data = nestedData ?? raw;

  // Deviation #3: check access_token FIRST; code: 20000 is SUCCESS on live Zhihu!
  const accessToken =
    typeof data.access_token === "string" && data.access_token.trim()
      ? data.access_token.trim()
      : typeof raw.access_token === "string" && raw.access_token.trim()
        ? raw.access_token.trim()
        : "";

  if (!accessToken) {
    const errCode = raw.code ?? data.code;
    throw new Error(
      errCode !== undefined
        ? `Zhihu token response missing access_token (code ${String(errCode)}).`
        : "Zhihu token response missing access_token.",
    );
  }

  const tokenType =
    typeof data.token_type === "string"
      ? data.token_type
      : typeof raw.token_type === "string"
        ? raw.token_type
        : undefined;
  const expiresInRaw = data.expires_in ?? raw.expires_in;
  const expiresIn =
    typeof expiresInRaw === "number" && Number.isFinite(expiresInRaw)
      ? expiresInRaw
      : typeof expiresInRaw === "string" && /^\d+$/.test(expiresInRaw)
        ? Number(expiresInRaw)
        : undefined;
  const scope =
    typeof data.scope === "string" ? data.scope : typeof raw.scope === "string" ? raw.scope : undefined;
  const openId =
    typeof data.openid === "string"
      ? data.openid
      : typeof data.open_id === "string"
        ? data.open_id
        : undefined;

  return {
    accessToken,
    tokenType,
    expiresIn,
    scope,
    openId,
  };
}

/**
 * 在 JSON.parse 之前将原始响应文本中的 int64 数字型 "uid"（如 969570047710216203）无损转为字符串，
 * 避免 JavaScript IEEE-754 Number 超过 MAX_SAFE_INTEGER 后末尾精度丢失。
 * 正则按 JSON 字符串字面量完整跳过字符串值，不会误伤 description/headline 内的文本内容。
 */
export function preserveInt64UidInJson(rawText: string): string {
  return rawText.replace(
    /"(?:\\.|[^"\\])*"(?:\s*:\s*(-?\d+)(?=\s*[,}\]]))?/g,
    (match, numLiteral: string | undefined) => {
      if (numLiteral === undefined) return match;
      const keyMatch = match.match(/^"([^"]+)"\s*:/);
      if (keyMatch && keyMatch[1] === "uid") {
        return `"uid":"${numLiteral}"`;
      }
      return match;
    },
  );
}

function isZhihuSuccessCode(code: unknown): boolean {
  if (code === undefined || code === null) return true;
  return code === 20000 || code === 0 || code === "20000" || code === "0";
}

/**
 * 解析 GET https://openapi.zhihu.com/user 原始响应文本：
 * - 无损提取 int64 uid 字符串；
 * - 接受 code === 20000（或 0 / 缺失），拒绝 HTTP 200 错误体（如 {"code":404,"data":"User don't exist"}）；
 * - 拒绝同时缺失 uid 与 hash_id 的无效响应。
 */
export function parseZhihuUserProfileRaw(rawText: string): ZhihuUserProfile {
  const losslessText = preserveInt64UidInJson(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(losslessText);
  } catch {
    throw new Error("Zhihu userinfo response is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Zhihu userinfo response must be a JSON object.");
  }
  const raw = parsed as Record<string, unknown>;

  if (!isZhihuSuccessCode(raw.code)) {
    throw new Error(`Zhihu userinfo returned error code ${String(raw.code)}.`);
  }
  if (raw.error) {
    throw new Error("Zhihu userinfo returned an error payload.");
  }

  const nestedData =
    raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : null;
  const data = nestedData ?? raw;

  if (!isZhihuSuccessCode(data.code)) {
    throw new Error(`Zhihu userinfo data returned error code ${String(data.code)}.`);
  }

  if (
    data.is_realname === false ||
    data.realname_verified === false ||
    data.phone_verified === false ||
    data.is_verified_phone === false
  ) {
    throw new Error("Zhihu account_unverified: real-name or phone verification required.");
  }

  const uidCandidate = data.uid ?? data.id;
  const uidStr =
    uidCandidate !== undefined && uidCandidate !== null && String(uidCandidate).trim()
      ? String(uidCandidate).trim()
      : "";
  const hashId = typeof data.hash_id === "string" && data.hash_id.trim() ? data.hash_id.trim() : undefined;

  if (!uidStr && !hashId) {
    throw new Error("Zhihu profile response missing user identifier (uid / hash_id).");
  }

  const canonicalUid = uidStr || hashId!;
  const urlToken = typeof data.url_token === "string" && data.url_token.trim() ? data.url_token.trim() : undefined;
  const fullname = (
    (typeof data.fullname === "string" && data.fullname.trim()) ||
    (typeof data.name === "string" && data.name.trim()) ||
    (typeof data.nickname === "string" && data.nickname.trim()) ||
    urlToken ||
    `知乎用户 ${canonicalUid.slice(0, 8)}`
  ).slice(0, 40);

  const avatarPath = sanitizeAvatarUrl(data.avatar_path) ?? sanitizeAvatarUrl(data.avatar_url);
  const headline =
    typeof data.headline === "string" && data.headline.trim()
      ? data.headline.trim().slice(0, 120)
      : undefined;
  const description =
    typeof data.description === "string" && data.description.trim()
      ? data.description.trim().slice(0, 400)
      : undefined;
  const gender = typeof data.gender === "string" && data.gender.trim() ? data.gender.trim() : undefined;
  const profileUrl = sanitizeAvatarUrl(data.url);

  return {
    uid: canonicalUid,
    ...(hashId ? { hashId } : {}),
    ...(urlToken ? { urlToken } : {}),
    fullname,
    name: fullname,
    ...(gender ? { gender } : {}),
    ...(headline ? { headline } : {}),
    ...(description ? { description } : {}),
    ...(avatarPath ? { avatarPath, avatarUrl: avatarPath } : {}),
    ...(profileUrl ? { profileUrl } : {}),
  };
}

/**
 * 获取当前授权知乎用户基础信息：
 * - GET https://openapi.zhihu.com/user
 * - 仅传 Authorization: Bearer <access_token>（无需 ZHIHU_ACCESS_SECRET）
 */
export async function fetchZhihuUserProfile(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  env: EnvMap = process.env,
): Promise<ZhihuUserProfile> {
  const cfg = getZhihuOAuthConfig(env);
  const cleanToken = accessToken.trim();
  if (!cleanToken) {
    throw new Error("Access token is required.");
  }
  const res = await fetchImpl(cfg.userinfoUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    throw new Error(`Zhihu userinfo request failed (HTTP ${res.status}).`);
  }
  const rawText = await res.text();
  return parseZhihuUserProfileRaw(rawText);
}

function zhihuUsernameFor(uid: string): string {
  const safe = uid.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (safe.length >= 2 && safe.length <= 24) return `zhihu_${safe}`;
  const digest = crypto.createHash("sha256").update(uid).digest("hex").slice(0, 16);
  return `zhihu_${digest}`;
}

/**
 * 将知乎 OAuth 用户幂等写入 users 表：
 * - 持久化无损字符串 uid (zhihu_uid)、hash_id (zhihu_hash_id)、fullname (display_name)、avatar_path (avatar_url)、headline；
 * - 自动兼容 v13 / v14 / v17 表结构。
 */
export function upsertZhihuUser(profile: ZhihuUserProfile): AuthUser {
  const conn = db();
  const cols = new Set(conn.prepare("PRAGMA table_info(users)").all().map((r) => String(r.name)));
  const hasZhihuUid = cols.has("zhihu_uid");
  const hasZhihuHashId = cols.has("zhihu_hash_id");
  const hasAuthProvider = cols.has("auth_provider");
  const hasAvatarUrl = cols.has("avatar_url");
  const hasHeadline = cols.has("headline");

  const username = zhihuUsernameFor(profile.uid);
  const displayName = (profile.fullname || profile.name).trim().slice(0, 40) || username;
  const avatarUrl = profile.avatarPath ?? profile.avatarUrl ?? null;
  const headline = profile.headline?.trim().slice(0, 120) || null;
  const hashId = profile.hashId?.trim() || null;

  let existing: Record<string, unknown> | undefined;
  if (hasZhihuUid && hasZhihuHashId && hashId) {
    existing = conn
      .prepare(
        "SELECT id, username, display_name, role, zhihu_uid, zhihu_hash_id, avatar_url, headline FROM users WHERE zhihu_uid = ? OR zhihu_hash_id = ? OR username = ? LIMIT 1",
      )
      .get(profile.uid, hashId, username) as Record<string, unknown> | undefined;
  } else if (hasZhihuUid) {
    existing = conn
      .prepare("SELECT id, username, display_name, role, zhihu_uid FROM users WHERE zhihu_uid = ? OR username = ? LIMIT 1")
      .get(profile.uid, username) as Record<string, unknown> | undefined;
  } else {
    existing = conn
      .prepare("SELECT id, username, display_name, role FROM users WHERE username = ? LIMIT 1")
      .get(username) as Record<string, unknown> | undefined;
  }

  if (existing) {
    const id = String(existing.id);
    const sets: string[] = ["display_name = ?"];
    const params: (string | number | null)[] = [displayName];
    if (hasZhihuUid) {
      sets.push("zhihu_uid = COALESCE(zhihu_uid, ?)");
      params.push(profile.uid);
    }
    if (hasZhihuHashId && hashId) {
      sets.push("zhihu_hash_id = COALESCE(zhihu_hash_id, ?)");
      params.push(hashId);
    }
    if (hasAuthProvider) {
      sets.push("auth_provider = 'zhihu'");
    }
    if (hasAvatarUrl && avatarUrl) {
      sets.push("avatar_url = ?");
      params.push(avatarUrl);
    }
    if (hasHeadline && headline) {
      sets.push("headline = ?");
      params.push(headline);
    }
    params.push(id);
    conn.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...params);

    const finalAvatar =
      avatarUrl || (typeof existing.avatar_url === "string" && existing.avatar_url.trim() ? existing.avatar_url.trim() : undefined);
    const finalHeadline =
      headline || (typeof existing.headline === "string" && existing.headline.trim() ? existing.headline.trim() : undefined);

    return {
      id,
      username: String(existing.username),
      displayName,
      role: existing.role === "admin" ? "admin" : "owner",
      ...(finalAvatar ? { avatarUrl: finalAvatar } : {}),
      ...(finalHeadline ? { headline: finalHeadline } : {}),
      authProvider: "zhihu",
    };
  }

  const id = crypto.randomBytes(10).toString("hex");
  const randomSecret = crypto.randomBytes(24).toString("hex");
  const passwordHash = hashPassword(randomSecret);
  const now = Date.now();

  const insertCols = ["id", "username", "password_hash", "display_name", "role", "created_at"];
  const insertVals: (string | number | null)[] = [id, username, passwordHash, displayName, "owner", now];
  if (hasZhihuUid) {
    insertCols.push("zhihu_uid");
    insertVals.push(profile.uid);
  }
  if (hasZhihuHashId) {
    insertCols.push("zhihu_hash_id");
    insertVals.push(hashId);
  }
  if (hasAuthProvider) {
    insertCols.push("auth_provider");
    insertVals.push("zhihu");
  }
  if (hasAvatarUrl) {
    insertCols.push("avatar_url");
    insertVals.push(avatarUrl);
  }
  if (hasHeadline) {
    insertCols.push("headline");
    insertVals.push(headline);
  }

  const placeholders = insertCols.map(() => "?").join(", ");
  conn.prepare(`INSERT INTO users (${insertCols.join(", ")}) VALUES (${placeholders})`).run(...insertVals);

  return {
    id,
    username,
    displayName,
    role: "owner",
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(headline ? { headline } : {}),
    authProvider: "zhihu",
  };
}

/** 处理 /api/auth/zhihu/start 请求（未配置时优雅重定向或 503 JSON；已配置时签发短期 HttpOnly intent Cookie 并 302 跳转至 openapi.zhihu.com/authorize）。 */
export function handleZhihuStart(req: Request, env: EnvMap = process.env): Response {
  if (isOAuthPrefetchRequest(req)) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const url = new URL(req.url);
  const nextPath = sanitizeNextPath(url.searchParams.get("next"));
  const status = getZhihuOAuthStatus(env, req);
  if (!status.configured) {
    const accept = (req.headers.get("accept") ?? "").toLowerCase();
    const wantsJson = accept.includes("application/json") && !accept.includes("text/html");
    if (wantsJson) {
      return Response.json(
        {
          configured: false,
          error: "Zhihu OAuth is not configured on this server.",
          missingEnv: status.missingEnv,
          setupHint: "Set ZHIHU_OAUTH_APP_ID, ZHIHU_OAUTH_APP_KEY, and ZHIHU_OAUTH_REDIRECT_URI in .env.local.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/login?zhihu_oauth=unconfigured",
        "Cache-Control": "no-store",
      },
    });
  }
  const priorEntries = collectValidIntentEntriesFromRequest(req, Date.now(), env);
  const nonce = crypto.randomBytes(24).toString("hex");
  const { url: authorizeUrl } = buildZhihuAuthorizeUrl(nonce, nextPath, { env, req });
  const headers = new Headers({
    Location: authorizeUrl,
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", zhihuIntentSetCookie(nonce, nextPath, env, req, priorEntries));
  return new Response(null, { status: 302, headers });
}

function safeOAuthErrorReason(raw: string | null | undefined, fallback = "oauth_failed"): string {
  if (!raw) return fallback;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return cleaned || fallback;
}

function zhihuErrorRedirect(reason: string, clearHeaders: Headers): Response {
  const headers = new Headers(clearHeaders);
  headers.set("Location", `/login?zhihu_oauth=error&reason=${encodeURIComponent(safeOAuthErrorReason(reason))}`);
  return new Response(null, { status: 302, headers });
}

function classifyProviderErrorReason(providerError: string, errorDesc?: string | null): string {
  const combined = `${providerError} ${errorDesc ?? ""}`;
  if (/unverif|real.?name|phone|mobile|bind|实名|手机/i.test(combined)) return "account_unverified";
  if (/denied|cancel/i.test(providerError)) return "access_denied";
  return safeOAuthErrorReason(providerError, "provider_error");
}

function classifyUpstreamErrorReason(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (/account_unverified|unverif|real.?name|phone|mobile|实名|手机|HTTP 403/i.test(message)) {
    return "account_unverified";
  }
  if (/token/i.test(message)) return "token_exchange_failed";
  return "upstream_error";
}

/**
 * 处理 /api/auth/zhihu/callback 请求：
 * - 偏差 #1：优先读取 authorization_code，兼容 code；
 * - 偏差 #2：知乎线上回调不返 state。始终读取并立即销毁一次性 kanshan_zhihu_oauth_intent Cookie；
 *   若 URL 携带 state 则严格比对 intent.nonce；若省略 state 则要求签名且 10 分钟内的有效 intent Cookie 存在；
 * - 仅在服务端使用 access_token，绝不将其写入 Cookie、URL、客户端 JSON 或日志。
 */
export async function handleZhihuCallback(
  req: Request,
  fetchImpl: typeof fetch = fetch,
  env: EnvMap = process.env,
): Promise<Response> {
  if (isOAuthPrefetchRequest(req)) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const clearCookieHeader = clearZhihuIntentSetCookie(req, env);
  const clearHeaders = new Headers({ "Cache-Control": "no-store" });
  clearHeaders.append("Set-Cookie", clearCookieHeader);

  const reqUrl = new URL(req.url);
  const providerError = reqUrl.searchParams.get("error");
  if (providerError) {
    const reason = classifyProviderErrorReason(providerError, reqUrl.searchParams.get("error_description"));
    return zhihuErrorRedirect(reason, clearHeaders);
  }

  if (!isZhihuOAuthConfigured(env, req)) {
    const headers = new Headers(clearHeaders);
    headers.set("Location", "/login?zhihu_oauth=unconfigured");
    return new Response(null, { status: 302, headers });
  }

  // Always validate the signed, short-lived (<10m) login-intent cookie(s) — tolerates duplicate Cookie header entries
  // and concurrent /start nonces (up to 4 within the 10-minute window) without weakening CSRF verification.
  const validEntries = collectValidIntentEntriesFromRequest(req, Date.now(), env);
  if (validEntries.length === 0) {
    return zhihuErrorRedirect("invalid_state", clearHeaders);
  }

  // Deviation #2: If `state` query param IS present, verify strictly in constant time against our signed nonces.
  // If `state` is ABSENT (verified live Zhihu behavior), the fresh signed intent cookie protects against unsolicited CSRF.
  let matchedIntent: ZhihuIntentEntry | undefined;
  if (reqUrl.searchParams.has("state")) {
    const stateParam = reqUrl.searchParams.get("state");
    matchedIntent = validEntries.find((entry) => verifyZhihuState(stateParam, entry.nonce));
    if (!matchedIntent) {
      return zhihuErrorRedirect("invalid_state", clearHeaders);
    }
  } else {
    matchedIntent = validEntries[validEntries.length - 1];
  }
  const intent = matchedIntent;

  // Deviation #1: Read `authorization_code` first, fall back to `code`.
  const authCode = (reqUrl.searchParams.get("authorization_code") ?? reqUrl.searchParams.get("code") ?? "").trim();
  if (!authCode) {
    return zhihuErrorRedirect("missing_code", clearHeaders);
  }

  let profile: ZhihuUserProfile;
  try {
    const tokenRes = await exchangeZhihuCodeForToken(authCode, fetchImpl, env, req);
    profile = await fetchZhihuUserProfile(tokenRes.accessToken, fetchImpl, env);
  } catch (err) {
    return zhihuErrorRedirect(classifyUpstreamErrorReason(err), clearHeaders);
  }

  const prevUser = resolveAuthSession(req);
  const user = upsertZhihuUser(profile);
  const sid = readSessionId(req);
  const anonClaimed = sid ? claimAnonymousHomesForUser(sid, user.id) : 0;
  const judgeMigrated =
    prevUser && isJudgeUser(prevUser) && prevUser.id !== user.id
      ? migrateJudgeHomesToUser(prevUser.id, user.id)
      : 0;
  const claimedHomesCount = anonClaimed + judgeMigrated;
  const { token } = createAuthSession(user.id, true);
  let safeNext = sanitizeNextPath(intent.next);
  if (claimedHomesCount > 0) {
    try {
      const nextUrl = new URL(safeNext, "https://kanshan.local");
      nextUrl.searchParams.set("claimed", String(claimedHomesCount));
      safeNext = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
    } catch {
      // keep safeNext unchanged
    }
  }
  const redirect = new Response(null, {
    status: 302,
    headers: {
      Location: safeNext,
      "Cache-Control": "no-store",
    },
  });
  const authed = withAuthCookie(redirect, token, true, req);
  const finalHeaders = new Headers(authed.headers);
  finalHeaders.append("Set-Cookie", clearCookieHeader);
  return new Response(null, { status: 302, headers: finalHeaders });
}
