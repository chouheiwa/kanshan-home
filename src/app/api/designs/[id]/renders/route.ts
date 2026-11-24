import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { designFloorplan } from "@/lib/home/floorplan";
import { object } from "@/lib/home/importPlan";
import { loadDesign } from "@/lib/home/store";
import { blenderAvailable, listJobs, submitRender } from "@/lib/render/jobs";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export const runtime = "nodejs";

/** 提交一张后端效果图任务：{ roomId, quality: "preview" | "final" | "panorama" } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.render, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.awaitingFloorplan) return Response.json({ error: "Add a floor plan before rendering." }, { status: 422 });
  if (!blenderAvailable()) return Response.json({ error: "Blender not installed on the render server (set BLENDER_BIN)" }, { status: 503 });
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 4096)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "Invalid render request." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const roomId = typeof body.roomId === "string" ? body.roomId : "";
  const quality = typeof body.quality === "string" ? body.quality : "";
  if (!designFloorplan(d).rooms.some((r) => r.id === roomId)) return Response.json({ error: "Unknown room" }, { status: 400 });
  return Response.json(submitRender(d, roomId, quality === "panorama" || quality === "final" ? quality : "preview"));
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  return Response.json({ jobs: listJobs(id) });
}
