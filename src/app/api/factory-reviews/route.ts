// 工厂口碑（公开只读）：聚合匿名评价，不出现户名和方案 id。
import { factoryStats } from "@/lib/home/factoryReviews";

export async function GET(req: Request) {
  const factory = new URL(req.url).searchParams.get("factory")?.slice(0, 120) ?? "";
  if (!factory) return Response.json({ error: "Missing factory." }, { status: 400 });
  return Response.json(factoryStats(factory) ?? { factory, count: 0, avg: 0, tags: [], comments: [] });
}