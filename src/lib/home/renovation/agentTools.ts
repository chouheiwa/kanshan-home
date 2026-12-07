// Stage 11: Standalone deterministic agent tool definitions & handlers for
// Wall Demolition/Reconstruction (Red/Blue + Load-Bearing Safety Lock), Structural Elements,
// Floor Borders / Recessed Magnetic Tracks, and Searchable Residential Estate Floorplan Library.
// Ready for 2-line registration in src/lib/agent/tools.ts during unified Phase III merge:
//   import { RENOVATION_TOOL_DEFS, isRenovationTool, runRenovationTool } from "../home/renovation/agentTools";
//   (append ...RENOVATION_TOOL_DEFS to TOOL_DEFS and add: if (isRenovationTool(name)) return runRenovationTool(name, args, { design: d, scope });)
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { searchEstateFloorplans, type EstateRegion } from "../estateLibrary";
import { designFloorplan } from "../floorplan";
import { roomInterior } from "../geometry";
import { checkWallDemolitionGuard } from "../structuralGuard";
import type { ChatArtifact, Design, Pt } from "../types";
import { fmtArea, fmtRoomLen, unitsOf } from "../units";
import { buildRenovationBom } from "./index";
import { emptyRenovationSettings, mergeRenovationSettings } from "./decorAdvanced";
import { canDemolishWall } from "./demolition";
import {
  FLOOR_BORDER_STYLES,
  STRUCTURAL_ELEMENT_KINDS,
  WALL_EDIT_KINDS,
  WALL_MATERIALS,
  type FloorBorderStyle,
  type StructuralElementKind,
  type WallEditKind,
  type WallMaterial,
  type WallModification,
} from "./types";

export type RenovationToolContext = {
  design: Design;
  scope?: string[];
};

export type RenovationToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const RENOVATION_TOOL_NAMES = [
  "plan_wall_demolition",
  "add_structural_element",
  "configure_floor_border_track",
  "search_estate_floorplans",
] as const;
export type RenovationToolName = (typeof RENOVATION_TOOL_NAMES)[number];

export function isRenovationTool(name: string): name is RenovationToolName {
  return (RENOVATION_TOOL_NAMES as readonly string[]).includes(name);
}

