import { checkRenderAccess } from "@/lib/home/aiRender/access";
import { getJob, queuePosition } from "@/lib/home/aiRender/store";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const id = (await ctx.params).jobId;
  const job = getJob(id);
  if (!job) return Response.json({ error: "not found" }, { status: 404 });
  const access = await checkRenderAccess(req, job.designId);
  if (!access.allowed) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(
    { ...job, queue: queuePosition(id), now: Date.now() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
