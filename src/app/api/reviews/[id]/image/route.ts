import fs from "node:fs/promises";
import path from "node:path";
import { findDir, loadReview } from "@/lib/store";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", heic: "image/heic", webp: "image/webp" };

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (process.env.ENABLE_LEGACY_QUOTE !== "1") return new Response("not found", { status: 404 });
  const { id } = await ctx.params;
  const [dir, r] = await Promise.all([findDir(id), loadReview(id)]);
  if (!dir || !r?.image || !/^quote\.(png|jpg|heic|webp)$/.test(r.image)) return new Response("not found", { status: 404 });
  const data = await fs.readFile(path.join(dir, r.image));
  return new Response(data, { headers: { "Content-Type": TYPES[r.image.split(".")[1]] } });
}
