// GET /api/auth/zhihu/status — 返回知乎 OAuth 2.0 适配层就绪状态（绝不泄露密钥）
import { getZhihuOAuthStatus } from "@/lib/zhihuOAuth";

export async function GET() {
  return Response.json(getZhihuOAuthStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
