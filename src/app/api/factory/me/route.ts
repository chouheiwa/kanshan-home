// GET /api/factory/me：返回已登录工厂成员身份、所属工厂档案、角色与精确权限标记（401 未登录 / 403 非有效工厂成员）
import { requireFactorySession } from "@/lib/factoryAuth";

export async function GET(req: Request) {
  const auth = requireFactorySession(req);
  if (!auth.ok) return auth.response;
  return Response.json(auth.session, { headers: { "Cache-Control": "no-store" } });
}
