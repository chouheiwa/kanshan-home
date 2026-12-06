// 账号密码认证与服务端会话（SQLite users + auth_sessions，密码使用 scrypt 加盐哈希）。
import crypto from "node:crypto";
import { db } from "./db";

export const AUTH_COOKIE = "kanshan_auth";
const TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const USERNAME_RE = /^[a-zA-Z0-9_\u4e00-\u9fff.-]{3,32}$/;
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_MS = 24 * 60 * 60 * 1000;

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: "admin" | "owner";
  avatarUrl?: string;
  headline?: string;
  authProvider?: string;
};

/** 账号域隔离：严格区分 C 端知乎业主、E2E 临时评委沙盒、以及纯 2B 佛山合作工厂成员。 */
export type AccountScope = "owner_zhihu" | "factory_staff" | "judge_sandbox";

/** 判断是否为评委一键生成的临时隔离体验账号（judge_<8-hex>）。 */
export function isJudgeUser(user: Pick<AuthUser, "username"> | null | undefined): boolean {
  return Boolean(user && /^judge_[a-f0-9]{8}$/i.test(user.username));
}

/** 判断用户在 factory_members 表中是否归属合作工厂成员。 */
function hasFactoryMembershipRecord(userId: string): boolean {
  try {
    const row = db().prepare("SELECT 1 FROM factory_members WHERE user_id = ? LIMIT 1").get(userId);
    return Boolean(row);
  } catch {
    return false;
  }
}

/**
 * 解析账号域（P0-2 2B/2C 严格边界）：
 * - authProvider === "zhihu" -> "owner_zhihu"（拥有完整 C 端业主权限）；
 * - judge_<8-hex> -> "judge_sandbox"（本地 E2E 测试隔离沙盒，拥有 C 端业主权限）；
 * - authProvider === "factory" 或在 factory_members 中存在成员记录且非 zhihu / judge -> "factory_staff"（纯 2B 工厂成员，严禁访问 2C 业主接口）；
 * - 其余（仅限单测/内部本地业主账号且无工厂成员身份）-> "owner_zhihu"。
 */
export function resolveAccountScope(user: AuthUser | null | undefined): AccountScope | null {
  if (!user) return null;
  if (user.authProvider === "zhihu") return "owner_zhihu";
  if (isJudgeUser(user)) return "judge_sandbox";
  if (user.authProvider === "factory" || hasFactoryMembershipRecord(user.id)) {
    return "factory_staff";
  }
  return "owner_zhihu";
}

/** 是否为纯 2B 佛山合作工厂成员（不得访问 2C 业主写接口、AI 接口与建房页）。 */
export function isFactoryOnlyUser(user: AuthUser | null | undefined): boolean {
  return resolveAccountScope(user) === "factory_staff";
}

