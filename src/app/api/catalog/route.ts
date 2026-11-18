import { CATALOG } from "@/lib/home/catalog";
import { MARKETS } from "@/lib/home/markets";
export async function GET() {
  return Response.json({ catalog: CATALOG, markets: MARKETS });
}
