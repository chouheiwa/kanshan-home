// GET /api/factory/desk：返回租户隔离的工厂工作台完整数据（KPI、询价单、拼单、排产订单+审计日志、需求洞察、口碑、隐私隔离说明）
import { requireFactorySession } from "@/lib/factoryAuth";
import { loadAuthenticatedFactoryDesk } from "@/lib/home/factoryDesk";

export async function GET(req: Request) {
  const auth = requireFactorySession(req);
  if (!auth.ok) return auth.response;
  const desk = await loadAuthenticatedFactoryDesk(auth.session.factory);
  return Response.json(
    {
      session: auth.session,
      desk,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
