import { loadDesign, updateDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import { findItem } from "@/lib/home/catalog";
import { makeVariant, type VariantMode } from "@/lib/home/variants";

/** 省钱版 / 品质版 对比 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const out = (["save", "premium"] as VariantMode[]).map((m) => {
    const v = makeVariant(d, m);
    return {
      mode: m,
      totalLocal: v.totalLocal,
      currency: v.currency,
      swaps: v.swaps.map((s) => ({ uid: s.uid, from: findItem(s.from)?.name, to: findItem(s.to)?.name })),
    };
  });
  return Response.json({ current: report(d).budget.totalLocal, variants: out });
}

/** 采用某个对比方案 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { mode } = (await req.json()) as { mode?: VariantMode };
  if (mode !== "save" && mode !== "premium") return Response.json({ error: "bad mode" }, { status: 400 });
  const d = await updateDesign((await ctx.params).id, (current) => ({
    ...current, placements: makeVariant(current, mode).placements,
  }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ design: d, ...report(d) });
}
