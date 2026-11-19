import { validateFinishes } from "@/lib/home/finishes";
import { validateUtilityPoints } from "@/lib/home/utilities";
import { loadDesign, updateDesign } from "@/lib/home/store";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { report } from "@/lib/home/budget";
import { findMarket } from "@/lib/home/markets";
import { designFloorplan, listFloorplans } from "@/lib/home/floorplan";
import { applyConversationPlan } from "@/lib/home/conversation";
import { object, validateImportedPlan } from "@/lib/home/importPlan";
import { DEFAULT_ACCESS, LANGS, type Access, type Lang } from "@/lib/home/types";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ design: d, ...report(d) });
}

/** 用户在界面上切换设置、填写尺寸或保存水电点位。 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 512 * 1024)).toString("utf8")));
  } catch (error) {
    return error instanceof BodyTooLarge
      ? Response.json({ error: "Design payload is too large." }, { status: 413 })
      : Response.json({ error: "Invalid design data." }, { status: 400 });
  }
  const { market, lang, floorplanId, access } = body;
  try {
    const d = await updateDesign((await ctx.params).id, (d) => {
      if (typeof market === "string" && findMarket(market)) d.market = market.toUpperCase();
      if (LANGS.includes(lang as Lang)) d.lang = lang as Lang;
      if (body.importedFloorplan !== undefined) {
        if ((d.floorplanRevision ?? 0) !== body.expectedFloorplanRevision) throw new Error("The floor plan changed. Reopen the upload before replacing it.");
        if ((d.placements.length || d.utilityPoints?.length) && body.replacePlan !== true) throw new Error("Confirm replacing the plan and clearing its furniture and service points.");
        applyConversationPlan(d, validateImportedPlan(body.importedFloorplan));
      } else if (typeof floorplanId === "string" && floorplanId !== d.floorplanId) {
        const selected = listFloorplans().find((plan) => plan.id === floorplanId);
        if (!selected) throw new Error("Unknown sample floor plan.");
        applyConversationPlan(d, selected);
      }
      if (access) {
        const input = object(access);
        const a = { ...DEFAULT_ACCESS, ...d.access };
        for (const k of Object.keys(DEFAULT_ACCESS) as (keyof Access)[]) {
          const v = Number(input[k]);
          if (Number.isFinite(v) && v > 0.3 && v < 5) a[k] = Math.round(v * 100) / 100;
        }
        d.access = a;
      }
      if (body.finishes !== undefined) d.finishes = validateFinishes(body.finishes);
      if (body.utilityPoints !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before marking service points.");
        d.utilityPoints = validateUtilityPoints(body.utilityPoints, designFloorplan(d));
      }
      return d;
    });
    if (!d) return Response.json({ error: "not found" }, { status: 404 });
    return Response.json({ design: d, ...report(d) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}
