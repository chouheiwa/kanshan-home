// 找同款：文字描述 / 截图 → 目录里最接近的款 + 加进方案后到岸价的增量
import { enforceAnonQuota } from "@/lib/anonQuota";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign } from "@/lib/home/store";
import { findSimilar } from "@/lib/home/match";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess, withSessionCookie } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 6 * 1024 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: e instanceof BodyTooLarge ? "Image is too large (max 4 MB)." : "Invalid request." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const text = typeof input.text === "string" ? input.text.slice(0, 2000) : "";
  const image = typeof input.image === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.image) ? input.image : undefined;
  if (!text.trim() && !image) return Response.json({ error: "Describe the product or attach a screenshot." }, { status: 400 });
  const quota = enforceAnonQuota(req, "quote_audit");
  if (!quota.ok) return quota.response;
  const price = Number(input.priceLocal);
  const res = Response.json(await findSimilar(d, { text, image, priceLocal: Number.isFinite(price) && price > 0 ? price : undefined }));
  return quota.sess ? withSessionCookie(res, quota.sess, req) : res;
}
