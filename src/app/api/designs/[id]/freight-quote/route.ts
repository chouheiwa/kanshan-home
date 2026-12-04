// 货代 / 集运仓报价与体积核对接口：GET 列表 + 核对结果；POST 解析保存；DELETE 删除。
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { computeBudget } from "@/lib/home/budget";
import { reviewFreightQuote } from "@/lib/home/freightQuote";
import { parseFreightQuote } from "@/lib/home/freightQuoteParse";
import { assertDesignAccess } from "@/lib/session";

function formatList(d: NonNullable<Awaited<ReturnType<typeof loadDesign>>>) {
  const cbm = computeBudget(d.placements, d.market, d.quotes).cbm;
  return (d.freightQuotes ?? []).map((q) => ({ quote: q, review: reviewFreightQuote(q, cbm, d.market) }));
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: formatList(d) });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再解析货代报价。", { action: "freight_quote" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const existing = await loadDesign(id);
  if (!existing) return Response.json({ error: "not found" }, { status: 404 });
  let text = "";
  try {
    const body = JSON.parse((await readBody(req, 64 * 1024)).toString("utf8"));
    if (typeof body?.text !== "string" || !body.text.trim()) throw new Error("Paste the forwarder quote text.");
    text = body.text.trim().slice(0, 12000);
  } catch (e) {
    return Response.json({ error: e instanceof BodyTooLarge ? "Quote text is too large." : (e as Error).message }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const quote = await parseFreightQuote(text);
  if (!quote.lines.length && !quote.quotedCbm) {
    return Response.json({ error: "No priced lines or CBM found. Paste the itemised quote." }, { status: 422 });
  }
  const updated = await updateDesign(id, (d) => {
    d.freightQuotes = [quote, ...(d.freightQuotes ?? [])].slice(0, 3);
    return d;
  });
  if (!updated) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: formatList(updated) });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再删除货代报价。", { action: "delete_freight_quote" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const qid = new URL(req.url).searchParams.get("qid");
  if (!qid) return Response.json({ error: "missing qid" }, { status: 400 });
  const updated = await updateDesign(id, (d) => {
    d.freightQuotes = (d.freightQuotes ?? []).filter((x) => x.id !== qid);
    return d;
  });
  if (!updated) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: formatList(updated) });
}
