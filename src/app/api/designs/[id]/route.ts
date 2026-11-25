import { validateFinishes } from "@/lib/home/finishes";
import { mergeTilingSettings } from "@/lib/home/tiling/presets";
import { mergeCabinetSettings } from "@/lib/home/cabinet/presets"; // Stage 3
import { mergeCeilingWallSettings } from "@/lib/home/ceilingWall/presets"; // Stage 5
import { mergeLightingSettings } from "@/lib/home/lighting/presets"; // Stage 6
import { mergeOpeningsSettings } from "@/lib/home/openings/presets"; // Stage 8
import { mergeLevelsSettings } from "@/lib/home/levels/multiLevel"; // Stage 8
import { mergeRenovationSettings } from "@/lib/home/renovation/decorAdvanced"; // Stage 11
import { STYLE_THEME_IDS, type StyleThemeId, type ThemeCeilingStyleHint, type ThemeLightingMoodHint, type ThemeMetadata } from "@/lib/home/themes/types"; // Stage 7
import { validateUtilityPoints } from "@/lib/home/utilities";
import { mergeElectric } from "@/lib/home/electric/settings";
import { deleteDesign, homeDesigns, loadDesign, migrateDesigns, updateDesign } from "@/lib/home/store";
import { mergeAccess } from "@/lib/home/access";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { report } from "@/lib/home/budget";
import { findMarket } from "@/lib/home/markets";
import { findItem } from "@/lib/home/catalog";
import { designFloorplan, listFloorplans } from "@/lib/home/floorplan";
import { validate } from "@/lib/home/layout";
import { applyConversationPlan } from "@/lib/home/conversation";
import { listJobs } from "@/lib/render/jobs";
import { object, validateImportedPlan } from "@/lib/home/importPlan";
import { LANGS, ORDER_STAGES, type Lang, type OrderStage, type Placement } from "@/lib/home/types";
import { validDate } from "@/lib/home/timeline";
import { isUnits } from "@/lib/home/units";
import { mergeHousehold } from "@/lib/home/household";
import { normNorth } from "@/lib/home/north";
import { applyFixToPlacements } from "@/lib/home/fixes";
import { assertDesignAccess } from "@/lib/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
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
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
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
    const d = await updateDesign(id, (d) => {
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
      if (body.tiling !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring tiling.");
        if (body.tiling === null) delete d.tiling;
        else d.tiling = mergeTilingSettings(d.tiling, body.tiling, designFloorplan(d));
      }
      // Stage 3: custom cabinet settings persistence
      if (body.cabinets !== undefined) {
        if (body.cabinets === null) delete d.cabinets;
        else d.cabinets = mergeCabinetSettings(d.cabinets, body.cabinets, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      // Stage 5: ceiling & feature wall settings persistence
      if (body.ceilingWall !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring ceilings and feature walls.");
        if (body.ceilingWall === null) delete d.ceilingWall;
        else d.ceilingWall = mergeCeilingWallSettings(d.ceilingWall, body.ceilingWall, designFloorplan(d));
      }
      // Stage 6: lighting simulation & sun study settings persistence
      if (body.lighting !== undefined) {
        if (body.lighting === null) delete d.lighting;
        else d.lighting = mergeLightingSettings(d.lighting, body.lighting, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      // Stage 7: whole-home style theme metadata persistence
      if (body.themeMeta !== undefined) {
        if (body.themeMeta === null) {
          delete d.themeMeta;
        } else {
          const tm = object(body.themeMeta);
          if (typeof tm.themeId !== "string" || !(STYLE_THEME_IDS as readonly string[]).includes(tm.themeId)) {
            throw new Error("Unknown style theme.");
          }
          const validCeil = ["flat", "eyelid_border", "two_tier_cove", "floating_trimless", "french_moulding"] as const;
          const validMood = ["warm_home", "daylight_crisp", "wabi_amber", "soft_romantic", "senior_bright"] as const;
          const nextMeta: ThemeMetadata = {
            themeId: tm.themeId as StyleThemeId,
            ...(typeof tm.ceilingStyle === "string" && (validCeil as readonly string[]).includes(tm.ceilingStyle)
              ? { ceilingStyle: tm.ceilingStyle as ThemeCeilingStyleHint }
              : {}),
            ...(typeof tm.ceilingCoveLight === "boolean" ? { ceilingCoveLight: tm.ceilingCoveLight } : {}),
            ...(typeof tm.lightingMood === "string" && (validMood as readonly string[]).includes(tm.lightingMood)
              ? { lightingMood: tm.lightingMood as ThemeLightingMoodHint }
              : {}),
            ...(typeof tm.colorTempK === "number" && Number.isFinite(tm.colorTempK)
              ? { colorTempK: Math.max(1800, Math.min(10000, Math.round(tm.colorTempK))) }
              : {}),
            appliedAt: typeof tm.appliedAt === "number" && Number.isFinite(tm.appliedAt) ? tm.appliedAt : Date.now(),
          };
          d.themeMeta = nextMeta;
        }
      }
      // Stage 8: parametric openings & multi-level/staircase persistence
      if (body.openings !== undefined) {
        if (body.openings === null) delete d.openings;
        else d.openings = mergeOpeningsSettings(d.openings, body.openings, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      if (body.levels !== undefined) {
        if (body.levels === null) delete d.levels;
        else d.levels = mergeLevelsSettings(d.levels, body.levels, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      // Stage 11: wall demolition/reconstruction, structural elements, floor borders & magnetic tracks persistence
      if (body.renovation !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring renovation changes.");
        if (body.renovation === null) delete d.renovation;
        else d.renovation = mergeRenovationSettings(d.renovation, body.renovation, designFloorplan(d));
      }
      if (body.gallery !== undefined) {
        if (body.gallery === true) {
          if (!listJobs(d.id).some((j) => j.status === "done" && j.quality !== "panorama")) throw new Error("Generate a render first — the gallery shows your render, anonymously.");
          d.gallery = { sharedAt: Date.now() };
        } else {
          delete d.gallery;
        }
      }
      if (body.applyFix !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const { uid, toItemId } = object(body.applyFix);
        if (typeof uid !== "string" || typeof toItemId !== "string") throw new Error("Invalid fix target.");
        const res = applyFixToPlacements(designFloorplan(d), d.placements, uid, toItemId);
        if (!res.ok) throw new Error(res.error);
        d.placements = res.placements;
      }
      if (body.movePlacement !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const { uid, x, z } = object(body.movePlacement);
        const p = d.placements.find((q) => q.uid === uid);
        if (!p) throw new Error("Unknown placement.");
        if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) throw new Error("Invalid position.");
        const fp = designFloorplan(d);
        const np = { ...p, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
        if (!validate(fp, d.placements.filter((q) => q.uid !== uid), np).ok) throw new Error("That spot is blocked by a wall, a door or another piece.");
        d.placements = d.placements.map((q) => (q.uid === uid ? np : q));
      }
      if (body.restore !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const { placements, finishes } = object(body.restore);
        if (!Array.isArray(placements)) throw new Error("Invalid snapshot.");
        const fp = designFloorplan(d);
        const clean: Placement[] = [];
        for (const raw of placements.slice(0, 200)) {
          const p = object(raw);
          if (typeof p.uid !== "string" || typeof p.itemId !== "string" || typeof p.roomId !== "string" || typeof p.x !== "number" || typeof p.z !== "number" || typeof p.rot !== "number") continue;
          if (!findItem(p.itemId) || !fp.rooms.some((r) => r.id === p.roomId)) continue;
          const cand: Placement = { uid: p.uid, itemId: p.itemId, roomId: p.roomId, x: p.x, z: p.z, rot: p.rot };
          if (validate(fp, clean, cand).ok) clean.push(cand);
        }
        d.placements = clean;
        if (finishes !== undefined) d.finishes = validateFinishes(finishes);
      }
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
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.homeId && (await homeDesigns(d.homeId)).length <= 1) return Response.json({ error: "A home keeps at least one plan." }, { status: 409 });
  await deleteDesign(d.id);
  return Response.json({ ok: true });
}
