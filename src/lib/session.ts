// 匿名访客会话 Cookie 与沙盒权限校验（公网初审沙盒模式 SANDBOX_MODE=1 使用）。
// 本地开发默认不开启隔离（SANDBOX_MODE !== "1"），确保既有单机工作流和全部测试完全兼容；
// 公网部署设置 SANDBOX_MODE=1 后：
//   - 每位访客自动获得独立隔离空间；
//   - 官方示范屋（isDemo=true）对所有访客只读可见，支持一键克隆到自己的空间；任何写/删操作均返回 403；
//   - 他人的私有房屋（ownerSid !== sid）读写与克隆均返回 404，防止越权修改、删除或窃取。
import crypto from "node:crypto";
import { loadDesign, loadHome } from "./home/store";

export const SESSION_COOKIE = "kanshan_sid";
const SID_RE = /^[a-f0-9]{24,48}$/;

export function sandboxEnabled(): boolean {
  return process.env.SANDBOX_MODE === "1";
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

/** 若是新访客且处于沙盒模式，为 Response 附加 HttpOnly 会话 Cookie。 */
export function withSessionCookie(res: Response, sess: { sid: string; isNew: boolean }): Response {
  if (!sess.isNew) return res;
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", `${SESSION_COOKIE}=${sess.sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * 校验对指定房屋的访问权限（仅在 SANDBOX_MODE=1 时生效）。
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
  const sid = readSessionId(req);
  if (home.ownerSid && home.ownerSid !== sid) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  return null;
}

/** 校验对指定方案的访问权限（通过反查所属房屋实现）。 */
export async function assertDesignAccess(req: Request, designId: string, mode: "read" | "write"): Promise<Response | null> {
  if (!sandboxEnabled()) return null;
  const d = await loadDesign(designId);
  if (!d || !d.homeId) return null;
  return assertHomeAccess(req, d.homeId, mode);
}
