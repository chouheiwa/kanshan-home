import { requireUserSession } from "@/lib/auth";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import { findItem } from "@/lib/home/catalog";
import { fitBudget, localVsImport, makeVariant, type VariantMode } from "@/lib/home/variants";
import { validRooms } from "@/lib/agent/agent";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

/** 省钱版 / 品质版 对比（支持按选中房间过滤） */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const qs = new URL(req.url).searchParams;
  const rawRooms = qs.get("rooms")?.split(",").map((s) => s.trim()).filter(Boolean);
  const rooms = validRooms(d, rawRooms);
  const target = Number(qs.get("target"));
  if (Number.isFinite(target) && target > 0) {
    const auth = requireUserSession(req, "请先登录后再按目标预算计算适配方案。", { action: "fit_budget" });
    if (!auth.ok) return auth.response;
    const v = fitBudget(d, target, rooms);
    return Response.json({ current: report(d).budget.totalLocal, rooms: rooms ?? [], fit: { ...v, placements: undefined, swaps: v.swaps.map((s) => ({ uid: s.uid, from: findItem(s.from)?.name, to: findItem(s.to)?.name })) } });
  }
  const out = (["save", "premium"] as const).map((m) => {
    const v = makeVariant(d, m, rooms);
    return {
      mode: m,
      totalLocal: v.totalLocal,
      currency: v.currency,
      swaps: v.swaps.map((s) => ({ uid: s.uid, from: findItem(s.from)?.name, to: findItem(s.to)?.name })),
    };
  });
  return Response.json({ current: report(d).budget.totalLocal, rooms: rooms ?? [], variants: out, localAdvice: localVsImport(d) });
}

/** 采用某个对比方案 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再切换或应用预算对比方案。", { action: "apply_variant" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 16 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "Invalid request." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const mode = body.mode as VariantMode | undefined;
  const target = body.target;
  const rawRooms = Array.isArray(body.rooms) ? body.rooms : undefined;
  if (mode !== "save" && mode !== "premium" && mode !== "fit") return Response.json({ error: "bad mode" }, { status: 400 });
  if (mode === "fit" && !(typeof target === "number" && Number.isFinite(target) && target > 0)) return Response.json({ error: "bad target" }, { status: 400 });
  const d = await updateDesign(id, (current) => {
    const rooms = validRooms(current, rawRooms);
    return {
      ...current,
      placements: mode === "fit" ? fitBudget(current, target as number, rooms).placements : makeVariant(current, mode, rooms).placements,
    };
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ design: d, ...report(d) });
}
