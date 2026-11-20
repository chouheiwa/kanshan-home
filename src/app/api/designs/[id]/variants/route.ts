import { loadDesign, updateDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import { findItem } from "@/lib/home/catalog";
import { fitBudget, localVsImport, makeVariant, type VariantMode } from "@/lib/home/variants";

/** 省钱版 / 品质版 对比 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const target = Number(new URL(req.url).searchParams.get("target"));
  if (Number.isFinite(target) && target > 0) {
    const v = fitBudget(d, target);
    return Response.json({ current: report(d).budget.totalLocal, fit: { ...v, placements: undefined, swaps: v.swaps.map((s) => ({ uid: s.uid, from: findItem(s.from)?.name, to: findItem(s.to)?.name })) } });
  }
  const out = (["save", "premium"] as const).map((m) => {
    const v = makeVariant(d, m);
    return {
      mode: m,
      totalLocal: v.totalLocal,
      currency: v.currency,
      swaps: v.swaps.map((s) => ({ uid: s.uid, from: findItem(s.from)?.name, to: findItem(s.to)?.name })),
    };
  });
  return Response.json({ current: report(d).budget.totalLocal, variants: out, localAdvice: localVsImport(d) });
}

/** 采用某个对比方案 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { mode, target } = (await req.json()) as { mode?: VariantMode; target?: number };
  if (mode !== "save" && mode !== "premium" && mode !== "fit") return Response.json({ error: "bad mode" }, { status: 400 });
  if (mode === "fit" && !(typeof target === "number" && target > 0)) return Response.json({ error: "bad target" }, { status: 400 });
  const d = await updateDesign((await ctx.params).id, (current) => ({
    ...current, placements: mode === "fit" ? fitBudget(current, target!).placements : makeVariant(current, mode).placements,
  }));
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ design: d, ...report(d) });
}
