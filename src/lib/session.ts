// 匿名访客会话 Cookie（公网初审沙盒模式 SANDBOX_MODE=1 使用）。
// 本地开发默认不开启隔离（SANDBOX_MODE !== "1"），确保既有单机工作流和全部测试完全兼容；
// 公网部署设置 SANDBOX_MODE=1 后，每位访客自动获得独立隔离空间，并可浏览 / 一键克隆官方示范屋（isDemo=1）。
import crypto from "node:crypto";

export const SESSION_COOKIE = "kanshan_sid";
const SID_RE = /^[a-f0-9]{24,48}$/;

export function sandboxEnabled(): boolean {
  return process.env.SANDBOX_MODE === "1";
}

/** 从 Request 读取合法的匿名会话 ID；没有则生成一个，并标记 isNew=true 以便响应种 Cookie。 */
export function sessionFrom(req: Request): { sid: string; isNew: boolean } {
  const cookie = req.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === SESSION_COOKIE) {
      const val = rest.join("=").trim();
      if (SID_RE.test(val)) return { sid: val, isNew: false };
    }
  }
  return { sid: crypto.randomBytes(16).toString("hex"), isNew: true };
}

/** 若是新访客且处于沙盒模式，为 Response 附加 HttpOnly 会话 Cookie。 */
export function withSessionCookie(res: Response, sess: { sid: string; isNew: boolean }): Response {
  if (!sess.isNew) return res;
  const headers = new Headers(res.headers);
  headers.append("Set-Cookie", `${SESSION_COOKIE}=${sess.sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
