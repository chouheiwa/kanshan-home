import { loadDesign } from "@/lib/home/store";
import { blenderAvailable, listJobs, submitRender } from "@/lib/render/jobs";

export const runtime = "nodejs";

/** 提交一张后端效果图任务：{ roomId, quality: "preview" | "final" } */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (!blenderAvailable()) return Response.json({ error: "Blender not installed on the render server (set BLENDER_BIN)" }, { status: 503 });
  const { roomId, quality } = (await req.json()) as { roomId?: string; quality?: string };
  if (!roomId) return Response.json({ error: "roomId required" }, { status: 400 });
  return Response.json(submitRender(d, roomId, quality === "final" ? "final" : "preview"));
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return Response.json({ jobs: listJobs((await ctx.params).id) });
}
