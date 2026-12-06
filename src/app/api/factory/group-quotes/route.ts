// POST /api/factory/group-quotes：认证工厂（owner / estimator）提交或更新同楼盘拼单满户阶梯报价。
// 取代旧版无认证的 /api/factory/[token]/group-quotes，严格按登录态工厂身份与 RBAC 鉴权，绝不回传业主隐私或方案 ID。
import {
  DEMO_FACTORY_QUOTE_PROTECTED_ERROR,
  factoryMatchesCatalog,
  isProtectedDemoGroupTarget,
  requireFactorySession,
} from "@/lib/factoryAuth";
import { findEstate } from "@/lib/home/estateStore";
import { factoryName } from "@/lib/home/factoryInbox";
import { groupRfqs } from "@/lib/home/groupOrder";
import { evaluateGroupQuote, validateGroupQuote } from "@/lib/home/groupQuote";
import { object } from "@/lib/home/importPlan";
import { groupMembers, loadGroup, saveGroupQuote } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const auth = requireFactorySession(req, "canQuote");
  if (!auth.ok) return auth.response;

  const blocked = limited([LIMITS.factory, auth.session.factory.id], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const groupId = typeof input.groupId === "string" ? input.groupId : "";
  if (isProtectedDemoGroupTarget(auth.session.factory.id, groupId)) {
    return Response.json({ error: DEMO_FACTORY_QUOTE_PROTECTED_ERROR }, { status: 403 });
  }
  const g = loadGroup(groupId);
  const estate = g ? findEstate(g.estateId) : undefined;
  if (!g || !estate) return Response.json({ error: "拼单不存在。" }, { status: 404 });

  const members = await groupMembers(g.id);
  if (members.length < 2) return Response.json({ error: "该拼单目前不足 2 户，暂不支持阶梯报价。" }, { status: 409 });

  const rfq = groupRfqs(g, members, estate.market, estate.name["zh-Hans"]).find((r) =>
    factoryMatchesCatalog(auth.session.factory, r.factory),
  );
  if (!rfq) return Response.json({ error: "该拼单中不包含贵厂款式，无权提交跨厂报价。" }, { status: 403 });
  const catalogFactory = factoryName(rfq.factory);

  try {
    const quote = validateGroupQuote(input, rfq, g.id, catalogFactory);
    saveGroupQuote(quote);
    const evaluation = evaluateGroupQuote(quote, rfq, members.length);
    return Response.json({ ok: true, quote, eval: evaluation });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}
