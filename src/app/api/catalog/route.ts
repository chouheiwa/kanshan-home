import { CATALOG } from "@/lib/home/catalog";
import { MARKETS } from "@/lib/home/markets";

const STATIC_CACHE = { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" };

export async function GET() {
  return Response.json({ catalog: CATALOG, markets: MARKETS }, { headers: STATIC_CACHE });
}
