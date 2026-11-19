// 本地装修公司报价核对：粘贴报价文字 → 解析 → 和按家具算出的电路方案逐类比对。最多保留 3 份（最新在前）。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { parseRenoQuote, reviewForDesign } from "@/lib/home/renoQuoteParse";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import type { Design } from "@/lib/home/types";

const listing = (d: Design) => (d.renoQuotes ?? []).map((q) => ({ quote: q, review: reviewForDesign(d, q) }));

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: listing(d) });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const id = (await ctx.params).id;
  let text: string;
  try {
    const body = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
    if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 12000) throw new Error();
    text = body.text.trim();
  } catch (e) {
    return Response.json({ error: "Paste the quotation text (up to 12,000 characters)." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  if (!(await loadDesign(id))) return Response.json({ error: "not found" }, { status: 404 });
  const quote = await parseRenoQuote(text);
  if (!quote.lines.length) return Response.json({ error: "No priced lines found in the quotation.", parser: quote.parser }, { status: 422 });
  const d = await updateDesign(id, (x) => ({ ...x, renoQuotes: [quote, ...(x.renoQuotes ?? [])].slice(0, 3) }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quote, review: reviewForDesign(d, quote), quotes: listing(d) });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const quoteId = new URL(req.url).searchParams.get("quote");
  const d = await updateDesign((await ctx.params).id, (x) => ({ ...x, renoQuotes: (x.renoQuotes ?? []).filter((q) => q.id !== quoteId) }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: listing(d) });
}
