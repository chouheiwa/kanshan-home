import fs from "node:fs";
import { checkRenderAccess } from "@/lib/home/aiRender/access";
import { getJob, imagePath, isValidRenderId } from "@/lib/home/aiRender/store";

export const runtime = "nodejs";

export async function GET(req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const id = (await ctx.params).jobId;
  if (!isValidRenderId(id)) return new Response("bad id", { status: 400 });
  const job = getJob(id);
  if (!job) return new Response("not found", { status: 404 });
  const access = await checkRenderAccess(req, job.designId);
  if (!access.allowed) return new Response("not found", { status: 404 });
  const p = imagePath(id);
  if (!fs.existsSync(p)) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(p)), {
    headers: {
      "content-type": "image/png",
      "cache-control": access.isPublic ? "public, max-age=31536000, immutable" : "private, max-age=3600",
    },
  });
}