/** 统一返回 403 FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API，阻断纯 2B 工厂账号越权调用 2C 业主接口。 */
export function factoryCannotAccessOwnerResponse(action?: string): Response {
  return Response.json(
    {
      error: "当前已登录佛山合作工厂账号，如需体验 C 端业主设计请切换使用知乎账号登录。",
      code: "FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API",
      requiredScope: "owner_zhihu",
      currentScope: "factory_staff",
      ...(action ? { action } : {}),
    },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/** 统一返回 401 AUTH_REQUIRED 响应，供前端 AuthModal 自动唤起并原位续跑。 */
export function authRequiredResponse(
  error: string,
  meta?: {
    quotaKey?: string;
    limit?: number;
    used?: number;
    action?: string;
    tab?: "owner" | "factory";
  },
): Response {
  return Response.json(
    {
      error,
      code: "AUTH_REQUIRED",
      ...(meta?.quotaKey ? { quotaKey: meta.quotaKey } : {}),
      ...(meta?.limit !== undefined ? { limit: meta.limit } : {}),
      ...(meta?.used !== undefined ? { used: meta.used } : {}),
      ...(meta?.action ? { action: meta.action } : {}),
      ...(meta?.tab ? { tab: meta.tab } : {}),
    },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

const adminSeedState = globalThis as typeof globalThis & { kanshanAdminSeededDbs?: WeakMap<object, string> };
const seededAdminDbs = (adminSeedState.kanshanAdminSeededDbs ??= new WeakMap<object, string>());

/** 幂等初始化默认演示账户（默认 admin / 123456，可通过环境变量覆盖） */
export function ensureDefaultAdmin(): void {
  const username = (process.env.AUTH_DEFAULT_USER || "admin").trim().toLowerCase();
  const conn = db();
  if (seededAdminDbs.get(conn) === username) return;
  const password = process.env.AUTH_DEFAULT_PASS || "123456";
  const existing = conn.prepare("SELECT id FROM users WHERE username = ?").get(username);
  if (!existing) {
    conn.prepare(
      "INSERT OR IGNORE INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(crypto.randomBytes(10).toString("hex"), username, hashPassword(password), username === "admin" ? "Admin" : username, "admin", Date.now());
  }
  seededAdminDbs.set(conn, username);
}

export function authenticateUser(rawUsername: string, password: string): AuthUser | null {
  ensureDefaultAdmin();
  const username = rawUsername.trim().toLowerCase();
  if (!username || !password) return null;
  const row = db()
    .prepare("SELECT id, username, password_hash, display_name, role, avatar_url, headline, auth_provider FROM users WHERE username = ?")
    .get(username);
  if (!row) return null;
  if (!verifyPassword(password, String(row.password_hash))) return null;
  const avatarUrl = typeof row.avatar_url === "string" && row.avatar_url.trim() ? row.avatar_url.trim() : undefined;
  const headline = typeof row.headline === "string" && row.headline.trim() ? row.headline.trim() : undefined;
  const authProvider = typeof row.auth_provider === "string" && row.auth_provider.trim() ? row.auth_provider.trim() : undefined;
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role === "admin" ? "admin" : "owner",
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(headline ? { headline } : {}),
    ...(authProvider ? { authProvider } : {}),
  };
}

export function registerUser(rawUsername: string, password: string, displayName?: string): { ok: true; user: AuthUser } | { ok: false; status: 400 | 409; error: string } {
  ensureDefaultAdmin();
  const trimmed = rawUsername.trim();
  const username = trimmed.toLowerCase();
  if (!USERNAME_RE.test(trimmed)) {
    return { ok: false, status: 400, error: "Username must be 3–32 characters (letters, numbers, _, -, or Chinese)." };
  }
  if (/^judge_[0-9a-f]{8}$/i.test(username)) {
    return {
      ok: false,
      status: 400,
      error: "该用户名格式（judge_xxxxxxxx）为评委临时体验沙盒保留前缀，请更换其他用户名。",
    };
  }
  if (typeof password !== "string" || password.length < 6 || password.length > 128) {
    return { ok: false, status: 400, error: "Password must be 6–128 characters." };
  }
  const exists = db().prepare("SELECT 1 FROM users WHERE username = ?").get(username);
  if (exists) {
    return { ok: false, status: 409, error: "This username is already taken." };
  }
  const id = crypto.randomBytes(10).toString("hex");
  const name = (displayName ?? trimmed).trim().slice(0, 40) || trimmed;
  db().prepare(
    "INSERT INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(id, username, hashPassword(password), name, "owner", Date.now());
  return { ok: true, user: { id, username, displayName: name, role: "owner" } };
}

/** 为评委一键生成数据完全隔离的临时体验账号（judge_<8-hex>，随机强密码）。 */
export function createIsolatedJudgeUser(): { user: AuthUser; suffix: string } {
  ensureDefaultAdmin();
  const conn = db();
  for (let attempt = 0; attempt < 8; attempt++) {
    const suffix = crypto.randomBytes(4).toString("hex");
    const username = `judge_${suffix}`;
    const exists = conn.prepare("SELECT 1 FROM users WHERE username = ?").get(username);
    if (exists) continue;
    const id = crypto.randomBytes(10).toString("hex");
    const randomPassword = crypto.randomBytes(18).toString("hex");
    const displayName = `评委体验 · ${suffix.toUpperCase()}`;
    conn
      .prepare("INSERT INTO users (id, username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, username, hashPassword(randomPassword), displayName, "owner", Date.now());
    return {
      suffix,
      user: { id, username, displayName, role: "owner" },
    };
  }
  throw new Error("Failed to allocate unique judge username.");
}

let sessionWrites = 0;

export function createAuthSession(userId: string, remember = false): { token: string; expiresAt: number } {
  const now = Date.now();
  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = now + (remember ? REMEMBER_MS : SESSION_MS);
  const conn = db();
  conn.prepare("INSERT INTO auth_sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(token, userId, expiresAt, now);
  if (++sessionWrites % 50 === 0) conn.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").run(now);
  return { token, expiresAt };
}

export function authTokenFromCookieHeader(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === AUTH_COOKIE) {
      const val = rest.join("=").trim();
      if (TOKEN_RE.test(val)) return val;
    }
  }
  return null;
}

export function resolveAuthToken(token: string | null | undefined): AuthUser | null {
  if (!token || !TOKEN_RE.test(token)) return null;
  const now = Date.now();
  const row = db().prepare(
    `SELECT u.id, u.username, u.display_name, u.role, u.avatar_url, u.headline, u.auth_provider
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`,
  ).get(token, now);
  if (!row) return null;
  const avatarUrl = typeof row.avatar_url === "string" && row.avatar_url.trim() ? row.avatar_url.trim() : undefined;
  const headline = typeof row.headline === "string" && row.headline.trim() ? row.headline.trim() : undefined;
  const authProvider = typeof row.auth_provider === "string" && row.auth_provider.trim() ? row.auth_provider.trim() : undefined;
  return {
    id: String(row.id),
    username: String(row.username),
    displayName: String(row.display_name),
    role: row.role === "admin" ? "admin" : "owner",
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(headline ? { headline } : {}),
    ...(authProvider ? { authProvider } : {}),
  };
}

export function resolveAuthSession(req: Request): AuthUser | null {
  return resolveAuthToken(authTokenFromCookieHeader(req.headers.get("cookie")));
}

/** 统一 C 端业主严格登录态与账户域校验：未登录返 401 AUTH_REQUIRED；纯 2B 工厂账号返 403 FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API。 */
export function requireOwnerSession(
  req: Request,
  message = "请先登录后再执行此操作。",
  meta?: {
    action?: string;
    tab?: "owner" | "factory";
  },
): { ok: true; user: AuthUser; scope: "owner_zhihu" | "judge_sandbox" } | { ok: false; response: Response } {
  const user = resolveAuthSession(req);
  if (!user) {
    return { ok: false, response: authRequiredResponse(message, meta) };
  }
  const scope = resolveAccountScope(user);
  if (scope === "factory_staff") {
    return { ok: false, response: factoryCannotAccessOwnerResponse(meta?.action) };
  }
  return { ok: true, user, scope: scope ?? "owner_zhihu" };
}

/** 统一 C 端严格登录态校验（默认等价于 requireOwnerSession，阻断纯 2B 工厂账号击穿 C 端写接口与 AI 接口）。 */
export function requireUserSession(
  req: Request,
  message = "请先登录后再执行此操作。",
  meta?: {
    action?: string;
    tab?: "owner" | "factory";
  },
): { ok: true; user: AuthUser } | { ok: false; response: Response } {
  return requireOwnerSession(req, message, meta);
}

export function deleteAuthSession(token: string | null | undefined): void {
  if (!token || !TOKEN_RE.test(token)) return;
  db().prepare("DELETE FROM auth_sessions WHERE token = ?").run(token);
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return false;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  if (proto === "http") return false;
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function secureCookieFlag(req?: Request, env: Record<string, string | undefined> = process.env): string {
  const override = env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "1" || override === "true") return "; Secure";
  if (override === "0" || override === "false") return "";
  return env.NODE_ENV === "production" && isHttpsRequest(req) ? "; Secure" : "";
}

export function withAuthCookie(res: Response, token: string, remember: boolean, req?: Request): Response {
  const headers = new Headers(res.headers);
  const maxAge = remember ? `; Max-Age=${Math.floor(REMEMBER_MS / 1000)}` : "";
  const secure = secureCookieFlag(req);
  headers.append("Set-Cookie", `${AUTH_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}${maxAge}`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export function withoutAuthCookie(res: Response, req?: Request): Response {
  const headers = new Headers(res.headers);
  const secure = secureCookieFlag(req);
  headers.append("Set-Cookie", `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=0`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** 仅允许站内相对跳转路径，防止开放重定向 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
