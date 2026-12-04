// 知乎 OAuth 2.0 适配层（环境变量驱动，零硬编码密钥，支持单测注入 fetchImpl）。
// 兼容当前 Migration v13 的 users 表，也自动兼容未来合入 zhihu_uid 列后的表结构。
import crypto from "node:crypto";
import {
  createAuthSession,
  hashPassword,
  isJudgeUser,
  resolveAuthSession,
  safeNextPath,
  withAuthCookie,
  type AuthUser,
} from "./auth";
import { db } from "./db";
import { claimAnonymousHomesForUser, migrateJudgeHomesToUser } from "./home/store";
import { readSessionId } from "./session";

export const ZHIHU_STATE_COOKIE = "kanshan_zhihu_state";
export const ZHIHU_STATE_TTL_SEC = 600; // 10 minutes
export const DEFAULT_ZHIHU_AUTHORIZE_URL = "https://www.zhihu.com/oauth/authorize";
export const DEFAULT_ZHIHU_TOKEN_URL = "https://www.zhihu.com/oauth/token";
export const DEFAULT_ZHIHU_USERINFO_URL = "https://www.zhihu.com/api/v4/me";
export const DEFAULT_ZHIHU_SCOPE = "read";

export type ZhihuOAuthConfig = {
  appId: string;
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
  uid: string;
  urlToken?: string;
  name: string;
  headline?: string;
  avatarUrl?: string;
};

export type ZhihuStatePayload = {
  state: string;
  next: string;
  exp: number;
};

function isValidHttpUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.hash;
  } catch {
    return false;
  }
}

export type EnvMap = Record<string, string | undefined>;

export function getZhihuOAuthConfig(env: EnvMap = process.env): ZhihuOAuthConfig {
  return {
    appId: (env.ZHIHU_OAUTH_APP_ID ?? env.ZHIHU_OAUTH_CLIENT_ID ?? "").trim(),
    appSecret: (env.ZHIHU_OAUTH_APP_SECRET ?? env.ZHIHU_OAUTH_CLIENT_SECRET ?? "").trim(),
    redirectUri: (env.ZHIHU_OAUTH_REDIRECT_URI ?? "").trim(),
    authorizeUrl: (env.ZHIHU_OAUTH_AUTHORIZE_URL ?? "").trim() || DEFAULT_ZHIHU_AUTHORIZE_URL,
    tokenUrl: (env.ZHIHU_OAUTH_TOKEN_URL ?? "").trim() || DEFAULT_ZHIHU_TOKEN_URL,
    userinfoUrl: (env.ZHIHU_OAUTH_USERINFO_URL ?? "").trim() || DEFAULT_ZHIHU_USERINFO_URL,
    scope: (env.ZHIHU_OAUTH_SCOPE ?? "").trim() || DEFAULT_ZHIHU_SCOPE,
  };
}

/** 对外暴露的配置健康状态：绝不泄露 appSecret 或敏感凭证。 */
export function getZhihuOAuthStatus(env: EnvMap = process.env): ZhihuOAuthStatus {
  const cfg = getZhihuOAuthConfig(env);
  const missingEnv: string[] = [];
  if (!cfg.appId) missingEnv.push("ZHIHU_OAUTH_APP_ID");
  if (!cfg.appSecret) missingEnv.push("ZHIHU_OAUTH_APP_SECRET");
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
    redirectUriConfigured,
  };
}

