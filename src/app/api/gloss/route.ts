// 知乎原话译文（英文 / 日文用户）：懒加载，服务端缓存 7 天。失败时不显示，不影响中文原文。
import { requireUserSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { glossQuote, type GlossLang } from "@/lib/gloss";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";

export async function POST(req: Request) {
  const auth = requireUserSession(req, "请先登录后再使用 AI 原话译文翻译。", { action: "gloss_translate" });
  if (!auth.ok) return auth.response;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const text = typeof input.text === "string" ? input.text.slice(0, 500) : "";
  const lang = input.lang === "en" || input.lang === "ja" ? (input.lang as GlossLang) : null;
  if (!text.trim() || !lang) return Response.json({ error: "Invalid request." }, { status: 400 });
  try {
    return Response.json({ gloss: await glossQuote(text, lang) });
  } catch {
    return Response.json({ error: "Translation unavailable." }, { status: 502 });
  }
}