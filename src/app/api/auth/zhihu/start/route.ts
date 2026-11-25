// GET /api/auth/zhihu/start — 发起知乎 OAuth 2.0 授权登录（签发防 CSRF HttpOnly state Cookie）
import { handleZhihuStart } from "@/lib/zhihuOAuth";

export async function GET(req: Request) {
  return handleZhihuStart(req);
}
