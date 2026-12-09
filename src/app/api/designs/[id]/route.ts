import { validateFinishes } from "@/lib/home/finishes";
import { mergeSurfaceFinishes } from "@/lib/home/surfaceBrush"; // Item #168
import { validateWallEditedPlan } from "@/lib/home/wallEdit"; // Item #168
import { checkWallDemolitionGuard, detectStructuralViolationInFloorplanEdit } from "@/lib/home/structuralGuard";
import { mergeTilingSettings } from "@/lib/home/tiling/presets";
import { mergeCabinetSettings } from "@/lib/home/cabinet/presets"; // Stage 3
import { mergeCeilingWallSettings } from "@/lib/home/ceilingWall/presets"; // Stage 5
import { mergeLightingSettings } from "@/lib/home/lighting/presets"; // Stage 6
import { mergeOpeningsSettings } from "@/lib/home/openings/presets"; // Stage 8
import { mergeLevelsSettings, resolveLevelFloorplan } from "@/lib/home/levels/multiLevel"; // Stage 8 + Villa Stage A
import { isCustomModelItemId, customModelItemId, mergeCustomAssets } from "@/lib/home/customAssets"; // Stage 9
import { mergeRenovationSettings } from "@/lib/home/renovation/decorAdvanced"; // Stage 11
import { STYLE_THEME_IDS, type StyleThemeId, type ThemeCeilingStyleHint, type ThemeLightingMoodHint, type ThemeMetadata } from "@/lib/home/themes/types"; // Stage 7
import { validateUtilityPoints } from "@/lib/home/utilities";
import { mergeElectric } from "@/lib/home/electric/settings";
import { deleteDesign, homeDesigns, loadDesign, loadHome, migrateDesigns, updateDesign } from "@/lib/home/store";
import { mergeAccess } from "@/lib/home/access";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { report } from "@/lib/home/budget";
import { findMarket } from "@/lib/home/markets";
import { findItem } from "@/lib/home/catalog";
import { designFloorplan, listFloorplans } from "@/lib/home/floorplan";
import { roomInterior } from "@/lib/home/geometry"; // Stage 9
import { autoPlace, pointInPolygon, resolveMovedPlacement, validate } from "@/lib/home/layout"; // Stage 9
import { applyConversationPlan } from "@/lib/home/conversation";
import { listJobs } from "@/lib/home/aiRender/store"; // Stage 10
import {
  evaluateFloorplanQuality,
  isUploadedImportedFloorplan,
  object,
  remapSourceCropForBounds,
  resolveAdjacencyGapTolM,
  validateImportedPlan,
} from "@/lib/home/importPlan";
import { saveFloorplanSourceImage } from "@/lib/home/floorplanImageFs";
import { LANGS, ORDER_STAGES, type Lang, type OrderStage, type Placement } from "@/lib/home/types";
import { validDate } from "@/lib/home/timeline";
import { isUnits } from "@/lib/home/units";
import { mergeHousehold } from "@/lib/home/household";
import { normNorth } from "@/lib/home/north";
import { applyFixToPlacements } from "@/lib/home/fixes";
import { applyFengshuiRemedy } from "@/lib/home/fengshui";
import { evolveKidsRoomLayout, mergeKidsRoomSettings } from "@/lib/home/kidsRoom";
import { applyPetFriendlyLayout, mergePetHomeSettings } from "@/lib/home/petHome"; // Item #165
import { mergeWholeHomeSafetyState } from "@/lib/home/wholeHomeChildSafety"; // Item #161
import { mergeAirQualitySettings } from "@/lib/home/airQuality"; // Item #161
import { mergeConstructionState } from "@/lib/home/constructionTracker";
import { mergeCameraBookmarks } from "@/lib/home/cameraPresets"; // Item #170
import { sanitizeCustomSize, withoutCustomSize } from "@/lib/home/furnitureSizing"; // 家具卖场尺码模拟器
import { requireUserSession } from "@/lib/auth";
import { assertDesignAccess } from "@/lib/session";

