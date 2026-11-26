// 匿名访客会话 Cookie 与多评委并发沙盒权限校验（SANDBOX_MODE=1 或 PUBLIC_ISOLATION=1 生效）。
// 本地开发默认不开启隔离，确保既有单机工作流和全部测试完全兼容；
// 公网部署开启 SANDBOX_MODE=1 / PUBLIC_ISOLATION=1 后：
//   - 同时无缝支持已登录账号（kanshan_auth -> user.id）与匿名访客（kanshan_sid）；
//   - 已登录用户拥有 user_id = user.id 的房屋（以及登录前同一浏览器的 owner_sid = sid 且 user_id IS NULL 的房屋）；
//   - 匿名访客仅拥有 owner_sid = sid 且 user_id IS NULL 的房屋；
//   - 官方示范屋（isDemo=true）对所有人只读可见，支持一键克隆到自己的空间；任何写/删操作均返回 403；
//   - 他人的私有房屋读写、删除与克隆均返回 404，防止跨评委/跨访客越权修改或窃取。
import crypto from "node:crypto";
import { resolveAuthSession } from "./auth";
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

/** 若是新访客且处于沙盒模式，为 Response 附加 HttpOnly 会话 Cookie。 */
export function withSessionCookie(res: Response, sess: { sid: string; isNew: boolean }, req?: Request): Response {
  if (!sess.isNew) return res;
  const headers = new Headers(res.headers);
  const secure = sessionSecureFlag(req);
  headers.append("Set-Cookie", `${SESSION_COOKIE}=${sess.sid}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=2592000`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * 校验对指定房屋的访问权限（在 SANDBOX_MODE=1 或 PUBLIC_ISOLATION=1 时生效）。
 * 返回 null 表示放行（含房屋不存在时由路由返回正常 404）；否则直接返回 403/404 响应。
 */
export async function assertHomeAccess(req: Request, homeId: string, mode: "read" | "write" | "clone"): Promise<Response | null> {
  if (!sandboxEnabled()) return null;
  const home = await loadHome(homeId);
  if (!home) return null;
  if (home.isDemo) {
    if (mode === "write") {
      return Response.json({ error: "Demo home is read-only. Clone it to your workspace first." }, { status: 403 });
    }
    return null;
  }
  const authUser = resolveAuthSession(req);
  const sid = readSessionId(req);

  // 已绑定登录账号的私有房屋：仅归属该 user.id
  if (home.userId) {
    if (authUser && authUser.id === home.userId) return null;
    return Response.json({ error: "not found" }, { status: 404 });
  }

  // 未绑定账号的匿名私有房屋：仅归属相同 owner_sid（兼容登录前创建、登录后同一浏览器继续访问）
  if (home.ownerSid) {
    if (sid && home.ownerSid === sid) return null;
    return Response.json({ error: "not found" }, { status: 404 });
  }

  // 沙盒模式下无归属的非示范房屋默认对外隐藏，防止意外越权访问内部演示数据
  return Response.json({ error: "not found" }, { status: 404 });
}

/** 校验对指定方案的访问权限（通过反查所属房屋实现）。 */
export async function assertDesignAccess(req: Request, designId: string, mode: "read" | "write"): Promise<Response | null> {
  if (!sandboxEnabled()) return null;
  const d = await loadDesign(designId);
  if (!d || !d.homeId) return null;
  return assertHomeAccess(req, d.homeId, mode);
}
