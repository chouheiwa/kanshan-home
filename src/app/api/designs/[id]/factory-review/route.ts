// 工厂评价提交：只有采用过该厂报价的方案能评，每方案每厂一条；要求 C 端已登录防刷评。
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { ReviewError, submitReview } from "@/lib/home/factoryReviews";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!resolveAuthSession(req)) {
    return authRequiredResponse("请先登录后再提交工厂验收评价。", {
      action: "factory_review",
    });
  }
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const factory = typeof input.factory === "string" ? input.factory.slice(0, 120) : "";
  if (!factory) return Response.json({ error: "Invalid request." }, { status: 400 });
  try {
    await submitReview(id, factory, Number(input.rating), input.tags, input.comment);
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof ReviewError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}