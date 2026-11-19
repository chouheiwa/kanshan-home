// 同楼盘社群：匿名聚合（户数、全楼盘拼柜、同户型热门选款、预算中位数、一起走货的最晚询价日）
import { suggestedMoveIn } from "@/lib/home/estates";
import { findEstate } from "@/lib/home/estateStore";
import { estateMembers } from "@/lib/home/communityStore";
import { estateInsights } from "@/lib/home/community";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const estate = findEstate((await ctx.params).id);
  if (!estate) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ estate: { ...estate, moveIn: suggestedMoveIn(estate) }, insights: estateInsights(estate, await estateMembers(estate.id)) });
}