export function isZhihuOAuthConfigured(env: EnvMap = process.env): boolean {
  return getZhihuOAuthStatus(env).configured;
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

export function buildZhihuAuthorizeUrl(
  state: string,
  nextPath?: string | null,
  opts?: { expectedRedirectUri?: string; env?: EnvMap },
): { url: string; nextPath: string } {
  const env = opts?.env ?? process.env;
  const cfg = getZhihuOAuthConfig(env);
  const status = getZhihuOAuthStatus(env);
  if (!status.configured) {
    throw new Error(`Zhihu OAuth is not configured (missing: ${status.missingEnv.join(", ") || "invalid redirect URI"})`);
  }
  if (!state || state.trim().length < 16) {
    throw new Error("OAuth state must be a cryptographic nonce of at least 16 characters.");
  }
  if (opts?.expectedRedirectUri !== undefined && opts.expectedRedirectUri !== cfg.redirectUri) {
    throw new Error("redirect_uri mismatch: exact match with ZHIHU_OAUTH_REDIRECT_URI is required.");
  }
  const safeNext = sanitizeNextPath(nextPath);
  const url = new URL(cfg.authorizeUrl);
  url.searchParams.set("client_id", cfg.appId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("scope", cfg.scope);
  url.searchParams.set("state", state);
  return { url: url.toString(), nextPath: safeNext };
}

export function encodeZhihuStateCookie(
  state: string,
  nextPath: string,
  now = Date.now(),
  env: EnvMap = process.env,
): string {
  const payload: ZhihuStatePayload = {
    state,
    next: sanitizeNextPath(nextPath),
    exp: now + ZHIHU_STATE_TTL_SEC * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sigB64 = signZhihuStatePayload(payloadB64, env);
  return `${payloadB64}.${sigB64}`;
}

export function decodeZhihuStateCookie(
  raw: string | null | undefined,
  now = Date.now(),
  env: EnvMap = process.env,
): ZhihuStatePayload | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0 || dot !== raw.lastIndexOf(".")) return null;
  const payloadB64 = raw.slice(0, dot);
  const sigB64 = raw.slice(dot + 1);
  if (!payloadB64 || !sigB64) return null;
  if (!verifyZhihuStateSignature(payloadB64, sigB64, env)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<ZhihuStatePayload>;
    if (
      typeof parsed.state !== "string" ||
      parsed.state.length < 16 ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }
    return {
      state: parsed.state,
      next: sanitizeNextPath(parsed.next),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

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
    env.ZHIHU_OAUTH_STATE_SECRET ??
    env.AUTH_SESSION_SECRET ??
    env.ZHIHU_OAUTH_APP_SECRET ??
    env.ZHIHU_OAUTH_CLIENT_SECRET ??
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

export function readCookieFromHeader(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function zhihuStateSetCookie(state: string, nextPath: string, env: EnvMap = process.env): string {
  const val = encodeZhihuStateCookie(state, nextPath, Date.now(), env);
  return `${ZHIHU_STATE_COOKIE}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ZHIHU_STATE_TTL_SEC}`;
}

export function clearZhihuStateSetCookie(): string {
  return `${ZHIHU_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function exchangeZhihuCodeForToken(
  code: string,
  fetchImpl: typeof fetch = fetch,
  env: EnvMap = process.env,
): Promise<ZhihuTokenResponse> {
  const cfg = getZhihuOAuthConfig(env);
  if (!isZhihuOAuthConfigured(env)) {
    throw new Error("Zhihu OAuth is not configured.");
  }
  const cleanCode = code.trim();
  if (!cleanCode) {
    throw new Error("Authorization code is required.");
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: cleanCode,
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    redirect_uri: cfg.redirectUri,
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
  const raw = (await res.json()) as Record<string, unknown>;
  const data = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const accessToken = typeof data.access_token === "string" ? data.access_token.trim() : "";
  if (!accessToken) {
    throw new Error("Zhihu token response missing access_token.");
  }
  return {
    accessToken,
    tokenType: typeof data.token_type === "string" ? data.token_type : undefined,
    expiresIn: typeof data.expires_in === "number" ? data.expires_in : undefined,
    scope: typeof data.scope === "string" ? data.scope : undefined,
    openId: typeof data.openid === "string" ? data.openid : typeof data.open_id === "string" ? data.open_id : undefined,
  };
}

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
  const raw = (await res.json()) as Record<string, unknown>;
  const data = (raw.data && typeof raw.data === "object" ? raw.data : raw) as Record<string, unknown>;
  const uidRaw = data.id ?? data.uid ?? data.open_id ?? data.url_token;
  const uid = uidRaw !== undefined && uidRaw !== null ? String(uidRaw).trim() : "";
  if (
    data.is_realname === false ||
    data.realname_verified === false ||
    data.phone_verified === false ||
    data.is_verified_phone === false
  ) {
    throw new Error("Zhihu account_unverified: real-name or phone verification required.");
  }
  if (!uid) {
    throw new Error("Zhihu profile response missing user identifier.");
  }
  const urlToken = typeof data.url_token === "string" && data.url_token.trim() ? data.url_token.trim() : undefined;
  const name =
    (typeof data.name === "string" && data.name.trim()) ||
    (typeof data.nickname === "string" && data.nickname.trim()) ||
    urlToken ||
    `知乎用户 ${uid.slice(0, 8)}`;
  return {
    uid,
    urlToken,
    name: name.slice(0, 40),
    headline: typeof data.headline === "string" ? data.headline.trim().slice(0, 120) : undefined,
    avatarUrl: typeof data.avatar_url === "string" ? data.avatar_url.trim() : undefined,
  };
}

function zhihuUsernameFor(uid: string): string {
  const safe = uid.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (safe.length >= 2 && safe.length <= 24) return `zhihu_${safe}`;
  const digest = crypto.createHash("sha256").update(uid).digest("hex").slice(0, 16);
  return `zhihu_${digest}`;
}

/**
 * 将知乎 OAuth 用户幂等写入 users 表：
 * - 优先绑定 Migration v14 新增的 users.zhihu_uid 与 users.auth_provider='zhihu' 列；
 * - 若运行在旧版 v13 表结构上，则自动降级为按 zhihu_<uid> 用户名匹配与写入。
 */
export function upsertZhihuUser(profile: ZhihuUserProfile): AuthUser {
  const conn = db();
  const cols = new Set(conn.prepare("PRAGMA table_info(users)").all().map((r) => String(r.name)));
  const hasZhihuUid = cols.has("zhihu_uid");
  const hasAuthProvider = cols.has("auth_provider");
  const username = zhihuUsernameFor(profile.uid);
  const displayName = profile.name.trim().slice(0, 40) || username;

  let existing: Record<string, unknown> | undefined;
  if (hasZhihuUid) {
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
    if (hasZhihuUid && hasAuthProvider) {
      conn
        .prepare("UPDATE users SET display_name = ?, zhihu_uid = COALESCE(zhihu_uid, ?), auth_provider = 'zhihu' WHERE id = ?")
        .run(displayName, profile.uid, id);
    } else if (hasZhihuUid) {
      conn.prepare("UPDATE users SET display_name = ?, zhihu_uid = COALESCE(zhihu_uid, ?) WHERE id = ?").run(displayName, profile.uid, id);
    } else {
      conn.prepare("UPDATE users SET display_name = ? WHERE id = ?").run(displayName, id);
    }
    return {
      id,
      username: String(existing.username),
      displayName,
      role: existing.role === "admin" ? "admin" : "owner",
    };
  }

  const id = crypto.randomBytes(10).toString("hex");
  const randomSecret = crypto.randomBytes(24).toString("hex");
  const passwordHash = hashPassword(randomSecret);
  const now = Date.now();
  if (hasZhihuUid && hasAuthProvider) {
    conn
      .prepare(
        "INSERT INTO users (id, username, password_hash, display_name, role, created_at, zhihu_uid, auth_provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, username, passwordHash, displayName, "owner", now, profile.uid, "zhihu");
  } else if (hasZhihuUid) {
    conn
      .prepare(
        "INSERT INTO users (id, username, password_hash, display_name, role, created_at, zhihu_uid) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, username, passwordHash, displayName, "owner", now, profile.uid);
  } else {
    conn
      .prepare("INSERT INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, username, passwordHash, displayName, "owner", now);
  }
  return { id, username, displayName, role: "owner" };
}

/** 处理 /api/auth/zhihu/start 请求（未配置时给出友好重定向或 503 JSON，已配置时签发防 CSRF state Cookie 并 302 跳转）。 */
export function handleZhihuStart(req: Request, env: EnvMap = process.env): Response {
  const url = new URL(req.url);
  const nextPath = sanitizeNextPath(url.searchParams.get("next"));
  const status = getZhihuOAuthStatus(env);
  if (!status.configured) {
    const accept = (req.headers.get("accept") ?? "").toLowerCase();
    const wantsJson = accept.includes("application/json") && !accept.includes("text/html");
    if (wantsJson) {
      return Response.json(
        {
          configured: false,
          error: "Zhihu OAuth is not configured on this server.",
          missingEnv: status.missingEnv,
          setupHint: "Set ZHIHU_OAUTH_APP_ID, ZHIHU_OAUTH_APP_SECRET, and ZHIHU_OAUTH_REDIRECT_URI in .env.local.",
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
  const state = crypto.randomBytes(24).toString("hex");
  const { url: authorizeUrl } = buildZhihuAuthorizeUrl(state, nextPath, { env });
  const headers = new Headers({
    Location: authorizeUrl,
    "Cache-Control": "no-store",
  });
  headers.append("Set-Cookie", zhihuStateSetCookie(state, nextPath, env));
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

/** 处理 /api/auth/zhihu/callback 请求（支持测试注入 fetchImpl 与 env；所有失败路径均 302 友好跳转 /login）。 */
export async function handleZhihuCallback(
  req: Request,
  fetchImpl: typeof fetch = fetch,
  env: EnvMap = process.env,
): Promise<Response> {
  const clearHeaders = new Headers({ "Cache-Control": "no-store" });
  clearHeaders.append("Set-Cookie", clearZhihuStateSetCookie());

  const reqUrl = new URL(req.url);
  const providerError = reqUrl.searchParams.get("error");
  if (providerError) {
    const reason = classifyProviderErrorReason(providerError, reqUrl.searchParams.get("error_description"));
    return zhihuErrorRedirect(reason, clearHeaders);
  }

  if (!isZhihuOAuthConfigured(env)) {
    const headers = new Headers(clearHeaders);
    headers.set("Location", "/login?zhihu_oauth=unconfigured");
    return new Response(null, { status: 302, headers });
  }

  const stateParam = reqUrl.searchParams.get("state");
  const codeParam = reqUrl.searchParams.get("code");
  const rawCookie = readCookieFromHeader(req.headers.get("cookie"), ZHIHU_STATE_COOKIE);
  const cookieState = decodeZhihuStateCookie(rawCookie, Date.now(), env);

  if (!cookieState || !verifyZhihuState(stateParam, cookieState.state)) {
    return zhihuErrorRedirect("invalid_state", clearHeaders);
  }
  if (!codeParam || !codeParam.trim()) {
    return zhihuErrorRedirect("missing_code", clearHeaders);
  }

  let profile: ZhihuUserProfile;
  try {
    const tokenRes = await exchangeZhihuCodeForToken(codeParam, fetchImpl, env);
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
  let safeNext = sanitizeNextPath(cookieState.next);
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
  finalHeaders.append("Set-Cookie", clearZhihuStateSetCookie());
  return new Response(null, { status: 302, headers: finalHeaders });
}
