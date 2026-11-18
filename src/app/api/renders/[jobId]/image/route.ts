import fs from "node:fs";
import { imagePath } from "@/lib/render/jobs";

export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const id = (await ctx.params).jobId;
  if (!/^[0-9a-f]{16}$/.test(id)) return new Response("bad id", { status: 400 });
  const p = imagePath(id);
  if (!fs.existsSync(p)) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(p)), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" },
  });
}
