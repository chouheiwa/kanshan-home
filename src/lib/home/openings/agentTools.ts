// Stage 8: Self-contained deterministic agent tool definitions & handlers for
// Parametric Openings / Balcony Enclosure Auditing & Multi-Level Floorplans / Staircases.
// Ready to register cleanly into src/lib/agent/tools.ts during unified Phase II merge (2 lines):
//   import { OPENINGS_LEVELS_TOOL_DEFS, isOpeningsLevelsTool, runOpeningsLevelsTool } from "../home/openings/agentTools";
//   (append ...OPENINGS_LEVELS_TOOL_DEFS to TOOL_DEFS and add: if (isOpeningsLevelsTool(name)) return runOpeningsLevelsTool(name, args, { design: d, scope });)
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { designFloorplan } from "../floorplan";
import {
  computeStairGeometry,
  createDuplexTemplate,
  defaultStairForFloorplan,
  LEVEL_VIEW_MODES,
  mergeLevelsSettings,
  resolveLevelFloorplan,
  ROOF_MATERIALS,
  ROOF_STYLES,
  STAIR_KINDS,
  STAIR_MATERIALS,
  summarizeMultiLevel,
  type LevelViewMode,
  type RoofMaterial,
  type RoofStyle,
  type StairKind,
  type StairMaterial,
  type VoidPolygon,
} from "../levels";
import type { ChatArtifact, Design } from "../types";
import { fmtArea, fmtDims, fmtLen, unitsOf } from "../units";
import { auditBalconyQuote, buildOpeningsBom } from "./calc";
import {
  createOpeningFromPreset,
  defaultPresetForOpeningKind,
  mergeOpeningsSettings,
  OPENING_PRESETS,
  suggestOpeningsForFloorplan,
} from "./presets";
import {
  GLASS_SPECS,
  OPENING_KINDS,
  PROFILE_SERIES,
  type GlassSpec,
  type OpeningKind,
  type OpeningsSettings,
  type ProfileSeries,
} from "./types";

export type OpeningsLevelsToolContext = {
  design: Design;
  scope?: string[];
};

export type OpeningsLevelsToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const OPENINGS_LEVELS_TOOL_NAMES = [
  "configure_opening",
  "auto_openings",
  "audit_balcony_enclosure",
  "add_level_staircase",
] as const;
export type OpeningsLevelsToolName = (typeof OPENINGS_LEVELS_TOOL_NAMES)[number];

export function isOpeningsLevelsTool(name: string): name is OpeningsLevelsToolName {
  return (OPENINGS_LEVELS_TOOL_NAMES as readonly string[]).includes(name);
}

