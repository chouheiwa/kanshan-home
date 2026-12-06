// GET /api/factory/orders/[orderId]：按需拉取单笔排产订单完整详情（含完整 CNC panels 与全部事件审计流水，严格跨厂 403 隔离，零业主 PII）
import { db } from "@/lib/db";
import { getFactoryOrderForTenant, requireFactorySession } from "@/lib/factoryAuth";

const SAFE_ORDER_RE = /^[A-Za-z0-9_-]{3,64}$/;

export async function GET(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req);
  if (!auth.ok) return auth.response;

  const { orderId } = await ctx.params;
  if (!SAFE_ORDER_RE.test(orderId)) {
    return Response.json({ error: "无效的订单编号。" }, { status: 400 });
  }

  const order = getFactoryOrderForTenant(auth.session.factory.id, orderId);
  if (!order) {
    const existsOther = db()
      .prepare("SELECT factory_id FROM factory_orders WHERE id = ?")
      .get(orderId) as { factory_id?: string } | undefined;
    if (existsOther) {
      return Response.json(
        { error: "跨厂租户隔离拦截：无权访问其他合作工厂的生产订单详情。" },
        { status: 403 },
      );
    }
    return Response.json({ error: "生产订单不存在或不属于本工厂。" }, { status: 404 });
  }

  return Response.json(
    { ok: true, order },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
