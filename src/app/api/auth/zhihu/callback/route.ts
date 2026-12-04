// GET /api/auth/zhihu/callback — 校验登录意图 Cookie（兼容知乎不返 state 与 authorization_code 参数）、换取 token、无损解析 uid 并种入 kanshan_auth 会话 Cookie；任何失败均优雅 302 回 /login
import { clearZhihuIntentSetCookie, handleZhihuCallback } from "@/lib/zhihuOAuth";

export async function GET(req: Request) {
  try {
    return await handleZhihuCallback(req);
  } catch {
    const headers = new Headers({
      Location: "/login?zhihu_oauth=error&reason=callback_error",
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearZhihuIntentSetCookie(req));
    return new Response(null, { status: 302, headers });
  }
}