export const RENOVATION_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "plan_wall_demolition",
      description:
        "Add a red demolished wall or blue new partition wall modification to the renovation plan and compute rubble bags, haulage trips, masonry/plastering areas, and market-aware cost range. Strictly enforces the Load-Bearing Safety Lock — blocks demolishing structural bearing walls.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: WALL_EDIT_KINDS, description: "demolish (Red) or build_new (Blue)" },
          room_id: { type: "string", description: "Optional room_id from get_floorplan" },
          label: { type: "string", description: "Short wall description (e.g. Kitchen-Living Partition)" },
          p1: { type: "object", properties: { x: { type: "number" }, z: { type: "number" } }, required: ["x", "z"] },
          p2: { type: "object", properties: { x: { type: "number" }, z: { type: "number" } }, required: ["x", "z"] },
          thickness_mm: { type: "number", description: "Wall thickness in mm (default 120; 200 for load-bearing; 60 for glass)" },
          height_m: { type: "number", description: "Wall height in metres (default 2.6)" },
          is_load_bearing: { type: "boolean", description: "True if wall is structural/load-bearing (demolition will be blocked)" },
          material: { type: "string", enum: WALL_MATERIALS, description: "brick, light_partition, or glass_partition" },
        },
        required: ["kind", "p1", "p2"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "add_structural_element",
      description:
        "Add a parametric structural element (column, kitchen/bath flue, pipe_shaft, arch_doorway with radius/spring height, or recessed wall_niche with shelves & LED) and return floor/wall area deductions, waterproofing/plastering notes, and cost estimate.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: STRUCTURAL_ELEMENT_KINDS },
          room_id: { type: "string", description: "Optional room_id from get_floorplan" },
          label: { type: "string" },
          x: { type: "number", description: "World X in metres (defaults to room interior if omitted)" },
          z: { type: "number", description: "World Z in metres (defaults to room interior if omitted)" },
          rot_deg: { type: "number" },
          width_mm: { type: "number" },
          depth_mm: { type: "number" },
          height_mm: { type: "number" },
          sill_height_mm: { type: "number" },
          arch_radius_mm: { type: "number" },
          arch_spring_height_mm: { type: "number" },
          shelf_count: { type: "number" },
          led_backlight: { type: "boolean" },
          soundproof_wrap: { type: "boolean" },
        },
        required: ["kind"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "configure_floor_border_track",
      description:
        "Configure a decorative floor border (border_line, double_border, entryway_medallion, hex_wood_transition) and/or recessed ceiling magnetic-track lighting (with rail length, corner connectors, 48V transformer sizing, and optional curved-soffit ceiling) for a room.",
      parameters: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "Target room_id from get_floorplan" },
          border_style: { type: "string", enum: FLOOR_BORDER_STYLES },
          border_width_mm: { type: "number" },
          border_color: { type: "string", description: "Hex color e.g. #2b2d30" },
          border_inset_mm: { type: "number" },
          track_path: {
            type: "array",
            items: { type: "object", properties: { x: { type: "number" }, z: { type: "number" } }, required: ["x", "z"] },
            description: "Optional world polyline points for magnetic track; defaults to an L-shaped track in the room",
          },
          fixture_count: { type: "number", description: "Number of magnetic track LED modules (1-24)" },
          flush_mount: { type: "boolean", description: "True for pre-embedded trimless recessed track (default true)" },
          curved_soffit: { type: "boolean", description: "Pair with curved-soffit ceiling (弧形边吊)" },
        },
        required: ["room_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_estate_floorplans",
      description:
        "Search the built-in multi-region Residential Estate Floorplan Library (Singapore HDB BTO/Condo, Mainland China 89/105/118/143m²横厅/Loft, Hong Kong 2BR/3BR, Tokyo 2LDK/3LDK, Sydney 3BR, US 2BR) by keyword, region, bedroom count, and area range.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Estate name, city, or keyword (e.g. '143', '横厅', 'BTO', 'Tokyo', 'Loft')" },
          region: { type: "string", enum: ["ALL", "SG", "CN", "HK", "JP", "AU", "US"] },
          bedrooms: { type: "number", description: "Exact bedroom count (1, 2, 3, 4)" },
          min_area_m2: { type: "number" },
          max_area_m2: { type: "number" },
        },
      },
    },
  },
];

function parsePt(raw: unknown): Pt | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.x !== "number" || !Number.isFinite(o.x) || typeof o.z !== "number" || !Number.isFinite(o.z)) return null;
  return { x: o.x, z: o.z };
}

