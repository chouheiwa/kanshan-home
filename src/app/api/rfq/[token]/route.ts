// 工厂凭询价单 token 在线回价。token 只对应一张询价单：只能提交这张单的报价，拿不到方案的其他内容。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, resolveRfqToken } from "@/lib/home/store";
import { buildRfqs } from "@/lib/home/rfq";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { QuoteInputError, submitQuote } from "@/lib/home/quoteSubmit";

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const blocked = limited([LIMITS.factory, (await ctx.params).token], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const ref = resolveRfqToken((await ctx.params).token);
  const d = ref ? await loadDesign(ref.designId) : null;
  const rfq = d && ref ? buildRfqs(d).find((r) => r.no === ref.rfqNo) : undefined;
  if (!ref || !rfq) return Response.json({ error: "询价单不存在或已失效。" }, { status: 404 });
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  try {
    const out = await submitQuote(ref.designId, rfq, input, "form");
    if (!out) return Response.json({ error: "询价单不存在或已失效。" }, { status: 404 });
    return Response.json({ ok: true, rfqNo: rfq.no }); // 不回传方案、预算或审阅结果
  } catch (e) {
    if (e instanceof QuoteInputError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
