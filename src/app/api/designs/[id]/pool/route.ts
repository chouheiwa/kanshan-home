// 同项目拼柜：找同一项目名、同一目的地的其他房屋，按体积合并估算运费
import { homeDesignsBatch, homesInProject, loadDesign } from "@/lib/home/store";
import { computeBudget } from "@/lib/home/budget";
import { poolEstimate } from "@/lib/home/pool";
import { assertDesignAccess } from "@/lib/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const assume = Math.min(8, Math.max(2, Number(new URL(req.url).searchParams.get("assume")) || 3));
  const mine = computeBudget(d.placements, d.market, d.quotes).cbm;
  const neighbours: number[] = [];
  if (d.project) {
    const others = (await homesInProject(d.market, d.project)).filter((h) => h.id !== d.homeId);
    const byHome = await homeDesignsBatch(others.map((h) => h.id));
    for (const h of others) {
      // 每间屋取最近改过、有家具的方案
      const plan = (byHome.get(h.id) ?? []).filter((x) => x.placements.length).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
      if (plan) neighbours.push(computeBudget(plan.placements, plan.market, plan.quotes).cbm);
    }
  }
  return Response.json(poolEstimate(d.project ?? "", d.market, mine, neighbours, assume));
}
