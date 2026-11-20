import { validateFinishes } from "@/lib/home/finishes";
import { validateUtilityPoints } from "@/lib/home/utilities";
import { mergeElectric } from "@/lib/home/electric/settings";
import { deleteDesign, homeDesigns, loadDesign, migrateDesigns, updateDesign } from "@/lib/home/store";
import { mergeAccess } from "@/lib/home/access";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { report } from "@/lib/home/budget";
import { findMarket } from "@/lib/home/markets";
import { designFloorplan, listFloorplans } from "@/lib/home/floorplan";
import { applyConversationPlan } from "@/lib/home/conversation";
import { object, validateImportedPlan } from "@/lib/home/importPlan";
import { LANGS, ORDER_STAGES, type Lang, type OrderStage } from "@/lib/home/types";
import { validDate } from "@/lib/home/timeline";
import { isUnits } from "@/lib/home/units";
import { mergeHousehold } from "@/lib/home/household";
import { normNorth } from "@/lib/home/north";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  let d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  // 旧方案第一次打开时补建房屋
  if (!d.homeId) {
    await migrateDesigns({ only: id });
    d = (await loadDesign(id)) ?? d;
  }
  return Response.json({ design: d, ...report(d) });
}

/** 用户在界面上切换设置、填写尺寸、保存水电点位或电路需求单。 */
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
      if (access) d.access = mergeAccess(d.access, object(access));
      if (typeof body.title === "string") d.title = body.title.trim().slice(0, 60) || undefined;
      if (body.moveIn !== undefined) {
        if (body.moveIn === null || body.moveIn === "") delete d.moveIn;
        else if (validDate(body.moveIn)) d.moveIn = body.moveIn;
        else throw new Error("Use a move-in date like 2027-03-01.");
      }
      if (typeof body.project === "string") {
        const project = body.project.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80);
        if (project) d.project = project;
        else delete d.project;
      }
      if (body.orderStage !== undefined) {
        const { stage, done } = object(body.orderStage);
        if (!ORDER_STAGES.includes(stage as OrderStage)) throw new Error("Unknown order stage.");
        const order = { ...d.order };
        if (done) order[stage as OrderStage] = new Date().toISOString().slice(0, 10);
        else delete order[stage as OrderStage];
        d.order = order;
      }
      if (body.finishes !== undefined) d.finishes = validateFinishes(body.finishes);
      if (body.north === null) delete d.north;
      else if (body.north !== undefined) {
        const north = normNorth(body.north);
        if (north === undefined) throw new Error("North must be an angle in degrees.");
        d.north = north;
      }
      if (body.units === null) delete d.units;
      else if (isUnits(body.units)) d.units = body.units;
      if (body.household === null) delete d.household;
      else if (body.household !== undefined) d.household = mergeHousehold(d.household, object(body.household));
      if (body.utilityPoints !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before marking service points.");
        d.utilityPoints = validateUtilityPoints(body.utilityPoints, designFloorplan(d));
      }
      if (body.electric !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before the electrical brief.");
        if (body.electric === null) delete d.electric;
        else d.electric = mergeElectric(d.electric, body.electric, designFloorplan(d), d.market);
      }
      return d;
    });
    if (!d) return Response.json({ error: "not found" }, { status: 404 });
    return Response.json({ design: d, ...report(d) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}

/** 删除方案；房屋至少保留一个方案。 */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.homeId && (await homeDesigns(d.homeId)).length <= 1) return Response.json({ error: "A home keeps at least one plan." }, { status: 409 });
  await deleteDesign(d.id);
  return Response.json({ ok: true });
}
