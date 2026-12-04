// GET /api/zhihu/insights?country=SG
// 汇总知乎黑客松 S3 全部 4 项官方开放能力状态、知乎热榜家装/出海风向与全网搜索跨境法规核验锚点。
import { getZhihuEcosystemInsights } from "@/lib/zhihu";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawCountry = url.searchParams.get("country")?.trim().toUpperCase() || "SG";
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : "SG";

  const insights = await getZhihuEcosystemInsights(country);
  return Response.json(insights, {
    headers: {
      "Cache-Control": "public, max-age=120, stale-while-revalidate=1800",
    },
  });
}
