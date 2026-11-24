// 工厂工作台：提交 / 修改同楼盘拼单阶梯报价。
// 严格按工厂工作台 token 鉴权，只能给包含本厂款式的拼单报价，绝不回传任何方案 id 或业主信息。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { findEstate } from "@/lib/home/estateStore";
import { factoryName } from "@/lib/home/factoryInbox";
import { groupRfqs } from "@/lib/home/groupOrder";
import { evaluateGroupQuote, validateGroupQuote } from "@/lib/home/groupQuote";
import { object } from "@/lib/home/importPlan";
import { groupMembers, loadGroup, resolveFactoryToken, saveGroupQuote } from "@/lib/home/store";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const token = (await ctx.params).token;
  const blocked = limited([LIMITS.factory, token], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const factory = resolveFactoryToken(token);
  if (!factory) return Response.json({ error: "工作台链接无效或已失效。" }, { status: 404 });

  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const groupId = typeof input.groupId === "string" ? input.groupId : "";
  const g = loadGroup(groupId);
  const estate = g ? findEstate(g.estateId) : undefined;
  if (!g || !estate) return Response.json({ error: "拼单不存在。" }, { status: 404 });

  const members = await groupMembers(g.id);
  if (members.length < 2) return Response.json({ error: "该拼单目前不足 2 户，暂不支持阶梯报价。" }, { status: 409 });

  const rfq = groupRfqs(g, members, estate.market, estate.name["zh-Hans"]).find((r) => factoryName(r.factory) === factory);
  if (!rfq) return Response.json({ error: "该拼单中不包含贵厂款式。" }, { status: 403 });

  try {
    const quote = validateGroupQuote(input, rfq, g.id, factory);
    saveGroupQuote(quote);
    const evaluation = evaluateGroupQuote(quote, rfq, members.length);
    return Response.json({ ok: true, quote, eval: evaluation });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}