export const OPENINGS_LEVELS_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "configure_opening",
      description: `Add or update a parametric window, door, fluted-glass kitchen door, bay window, or balcony enclosure and compute its exact mullion/sash division, glass/profile area, hardware BOM, 3C tempered glass safety checks, and anti-pitfall cost breakdown (separating base area vs opening-sash surcharges, corner posts, Low-E glass, crane & removal). Presets: ${OPENING_PRESETS.map((p) => `${p.id} (${p.defaults.widthMm}×${p.defaults.heightMm}mm)`).join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          opening_id: { type: "string", description: "Optional existing opening ID to update; omit to add a new one" },
          preset_id: { type: "string", enum: OPENING_PRESETS.map((p) => p.id) },
          kind: { type: "string", enum: OPENING_KINDS },
          room_id: { type: "string", description: "Optional room_id from get_floorplan" },
          name: { type: "string", description: "Optional short custom label" },
          profile: { type: "string", enum: PROFILE_SERIES },
          glass: { type: "string", enum: GLASS_SPECS },
          width_mm: { type: "number", description: "Total width in mm (400–12000)" },
          height_mm: { type: "number", description: "Height in mm (400–3200)" },
          sill_height_mm: { type: "number", description: "Sill height in mm (0 for doors, 450–1100 for windows)" },
          bay_depth_mm: { type: "number", description: "Bay window sill depth in mm (300–1200)" },
          mullion_cols: { type: "number", description: "Number of vertical bays/columns (1–10)" },
          transom_row: { type: "boolean", description: "Include horizontal safety transom rail" },
          opening_sashes: { type: "number", description: "Number of operable opening sashes" },
          has_screen_mesh: { type: "boolean", description: "Include 304 diamond/HD mesh screen per sash" },
          corner_posts: { type: "number", description: "Number of corner posts (0–4: L-balcony=1, U-balcony/bay=2)" },
          floor_level: { type: "number", description: "Building floor level (1–60) for wind-load & crane checks" },
          remove_old_window: { type: "boolean", description: "Include old window/railing removal & haul-away" },
          needs_crane: { type: "boolean", description: "Override high-floor crane hoisting flag" },
          waterproof_sealant: { type: "boolean", description: "Include exterior weatherproof silicone & flashing" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_openings",
      description:
        "Auto-generate a complete whole-home set of parametric windows, balcony enclosure, kitchen fluted-glass door, and bedroom soundproof casements matched to the floorplan, and return the full anti-pitfall cost breakdown & structural safety alerts.",
      parameters: {
        type: "object",
        properties: {
          building_floor: { type: "number", description: "Building floor number (1–60, default 8) for crane & wind-load rules" },
          reset: { type: "boolean", description: "If true, replace existing openings with fresh room-matched suggestions (default true)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_balcony_enclosure",
      description:
        "Audit a vendor's balcony enclosure / window quote against the deterministic all-in BOM (base profile + opening-sash surcharges + corner posts + Low-E glass + crane/removal + sealant) to expose low-bait per-m² quotes and hidden change-order traps.",
      parameters: {
        type: "object",
        properties: {
          quoted_total_cny: { type: "number", description: "Total vendor quote in CNY" },
          quoted_unit_rate_cny: { type: "number", description: "Optional vendor headline unit rate in CNY per m²" },
          auto_generate_if_empty: { type: "boolean", description: "If no openings are configured yet, auto-generate from floorplan first (default true)" },
        },
        required: ["quoted_total_cny"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_level_staircase",
      description:
        "Configure a multi-level duplex/townhouse/villa/Ikkodate floorplan (B1/1F/2F/3F): add or update a parametric staircase (straight, l_shaped, u_shaped, or spiral) on ANY floor level, toggle double-height atrium voids, switch roof style (flat, gable, terrace), or switch 3D view mode (single, stacked, exploded). Runs Blondel comfort & headroom checks and vertical plumbing riser alignment.",
      parameters: {
        type: "object",
        properties: {
          enable_duplex: { type: "boolean", description: "Enable multi-level mode (default true)" },
          include_basement: { type: "boolean", description: "Also include Basement B1 level (default false)" },
          level_index: { type: "number", description: "Target floor level index to place/update the staircase on (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F; defaults to 0)" },
          floor_label: { type: "string", description: "Optional floor label shortcut ('B1', '1F', '2F', '3F') for the target level" },
          active_level_index: { type: "number", description: "Floor level to switch active editing view to (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
          stair_kind: { type: "string", enum: STAIR_KINDS, description: "Staircase shape: straight, l_shaped, u_shaped, or spiral" },
          width_m: { type: "number", description: "Clear stair width in metres (0.75–1.8, default 1.0)" },
          floor_to_floor_m: { type: "number", description: "Floor-to-floor vertical rise in metres (2.4–4.5, default 3.0)" },
          target_riser_mm: { type: "number", description: "Target riser height h in mm (140–210, default 168)" },
          tread_depth_mm: { type: "number", description: "Tread going depth b in mm (220–340, default 280)" },
          inner_radius_m: { type: "number", description: "Spiral staircase core column radius in metres (0.08–0.35, default 0.12)" },
          outer_radius_m: { type: "number", description: "Spiral staircase outer radius in metres (0.75–2.2)" },
          total_sweep_deg: { type: "number", description: "Spiral staircase angular sweep in degrees (180–540, default 360)" },
          turn_direction: { type: "string", enum: ["left", "right"] },
          has_handrail: { type: "boolean", description: "Include 900 mm continuous handrail (default true)" },
          material: { type: "string", enum: STAIR_MATERIALS },
          double_height_void: { type: "boolean", description: "Toggle a double-height atrium void above the living/atrium zone on/off" },
          void_action: { type: "string", enum: ["add", "remove", "clear"], description: "Explicitly add, remove, or clear double-height voids" },
          void_id: { type: "string", description: "Void ID to add or remove" },
          void_label: { type: "string", description: "Custom label for an added void" },
          void_kind: { type: "string", enum: ["atrium", "stairwell"], description: "Void type (default 'atrium')" },
          void_from_level_index: { type: "number", description: "Lower floor level of the void (default 0)" },
          void_to_level_index: { type: "number", description: "Upper floor level cut by the void (default 1)" },
          void_rect: { type: "array", items: { type: "number" }, description: "Optional [minX, minZ, maxX, maxZ] world-space rectangle for the void" },
          roof_style: { type: "string", enum: ROOF_STYLES, description: "Switch villa roof style: flat, gable, or terrace" },
          roof_material: { type: "string", enum: ROOF_MATERIALS, description: "Roof finish material" },
          roof_ridge_height_m: { type: "number", description: "Gable roof ridge height in metres (0–5.0)" },
          roof_overhang_m: { type: "number", description: "Roof eaves overhang in metres (0–1.8)" },
          view_mode: { type: "string", enum: LEVEL_VIEW_MODES, description: "Switch 3D multi-floor view mode: single, stacked, or exploded" },
          show_exterior_shell: { type: "boolean", description: "Show/hide exterior courtyard, facade & roof shell in 3D" },
        },
      },
    },
  },
];

export function runOpeningsLevelsTool(
  name: OpeningsLevelsToolName,
  args: Record<string, unknown>,
  ctx: OpeningsLevelsToolContext,
): OpeningsLevelsToolResult {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  const units = unitsOf(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const bool = (k: string) => (typeof args[k] === "boolean" ? (args[k] as boolean) : undefined);

  if (name === "auto_openings") {
    if (!fp) {
      return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first before auto-generating openings." } };
    }
    const floor = num("building_floor") ?? d.openings?.buildingFloor ?? 8;
    const suggested = suggestOpeningsForFloorplan(fp, floor);
    const scope = ctx.scope?.length ? new Set(ctx.scope) : null;
    const scopedItems = scope ? suggested.items.filter((o) => !o.roomId || scope.has(o.roomId)) : suggested.items;
    const items = bool("reset") === false && d.openings?.items?.length ? [...d.openings.items, ...scopedItems] : scopedItems;
    const merged = mergeOpeningsSettings(d.openings, { buildingFloor: floor, items }, fp);
    d.openings = merged;
    const bom = buildOpeningsBom(merged, d.market);

    return {
      ok: true,
      summary: `${bom.totalOpenings} openings · ${fmtArea(bom.totalGrossAreaM2, units)} · ¥${bom.totalCny.toLocaleString("en")}`,
      artifact: chatArtifact(d, "openings"),
      data: {
        total_openings: bom.totalOpenings,
        total_gross_area_m2: bom.totalGrossAreaM2,
        total_glass_area_m2: bom.totalGlassAreaM2,
        total_profile_m: bom.totalProfileLengthM,
        total_opening_sashes: bom.totalOpeningSashes,
        total_corner_posts: bom.totalCornerPosts,
        base_area_cny: bom.baseAreaCny,
        opening_sash_surcharge_cny: bom.openingSashSurchargeCny,
        glass_upgrade_cny: bom.glassUpgradeCny,
        corner_post_cny: bom.cornerPostCny,
        screen_mesh_cny: bom.screenMeshCny,
        crane_and_removal_cny: bom.craneAndRemovalCny,
        waterproof_and_hardware_cny: bom.waterproofAndHardwareCny,
        total_cny: bom.totalCny,
        total_local: bom.totalLocal,
        currency: bom.currency,
        effective_unit_cny_m2: bom.effectiveUnitCnyPerM2,
        hidden_addons_pct: bom.hiddenAddonsPct,
        pitfall_alerts: bom.pitfallAlerts.map((a) => a.en),
        compliance_notes: bom.complianceNotes.map((n) => ({ level: n.level, message: n.message.en })),
      },
    };
  }

  if (name === "configure_opening") {
    const roomId = str("room_id");
    if (roomId && fp && !fp.rooms.some((r) => r.id === roomId)) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomId}.` } };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return { ok: false, summary: "outside selected rooms", data: { error: `Room ${roomId} is outside the selected rooms.` } };
    }

    const existing: OpeningsSettings = d.openings ?? { items: [], buildingFloor: 8 };
    const targetId = str("opening_id");
    const idx = targetId ? existing.items.findIndex((o) => o.id === targetId) : -1;
    const kind = OPENING_KINDS.includes(str("kind") as OpeningKind) ? (str("kind") as OpeningKind) : undefined;
    const presetId = str("preset_id") ?? (kind ? defaultPresetForOpeningKind(kind).id : OPENING_PRESETS[0].id);

    const base =
      idx >= 0
        ? structuredClone(existing.items[idx])
        : createOpeningFromPreset(presetId, { id: targetId || `op-${existing.items.length + 1}` });

    const nextItem = {
      ...base,
      ...(kind ? { kind } : {}),
      ...(roomId !== undefined ? { roomId } : {}),
      ...(str("name") ? { name: str("name") } : {}),
      ...(PROFILE_SERIES.includes(str("profile") as ProfileSeries) ? { profile: str("profile") as ProfileSeries } : {}),
      ...(GLASS_SPECS.includes(str("glass") as GlassSpec) ? { glass: str("glass") as GlassSpec } : {}),
      ...(num("width_mm") !== undefined ? { widthMm: num("width_mm")! } : {}),
      ...(num("height_mm") !== undefined ? { heightMm: num("height_mm")! } : {}),
      ...(num("sill_height_mm") !== undefined ? { sillHeightMm: num("sill_height_mm")! } : {}),
      ...(num("bay_depth_mm") !== undefined ? { bayDepthMm: num("bay_depth_mm")! } : {}),
      ...(num("mullion_cols") !== undefined ? { mullionCols: num("mullion_cols")! } : {}),
      ...(bool("transom_row") !== undefined ? { transomRow: bool("transom_row")! } : {}),
      ...(num("opening_sashes") !== undefined ? { openingSashes: num("opening_sashes")! } : {}),
      ...(bool("has_screen_mesh") !== undefined ? { hasScreenMesh: bool("has_screen_mesh")! } : {}),
      ...(num("corner_posts") !== undefined ? { cornerPosts: num("corner_posts")! } : {}),
      ...(num("floor_level") !== undefined ? { floorLevel: num("floor_level")! } : {}),
      ...(bool("remove_old_window") !== undefined ? { removeOldWindow: bool("remove_old_window")! } : {}),
      ...(bool("needs_crane") !== undefined ? { needsCrane: bool("needs_crane")! } : {}),
      ...(bool("waterproof_sealant") !== undefined ? { waterproofSealant: bool("waterproof_sealant")! } : {}),
    };

    const nextItems =
      idx >= 0
        ? existing.items.map((it, i) => (i === idx ? nextItem : it))
        : [...existing.items, nextItem];

    const merged = mergeOpeningsSettings(existing, { ...existing, items: nextItems }, fp ?? undefined);
    d.openings = merged;
    const bom = buildOpeningsBom(merged, d.market);
    const savedIdx = idx >= 0 ? idx : merged.items.length - 1;
    const saved = bom.items[savedIdx];

    return {
      ok: true,
      summary: `${saved.config.kind} ${fmtDims([saved.config.widthMm / 1000, saved.config.heightMm / 1000], units)} · ¥${saved.totalCny.toLocaleString("en")} (effective ¥${saved.effectiveUnitCnyPerM2}/m²)`,
      artifact: chatArtifact(d, "openings"),
      data: {
        opening_id: saved.config.id,
        dims: fmtDims([saved.config.widthMm / 1000, saved.config.heightMm / 1000], units),
        gross_area_m2: saved.grossAreaM2,
        glass_area_m2: saved.glassAreaM2,
        max_single_pane_m2: saved.maxSinglePaneAreaM2,
        base_area_cny: saved.baseAreaCny,
        opening_sash_surcharge_cny: saved.openingSashSurchargeCny,
        glass_upgrade_cny: saved.glassUpgradeCny,
        corner_post_cny: saved.cornerPostCny,
        screen_mesh_cny: saved.screenMeshCny,
        crane_and_removal_cny: saved.craneAndRemovalCny,
        waterproof_and_hardware_cny: saved.waterproofAndHardwareCny,
        total_cny: saved.totalCny,
        effective_unit_cny_m2: saved.effectiveUnitCnyPerM2,
        hidden_addons_pct: saved.hiddenAddonsPct,
        compliance_notes: saved.complianceNotes.map((n) => ({ level: n.level, message: n.message.en })),
        whole_home_total_cny: bom.totalCny,
      },
    };
  }

  if (name === "audit_balcony_enclosure") {
    const quotedTotal = num("quoted_total_cny");
    if (quotedTotal === undefined || quotedTotal <= 0) {
      return { ok: false, summary: "missing quoted_total_cny", data: { error: "Provide a positive quoted_total_cny to audit." } };
    }
    if (!d.openings?.items?.length && bool("auto_generate_if_empty") !== false && fp) {
      d.openings = suggestOpeningsForFloorplan(fp, 8);
    }
    if (!d.openings?.items?.length) {
      return {
        ok: false,
        summary: "no openings configured",
        data: { error: "Configure at least one balcony enclosure or window opening first." },
      };
    }
    const bom = buildOpeningsBom(d.openings, d.market);
    const audit = auditBalconyQuote(bom, quotedTotal, num("quoted_unit_rate_cny"));

    return {
      ok: true,
      summary: `${audit.verdict} (${audit.deltaPct >= 0 ? "+" : ""}${audit.deltaPct}% vs BOM ¥${audit.bomTotalCny.toLocaleString("en")})`,
      artifact: chatArtifact(d, "openings"),
      data: {
        verdict: audit.verdict,
        bom_total_cny: audit.bomTotalCny,
        quoted_total_cny: audit.quotedTotalCny,
        delta_cny: audit.deltaCny,
        delta_pct: audit.deltaPct,
        quoted_unit_rate_cny: audit.quotedUnitRateCny ?? null,
        effective_unit_rate_cny: audit.effectiveUnitRateCny,
        suspected_hidden_addons_cny: audit.suspectedHiddenAddonsCny,
        red_flags: audit.redFlags.map((f) => f.en),
        explain: audit.explain.map((e) => e.en),
        negotiation_questions: audit.negotiationQuestions.map((q) => q.en),
      },
    };
  }

  // add_level_staircase (supports ANY floor level, spiral stairs, double-height voids, roof style & 3D view mode)
  if (!fp) {
    return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first before configuring multi-level floors & staircases." } };
  }

  const normalizeStairKind = (raw?: string): StairKind | undefined => {
    if (!raw) return undefined;
    if (raw === "l_turn") return "l_shaped";
    if (raw === "u_turn") return "u_shaped";
    return STAIR_KINDS.includes(raw as StairKind) ? (raw as StairKind) : undefined;
  };

  const parseFloorLabel = (raw?: string): number | undefined => {
    if (!raw) return undefined;
    const s = raw.trim().toUpperCase();
    const bMatch = s.match(/^B(\d+)$/);
    if (bMatch) return -Number(bMatch[1]);
    const fMatch = s.match(/^(\d+)F$/) ?? s.match(/^F(\d+)$/);
    if (fMatch) return Number(fMatch[1]) - 1;
    if (/地下/.test(raw)) return -1;
    if (/一层|一樓|1階/.test(raw)) return 0;
    if (/二层|二樓|2階/.test(raw)) return 1;
    if (/三层|三樓|3階/.test(raw)) return 2;
    return undefined;
  };

  const requestedStairKind = normalizeStairKind(str("stair_kind"));
  const stairKind: StairKind = requestedStairKind ?? "l_shaped";
  const includeBasement = bool("include_basement") ?? false;
  const hasExistingMulti = Boolean(d.levels?.enabled && d.levels.levels.length >= 2);
  const floorToFloorM = num("floor_to_floor_m") ?? 3.0;
  const ceilingHeightM = Math.max(2.3, Math.round((floorToFloorM - 0.18) * 100) / 100);

  let nextLevels =
    hasExistingMulti && (!includeBasement || d.levels!.levels.some((l) => l.levelIndex === -1))
      ? structuredClone(d.levels!)
      : createDuplexTemplate(fp, { ceilingHeightM, stairKind, includeBasement });

  if (bool("enable_duplex") === false) {
    nextLevels.enabled = false;
  } else {
    nextLevels.enabled = true;
  }

  // Switch 3D view mode & exterior shell visibility
  const reqViewMode = str("view_mode");
  if (reqViewMode && LEVEL_VIEW_MODES.includes(reqViewMode as LevelViewMode)) {
    nextLevels.viewMode = reqViewMode as LevelViewMode;
    nextLevels.showStacked3D = reqViewMode !== "single";
  }
  if (bool("show_exterior_shell") !== undefined) {
    nextLevels.showExteriorShell = bool("show_exterior_shell")!;
  }

  // Configure roof style / material / ridge height / overhang
  const reqRoofStyle = str("roof_style");
  const reqRoofMat = str("roof_material");
  if (
    (reqRoofStyle && ROOF_STYLES.includes(reqRoofStyle as RoofStyle)) ||
    (reqRoofMat && ROOF_MATERIALS.includes(reqRoofMat as RoofMaterial)) ||
    num("roof_ridge_height_m") !== undefined ||
    num("roof_overhang_m") !== undefined
  ) {
    const prevRoof = nextLevels.roof ?? {
      style: "flat" as RoofStyle,
      ridgeHeightM: 1.4,
      overhangM: 0.4,
      material: "concrete_deck" as RoofMaterial,
    };
    const nextStyle: RoofStyle =
      reqRoofStyle && ROOF_STYLES.includes(reqRoofStyle as RoofStyle) ? (reqRoofStyle as RoofStyle) : prevRoof.style;
    const defaultMatForStyle: RoofMaterial =
      nextStyle === "gable" ? "metal_seam" : nextStyle === "terrace" ? "concrete_deck" : prevRoof.material;
    nextLevels.roof = {
      style: nextStyle,
      ridgeHeightM:
        num("roof_ridge_height_m") ?? (nextStyle === "gable" ? Math.max(1.4, prevRoof.ridgeHeightM || 1.8) : nextStyle === "flat" ? 0.3 : 0.9),
      overhangM: num("roof_overhang_m") ?? prevRoof.overhangM ?? 0.4,
      material:
        reqRoofMat && ROOF_MATERIALS.includes(reqRoofMat as RoofMaterial) ? (reqRoofMat as RoofMaterial) : defaultMatForStyle,
    };
  }

  // Resolve target level for stair configuration (any existing level: B1 / 1F / 2F / 3F)
  const explicitStairLevel = num("level_index") !== undefined ? Math.round(num("level_index")!) : parseFloorLabel(str("floor_label"));
  const targetStairLevelIdx = explicitStairLevel ?? 0;

  const targetActiveIdx = num("active_level_index");
  if (targetActiveIdx !== undefined && nextLevels.levels.some((l) => l.levelIndex === Math.round(targetActiveIdx))) {
    nextLevels.activeLevelIndex = Math.round(targetActiveIdx);
  }

  // Check if any stair-specific parameter was supplied (or if we just initialized a fresh multi-level template)
  const hasStairParams =
    !hasExistingMulti ||
    requestedStairKind !== undefined ||
    explicitStairLevel !== undefined ||
    num("width_m") !== undefined ||
    num("floor_to_floor_m") !== undefined ||
    num("target_riser_mm") !== undefined ||
    num("tread_depth_mm") !== undefined ||
    num("inner_radius_m") !== undefined ||
    num("outer_radius_m") !== undefined ||
    num("total_sweep_deg") !== undefined ||
    str("turn_direction") !== undefined ||
    bool("has_handrail") !== undefined ||
    str("material") !== undefined;

  const targetLvl =
    nextLevels.levels.find((l) => l.levelIndex === targetStairLevelIdx) ??
    nextLevels.levels.find((l) => l.levelIndex === 0) ??
    nextLevels.levels[0];

  if (targetLvl && hasStairParams) {
    const lvlFp = resolveLevelFloorplan(fp, nextLevels, targetLvl.levelIndex);
    const defaultRise = Math.round((targetLvl.ceilingHeightM + (targetLvl.slabThicknessM ?? 0.18)) * 100) / 100;
    const effectiveRise = num("floor_to_floor_m") ?? targetLvl.stairSpec?.floorToFloorM ?? defaultRise;
    const baseStair =
      targetLvl.stairSpec ??
      defaultStairForFloorplan(lvlFp, {
        id: `stair-${targetLvl.levelIndex < 0 ? `b${Math.abs(targetLvl.levelIndex)}` : `${targetLvl.levelIndex + 1}f`}`,
        kind: stairKind,
        floorToFloorM: effectiveRise,
      });
    const resolvedKind = requestedStairKind ?? baseStair.kind;
    targetLvl.stairSpec = {
      ...baseStair,
      kind: resolvedKind,
      floorToFloorM: effectiveRise,
      ...(num("width_m") !== undefined ? { widthM: num("width_m")! } : {}),
      ...(num("target_riser_mm") !== undefined ? { targetRiserMm: num("target_riser_mm")! } : {}),
      ...(num("tread_depth_mm") !== undefined ? { treadDepthMm: num("tread_depth_mm")! } : {}),
      ...(num("inner_radius_m") !== undefined ? { innerRadiusM: num("inner_radius_m")! } : {}),
      ...(num("outer_radius_m") !== undefined ? { outerRadiusM: num("outer_radius_m")! } : {}),
      ...(num("total_sweep_deg") !== undefined ? { totalSweepDeg: num("total_sweep_deg")! } : {}),
      ...(resolvedKind === "spiral" && baseStair.kind !== "spiral"
        ? {
            innerRadiusM: num("inner_radius_m") ?? 0.12,
            outerRadiusM: num("outer_radius_m") ?? Math.round((0.12 + (num("width_m") ?? baseStair.widthM)) * 100) / 100,
            totalSweepDeg: num("total_sweep_deg") ?? 360,
          }
        : {}),
      ...(str("turn_direction") === "left" || str("turn_direction") === "right" ? { turnDirection: str("turn_direction") as "left" | "right" } : {}),
      ...(bool("has_handrail") !== undefined ? { hasHandrail: bool("has_handrail")! } : {}),
      ...(STAIR_MATERIALS.includes(str("material") as StairMaterial) ? { material: str("material") as StairMaterial } : {}),
    };
  }

  // Toggle or edit double-height voids
  const voidAction = str("void_action");
  const toggleDoubleHeight = bool("double_height_void");
  if (voidAction === "clear") {
    nextLevels.voids = [];
  } else if (voidAction === "remove" || toggleDoubleHeight === false) {
    const vid = str("void_id");
    nextLevels.voids = (nextLevels.voids ?? []).filter((v) => (vid ? v.id !== vid : v.kind !== "atrium"));
  } else if (voidAction === "add" || toggleDoubleHeight === true) {
    const existingVoids = [...(nextLevels.voids ?? [])];
    const fromIdx = num("void_from_level_index") !== undefined ? Math.round(num("void_from_level_index")!) : 0;
    const toIdx = num("void_to_level_index") !== undefined ? Math.round(num("void_to_level_index")!) : fromIdx + 1;
    const vKind: VoidPolygon["kind"] = str("void_kind") === "stairwell" ? "stairwell" : "atrium";
    const vId = str("void_id") || `void-${vKind}-${fromIdx}-${toIdx}`;
    const vLabel = str("void_label") || (vKind === "atrium" ? "Double-Height Living Atrium" : "Stairwell Opening");
    let poly: Array<[number, number]>;
    if (Array.isArray(args.void_rect) && args.void_rect.length === 4 && args.void_rect.every((n) => typeof n === "number" && Number.isFinite(n))) {
      const [x0, z0, x1, z1] = args.void_rect as [number, number, number, number];
      poly = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    } else {
      const baseLvlFp = resolveLevelFloorplan(fp, nextLevels, fromIdx);
      const living = baseLvlFp.rooms.find((r) => r.kind === "living") ?? baseLvlFp.rooms[0];
      const xs = living.polygon.map((p) => p.x);
      const zs = living.polygon.map((p) => p.z);
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      const z0 = Math.min(...zs);
      const z1 = Math.max(...zs);
      // Reserve front 60% of the living room footprint for a clean double-height atrium void
      const vx1 = Math.round((x0 + (x1 - x0) * 0.65) * 100) / 100;
      const vz1 = Math.round((z0 + (z1 - z0) * 0.65) * 100) / 100;
      poly = [[x0, z0], [vx1, z0], [vx1, vz1], [x0, vz1]];
    }
    const filtered = existingVoids.filter((v) => v.id !== vId);
    filtered.push({ id: vId, label: vLabel, kind: vKind, fromLevelIndex: fromIdx, toLevelIndex: toIdx, polygon: poly });
    nextLevels.voids = filtered;
  }

  nextLevels = mergeLevelsSettings(d.levels, nextLevels, fp);
  d.levels = nextLevels;

  const summary = summarizeMultiLevel(fp, nextLevels, { household: d.household, utilityPoints: d.utilityPoints });
  const reportedLvl = nextLevels.levels.find((l) => l.levelIndex === (targetLvl?.levelIndex ?? 0)) ?? nextLevels.levels[0];
  const stairGeo = reportedLvl?.stairSpec
    ? computeStairGeometry(reportedLvl.stairSpec, { household: d.household, ceilingHeightM: reportedLvl.ceilingHeightM })
    : null;
  const reportedFloorCode =
    (reportedLvl?.levelIndex ?? 0) < 0 ? `B${Math.abs(reportedLvl!.levelIndex)}` : `${(reportedLvl?.levelIndex ?? 0) + 1}F`;

  return {
    ok: true,
    summary: `${summary.levelCount} levels (${fmtArea(summary.totalGrossAreaM2, units)}) · ${reportedFloorCode} stair ${stairGeo ? `${stairGeo.spec.kind} ${stairGeo.riserCount} risers, Blondel ${stairGeo.validation.blondelMm}mm (${stairGeo.validation.blondelStatus})` : "none"}${nextLevels.roof ? ` · roof ${nextLevels.roof.style}` : ""}${nextLevels.viewMode ? ` · ${nextLevels.viewMode}` : ""}`,
    artifact: chatArtifact(d, "openings"),
    data: {
      enabled: summary.enabled,
      level_count: summary.levelCount,
      level_index: reportedLvl?.levelIndex ?? 0,
      floor_code: reportedFloorCode,
      active_level_index: summary.activeLevelIndex,
      view_mode: nextLevels.viewMode ?? (nextLevels.showStacked3D ? "stacked" : "single"),
      roof: nextLevels.roof ?? null,
      voids: (nextLevels.voids ?? []).map((v) => ({
        id: v.id,
        label: v.label,
        kind: v.kind,
        from_level_index: v.fromLevelIndex,
        to_level_index: v.toLevelIndex,
      })),
      total_gross_area_m2: summary.totalGrossAreaM2,
      levels: summary.perLevel.map((l) => ({
        level_index: l.levelIndex,
        label: l.label.en,
        elevation_m: l.elevationM,
        ceiling_height_m: l.ceilingHeightM,
        room_count: l.roomCount,
        area_m2: l.areaM2,
        has_stair: l.hasStair,
        stair_passed: l.stairPassed ?? null,
      })),
      stair: stairGeo
        ? {
            level_index: reportedLvl?.levelIndex ?? 0,
            kind: stairGeo.spec.kind,
            material: stairGeo.spec.material ?? "oak_steel",
            width: fmtLen(stairGeo.spec.widthM, units),
            riser_count: stairGeo.riserCount,
            riser_height_mm: stairGeo.riserHeightMm,
            tread_depth_mm: stairGeo.treadDepthMm,
            blondel_mm: stairGeo.validation.blondelMm,
            blondel_status: stairGeo.validation.blondelStatus,
            pitch_deg: stairGeo.validation.pitchDeg,
            headroom_m: stairGeo.validation.headroomM,
            footprint_area_m2: stairGeo.footprintAreaM2,
            passed: stairGeo.validation.passed,
            issues: stairGeo.validation.issues.map((i) => ({ level: i.level, message: i.message.en })),
          }
        : null,
      riser_alignment: {
        aligned: summary.riserAlignment.aligned,
        wet_pairs_checked: summary.riserAlignment.wetPairsChecked,
        misaligned_count: summary.riserAlignment.misalignedCount,
        summary: summary.riserAlignment.summary.en,
        issues: summary.riserAlignment.issues.map((i) => ({
          severity: i.severity,
          upper_room: i.upperRoomName.en,
          offset_m: i.horizontalOffsetM,
          message: i.message.en,
        })),
      },
    },
  };
}
