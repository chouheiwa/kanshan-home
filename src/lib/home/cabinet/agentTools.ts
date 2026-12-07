// Stage 3: Self-contained deterministic agent tool definitions & handlers for Custom Cabinets.
// Ready to register into src/lib/agent/tools.ts during final Stage 2+3 integration (zero conflicts in this branch).
import type { ToolDef } from "../../agent/llm";
import { chatArtifact } from "../conversation";
import { designFloorplan } from "../floorplan";
import type { ChatArtifact, Design } from "../types";
import { fmtDims, unitsOf } from "../units";
import {
  FEATURED_DOOR_CRAFTS,
  HANDLE_CRAFTS,
  initCabinetGrid,
  listGridLeafCells,
  setGridCellContent,
  splitGridCellHorizontal,
  splitGridCellVertical,
  summarizeCabinetCraftBom,
  toggleGridCellLed,
  type HandleCraft,
} from "../cabinetCustom";
import { buildCabinetBom } from "./index";
import {
  BOARD_FORMATS,
  CABINET_PRESETS,
  createCabinetFromPreset,
  defaultPresetForKind,
  mergeCabinetSettings,
  placeCabinetOnBestWall,
  suggestCabinetsForFloorplan,
} from "./presets";
import {
  BOARD_MATERIALS,
  CABINET_KINDS,
  DOOR_STYLES,
  GRAIN_DIRECTIONS,
  HARDWARE_TIERS,
  type CabinetKind,
  type CabinetSettings,
} from "./types";

export type CabinetToolContext = {
  design: Design;
  scope?: string[];
};

export type CabinetToolResult = {
  ok: boolean;
  summary: string;
  data: unknown;
  artifact?: ChatArtifact;
};

export const CABINET_TOOL_NAMES = [
  "add_cabinet",
  "auto_cabinets",
  "get_cabinet_bom",
  "customize_cabinet_interior",
] as const;
export type CabinetToolName = (typeof CABINET_TOOL_NAMES)[number];

export function isCabinetTool(name: string): name is CabinetToolName {
  return (CABINET_TOOL_NAMES as readonly string[]).includes(name);
}

