// GET /api/factory/desk：返回租户隔离的工厂工作台数据（摘要化 orders 剥离全量 panels + 弱 ETag/304 条件缓存）
import { requireFactorySession } from "@/lib/factoryAuth";
import { computeFactoryDeskEtag, loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";

export async function GET(req: Request) {
  const auth = requireFactorySession(req);
  if (!auth.ok) return auth.response;

  const today = new Date().toISOString().slice(0, 10);
  const etag = computeFactoryDeskEtag(auth.session, today);
  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
      },
    });
  }

  const desk = await loadAuthenticatedFactoryDesk(auth.session.factory, today, {
    includePanels: false,
    eventLimit: 3,
  });
  return Response.json(
    {
      session: auth.session,
      desk,
    },
    {
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
      },
    },
  );
}
