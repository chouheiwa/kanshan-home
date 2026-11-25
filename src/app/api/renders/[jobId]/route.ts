import { getJob, queuePosition } from "@/lib/home/aiRender/store";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const id = (await ctx.params).jobId;
  const job = getJob(id);
  if (!job) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ ...job, queue: queuePosition(id), now: Date.now() });
}
