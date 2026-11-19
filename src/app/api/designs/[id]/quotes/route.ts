// 工厂回价：列出每张询价单的回价和审阅结果；提交（在线表单 / 粘贴微信回复）；采用或删除
import { loadDesign, updateDesign } from "@/lib/home/store";
import { buildRfqs } from "@/lib/home/rfq";
import { reviewQuote, validateQuote } from "@/lib/home/quotes";
import { parseQuoteReply } from "@/lib/home/quoteParse";
import { report } from "@/lib/home/budget";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import type { Design } from "@/lib/home/types";

function listing(d: Design) {
  return buildRfqs(d).map((r) => {
    const quote = d.quotes?.find((q) => q.rfqNo === r.no);
    return {
      no: r.no, factory: r.factory, city: r.city, items: r.lines.length,
      replyPath: `/q/${d.id}/${r.no.slice(-2)}`,
      quote, review: quote ? reviewQuote(quote, r, d.market) : undefined,
    };
  });
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ rfqs: listing(d) });
}

async function body(req: Request) {
  return object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
}

/** 提交回价：mode=form 直接是结构化字段；mode=text 是粘贴的微信回复，先解析 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  let input: Record<string, unknown>;
  try {
    input = await body(req);
  } catch (e) {
    return Response.json({ error: "Invalid quote." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const d0 = await loadDesign(id);
  if (!d0) return Response.json({ error: "not found" }, { status: 404 });
  const rfq = buildRfqs(d0).find((r) => r.no === input.rfqNo || r.no.endsWith(`-${input.rfqNo}`));
  if (!rfq) return Response.json({ error: "Unknown RFQ." }, { status: 400 });
  let raw = input;
  let parser: "form" | "llm" | "rules" = "form";
  if (input.mode === "text") {
    if (typeof input.text !== "string" || !input.text.trim() || input.text.length > 8000) return Response.json({ error: "Paste the reply (up to 8000 characters)." }, { status: 400 });
    ({ raw, parser } = await parseQuoteReply(input.text, rfq));
  }
  let quote;
  try {
    quote = validateQuote(raw, rfq, input.mode === "text" ? "text" : "form");
  } catch (e) {
    return Response.json({ error: (e as Error).message, parser }, { status: 422 });
  }
  const d = await updateDesign(id, (x) => ({ ...x, quotes: [...(x.quotes ?? []).filter((q) => q.rfqNo !== rfq.no), quote] }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ parser, quote, review: reviewQuote(quote, rfq, d.market), rfqs: listing(d), ...report(d) });
}

/** 采用 / 取消采用（采用后到岸价按报价单价算），或删除 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let input: Record<string, unknown>;
  try {
    input = await body(req);
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const d = await updateDesign((await ctx.params).id, (x) => {
    const quotes = (x.quotes ?? []).flatMap((q) => (q.rfqNo !== input.rfqNo ? [q] : input.remove ? [] : [{ ...q, accepted: !!input.accepted }]));
    return { ...x, quotes };
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ rfqs: listing(d), design: d, ...report(d) });
}
