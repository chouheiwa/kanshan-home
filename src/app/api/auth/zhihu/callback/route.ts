// GET /api/auth/zhihu/callback — 校验 state、换取 token、同步知乎用户并种入 kanshan_auth 会话 Cookie
import { handleZhihuCallback } from "@/lib/zhihuOAuth";

export async function GET(req: Request) {
  return handleZhihuCallback(req);
}
