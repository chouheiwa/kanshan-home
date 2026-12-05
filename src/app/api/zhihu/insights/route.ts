// GET /api/zhihu/insights?country=SG|US|HK|JP|CN
// 汇总知乎黑客松 S3 全部 4 项官方开放能力状态、地区专属知乎家装/出海风向与五地官方政策核验锚点。
import { getZhihuEcosystemInsights, normalizeInsightCountry } from "@/lib/zhihu";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const country = normalizeInsightCountry(url.searchParams.get("country"));

  const insights = await getZhihuEcosystemInsights(country);
  return Response.json(insights, {
    headers: {
      "Cache-Control": "public, max-age=120, stale-while-revalidate=1800",
    },
  });
}
