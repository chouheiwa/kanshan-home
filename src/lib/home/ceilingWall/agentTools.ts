// Stage 5: Standalone deterministic agent tool definitions & handlers for Ceiling & Feature Walls.
// Ready to plug into src/lib/agent/tools.ts during Wave 1 integration with 2 lines (zero conflicts in this branch):
//   import { CEILING_WALL_TOOL_DEFS, isCeilingWallTool, runCeilingWallTool } from "../home/ceilingWall/agentTools";
//   ...CEILING_WALL_TOOL_DEFS, // and: if (isCeilingWallTool(name)) return runCeilingWallTool(name, args, { design: d, scope: scope ?? undefined });
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { designFloorplan } from "../floorplan";
import type { ChatArtifact, Design } from "../types";
import { unitsOf } from "../units";
import { ceilingWallPlan } from "./index";
import {
  bestFeatureWallIndex,
  defaultCeilingWallSettings,
  fmtHeightM,
  mergeCeilingWallSettings,
} from "./presets";
import {
  CEILING_STYLES,
  CURTAIN_BOX_MODES,
  FEATURE_WALL_STYLES,
  type CeilingStyle,
  type CurtainBoxMode,
  type FeatureWallStyle,
} from "./types";

export type CeilingWallToolContext = {
  design: Design;
  scope?: string[];
};

export type CeilingWallToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const CEILING_WALL_TOOL_NAMES = [
  "set_room_ceiling",
  "set_feature_wall",
  "auto_ceiling_wall",
] as const;
export type CeilingWallToolName = (typeof CEILING_WALL_TOOL_NAMES)[number];

export function isCeilingWallTool(name: string): name is CeilingWallToolName {
  return (CEILING_WALL_TOOL_NAMES as readonly string[]).includes(name);
}

export const CEILING_WALL_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "set_room_ceiling",
      description:
        "Configure a room's ceiling template (flat, double_eyelid, cove, or suspended), drop height, recessed curtain box along the window wall, LED cove lighting, AC soffit drop, and no-main-light downlight count. Checks remaining clear height (<2.40 m warning) and recalculates the carpentry BOM.",
      parameters: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "Room ID from get_floorplan" },
          style: { type: "string", enum: CEILING_STYLES },
          drop_mm: { type: "number", description: "Main ceiling drop in mm (0–450)" },
          curtain_box: { type: "string", enum: CURTAIN_BOX_MODES },
          cove_led: { type: "boolean", description: "Enable warm recessed linear LED cove" },
          downlight_count: { type: "number", description: "Number of recessed downlights (0–32)" },
          ac_soffit_mm: { type: "number", description: "Central AC plenum drop in mm (0–400)" },
          ceiling_height_m: { type: "number", description: "Optional structural slab height in metres (2.2–4.5)" },
        },
        required: ["room_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_feature_wall",
      description:
        "Add or update an architectural feature wall (wood_slats, stone_split, french_molding, or floating_tv) on a room's wall face. Automatically deducts door/window openings, computes exact slat counts / molding metres / panel areas, and checks wall socket clearance.",
      parameters: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "Room ID from get_floorplan" },
          wall_index: { type: "number", description: "Wall index (omit to auto-pick the cleanest non-window wall)" },
          style: { type: "string", enum: FEATURE_WALL_STYLES },
          slat_width_mm: { type: "number", description: "Wood slat width in mm (15–80)" },
          slat_gap_mm: { type: "number", description: "Gap between wood slats in mm (8–60)" },
          accent_color: { type: "string", description: "Hex accent colour, e.g. #b88b5a or #dfd9ce" },
          include_floating_console: { type: "boolean", description: "Include cantilevered floating TV console" },
          led_backlight: { type: "boolean", description: "Include hidden vertical / under-console LED backlight" },
          remove: { type: "boolean", description: "If true, remove existing feature wall on this room/wall" },
        },
        required: ["room_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_ceiling_wall",
      description:
        "Auto-generate a complete C-end ceiling & feature-wall package matched to every room (living double-eyelid/suspended + floating TV wall, bedroom curtain box + headboard slats, wet-zone moisture-resistant flat ceilings), verify clear heights, and return the full carpentry/drywall/lighting BOM.",
      parameters: {
        type: "object",
        properties: {
          ceiling_height_m: { type: "number", description: "Structural slab height in metres (default 2.6)" },
          living_style: { type: "string", enum: CEILING_STYLES, description: "Optional override for living room ceiling style" },
          feature_style: { type: "string", enum: FEATURE_WALL_STYLES, description: "Optional override for living feature wall style" },
        },
      },
    },
  },
];

