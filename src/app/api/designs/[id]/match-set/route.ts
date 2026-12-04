// 整套对标：贴本地购物车 / 报价单 → 逐件匹配 + 整套到岸价 vs 本地总价
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign } from "@/lib/home/store";
import { matchSet } from "@/lib/home/match";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再使用整套报价对标。", { action: "match_set" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  let text = "";
  try {
    text = String(object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8"))).text ?? "").slice(0, 6000);
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!text.trim()) return Response.json({ error: "Paste the cart or quotation first." }, { status: 400 });
  return Response.json(await matchSet(d, text));
}