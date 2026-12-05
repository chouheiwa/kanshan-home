// 匿名访客会话 Cookie、私有账号房屋隔离与多评委并发沙盒权限校验。
// - 已绑定 user_id 的私有房屋无论是否开启 SANDBOX_MODE，始终只允许本人访问（阻断未登录/换号串户）；
// - 当用户已登录（authUser 存在）时，不再通过 (owner_sid = ? AND user_id IS NULL) 放行未认领匿名房屋；
//   登录/注册/知乎 OAuth 回调会在建立会话时主动认领当前浏览器的匿名房屋；
// - 官方示范屋（isDemo=true）对所有人只读可见，支持一键克隆到自己的空间；任何写/删操作均返回 403；
// - 匿名访客（未登录）拥有自己 owner_sid 且 user_id IS NULL 的房屋；
// - 公网开启 SANDBOX_MODE=1 / PUBLIC_ISOLATION=1 后，无归属的非示范房屋默认对外隐藏。
import crypto from "node:crypto";
import {
  authRequiredResponse,
  factoryCannotAccessOwnerResponse,
  isFactoryOnlyUser,
  resolveAuthSession,
} from "./auth";
import { loadDesign, loadHome } from "./home/store";

export const SESSION_COOKIE = "kanshan_sid";
const SID_RE = /^[a-f0-9]{24,48}$/;

export function sandboxEnabled(): boolean {
  return process.env.SANDBOX_MODE === "1" || process.env.PUBLIC_ISOLATION === "1";
}

/** 仅读取合法的匿名会话 ID（不自动生成）。 */
export function readSessionId(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE) {
      const val = rest.join("=").trim();
      if (SID_RE.test(val)) return val;
    }
  }
  return null;
}

/** 从 Request 读取合法的匿名会话 ID；没有则生成一个，并标记 isNew=true 以便响应种 Cookie。 */
export function sessionFrom(req: Request): { sid: string; isNew: boolean } {
  const existing = readSessionId(req);
  if (existing) return { sid: existing, isNew: false };
  return { sid: crypto.randomBytes(16).toString("hex"), isNew: true };
}

function sessionSecureFlag(req?: Request): string {
  const override = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "1" || override === "true") return "; Secure";
  if (override === "0" || override === "false") return "";
  if (process.env.NODE_ENV !== "production" || !req) return "";
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return "; Secure";
  if (proto === "http") return "";
  try {
    return new URL(req.url).protocol === "https:" ? "; Secure" : "";
  } catch {
    return "";
  }
}

/** 若是新访客，为 Response 附加 HttpOnly 匿名会话 Cookie（用于沙盒隔离、认领与匿名体验配额追踪）。 */
export function withSessionCookie(res: Response, sess: { sid: string; isNew: boolean }, req?: Request): Response {
  if (!sess.isNew) return res;
  const headers = new Headers(res.headers);
  const secure = sessionSecureFlag(req);
  headers.append("Set-Cookie", `${SESSION_COOKIE}=${sess.sid}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=2592000`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * 校验对指定房屋的访问权限（Option A 严格登录态防御）：
 * - 任何写/克隆操作（write / clone）必须已登录，否则直接返回 401 AUTH_REQUIRED；
 * - 官方示范屋（isDemo=true）对所有人只读可见（read），登录后可克隆（clone），写/删始终返回 403；
 * - 私有非示范房屋仅归属其已登录的 user_id，彻底移除匿名 owner_sid / 无归属 fail-open 放行分支。
 * 返回 null 表示放行（含房屋不存在时由路由返回正常 404）；否则直接返回 401/403/404 响应。
 */
export async function assertHomeAccess(req: Request, homeId: string, mode: "read" | "write" | "clone"): Promise<Response | null> {
  const authUser = resolveAuthSession(req);
  if (mode === "write" || mode === "clone") {
    if (!authUser) {
      return authRequiredResponse("请先登录后再执行此操作。");
    }
    if (isFactoryOnlyUser(authUser)) {
      return factoryCannotAccessOwnerResponse(mode === "clone" ? "clone_home" : "write_home");
    }
  }

  const home = await loadHome(homeId);
  if (!home) return null;
  if (home.isDemo) {
    if (mode === "write") {
      return Response.json({ error: "Demo home is read-only. Clone it to your workspace first." }, { status: 403 });
    }
    return null;
  }

  // 非示范私有房屋：仅允许归属该 user_id 的非纯工厂 C 端业主访问
  if (home.userId && authUser && !isFactoryOnlyUser(authUser) && authUser.id === home.userId) {
    return null;
  }
  return Response.json({ error: "not found" }, { status: 404 });
}

/** 校验对指定方案的访问权限（通过反查所属房屋实现）。 */
export async function assertDesignAccess(req: Request, designId: string, mode: "read" | "write"): Promise<Response | null> {
  if (mode === "write") {
    const authUser = resolveAuthSession(req);
    if (!authUser) {
      return authRequiredResponse("请先登录后再执行此操作。");
    }
    if (isFactoryOnlyUser(authUser)) {
      return factoryCannotAccessOwnerResponse("write_design");
    }
  }
  const d = await loadDesign(designId);
  if (!d) return null;
  if (!d.homeId) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  return assertHomeAccess(req, d.homeId, mode);
}

/**
 * 供私有页面（/h/[id] 与 /d/[id]）在 SSR 阶段区分：
 * - "ok"：允许访问（官方示范屋或已登录本人私有屋）；
 * - "login_required"：未登录且非官方示范屋（无论 ID 是否存在，统一要求登录以消除私有房屋 ID 存在性枚举侧信道）；
 * - "missing"：已登录但房屋不存在或非本人私有 -> 展示 404 / missing 防止越权探测。
 */
export async function classifyHomePageAccess(req: Request, homeId: string): Promise<"ok" | "missing" | "login_required"> {
  const home = await loadHome(homeId);
  if (home?.isDemo) return "ok";

  const authUser = resolveAuthSession(req);
  if (!authUser) return "login_required";
  if (isFactoryOnlyUser(authUser)) return "missing";
  if (home && home.userId && authUser.id === home.userId) return "ok";
  return "missing";
}

export async function classifyDesignPageAccess(req: Request, designId: string): Promise<"ok" | "missing" | "login_required"> {
  const d = await loadDesign(designId);
  if (!d || !d.homeId) return resolveAuthSession(req) ? "missing" : "login_required";
  return classifyHomePageAccess(req, d.homeId);
}