export const CABINET_TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "add_cabinet",
      description: `Add or update a parametric custom cabinet (wardrobe, kitchen base/wall/tall, entryway shoe cabinet, or TV storage wall) and recalculate the 2D sheet cutlist & transparent factory vs showroom cost. Presets: ${CABINET_PRESETS.map((p) => `${p.id} (${p.defaults.widthMm}×${p.defaults.heightMm}×${p.defaults.depthMm}mm)`).join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          cabinet_id: { type: "string", description: "Optional ID to update an existing cabinet; omit to add a new one" },
          preset_id: { type: "string", enum: CABINET_PRESETS.map((p) => p.id) },
          kind: { type: "string", enum: CABINET_KINDS },
          room_id: { type: "string", description: "Optional room_id from get_floorplan" },
          name: { type: "string", description: "Optional short custom label" },
          width_mm: { type: "number", description: "Width in mm (400–6000)" },
          height_mm: { type: "number", description: "Height in mm (400–3000)" },
          depth_mm: { type: "number", description: "Depth in mm (240–900)" },
          material: { type: "string", enum: BOARD_MATERIALS },
          door_style: { type: "string", enum: DOOR_STYLES },
          hardware_tier: { type: "string", enum: HARDWARE_TIERS },
          grain_direction: { type: "string", enum: GRAIN_DIRECTIONS },
          board_format_id: { type: "string", enum: BOARD_FORMATS.map((b) => b.id) },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_cabinets",
      description:
        "Auto-generate a complete whole-home custom cabinet set matched to the floorplan's bedrooms (wardrobes), kitchen (base + wall cabinets), and living room (TV storage wall), run the 2D MaxRects/Guillotine cutlist optimizer, and return the transparent projection-area vs expanded-area vs Foshan factory-direct cost breakdown.",
      parameters: {
        type: "object",
        properties: {
          reset: { type: "boolean", description: "If true, replace existing cabinets with fresh room-matched suggestions (default true)" },
          material: { type: "string", enum: BOARD_MATERIALS, description: "Optional board material override for all generated cabinets" },
          hardware_tier: { type: "string", enum: HARDWARE_TIERS, description: "Optional hardware tier override (DTC / Hettich / Blum)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_cabinet_bom",
      description:
        "Compute and return the current custom cabinets' panel cutlist, 2D sheet utilization, edge-banding metres, hardware BOM, flat-pack CBM/weight, anti-pitfall alerts, and transparent projection vs expanded vs GBA/Foshan factory-direct cost comparison.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "customize_cabinet_interior",
      description:
        "Customize a cabinet's interactive free-grid interior (split horizontal shelf, split vertical divider, add 2/3 drawers, add hanging rod, add pull-out trouser rack, enable 3000K cell sensor LED strips), door panel style (flat / shaker / louver / fluted_glass), and handleless craft (bevel_45 / push_open / gola_profile / classic_handle), then recalculate the Foshan factory cutlist BOM & pricing.",
      parameters: {
        type: "object",
        properties: {
          cabinet_id: { type: "string", description: "Optional existing cabinet_id; if omitted, matches room_id or first wardrobe/cabinet" },
          room_id: { type: "string", description: "Optional room_id (if no cabinet exists in that room, creates a master wardrobe automatically)" },
          door_style: { type: "string", enum: FEATURED_DOOR_CRAFTS, description: "Door panel craft: flat, shaker, louver, or fluted_glass" },
          handle_craft: { type: "string", enum: HANDLE_CRAFTS, description: "Handle craft: bevel_45, push_open, gola_profile, or classic_handle" },
          split_horizontal: { type: "boolean", description: "Split the first suitable cell horizontally with an extra shelf" },
          split_vertical: { type: "boolean", description: "Split a cell vertically with an extra divider" },
          add_drawers: { type: "number", enum: [2, 3], description: "Convert a cell into a 2-drawer or 3-drawer stack" },
          add_trouser_rack: { type: "boolean", description: "Add a pull-out aluminium trouser rack to a cell" },
          enable_led: { type: "boolean", description: "Add recessed 3000K motion-sensor LED strips inside grid cells" },
        },
      },
    },
  },
];

export function runCabinetTool(
  name: CabinetToolName,
  args: Record<string, unknown>,
  ctx: CabinetToolContext,
): CabinetToolResult {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  const units = unitsOf(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" && Number.isFinite(args[k]) ? (args[k] as number) : undefined);

  if (name === "auto_cabinets") {
    if (!fp) {
      return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first before auto-generating cabinets." } };
    }
    const ceilingH = d.electric?.ceilingH ?? 2.6;
    const suggested = suggestCabinetsForFloorplan(fp, ceilingH, { placements: d.placements });
    const scope = ctx.scope?.length ? new Set(ctx.scope) : null;
    let items = scope ? suggested.items.filter((c) => !c.roomId || scope.has(c.roomId)) : suggested.items;

    const matOverride = str("material");
    const hwOverride = str("hardware_tier");
    items = items.map((c) => ({
      ...c,
      ...(matOverride && BOARD_MATERIALS.includes(matOverride as (typeof BOARD_MATERIALS)[number])
        ? { material: matOverride as (typeof BOARD_MATERIALS)[number] }
        : {}),
      ...(hwOverride && HARDWARE_TIERS.includes(hwOverride as (typeof HARDWARE_TIERS)[number])
        ? { hardwareTier: hwOverride as (typeof HARDWARE_TIERS)[number] }
        : {}),
    }));

    const baseItems = args.reset === false && d.cabinets?.items?.length ? [...d.cabinets.items, ...items] : items;
    const merged = mergeCabinetSettings(d.cabinets, { ...suggested, items: baseItems }, fp);
    d.cabinets = merged;
    const bom = buildCabinetBom(merged, d.market);

    const currencyNote = `All *_local fields are in ${bom.cost.currency}; all *_cny fields are in CNY (¥). Never report *_cny figures with the local currency label.`;

    return {
      ok: true,
      summary: `${bom.totalCabinets} cabinets · ${bom.totalSheets} sheets (${bom.layout.overallUtilizationPct}%)`,
      artifact: chatArtifact(d, "cabinets"),
      data: {
        currency: bom.cost.currency,
        currency_note: currencyNote,
        total_cabinets: bom.totalCabinets,
        total_panels: bom.totalPanels,
        total_sheets: bom.totalSheets,
        utilization_pct: bom.layout.overallUtilizationPct,
        strategy: bom.layout.strategy,
        edge_banding_m: bom.totalEdgeBandingM,
        projection_area_m2: bom.cost.projectionAreaM2,
        expanded_area_m2: bom.cost.expandedAreaM2,
        expanded_ratio: bom.cost.expandedRatio,
        factory_direct_cny: bom.cost.factoryDirectCny,
        factory_landed_local: bom.cost.factoryLandedLocal,
        showroom_projection_cny: bom.cost.projectionQuoteCny,
        showroom_projection_local: bom.cost.projectionQuoteLocal,
        showroom_expanded_cny: bom.cost.expandedQuoteCny,
        showroom_expanded_local: bom.cost.expandedQuoteLocal,
        local_retail_range_local: [bom.cost.localRetailLowLocal, bom.cost.localRetailHighLocal],
        flat_pack_cbm: bom.flatPackCbm,
        flat_pack_weight_kg: bom.flatPackWeightKg,
        pitfall_alerts: bom.cost.pitfallAlerts.map((a) => a.en),
        cabinets: bom.settings.items.map((c) => ({
          id: c.id,
          kind: c.kind,
          room_id: c.roomId ?? null,
          dims: fmtDims([c.widthMm / 1000, c.depthMm / 1000, c.heightMm / 1000], units),
          material: c.material,
          door_style: c.doorStyle,
          hardware_tier: c.hardwareTier,
        })),
      },
    };
  }

  if (name === "add_cabinet") {
    const roomId = str("room_id");
    if (roomId && fp && !fp.rooms.some((r) => r.id === roomId)) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomId}. Use get_floorplan.` } };
    }
    if (roomId && ctx.scope?.length && !ctx.scope.includes(roomId)) {
      return {
        ok: false,
        summary: "outside the selected rooms",
        data: { error: `Room ${roomId} is outside the selected rooms (${ctx.scope.join(", ")}).` },
      };
    }

    const existing: CabinetSettings = d.cabinets ?? { items: [], boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 };
    const targetId = str("cabinet_id");
    const existingIdx = targetId ? existing.items.findIndex((c) => c.id === targetId) : -1;
    const kind = (CABINET_KINDS.includes(str("kind") as CabinetKind) ? str("kind") : undefined) as CabinetKind | undefined;
    const presetId = str("preset_id") ?? (kind ? defaultPresetForKind(kind).id : CABINET_PRESETS[0].id);

    const base =
      existingIdx >= 0
        ? structuredClone(existing.items[existingIdx])
        : createCabinetFromPreset(presetId, { id: targetId || `cab-${existing.items.length + 1}` });

    const nextSpec = {
      ...base,
      ...(kind ? { kind } : {}),
      ...(roomId !== undefined ? { roomId } : {}),
      ...(str("name") ? { name: str("name") } : {}),
      ...(num("width_mm") !== undefined ? { widthMm: num("width_mm")! } : {}),
      ...(num("height_mm") !== undefined ? { heightMm: num("height_mm")! } : {}),
      ...(num("depth_mm") !== undefined ? { depthMm: num("depth_mm")! } : {}),
      ...(str("material") ? { material: str("material") } : {}),
      ...(str("door_style") ? { doorStyle: str("door_style") } : {}),
      ...(str("hardware_tier") ? { hardwareTier: str("hardware_tier") } : {}),
      ...(str("grain_direction") ? { grainDirection: str("grain_direction") } : {}),
    };

    // Compute a collision-free wall placement when adding a new cabinet (or moving it to another room)
    const targetRoomId = nextSpec.roomId;
    const needsPlacement = fp && targetRoomId && (existingIdx < 0 || !nextSpec.worldPos || (roomId !== undefined && roomId !== base.roomId));
    if (needsPlacement) {
      const targetRoom = fp.rooms.find((r) => r.id === targetRoomId);
      if (targetRoom) {
        const otherCabs = existing.items.filter((c, idx) => idx !== existingIdx);
        const placed = placeCabinetOnBestWall(targetRoom, fp, {
          kind: nextSpec.kind,
          depthMm: nextSpec.depthMm,
          maxWidthMm: nextSpec.widthMm,
          minWidthMm: Math.min(800, nextSpec.widthMm),
          placements: d.placements,
          existingCabinets: otherCabs,
        });
        if (placed) {
          nextSpec.worldPos = placed.worldPos;
          if (num("width_mm") === undefined) nextSpec.widthMm = placed.widthMm;
          if (str("door_style") === undefined && placed.recommendedDoorStyle) {
            nextSpec.doorStyle = placed.recommendedDoorStyle;
          }
        }
      }
    }

    const nextItems =
      existingIdx >= 0
        ? existing.items.map((it, idx) => (idx === existingIdx ? nextSpec : it))
        : [...existing.items, nextSpec];

    const merged = mergeCabinetSettings(
      existing,
      {
        ...existing,
        items: nextItems,
        ...(str("board_format_id") ? { boardFormatId: str("board_format_id") } : {}),
      },
      fp ?? undefined,
    );
    d.cabinets = merged;
    const bom = buildCabinetBom(merged, d.market);
    const saved = merged.items[existingIdx >= 0 ? existingIdx : merged.items.length - 1];

    const currencyNote = `All *_local fields are in ${bom.cost.currency}; all *_cny fields are in CNY (¥). Never report *_cny figures with the local currency label.`;

    return {
      ok: true,
      summary: `${saved.kind} ${fmtDims([saved.widthMm / 1000, saved.depthMm / 1000, saved.heightMm / 1000], units)} · ${bom.totalSheets} sheets`,
      artifact: chatArtifact(d, "cabinets"),
      data: {
        currency: bom.cost.currency,
        currency_note: currencyNote,
        cabinet_id: saved.id,
        dims: fmtDims([saved.widthMm / 1000, saved.depthMm / 1000, saved.heightMm / 1000], units),
        total_cabinets: bom.totalCabinets,
        total_sheets: bom.totalSheets,
        utilization_pct: bom.layout.overallUtilizationPct,
        factory_direct_cny: bom.cost.factoryDirectCny,
        factory_landed_local: bom.cost.factoryLandedLocal,
        showroom_projection_cny: bom.cost.projectionQuoteCny,
        showroom_projection_local: bom.cost.projectionQuoteLocal,
        showroom_expanded_cny: bom.cost.expandedQuoteCny,
        showroom_expanded_local: bom.cost.expandedQuoteLocal,
        local_retail_range_local: [bom.cost.localRetailLowLocal, bom.cost.localRetailHighLocal],
        flat_pack_cbm: bom.flatPackCbm,
      },
    };
  }

  if (name === "customize_cabinet_interior") {
    const existing: CabinetSettings = d.cabinets ?? {
      items: [],
      boardFormatId: "std_1220x2440",
      kerfMm: 3,
      minOffcutMm: 150,
    };
    const cabIdArg = str("cabinet_id");
    const roomIdArg = str("room_id");
    if (roomIdArg && fp && !fp.rooms.some((r) => r.id === roomIdArg)) {
      return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${roomIdArg}. Use get_floorplan.` } };
    }

    let idx = cabIdArg ? existing.items.findIndex((c) => c.id === cabIdArg) : -1;
    if (idx < 0 && roomIdArg) {
      idx = existing.items.findIndex((c) => c.roomId === roomIdArg);
    }
    if (idx < 0) {
      idx = existing.items.findIndex((c) => c.kind === "wardrobe");
    }
    if (idx < 0 && existing.items.length > 0) {
      idx = 0;
    }

    let targetSpec = idx >= 0 ? structuredClone(existing.items[idx]) : null;
    if (!targetSpec) {
      const targetRoom =
        (roomIdArg ? fp?.rooms.find((r) => r.id === roomIdArg) : undefined) ??
        fp?.rooms.find((r) => r.kind === "bedroom") ??
        fp?.rooms[0];
      targetSpec = createCabinetFromPreset("wardrobe_master_2400", {
        id: cabIdArg || `cab-${existing.items.length + 1}`,
        ...(targetRoom ? { roomId: targetRoom.id } : {}),
      });
      if (fp && targetRoom) {
        const placed = placeCabinetOnBestWall(targetRoom, fp, {
          kind: targetSpec.kind,
          depthMm: targetSpec.depthMm,
          maxWidthMm: targetSpec.widthMm,
          placements: d.placements,
          existingCabinets: existing.items,
        });
        if (placed) {
          targetSpec.worldPos = placed.worldPos;
          targetSpec.widthMm = placed.widthMm;
        }
      }
    }

    // Apply door style & handle craft
    const doorArg = str("door_style");
    if (doorArg && DOOR_STYLES.includes(doorArg as (typeof DOOR_STYLES)[number])) {
      targetSpec.doorStyle = doorArg as (typeof DOOR_STYLES)[number];
    }
    const handleArg = str("handle_craft");
    if (handleArg && HANDLE_CRAFTS.includes(handleArg as HandleCraft)) {
      targetSpec.handleCraft = handleArg as HandleCraft;
    }

    // Apply free-grid interior mutations
    let grid = targetSpec.customGrid ? structuredClone(targetSpec.customGrid) : initCabinetGrid(targetSpec);
    if (args.split_horizontal === true) {
      const leaves = listGridLeafCells(grid);
      const pick = leaves.find((l) => l.content !== "drawers") ?? leaves[0];
      if (pick) grid = splitGridCellHorizontal(grid, pick.id);
    }
    if (args.split_vertical === true) {
      const leaves = listGridLeafCells(grid);
      const pick = leaves[0];
      if (pick) grid = splitGridCellVertical(grid, pick.id);
    }
    const drawerArg = num("add_drawers");
    if (drawerArg === 2 || drawerArg === 3) {
      const leaves = listGridLeafCells(grid);
      const pick = leaves.find((l) => l.content !== "drawers") ?? leaves[leaves.length - 1];
      if (pick) grid = setGridCellContent(grid, pick.id, "drawers", { drawerCount: drawerArg });
    }
    if (args.add_trouser_rack === true) {
      const leaves = listGridLeafCells(grid);
      const pick = leaves.find((l) => l.content !== "drawers" && l.content !== "trouser_rack") ?? leaves[0];
      if (pick) grid = setGridCellContent(grid, pick.id, "trouser_rack");
    }
    if (args.enable_led === true) {
      const leaves = listGridLeafCells(grid);
      for (const l of leaves.slice(0, 3)) {
        grid = toggleGridCellLed(grid, l.id, true);
      }
      targetSpec.interiorLed = true;
    }
    targetSpec.customGrid = grid;

    const nextItems =
      idx >= 0
        ? existing.items.map((it, i) => (i === idx ? targetSpec! : it))
        : [...existing.items, targetSpec];
    const merged = mergeCabinetSettings(existing, { ...existing, items: nextItems }, fp ?? undefined);
    d.cabinets = merged;
    const bom = buildCabinetBom(merged, d.market);
    const craft = summarizeCabinetCraftBom(bom);

    return {
      ok: true,
      summary: `${targetSpec.doorStyle}/${targetSpec.handleCraft ?? "classic_handle"} · ${craft.totalSheets} sheets · ¥${craft.factoryDirectCny}`,
      artifact: chatArtifact(d, "cabinets"),
      data: {
        cabinet_id: targetSpec.id,
        door_style: targetSpec.doorStyle,
        handle_craft: targetSpec.handleCraft ?? "classic_handle",
        grid_cells: listGridLeafCells(grid).length,
        total_sheets: craft.totalSheets,
        expanded_area_m2: craft.expandedAreaM2,
        factory_direct_cny: craft.factoryDirectCny,
        drawers_qty: craft.drawersQty,
        trouser_racks_qty: craft.trouserRacksQty,
        push_openers_qty: craft.pushOpenersQty,
        gola_meters: craft.golaMeters,
        led_meters: craft.ledMeters,
        led_drivers_qty: craft.ledDriversQty,
        alu_glass_m2: craft.aluGlassM2,
        craft_delta_cny: craft.craftDeltaCny,
      },
    };
  }

  // get_cabinet_bom
  if (!d.cabinets?.items?.length) {
    return {
      ok: true,
      summary: "no custom cabinets configured",
      data: { total_cabinets: 0, note: "Call auto_cabinets or add_cabinet to design custom cabinets first." },
    };
  }
  const bom = buildCabinetBom(d.cabinets, d.market);
  const currencyNote = `All *_local fields are in ${bom.cost.currency}; all *_cny fields are in CNY (¥). Never report *_cny figures with the local currency label.`;
  return {
    ok: true,
    summary: `${bom.totalCabinets} cabinets · ${bom.totalSheets} sheets · ¥${Math.round(bom.cost.factoryDirectCny)}`,
    artifact: chatArtifact(d, "cabinets"),
    data: {
      total_cabinets: bom.totalCabinets,
      total_panels: bom.totalPanels,
      total_sheets: bom.totalSheets,
      utilization_pct: bom.layout.overallUtilizationPct,
      reusable_offcuts: bom.layout.reusableOffcutCount,
      edge_banding_m: bom.totalEdgeBandingM,
      cost: {
        currency: bom.cost.currency,
        currency_note: currencyNote,
        projection_area_m2: bom.cost.projectionAreaM2,
        expanded_area_m2: bom.cost.expandedAreaM2,
        expanded_ratio: bom.cost.expandedRatio,
        factory_direct_cny: bom.cost.factoryDirectCny,
        factory_landed_local: bom.cost.factoryLandedLocal,
        showroom_projection_cny: bom.cost.projectionQuoteCny,
        showroom_projection_local: bom.cost.projectionQuoteLocal,
        showroom_expanded_cny: bom.cost.expandedQuoteCny,
        showroom_expanded_local: bom.cost.expandedQuoteLocal,
        local_retail_range_local: [bom.cost.localRetailLowLocal, bom.cost.localRetailHighLocal],
      },
      flat_pack_cbm: bom.flatPackCbm,
      flat_pack_weight_kg: bom.flatPackWeightKg,
      hardware: bom.hardwareSummary.map((h) => ({ kind: h.kind, label: h.label.en, qty: h.qty, total_cny: h.totalCny })),
      pitfall_alerts: bom.cost.pitfallAlerts.map((a) => a.en),
    },
  };
}
