// 本地装修公司报价核对：粘贴报价文字 → 解析 → 和按家具算出的电路方案逐类比对。最多保留 3 份（最新在前）。
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { NoVisionModel, parseRenoImage, parseRenoQuote, reviewForDesign } from "@/lib/home/renoQuoteParse";
import { normalizeImageDataUrl } from "@/lib/home/imageFormats";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";
import type { Design } from "@/lib/home/types";

const listing = (d: Design) => (d.renoQuotes ?? []).map((q) => ({ quote: q, review: reviewForDesign(d, q) }));

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: listing(d) });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再审核装修报价。", { action: "reno_quote" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  let text = "";
  let image: string | undefined;
  try {
    const body = object(JSON.parse((await readBody(req, 6 * 1024 * 1024)).toString("utf8")));
    if (typeof body.image === "string") {
      const normalized = normalizeImageDataUrl(body.image);
      if (!normalized) throw new Error();
      image = normalized;
    } else {
      if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 12000) throw new Error();
      text = body.text.trim();
    }
  } catch (e) {
    return Response.json({ error: "Paste the quotation text (up to 12,000 characters) or attach a JPG / JPEG / PNG / WebP screenshot (up to 5 MB)." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  if (!(await loadDesign(id))) return Response.json({ error: "not found" }, { status: 404 });
  let quote;
  try {
    quote = image ? await parseRenoImage(image) : await parseRenoQuote(text);
  } catch (e) {
    if (e instanceof NoVisionModel) return Response.json({ error: "Reading screenshots needs a vision model (PRODUCT_VISION_* in .env.local). Paste the text instead.", code: "no_vision" }, { status: 422 });
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
  if (!quote.lines.length) {
    return Response.json({ error: "No priced lines found in the quotation.", parser: quote.parser }, { status: 422 });
  }
  const d = await updateDesign(id, (x) => ({ ...x, renoQuotes: [quote, ...(x.renoQuotes ?? [])].slice(0, 3) }));
  if (!d) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  return Response.json({ quote, review: reviewForDesign(d, quote), quotes: listing(d) });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再删除装修报价。", { action: "delete_reno_quote" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const quoteId = new URL(req.url).searchParams.get("quote");
  const d = await updateDesign(id, (x) => ({ ...x, renoQuotes: (x.renoQuotes ?? []).filter((q) => q.id !== quoteId) }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: listing(d) });
}
