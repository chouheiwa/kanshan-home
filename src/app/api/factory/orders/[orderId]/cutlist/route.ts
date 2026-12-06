// GET /api/factory/orders/[orderId]/cutlist：单次流式生成脱敏佛山车间 CNC 开料清单 CSV（含楼层分箱贴标并按楼层排序，严格租户隔离，零业主 PII）
import {
  buildOrderCutlistCsv,
  getFactoryOrderForTenant,
  requireFactorySession,
} from "@/lib/factoryAuth";

export async function GET(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req, "canDownloadCutlist");
  if (!auth.ok) return auth.response;

  const { orderId } = await ctx.params;
  const order = getFactoryOrderForTenant(auth.session.factory.id, orderId);
  if (!order) {
    return Response.json({ error: "生产订单不存在或不属于本工厂。" }, { status: 404 });
  }

  const csv = buildOrderCutlistCsv(auth.session.factory, order);
  const safeId = order.id.replace(/[^A-Za-z0-9_-]/g, "");
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cutlist-${safeId}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
