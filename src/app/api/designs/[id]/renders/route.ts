import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { designFloorplan } from "@/lib/home/floorplan";
import { loadDesign } from "@/lib/home/store";
import { blenderAvailable, listJobs, submitRender } from "@/lib/render/jobs";

export const runtime = "nodejs";

/** 提交一张后端效果图任务：{ roomId, quality: "preview" | "final" | "panorama" } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const blocked = limited([LIMITS.render, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.awaitingFloorplan) return Response.json({ error: "Add a floor plan before rendering." }, { status: 422 });
  if (!blenderAvailable()) return Response.json({ error: "Blender not installed on the render server (set BLENDER_BIN)" }, { status: 503 });
  const { roomId, quality } = (await req.json()) as { roomId?: string; quality?: string };
  if (!designFloorplan(d).rooms.some((r) => r.id === roomId)) return Response.json({ error: "Unknown room" }, { status: 400 });
  return Response.json(submitRender(d, roomId!, quality === "panorama" || quality === "final" ? quality : "preview"));
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return Response.json({ jobs: listJobs((await ctx.params).id) });
}