export function runRenovationTool(
  name: RenovationToolName,
  args: Record<string, unknown>,
  ctx: RenovationToolContext,
): RenovationToolResult {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  const units = unitsOf(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined);
  const bool = (k: string) => (typeof args[k] === "boolean" ? (args[k] as boolean) : undefined);

  if (name === "search_estate_floorplans") {
    const rawBed = num("bedrooms");
    const region = str("region") as EstateRegion | "ALL" | undefined;
    const matches = searchEstateFloorplans({
      query: str("query"),
      region: region ?? "ALL",
      bedrooms: rawBed !== undefined ? (rawBed >= 4 ? "4+" : Math.round(rawBed)) : "all",
      minAreaM2: num("min_area_m2"),
      maxAreaM2: num("max_area_m2"),
    });
    return {
      ok: true,
      summary: `${matches.length} estate floorplan(s) matched`,
      data: {
        count: matches.length,
        floorplans: matches.map((m) => ({
          id: m.id,
          region: m.region,
          market: m.market,
          estate_name: m.estateName[d.lang] || m.estateName.en,
          city: m.city[d.lang] || m.city.en,
          layout_tag: m.layoutTag[d.lang] || m.layoutTag.en,
          area_m2: m.areaM2,
          bedrooms: m.bedrooms,
          bathrooms: m.bathrooms,
          rooms: m.floorplan.rooms.map((r) => ({ id: r.id, kind: r.kind, area_m2: r.area })),
          tags: m.tags,
        })),
      },
    };
  }

  if (!fp) {
    return {
      ok: false,
      summary: "needs a floor plan",
      data: { error: "Select or upload a floor plan before planning renovation changes." },
    };
  }

  const current = d.renovation ?? emptyRenovationSettings();

  if (name === "plan_wall_demolition") {
    const kind = str("kind") as WallEditKind | undefined;
    const p1 = parsePt(args.p1);
    const p2 = parsePt(args.p2);
    if (!kind || !(WALL_EDIT_KINDS as readonly string[]).includes(kind) || !p1 || !p2) {
      return { ok: false, summary: "invalid wall parameters", data: { error: "Provide valid kind, p1 {x,z}, and p2 {x,z}." } };
    }
    const roomId = str("room_id");
    if (roomId && !fp.rooms.some((r) => r.id === roomId)) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomId}.` } };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return { ok: false, summary: "outside selected rooms", data: { error: `Room ${roomId} is outside the selected rooms.` } };
    }

    const material = WALL_MATERIALS.includes(str("material") as WallMaterial)
      ? (str("material") as WallMaterial)
      : kind === "demolish"
        ? "brick"
        : "light_partition";

    // Authoritative server-side geometric guard: NEVER trust LLM's `is_load_bearing: false` guess!
    const geometricGuard =
      kind === "demolish"
        ? checkWallDemolitionGuard(fp, { a: p1, b: p2 }, {
            shelterRoomId: d.electric?.shelterRoomId,
            market: d.market,
            forceLoadBearing: bool("is_load_bearing"),
          })
        : null;
    const enforcedLoadBearing = Boolean(geometricGuard?.blocked || bool("is_load_bearing"));

    const candidate: WallModification = {
      id: `wall-${current.walls.length + 1}`,
      ...(roomId ? { roomId } : {}),
      ...(str("label") ? { label: str("label") } : {}),
      p1,
      p2,
      thicknessMm: num("thickness_mm") ?? (enforcedLoadBearing ? 220 : material === "glass_partition" ? 60 : 120),
      heightM: num("height_m") ?? (d.electric?.ceilingH ?? 2.6),
      kind,
      isLoadBearing: enforcedLoadBearing,
      material,
    };

    const safetyCheck = canDemolishWall(candidate, {
      fp,
      shelterRoomId: d.electric?.shelterRoomId,
      marketCode: d.market,
    });
    const merged = mergeRenovationSettings(current, { walls: [...current.walls, candidate] }, fp);
    d.renovation = merged;
    const bom = buildRenovationBom(merged, fp, d.market, d.electric?.shelterRoomId);

    if (!safetyCheck.allowed || geometricGuard?.blocked) {
      const warn =
        geometricGuard?.legalWarning?.[d.lang] ??
        safetyCheck.reason?.[d.lang] ??
        safetyCheck.reason?.en;
      return {
        ok: false,
        summary: "Load-bearing safety lock blocked demolition",
        artifact: chatArtifact(d, "renovation", roomId),
        data: {
          blocked: true,
          code: "LOAD_BEARING_BLOCKED",
          structural_kind: geometricGuard?.kind ?? "shear",
          warning: warn,
          wall_id: candidate.id,
          blocked_load_bearing_count: bom.demolition.blockedLoadBearingCount,
        },
      };
    }

    return {
      ok: true,
      summary: `${kind === "demolish" ? "Red demolish" : "Blue new wall"} · ${fmtArea(kind === "demolish" ? bom.demolition.demolishAreaM2 : bom.demolition.newWallAreaM2, units)}`,
      artifact: chatArtifact(d, "renovation", roomId),
      data: {
        wall_id: candidate.id,
        demolish_area_m2: bom.demolition.demolishAreaM2,
        rubble_bags: bom.demolition.rubbleBags,
        haulage_trips: bom.demolition.haulageTrips,
        new_wall_area_m2: bom.demolition.newWallAreaM2,
        plastering_area_m2: bom.demolition.plasteringAreaM2,
        total_cost_cny: bom.demolition.totalCostCny,
        range_local: [bom.demolition.lowLocal, bom.demolition.highLocal],
        currency: bom.currency,
        issues: bom.demolition.issues.map((i) => ({ level: i.level, code: i.code, message: i.message[d.lang] })),
      },
    };
  }

  if (name === "add_structural_element") {
    const kind = str("kind") as StructuralElementKind | undefined;
    if (!kind || !(STRUCTURAL_ELEMENT_KINDS as readonly string[]).includes(kind)) {
      return { ok: false, summary: "invalid structural kind", data: { error: `kind must be one of ${STRUCTURAL_ELEMENT_KINDS.join(", ")}.` } };
    }
    const roomId = str("room_id");
    const room = roomId ? fp.rooms.find((r) => r.id === roomId) : fp.rooms[0];
    if (roomId && !room) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomId}.` } };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return { ok: false, summary: "outside selected rooms", data: { error: `Room ${roomId} is outside the selected rooms.` } };
    }

    const fallbackPt = room ? roomInterior(room.polygon) : { x: 0, z: 0 };
    const nextEl = {
      id: `st-${current.structural.length + 1}`,
      ...(roomId ? { roomId } : {}),
      ...(str("label") ? { label: str("label") } : {}),
      kind,
      x: num("x") ?? fallbackPt.x,
      z: num("z") ?? fallbackPt.z,
      ...(num("rot_deg") !== undefined ? { rotDeg: num("rot_deg")! } : {}),
      widthMm: num("width_mm") ?? (kind === "arch_doorway" ? 1100 : kind === "wall_niche" ? 600 : kind === "flue" ? 450 : 350),
      depthMm: num("depth_mm") ?? (kind === "wall_niche" ? 140 : kind === "arch_doorway" ? 180 : 350),
      heightMm: num("height_mm") ?? (kind === "wall_niche" ? 900 : kind === "arch_doorway" ? 2250 : Math.round((d.electric?.ceilingH ?? 2.6) * 1000)),
      ...(num("sill_height_mm") !== undefined ? { sillHeightMm: num("sill_height_mm")! } : kind === "wall_niche" ? { sillHeightMm: 1000 } : {}),
      ...(num("arch_radius_mm") !== undefined ? { archRadiusMm: num("arch_radius_mm")! } : {}),
      ...(num("arch_spring_height_mm") !== undefined ? { archSpringHeightMm: num("arch_spring_height_mm")! } : {}),
      ...(num("shelf_count") !== undefined ? { shelfCount: num("shelf_count")! } : {}),
      ...(bool("led_backlight") !== undefined ? { ledBacklight: bool("led_backlight")! } : {}),
      ...(bool("soundproof_wrap") !== undefined ? { soundproofWrap: bool("soundproof_wrap")! } : {}),
    };

    const merged = mergeRenovationSettings(current, { structural: [...current.structural, nextEl] }, fp);
    d.renovation = merged;
    const bom = buildRenovationBom(merged, fp, d.market);
    const report = bom.structural.items.at(-1);

    return {
      ok: true,
      summary: `Added ${kind} · floor -${report?.floorDeductionM2 ?? 0} m²`,
      artifact: chatArtifact(d, "renovation", roomId),
      data: {
        element_id: nextEl.id,
        kind,
        floor_deduction_m2: report?.floorDeductionM2 ?? 0,
        wall_area_delta_m2: report?.wallAreaDeltaM2 ?? 0,
        arch_curve_length_m: report?.archCurveLengthM ?? 0,
        niche_volume_liters: report?.nicheVolumeLiters ?? 0,
        waterproofing_area_m2: report?.waterproofingAreaM2 ?? 0,
        plastering_area_m2: report?.plasteringAreaM2 ?? 0,
        cost_cny: report?.costCny ?? 0,
        notes: report?.notes.map((n) => n[d.lang]) ?? [],
      },
    };
  }

  if (name === "configure_floor_border_track") {
    const roomId = str("room_id");
    const room = roomId ? fp.rooms.find((r) => r.id === roomId) : undefined;
    if (!room || !roomId) {
      return { ok: false, summary: "unknown room", data: { error: "Provide a valid room_id from get_floorplan." } };
    }
    if (ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return { ok: false, summary: "outside selected rooms", data: { error: `Room ${roomId} is outside the selected rooms.` } };
    }

    const nextBorders = [...current.floorBorders];
    const nextTracks = [...current.magneticTracks];

    const bStyle = str("border_style") as FloorBorderStyle | undefined;
    if (bStyle && (FLOOR_BORDER_STYLES as readonly string[]).includes(bStyle)) {
      const idx = nextBorders.findIndex((b) => b.roomId === roomId);
      const spec = {
        id: idx >= 0 ? nextBorders[idx].id : `fb-${nextBorders.length + 1}`,
        roomId,
        style: bStyle,
        widthMm: num("border_width_mm") ?? (bStyle === "entryway_medallion" ? 900 : 120),
        color: str("border_color") ?? "#2b2d30",
        insetMm: num("border_inset_mm") ?? 300,
      };
      if (idx >= 0) nextBorders[idx] = spec;
      else nextBorders.push(spec);
    }

    const rawPath = Array.isArray(args.track_path)
      ? args.track_path.map(parsePt).filter((p): p is Pt => p !== null)
      : null;
    if (rawPath || num("fixture_count") !== undefined || bool("flush_mount") !== undefined || bool("curved_soffit") !== undefined) {
      const c = roomInterior(room.polygon);
      const defaultPath: Pt[] = [
        { x: +(c.x - 1.4).toFixed(2), z: +(c.z - 0.8).toFixed(2) },
        { x: +(c.x + 1.4).toFixed(2), z: +(c.z - 0.8).toFixed(2) },
        { x: +(c.x + 1.4).toFixed(2), z: +(c.z + 0.8).toFixed(2) },
      ];
      const idx = nextTracks.findIndex((t) => t.roomId === roomId);
      const spec = {
        id: idx >= 0 ? nextTracks[idx].id : `mt-${nextTracks.length + 1}`,
        roomId,
        path: rawPath && rawPath.length >= 2 ? rawPath : defaultPath,
        fixtureCount: num("fixture_count") ?? 6,
        flushMount: bool("flush_mount") ?? true,
        curvedSoffit: bool("curved_soffit") ?? false,
      };
      if (idx >= 0) nextTracks[idx] = spec;
      else nextTracks.push(spec);
    }

    const merged = mergeRenovationSettings(current, { floorBorders: nextBorders, magneticTracks: nextTracks }, fp);
    d.renovation = merged;
    const bom = buildRenovationBom(merged, fp, d.market);

    return {
      ok: true,
      summary: `Borders ${fmtRoomLen(bom.decor.borderLinearM, units)} · Tracks ${fmtRoomLen(bom.decor.trackRailM, units)} (${bom.decor.recommendedDriverWatts}W driver)`,
      artifact: chatArtifact(d, "renovation", roomId),
      data: {
        border_linear_m: bom.decor.borderLinearM,
        border_corner_tiles: bom.decor.borderCornerTiles,
        medallion_count: bom.decor.medallionCount,
        transition_linear_m: bom.decor.transitionLinearM,
        track_rail_m: bom.decor.trackRailM,
        corner_connectors: bom.decor.cornerConnectors,
        total_fixtures: bom.decor.totalFixtures,
        total_watts: bom.decor.totalWatts,
        recommended_driver_watts: bom.decor.recommendedDriverWatts,
        transformer_count: bom.decor.transformerCount,
        curved_soffit_m: bom.decor.curvedSoffitM,
        total_cost_cny: bom.decor.totalCostCny,
        range_local: [bom.decor.lowLocal, bom.decor.highLocal],
        currency: bom.currency,
      },
    };
  }

  return { ok: false, summary: "unknown tool", data: { error: `Unknown renovation tool ${name}` } };
}
