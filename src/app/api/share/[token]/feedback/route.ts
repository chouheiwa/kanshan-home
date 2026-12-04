// 家人反馈：分享页需登录后才可对每件家具 👍/👎 或留一句话。不暴露方案 id，不能改方案本身。
import { requireUserSession } from "@/lib/auth";
import { LIMITS, limited } from "@/lib/rateLimit";
import { loadDesign, resolveShareToken, updateDesign } from "@/lib/home/store";
import { findItem } from "@/lib/home/catalog";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import type { ItemFeedback } from "@/lib/home/types";

const MAX_COMMENTS = 30;

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const auth = requireUserSession(req, "请先登录后再对分享方案发表投票或留言。", { action: "share_feedback" });
  if (!auth.ok) return auth.response;
  const token = (await ctx.params).token;
  const blocked = limited([LIMITS.feedback, token]);
  if (blocked) return blocked;
  const designId = resolveShareToken(token);
  if (!designId) return Response.json({ error: "not found" }, { status: 404 });
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const itemId = String(input.itemId ?? "");
  const vote = input.vote === "up" || input.vote === "down" ? input.vote : null;
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 200) : "";
  if (!findItem(itemId) || (!vote && !comment)) return Response.json({ error: "Invalid request." }, { status: 400 });
  const d = await updateDesign(designId, (x) => {
    if (!x.placements.some((p) => p.itemId === itemId)) return x;
    const fb: ItemFeedback = x.feedback?.[itemId] ?? { up: 0, down: 0, comments: [] };
    if (vote) fb[vote] += 1;
    if (comment && fb.comments.length < MAX_COMMENTS) fb.comments = [...fb.comments, { text: comment, at: Date.now() }];
    x.feedback = { ...x.feedback, [itemId]: fb };
    return x;
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const feedback = d.feedback?.[itemId];
  if (!feedback) return Response.json({ error: "This item is no longer in the plan." }, { status: 410 });
  return Response.json({ itemId, feedback });
}