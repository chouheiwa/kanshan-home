import { listFloorplans, loadFloorplan } from "@/lib/home/floorplan";
import { estateImportedPlan } from "@/lib/home/estateStore";

const PRESET_CACHE = { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" };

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
      { headers: PRESET_CACHE },
    );
  const id = u.searchParams.get("id") ?? undefined;
  // 楼盘里导入的真实户型（新建房屋时预览）
  const imported = id ? estateImportedPlan(id) : undefined;
  return Response.json(imported ?? loadFloorplan(id), imported ? undefined : { headers: PRESET_CACHE });
}
