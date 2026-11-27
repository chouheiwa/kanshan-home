// GET /api/auth/zhihu/callback — 校验 HMAC state、换取 token、同步知乎用户并种入 kanshan_auth 会话 Cookie；任何失败均优雅 302 回 /login
import { clearZhihuStateSetCookie, handleZhihuCallback } from "@/lib/zhihuOAuth";

export async function GET(req: Request) {
  try {
    return await handleZhihuCallback(req);
  } catch {
    const headers = new Headers({
      Location: "/login?zhihu_oauth=error&reason=callback_error",
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", clearZhihuStateSetCookie());
    return new Response(null, { status: 302, headers });
  }
}
