// 本地装修公司报价核对：粘贴报价文字 → 解析 → 和按家具算出的电路方案逐类比对。最多保留 3 份（最新在前）。
import { enforceAnonQuota, refundAnonQuota } from "@/lib/anonQuota";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { NoVisionModel, parseRenoImage, parseRenoQuote, reviewForDesign } from "@/lib/home/renoQuoteParse";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess, withSessionCookie } from "@/lib/session";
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
      if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image)) throw new Error();
      image = body.image;
    } else {
      if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 12000) throw new Error();
      text = body.text.trim();
    }
  } catch (e) {
    return Response.json({ error: "Paste the quotation text (up to 12,000 characters) or attach a PNG / JPEG screenshot (up to 5 MB)." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  if (!(await loadDesign(id))) return Response.json({ error: "not found" }, { status: 404 });
  const quota = enforceAnonQuota(req, "quote_audit");
  if (!quota.ok) return quota.response;
  const refundIfAnon = () => {
    if (quota.sess) refundAnonQuota(quota.sess.sid, "quote_audit", quota.ip);
  };
  let quote;
  try {
    quote = image ? await parseRenoImage(image) : await parseRenoQuote(text);
  } catch (e) {
    refundIfAnon();
    if (e instanceof NoVisionModel) return Response.json({ error: "Reading screenshots needs a vision model (PRODUCT_VISION_* in .env.local). Paste the text instead.", code: "no_vision" }, { status: 422 });
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
  if (!quote.lines.length) {
    refundIfAnon();
    return Response.json({ error: "No priced lines found in the quotation.", parser: quote.parser }, { status: 422 });
  }
  const d = await updateDesign(id, (x) => ({ ...x, renoQuotes: [quote, ...(x.renoQuotes ?? [])].slice(0, 3) }));
  if (!d) {
    refundIfAnon();
    return Response.json({ error: "not found" }, { status: 404 });
  }
  const res = Response.json({ quote, review: reviewForDesign(d, quote), quotes: listing(d) });
  return quota.sess ? withSessionCookie(res, quota.sess, req) : res;
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const quoteId = new URL(req.url).searchParams.get("quote");
  const d = await updateDesign(id, (x) => ({ ...x, renoQuotes: (x.renoQuotes ?? []).filter((q) => q.id !== quoteId) }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ quotes: listing(d) });
}
