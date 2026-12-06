// POST /api/factory/orders/[orderId]/reset-demo
// 认证工厂成员一键将演示/评委隔离排产单重置回「开料下料（cutting）」阶段，防止前一位评委推进至已装船后后续评委无法再次演示。
import { requireFactorySession, resetDemoFactoryOrder } from "@/lib/factoryAuth";

export async function POST(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req, "canManageProduction");
  if (!auth.ok) return auth.response;

  const { orderId } = await ctx.params;
  const res = await resetDemoFactoryOrder(auth.session.factory.id, orderId, {
    userId: auth.session.user.id,
    displayName: auth.session.user.displayName,
    role: auth.session.member.role,
  });
  if (!res.ok) {
    return Response.json({ error: res.error }, { status: res.status });
  }
  return Response.json(
    { ok: true, order: res.order, event: res.event },
    { headers: { "Cache-Control": "no-store" } },
  );
}
