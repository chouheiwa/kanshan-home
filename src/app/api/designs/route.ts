import { createDesign } from "@/lib/home/store";
import { findMarket } from "@/lib/home/markets";
import { listFloorplans } from "@/lib/home/floorplan";
import { LANGS, type Lang } from "@/lib/home/types";

export async function POST(req: Request) {
  const { market = "SG", lang = "en", floorplanId } = (await req.json().catch(() => ({}))) as { market?: string; lang?: string; floorplanId?: string };
  if (!findMarket(market) || !LANGS.includes(lang as Lang)) return Response.json({ error: "bad market or lang" }, { status: 400 });
  if (floorplanId && !listFloorplans().some((f) => f.id === floorplanId)) return Response.json({ error: "unknown floor plan" }, { status: 400 });
  return Response.json(await createDesign(market.toUpperCase(), lang as Lang, floorplanId));
}
