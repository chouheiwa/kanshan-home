// POST /api/factory/orders/[orderId]/stage：生产拆单员（production）与厂长（owner）推进排产履约阶段并写入审计日志
import {
  advanceFactoryOrderStage,
  isFactoryOrderStage,
  requireFactorySession,
} from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request, ctx: { params: Promise<{ orderId: string }> }) {
  const auth = requireFactorySession(req, "canManageProduction");
  if (!auth.ok) return auth.response;

  const { orderId } = await ctx.params;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const toStage = body.stage ?? body.toStage;
  if (!isFactoryOrderStage(toStage)) {
    return Response.json(
      { error: "无效的生产阶段（仅支持 confirmed / cutting / edge_banding / qc_passed / packed / shipped）。" },
      { status: 400 },
    );
  }
  const note = typeof body.note === "string" ? body.note : undefined;
  const photoUrl = typeof body.photoUrl === "string" ? body.photoUrl : undefined;

  const res = await advanceFactoryOrderStage(
    auth.session.factory.id,
    orderId,
    { toStage, note, photoUrl },
    {
      userId: auth.session.user.id,
      displayName: auth.session.user.displayName,
      role: auth.session.member.role,
    },
  );
  if (!res.ok) return Response.json({ error: res.error }, { status: res.status });
  return Response.json({ ok: true, order: res.order, event: res.event });
}
