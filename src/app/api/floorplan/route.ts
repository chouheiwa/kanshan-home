import { listFloorplans, loadFloorplan } from "@/lib/home/floorplan";

/** ?id=<户型 id> 返回完整户型；?list=1 返回可选户型列表 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("list"))
    return Response.json(
      listFloorplans().map((f) => ({
        id: f.id,
        name: f.name,
        blurb: f.blurb,
        market: f.market,
        area: Math.round(f.rooms.reduce((s, r) => s + r.area, 0)),
        bedrooms: f.rooms.filter((r) => r.kind === "bedroom").length,
      })),
    );
  return Response.json(loadFloorplan(u.searchParams.get("id") ?? undefined));
}
