// 把一件目录商品加进方案：按品类挑合适的房间，由摆放引擎找位置
import { updateDesign } from "@/lib/home/store";
import { findItem } from "@/lib/home/catalog";
import { designFloorplan } from "@/lib/home/floorplan";
import { autoPlace } from "@/lib/home/layout";
import { report } from "@/lib/home/budget";
import { object } from "@/lib/home/importPlan";
import { readBody } from "@/lib/requestBody";
import { requireUserSession } from "@/lib/auth";
import { assertDesignAccess } from "@/lib/session";
import type { Room } from "@/lib/home/types";

const ROOM_FOR: Record<string, Room["kind"][]> = {
  bed: ["bedroom"], nightstand: ["bedroom"], wardrobe: ["bedroom"], desk: ["bedroom", "living"], chair: ["bedroom", "living"],
};

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再向方案中添加家具。", { action: "place_item" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  let itemId = "";
  try {
    itemId = String(object(JSON.parse((await readBody(req, 4096)).toString("utf8"))).itemId ?? "");
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const it = findItem(itemId);
  if (!it) return Response.json({ error: "Unknown item." }, { status: 400 });
  let placed = false;
  const d = await updateDesign(id, (x) => {
    if (x.awaitingFloorplan) return x;
    const fp = designFloorplan(x);
    const kinds = ROOM_FOR[it.category] ?? ["living"];
    const rooms = [...fp.rooms].sort((a, b) => (kinds.includes(a.kind) ? 0 : 1) - (kinds.includes(b.kind) ? 0 : 1) || b.area - a.area);
    const uid = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const cabOpts = x.cabinets?.items?.length ? { cabinets: x.cabinets } : undefined;
    for (const r of rooms) {
      const p = autoPlace(fp, x.placements, uid, it.id, r.id, undefined, undefined, cabOpts);
      if (p) {
        x.placements = [...x.placements, p];
        placed = true;
        break;
      }
    }
    return x;
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (!placed) return Response.json({ error: "No room has space for this piece." }, { status: 422 });
  return Response.json({ design: d, ...report(d) });
}
