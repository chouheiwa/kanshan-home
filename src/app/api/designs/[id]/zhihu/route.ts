// 知乎信号：?signals=1 每类提示的知乎讨论；?questions=1 可以回答的知乎问题。没有知乎凭证时返回 available: false。
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import { questionsFor, signalsFor, zhihuAvailable } from "@/lib/zhihuSignals";
import { assertDesignAccess } from "@/lib/session";

export const maxDuration = 120;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const blocked = limited([LIMITS.zhihu, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (!zhihuAvailable()) return Response.json({ available: false, signals: [], questions: [] });
  const u = new URL(req.url).searchParams;
  const [signals, questions] = await Promise.all([
    u.get("signals") ? signalsFor(report(d).compliance, d.market) : Promise.resolve([]),
    u.get("questions") ? questionsFor(d) : Promise.resolve([]),
  ]);
  return Response.json({ available: true, signals, questions });
}