export function runCeilingWallTool(
  name: CeilingWallToolName,
  args: Record<string, unknown>,
  ctx: CeilingWallToolContext,
): CeilingWallToolResult {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  if (!fp) {
    return {
      ok: false,
      summary: "needs a floor plan",
      data: { error: "Add or upload a floor plan before configuring ceilings and feature walls." },
    };
  }
  const units = unitsOf(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) =>
    typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined;
  const bool = (k: string) => (typeof args[k] === "boolean" ? (args[k] as boolean) : undefined);

  const slabH = num("ceiling_height_m") ?? d.ceilingWall?.ceilingHeightM ?? d.electric?.ceilingH ?? 2.6;

  if (name === "auto_ceiling_wall") {
    const generated = defaultCeilingWallSettings(fp, slabH, { placements: d.placements, cabinets: d.cabinets });
    const scope = ctx.scope?.length ? new Set(ctx.scope) : null;
    const livingStyle = str("living_style") as CeilingStyle | undefined;
    const featureStyle = str("feature_style") as FeatureWallStyle | undefined;

    if (livingStyle && CEILING_STYLES.includes(livingStyle)) {
      for (const room of fp.rooms) {
        if (room.kind === "living" && generated.rooms[room.id]) {
          generated.rooms[room.id].style = livingStyle;
          if (livingStyle === "suspended") generated.rooms[room.id].dropMm = 200;
          else if (livingStyle === "flat") generated.rooms[room.id].dropMm = 0;
        }
      }
    }
    if (featureStyle && FEATURE_WALL_STYLES.includes(featureStyle)) {
      for (const fw of generated.featureWalls) {
        const room = fp.rooms.find((r) => r.id === fw.roomId);
        if (room?.kind === "living") {
          fw.style = featureStyle;
          fw.includeFloatingConsole = featureStyle === "floating_tv";
        }
      }
    }

    const base = d.ceilingWall ?? { ceilingHeightM: slabH, rooms: {}, featureWalls: [] };
    const nextRooms = scope
      ? {
          ...base.rooms,
          ...Object.fromEntries(Object.entries(generated.rooms).filter(([rid]) => scope.has(rid))),
        }
      : generated.rooms;
    const nextFws = scope
      ? [
          ...base.featureWalls.filter((fw) => !scope.has(fw.roomId)),
          ...generated.featureWalls.filter((fw) => scope.has(fw.roomId)),
        ]
      : generated.featureWalls;

    d.ceilingWall = mergeCeilingWallSettings(
      d.ceilingWall,
      { ceilingHeightM: slabH, rooms: nextRooms, featureWalls: nextFws },
      fp,
    );
    const plan = ceilingWallPlan({ fp, settings: d.ceilingWall, market: d.market, ceilingH: slabH });

    return {
      ok: true,
      summary: `${plan.rooms.length} ceilings · ${plan.featureWalls.length} feature walls · ${plan.bom.gypsumBoards} boards`,
      artifact: chatArtifact(d, "ceiling_wall"),
      data: {
        slab_height: fmtHeightM(plan.slabHeightM, units),
        rooms: plan.rooms.map((r) => ({
          room_id: r.roomId,
          style: r.config.style,
          drop_mm: r.config.dropMm,
          clear_height: fmtHeightM(r.clearHeight.minClearHeightM, units),
          clear_status: r.clearHeight.status,
          curtain_box: r.curtainBox ? `${r.curtainBox.mode} (${r.curtainBox.lengthM}m)` : "none",
          downlights: r.downlights.length,
        })),
        feature_walls: plan.featureWalls.map((fw) => ({
          id: fw.config.id,
          room_id: fw.roomId,
          wall_index: fw.wallIndex,
          style: fw.config.style,
          slat_count: fw.slatCount,
          accent_panel_m2: fw.accentPanelAreaM2,
          molding_m: fw.moldingLinearM,
        })),
        clear_height_warnings: plan.clearHeightWarnings.map((w) => ({
          room_id: w.roomId,
          min_clear_m: w.clearHeight.minClearHeightM,
          message: w.clearHeight.warning?.en,
        })),
        bom: {
          gypsum_boards: plan.bom.gypsumBoards,
          light_steel_keel_m: plan.bom.lightSteelKeelM,
          curtain_box_m: plan.bom.curtainBoxM,
          led_strip_m: plan.bom.ledStripM,
          led_drivers: plan.bom.ledDrivers,
          downlights: plan.bom.downlightCount,
          wood_slat_count: plan.bom.woodSlatCount,
          currency: plan.bom.currency,
          est_range_local: plan.bom.totalLocalRange,
        },
      },
    };
  }

  const roomId = str("room_id");
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) {
    return {
      ok: false,
      summary: "unknown room",
      data: { error: `Unknown room_id ${roomId ?? "(missing)"}. Use get_floorplan first.` },
    };
  }
  if (ctx.scope?.length && !ctx.scope.includes(room.id)) {
    return {
      ok: false,
      summary: "outside selected rooms",
      data: { error: `Room ${room.id} is outside the selected scope (${ctx.scope.join(", ")}).` },
    };
  }

  const current = d.ceilingWall ?? defaultCeilingWallSettings(fp, slabH, { placements: d.placements, cabinets: d.cabinets });

  if (name === "set_room_ceiling") {
    const prev = current.rooms[room.id] ?? defaultCeilingWallSettings(fp, slabH, { placements: d.placements, cabinets: d.cabinets }).rooms[room.id];
    const nextRoom = {
      ...prev,
      ...(str("style") && CEILING_STYLES.includes(str("style") as CeilingStyle) ? { style: str("style") as CeilingStyle } : {}),
      ...(num("drop_mm") !== undefined ? { dropMm: num("drop_mm")! } : {}),
      ...(str("curtain_box") && CURTAIN_BOX_MODES.includes(str("curtain_box") as CurtainBoxMode)
        ? { curtainBox: str("curtain_box") as CurtainBoxMode }
        : {}),
      ...(bool("cove_led") !== undefined ? { coveLed: bool("cove_led")! } : {}),
      ...(num("downlight_count") !== undefined ? { downlightCount: num("downlight_count")! } : {}),
      ...(num("ac_soffit_mm") !== undefined ? { acSoffitMm: num("ac_soffit_mm")! } : {}),
    };

    d.ceilingWall = mergeCeilingWallSettings(
      current,
      {
        ...(num("ceiling_height_m") !== undefined ? { ceilingHeightM: num("ceiling_height_m")! } : {}),
        rooms: { [room.id]: nextRoom },
      },
      fp,
    );
    const plan = ceilingWallPlan({ fp, settings: d.ceilingWall, market: d.market, ceilingH: slabH });
    const rg = plan.rooms.find((r) => r.roomId === room.id)!;

    return {
      ok: true,
      summary: `${room.id} ${rg.config.style} · clear ${fmtHeightM(rg.clearHeight.minClearHeightM, units)} · ${rg.downlights.length} downlights`,
      artifact: chatArtifact(d, "ceiling_wall", room.id),
      data: {
        room_id: room.id,
        style: rg.config.style,
        drop_mm: rg.config.dropMm,
        ac_soffit_mm: rg.config.acSoffitMm,
        clear_height_m: rg.clearHeight.minClearHeightM,
        clear_status: rg.clearHeight.status,
        clear_warning: rg.clearHeight.warning?.en ?? null,
        curtain_box_m: rg.curtainBox?.lengthM ?? 0,
        cove_led_m: rg.covePerimeterM,
        downlight_count: rg.downlights.length,
        bom_total_local: plan.bom.totalLocalRange,
        currency: plan.bom.currency,
      },
    };
  }

  // set_feature_wall
  const targetWallIdx = num("wall_index") ?? bestFeatureWallIndex(room, fp, { placements: d.placements, cabinets: d.cabinets });
  const existingFws = [...current.featureWalls];
  const matchIdx = existingFws.findIndex(
    (fw) => fw.roomId === room.id && (num("wall_index") === undefined || fw.wallIndex === targetWallIdx),
  );

  if (bool("remove")) {
    const filtered = existingFws.filter((fw, idx) => idx !== matchIdx);
    d.ceilingWall = mergeCeilingWallSettings(current, { featureWalls: filtered }, fp);
    const plan = ceilingWallPlan({ fp, settings: d.ceilingWall, market: d.market, ceilingH: slabH });
    return {
      ok: true,
      summary: `removed feature wall in ${room.id}`,
      artifact: chatArtifact(d, "ceiling_wall", room.id),
      data: { remaining_feature_walls: plan.featureWalls.length },
    };
  }

  const prevFw = matchIdx >= 0 ? existingFws[matchIdx] : null;
  const style = (
    str("style") && FEATURE_WALL_STYLES.includes(str("style") as FeatureWallStyle)
      ? str("style")
      : (prevFw?.style ?? "wood_slats")
  ) as FeatureWallStyle;

  const nextFw = {
    id: prevFw?.id ?? `fw-${existingFws.length + 1}`,
    roomId: room.id,
    wallIndex: targetWallIdx,
    style,
    slatWidthMm: num("slat_width_mm") ?? prevFw?.slatWidthMm ?? 30,
    slatGapMm: num("slat_gap_mm") ?? prevFw?.slatGapMm ?? 15,
    accentColor: str("accent_color") ?? prevFw?.accentColor ?? (style === "stone_split" ? "#dfd9ce" : "#b88b5a"),
    secondaryColor: prevFw?.secondaryColor ?? "#e6e1d8",
    includeFloatingConsole: bool("include_floating_console") ?? (prevFw?.includeFloatingConsole ?? style === "floating_tv"),
    ledBacklight: bool("led_backlight") ?? (prevFw?.ledBacklight ?? style !== "french_molding"),
  };

  if (matchIdx >= 0) existingFws[matchIdx] = nextFw;
  else existingFws.push(nextFw);

  d.ceilingWall = mergeCeilingWallSettings(current, { featureWalls: existingFws }, fp);
  const plan = ceilingWallPlan({ fp, settings: d.ceilingWall, market: d.market, ceilingH: slabH });
  const fwg = plan.featureWalls.find((f) => f.roomId === room.id && f.wallIndex === nextFw.wallIndex) ?? plan.featureWalls.at(-1);

  return {
    ok: true,
    summary: `${room.id} ${style} · ${fwg?.slatCount ?? 0} slats · ${fwg?.accentPanelAreaM2 ?? 0} m²`,
    artifact: chatArtifact(d, "ceiling_wall", room.id),
    data: fwg
      ? {
          id: fwg.config.id,
          room_id: fwg.roomId,
          wall_index: fwg.wallIndex,
          style: fwg.config.style,
          len_m: fwg.lenM,
          height_m: fwg.heightM,
          opening_area_m2: fwg.openingAreaM2,
          net_area_m2: fwg.netAreaM2,
          slat_count: fwg.slatCount,
          slat_linear_m: fwg.slatLinearM,
          molding_linear_m: fwg.moldingLinearM,
          accent_panel_area_m2: fwg.accentPanelAreaM2,
          floating_console: fwg.floatingConsole
            ? { width_m: fwg.floatingConsole.widthM, depth_m: fwg.floatingConsole.depthM }
            : null,
          socket_conflicts: fwg.socketChecks.filter((s) => s.status === "conflict").map((s) => s.message.en),
          bom_total_local: plan.bom.totalLocalRange,
          currency: plan.bom.currency,
        }
      : { error: "Could not compute feature wall geometry." },
  };
}
