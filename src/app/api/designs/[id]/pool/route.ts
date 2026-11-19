// 同项目拼柜：找同一项目名、同一目的地的其他房屋，按体积合并估算运费
import { homeDesigns, listHomes, loadDesign } from "@/lib/home/store";
import { computeBudget } from "@/lib/home/budget";
import { poolEstimate, projectKey } from "@/lib/home/pool";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const assume = Math.min(8, Math.max(2, Number(new URL(req.url).searchParams.get("assume")) || 3));
  const mine = computeBudget(d.placements, d.market, d.quotes).cbm;
  const key = projectKey(d.project);
  const neighbours: number[] = [];
  if (key) {
    for (const h of await listHomes()) {
      if (h.id === d.homeId || h.market !== d.market || projectKey(h.project) !== key) continue;
      // 每间屋取最近改过、有家具的方案
      const plan = (await homeDesigns(h.id)).filter((x) => x.placements.length).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
      if (plan) neighbours.push(computeBudget(plan.placements, plan.market, plan.quotes).cbm);
    }
  }
  return Response.json(poolEstimate(d.project ?? "", d.market, mine, neighbours, assume));
}