class StructuralGuardError extends Error {
  code = "LOAD_BEARING_BLOCKED" as const;
}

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
  const auth = requireUserSession(req, "请先登录后再修改设计方案。", { action: "update_design" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = object(JSON.parse((await readBody(req, 1536 * 1024)).toString("utf8")));
  } catch (error) {
    return error instanceof BodyTooLarge
      ? Response.json({ error: "Design payload is too large." }, { status: 413 })
      : Response.json({ error: "Invalid design data." }, { status: 400 });
  }
  const { market, lang, floorplanId, access } = body;
  const needPreLoad =
    body.fengshuiRemedy !== undefined ||
    (body.importedFloorplan !== undefined && typeof body.floorplanSourceImageDataUrl === "string");
  const preLoadedDesign = needPreLoad ? await loadDesign(id) : null;
  const homeForFs =
    body.fengshuiRemedy !== undefined && preLoadedDesign?.homeId
      ? await loadHome(preLoadedDesign.homeId)
      : null;
  const savedUnderlayAsset =
    body.importedFloorplan !== undefined &&
    typeof body.floorplanSourceImageDataUrl === "string" &&
    body.floorplanSourceImageDataUrl.startsWith("data:image/") &&
    preLoadedDesign?.homeId
      ? await saveFloorplanSourceImage(preLoadedDesign.homeId, body.floorplanSourceImageDataUrl).catch(() => null)
      : null;
  const cabinetRemeasureWarnings: { cabinetId: string; name: string; reason: string }[] = [];
  try {
    const d = await updateDesign(id, (d) => {
      if (typeof market === "string" && findMarket(market)) d.market = market.toUpperCase();
      if (LANGS.includes(lang as Lang)) d.lang = lang as Lang;
      if (body.importedFloorplan !== undefined) {
        if ((d.floorplanRevision ?? 0) !== body.expectedFloorplanRevision) throw new Error("The floor plan changed. Reopen the upload before replacing it.");
        if ((d.placements.length || d.utilityPoints?.length) && body.replacePlan !== true) throw new Error("Confirm replacing the plan and clearing its furniture and service points.");
        const validatedImport = validateImportedPlan(body.importedFloorplan);
        validatedImport.recognition = {
          ...(validatedImport.recognition ?? { engine: "manual", confidence: "high" }),
          fromUpload: true,
          ...(savedUnderlayAsset ? { sourceImageAsset: savedUnderlayAsset } : {}),
        };
        applyConversationPlan(d, validatedImport);
      } else if (body.wallEditFloorplan !== undefined) {
        // Item #168 + Item #197: Free wall drag / resize / room merge-split with server-side Load-Bearing Safety Guard!
        // Recognition Correction Mode (`floorplanCorrectionMode: true`) is strictly restricted to user-uploaded
        // imported floorplans (`isUploadedImportedFloorplan(prevImported)`) so built-in preset homes can NEVER
        // bypass load-bearing locks even after an earlier legal partition edit.
        const prevFp = d.awaitingFloorplan ? null : designFloorplan(d);
        const prevImported = d.importedFloorplan;
        const wasUploadedPlan = isUploadedImportedFloorplan(prevImported);
        const isRecognitionCorrection = body.floorplanCorrectionMode === true && wasUploadedPlan;
        const validated = validateWallEditedPlan(body.wallEditFloorplan, { checkOverlap: isRecognitionCorrection });
        if (prevFp && !isRecognitionCorrection) {
          const violation = detectStructuralViolationInFloorplanEdit(prevFp, validated, {
            shelterRoomId: d.electric?.shelterRoomId,
            market: d.market,
          });
          if (violation) {
            throw new StructuralGuardError(
              (violation.legalWarning ?? violation.reason)[d.lang] ?? violation.reason["zh-Hans"],
            );
          }
        }
        // Preserve persisted source underlay asset & keep sourceCrop locked to updated world bounds
        const prevRec = prevImported?.recognition;
        const nextCrop =
          prevFp && prevRec?.sourceCrop
            ? remapSourceCropForBounds(prevFp.bounds, prevRec.sourceCrop, validated.bounds)
            : prevRec?.sourceCrop;
        const quality = evaluateFloorplanQuality(validated.rooms, validated.bounds, {
          adjacencyGapTolM: resolveAdjacencyGapTolM({
            format: validated.format,
            recognition: prevRec ?? (wasUploadedPlan ? { engine: "manual", fromUpload: true } : undefined),
          }),
          minSharedEdgeM: 0.3,
        });
        validated.recognition = {
          ...(prevRec ? { ...prevRec } : {}),
          engine: "manual",
          confidence: quality.confidence,
          connectedComponents: quality.connectedComponents,
          ...(quality.isolatedRoomIds.length > 0 ? { isolatedRoomIds: quality.isolatedRoomIds } : { isolatedRoomIds: undefined }),
          bboxFillRatio: quality.bboxFillRatio,
          ...(quality.issues.length > 0 ? { issues: quality.issues } : { issues: undefined }),
          ...(nextCrop ? { sourceCrop: nextCrop } : {}),
          ...(prevRec?.sourceImageAsset ? { sourceImageAsset: prevRec.sourceImageAsset } : {}),
          ...(wasUploadedPlan ? { fromUpload: true } : { fromUpload: undefined }),
        };
        d.importedFloorplan = validated;
        d.floorplanId = validated.id;
        d.floorplanRevision = (d.floorplanRevision ?? 0) + 1;
        delete d.awaitingFloorplan;
        // Reconcile existing furniture placements to the updated rooms (keep inside room, nudge into roomInterior if wall moved over it)
        const nextPlacements: Placement[] = [];
        for (const p of d.placements) {
          const containingRoom =
            validated.rooms.find((r) => pointInPolygon({ x: p.x, z: p.z }, r.polygon)) ??
            validated.rooms.find((r) => r.id === p.roomId);
          if (!containingRoom) continue;
          if (pointInPolygon({ x: p.x, z: p.z }, containingRoom.polygon)) {
            nextPlacements.push({ ...p, roomId: containingRoom.id });
          } else {
            const ctr = roomInterior(containingRoom.polygon);
            nextPlacements.push({
              ...p,
              roomId: containingRoom.id,
              x: Math.round(ctr.x * 100) / 100,
              z: Math.round(ctr.z * 100) / 100,
            });
          }
        }
        d.placements = nextPlacements;
        // P0-6: Check existing custom cabinets against updated wall polygons after free wall edit
        if (d.cabinets?.items?.length) {
          d.cabinets = {
            ...d.cabinets,
            items: d.cabinets.items.map((cab) => {
              if (!cab.worldPos) return cab;
              const matchedRoom =
                validated.rooms.find((r) => pointInPolygon({ x: cab.worldPos!.x, z: cab.worldPos!.z }, r.polygon)) ??
                validated.rooms.find((r) => r.id === cab.roomId);
              if (!matchedRoom) {
                const reason = "原所属房间在调墙后已移除或合并，开料前必须重新复尺定位";
                cabinetRemeasureWarnings.push({ cabinetId: cab.id, name: cab.name || cab.kind, reason });
                return { ...cab, needsRemeasure: true, remeasureReason: reason };
              }
              const inside = pointInPolygon({ x: cab.worldPos.x, z: cab.worldPos.z }, matchedRoom.polygon);
              // Also verify four corners of cabinet footprint stay inside room polygon
              const rad = (cab.worldPos.rot * Math.PI) / 180;
              const hw = cab.widthMm / 2000;
              const hd = cab.depthMm / 2000;
              const cos = Math.cos(rad);
              const sin = Math.sin(rad);
              const corners = [
                { x: cab.worldPos.x - hw * cos - hd * sin, z: cab.worldPos.z + hw * sin - hd * cos },
                { x: cab.worldPos.x + hw * cos - hd * sin, z: cab.worldPos.z - hw * sin - hd * cos },
                { x: cab.worldPos.x - hw * cos + hd * sin, z: cab.worldPos.z + hw * sin + hd * cos },
                { x: cab.worldPos.x + hw * cos + hd * sin, z: cab.worldPos.z - hw * sin + hd * cos },
              ];
              const allCornersInside = inside && corners.every((pt) => pointInPolygon(pt, matchedRoom.polygon));
              if (!allCornersInside) {
                const reason = inside
                  ? "墙体位移后柜体轮廓越出房间边界，请复核柜宽/柜深后再发单排产"
                  : "墙体移动后柜体中心落出房间边界，已移回室内并标记待复尺";
                cabinetRemeasureWarnings.push({ cabinetId: cab.id, name: cab.name || cab.kind, reason });
                const ctr = inside ? cab.worldPos : roomInterior(matchedRoom.polygon);
                return {
                  ...cab,
                  roomId: matchedRoom.id,
                  worldPos: {
                    ...cab.worldPos,
                    x: Math.round(ctr.x * 100) / 100,
                    z: Math.round(ctr.z * 100) / 100,
                  },
                  needsRemeasure: true,
                  remeasureReason: reason,
                };
              }
              return { ...cab, roomId: matchedRoom.id, needsRemeasure: false, remeasureReason: undefined };
            }),
          };
        }
        if (d.surfaceFinishes) {
          d.surfaceFinishes = mergeSurfaceFinishes(undefined, d.surfaceFinishes, validated);
        }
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
      if (body.surfaceFinishes !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before brushing surface materials.");
        if (body.surfaceFinishes === null) delete d.surfaceFinishes;
        else d.surfaceFinishes = mergeSurfaceFinishes(d.surfaceFinishes, body.surfaceFinishes, designFloorplan(d));
      }
      if (body.tiling !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring tiling.");
        if (body.tiling === null) delete d.tiling;
        else d.tiling = mergeTilingSettings(d.tiling, body.tiling, designFloorplan(d));
      }
      // Stage 3: custom cabinet settings persistence
      if (body.cabinets !== undefined) {
        if (body.cabinets === null) delete d.cabinets;
        else d.cabinets = mergeCabinetSettings(d.cabinets, body.cabinets, d.awaitingFloorplan ? undefined : designFloorplan(d), d.levels);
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
      // Stage 9: custom showroom textures & GLB model metadata persistence
      if (body.customAssets !== undefined) {
        if (body.customAssets === null) delete d.customAssets;
        else d.customAssets = mergeCustomAssets(d.customAssets, body.customAssets, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      // Stage 11 + Item #197: wall demolition/reconstruction with hard server-side structural guard (400 rejection)
      if (body.renovation !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring renovation changes.");
        if (body.renovation === null) {
          delete d.renovation;
        } else {
          const fp = designFloorplan(d);
          const mergedReno = mergeRenovationSettings(d.renovation, body.renovation, fp);
          for (const w of mergedReno.walls) {
            if (w.kind !== "demolish") continue;
            const guard = checkWallDemolitionGuard(fp, w, {
              shelterRoomId: d.electric?.shelterRoomId,
              market: d.market,
              forceLoadBearing: w.isLoadBearing,
            });
            if (guard.blocked) {
              throw new StructuralGuardError(
                (guard.legalWarning ?? guard.reason)[d.lang] ?? guard.reason["zh-Hans"],
              );
            }
          }
          d.renovation = mergedReno;
        }
      }
      // Growable Kids Room 3D Engine: persist settings & optionally run atomic 3-stage layout evolution
      if (body.kidsRoom !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring a growable kids' room.");
        if (body.kidsRoom === null) delete d.kidsRoom;
        else d.kidsRoom = mergeKidsRoomSettings(d.kidsRoom, body.kidsRoom, designFloorplan(d));
      }
      // Item #161: Whole-Home Child Safety checklist & Low-VOC eco-auxiliary material confirmation persistence
      if (body.wholeHomeSafety !== undefined) {
        if (body.wholeHomeSafety === null) delete d.wholeHomeSafety;
        else d.wholeHomeSafety = mergeWholeHomeSafetyState(d.wholeHomeSafety, body.wholeHomeSafety);
      }
      // Item #161: Post-completion HCHO / TVOC per-room air quality ledger persistence
      if (body.airQuality !== undefined) {
        if (body.airQuality === null) delete d.airQuality;
        else d.airQuality = mergeAirQualitySettings(d.airQuality, body.airQuality, d.awaitingFloorplan ? undefined : designFloorplan(d));
      }
      // Construction Command Center: Gantt schedule, 7-phase site inspections, expense ledger & material comparisons
      if (body.construction !== undefined) {
        if (body.construction === null) delete d.construction;
        else d.construction = mergeConstructionState(d.construction, body.construction);
      }
      // Item #170: 3D multi-camera bookmarks & keyframe tour persistence
      if (body.cameraBookmarks !== undefined) {
        if (body.cameraBookmarks === null) delete d.cameraBookmarks;
        else d.cameraBookmarks = mergeCameraBookmarks(d.cameraBookmarks, body.cameraBookmarks);
      }
      if (body.applyKidsRoom !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before configuring a growable kids' room.");
        const fp = designFloorplan(d);
        const merged = mergeKidsRoomSettings(d.kidsRoom, body.applyKidsRoom, fp);
        const evolveFlag = object(body.applyKidsRoom).evolve !== false;
        const nextRev = (d.kidsRoom?.revision ?? 0) + (evolveFlag ? 1 : 0);
        const nextSettings = { ...merged, enabled: true, revision: nextRev };
        if (evolveFlag) {
          const evolved = evolveKidsRoomLayout({
            fp,
            roomId: nextSettings.roomId,
            stage: nextSettings.stage,
            existingPlacements: d.placements,
            cabinets: d.cabinets,
            levels: d.levels,
            revision: nextRev,
          });
          if (!evolved.ok) throw new Error(evolved.reason ?? "Could not lay out growable kids' room furniture.");
          d.placements = evolved.placements;
        }
        d.kidsRoom = nextSettings;
      }
      // Item #165: 3D Pet-Friendly Home Engine persistence & atomic layout sync
      if (body.petHome !== undefined) {
        if (body.petHome === null) delete d.petHome;
        else {
          d.petHome = mergePetHomeSettings(d.petHome, body.petHome, {
            household: d.household,
            kidsRoom: d.kidsRoom,
            placements: d.placements,
            fp: d.awaitingFloorplan ? undefined : designFloorplan(d),
          });
        }
      }
      if (body.applyPetLayout !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan before laying out pet-friendly facilities.");
        const fp = designFloorplan(d);
        const merged = mergePetHomeSettings(d.petHome, body.applyPetLayout, {
          household: d.household,
          kidsRoom: d.kidsRoom,
          placements: d.placements,
          fp,
        });
        const nextSettings = { ...merged, enabled: true };
        const laid = applyPetFriendlyLayout({
          fp,
          placements: d.placements,
          settings: nextSettings,
          cabinets: d.cabinets,
          levels: d.levels,
          kidsRoom: d.kidsRoom,
          levelIndex: d.levels?.activeLevelIndex ?? 0,
        });
        if (!laid.ok) throw new Error(laid.reason ?? "Could not lay out pet-friendly facilities.");
        d.placements = laid.placements;
        d.petHome = nextSettings;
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
        const res = applyFixToPlacements(designFloorplan(d), d.placements, uid, toItemId, d.cabinets);
        if (!res.ok) throw new Error(res.error);
        d.placements = res.placements;
      }
      // 格局风水一键空间化解：确定性引擎校验零穿模后落位，支持多层 levelIndex 与房屋指北针同步
      if (body.fengshuiRemedy !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const { findingId, levelIndex } = object(body.fengshuiRemedy);
        if (typeof findingId !== "string" || !findingId) throw new Error("Invalid remedy target.");
        const lvl = typeof levelIndex === "number" && Number.isInteger(levelIndex) ? levelIndex : undefined;
        const res = applyFengshuiRemedy(homeForFs ? { north: homeForFs.north } : null, d, findingId, designFloorplan(d), lvl);
        if (!res.ok) throw new Error(res.message[d.lang]);
        d.placements = res.design.placements;
      }
      // Stage 9: direct canvas manipulation actions (rotate / duplicate / swap / delete / place custom GLB)
      if (body.placementAction !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const act = object(body.placementAction);
        const op = String(act.op ?? "");
        const baseFp = designFloorplan(d);
        const fpForLevel = (lvl?: number) => (d.levels?.enabled ? resolveLevelFloorplan(baseFp, d.levels, lvl ?? d.levels.activeLevelIndex) : baseFp);
        const optsForLevel = (lvl?: number) => ({
          ...(d.cabinets?.items?.length ? { cabinets: d.cabinets } : {}),
          ...(d.levels?.enabled ? { levels: d.levels, levelIndex: lvl ?? d.levels.activeLevelIndex } : {}),
        });
        if (op === "delete") {
          const uid = String(act.uid ?? "");
          if (!d.placements.some((q) => q.uid === uid)) throw new Error("Unknown placement.");
          d.placements = d.placements.filter((q) => q.uid !== uid);
        } else if (op === "rotate") {
          const uid = String(act.uid ?? "");
          const p = d.placements.find((q) => q.uid === uid);
          if (!p) throw new Error("Unknown placement.");
          const fp = fpForLevel(p.levelIndex);
          const cabOpts = optsForLevel(p.levelIndex);
          const delta = typeof act.deltaDeg === "number" && Number.isFinite(act.deltaDeg) ? act.deltaDeg : 90;
          const nextRot = (((p.rot + delta) % 360) + 360) % 360;
          const others = d.placements.filter((q) => q.uid !== uid);
          if (isCustomModelItemId(p.itemId)) {
            d.placements = d.placements.map((q) => (q.uid === uid ? { ...q, rot: nextRot } : q));
          } else {
            const exact: Placement = { ...p, rot: nextRot };
            if (validate(fp, others, exact, cabOpts).ok) {
              d.placements = d.placements.map((q) => (q.uid === uid ? exact : q));
            } else {
              // Nudge inward inside room so rotating a wall-hugging sofa/bed (2.1m wide vs 0.88m deep) succeeds cleanly
              let placed: Placement | null = null;
              for (const r of [0.1, 0.25, 0.45, 0.65, 0.85, 1.1, 1.4]) {
                for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
                  const cand: Placement = { ...exact, x: Math.round((p.x + dx) * 100) / 100, z: Math.round((p.z + dz) * 100) / 100 };
                  if (validate(fp, others, cand, cabOpts).ok) { placed = cand; break; }
                }
                if (placed) break;
              }
              if (!placed) {
                // Fine distance-sorted 2D grid around (p.x, p.z) handles asymmetric clearances (e.g. coffee table + wall/cabinet)
                const offsets: [number, number][] = [];
                for (let gx = -1.5; gx <= 1.501; gx += 0.15) {
                  for (let gz = -1.5; gz <= 1.501; gz += 0.15) {
                    if (Math.abs(gx) < 0.01 && Math.abs(gz) < 0.01) continue;
                    offsets.push([gx, gz]);
                  }
                }
                offsets.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
                for (const [dx, dz] of offsets) {
                  const cand: Placement = { ...exact, x: Math.round((p.x + dx) * 100) / 100, z: Math.round((p.z + dz) * 100) / 100 };
                  if (validate(fp, others, cand, cabOpts).ok) { placed = cand; break; }
                }
              }
              if (!placed) {
                const room = fp.rooms.find((r) => r.id === p.roomId);
                if (room) {
                  const ctr = roomInterior(room.polygon);
                  const cand: Placement = { ...exact, x: Math.round(ctr.x * 100) / 100, z: Math.round(ctr.z * 100) / 100 };
                  if (validate(fp, others, cand, cabOpts).ok) placed = cand;
                }
              }
              if (!placed) throw new Error("Not enough clearance to rotate here.");
              d.placements = d.placements.map((q) => (q.uid === uid ? placed : q));
            }
          }
        } else if (op === "duplicate") {
          const uid = String(act.uid ?? "");
          const p = d.placements.find((q) => q.uid === uid);
          if (!p) throw new Error("Unknown placement.");
          const fp = fpForLevel(p.levelIndex);
          const cabOpts = optsForLevel(p.levelIndex);
          const newUid = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
          if (isCustomModelItemId(p.itemId)) {
            const room = fp.rooms.find((r) => r.id === p.roomId);
            if (!room) throw new Error("Unknown room.");
            const candPt = pointInPolygon({ x: p.x + 0.35, z: p.z + 0.35 }, room.polygon)
              ? { x: Math.round((p.x + 0.35) * 100) / 100, z: Math.round((p.z + 0.35) * 100) / 100 }
              : roomInterior(room.polygon);
            d.placements = [...d.placements, { uid: newUid, itemId: p.itemId, roomId: p.roomId, x: candPt.x, z: candPt.z, rot: p.rot, ...(p.levelIndex !== undefined ? { levelIndex: p.levelIndex } : {}), ...(p.customSize ? { customSize: p.customSize } : {}) }];
          } else {
            const placed = autoPlace(fp, d.placements, newUid, p.itemId, p.roomId, undefined, undefined, cabOpts);
            if (!placed) throw new Error("No space left in this room to duplicate this piece.");
            d.placements = [...d.placements, { ...placed, ...(p.customSize ? { customSize: p.customSize } : {}) }];
          }
        } else if (op === "swap") {
          const uid = String(act.uid ?? "");
          const toItemId = String(act.toItemId ?? "");
          const p = d.placements.find((q) => q.uid === uid);
          if (!p) throw new Error("Unknown placement.");
          if (!findItem(toItemId)) throw new Error("Unknown replacement item.");
          const fp = fpForLevel(p.levelIndex);
          const cabOpts = optsForLevel(p.levelIndex);
          const others = d.placements.filter((q) => q.uid !== uid);
          const direct: Placement = withoutCustomSize({ ...p, itemId: toItemId });
          if (validate(fp, others, direct, cabOpts).ok) {
            d.placements = d.placements.map((q) => (q.uid === uid ? direct : q));
          } else {
            const placed = autoPlace(fp, others, uid, toItemId, p.roomId, undefined, undefined, cabOpts);
            if (!placed) throw new Error("Replacement piece does not fit in this room.");
            d.placements = d.placements.map((q) => (q.uid === uid ? placed : q));
          }
        } else if (op === "resize") {
          // 家具卖场尺码模拟器：写入 / 清除这一件家具的自定义尺码（米）。尺码会被夹紧在物理边界内；
          // 故意不做摆放校验——超尺、碰撞由匹配度引擎如实报告给屋主，而不是拒绝保存。
          const uid = String(act.uid ?? "");
          const p = d.placements.find((q) => q.uid === uid);
          if (!p) throw new Error("Unknown placement.");
          const next = act.customSize === null || act.customSize === undefined ? withoutCustomSize(p) : { ...p, customSize: sanitizeCustomSize(object(act.customSize) as { w: number; d: number; h?: number }) };
          d.placements = d.placements.map((q) => (q.uid === uid ? next : q));
        } else if (op === "add_custom") {
          const assetId = String(act.assetId ?? "");
          const glb = d.customAssets?.items?.find((a) => a.kind === "glb" && a.id === assetId);
          if (!glb) throw new Error("Unknown custom 3D model.");
          const activeLvl = d.levels?.enabled ? d.levels.activeLevelIndex : undefined;
          const fp = fpForLevel(activeLvl);
          const roomId = typeof act.roomId === "string" ? act.roomId : "";
          const room = fp.rooms.find((r) => r.id === roomId) ?? fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
          if (!room) throw new Error("No room available.");
          const pt = roomInterior(room.polygon);
          const newUid = `cg${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
          d.placements = [...d.placements, { uid: newUid, itemId: customModelItemId(glb.id), roomId: room.id, x: Math.round(pt.x * 100) / 100, z: Math.round(pt.z * 100) / 100, rot: 0, ...(activeLvl !== undefined ? { levelIndex: activeLvl } : {}) }];
        } else {
          throw new Error("Unknown placement action.");
        }
      }
      if (body.movePlacement !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const { uid, x, z } = object(body.movePlacement);
        const p = d.placements.find((q) => q.uid === uid);
        if (!p) throw new Error("Unknown placement.");
        if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z)) throw new Error("Invalid position.");
        const baseFp = designFloorplan(d);
        const fp = d.levels?.enabled ? resolveLevelFloorplan(baseFp, d.levels, p.levelIndex ?? 0) : baseFp;
        const cabOpts = {
          ...(d.cabinets?.items?.length ? { cabinets: d.cabinets } : {}),
          ...(d.levels?.enabled ? { levels: d.levels, levelIndex: p.levelIndex ?? 0 } : {}),
        };
        const resolved = resolveMovedPlacement(fp, d.placements, p, x, z, cabOpts);
        if (!resolved.ok) {
          if (isCustomModelItemId(p.itemId)) throw new Error("Keep the custom model inside the room.");
          throw new Error("That spot is blocked by a wall, a door or another piece.");
        }
        d.placements = d.placements.map((q) => (q.uid === uid ? resolved.placement : q));
      }
      if (body.restore !== undefined) {
        if (d.awaitingFloorplan) throw new Error("Add a floor plan first.");
        const snap = object(body.restore);
        const { placements, finishes } = snap;
        if (!Array.isArray(placements)) throw new Error("Invalid snapshot.");
        const fp = designFloorplan(d);
        // Stage 9 + Villa Stage A: restore levels & customAssets FIRST so multi-story placements/cabinets validate against their floor!
        const isFull = snap.fullSnapshot === true;
        if (snap.levels !== undefined) {
          if (snap.levels === null) delete d.levels;
          else d.levels = mergeLevelsSettings(undefined, snap.levels, fp);
        } else if (isFull) {
          delete d.levels;
        }
        if (snap.customAssets !== undefined) {
          if (snap.customAssets === null) delete d.customAssets;
          else d.customAssets = mergeCustomAssets(d.customAssets, snap.customAssets, fp);
        } else if (isFull) {
          delete d.customAssets;
        }
        const customGlbIds = new Set((d.customAssets?.items ?? []).filter((a) => a.kind === "glb").map((a) => customModelItemId(a.id)));
        const clean: Placement[] = [];
        for (const raw of placements.slice(0, 200)) {
          const p = object(raw);
          if (typeof p.uid !== "string" || typeof p.itemId !== "string" || typeof p.roomId !== "string" || typeof p.x !== "number" || typeof p.z !== "number" || typeof p.rot !== "number") continue;
          const levelIndex = typeof p.levelIndex === "number" && Number.isFinite(p.levelIndex) ? Math.round(p.levelIndex) : undefined;
          const lvlFp = d.levels?.enabled ? resolveLevelFloorplan(fp, d.levels, levelIndex ?? 0) : fp;
          const room = lvlFp.rooms.find((r) => r.id === p.roomId);
          if (!room) continue;
          const customSize = sanitizeCustomSize(p.customSize as { w: number; d: number; h?: number } | undefined);
          const cand: Placement = {
            uid: p.uid,
            itemId: p.itemId,
            roomId: p.roomId,
            x: p.x,
            z: p.z,
            rot: p.rot,
            ...(levelIndex !== undefined ? { levelIndex } : {}),
            ...(customSize ? { customSize } : {}),
          };
          const valOpts = d.levels?.enabled ? { levels: d.levels, levelIndex: levelIndex ?? 0 } : undefined;
          if (customGlbIds.has(p.itemId)) {
            if (pointInPolygon({ x: cand.x, z: cand.z }, room.polygon)) clean.push(cand);
          } else if (findItem(p.itemId) && validate(lvlFp, clean, cand, valOpts).ok) {
            clean.push(cand);
          }
        }
        d.placements = clean;
        if (finishes !== undefined) {
          if (finishes === null) delete d.finishes;
          else d.finishes = validateFinishes(finishes);
        } else if (isFull) {
          delete d.finishes;
        }
        if (snap.surfaceFinishes !== undefined) {
          if (snap.surfaceFinishes === null) delete d.surfaceFinishes;
          else d.surfaceFinishes = mergeSurfaceFinishes(undefined, snap.surfaceFinishes, fp);
        } else if (isFull) {
          delete d.surfaceFinishes;
        }
        // Stage 9: multi-module global undo/redo restore
        if (snap.tiling !== undefined) {
          if (snap.tiling === null) delete d.tiling;
          else d.tiling = mergeTilingSettings(undefined, snap.tiling, fp);
        } else if (isFull) {
          delete d.tiling;
        }
        if (snap.cabinets !== undefined) {
          if (snap.cabinets === null) delete d.cabinets;
          else d.cabinets = mergeCabinetSettings(undefined, snap.cabinets, fp, d.levels);
        } else if (isFull) {
          delete d.cabinets;
        }
        if (snap.ceilingWall !== undefined) {
          if (snap.ceilingWall === null) delete d.ceilingWall;
          else d.ceilingWall = mergeCeilingWallSettings(undefined, snap.ceilingWall, fp);
        } else if (isFull) {
          delete d.ceilingWall;
        }
        if (snap.lighting !== undefined) {
          if (snap.lighting === null) delete d.lighting;
          else d.lighting = mergeLightingSettings(undefined, snap.lighting, fp);
        } else if (isFull) {
          delete d.lighting;
        }
        if (snap.openings !== undefined) {
          if (snap.openings === null) delete d.openings;
          else d.openings = mergeOpeningsSettings(undefined, snap.openings, fp);
        } else if (isFull) {
          delete d.openings;
        }
        // Stage 11: restore wall demolition/reconstruction, structural elements, floor borders & magnetic tracks
        if (snap.renovation !== undefined) {
          if (snap.renovation === null) delete d.renovation;
          else d.renovation = mergeRenovationSettings(undefined, snap.renovation, fp);
        } else if (isFull) {
          delete d.renovation;
        }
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
    return Response.json({
      design: d,
      ...report(d),
      ...(cabinetRemeasureWarnings.length ? { cabinetRemeasureWarnings } : {}),
    });
  } catch (e) {
    if (e instanceof StructuralGuardError) {
      return Response.json(
        { error: e.message, blocked: true, code: e.code },
        { status: 400 },
      );
    }
    return Response.json({ error: (e as Error).message }, { status: 422 });
  }
}

/** 删除方案；房屋至少保留一个方案。 */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUserSession(req, "请先登录后再删除设计方案。", { action: "delete_design" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  if (d.homeId && (await homeDesigns(d.homeId)).length <= 1) return Response.json({ error: "A home keeps at least one plan." }, { status: 409 });
  await deleteDesign(d.id);
  return Response.json({ ok: true });
}
