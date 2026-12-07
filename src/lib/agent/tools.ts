import { DEFAULT_FINISHES, FLOORS, WALLPAPERS, validateFinishes } from "../home/finishes";
import {
  SURFACE_MATERIALS,
  applyFloorSurface,
  applyRoomAllWalls,
  applyWallSurface,
  computeSurfaceFinishBom,
  findSurfaceMaterialByQuery,
  pickPrimaryWallIndex,
} from "../home/surfaceBrush"; // Item #168
// 智能体可调用的工具。所有对设计的修改都经过摆放引擎校验；价格、关税、合规全部由程序计算。
import { CATALOG, CATEGORIES, STYLES, findItem, searchCatalog } from "../home/catalog";
import { summarizeLayoutRationale } from "../home/placementChoreography";
import { designFloorplan, listFloorplans } from "../home/floorplan";
import { autoPlace, validate } from "../home/layout";
import { report } from "../home/budget";
import { fitBudget, makeVariant } from "../home/variants";
import { MARKETS, findMarket } from "../home/markets";
import { findExperience, findPerspectives } from "../evidence";
import { buildTimeline, timelineSummary, validDate } from "../home/timeline";
import { poolEstimate } from "../home/pool";
import { findEstate, listEstates } from "../home/estateStore";
import { estateInsights } from "../home/community";
import { estateMembers } from "../home/communityStore";
import { CAT_LABEL } from "../home/renoQuote";
import { parseRenoQuote, reviewForDesign } from "../home/renoQuoteParse";

const isCn = (code?: string | null) => String(code ?? "").trim().toUpperCase() === "CN";
import { reviewFreightQuote } from "../home/freightQuote";
import { parseFreightQuote } from "../home/freightQuoteParse";
import { findSimilar, matchSet } from "../home/match";
import { applyConversationPlan, chatArtifact } from "../home/conversation";
import { utilityRoutes, validateUtilityPoints } from "../home/utilities";
import { mergeElectric } from "../home/electric/settings";
import { householdBrief, mergeHousehold } from "../home/household";
import { fmtArea, fmtDims, fmtLen, fmtRoomLen, unitsOf } from "../home/units";
import { bedSleeps } from "../home/members";
import { electricalPlan } from "../home/electric/plan";
import { CLASS_LABEL, DEVICE_LABEL } from "../home/electric/labels";
import { plumbingPlan, PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL } from "../home/plumbing/plan";
import { CALCULATOR_IDS, estimateWholeHomeMaterials, type CalculatorId, type FastTilePattern, type RemodelTier } from "../home/calculators";
import { HEATING_PATTERNS, HEATING_SYSTEMS, heatingPlan, mergeHeatingSettings } from "../home/heating";
import { computeHvacPlan, ERV_MODES } from "../home/hvac";
import { buildMepHandoverSheet } from "../home/electric/handover";
import { detectMepFurnitureConflicts } from "../home/mep/conflicts";
import { buildMepBom } from "../home/mepBom";
import { auditRenovationContract } from "../home/contractAudit";
import { buildCabinetBom } from "../home/cabinet";
import { CABINET_TOOL_DEFS, isCabinetTool, runCabinetTool } from "../home/cabinet/agentTools";
import {
  CABINET_PRESETS,
  createCabinetFromPreset,
  defaultPresetForKind,
  mergeCabinetSettings,
  placeCabinetOnBestWall,
  suggestCabinetsForFloorplan,
} from "../home/cabinet/presets";
import {
  BOARD_MATERIALS,
  CABINET_KINDS,
  HARDWARE_TIERS,
  type CabinetKind,
  type CabinetSettings,
} from "../home/cabinet/types";
import {
  computeStairGeometry,
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  getBlockedFloorPolygonsForLevel,
  resolveLevelFloorplan,
} from "../home/levels";
import { CEILING_WALL_TOOL_DEFS, isCeilingWallTool, runCeilingWallTool } from "../home/ceilingWall/agentTools"; // Stage 5
import { LIGHTING_TOOL_DEFS, isLightingTool, runLightingTool } from "../home/lighting/agentTools"; // Stage 6
import { THEME_TOOL_DEFS, isThemeTool, runThemeTool } from "../home/themes/agentTools"; // Stage 7
import { OPENINGS_LEVELS_TOOL_DEFS, isOpeningsLevelsTool, runOpeningsLevelsTool } from "../home/openings/agentTools"; // Stage 8
import { AI_RENDER_TOOL_DEFS, isAiRenderTool, runAiRenderTool } from "../home/aiRender/agentTools"; // Stage 10
import { RENOVATION_TOOL_DEFS, isRenovationTool, runRenovationTool } from "../home/renovation/agentTools"; // Stage 11
import { buildRenovationBom, emptyRenovationSettings, mergeRenovationSettings } from "../home/renovation";
import { checkWallDemolitionGuard, getEffectiveWallClues } from "../home/structuralGuard";
import { extractEditableWalls, mergeRoomsAcrossWall, toManualImportedFloorplan } from "../home/wallEdit";
import { pointInPolygon } from "../home/layout";
import { roomInterior } from "../home/geometry";
import { buildConstructionGantt, buildSiteInspectionSummary } from "../home/constructionTracker";
import { evaluateMaterialComparisons, summarizeExpenseLedger } from "../home/expenseLedger";
import { RENO_PHASES, type RenoPhase } from "../home/checklists";
import { analyzeFloorplanUsage } from "../home/spatial";
import { analyzeFengshui, applyFengshuiRemedy, FENGSHUI_DISCLAIMER } from "../home/fengshui";
import {
  KIDS_STAGES,
  KIDS_STYLE_KEYS,
  KIDS_THEME_IDS,
  auditKidsRoomSafety,
  buildKidsRoomFactorySummary,
  evolveKidsRoomLayout,
  mergeKidsRoomSettings,
  pickDefaultKidsRoom,
  resolveEffectiveKidsStyle,
  resolveKidsRoomPalette,
  type KidsStage,
  type KidsStyleKey,
  type KidsThemeId,
} from "../home/kidsRoom";
import { auditKitchenBathLanding } from "../home/kitchenBathAudit"; // Item #161
import { auditWholeHomeStorage } from "../home/storageAudit"; // Item #161
import { auditWholeHomeChildSafety } from "../home/wholeHomeChildSafety"; // Item #161
import { applyPetFriendlyLayout, auditPetFriendlyHome, defaultPetHomeSettings, mergePetHomeSettings } from "../home/petHome"; // Item #165
import { buildDemoAirQualitySettings, summarizeAirQuality } from "../home/airQuality"; // Item #161
import {
  DOOR_JOINTS,
  FLOOR_PRESETS,
  TILING_MATERIALS,
  TILING_PATTERNS,
  WALL_PRESETS,
  WALL_TILING_PATTERNS,
  defaultTilingSettings,
  fmtTileSize,
  mergeTilingSettings,
  optimizeAllOrigins,
  tilingPlan,
} from "../home/tiling";
import { AC_TYPES, INSTALL_METHODS, KITCHEN_APPLIANCES, LAUNDRY_APPLIANCES, RESULT_KINDS, SMART_LEVELS, SMART_PROTOCOLS, UTILITY_KINDS, WATER_HEATERS, type ChatArtifact, type Design, type Placement } from "../home/types";
import type { ToolDef } from "./llm";

export const TOOL_DEFS: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "show_result",
      description: "Show an actionable result in the conversation. Use upload to ask the user to attach a floor plan, walls to show unverified wall clues, renovation for red/blue wall demolition, structural columns/arches/niches & floor borders/tracks, panorama for an interactive 360°/720° room tour, panorama-image to open the 360° render exporter, utilities for saved route sketches or the point editor, electrical for the electrical design, plumbing for the plumbing design, heating for underfloor heating & MEP BOM, tiling for the tiling layout & BOM, cabinets for the custom cabinet studio, ceiling_wall for the ceiling & feature wall builder, lighting for the lighting simulation & sun study, themes for the whole-home style themes & budget sandbox, openings for parametric windows/balcony & multi-level staircases, or design for the current layout.",
      parameters: { type: "object", properties: { kind: { type: "string", enum: RESULT_KINDS }, room_id: { type: "string" } }, required: ["kind"] },
    },
  },
  {
    type: "function",
    function: {
      name: "use_sample_floorplan",
      description: "Set a sample plan if the user explicitly asks to use a sample and no plan is set. Call get_floorplan to see sample IDs. Never substitute a sample for a user's uploaded home.",
      parameters: { type: "object", properties: { floorplan_id: { type: "string" } }, required: ["floorplan_id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "draft_utilities",
      description: "Review routes using saved points. If the user explicitly supplies measured coordinates, pass the complete updated set (including unaffected points); otherwise omit points. Never guess existing panel, inlet or stack positions. Routes are concept sketches only.",
      parameters: {
        type: "object", properties: {
          points: { type: "array", items: { type: "object", properties: {
            kind: { type: "string", enum: UTILITY_KINDS }, x: { type: "number" }, z: { type: "number" },
          }, required: ["kind", "x", "z"] } },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_electric_brief",
      description: "Save the electrical brief from what the user said. Pass only the fields the user mentioned; the rest keep their saved or default values. smart_level ready pre-wires for smart home (neutral in every switch box, curtain power, network points); none is a traditional layout. Remove hob if the user cooks with gas. Never guess panel_ways, main_breaker_a or the household shelter; set them only when the user states them.",
      parameters: {
        type: "object",
        properties: {
          smart_level: { type: "string", enum: SMART_LEVELS },
          protocol: { type: "string", enum: SMART_PROTOCOLS, description: "wireless smart-home protocol (wifi, zigbee, matter)" },
          ac_type: { type: "string", enum: AC_TYPES, description: "split (1 circuit per unit), multi (System 3/4 shared condenser + refrigerant trunk), or ducted (ceiling void + thermostats)" },
          water_heater: { type: "string", enum: WATER_HEATERS },
          zero_cold_water: { type: "boolean", description: "enable zero-cold-water hot recirculation loop (paired with gas water heater)" },
          erv_mode: { type: "string", enum: ERV_MODES, description: "whole-home fresh air ERV mode: none, ceiling_supply_return, floor_supply_ceiling_return, or wall_mounted" },
          erv_airflow_m3h: { type: "number", description: "optional manual ERV airflow override in m³/h (150, 250, 350, or 500)" },
          ceiling_drop_mm: { type: "number", description: "effective ceiling/soffit drop in mm (200–500) for central AC & ERV clearance checks" },
          kitchen: { type: "array", items: { type: "string", enum: KITCHEN_APPLIANCES }, description: "complete list of electric kitchen appliances" },
          laundry: { type: "array", items: { type: "string", enum: LAUNDRY_APPLIANCES }, description: "complete list of laundry appliances" },
          install: { type: "string", enum: INSTALL_METHODS, description: "concealed in walls, surface trunking, or in a false ceiling" },
          ac_rooms: { type: "array", items: { type: "string" }, description: "room_ids that get air-con; default is every bedroom and the living room" },
          ceiling_height_m: { type: "number" },
          floor_raise_mm: { type: "number", description: "acceptable wet-zone floor raise in mm for gravity drain slope checks (default 80)" },
          panel_ways: { type: "number", description: "spare breaker ways in the existing panel" },
          main_breaker_a: { type: "number", description: "main switch rating in amps" },
          shelter_room_id: { type: "string", description: "room_id of the HDB household shelter; empty string clears it" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_electrical",
      description: "Draft the electrical, low-voltage network, wireless AP coverage and multi-split refrigerant design from the saved brief, furniture layout and marked panel / fibre box / outdoor AC unit. Concept only, for a licensed electrician to verify.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_plumbing",
      description: "Draft the automatic plumbing design (cold water tree, hot water tree from water heater, multi-stack gravity drainage trees with slope/fall checks, dry-zone crossing warnings, toilet relocation distance check, and pipe materials) from the floor plan, saved brief and marked water inlet / drain stacks. Never guess inlet or stack positions.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "configure_hvac_erv",
      description: "Configure central AC (multi-split / ducted), whole-home fresh air ERV system (ceiling_supply_return / floor_supply_ceiling_return / wall_mounted / none), and optionally gas water heater with zero-cold-water recirculation loop. Computes 3D indoor AC units, 350x350 inspection hatches, ERV airflow & ducts, beam-crossing nodes, and collisions.",
      parameters: {
        type: "object",
        properties: {
          ac_type: { type: "string", enum: AC_TYPES },
          ac_rooms: { type: "array", items: { type: "string" } },
          erv_mode: { type: "string", enum: ERV_MODES },
          erv_airflow_m3h: { type: "number" },
          erv_host_room_id: { type: "string" },
          ceiling_drop_mm: { type: "number" },
          water_heater: { type: "string", enum: WATER_HEATERS },
          zero_cold_water: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_mep_hvac_conflicts",
      description: "Audit all MEP, appliance reserve, central AC & ERV conflicts across the home: furniture/cabinet socket occlusion, zero-built-in fridge & dishwasher offset, robot vacuum dock, smart toilet, flue check valve, GB 55009 gas heater, central AC 350x350 access hatch occlusion, ERV beam-crossing nodes & cross-duct headroom clashes.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "set_room_tiling",
      description: `Configure floor tiling or wood planking for one or more rooms (and optionally door joints between rooms). Floor presets: ${FLOOR_PRESETS.map((p) => `${p.id} (${p.tileW}×${p.tileH}mm)`).join(", ")}. Door joints: continuous (seamless across doorway), threshold (stone threshold), align (aligned seams), strip (transition strip), hard (butt joint).`,
      parameters: {
        type: "object",
        properties: {
          room_ids: { type: "array", items: { type: "string" }, description: "room IDs to update; omit to update all rooms in scope" },
          room_id: { type: "string", description: "single room_id shortcut" },
          preset_id: { type: "string", enum: FLOOR_PRESETS.map((p) => p.id) },
          material: { type: "string", enum: TILING_MATERIALS },
          tile_w_mm: { type: "number", description: "tile width in mm (50–3000)" },
          tile_h_mm: { type: "number", description: "tile length/height in mm (50–3000)" },
          pattern: { type: "string", enum: TILING_PATTERNS },
          grout_mm: { type: "number", description: "grout joint width in mm (0–15)" },
          grout_color: { type: "string", description: "six-digit hex colour for grout" },
          color: { type: "string", description: "six-digit hex base colour" },
          skirting: { type: "boolean", description: "include skirting along non-door walls" },
          wastage_pct: { type: "number", description: "extra wastage percentage (0–40)" },
          door_joint: { type: "string", enum: DOOR_JOINTS, description: "optional joint mode to apply to interior doors touching these rooms" },
          optimize: { type: "boolean", description: "run the deterministic origin optimizer right after updating (default true)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_wall_tiling",
      description: `Configure wall tiling or moisture-proof wallboard for one or more rooms (typically kitchen or bathroom wet zones). Wall presets: ${WALL_PRESETS.map((p) => `${p.id} (${p.tileW}×${p.tileH}mm)`).join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          room_ids: { type: "array", items: { type: "string" } },
          room_id: { type: "string" },
          enabled: { type: "boolean", description: "enable or disable wall tiling (default true)" },
          preset_id: { type: "string", enum: WALL_PRESETS.map((p) => p.id) },
          material: { type: "string", enum: TILING_MATERIALS },
          tile_w_mm: { type: "number" },
          tile_h_mm: { type: "number" },
          pattern: { type: "string", enum: WALL_TILING_PATTERNS },
          grout_mm: { type: "number" },
          color: { type: "string" },
          bottom_m: { type: "number", description: "start height in metres (default 0)" },
          top_m: { type: "number", description: "end height in metres (default ceiling height)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_tiling",
      description: "Generate a complete per-room floor & wet-zone wall tiling plan (sensible defaults by room type, continuous living/hallway tile, bedroom wood plank, wet-zone anti-slip + wall tiles), run the deterministic origin optimizer to minimize ugly narrow slivers, and return the full offcut-reusing BOM (tiles, boxes, wastage, grout, adhesive, skirting, thresholds, MEP drill holes, weight & CBM).",
      parameters: {
        type: "object",
        properties: {
          reset: { type: "boolean", description: "if true, reset all rooms to room-kind defaults before optimizing; otherwise preserve existing room customisations" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_finishes",
      description: "Apply the interior style to the 3D scene and panorama. Choose the wall colour, wallpaper pattern, and flooring that fit the user's direction.",
      parameters: {
        type: "object",
        properties: {
          wallColor: { type: "string", description: "Six-digit hex colour, for example #e7dfd1" },
          wallpaper: { type: "string", enum: WALLPAPERS },
          floor: { type: "string", enum: FLOORS },
        },

      },
    },
  },
  {
    type: "function",
    function: {
      name: "apply_surface_material",
      description:
        "Apply a single-surface wall finish (paint code like Nippon Cocoa Milk / Dulux Apricot Gray / Morandi Sage, or accent wall like fluted oak wood slats / microcement / sintered marble slab / French moulding / vintage brick / fabric) to a specific room wall or all walls of a room, OR apply a designer floor pattern (French Chevron oak/walnut 12% waste, Classic Herringbone warm/light oak 10% waste, 750x1500 soft-matte tile, terrazzo, vintage B&W checkerboard) to a specific room floor. Accepts batch `operations` for multi-room/multi-surface requests.",
      parameters: {
        type: "object",
        properties: {
          operations: {
            type: "array",
            description: "Optional batch list of surface edits (use when the user asks to paint multiple walls/floors at once).",
            items: {
              type: "object",
              properties: {
                room_id: { type: "string", description: "Room ID from get_floorplan (e.g. living, master, bed2)" },
                target: { type: "string", enum: ["wall", "floor"] },
                material: { type: "string", description: "Material ID or Chinese/English name (e.g. 原木木格栅, 杏子灰, 可可蛋奶, 暖橡木人字拼, 法式鱼骨拼)" },
                wall_index: { type: "number", description: "Optional 0-based wall index for single wall; omit to auto-pick the main feature wall" },
                all_walls: { type: "boolean", description: "True to paint all 4 walls of the room" },
              },
              required: ["room_id", "target", "material"],
            },
          },
          room_id: { type: "string", description: "Single-operation room ID (if not using operations array)" },
          target: { type: "string", enum: ["wall", "floor"] },
          material: { type: "string", description: "Material ID or natural name (e.g. wall-fluted-oak-slats, paint-dulux-apricot-gray, floor-herringbone-warm-oak, 原木木格栅, 杏子灰, 暖橡木人字拼)" },
          wall_index: { type: "number", description: "Optional 0-based wall index on the room polygon" },
          all_walls: { type: "boolean", description: "Set true to brush all walls of the room" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_floorplan",
      description: "Read the home's floor plan (rooms with id, type, area and size in metres; for multi-story villas/townhouses/Ikkodate, also returns all levels B1/1F/2F/3F, building type, active floor, voids, stairs, roof, and per-level rooms) and the furniture currently placed.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "search_catalog",
      description: `Search the Greater Bay Area factory catalog (sample data). Pass several categories at once to save steps (e.g. everything for a living room in one call). Categories: ${CATEGORIES.join(", ")}. Styles: ${STYLES.join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          categories: { type: "array", items: { type: "string", enum: CATEGORIES }, description: "one or more categories" },
          category: { type: "string", enum: CATEGORIES },
          style: { type: "string", enum: STYLES },
          max_width_m: { type: "number" },
          max_price_cny: { type: "number" },
          min_seats: { type: "number", description: "sofas, dining tables, floor tables: seats at least this many (extendable tables count their extended size)" },
          min_pairs: { type: "number", description: "shoe cabinets: holds at least this many pairs" },
          min_seat_height_m: { type: "number", description: "sofas, chairs: seat height; beds: sleeping height with a standard mattress. 0.45 suits older people" },
          arms: { type: "boolean", description: "only seats with armrests" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "place_item",
      description:
        "Place a single catalog item in a room (supports multi-story residences via optional level_index or floor_label such as 'B1', '1F', '2F', '3F'). The layout engine always computes the exact collision-free position respecting walls, doors, other furniture, custom cabinets, stairwells, and double-height voids. Use near_uid to put an item in front of another and facing_uid for items facing across the room.",
      parameters: {
        type: "object",
        properties: {
          item_id: { type: "string" },
          room_id: { type: "string" },
          level_index: { type: "number", description: "Optional floor level index for multi-story homes (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
          floor_label: { type: "string", description: "Optional floor label ('B1', '1F', '2F', '3F') for multi-story homes" },
          near_uid: { type: "string", description: "uid of an already placed item to place this one in front of / next to" },
          facing_uid: { type: "string", description: "uid of an already placed item this one should face across the room (TV cabinet facing the sofa, sofa facing the TV cabinet). The engine picks the opposite wall." },
        },
        required: ["item_id", "room_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "place_items",
      description:
        "Place multiple catalog items in one call (up to 20 total pieces, e.g. a whole room or a dining table with 6 chairs). Supports multi-story homes via optional level_index or floor_label ('B1', '1F', '2F', '3F') at top level or per item. Items are placed in order; give an earlier item a 'ref' name and reference it as '$ref' in later items' near_uid / facing_uid.",
      parameters: {
        type: "object",
        properties: {
          level_index: { type: "number", description: "Optional default floor level index for all items in this batch (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
          floor_label: { type: "string", description: "Optional default floor label ('B1', '1F', '2F', '3F')" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                item_id: { type: "string" },
                room_id: { type: "string" },
                level_index: { type: "number", description: "Optional per-item floor level index (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
                floor_label: { type: "string", description: "Optional per-item floor label ('B1', '1F', '2F', '3F')" },
                qty: { type: "number", description: "how many copies to place (default 1, max 8)" },
                ref: { type: "string", description: "optional short alias so later entries in this batch can pass '$<ref>' to near_uid or facing_uid" },
                near_uid: { type: "string" },
                facing_uid: { type: "string" },
              },
              required: ["item_id", "room_id"],
            },
          },
        },
        required: ["items"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_furnish",
      description:
        "Deterministically auto-furnish a room or an entire floor level with zero-clipping catalog furniture matched to each room type (living, dining, bedroom, washitsu tatami, study, basement lounge, genkan), respecting doors, custom cabinets, stairwells, and double-height voids. Pass level_index or floor_label ('B1', '1F', '2F', '3F') to target a specific floor in multi-story villas/Ikkodate.",
      parameters: {
        type: "object",
        properties: {
          level_index: { type: "number", description: "Target floor level index (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
          floor_label: { type: "string", description: "Target floor label ('B1', '1F', '2F', '3F')" },
          room_id: { type: "string", description: "Optional single room_id on the target floor to furnish" },
          style: { type: "string", enum: STYLES, description: "Optional style preference" },
          clear_existing: { type: "boolean", description: "Clear existing loose furniture on the target room/floor before furnishing (default false)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "clear_room",
      description: "Remove all placed furniture in one room before refurnishing it. Respects room scope.",
      parameters: { type: "object", properties: { room_id: { type: "string" } }, required: ["room_id"] },
    },
  },
  {
    type: "function",
    function: {
      name: "move_item",
      description: "Move a placed item to another spot chosen by the layout engine: another room (room_id), next to / in front of another item (near_uid), or facing another item across the room (facing_uid).",
      parameters: {
        type: "object",
        properties: { uid: { type: "string" }, room_id: { type: "string" }, near_uid: { type: "string" }, facing_uid: { type: "string" } },
        required: ["uid"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "replace_item",
      description: "Swap a placed item for another catalog item (keeps the spot if it still fits, otherwise re-places it in the same room).",
      parameters: { type: "object", properties: { uid: { type: "string" }, item_id: { type: "string" } }, required: ["uid", "item_id"] },
    },
  },
  {
    type: "function",
    function: { name: "remove_item", description: "Remove a placed item.", parameters: { type: "object", properties: { uid: { type: "string" } }, required: ["uid"] } },
  },
  {
    type: "function",
    function: {
      name: "set_market",
      description: `Set the destination country the furniture will be shipped to. One of: ${MARKETS.map((m) => m.code).join(", ")}.`,
      parameters: { type: "object", properties: { code: { type: "string", enum: MARKETS.map((m) => m.code) } }, required: ["code"] },
    },
  },
  {
    type: "function",
    function: {
      name: "get_budget",
      description: "Compute the landed cost for the current design in the destination market (goods, LCL sea freight, import duty, sales tax, local currency, lead time) and check electrical compliance (voltage, plug, local certification).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "compare_plans",
      description: "Compare the current design with a money-saving version and a premium version (same layout, swapped to cheaper / higher-end items of the same category). Use when the user is over budget or asks for options.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "zhihu_experience",
      description:
        "Look up real first-hand experience on Zhihu (Chinese Q&A community) about a topic, e.g. shipping furniture overseas, buying from Foshan factories, solid wood cracking in humid climates. Returns one verbatim quote with author and link. Query must be in Simplified Chinese. Use at most twice per reply.",
      parameters: { type: "object", properties: { query_zh: { type: "string" }, topic: { type: "string" } }, required: ["query_zh", "topic"] },
    },
  },
  {
    type: "function",
    function: {
      name: "set_household",
      description: "Save the household profile when the user tells you who lives there and how they live: the family members (age band, walker / wheelchair, live-in helper, which room they sleep in), cats and dogs, how many they seat when hosting, whether they sit on the floor, whether they need a clear prayer area or an altar / prayer cabinet, roughly how many pairs of shoes, and whether they cook with heavy oil and smoke (stir-fry, deep-fry, curries). Pass only what the user said; never infer religion or ethnicity. get_budget then checks the plan against it (beds per person, seat and bed height for older people, walkways for walkers and wheelchairs, anti-tip and table corners for children, the helper's room, fabrics with cats, table and sofa seats, floor space, prayer area, shoe storage).",
      parameters: {
        type: "object",
        properties: {
          members: {
            type: "array",
            description: "Everyone who lives there, including the user. Replaces the saved list, so pass the whole household. Babies count too.",
            items: {
              type: "object",
              properties: {
                age: { type: "string", enum: ["infant", "child", "teen", "adult", "senior"], description: "infant 0-2, child 3-12, teen 13-17, adult 18-64, senior 65+" },
                mobility: { type: "string", enum: ["walker", "wheelchair"], description: "omit if they walk unaided" },
                helper: { type: "boolean", description: "live-in domestic helper" },
                room_id: { type: "string", description: "room they sleep in, if the user said" },
              },
              required: ["age"],
            },
          },
          cats: { type: "number" },
          dogs: { type: "number" },
          people: { type: "number", description: "only if the user gave a head count without saying who; prefer members" },
          guests: { type: "number", description: "most people at the table when hosting; 0 if they rarely host" },
          floor_seating: { type: "boolean" },
          prayer_space: { type: "boolean" },
          altar: { type: "boolean" },
          shoes: { type: "number", description: "pairs of shoes in total" },
          heavy_cooking: { type: "boolean" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "set_move_in",
      description: "Save the planned move-in date (key collection / handover) as YYYY-MM-DD. get_budget then returns the latest dates to send RFQs and pay deposits.",
      parameters: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD" } }, required: ["date"] },
    },
  },
  {
    type: "function",
    function: {
      name: "fit_budget",
      description: "Automatically swap items (same category and style, positions kept) so the landed total lands at or just under a target in the local currency. Returns the proposal; the user applies it from the Compare plans panel.",
      parameters: { type: "object", properties: { target_local: { type: "number" } }, required: ["target_local"] },
    },
  },
  {
    type: "function",
    function: {
      name: "pool_estimate",
      description: "Estimate sea freight if the user shares containers with neighbours from the same housing project (e.g. the same BTO batch). Uses real neighbours with the same project name if any, otherwise assumes `households` similar homes.",
      parameters: { type: "object", properties: { households: { type: "number", description: "assumed households including the user, 2-8" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "estate_insights",
      description: "For a home in a listed BTO / condo estate: anonymous totals from neighbours in the same estate — how many households, a whole-estate container estimate, the latest RFQ date for shipping together, and popular picks among homes with the same flat type (only shown when 2+ households chose the same piece). Use when the user asks what neighbours chose, about the estate, or about shipping with the estate.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "review_reno_quote",
      description: "The user pasted a quotation from a local renovation contractor (ID). Parse it and compare the electrical items (sockets, lighting points, switches, data points, dedicated air-con / heater / hob points, DB) with the electrical plan worked out from the furniture layout, and carpentry priced per foot (wardrobes, kitchen cabinets) with the free wall length in the floor plan; also checks line maths, the stated total, sample unit-price ranges and local rules (licensed electrician, household shelter). Pass the quotation text verbatim.",
      parameters: { type: "object", properties: { text: { type: "string", description: "the quotation text, verbatim" } }, required: ["text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "review_freight_quote",
      description: "The user pasted a sea-freight forwarder or consolidation warehouse quotation / CBM measurement list. Parse it, verify line maths and total, compare billed CBM against the plan's estimated furniture packing volume (flagging inflated CBM >20% with a Chinese photo-verification message), and check hidden charges (GST, door-to-door lift delivery, wooden crate disposal, fumigation-free plywood crates). Pass the quote text verbatim.",
      parameters: { type: "object", properties: { text: { type: "string", description: "the forwarder quotation or warehouse CBM text, verbatim" } }, required: ["text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "find_similar",
      description: "The user saw a product at a local store (name, link title, description, price). Find the closest Greater Bay Area catalog items and how much each would add to the landed total.",
      parameters: { type: "object", properties: { description: { type: "string" }, local_price: { type: "number" } }, required: ["description"] },
    },
  },
  {
    type: "function",
    function: {
      name: "match_set",
      description: "The user pastes a whole local store cart or quotation (several furniture lines with prices). Match every line to the catalog and report the landed cost of the whole set vs the local total. Use this instead of find_similar when there are multiple products.",
      parameters: { type: "object", properties: { cart_text: { type: "string", description: "the cart or quotation text, verbatim, one product per line" } }, required: ["cart_text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "zhihu_perspectives",
      description: "For a decision with trade-offs (solid wood vs board, LCL vs own container, leather vs fabric), find one verbatim Zhihu quote for and one against. Query in Simplified Chinese. Counts toward the Zhihu limit.",
      parameters: { type: "object", properties: { query_zh: { type: "string" }, decision: { type: "string", description: "the choice being weighed, in Simplified Chinese" } }, required: ["query_zh", "decision"] },
    },
  },
  // Stage 2: Indoor material takeoff calculators, underfloor heating + MEP BOM, and renovation contract audit
  {
    type: "function",
    function: {
      name: "estimate_materials",
      description: `Compute full-home or room-specific indoor renovation material quantities and market-aware sample cost ranges directly from the floor plan (auto-reading room areas, perimeters, and net wall areas minus doors/windows). Available calculators: ${CALCULATOR_IDS.join(", ")}.`,
      parameters: {
        type: "object",
        properties: {
          calculators: { type: "array", items: { type: "string", enum: CALCULATOR_IDS }, description: "optional subset of calculators to run; omit for the standard whole-home indoor finish bundle" },
          room_ids: { type: "array", items: { type: "string" }, description: "optional room IDs; omit for whole home" },
          tier: { type: "string", enum: ["economy", "mid", "premium"], description: "budget tier for kitchen/bathroom remodel estimates" },
          coats: { type: "number", description: "number of paint topcoats (default 2)" },
          tile_pattern: { type: "string", enum: ["straight", "diagonal", "herringbone"] },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "auto_heating",
      description: "Design deterministic underfloor heating loops (spiral/serpentine spacing, manifold placement, hydraulic balance, heat load) and build a unified market-priced MEP BOM combining Electrical + Plumbing + Heating. Optional for cold-climate markets (US/JP/AU/CN); keeps tropical markets (SG/MY) off unless explicitly enabled.",
      parameters: {
        type: "object",
        properties: {
          enabled: { type: "boolean", description: "whether to enable underfloor heating loops (default true when user asks for underfloor heating)" },
          system: { type: "string", enum: HEATING_SYSTEMS, description: "hydronic (PEX-a water) or electric_mat" },
          pattern: { type: "string", enum: HEATING_PATTERNS, description: "spiral (counter-flow) or serpentine" },
          spacing_mm: { type: "number", description: "pipe pitch in mm (100–300, default 200; bathrooms clamp ≤150)" },
          room_ids: { type: "array", items: { type: "string" }, description: "optional target room IDs" },
          include_mep_bom: { type: "boolean", description: "include unified Electrical + Plumbing + Heating priced BOM (default true)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_contract",
      description: "Audit a renovation contract or agreement text for homeowner risk clauses: upfront deposit %, handover retention %, variation order (VO) cap and written sign-off, general & waterproofing warranty years, material brand/model lock ('equivalent brand' loopholes), asymmetric delay penalties, unauthorized subcontracting, and itemized BOQ attachment.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "the renovation contract or clause text verbatim" },
          total_amount: { type: "number", description: "optional contract total in local currency" },
        },
        required: ["text"],
      },
    },
  },
  // Stage 3 + Villa Stage B-2: Level-aware Custom Cabinet Studio tools
  ...CABINET_TOOL_DEFS.map((td) => {
    if (td.function.name === "add_cabinet" || td.function.name === "auto_cabinets") {
      const props = (td.function.parameters as { properties?: Record<string, unknown> }).properties ?? {};
      return {
        ...td,
        function: {
          ...td.function,
          description: `${td.function.description} Supports multi-story homes via optional level_index (-1=B1, 0=1F, 1=2F, 2=3F) or floor_label ('B1','1F','2F','3F').`,
          parameters: {
            ...td.function.parameters,
            properties: {
              ...props,
              level_index: { type: "number", description: "Optional target floor level index for multi-story homes (-1 = B1, 0 = 1F, 1 = 2F, 2 = 3F)" },
              floor_label: { type: "string", description: "Optional target floor label ('B1', '1F', '2F', '3F')" },
            },
          },
        },
      };
    }
    return td;
  }),
  // Stage 4: Spatial Usage-Field & Accessibility Clearance check
  {
    type: "function",
    function: {
      name: "check_spatial_clearance",
      description:
        "Run the deterministic 2D spatial usage-field & accessibility clearance kernel across the floor plan (supports angled/non-rectangular walls, furniture placements, custom cabinets, inward door-swing arc collisions, and continuous widest-path corridor reachability from doors to beds/sofas/dining/desks/cabinets/bathroom fixtures at 60cm standard or 90cm wheelchair/elderly width).",
      parameters: {
        type: "object",
        properties: {
          room_ids: { type: "array", items: { type: "string" }, description: "optional room IDs to inspect; omit to check all rooms" },
          required_clearance_m: { type: "number", description: "optional required passage width in metres (default 0.60, or 0.90 automatically when household has a wheelchair/walker member)" },
          include_bathroom_fixtures: { type: "boolean", description: "check reachability to bathroom fixtures (default true)" },
        },
      },
    },
  },
  // Stage 5: Ceiling & Feature Wall Builder tools
  ...CEILING_WALL_TOOL_DEFS,
  // Stage 6: Lighting Simulation & Year-Round Sun Study tools
  ...LIGHTING_TOOL_DEFS,
  // Stage 7: Whole-Home Style Themes & Budget Slider Sandbox tools
  ...THEME_TOOL_DEFS,
  // Stage 8: Parametric Openings / Balcony Audit & Multi-Level / Staircase tools
  ...OPENINGS_LEVELS_TOOL_DEFS,
  // Stage 10: Geometry-Constrained AI 10s Photoreal Render & Raw-Room Virtual Staging tools
  ...AI_RENDER_TOOL_DEFS,
  // Stage 11: Red/Blue Wall Demolition, Structural Elements, Floor Borders/Tracks & Estate Floorplan Library tools
  ...RENOVATION_TOOL_DEFS,
  {
    type: "function",
    function: {
      name: "demolish_partition_wall",
      description:
        "Really demolish a non-load-bearing interior partition wall in 2D/3D and merge the two adjacent rooms into one open space, while automatically logging the red demolition takeoff in design.renovation.walls. Always enforces the authoritative server-side structural guard — strictly blocks exterior walls, solid-filled RC shear walls, balcony counterweight walls, and Singapore HDB Household Shelter walls (ignoring any guessed is_load_bearing flag). Pass wall_id from get_floorplan OR room_a + room_b.",
      parameters: {
        type: "object",
        properties: {
          wall_id: { type: "string", description: "Exact wall_id returned by get_floorplan.walls" },
          room_a: { type: "string", description: "First room ID or name (e.g. 'living' or '客厅')" },
          room_b: { type: "string", description: "Second adjacent room ID or name (e.g. 'kitchen' or '厨房')" },
          is_load_bearing: {
            type: "boolean",
            description: "Ignored by the server structural guard (kept for schema compatibility only).",
          },
        },
      },
    },
  },
  // 装修落地指挥台：确定性查询施工甘特图进度、7 阶段验收未通过项、实支记账与增项超 10% 风险、主材误工预警
  {
    type: "function",
    function: {
      name: "get_construction_status",
      description:
        "Query the deterministic Construction Command Center state for this home: 10-stage hard-decor Gantt progress & dates, 7-phase on-site inspection pass/needs-fix/pending items (optionally filtered by phase), whole-home 12-bucket landing budget vs actual paid expenses, change-order >10% redline alert & over-budget categories, and urgent un-ordered material lead-time alerts. Use this whenever the homeowner asks about site progress, unpassed inspection items (e.g. MEP/waterproofing), budget overruns, or material ordering deadlines.",
      parameters: {
        type: "object",
        properties: {
          phase: {
            type: "string",
            enum: RENO_PHASES,
            description: "Optional inspection phase filter (demolition, mep_rough_in, waterproofing, tiling, carpentry, painting, handover)",
          },
        },
      },
    },
  },
  // 格局风水（传统堪舆 × 现代人居科学）：确定性几何引擎工具
  {
    type: "function",
    function: {
      name: "check_fengshui",
      description:
        "Run the deterministic spatial-harmony (fengshui × environmental-ergonomics) geometry engine on the real floor plan: entry through-draft sightline, entry facing kitchen/bath, kitchen-bath door clash, stove-sink spacing, bed headboard backing/window, door-aimed-at-bed, mirror/TV facing bed, sofa backing, the entry wealth corner (明财位), stair-aimed-at-entry, and compass sitting/facing with daylight & cross-ventilation. Returns a 0-100 score, paired traditional + scientific explanations, and one-click remedy IDs. Never invent findings — quote only what this tool returns, calmly, without fear-mongering.",
      parameters: {
        type: "object",
        properties: {
          level_index: { type: "number", description: "Optional floor level index for multi-story homes (-1 = B1, 0 = 1F, 1 = 2F)" },
          floor_label: { type: "string", description: "Optional floor label ('B1', '1F', '2F', '3F')" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "apply_fengshui_remedy",
      description:
        "Apply a one-click spatial remedy from check_fengshui by finding_id (or rule_id): place an entry screen, re-back a bed onto a solid wall, re-back the sofa onto a solid wall, or adorn the wealth corner with greenery & warm light. The deterministic engine collision-checks the change (zero clipping), re-scores, and refuses any change that would lower the score. Pass the exact finding id returned by check_fengshui.",
      parameters: {
        type: "object",
        properties: {
          finding_id: { type: "string", description: "Finding id from check_fengshui, e.g. 'through_draft:d0' or 'sofa_no_backing:p1'" },
          rule_id: { type: "string", description: "Alternatively a rule id (first actionable finding of that rule is used)" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "configure_kids_room",
      description:
        "Configure or evolve a target bedroom into a growable 3D kids' room across 3 lifecycle stages ('preschool' 0-6y, 'primary' 6-12y, 'teen' 12-18y) with whole-home style harmony + 5 curated low-saturation color themes. Preserves all walls, doors, windows, full-height wardrobes & MEP outlets with zero demolition and zero clipping; runs the 6-item children's safety 3D audit and returns Foshan ENF/PUR/R15/anti-tip craft breakdown. Examples: '帮我把卧室二改成 6-12 岁奶油原木儿童房', '把儿童房升级成青少年学习房'.",
      parameters: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "Target bedroom ID or name (e.g. 'bed2', '卧室二', '卧室三'). Defaults to secondary bedroom." },
          stage: { type: "string", enum: KIDS_STAGES, description: "'preschool' (0-6y), 'primary' (6-12y), or 'teen' (12-18y)" },
          kids_theme: { type: "string", enum: KIDS_THEME_IDS, description: "Low-saturation color theme: sage_cream / oat_wood / mist_blue / apricot_french / nordic_slate" },
          style: { type: "string", enum: ["inherit", ...KIDS_STYLE_KEYS], description: "Style adaptation: 'inherit' (follows whole-home style) or explicit cream_wood / japandi_wood / modern_minimal / light_french / wabi_sabi / nordic_fresh / modern_walnut" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_kids_room_safety",
      description:
        "Run the 6-item deterministic children's safety 3D spatial audit on the kids' room: tall bookcase anti-tip anchoring (CPSC STURDY), study desk natural daylight + 4000K Ra>=95 RG0 lamp, MEP AC cold-draft vs bed head, window climbing fall hazard, >=75cm play walkway clearance, and child-safe 86 shutters + dual desk sockets & Cat6A pre-wire. Returns score 0-100 and exact 3D focus coordinates.",
      parameters: {
        type: "object",
        properties: {
          room_id: { type: "string", description: "Optional bedroom ID/name; defaults to configured kids' room or secondary bedroom" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_storage_and_kitchen_bath",
      description:
        "Audit whole-home effective storage volume (m³) & net-floor-area storage ratio (%) against the 12% golden benchmark (by entryway shoes, wardrobe/bedding, dining/kitchen, kids books/toys, laundry/housekeeping) with one-click cabinet recommendations (sideboard, balcony_laundry, bath_vanity, bay_window_desk), AND run ergonomic high-low kitchen countertop height calculation (based on cook height cm) plus 7 kitchen/bath/balcony anti-pitfall checks (integral arc backsplash, under-sink foil/leak drain, check valve, zero-built-in fridge/oven vents, 600x650 washer-dryer stack, floating vanity & wall-hung toilet).",
      parameters: {
        type: "object",
        properties: {
          chef_height_cm: { type: "number", description: "Primary cook height in cm (140-205, default 165)" },
          adults: { type: "number", description: "Optional override for number of adults" },
          kids: { type: "number", description: "Optional override for number of kids" },
          shoe_pairs: { type: "number", description: "Optional override for total shoe pairs" },
          bedding_sets: { type: "number", description: "Optional override for seasonal bedding sets" },
          kids_toy_bins: { type: "number", description: "Optional override for kids' books & toy bins" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_whole_home_child_safety_and_air",
      description:
        "Run the 6-item whole-home child safety 3D audit (high-rise window restrictors, interior door anti-pinch strips & magnetic stoppers, living/dining sharp corner guards & drawer locks, bathroom R10 anti-slip & 38°C thermostatic shower, kitchen child gate & hob child-lock, and 5-item low-VOC eco-auxiliary material checklist) AND evaluate post-completion indoor air quality (HCHO / TVOC) per room against GB/T 18883-2022 (<=0.08 mg/m³) & strict kids-family target (<=0.05 mg/m³).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function",
    function: {
      name: "configure_pet_friendly_home",
      description:
        "Configure the 3D Pet-Friendly Home Engine (cat / dog / both, 1-5 pets, kids+pets coexistence mode, and independent Powered ⚡ vs Unpowered switches for litter box, water fountain, auto feeder, cat tree, pet dryer/purifier, and paw-wash station), auto-place zero-collision 3D pet facilities with >=1.5m feed-to-litter separation (strictly avoiding kids' rooms & bedrooms), and dynamically sync MEP electrical outlets (auto-creating IP44 splash/anti-chew sockets for powered devices, or removing redundant outlets when switched to unpowered!).",
      parameters: {
        type: "object",
        properties: {
          pet_type: { type: "string", enum: ["cat", "dog", "both"], description: "Type of pet(s): cat, dog, or both" },
          pet_count: { type: "number", description: "Number of pets (1-5)" },
          has_kids: { type: "boolean", description: "Whether the household also has infants/children (enables strict kid-pet isolation checks)" },
          litter_enabled: { type: "boolean", description: "Include a litter box (default true for cats)" },
          litter_powered: { type: "boolean", description: "true = Smart Auto Self-Cleaning Litter Box ⚡ (generates 350mm IP44 splash outlet); false = Unpowered Classic Litter Box (no outlet)" },
          litter_location: { type: "string", enum: ["balcony", "bathroom", "living", "hallway", "cabinet_embedded"], description: "Preferred litter zone" },
          water_enabled: { type: "boolean", description: "Include pet water station" },
          water_powered: { type: "boolean", description: "true = Smart Circulating Water Fountain ⚡ (generates 300mm anti-chew low outlet); false = Unpowered ceramic bowl (no outlet)" },
          feeder_enabled: { type: "boolean", description: "Include pet feeding station" },
          feeder_powered: { type: "boolean", description: "true = Smart Timed Auto-Feeder ⚡; false = Unpowered ceramic bowl stand (no outlet)" },
          cat_tree: { type: "boolean", description: "Place solid-oak cat tree & space capsule in living room" },
          pet_dryer_or_purifier: { type: "boolean", description: "Reserve 350mm 10A socket for pet dryer box / fur HEPA purifier ⚡" },
          paw_wash_station: { type: "boolean", description: "Reserve entryway/balcony paw-wash & dog lounger zone" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "audit_pet_friendly_home",
      description:
        "Run the 6-point 3D Pet-Friendly & Kid-Pet Coexistence Audit: (1) >=1.5m feed-to-litter separation, (2) powered pet outlet & anti-chew safety or zero-redundancy unpowered verification, (3) odor ventilation & N+1 litter count, (4) scratch-resistant & non-slip material audit, (5) high-rise 304 steel mesh / kitchen latch / robot vacuum anti-poop, and (6) kid+pet physical isolation.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

const CORE_TOOL_NAMES = new Set([
  "get_floorplan",
  "search_catalog",
  "place_item",
  "place_items",
  "auto_furnish",
  "move_item",
  "replace_item",
  "remove_item",
  "clear_room",
  "set_finishes",
  "apply_surface_material",
  "get_budget",
  "compare_plans",
  "fit_budget",
  "set_household",
  "set_move_in",
  "show_result",
  "zhihu_experience",
  "zhihu_perspectives",
]);

const CONTEXTUAL_TOOL_GROUPS: Array<{
  pattern: RegExp;
  tools: string[];
  whenDesign?: (d?: Partial<Design>) => boolean;
}> = [
  {
    pattern: /样例|示例|户型库|模板|sample|upload/i,
    tools: ["use_sample_floorplan", "search_estate_floorplans"],
    whenDesign: (d) => Boolean(d?.awaitingFloorplan),
  },
  {
    pattern: /柜|衣柜|橱柜|鞋柜|电视柜|餐边柜|定制|板材|开料|套料|封边|ENF|cabinet|wardrobe|closet|kitchen|cutlist|bom|sheet|board/i,
    tools: ["add_cabinet", "auto_cabinets", "get_cabinet_bom"],
    whenDesign: (d) => Boolean(d?.cabinets?.items?.length),
  },
  {
    pattern: /动线|通道|净宽|轮椅|助行器|适老|无障碍|开门|碰撞|穿模|clearance|wheelchair|walker|elderly|senior|accessible|collision|spacing/i,
    tools: ["check_spatial_clearance"],
    whenDesign: (d) => Boolean(d?.household?.members?.some((m) => m.age === "senior" || m.mobility)),
  },
  {
    pattern: /拼柜|拼单|团购|邻居|同小区|社群|同款|比价|购物车|切换市场|切换国家|pool|share container|neighbor|neighbour|estate|similar|cart|match|ikea|castlery|set_market/i,
    tools: ["pool_estimate", "estate_insights", "find_similar", "match_set", "set_market"],
  },
  {
    pattern: /水电|电路|插座|开关|空调|空开|配电|强弱电|智能家居|网线|水路|排水|给水|地暖|暖气|管线|点位|新风|燃气|零冷水|双控|三控|扫地机|零嵌|检修口|过梁器|交底|mep|electric|socket|circuit|breaker|plumb|water|drain|pipe|heat|ufh|aircon|air-con|hvac|erv|fresh air|gas|utility|utilities/i,
    tools: ["draft_utilities", "set_electric_brief", "auto_electrical", "auto_plumbing", "auto_heating", "configure_hvac_erv", "audit_mep_hvac_conflicts"],
  },
  {
    pattern: /瓷砖|地砖|墙砖|木地板|铺贴|通铺|美缝|踢脚线|主材|乳胶漆|防水|腻子|算量|硬装|tile|tiling|flooring|plank|grout|paint|material|takeoff|waterproof/i,
    tools: ["set_room_tiling", "set_wall_tiling", "auto_tiling", "estimate_materials"],
  },
  {
    pattern: /吊顶|双眼皮|灯槽|无主灯|窗帘盒|背景墙|护墙板|格栅|岩板|ceiling|soffit|cove|feature wall|slat|molding/i,
    tools: ["set_room_ceiling", "set_feature_wall", "auto_ceiling_wall"],
  },
  {
    pattern: /灯光|照明|照度|色温|氛围|采光|日照|西晒|朝向|light|lux|mood|sun|solar|daylight|glare/i,
    tools: ["set_lighting_mood", "simulate_lighting", "sun_study"],
  },
  {
    pattern: /主题|一键换风格|全屋风格|奶油|侘寂|极简|轻法|预算沙盒|压预算|theme|sandbox|style swap|japandi|minimal|french/i,
    tools: ["apply_style_theme", "compare_style_themes", "optimize_budget_sandbox"],
  },
  {
    pattern: /门窗|窗户|断桥铝|封阳台|长虹玻璃|楼梯|复式|别墅|多层|一户建|阁楼|地下室|二楼|三楼|\b1f\b|\b2f\b|\b3f\b|\bb1\b|window|balcony|glazing|stair|villa|duplex|townhouse|ikkodate|multi-level|storey|story/i,
    tools: ["configure_opening", "auto_openings", "audit_balcony_enclosure", "add_level_staircase"],
    whenDesign: (d) => Boolean(d?.levels?.enabled && d.levels.levels.length > 1),
  },
  {
    pattern: /报价单|报价|核价|合同|条款|增项|半包|全包|货代|集运|体积重|海运账单|quote|quotation|contract|clause|forwarder|invoice|bill|audit|contractor/i,
    tools: ["review_reno_quote", "review_freight_quote", "audit_contract"],
  },
  {
    pattern: /渲染|效果图|实景图|毛坯|虚拟软装|生图|出图|render|photoreal|staging|stage|visualize/i,
    tools: ["generate_ai_render", "virtual_stage_room"],
  },
  {
    pattern: /拆墙|敲墙|拆改|打通|合并|隔断|红蓝图|承重墙|配重墙|防空壕|防空洞|剪力墙|烟道|柱子|拱门|壁龛|波导线|磁吸轨道|户型库|搜户型|demoli|hack|knock|merge|partition|load.?bearing|shelter|structural|column|flue|arch|niche|magnetic track|floorplan library/i,
    tools: ["demolish_partition_wall", "plan_wall_demolition", "add_structural_element", "configure_floor_border_track", "search_estate_floorplans"],
  },
  {
    pattern: /风水|堪輿|堪舆|穿堂|财位|財位|床头|床頭|靠山|冲门|沖門|水火|屏风|屏風|罗盘|羅盤|煞|格局|朝向|坐向|fengshui|feng shui|harmony|wealth corner/i,
    tools: ["check_fengshui", "apply_fengshui_remedy"],
  },
  {
    pattern: /儿童房|兒童房|成长|成長|学龄前|學齡前|小学|小學|青少年|宝宝|寶寶|有娃|孩子|护眼|護眼|防倾倒|防傾倒|绘本|繪本|爬行垫|爬行墊|鼠尾草|杏粉|雾霾蓝|霧霾藍|适娃|適娃|防撞|防夹手|限位器|甲醛|空气|空氣|通风|通風|环保|環保|tvoc|hcho|cma|kids room|kid's room|nursery|children|childproof|formaldehyde|air quality/i,
    tools: ["configure_kids_room", "check_kids_room_safety", "audit_whole_home_child_safety_and_air"],
  },
  {
    pattern: /收纳|收納|储物|儲物|储物率|儲物率|容积|容積|餐边柜|餐邊櫃|水吧|阳台柜|陽台櫃|家政柜|家政櫃|洗烘|浴室柜|浴室櫃|镜柜|鏡櫃|壁挂马桶|壁掛馬桶|飘窗|飄窗|高低台|台面|挡水条|止逆阀|散热缝|storage|sideboard|laundry|vanity|bay window|countertop|ergonomic/i,
    tools: ["audit_storage_and_kitchen_bath", "add_cabinet", "get_cabinet_bom"],
  },
  {
    pattern: /宠|寵|猫|貓|狗|犬|猫砂|貓砂|饮水机|飲水機|喂食器|餵食器|猫爬架|貓爬架|洗爪|烘干箱|烘乾箱|猫抓布|貓抓布|防咬线|防咬線|童宠|pet|cat|dog|litter|fountain|feeder|paw/i,
    tools: ["configure_pet_friendly_home", "audit_pet_friendly_home", "auto_electrical"],
    whenDesign: (d) => Boolean(d?.petHome?.enabled),
  },
];

/**
 * P1-6 按回合语境裁剪 Agent 工具集：
 * - 单层常见家装 / SG HDB / 佛山直采问询仅注入约 16–22 个核心工具（降低 prompt 膨胀与选错工具概率）；
 * - 当用户提问或当前设计上下文涉及多层别墅、水电地暖、拆改、报价审计、铺砖、灯光、AI 渲染等专题时，自动按需挂载对应工具组。
 */
export function selectToolsForTurn(
  userMessage: string,
  design?: Partial<Design>,
  opts?: { zhihu?: boolean; includeAll?: boolean },
): ToolDef[] {
  const allowZhihu = opts?.zhihu !== false;
  if (opts?.includeAll) {
    return allowZhihu
      ? TOOL_DEFS
      : TOOL_DEFS.filter((t) => t.function.name !== "zhihu_experience" && t.function.name !== "zhihu_perspectives");
  }

  const text = (userMessage ?? "").trim();
  const selected = new Set<string>(CORE_TOOL_NAMES);
  if (!allowZhihu) {
    selected.delete("zhihu_experience");
    selected.delete("zhihu_perspectives");
  }

  for (const group of CONTEXTUAL_TOOL_GROUPS) {
    if (group.pattern.test(text) || group.whenDesign?.(design)) {
      for (const name of group.tools) selected.add(name);
    }
  }

  // If the user explicitly names any tool in their prompt, always include it
  for (const def of TOOL_DEFS) {
    const toolName = def.function.name;
    if (!allowZhihu && (toolName === "zhihu_experience" || toolName === "zhihu_perspectives")) continue;
    if (text.includes(toolName)) selected.add(toolName);
  }

  return TOOL_DEFS.filter((t) => selected.has(t.function.name));
}

let seq = 0;
const newUid = (d: Design) => {
  const used = new Set(d.placements.map((p) => p.uid));
  let u: string;
  do u = `p${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  while (used.has(u));
  return u;
};

const toolFloorCode = (levelIndex?: number) => {
  const idx = levelIndex ?? 0;
  return idx < 0 ? `B${Math.abs(idx)}` : `${idx + 1}F`;
};

function parseLevelArg(rawIndex: unknown, rawLabel: unknown): number | undefined {
  if (typeof rawIndex === "number" && Number.isFinite(rawIndex)) return Math.round(rawIndex);
  const label = typeof rawLabel === "string" ? rawLabel : typeof rawIndex === "string" ? rawIndex : undefined;
  if (!label) return undefined;
  const s = label.trim().toUpperCase();
  const bMatch = s.match(/^B(\d+)$/);
  if (bMatch) return -Number(bMatch[1]);
  const fMatch = s.match(/^(\d+)F$/) ?? s.match(/^F(\d+)$/);
  if (fMatch) return Number(fMatch[1]) - 1;
  if (/地下二|B2/i.test(label)) return -2;
  if (/地下|B1/i.test(label)) return -1;
  if (/一层|一樓|1階|GROUND/i.test(label)) return 0;
  if (/二层|二樓|2階/i.test(label)) return 1;
  if (/三层|三樓|3階|阁楼/i.test(label)) return 2;
  if (/四层|四樓|4階/i.test(label)) return 3;
  return undefined;
}

function resolveTargetLevelForTool(
  d: Design,
  baseFp: ReturnType<typeof designFloorplan>,
  rawIndex: unknown,
  rawLabel: unknown,
  roomId?: string,
): { ok: true; levelIndex: number; floorCode: string; levelFp: ReturnType<typeof designFloorplan> } | { ok: false; error: string } {
  const isMulti = Boolean(d.levels?.enabled && d.levels.levels.length > 1);
  const explicit = parseLevelArg(rawIndex, rawLabel);

  if (!isMulti) {
    const idx = explicit ?? 0;
    return { ok: true, levelIndex: idx, floorCode: toolFloorCode(idx), levelFp: baseFp };
  }

  let levelIndex: number;
  if (explicit !== undefined) {
    if (!d.levels!.levels.some((l) => l.levelIndex === explicit)) {
      const valid = d.levels!.levels.map((l) => `${toolFloorCode(l.levelIndex)} (level_index=${l.levelIndex})`).join(", ");
      return { ok: false, error: `Unknown floor level ${explicit}. Available floors: ${valid}.` };
    }
    levelIndex = explicit;
  } else if (roomId) {
    // Prefer active level if it has the room, else search all levels
    const activeFp = resolveLevelFloorplan(baseFp, d.levels, d.levels!.activeLevelIndex);
    if (activeFp.rooms.some((r) => r.id === roomId)) {
      levelIndex = d.levels!.activeLevelIndex;
    } else {
      const ownerLvl = d.levels!.levels.find((l) => resolveLevelFloorplan(baseFp, d.levels, l.levelIndex).rooms.some((r) => r.id === roomId));
      levelIndex = ownerLvl ? ownerLvl.levelIndex : d.levels!.activeLevelIndex;
    }
  } else {
    levelIndex = d.levels!.activeLevelIndex;
  }

  const levelFp = resolveLevelFloorplan(baseFp, d.levels, levelIndex);
  return { ok: true, levelIndex, floorCode: toolFloorCode(levelIndex), levelFp };
}

const brief = (p: Placement, d: Design) => {
  const it = findItem(p.itemId)!;
  const lvlIdx = p.levelIndex ?? 0;
  return {
    uid: p.uid,
    item_id: p.itemId,
    name: it.name.en,
    room_id: p.roomId,
    ...(d.levels?.enabled || p.levelIndex !== undefined ? { level_index: lvlIdx, floor_code: toolFloorCode(lvlIdx) } : {}),
    x: p.x,
    z: p.z,
    rot: p.rot,
    size: fmtDims([it.w, it.d, it.h], unitsOf(d)),
  };
};

/** rooms：这一轮用户限定的房间（缺省 = 全屋）。范围外的家具只读，不能放、挪、换、删 */
type Ctx = { design: Design; zhihuCalls: number; rooms?: string[] };
type Result = { ok: boolean; summary: string; data: unknown; artifact?: ChatArtifact };

export async function runTool(name: string, args: Record<string, unknown>, ctx: Ctx): Promise<Result> {
  const d = ctx.design;
  const fp = d.awaitingFloorplan ? null : designFloorplan(d);
  const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);
  const num = (k: string) => (typeof args[k] === "number" ? (args[k] as number) : undefined);
  const scope = ctx.rooms?.length ? ctx.rooms : null;
  const outOfScope = (roomId: string) => !!scope && !scope.includes(roomId);
  const scopeError = (roomId: string) => ({
    ok: false, summary: "outside the selected rooms",
    data: { error: `This turn is limited to rooms ${scope!.join(", ")}; ${roomId || "that room"} is outside. Leave it unchanged, or tell the user to add it to the selected rooms.`, selected_rooms: scope },
  });
  const units = unitsOf(d);

  // 装修落地指挥台查询：施工进度、验收未通过项、增项与超支预警、主材误工提醒
  if (name === "get_construction_status") {
    const lang = d.lang ?? "zh-Hans";
    const gantt = buildConstructionGantt(d, fp);
    const inspection = buildSiteInspectionSummary(d, fp);
    const ledger = summarizeExpenseLedger(d, fp);
    const comparison = evaluateMaterialComparisons(d.construction?.materials?.items ?? [], gantt);

    const rawPhase = str("phase");
    const phaseFilter = rawPhase && RENO_PHASES.includes(rawPhase as RenoPhase) ? (rawPhase as RenoPhase) : null;
    const filteredPhases = phaseFilter
      ? inspection.phases.filter((p) => p.checklist.phase === phaseFilter)
      : inspection.phases;

    const unpassedByPhase = filteredPhases.map((p) => {
      const checks = d.construction?.inspections?.checks ?? {};
      const unpassed = p.checklist.items
        .filter((it) => {
          const st = checks[it.id]?.status ?? "pending";
          return st === "pending" || st === "needs_fix";
        })
        .map((it) => ({
          id: it.id,
          status: checks[it.id]?.status ?? "pending",
          critical: it.critical,
          threshold: it.threshold,
          text: it.text[lang],
          note: checks[it.id]?.note,
        }));
      return {
        phase: p.checklist.phase,
        title: p.checklist.title[lang],
        passed: p.passedCount,
        total: p.totalItems - p.naCount,
        needs_fix: p.needsFixCount,
        photos: p.photos.length,
        unpassed_items: unpassed,
      };
    });

    return {
      ok: true,
      summary: `gantt ${gantt.progressPct}% · QC ${inspection.passedCount}/${inspection.totalItems} (${inspection.needsFixCount} fix) · paid ${ledger.currency} ${Math.round(ledger.totalPaidLocal)}/${ledger.totalBudgetLocal} · change orders ${ledger.changeOrderShareOfPaidPct}%`,
      data: {
        gantt: {
          start_date: gantt.startDate,
          end_date: gantt.endDate,
          total_days: gantt.totalDays,
          progress_pct: gantt.progressPct,
          completed_stages: gantt.completedCount,
          in_progress_stages: gantt.stages.filter((s) => s.status === "in_progress").map((s) => ({
            id: s.id,
            name: s.name[lang],
            start_date: s.startDate,
            end_date: s.endDate,
          })),
          urgent_procurement_reminders: gantt.urgentReminders.map((r) => ({
            stage_id: r.stageId,
            deadline: r.deadlineDate,
            severity: r.severity,
            text: r.text[lang],
          })),
        },
        inspections: {
          overall_pct: inspection.overallPct,
          passed: inspection.passedCount,
          total: inspection.totalItems,
          needs_fix_count: inspection.needsFixCount,
          total_photos: inspection.totalPhotos,
          phases: unpassedByPhase,
        },
        ledger: {
          currency: ledger.currency,
          total_budget: ledger.totalBudgetLocal,
          total_paid: ledger.totalPaidLocal,
          remaining: ledger.remainingLocal,
          change_order_total: ledger.changeOrderLocal,
          change_order_pct_of_paid: ledger.changeOrderShareOfPaidPct,
          change_order_over_10pct_alert: ledger.changeOrderAlert,
          over_budget_categories: ledger.categories
            .filter((c) => c.overBudget)
            .map((c) => ({
              category: c.category,
              label: c.label[lang],
              budget: c.budgetLocal,
              paid: c.paidLocal,
              overrun: c.overrunLocal,
            })),
        },
        materials: {
          urgent_delay_count: comparison.urgentCount,
          selected_total: comparison.selectedTotalLocal,
          total_savings: comparison.totalSavingsLocal,
          urgent_items: comparison.items
            .filter((m) => m.delayRisk === "urgent" || m.delayRisk === "warn")
            .map((m) => ({
              name: m.name,
              status: m.status,
              deadline: m.orderDeadlineDate,
              delay_risk: m.delayRisk,
              message: m.delayMessage?.[lang],
            })),
        },
      },
    };
  }

  // 格局风水：确定性几何引擎（传统堪舆 × 现代人居科学双视角，零随机结论）
  if (name === "configure_kids_room" || name === "check_kids_room_safety") {
    if (!fp) return { ok: false, summary: "no floorplan", data: { error: "Attach or select a floor plan first." } };
    const lang = d.lang ?? "zh-Hans";
    const requestedRoom = str("room_id") || d.kidsRoom?.roomId;
    const targetRoom = pickDefaultKidsRoom(fp, requestedRoom);
    if (!targetRoom) return { ok: false, summary: "no bedroom found", data: { error: "No bedroom available in floor plan." } };

    if (name === "configure_kids_room") {
      const rawStage = str("stage") ?? "";
      const rawTheme = str("kids_theme") ?? "";
      const stage = (KIDS_STAGES as readonly string[]).includes(rawStage)
        ? (rawStage as KidsStage)
        : (d.kidsRoom?.stage ?? "primary");
      const kidsTheme = (KIDS_THEME_IDS as readonly string[]).includes(rawTheme)
        ? (rawTheme as KidsThemeId)
        : (d.kidsRoom?.kidsTheme ?? "sage_cream");
      const rawStyle = str("style") ?? "";
      const styleOverride: KidsStyleKey | "inherit" =
        rawStyle === "inherit"
          ? "inherit"
          : (KIDS_STYLE_KEYS as readonly string[]).includes(rawStyle)
            ? (rawStyle as KidsStyleKey)
            : (d.kidsRoom?.styleOverride ?? "inherit");
      const nextRev = (d.kidsRoom?.revision ?? 0) + 1;
      const evolved = evolveKidsRoomLayout({
        fp,
        roomId: targetRoom.id,
        stage,
        existingPlacements: d.placements,
        cabinets: d.cabinets,
        levels: d.levels,
        revision: nextRev,
      });
      if (!evolved.ok) {
        return { ok: false, summary: "kids room layout failed", data: { error: evolved.reason ?? "Could not fit kids room layout." } };
      }
      d.placements = evolved.placements;
      d.kidsRoom = mergeKidsRoomSettings(
        d.kidsRoom,
        { enabled: true, roomId: targetRoom.id, stage, kidsTheme, styleOverride, revision: nextRev },
        fp,
      );
      const effStyle = resolveEffectiveKidsStyle({
        styleOverride: d.kidsRoom.styleOverride,
        themeId: d.themeMeta?.themeId,
        finishes: d.finishes,
      });
      const palette = resolveKidsRoomPalette(effStyle, d.kidsRoom.kidsTheme);
      const elecPlan = electricalPlan({
        fp,
        placements: d.placements,
        utilityPoints: d.utilityPoints,
        settings: d.electric,
        market: d.market,
        lookup: findItem,
        levels: d.levels,
      });
      const safety = auditKidsRoomSafety({
        fp,
        roomId: targetRoom.id,
        stage,
        placements: d.placements,
        cabinets: d.cabinets,
        electricPlan: elecPlan,
      });
      const bom = buildKidsRoomFactorySummary({
        roomId: targetRoom.id,
        stage,
        placements: d.placements,
        cabinets: d.cabinets,
      });
      return {
        ok: true,
        summary: `${targetRoom.name[lang]} · ${stage} (${kidsTheme}) · 安全体检 ${safety.score}/100`,
        data: {
          room_id: targetRoom.id,
          room_name: targetRoom.name[lang],
          stage,
          style: effStyle,
          kids_theme: kidsTheme,
          palette: { wall: palette.wallColor, bedding: palette.beddingDuvet, rug: palette.rugColor, wood: palette.woodColor },
          added_items: evolved.addedPlacements.map((p) => ({ uid: p.uid, item_id: p.itemId, name: findItem(p.itemId)?.name[lang] })),
          preserved_wardrobes: evolved.preservedWardrobeUids.length,
          narration: evolved.narration[lang],
          safety_score: safety.score,
          safety_checks: safety.checks.map((c) => ({ id: c.id, status: c.status, title: c.title[lang], summary: c.summary[lang], focus3D: c.focus3D })),
          factory_subtotal_cny: bom.totalCny,
          factory_craft: bom.craftHighlights,
        },
        artifact: chatArtifact(d, "design", targetRoom.id),
      };
    }

    const stage = d.kidsRoom?.stage ?? "primary";
    const elecPlan = electricalPlan({
      fp,
      placements: d.placements,
      utilityPoints: d.utilityPoints,
      settings: d.electric,
      market: d.market,
      lookup: findItem,
      levels: d.levels,
    });
    const safety = auditKidsRoomSafety({
      fp,
      roomId: targetRoom.id,
      stage,
      placements: d.placements,
      cabinets: d.cabinets,
      electricPlan: elecPlan,
    });
    return {
      ok: true,
      summary: `${targetRoom.name[lang]} 儿童安全体检 ${safety.score}/100（${safety.counts.pass} 项通过 / ${safety.counts.warn + safety.counts.risk} 项提示）`,
      data: {
        room_id: safety.roomId,
        room_name: safety.roomName[lang],
        stage: safety.stage,
        score: safety.score,
        grade: safety.gradeLabel[lang],
        checks: safety.checks.map((c) => ({
          id: c.id,
          status: c.status,
          title: c.title[lang],
          summary: c.summary[lang],
          detail: c.detail[lang],
          standard: c.standardRef,
          focus3D: c.focus3D,
        })),
      },
    };
  }

  if (name === "check_fengshui" || name === "apply_fengshui_remedy") {
    if (!fp) return { ok: false, summary: "no floor plan", data: { error: "Add a floor plan before the spatial harmony analysis." } };
    const lang = d.lang;
    if (name === "check_fengshui") {
      const target = resolveTargetLevelForTool(d, fp, args.level_index, args.floor_label);
      if (!target.ok) return { ok: false, summary: "unknown floor level", data: { error: target.error } };
      const r = analyzeFengshui(null, d, target.levelIndex, fp);
      return {
        ok: true,
        summary: `格局评分 ${r.score}/100 · ${r.counts.warning} 项建议化解 / ${r.counts.good} 项加分`,
        data: {
          score: r.score,
          grade: r.grade,
          grade_label: r.gradeLabel[lang],
          level_index: r.levelIndex,
          floor_code: target.floorCode,
          compass: {
            north_deg: r.compass.northDeg,
            bearing_set: r.compass.hasBearing,
            sitting: r.compass.sittingLabel[lang],
            facing: r.compass.facingLabel[lang],
            facing_deg: Math.round(r.compass.facingDeg),
          },
          wealth_corner: r.wealthCorner
            ? { x: r.wealthCorner.x, z: r.wealthCorner.z, room_id: r.wealthCorner.roomId, status: r.wealthCorner.status }
            : null,
          entry_inferred: r.entry?.inferred ?? false,
          findings: r.findings.map((f) => ({
            id: f.id,
            rule: f.ruleId,
            severity: f.severity,
            room_id: f.roomId,
            title: f.title[lang],
            traditional: f.traditional[lang],
            scientific: f.scientific[lang],
            ...(f.advice ? { advice: f.advice[lang] } : {}),
            ...(f.action ? { remedy: { action: f.action.type, label: f.action.label[lang] } } : {}),
          })),
          counts: r.counts,
          disclaimer: FENGSHUI_DISCLAIMER[lang],
          reply_rule: "Present each finding as paired 传统讲究 + 人居科学解读, calm and respectful. Never use fear-mongering words (血光之灾/破财 etc.). Quote only these computed findings; offer apply_fengshui_remedy with the exact finding id for actionable items.",
        },
      };
    }
    const findingId = str("finding_id") ?? str("rule_id");
    if (!findingId) return { ok: false, summary: "missing finding_id", data: { error: "Pass finding_id (or rule_id) from check_fengshui." } };
    const res = applyFengshuiRemedy(null, d, findingId, fp);
    if (!res.ok) return { ok: false, summary: res.message[lang], data: { error: res.message[lang], before_score: res.beforeScore } };
    d.placements = res.design.placements;
    return {
      ok: true,
      summary: `格局 ${res.beforeScore} → ${res.afterScore} 分 · ${res.message[lang]}`,
      data: {
        before_score: res.beforeScore,
        after_score: res.afterScore,
        resolved_finding_id: res.resolvedFindingId ?? null,
        added_items: res.addedItemIds,
        message: res.message[lang],
      },
      artifact: chatArtifact(d, "design"),
    };
  }

  if (isCabinetTool(name)) {
    // Villa Stage B-2: Level-aware interception for add_cabinet & auto_cabinets on multi-story homes
    if (
      fp &&
      (name === "add_cabinet" || name === "auto_cabinets") &&
      (d.levels?.enabled || args.level_index !== undefined || args.floor_label !== undefined)
    ) {
      const roomId = str("room_id");
      const target = resolveTargetLevelForTool(d, fp, args.level_index, args.floor_label, roomId);
      if (!target.ok) return { ok: false, summary: "unknown floor level", data: { error: target.error } };
      const { levelIndex, floorCode, levelFp } = target;
      const blockedPolygons = getBlockedFloorPolygonsForLevel(d.levels, levelIndex);

      if (name === "auto_cabinets") {
        const lvlObj = d.levels?.levels.find((l) => l.levelIndex === levelIndex);
        const ceilingH = lvlObj?.ceilingHeightM ?? d.electric?.ceilingH ?? 2.6;
        const suggested = suggestCabinetsForFloorplan(levelFp, ceilingH, {
          placements: filterPlacementsForLevel(d.placements, levelIndex),
          levelIndex,
          levels: d.levels,
          blockedPolygons,
        });
        const scopedSet = scope?.length ? new Set(scope) : null;
        let items = scopedSet ? suggested.items.filter((c) => !c.roomId || scopedSet.has(c.roomId)) : suggested.items;
        const matOverride = str("material");
        const hwOverride = str("hardware_tier");
        items = items.map((c) => ({
          ...c,
          levelIndex,
          ...(matOverride && BOARD_MATERIALS.includes(matOverride as (typeof BOARD_MATERIALS)[number])
            ? { material: matOverride as (typeof BOARD_MATERIALS)[number] }
            : {}),
          ...(hwOverride && HARDWARE_TIERS.includes(hwOverride as (typeof HARDWARE_TIERS)[number])
            ? { hardwareTier: hwOverride as (typeof HARDWARE_TIERS)[number] }
            : {}),
        }));
        const keepOtherFloors = (d.cabinets?.items ?? []).filter((c) => (c.levelIndex ?? 0) !== levelIndex);
        const baseSameFloor = args.reset === false ? filterCabinetsForLevel(d.cabinets, levelIndex) : [];
        const merged = mergeCabinetSettings(d.cabinets, { ...suggested, items: [...keepOtherFloors, ...baseSameFloor, ...items] }, fp, d.levels);
        d.cabinets = merged;
        const bom = buildCabinetBom(merged, d.market);
        return {
          ok: true,
          summary: `${floorCode}: ${items.length} cabinets (${bom.totalCabinets} total · ${bom.totalSheets} sheets)`,
          artifact: chatArtifact(d, "cabinets"),
          data: {
            level_index: levelIndex,
            floor_code: floorCode,
            added_on_level: items.length,
            total_cabinets: bom.totalCabinets,
            total_sheets: bom.totalSheets,
            utilization_pct: bom.layout.overallUtilizationPct,
            factory_direct_cny: bom.cost.factoryDirectCny,
            factory_landed_local: bom.cost.factoryLandedLocal,
            currency: bom.cost.currency,
            flat_pack_cbm: bom.flatPackCbm,
          },
        };
      }

      // Level-aware add_cabinet
      if (roomId) {
        const rm = levelFp.rooms.find((r) => r.id === roomId);
        if (!rm) {
          return {
            ok: false,
            summary: "unknown room on floor",
            data: { error: `Unknown room_id ${roomId} on ${floorCode}. Available rooms on ${floorCode}: ${levelFp.rooms.map((r) => r.id).join(", ")}.` },
          };
        }
        if (rm.kind === "void" || rm.kind === "stairwell") {
          return { ok: false, summary: "blocked void/stairwell", data: { error: `Cannot place a cabinet inside ${rm.kind} (${roomId}) on ${floorCode}.` } };
        }
        if (outOfScope(roomId)) return scopeError(roomId);
      }

      const existing: CabinetSettings = d.cabinets ?? { items: [], boardFormatId: "std_1220x2440", kerfMm: 3, minOffcutMm: 150 };
      const targetId = str("cabinet_id");
      const existingIdx = targetId ? existing.items.findIndex((c) => c.id === targetId) : -1;
      const kind = (CABINET_KINDS.includes(str("kind") as CabinetKind) ? str("kind") : undefined) as CabinetKind | undefined;
      const presetId = str("preset_id") ?? (kind ? defaultPresetForKind(kind).id : CABINET_PRESETS[0].id);
      const base =
        existingIdx >= 0
          ? structuredClone(existing.items[existingIdx])
          : createCabinetFromPreset(presetId, { id: targetId || `cab-${floorCode.toLowerCase()}-${existing.items.length + 1}` });

      const nextSpec = {
        ...base,
        levelIndex,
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

      const targetRoomId = nextSpec.roomId;
      const needsPlacement = targetRoomId && (existingIdx < 0 || !nextSpec.worldPos || (roomId !== undefined && roomId !== base.roomId));
      if (needsPlacement) {
        const targetRoom = levelFp.rooms.find((r) => r.id === targetRoomId);
        if (targetRoom) {
          const otherCabs = existing.items.filter((_, idx) => idx !== existingIdx);
          const placed = placeCabinetOnBestWall(targetRoom, levelFp, {
            kind: nextSpec.kind,
            depthMm: nextSpec.depthMm,
            maxWidthMm: nextSpec.widthMm,
            minWidthMm: Math.min(800, nextSpec.widthMm),
            placements: d.placements,
            existingCabinets: otherCabs,
            levelIndex,
            levels: d.levels,
            blockedPolygons,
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
        fp,
        d.levels,
      );
      d.cabinets = merged;
      const bom = buildCabinetBom(merged, d.market);
      const saved = merged.items[existingIdx >= 0 ? existingIdx : merged.items.length - 1];
      return {
        ok: true,
        summary: `${floorCode} ${saved.kind} ${fmtDims([saved.widthMm / 1000, saved.depthMm / 1000, saved.heightMm / 1000], units)} · ${bom.totalSheets} sheets`,
        artifact: chatArtifact(d, "cabinets"),
        data: {
          currency: bom.cost.currency,
          cabinet_id: saved.id,
          level_index: saved.levelIndex ?? levelIndex,
          floor_code: toolFloorCode(saved.levelIndex ?? levelIndex),
          room_id: saved.roomId ?? null,
          world_pos: saved.worldPos ?? null,
          dims: fmtDims([saved.widthMm / 1000, saved.depthMm / 1000, saved.heightMm / 1000], units),
          total_cabinets: bom.totalCabinets,
          total_sheets: bom.totalSheets,
          utilization_pct: bom.layout.overallUtilizationPct,
          factory_direct_cny: bom.cost.factoryDirectCny,
          factory_landed_local: bom.cost.factoryLandedLocal,
          flat_pack_cbm: bom.flatPackCbm,
        },
      };
    }
    return runCabinetTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isCeilingWallTool(name)) {
    return runCeilingWallTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isLightingTool(name)) {
    return runLightingTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isThemeTool(name)) {
    return runThemeTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isOpeningsLevelsTool(name)) {
    return runOpeningsLevelsTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isAiRenderTool(name)) {
    return runAiRenderTool(name, args, { design: d, scope: scope ?? undefined });
  }
  if (isRenovationTool(name)) {
    return runRenovationTool(name, args, { design: d, scope: scope ?? undefined });
  }

  switch (name) {
    case "set_finishes": {
      if (!["wallColor", "wallpaper", "floor"].some((key) => Object.hasOwn(args, key))) {
        return { ok: false, summary: "no finishes supplied", data: { error: "Choose which finish to update." } };
      }
      d.finishes = validateFinishes({ ...DEFAULT_FINISHES, ...d.finishes, ...args });
      return { ok: true, summary: `${d.finishes.wallpaper} · ${d.finishes.floor}`, data: d.finishes };
    }
    case "apply_surface_material": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Add a floor plan first." } };
      type RawOp = { room_id?: unknown; target?: unknown; material?: unknown; wall_index?: unknown; all_walls?: unknown };
      const rawOps: RawOp[] = Array.isArray(args.operations) && args.operations.length > 0
        ? (args.operations as RawOp[])
        : [{ room_id: args.room_id, target: args.target, material: args.material, wall_index: args.wall_index, all_walls: args.all_walls }];
      let nextState = d.surfaceFinishes;
      const applied: Array<{ roomId: string; roomName: string; target: "wall" | "floor"; materialId: string; materialName: string; wastagePct: number; wallIndex?: number; allWalls?: boolean }> = [];
      const errors: string[] = [];

      for (const op of rawOps) {
        const roomIdRaw = typeof op.room_id === "string" ? op.room_id.trim() : "";
        const room =
          fp.rooms.find((r) => r.id === roomIdRaw) ??
          fp.rooms.find((r) => r.name["zh-Hans"] === roomIdRaw || r.name.en.toLowerCase() === roomIdRaw.toLowerCase()) ??
          fp.rooms.find((r) => roomIdRaw && (r.name["zh-Hans"].includes(roomIdRaw) || r.kind === roomIdRaw.toLowerCase()));
        if (!room) {
          errors.push(`Unknown room "${roomIdRaw}". Available: ${fp.rooms.map((r) => r.id).join(", ")}`);
          continue;
        }
        const target = op.target === "floor" ? "floor" : "wall";
        const matQuery = typeof op.material === "string" ? op.material : "";
        const spec = findSurfaceMaterialByQuery(matQuery, target) ?? findSurfaceMaterialByQuery(matQuery);
        if (!spec || spec.target !== target) {
          const validList = SURFACE_MATERIALS.filter((m) => m.target === target).map((m) => `${m.id}(${m.name["zh-Hans"]})`).join(", ");
          errors.push(`Unknown ${target} material "${matQuery}". Try: ${validList}`);
          continue;
        }
        if (target === "floor") {
          nextState = applyFloorSurface(nextState, room.id, spec.id);
          applied.push({
            roomId: room.id,
            roomName: room.name[d.lang],
            target: "floor",
            materialId: spec.id,
            materialName: spec.name[d.lang],
            wastagePct: Math.round(spec.wastagePct * 100),
          });
        } else if (op.all_walls === true) {
          nextState = applyRoomAllWalls(nextState, fp, room.id, spec.id);
          applied.push({
            roomId: room.id,
            roomName: room.name[d.lang],
            target: "wall",
            materialId: spec.id,
            materialName: spec.name[d.lang],
            wastagePct: Math.round(spec.wastagePct * 100),
            allWalls: true,
          });
        } else {
          const idx =
            typeof op.wall_index === "number" && Number.isInteger(op.wall_index) && op.wall_index >= 0 && op.wall_index < room.polygon.length
              ? op.wall_index
              : pickPrimaryWallIndex(fp, room.id);
          nextState = applyWallSurface(nextState, room.id, idx, spec.id);
          applied.push({
            roomId: room.id,
            roomName: room.name[d.lang],
            target: "wall",
            materialId: spec.id,
            materialName: spec.name[d.lang],
            wastagePct: Math.round(spec.wastagePct * 100),
            wallIndex: idx,
          });
        }
      }

      if (!applied.length) {
        return { ok: false, summary: "surface material not applied", data: { errors } };
      }
      d.surfaceFinishes = nextState;
      const bom = computeSurfaceFinishBom(fp, d.surfaceFinishes, d.electric?.ceilingH);
      return {
        ok: true,
        summary: applied.map((a) => `${a.roomName}·${a.materialName}`).join(" / "),
        artifact: chatArtifact(d, "design"),
        data: {
          applied,
          errors: errors.length ? errors : undefined,
          bom: {
            totalCostCny: bom.totalCostCny,
            totalExtraFloorWastageCostCny: bom.totalExtraFloorWastageCostCny,
            overriddenWallCount: bom.overriddenWallCount,
            overriddenFloorCount: bom.overriddenFloorCount,
          },
        },
      };
    }
    case "show_result": {
      const kind = RESULT_KINDS.find((value) => value === args.kind);
      if (!kind) return { ok: false, summary: "unknown result", data: { error: "Unknown result kind." } };
      if (!fp && kind !== "upload") return { ok: false, summary: "needs a floor plan", data: { error: "Ask for an upload using show_result with kind upload." } };
      const roomId = str("room_id");
      if (roomId && !fp?.rooms.some((room) => room.id === roomId)) return { ok: false, summary: "unknown room", data: { error: "Use a room_id from get_floorplan." } };
      const artifact = chatArtifact(d, kind, roomId);
      const wallClues = kind === "walls" && fp ? getEffectiveWallClues(fp, { electric: d.electric }) : undefined;
      return {
        ok: true, summary: kind, artifact,
        data: {
          result: kind, room_id: roomId,
          status: kind === "panorama-image" ? "export view opened; the workspace will queue the image" : "available in the conversation",
          wall_clues: wallClues && {
            solid_fill: wallClues.filter((clue) => clue.reason === "solid_fill").length,
            shelter: wallClues.filter((clue) => clue.reason === "shelter").length,
            counterweight: wallClues.filter((clue) => clue.reason === "counterweight").length,
            label: wallClues.filter((clue) => clue.reason === "label").length,
            thick: wallClues.filter((clue) => clue.reason === "thick").length,
            verified: false,
          },
        },
      };
    }
    case "use_sample_floorplan": {
      const selected = !fp && listFloorplans().find((plan) => plan.id === str("floorplan_id"));
      if (!selected) return { ok: false, summary: "sample not applied", data: { error: "A plan already exists or the sample ID is unknown." } };
      applyConversationPlan(d, selected, false);
      return { ok: true, summary: selected.name.en, data: { floorplan_id: selected.id }, artifact: chatArtifact(d, "design") };
    }
    case "draft_utilities": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      if (args.points !== undefined) d.utilityPoints = validateUtilityPoints(args.points, fp);
      const points = d.utilityPoints ?? [];
      const routes = utilityRoutes(fp, points);
      return {
        ok: true, summary: `${routes.filter((route) => route.path).length}/${routes.length} concept routes`,
        data: { points, routes: routes.map((route) => ({ endpoint: route.point, connected: !!route.path })), concept_only: true },
        artifact: chatArtifact(d, "utilities"),
      };
    }
    case "set_electric_brief": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const keys = {
        smart_level: "smartLevel",
        protocol: "protocol",
        ac_type: "acType",
        water_heater: "waterHeater",
        zero_cold_water: "zeroColdWater",
        kitchen: "kitchen",
        laundry: "laundry",
        install: "install",
        ac_rooms: "acRooms",
        ceiling_height_m: "ceilingH",
        floor_raise_mm: "floorRaiseMm",
        panel_ways: "panelWays",
        main_breaker_a: "mainA",
        shelter_room_id: "shelterRoomId",
      } as const;
      const input: Record<string, unknown> = Object.fromEntries(Object.entries(keys).filter(([k]) => args[k] !== undefined).map(([k, v]) => [v, args[k]]));
      if (args.erv_mode !== undefined || args.erv_airflow_m3h !== undefined || args.ceiling_drop_mm !== undefined) {
        input.hvac = {
          ...(d.electric?.hvac ?? {}),
          ...(args.erv_mode !== undefined ? { ervMode: args.erv_mode } : {}),
          ...(args.erv_airflow_m3h !== undefined ? { ervAirflowM3h: args.erv_airflow_m3h } : {}),
          ...(args.ceiling_drop_mm !== undefined ? { ceilingDropMm: args.ceiling_drop_mm } : {}),
        };
      }
      d.electric = mergeElectric(d.electric, input, fp, d.market);
      return { ok: true, summary: `${d.electric.smartLevel} · ${d.electric.acType ?? "split"} · ${d.electric.waterHeater} · ERV ${d.electric.hvac?.ervMode ?? "none"}`, data: { saved: d.electric, note: "Call auto_electrical, auto_plumbing, or configure_hvac_erv to inspect routes and clashes." } };
    }
    case "configure_hvac_erv": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const patchInput: Record<string, unknown> = {};
      if (args.ac_type !== undefined) patchInput.acType = args.ac_type;
      if (args.ac_rooms !== undefined) patchInput.acRooms = args.ac_rooms;
      if (args.water_heater !== undefined) patchInput.waterHeater = args.water_heater;
      if (args.zero_cold_water !== undefined) patchInput.zeroColdWater = args.zero_cold_water;
      if (args.erv_mode !== undefined || args.erv_airflow_m3h !== undefined || args.erv_host_room_id !== undefined || args.ceiling_drop_mm !== undefined) {
        patchInput.hvac = {
          ...(d.electric?.hvac ?? {}),
          ...(args.erv_mode !== undefined ? { ervMode: args.erv_mode } : {}),
          ...(args.erv_airflow_m3h !== undefined ? { ervAirflowM3h: args.erv_airflow_m3h } : {}),
          ...(args.erv_host_room_id !== undefined ? { ervHostRoomId: args.erv_host_room_id } : {}),
          ...(args.ceiling_drop_mm !== undefined ? { ceilingDropMm: args.ceiling_drop_mm } : {}),
        };
      }
      if (Object.keys(patchInput).length > 0) {
        d.electric = mergeElectric(d.electric, patchInput, fp, d.market);
      }
      const hvac = computeHvacPlan({
        fp,
        market: d.market,
        settings: d.electric,
        placements: d.placements,
        cabinets: d.cabinets,
        ceilingWall: d.ceilingWall,
        household: d.household,
        lookup: findItem,
      });
      return {
        ok: true,
        summary: `AC ${hvac.acType} (${hvac.acUnits.length} units) · ERV ${hvac.erv.mode} (${hvac.erv.airflowM3h} m³/h) · ${hvac.collisions.length} check(s)`,
        data: {
          ac_type: hvac.acType,
          ceiling_drop_mm: hvac.ceilingDropMm,
          ac_units: hvac.acUnits.map((u) => ({
            room: u.roomName.en,
            hp: u.hp,
            cooling_kw: u.coolingKw,
            size_mm: `${u.widthMm}x${u.depthMm}x${u.heightMm}`,
            hatch_blocked: u.accessHatch.blocked,
            condensate_m: u.condensateLengthM,
          })),
          erv: {
            enabled: hvac.erv.enabled,
            mode: hvac.erv.mode,
            airflow_m3h: hvac.erv.airflowM3h,
            recommended_m3h: hvac.erv.recommendedAirflowM3h,
            host_room: hvac.erv.host?.roomName.en ?? null,
            outdoor_spacing_m: hvac.erv.host?.outdoorSpacingM ?? null,
            total_duct_m: hvac.erv.totals.totalDuctM,
            beam_crossings: hvac.erv.beamCrossings.length,
          },
          collisions: hvac.collisions.map((c) => ({ severity: c.severity, code: c.code, room: c.roomName.en, title: c.title.en, detail: c.detail.en })),
          totals: hvac.totals,
        },
        artifact: chatArtifact(d, "electrical"),
      };
    }
    case "audit_mep_hvac_conflicts": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const elec = electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem, cabinets: d.cabinets });
      const plumb = plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, placements: d.placements, lookup: findItem, cabinets: d.cabinets });
      const furnitureConflicts = detectMepFurnitureConflicts(fp, d.placements, d.cabinets, elec, plumb, findItem);
      const hvac = computeHvacPlan({ fp, market: d.market, settings: d.electric, placements: d.placements, cabinets: d.cabinets, ceilingWall: d.ceilingWall, household: d.household, lookup: findItem });
      const handover = buildMepHandoverSheet({ fp, electrical: elec, plumbing: plumb, conflicts: furnitureConflicts, lang: d.lang });
      return {
        ok: true,
        summary: `${furnitureConflicts.length} outlet clash(es) · ${hvac.collisions.length} HVAC/ERV check(s) · ${handover.summary.totalPoints} handover pts`,
        data: {
          furniture_outlet_conflicts: furnitureConflicts.map((c) => ({ room: c.roomName.en, point: c.pointLabel.en, blocker: c.blockerName.en, suggestion: c.suggestion.en })),
          appliance_reserves: elec.applianceChecks.map((a) => ({ code: a.code, status: a.status, room: a.roomName.en, title: a.title.en, height_mm: a.recommendedHeightMm, detail: a.detail.en })),
          switch_controls: elec.switchControls.map((s) => ({ name: s.name, mode: s.mode, switches: s.switchPoints.length, extra_conduit_m: s.extraConduitM })),
          hvac_collisions: hvac.collisions.map((c) => ({ severity: c.severity, code: c.code, room: c.roomName.en, title: c.title.en, detail: c.detail.en })),
          handover_summary: handover.summary,
        },
        artifact: chatArtifact(d, "electrical"),
      };
    }
    case "auto_electrical": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const plan = electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem, petHome: d.petHome });
      const devices: Record<string, number> = {};
      for (const p of plan.points) devices[DEVICE_LABEL[p.device].en] = (devices[DEVICE_LABEL[p.device].en] ?? 0) + 1;
      return {
        ok: true,
        summary: plan.panel ? `${plan.circuits.length} circuits · ${plan.points.length} points` : "needs the panel position",
        data: {
          status: plan.panel ? "drafted" : "needs_panel",
          voltage: plan.voltage,
          brief: plan.settings,
          devices,
          circuits: plan.circuits.map((c) => ({ id: c.id, purpose: CLASS_LABEL[c.cls].en, points: c.points.length, load_w: c.loadW, breaker_a: c.breakerA, cable_mm2: c.cableMm2, rcd: c.rcd, conduit_m: c.lengthM, voltage_drop_pct: c.dropPct, unrouted: c.unreached.length })),
          network_route: plan.dataRoute ? { points: plan.dataRoute.points.length, cat6_m: plan.dataRoute.lengthM, unrouted: plan.dataRoute.unreached.length } : null,
          wireless_coverage: plan.wireless ? { aps_added: plan.wireless.aps.length, rooms: plan.wireless.rooms } : null,
          refrigerant_pipe: plan.refrigerant ? { marked_outdoor: plan.refrigerant.marked, indoor_units: plan.refrigerant.indoorPoints.length, length_m: plan.refrigerant.lengthM } : null,
          issues: plan.issues.map((i) => ({ level: i.level, message: i.message.en })),
          totals: plan.totals,
          concept_only: true,
          note: plan.panel ? "Sizing, loads and limits are sample values. A licensed electrician must verify before work." : "Ask the user to mark the existing electrical panel in the Water & electrical editor, then run auto_electrical again.",
        },
        artifact: chatArtifact(d, "electrical"),
      };
    }
    case "auto_plumbing": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const plan = plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market });
      const fixtures: Record<string, number> = {};
      for (const f of plan.fixtures) fixtures[PLUMB_KIND_LABEL[f.kind].en] = (fixtures[PLUMB_KIND_LABEL[f.kind].en] ?? 0) + 1;
      return {
        ok: true,
        summary: plan.supply || plan.stacks.length ? `${plan.runs.length} runs · ${plan.fixtures.length} fixtures` : "needs inlet & stack",
        data: {
          status: plan.supply && plan.stacks.length ? "drafted" : "needs_origins",
          supply_marked: !!plan.supply,
          stacks_marked: plan.stacks.length,
          fixtures,
          runs: plan.runs.map((r) => ({ id: r.id, system: PLUMB_SYSTEM_LABEL[r.system].en, pipe_mm: r.pipeMm, fixtures: r.fixtures.length, length_m: r.lengthM, farthest_m: r.farthestM, fall_mm: r.fallMm, crosses_dry_room: r.crossesDryRoom, unrouted: r.unreached.length })),
          issues: plan.issues.map((i) => ({ level: i.level, message: i.message.en })),
          totals: plan.totals,
          concept_only: true,
          note: plan.supply && plan.stacks.length ? "Concept plumbing sketch with sample diameters and 1.5-2% drainage slopes. A licensed plumber must verify on site." : "Ask the user to mark the existing water inlet and drain stack(s) in Water & electrical, then run auto_plumbing again.",
        },
        artifact: chatArtifact(d, "plumbing"),
      };
    }
    case "set_room_tiling": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const rawIds: string[] = [];
      if (Array.isArray(args.room_ids)) {
        for (const id of args.room_ids) if (typeof id === "string") rawIds.push(id);
      }
      if (str("room_id")) rawIds.push(str("room_id")!);
      const targetIds = rawIds.length ? [...new Set(rawIds)] : (scope ?? fp.rooms.map((r) => r.id));
      for (const rid of targetIds) {
        if (!fp.rooms.some((r) => r.id === rid)) return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${rid}. Use get_floorplan.` } };
        if (outOfScope(rid)) return scopeError(rid);
      }
      const patchObj: Record<string, unknown> = {};
      if (str("preset_id")) patchObj.presetId = str("preset_id");
      if (str("material")) patchObj.material = str("material");
      if (num("tile_w_mm") !== undefined) patchObj.tileW = num("tile_w_mm");
      if (num("tile_h_mm") !== undefined) patchObj.tileH = num("tile_h_mm");
      if (str("pattern")) patchObj.pattern = str("pattern");
      if (num("grout_mm") !== undefined) patchObj.groutMm = num("grout_mm");
      if (str("grout_color")) patchObj.groutColor = str("grout_color");
      if (str("color")) patchObj.color = str("color");
      if (typeof args.skirting === "boolean") patchObj.skirting = args.skirting;
      if (num("wastage_pct") !== undefined) patchObj.wastagePct = num("wastage_pct");

      const base = d.tiling ?? defaultTilingSettings(fp);
      const roomsPatch: Record<string, unknown> = {};
      for (const rid of targetIds) roomsPatch[rid] = patchObj;
      let next = mergeTilingSettings(base, { rooms: roomsPatch }, fp);

      const dj = str("door_joint");
      if (dj && DOOR_JOINTS.includes(dj as (typeof DOOR_JOINTS)[number])) {
        const preliminary = tilingPlan({ fp, settings: next });
        const targetSet = new Set(targetIds);
        const doorPatch: Record<string, unknown> = {};
        for (const door of preliminary.doors) {
          if (door.roomB && (targetSet.has(door.roomA) || targetSet.has(door.roomB))) {
            doorPatch[door.doorId] = dj;
          }
        }
        next = mergeTilingSettings(next, { doors: doorPatch }, fp);
      }

      if (args.optimize !== false) {
        next = optimizeAllOrigins(fp, next).settings;
      }
      d.tiling = next;
      const elec = electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem });
      const plumb = plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market });
      const plan = tilingPlan({ fp, settings: d.tiling, placements: d.placements, lookup: findItem, elecPlan: elec, plumbPlan: plumb });
      return {
        ok: true,
        summary: `${targetIds.length} rooms · ${plan.bom.totalBuyTiles} pcs (${plan.bom.totalBoxes} boxes)`,
        data: {
          updated_rooms: targetIds,
          rooms: plan.rooms.filter((r) => targetIds.includes(r.roomId)).map((r) => ({
            room_id: r.roomId,
            spec_code: r.specCode,
            material: r.spec.material,
            size: fmtTileSize(r.spec.tileW, r.spec.tileH, units),
            pattern: r.spec.pattern,
            full: r.fullCount,
            cut: r.cutCount,
            slivers: r.sliverCount,
          })),
          bom_summary: {
            floor_area: fmtArea(plan.bom.totalFloorAreaM2, units),
            buy_area: fmtArea(plan.bom.totalBuyAreaM2, units),
            buy_tiles: plan.bom.totalBuyTiles,
            boxes: plan.bom.totalBoxes,
            offcut_saved: plan.bom.totalOffcutSaved,
            grout_tubes: plan.bom.totalGroutTubes,
            skirting_m: plan.bom.skirtingLengthM,
            thresholds: plan.bom.thresholdCount,
            strips: plan.bom.stripCount,
          },
        },
        artifact: chatArtifact(d, "tiling"),
      };
    }
    case "set_wall_tiling": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const rawIds: string[] = [];
      if (Array.isArray(args.room_ids)) {
        for (const id of args.room_ids) if (typeof id === "string") rawIds.push(id);
      }
      if (str("room_id")) rawIds.push(str("room_id")!);
      const targetIds = rawIds.length ? [...new Set(rawIds)] : fp.rooms.filter((r) => r.kind === "bathroom" || r.kind === "kitchen").map((r) => r.id);
      if (!targetIds.length) return { ok: false, summary: "no wet rooms", data: { error: "Specify room_id(s) for wall tiling." } };
      for (const rid of targetIds) {
        if (!fp.rooms.some((r) => r.id === rid)) return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${rid}.` } };
        if (outOfScope(rid)) return scopeError(rid);
      }
      const wallObj: Record<string, unknown> = { enabled: args.enabled !== false };
      if (str("preset_id")) wallObj.presetId = str("preset_id");
      if (str("material")) wallObj.material = str("material");
      if (num("tile_w_mm") !== undefined) wallObj.tileW = num("tile_w_mm");
      if (num("tile_h_mm") !== undefined) wallObj.tileH = num("tile_h_mm");
      if (str("pattern")) wallObj.pattern = str("pattern");
      if (num("grout_mm") !== undefined) wallObj.groutMm = num("grout_mm");
      if (str("color")) wallObj.color = str("color");
      if (num("bottom_m") !== undefined) wallObj.bottomM = num("bottom_m");
      if (num("top_m") !== undefined) wallObj.topM = num("top_m");

      const base = d.tiling ?? defaultTilingSettings(fp);
      const wallsPatch: Record<string, unknown> = {};
      for (const rid of targetIds) wallsPatch[rid] = wallObj;
      d.tiling = mergeTilingSettings(base, { walls: wallsPatch }, fp);

      const elec = electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem });
      const plumb = plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market });
      const plan = tilingPlan({ fp, settings: d.tiling, placements: d.placements, lookup: findItem, elecPlan: elec, plumbPlan: plumb });
      return {
        ok: true,
        summary: `${plan.walls.length} wall faces · ${plan.bom.drillHoleCount} drill holes`,
        data: {
          updated_rooms: targetIds,
          wall_area: fmtArea(plan.bom.totalWallAreaM2, units),
          wall_buy_area: fmtArea(plan.bom.totalWallBuyAreaM2, units),
          drill_holes: plan.bom.drillHoleCount,
          wall_faces: plan.walls.filter((w) => targetIds.includes(w.roomId)).map((w) => ({
            room_id: w.roomId,
            wall: w.wallIndex,
            spec_code: w.specCode,
            net_area_m2: w.netAreaM2,
            full: w.fullCount,
            cut: w.cutCount,
            drill_holes: w.drillHoles.length,
          })),
        },
        artifact: chatArtifact(d, "tiling"),
      };
    }
    case "auto_tiling": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const base = args.reset === true || !d.tiling ? defaultTilingSettings(fp) : mergeTilingSettings(defaultTilingSettings(fp), d.tiling, fp);
      const opt = optimizeAllOrigins(fp, base);
      d.tiling = opt.settings;
      const elec = electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem });
      const plumb = plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market });
      const plan = tilingPlan({ fp, settings: d.tiling, placements: d.placements, lookup: findItem, elecPlan: elec, plumbPlan: plumb });
      return {
        ok: true,
        summary: `${plan.bom.totalBuyTiles} pcs (${plan.bom.totalBoxes} boxes) · saved ${plan.bom.totalOffcutSaved} offcuts`,
        data: {
          slivers_before: opt.sliversBefore,
          slivers_after: opt.sliversAfter,
          merge_groups: plan.mergeGroups.filter((g) => g.length > 1),
          lines: plan.bom.lines.map((l) => ({
            spec_code: l.specCode,
            role: l.role,
            label: l.label.en,
            size: fmtTileSize(l.tileW, l.tileH, units),
            pattern: l.pattern,
            net_area: fmtArea(l.netAreaM2, units),
            full: l.fullCount,
            cut: l.cutCount,
            offcut_saved: l.offcutSaved,
            buy_count: l.buyCount,
            boxes: l.boxes,
            wastage_pct: l.wastagePct,
            grout_tubes: l.groutTubes,
            adhesive_bags: l.adhesiveBags,
            weight_kg: l.weightKg,
            cbm: l.cbm,
          })),
          totals: {
            floor_area: fmtArea(plan.bom.totalFloorAreaM2, units),
            wall_area: fmtArea(plan.bom.totalWallAreaM2, units),
            total_buy_tiles: plan.bom.totalBuyTiles,
            total_boxes: plan.bom.totalBoxes,
            offcut_saved: plan.bom.totalOffcutSaved,
            grout_length_m: plan.bom.totalGroutLengthM,
            grout_tubes: plan.bom.totalGroutTubes,
            adhesive_bags: plan.bom.totalAdhesiveBags,
            skirting_m: plan.bom.skirtingLengthM,
            skirting_pcs: plan.bom.skirtingPieces,
            thresholds: plan.bom.thresholdCount,
            strips: plan.bom.stripCount,
            mep_drill_holes: plan.bom.drillHoleCount,
            weight_kg: plan.bom.totalWeightKg,
            cbm: plan.bom.totalCbm,
          },
          explain: plan.bom.explain.map((e) => e.en),
        },
        artifact: chatArtifact(d, "tiling"),
      };
    }
    case "get_floorplan": {
      if (!fp) return { ok: true, summary: "awaiting floor plan", data: {
        status: "awaiting_floorplan", finishes: d.finishes,
        samples: listFloorplans().map((plan) => ({ floorplan_id: plan.id, name: plan.name.en })),
      } };
      const describeRooms = (roomList: typeof fp.rooms) =>
        roomList.map((r) => {
          const xs = r.polygon.map((p) => p.x);
          const zs = r.polygon.map((p) => p.z);
          const [w, l] = [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
          return {
            room_id: r.id, type: r.kind, name: r.name.en, area: fmtArea(r.area, units), size: `${fmtRoomLen(w, units)} × ${fmtRoomLen(l, units)}`,
            ...(scope ? { in_selected_rooms: scope.includes(r.id) } : {}),
          };
        });

      const describeWalls = (plan: typeof fp) => {
        const roomNameById = new Map(plan.rooms.map((r) => [r.id, r.name[d.lang] || r.name.en]));
        return extractEditableWalls(plan, {
          shelterRoomId: d.electric?.shelterRoomId,
          market: d.market,
        }).map((w) => ({
          wall_id: w.id,
          rooms: w.roomIds.map((rid) => roomNameById.get(rid) ?? rid),
          room_ids: w.roomIds,
          length_m: w.lengthM,
          thickness_mm: w.thicknessMm,
          is_exterior: w.isExterior,
          is_load_bearing: w.isLoadBearing,
          kind: w.structuralKind,
          reason: (w.loadBearingReason ?? w.label)[d.lang],
          can_merge: w.canMerge,
        }));
      };

      const isMulti = Boolean(d.levels?.enabled && d.levels.levels.length > 1);
      if (!isMulti) {
        const rooms = describeRooms(fp.rooms);
        const walls = describeWalls(fp);
        return {
          ok: true, summary: `${rooms.length} rooms`,
          data: { rooms, walls, doors: fp.doors.length, finishes: d.finishes, placed: d.placements.map((p) => brief(p, d)), market: d.market, units, household: householdBrief(d.household), ...(scope ? { selected_rooms: scope, note: "Only change furniture in the selected rooms this turn." } : {}) },
        };
      }

      const sortedLevels = [...d.levels!.levels].sort((a, b) => a.levelIndex - b.levelIndex);
      const levelsInfo = sortedLevels.map((lvl) => {
        const lvlFp = resolveLevelFloorplan(fp, d.levels, lvl.levelIndex);
        const lvlArea = Math.round(lvlFp.rooms.filter((r) => r.kind !== "void").reduce((s, r) => s + r.area, 0) * 10) / 10;
        const stairGeo = lvl.stairSpec ? computeStairGeometry(lvl.stairSpec, { household: d.household, ceilingHeightM: lvl.ceilingHeightM }) : null;
        return {
          level_index: lvl.levelIndex,
          floor_code: toolFloorCode(lvl.levelIndex),
          label: lvl.label.en,
          elevation_m: lvl.elevationM,
          ceiling_height_m: lvl.ceilingHeightM,
          area: fmtArea(lvlArea, units),
          rooms: describeRooms(lvlFp.rooms),
          doors: lvlFp.doors.length,
          placed_count: filterPlacementsForLevel(d.placements, lvl.levelIndex).length,
          cabinet_count: filterCabinetsForLevel(d.cabinets, lvl.levelIndex).length,
          stair: stairGeo
            ? {
                id: lvl.stairSpec!.id,
                kind: lvl.stairSpec!.kind,
                material: lvl.stairSpec!.material ?? "oak_steel",
                width_m: stairGeo.spec.widthM,
                riser_count: stairGeo.riserCount,
                passed: stairGeo.validation.passed,
              }
            : null,
        };
      });
      const activeFp = resolveLevelFloorplan(fp, d.levels, d.levels!.activeLevelIndex);
      const activeRooms = describeRooms(activeFp.rooms);
      const stairs = levelsInfo.filter((l) => l.stair).map((l) => ({ level_index: l.level_index, floor_code: l.floor_code, ...l.stair! }));
      const voids = (d.levels!.voids ?? []).map((v) => ({
        id: v.id,
        label: v.label,
        kind: v.kind,
        from_level_index: v.fromLevelIndex,
        to_level_index: v.toLevelIndex,
      }));
      return {
        ok: true,
        summary: `${sortedLevels.length} levels (${sortedLevels.map((l) => toolFloorCode(l.levelIndex)).join("/")}) · ${levelsInfo.reduce((s, l) => s + l.rooms.length, 0)} rooms`,
        data: {
          building_type: d.levels!.buildingType ?? "duplex",
          active_level_index: d.levels!.activeLevelIndex,
          active_floor_code: toolFloorCode(d.levels!.activeLevelIndex),
          view_mode: d.levels!.viewMode ?? (d.levels!.showStacked3D ? "stacked" : "single"),
          roof: d.levels!.roof ?? null,
          voids,
          stairs,
          levels: levelsInfo,
          rooms: activeRooms,
          walls: describeWalls(activeFp),
          doors: activeFp.doors.length,
          finishes: d.finishes,
          placed: d.placements.map((p) => brief(p, d)),
          cabinets: (d.cabinets?.items ?? []).map((c) => ({
            cabinet_id: c.id,
            kind: c.kind,
            room_id: c.roomId ?? null,
            level_index: c.levelIndex ?? 0,
            floor_code: toolFloorCode(c.levelIndex ?? 0),
          })),
          market: d.market,
          units,
          household: householdBrief(d.household),
          ...(scope ? { selected_rooms: scope, note: "Only change furniture in the selected rooms this turn." } : {}),
        },
      };
    }
    case "demolish_partition_wall": {
      if (!fp) {
        return { ok: false, summary: "needs a floor plan", data: { error: "Select or upload a floor plan first." } };
      }
      const wallId = str("wall_id");
      const rawA = str("room_a")?.trim().toLowerCase();
      const rawB = str("room_b")?.trim().toLowerCase();
      const walls = extractEditableWalls(fp, {
        shelterRoomId: d.electric?.shelterRoomId,
        market: d.market,
      });

      const matchRoomId = (query?: string): string | undefined => {
        if (!query) return undefined;
        const exactId = fp.rooms.find((r) => r.id.toLowerCase() === query);
        if (exactId) return exactId.id;
        const byName = fp.rooms.find((r) =>
          Object.values(r.name).some((n) => n.toLowerCase() === query || n.toLowerCase().includes(query)),
        );
        if (byName) return byName.id;
        const byKind = fp.rooms.find((r) => r.kind.toLowerCase() === query);
        return byKind?.id;
      };

      let target = wallId ? walls.find((w) => w.id === wallId) : undefined;
      if (!target && rawA && rawB) {
        const idA = matchRoomId(rawA);
        const idB = matchRoomId(rawB);
        if (idA && idB && idA !== idB) {
          target = walls.find((w) => w.roomIds.includes(idA) && w.roomIds.includes(idB));
        }
      }

      if (!target) {
        return {
          ok: false,
          summary: "shared wall not found",
          data: {
            error: "No matching wall found. Call get_floorplan to inspect available walls and room IDs.",
            available_mergeable_walls: walls
              .filter((w) => w.canMerge)
              .map((w) => ({ wall_id: w.id, room_ids: w.roomIds, label: w.label[d.lang] })),
          },
        };
      }

      // Server-side authoritative guard — ALWAYS ignores any LLM-supplied `is_load_bearing: false`!
      const guard = checkWallDemolitionGuard(fp, target, {
        shelterRoomId: d.electric?.shelterRoomId,
        market: d.market,
      });
      if (guard.blocked) {
        return {
          ok: false,
          summary: `Blocked: ${guard.kind} structural wall`,
          data: {
            blocked: true,
            code: "LOAD_BEARING_BLOCKED",
            wall_id: target.id,
            structural_kind: guard.kind,
            reason: guard.reason[d.lang],
            warning: (guard.legalWarning ?? guard.reason)[d.lang],
          },
        };
      }

      const merged = mergeRoomsAcrossWall(fp, target.id, {
        shelterRoomId: d.electric?.shelterRoomId,
        market: d.market,
      });
      if (!merged.ok || !merged.floorplan) {
        return {
          ok: false,
          summary: merged.blocked ? "Blocked by structural guard" : "merge failed",
          data: {
            blocked: Boolean(merged.blocked),
            error: merged.errorI18n?.[d.lang] ?? merged.error ?? "Could not merge rooms across this wall.",
          },
        };
      }

      const nextImported = toManualImportedFloorplan(merged.floorplan);
      d.importedFloorplan = nextImported;
      d.floorplanId = nextImported.id;
      d.floorplanRevision = (d.floorplanRevision ?? 0) + 1;
      delete d.awaitingFloorplan;

      // Reconcile existing placements into merged room polygons
      const nextPlacements: Placement[] = [];
      for (const p of d.placements) {
        const containingRoom =
          nextImported.rooms.find((r) => pointInPolygon({ x: p.x, z: p.z }, r.polygon)) ??
          nextImported.rooms.find((r) => r.id === p.roomId);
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

      // Record red dashed demolition takeoff entry for budget, rubble haulage & construction sheets
      const curReno = d.renovation ?? emptyRenovationSettings();
      const demoRecord = {
        id: `demo-${Date.now().toString(36).slice(-4)}${curReno.walls.length + 1}`,
        roomId: target.roomIds[0],
        label: target.label[d.lang],
        p1: target.a,
        p2: target.b,
        thicknessMm: target.thicknessMm,
        heightM: d.electric?.ceilingH ?? 2.6,
        kind: "demolish" as const,
        isLoadBearing: false,
        material: "brick" as const,
      };
      d.renovation = mergeRenovationSettings(curReno, { walls: [...curReno.walls, demoRecord] }, nextImported);
      const bom = buildRenovationBom(d.renovation, nextImported, d.market, d.electric?.shelterRoomId);
      const rep = report(d);

      return {
        ok: true,
        summary: `Demolished ${target.label[d.lang]} (${nextImported.rooms.length} rooms remaining)`,
        artifact: chatArtifact(d, "renovation", target.roomIds[0]),
        data: {
          demolished_wall_id: target.id,
          demolished_label: target.label[d.lang],
          merged_room_ids: target.roomIds,
          remaining_room_count: nextImported.rooms.length,
          impact: merged.impact,
          demolition_takeoff: {
            demolish_area_m2: bom.demolition.demolishAreaM2,
            rubble_bags: bom.demolition.rubbleBags,
            haulage_trips: bom.demolition.haulageTrips,
            range_local: [bom.demolition.lowLocal, bom.demolition.highLocal],
            currency: bom.currency,
          },
          total_budget_local: rep.budget.totalLocal,
        },
      };
    }
    case "search_catalog": {
      const cats = Array.isArray(args.categories) ? (args.categories as unknown[]).filter((c): c is string => typeof c === "string") : [];
      if (str("category")) cats.push(str("category")!);
      const q = { style: str("style"), maxWidth: num("max_width_m"), maxPriceCny: num("max_price_cny"), minSeats: num("min_seats"), minPairs: num("min_pairs"), minSeatH: num("min_seat_height_m"), arms: args.arms === true || undefined };
      const items = cats.length ? [...new Set(cats)].flatMap((category) => searchCatalog({ ...q, category })) : searchCatalog(q);
      return {
        ok: true,
        summary: `${items.length} items`,
        data: items.map((x) => ({
          item_id: x.id, category: x.category, name: x.name.en, styles: x.styles, size: fmtDims([x.w, x.d, x.h], units), price_cny: x.priceCny, origin: x.city, lead_days: x.leadDays,
          electric: x.electric ? x.electric.voltages.join("/") : undefined, seats: x.seats, seats_extended: x.seatsMax, shoe_pairs: x.pairs,
          seat_height: x.seatH ? fmtLen(x.seatH, units) : undefined, arms: x.arms, sleeps: x.shape === "bed" ? (x.infant ? "1 baby" : bedSleeps(x)) : undefined,
        })),
      };
    }
    case "place_item":
    case "move_item": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Ask for a floor plan before placing furniture." } };
      const isMove = name === "move_item";
      const existing = isMove ? d.placements.find((p) => p.uid === str("uid")) : undefined;
      if (isMove && !existing) return { ok: false, summary: "no such item", data: { error: "unknown uid" } };
      const itemId = existing?.itemId ?? str("item_id")!;
      const roomId = str("room_id") ?? existing?.roomId ?? "";
      if (existing && outOfScope(existing.roomId)) return scopeError(existing.roomId);
      if (outOfScope(roomId)) return scopeError(roomId);
      if (!findItem(itemId)) {
        // 模型编了个 id：给出同前缀的真实 id，下一步就能改对
        const pre = (itemId ?? "").split("-")[0];
        const similar = CATALOG.filter((x) => x.id.startsWith(pre)).map((x) => x.id).slice(0, 8);
        return { ok: false, summary: `unknown item ${itemId}`, data: { error: "unknown item_id — use an item_id exactly as returned by search_catalog", similar_ids: similar } };
      }
      const target = resolveTargetLevelForTool(
        d,
        fp,
        args.level_index !== undefined ? args.level_index : existing?.levelIndex,
        args.floor_label,
        roomId,
      );
      if (!target.ok) return { ok: false, summary: "unknown floor level", data: { error: target.error } };
      const { levelIndex, levelFp } = target;
      const uid = existing?.uid ?? newUid(d);
      const others = d.placements.filter((p) => p.uid !== uid);
      const isMulti = Boolean(d.levels?.enabled || args.level_index !== undefined || args.floor_label !== undefined || existing?.levelIndex !== undefined);
      const placeOpts = {
        ...(d.cabinets?.items?.length ? { cabinets: d.cabinets } : {}),
        ...(isMulti ? { levels: d.levels, levelIndex, blockedPolygons: getBlockedFloorPolygonsForLevel(d.levels, levelIndex) } : {}),
      };
      let p: Placement | null;
      {
        p = autoPlace(levelFp, others, uid, itemId, roomId, str("near_uid"), str("facing_uid"), Object.keys(placeOpts).length ? placeOpts : undefined);
        // 挨着某件家具放不下时，退一步在同一个房间里另找位置（床头柜除外：只能在床头两侧）
        let note: string | undefined;
        if (!p && (str("near_uid") || str("facing_uid")) && findItem(itemId)!.shape !== "nightstand") {
          p = autoPlace(levelFp, others, uid, itemId, roomId, undefined, undefined, Object.keys(placeOpts).length ? placeOpts : undefined);
          if (p) note = "Could not fit next to / facing the requested item, so the engine placed it elsewhere in the same room.";
        }
        if (p && note) {
          d.placements = [...others, p];
          return { ok: true, summary: `${findItem(itemId)!.name.en}`, data: { ...brief(p, d), note } };
        }
        if (!p) return { ok: false, summary: "no space", data: { error: "No valid position in this room (too big, or blocked by other furniture/doors/stairwell/void). Try a smaller item or remove something." } };
      }
      d.placements = [...others, p];
      return { ok: true, summary: `${findItem(itemId)!.name.en}`, data: brief(p, d) };
    }
    case "place_items": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Ask for a floor plan before placing furniture." } };
      if (!Array.isArray(args.items) || !args.items.length) return { ok: false, summary: "no items", data: { error: "Pass a non-empty items array." } };
      const refs = new Map<string, string>();
      const resolveRef = (v: unknown) => {
        if (typeof v !== "string" || !v) return undefined;
        return v.startsWith("$") ? refs.get(v.slice(1)) : v;
      };
      const placed: ReturnType<typeof brief>[] = [];
      const failed: { item_id: string; room_id: string; error: string }[] = [];
      let budget = 20;
      for (const raw of args.items as Record<string, unknown>[]) {
        if (budget <= 0) break;
        const itemId = typeof raw?.item_id === "string" ? raw.item_id : "";
        const roomId = typeof raw?.room_id === "string" ? raw.room_id : "";
        const qty = Math.min(8, Math.max(1, Math.round(typeof raw?.qty === "number" ? raw.qty : 1)));
        const ref = typeof raw?.ref === "string" && raw.ref.trim() ? raw.ref.trim() : undefined;
        if (outOfScope(roomId)) {
          failed.push({ item_id: itemId, room_id: roomId, error: scopeError(roomId).data.error });
          continue;
        }
        const it = findItem(itemId);
        if (!it) {
          failed.push({ item_id: itemId, room_id: roomId, error: "unknown item_id" });
          continue;
        }
        const rawLvlIdx = raw?.level_index !== undefined ? raw.level_index : args.level_index;
        const rawLvlLabel = raw?.floor_label !== undefined ? raw.floor_label : args.floor_label;
        const target = resolveTargetLevelForTool(d, fp, rawLvlIdx, rawLvlLabel, roomId);
        if (!target.ok) {
          failed.push({ item_id: itemId, room_id: roomId, error: target.error });
          continue;
        }
        const { levelIndex, levelFp } = target;
        const isMulti = Boolean(d.levels?.enabled || rawLvlIdx !== undefined || rawLvlLabel !== undefined);
        const nearUid = resolveRef(raw?.near_uid);
        const facingUid = resolveRef(raw?.facing_uid);
        const placeOpts = {
          ...(d.cabinets?.items?.length ? { cabinets: d.cabinets } : {}),
          ...(isMulti ? { levels: d.levels, levelIndex, blockedPolygons: getBlockedFloorPolygonsForLevel(d.levels, levelIndex) } : {}),
        };
        const optArg = Object.keys(placeOpts).length ? placeOpts : undefined;
        for (let k = 0; k < qty && budget > 0; k++, budget--) {
          const uid = newUid(d);
          let p = autoPlace(levelFp, d.placements, uid, itemId, roomId, nearUid, facingUid, optArg);
          if (!p && (nearUid || facingUid) && it.shape !== "nightstand") p = autoPlace(levelFp, d.placements, uid, itemId, roomId, undefined, undefined, optArg);
          if (!p) {
            failed.push({ item_id: itemId, room_id: roomId, error: "no space" });
            break;
          }
          d.placements = [...d.placements, p];
          if (ref && k === 0) refs.set(ref, p.uid);
          placed.push(brief(p, d));
        }
      }
      const catMap = new Map(CATALOG.map((it) => [it.id, it]));
      const newlyPlaced = d.placements.slice(Math.max(0, d.placements.length - placed.length));
      const layoutRationale = summarizeLayoutRationale({
        placements: newlyPlaced,
        catalog: catMap,
        floorplan: fp,
        market: d.market,
        lang: d.lang,
        maxLines: 5,
      });
      return {
        ok: placed.length > 0,
        summary: `${placed.length} placed${failed.length ? ` · ${failed.length} skipped` : ""}`,
        data: { placed, failed, layout_rationale: layoutRationale },
      };
    }
    case "auto_furnish": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Ask for a floor plan before auto-furnishing." } };
      const reqRoomId = str("room_id");
      const target = resolveTargetLevelForTool(d, fp, args.level_index, args.floor_label, reqRoomId);
      if (!target.ok) return { ok: false, summary: "unknown floor level", data: { error: target.error } };
      const { levelIndex, floorCode, levelFp } = target;
      const blockedPolygons = getBlockedFloorPolygonsForLevel(d.levels, levelIndex);

      const targetRooms = reqRoomId
        ? levelFp.rooms.filter((r) => r.id === reqRoomId)
        : levelFp.rooms.filter((r) => !scope || scope.includes(r.id));
      if (reqRoomId && !targetRooms.length) {
        return { ok: false, summary: "unknown room", data: { error: `Unknown room_id ${reqRoomId} on ${floorCode}.` } };
      }
      if (reqRoomId && outOfScope(reqRoomId)) return scopeError(reqRoomId);

      if (args.clear_existing === true) {
        const clearIds = new Set(targetRooms.map((r) => r.id));
        d.placements = d.placements.filter((p) => !((p.levelIndex ?? 0) === levelIndex && clearIds.has(p.roomId)));
      }

      const isJp = d.market === "JP" || d.levels?.buildingType === "ikkodate";
      const isUs = d.market === "US";
      const placed: ReturnType<typeof brief>[] = [];
      const optArg = {
        ...(d.cabinets?.items?.length ? { cabinets: d.cabinets } : {}),
        levels: d.levels,
        levelIndex,
        blockedPolygons,
        checkDoorSwing: true,
      };
      const tryPlace = (itemId: string, roomId: string, nearUid?: string, facingUid?: string): Placement | null => {
        const p = autoPlace(levelFp, d.placements, newUid(d), itemId, roomId, nearUid, facingUid, optArg);
        if (p) {
          d.placements = [...d.placements, p];
          placed.push(brief(p, d));
        }
        return p;
      };

      const tryPlaceWithFallback = (
        primaryId: string,
        fallbackId: string | undefined,
        roomId: string,
        nearUid?: string,
        facingUid?: string,
      ): Placement | null => {
        return (
          tryPlace(primaryId, roomId, nearUid, facingUid) ??
          (fallbackId ? tryPlace(fallbackId, roomId, nearUid, facingUid) : null)
        );
      };

      const hasSeparateDining = levelFp.rooms.some((r) => r.kind === "dining");

      for (const room of targetRooms) {
        if (["void", "stairwell", "garage", "courtyard", "laundry"].includes(room.kind)) {
          continue;
        }
        if (room.kind === "living") {
          const sofa = tryPlace(isUs ? "SOF-ND-3" : "SOF-JP-3", room.id);
          const hasCustomTvWall = (d.cabinets?.items ?? []).some(
            (c) => c.kind === "tv_wall" && c.roomId === room.id && (c.levelIndex ?? 0) === levelIndex,
          );
          if (sofa) {
            tryPlace("RUG-WOOL-2x3", room.id, sofa.uid);
            tryPlace("TBL-COF-OAK", room.id, sofa.uid);
            const tv = hasCustomTvWall ? null : tryPlace("CAB-TV-OAK", room.id, undefined, sofa.uid);
            tryPlace(isJp ? "LMP-FLR-WASHI" : "LMP-FLR-PAPER", room.id, sofa.uid);
            tryPlace("PLT-OLIVE-150", room.id, tv?.uid ?? sofa.uid);
          }
          if (!hasSeparateDining && room.area >= 18) {
            const tbl = tryPlace("TBL-DIN-4", room.id);
            if (tbl) {
              for (let i = 0; i < 4; i++) tryPlace("CHR-DIN-WD", room.id, tbl.uid);
            }
          }
        } else if (room.kind === "dining") {
          const tbl = tryPlace(room.area >= 12 ? "TBL-DIN-4" : "TBL-DIN-PINE", room.id);
          if (tbl) {
            const cnt = room.area >= 12 ? 4 : 2;
            for (let i = 0; i < cnt; i++) tryPlace("CHR-DIN-WD", room.id, tbl.uid);
          }
        } else if (room.kind === "bedroom") {
          const bedChain =
            room.area >= 14
              ? ["BED-Q-OAK", "BED-Q-PINE", "BED-D-MT", "BED-S-90"]
              : room.area >= 11
                ? ["BED-Q-PINE", "BED-D-MT", "BED-S-90"]
                : ["BED-S-90"];
          let bed: Placement | null = null;
          for (const bedId of bedChain) {
            bed = tryPlace(bedId, room.id);
            if (bed) break;
          }
          if (bed) {
            tryPlace("RUG-BED-12x18", room.id, bed.uid);
            tryPlace("NS-OAK", room.id, bed.uid);
            tryPlace("NS-OAK", room.id, bed.uid);
          }
          const hasCustomWardrobe = (d.cabinets?.items ?? []).some(
            (c) => c.kind === "wardrobe" && c.roomId === room.id && (c.levelIndex ?? 0) === levelIndex,
          );
          if (!hasCustomWardrobe) {
            tryPlaceWithFallback("WDR-2D-OAK", "WDR-NARROW", room.id);
          }
          if (room.area >= 10) {
            const desk = tryPlace("DSK-PINE", room.id);
            if (desk) tryPlace("CHR-OFF", room.id, desk.uid);
          }
        } else if (room.kind === "bathroom") {
          // Strict bounds-clamped bathroom wet-zone trio: frameless glass shower + floating LED vanity + one-piece ceramic toilet
          tryPlaceWithFallback("BTH-SHW-90", "BTH-SHW-80", room.id);
          tryPlaceWithFallback("BTH-VAN-80", "BTH-VAN-65", room.id);
          tryPlaceWithFallback("BTH-WC-01", "BTH-WC-SLIM", room.id);
        } else if (room.kind === "kitchen") {
          // Double-door matte fridge + kitchen workstation (or prep coffee bar when custom kitchen_base already exists)
          tryPlaceWithFallback("APP-FRIDGE-2D", "APP-FRIDGE-SLIM", room.id);
          const hasCustomKitchenBase = (d.cabinets?.items ?? []).some(
            (c) => c.kind === "kitchen_base" && c.roomId === room.id && (c.levelIndex ?? 0) === levelIndex,
          );
          if (hasCustomKitchenBase) {
            tryPlace("KIT-PREP-120", room.id);
          } else {
            tryPlaceWithFallback("KIT-COOK-160", "KIT-PREP-120", room.id);
          }
        } else if (room.kind === "balcony" || room.kind === "terrace") {
          const outTbl = tryPlace("OUT-TBL-RD", room.id);
          tryPlaceWithFallback("OUT-CHR-RAT", "OUT-CHR-FOLD", room.id, outTbl?.uid);
          tryPlace("OUT-PLT-BOX", room.id);
        } else if (room.kind === "washitsu") {
          const lowTbl = tryPlace("TBL-LOW-FOLD", room.id);
          if (lowTbl) {
            tryPlace("CUS-FLR", room.id, lowTbl.uid);
            tryPlace("CUS-FLR", room.id, lowTbl.uid);
          }
        } else if (room.kind === "study") {
          const desk = tryPlace(isUs ? "DSK-LIFT" : "DSK-OAK-12", room.id);
          if (desk) tryPlace("CHR-OFF", room.id, desk.uid);
          tryPlace("SHF-OAK-5", room.id);
          tryPlace("PLT-MONSTERA", room.id);
        } else if (room.kind === "basement") {
          const sofa = tryPlace("SOF-ND-3", room.id);
          if (sofa) {
            tryPlace("RUG-GRY-16", room.id, sofa.uid);
            tryPlace("TBL-COF-OAK", room.id, sofa.uid);
            tryPlace("CAB-TV-OAK", room.id, undefined, sofa.uid);
          }
        } else if (room.kind === "genkan") {
          tryPlaceWithFallback("SHO-BENCH", "SHO-SLIM", room.id);
        } else if (room.kind === "other" && /hall|entry|走廊|玄关/i.test(room.id + room.name.en + room.name["zh-Hans"])) {
          tryPlaceWithFallback("SHO-SLIM", "SHO-BENCH", room.id);
        }
      }

      const catMap = new Map(CATALOG.map((it) => [it.id, it]));
      const newlyPlaced = d.placements.slice(Math.max(0, d.placements.length - placed.length));
      const layoutRationale = summarizeLayoutRationale({
        placements: newlyPlaced,
        catalog: catMap,
        floorplan: levelFp,
        market: d.market,
        lang: d.lang,
        maxLines: 5,
      });
      return {
        ok: true,
        summary: `${floorCode}: ${placed.length} items placed`,
        artifact: chatArtifact(d, "design"),
        data: { level_index: levelIndex, floor_code: floorCode, placed_count: placed.length, placed, layout_rationale: layoutRationale },
      };
    }
    case "clear_room": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Add a floor plan first." } };
      const roomId = str("room_id") ?? "";
      if (!fp.rooms.some((r) => r.id === roomId)) return { ok: false, summary: "unknown room", data: { error: "Use a room_id from get_floorplan." } };
      if (outOfScope(roomId)) return scopeError(roomId);
      const before = d.placements.length;
      d.placements = d.placements.filter((p) => p.roomId !== roomId);
      const removed = before - d.placements.length;
      return { ok: true, summary: `${removed} removed`, data: { room_id: roomId, removed, remaining: d.placements.length } };
    }
    case "replace_item": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Add a floor plan first." } };
      const old = d.placements.find((p) => p.uid === str("uid"));
      const it = findItem(str("item_id") ?? "");
      if (!old || !it) return { ok: false, summary: "bad uid or item", data: { error: "unknown uid or item_id" } };
      if (outOfScope(old.roomId)) return scopeError(old.roomId);
      const others = d.placements.filter((p) => p.uid !== old.uid);
      const placeOpts = d.cabinets?.items?.length ? { cabinets: d.cabinets } : undefined;
      let p: Placement | null = { ...old, itemId: it.id };
      if (!validate(fp, others, p, placeOpts).ok) p = autoPlace(fp, others, old.uid, it.id, old.roomId, undefined, undefined, placeOpts);
      if (!p) return { ok: false, summary: "doesn't fit", data: { error: "The new item does not fit in that room." } };
      d.placements = [...others, p];
      return { ok: true, summary: it.name.en, data: brief(p, d) };
    }
    case "remove_item": {
      const target = d.placements.find((p) => p.uid === str("uid"));
      if (target && outOfScope(target.roomId)) return scopeError(target.roomId);
      const before = d.placements.length;
      d.placements = d.placements.filter((p) => p.uid !== str("uid"));
      return { ok: before !== d.placements.length, summary: "removed", data: { remaining: d.placements.length } };
    }
    case "set_market": {
      const m = findMarket(str("code") ?? "");
      if (!m) return { ok: false, summary: "unknown market", data: { error: "unknown market" } };
      d.market = m.code;
      return { ok: true, summary: m.name.en, data: m };
    }
    case "get_budget": {
      const { budget: b, compliance: c } = report(d);
      const cn = isCn(d.market);
      const rawTl = timelineSummary(buildTimeline(b, d.moveIn), cn ? "zh-Hans" : "en");
      const tlStr = cn ? rawTl.replace(/拼箱发货/g, "国内专线直发").replace(/ship LCL/gi, "dispatch via domestic line") : rawTl;
      return {
        ok: true,
        summary: cn
          ? `¥${Math.round(b.totalLocal).toLocaleString("en")}（国内工厂直采总价 · 含专线物流入户与上门安装）`
          : `${b.currency} ${b.totalLocal.toLocaleString("en")}`,
        data: {
          ...b,
          lines: undefined,
          items: b.lines.length,
          range_local: [b.lowLocal, b.highLocal],
          local_retail_range: [b.retailLowLocal, b.retailHighLocal],
          saving_vs_local_retail_pct: b.savingPct,
          compliance: c.map((x) => ({ level: x.level, kind: x.kind, message: cn ? x.message["zh-Hans"] : x.message.en })),
          household: householdBrief(d.household),
          timeline: tlStr,
          ...(b.levelBreakdown ? { level_breakdown: b.levelBreakdown, stair_cny: b.stairCny, stair_local: b.stairLocal } : {}),
          ...(!cn && b.containerRecommendation ? { container_recommendation: { mode: b.containerRecommendation.recommendedMode, label: b.containerRecommendation.recommendedLabel, total_cbm: b.containerRecommendation.totalCbm, saving_vs_lcl_pct: b.containerRecommendation.savingVsLclPct, summary: b.containerRecommendation.summary.en } } : {}),
          ...(cn ? { domestic_mode: true, pricing_label: "国内工厂直采总价（含专线物流入户与上门安装）", delivery_mode: "国内专线物流入户 + 上门安装" } : {}),
          ...(scope ? { selected_rooms: { rooms: scope, items: b.lines.filter((l) => scope.includes(d.placements.find((p) => p.uid === l.uid)?.roomId ?? "")).length, goods_local: Math.round(b.lines.filter((l) => scope.includes(d.placements.find((p) => p.uid === l.uid)?.roomId ?? "")).reduce((s, l) => s + l.cny, 0) * (findMarket(d.market)?.perCny ?? 1)) } } : {}),
          note: cn
            ? "目录参考价、国内专线物流入户费与上门安装费均为人民币 ¥ 示意估算；中国大陆国内直发无需跨境报关与税费。"
            : "Rates, freight, duty, tax and retail mark-ups are sample estimates. freightMode LCL = shared container, FCL = own container(s) (fcl20 × 20ft, fcl40 × 40ft HQ).",
        },
      };
    }
    case "set_household": {
      const keys = { people: "people", guests: "guests", floor_seating: "floorSeating", prayer_space: "prayerSpace", altar: "altar", shoes: "shoes", heavy_cooking: "heavyCooking", cats: "cats", dogs: "dogs" } as const;
      const input: Record<string, unknown> = Object.fromEntries(Object.entries(keys).filter(([k]) => args[k] !== undefined).map(([k, v]) => [v, args[k]]));
      if (Array.isArray(args.members)) {
        const rooms = new Set(d.awaitingFloorplan ? [] : designFloorplan(d).rooms.map((r) => r.id));
        input.members = (args.members as Record<string, unknown>[]).map((m, i) => ({
          id: `m${i + 1}`, age: m?.age, mobility: m?.mobility, helper: m?.helper,
          roomId: typeof m?.room_id === "string" && rooms.has(m.room_id) ? m.room_id : undefined,
        }));
      }
      if (!Object.keys(input).length) return { ok: false, summary: "nothing to save", data: { error: "Pass at least one field the user mentioned." } };
      d.household = mergeHousehold(d.household, input);
      const issues = report(d).compliance.filter((x) => x.kind === "household");
      return { ok: true, summary: householdBrief(d.household).slice(0, 80), data: { saved: d.household, checks: issues.map((x) => ({ level: x.level, message: x.message.en })), note: "Use search_catalog to fix the checks: min_seats / min_pairs; min_seat_height_m 0.45 with arms for older people (armchair, sofa, bed); categories bed (single beds), bunk_bed, crib, desk, wardrobe, floor_table, floor_cushion, altar_cabinet, shoe_cabinet." } };
    }
    case "set_move_in": {
      const date = str("date");
      if (!validDate(date)) return { ok: false, summary: "bad date", data: { error: "Use YYYY-MM-DD." } };
      d.moveIn = date;
      const tl = buildTimeline(report(d).budget, d.moveIn);
      return { ok: true, summary: date, data: { move_in: date, latest_rfq: tl.latestRfq, latest_deposit: tl.latestOrder, status: tl.status, summary: timelineSummary(tl, "en") } };
    }
    case "fit_budget": {
      const target = num("target_local");
      if (!target || target <= 0) return { ok: false, summary: "bad target", data: { error: "target_local must be a positive number in the local currency." } };
      const v = fitBudget(d, target, scope ?? undefined);
      return {
        ok: true,
        summary: `${v.currency} ${v.totalLocal.toLocaleString("en")}${v.reached ? "" : " (not reached)"}`,
        data: { target_local: target, current_total_local: report(d).budget.totalLocal, proposed_total_local: v.totalLocal, reached: v.reached, swaps: v.swaps.map((x) => `${findItem(x.from)?.name.en} → ${findItem(x.to)?.name.en}`), note: "Not applied yet. The user can apply it with 'Fit to budget' in the Compare plans panel." },
      };
    }
    case "pool_estimate": {
      const b = report(d).budget;
      const n = Math.min(8, Math.max(2, Math.round(num("households") ?? 3)));
      const p = poolEstimate(d.project ?? "", d.market, b.cbm, [], n);
      const m = findMarket(d.market)!;
      const loc = (cny: number) => Math.round(cny * m.perCny);
      const cn = isCn(d.market);
      if (cn) {
        return {
          ok: true,
          summary: `${p.households} 户同小区团购 · 预计省 ¥${loc(p.savingCny).toLocaleString("en")}`,
          data: {
            households: p.households,
            assumed: true,
            total_cbm: p.cbm,
            delivery_mode: p.mode === "LCL" ? "国内专线拼车" : "国内专车直达",
            my_share_local: loc(p.myShareCny),
            solo_local: loc(p.mySoloCny),
            saving_local: loc(p.savingCny),
            currency: m.currency,
            pricing_label: "同小区团购 · 工厂拼单享阶梯价与国内专线分摊",
            note: "右侧面板会自动汇总同一小区的团购邻居，按体积分摊佛山工厂专车物流与阶梯价。",
          },
        };
      }
      return { ok: true, summary: `${p.households} homes · save ${m.currency} ${loc(p.savingCny)}`, data: { households: p.households, assumed: true, total_cbm: p.cbm, mode: p.mode, fcl20: p.fcl20, fcl40: p.fcl40, my_share_local: loc(p.myShareCny), solo_local: loc(p.mySoloCny), saving_local: loc(p.savingCny), currency: m.currency, note: "The side panel shows real neighbours with the same project name; this tool assumes similar volumes." } };
    }
    case "estate_insights": {
      const estate = findEstate(d.estateId);
      if (!estate)
        return { ok: true, summary: "not in a listed estate", data: { in_estate: false, note: "This home is not linked to a listed estate. The user can pick one when adding a home (sample estates only for now).", listed: listEstates().filter((e) => e.market === d.market).map((e) => e.name.en) } };
      const ins = estateInsights(estate, await estateMembers(estate.id));
      const mine = ins.layouts.find((l) => l.floorplanId === d.floorplanId);
      const m = findMarket(estate.market)!;
      const loc = (cny: number) => Math.round(cny * m.perCny);
      return {
        ok: true,
        summary: `${estate.name.en}: ${ins.households} households`,
        data: {
          estate: estate.name.en, sample_estate: !!estate.sample, households: ins.households, with_plan: ins.withPlan, currency: m.currency,
          same_flat_type: mine ? { households: mine.households, median_landed_local: mine.medianLocal, popular_picks: mine.picks.map((p) => ({ item_id: p.itemId, name: findItem(p.itemId)?.name.en, chosen_by: `${p.count} of ${p.of}` })) } : null,
          pool: ins.pool ? { households: ins.pool.households, total_cbm: ins.pool.cbm, mode: ins.pool.mode, saving_per_household_local: loc(ins.pool.savingPerHouseholdCny), full_container_cheaper_from_cbm: ins.pool.fclFromCbm } : "needs 2+ households with a plan",
          ship_together: ins.groupDeadline,
          community_page: `/e/${estate.id}`,
          note: "Anonymous totals only — never guess who chose what.",
        },
      };
    }
    case "review_reno_quote": {
      const text = (str("text") ?? "").slice(0, 12000);
      if (!text.trim()) return { ok: false, summary: "no text", data: { error: "Ask the user to paste the quotation text." } };
      const quote = await parseRenoQuote(text);
      if (!quote.lines.length) return { ok: true, summary: "no priced lines", data: { found: false, note: "No lines with quantities or amounts. Ask the user to paste the itemised part." } };
      ctx.design.renoQuotes = [quote, ...(ctx.design.renoQuotes ?? [])].slice(0, 3);
      const r = reviewForDesign(ctx.design, quote);
      const cn = isCn(ctx.design.market);
      const fmtQty = (x: (typeof r.rows)[number]) =>
        x.unit === "m2" ? `${x.quoted} ㎡` : x.unit === "m" ? `${x.quoted} 延米` : x.unit === "sqft" ? `${x.quoted} sq ft` : x.unit === "ft" ? `${x.quoted} ft` : x.quoted;
      return {
        ok: true,
        summary: `${quote.lines.length} lines · ${r.issues.filter((i) => i.level !== "info").length} to check`,
        data: {
          currency: r.currency, lines_sum: r.sum, stated_total: r.statedTotal, compared_with_layout: r.plannedBasis,
          by_category: r.rows.map((x) => ({
            category: cn ? CAT_LABEL[x.cat]["zh-Hans"] : CAT_LABEL[x.cat].en,
            quoted: fmtQty(x),
            ...(x.capacity
              ? x.unit === "m2"
                ? { max_by_walls_m2: x.planned }
                : x.unit === "m"
                  ? { max_by_walls_m: x.planned }
                  : { max_by_walls_ft: x.planned }
              : { layout_needs: x.planned }),
            avg_unit: x.avgUnit,
            amount: x.amount,
          })),
          issues: r.issues.map((i) => ({ level: i.level, code: i.code, message: cn ? i.message["zh-Hans"] : i.message.en })),
          note: cn
            ? "单价区间为国内半包/全包示意基准；请将提示作为签约前向装修公司核实的问题，完整核对表可在预算避坑面板查看。"
            : "Unit-price ranges are samples. Present these as questions to ask the contractor, not accusations. The full table is in the Electrical panel.",
        },
      };
    }
    case "review_freight_quote": {
      if (isCn(ctx.design.market)) {
        return {
          ok: true,
          summary: "国内专线物流入户（无需跨境货代核价）",
          data: {
            domestic_mode: true,
            note: "当前房屋位于中国大陆，家具采用佛山工厂直发 + 国内专线物流入户与上门安装，不涉及跨境海运货代或集运仓账单。",
          },
        };
      }
      const text = (str("text") ?? "").slice(0, 12000);
      if (!text.trim()) return { ok: false, summary: "no text", data: { error: "Ask the user to paste the forwarder quote." } };
      const quote = await parseFreightQuote(text);
      if (!quote.lines.length && !quote.quotedCbm) return { ok: true, summary: "no priced lines", data: { found: false, note: "No priced lines or CBM numbers found." } };
      ctx.design.freightQuotes = [quote, ...(ctx.design.freightQuotes ?? [])].slice(0, 3);
      const planCbm = report(ctx.design).budget.cbm;
      const r = reviewFreightQuote(quote, planCbm, ctx.design.market);
      return {
        ok: true,
        summary: `${quote.quotedCbm ? `${quote.quotedCbm} m³ · ` : ""}${r.issues.filter((i) => i.level !== "info").length} to check`,
        data: {
          currency: r.currency,
          plan_cbm: r.planCbm,
          quoted_cbm: r.quotedCbm,
          cbm_diff_pct: r.cbmDiffPct,
          lines_sum: r.sum,
          stated_total: r.statedTotal,
          issues: r.issues.map((i) => ({ level: i.level, message: i.message.en })),
          cbm_followup_cn: r.cbmFollowupCN,
          note: "Present findings as clear questions to verify with the forwarder; the full check card is in the Order tab.",
        },
      };
    }
    case "find_similar": {
      const r = await findSimilar(d, { text: str("description") ?? "", priceLocal: num("local_price") });
      const cn = isCn(d.market);
      return {
        ok: true,
        summary: r.matches[0]?.item.name[cn ? "zh-Hans" : "en"] ?? "no match",
        data: {
          recognised: r.hint,
          matches: r.matches.map((x) => ({
            item_id: x.item.id,
            name: cn ? x.item.name["zh-Hans"] : x.item.name.en,
            origin: x.item.city,
            size_m: `${x.item.w}×${x.item.d}×${x.item.h}`,
            ...(cn ? { adds_to_domestic_total_cny: x.addedLocal } : { adds_to_landed_local: x.addedLocal }),
          })),
          currency: r.currency,
          saving_vs_seen_price_local: r.savingLocal,
          ...(cn ? { pricing_label: "国内工厂直采总价增量（含专线物流入户与上门安装）" } : {}),
        },
      };
    }
    case "match_set": {
      const r = await matchSet(d, str("cart_text") ?? "");
      const cn = isCn(d.market);
      return {
        ok: r.matched > 0,
        summary: `${r.matched}/${r.lines.length} lines matched`,
        data: {
          lines: r.lines.map((l) => ({
            title: l.title,
            qty: l.qty,
            local_price: l.priceLocal,
            match: l.match
              ? {
                  item_id: l.match.item.id,
                  name: cn ? l.match.item.name["zh-Hans"] : l.match.item.name.en,
                  ...(cn ? { adds_to_domestic_total_cny: l.match.addedLocal } : { adds_to_landed_local: l.match.addedLocal }),
                }
              : null,
          })),
          currency: r.currency,
          local_total: r.localTotal,
          ...(cn ? { domestic_total_cny: r.landedTotal, pricing_label: "国内工厂直采整套总价（含专线物流入户与上门安装）" } : { landed_total: r.landedTotal }),
          saving_local: r.savingLocal,
          saving_pct: r.savingPct,
          note: cn
            ? "价格为佛山工厂直采与国内专线入户示意估算。要将匹配款加入方案，请逐件调用 place_item。"
            : "Prices are sample data. To add the matched items, call place_item for each (qty times).",
        },
      };
    }
    case "zhihu_perspectives": {
      if (ctx.zhihuCalls >= 2) return { ok: true, summary: "limit", data: { found: false, note: "Zhihu lookup limit reached for this reply — skip it." } };
      ctx.zhihuCalls++;
      const q = str("query_zh") ?? "";
      const decision = str("decision") ?? q;
      const ps = await findPerspectives(q, decision);
      if (!ps.length) return { ok: true, summary: "no result", data: { found: false, note: "No verified quotes for this decision. Skip it." } };
      for (const p of ps) {
        const note = { query: q, quote: p.quote, author: p.source.author, ...(p.source.badge ? { badge: p.source.badge } : {}), ...(p.source.votes ? { votes: p.source.votes } : {}), url: p.source.url, verified: true, stance: p.stance, decision };
        d.notes = [...d.notes.filter((n) => n.quote !== note.quote), note];
      }
      return { ok: true, summary: ps.map((p) => `${p.stance} @${p.source.author}`).join(" · "), data: { decision, quotes: ps.map((p) => ({ stance: p.stance, quote_zh: p.quote, author: p.source.author, url: p.source.url })) } };
    }
    case "compare_plans": {
      const out = (["save", "premium"] as const).map((m) => {
        const v = makeVariant(d, m, scope ?? undefined);
        return { mode: m, total_local: v.totalLocal, currency: v.currency, swaps: v.swaps.map((s) => `${findItem(s.from)?.name.en} → ${findItem(s.to)?.name.en}`) };
      });
      const cur = report(d).budget.totalLocal;
      return { ok: true, summary: out.map((o) => `${o.mode} ${o.currency} ${o.total_local.toLocaleString("en")}`).join(" / "), data: { current_total_local: cur, variants: out, note: "The user can apply a variant from the side panel." } };
    }
    case "zhihu_experience": {
      if (ctx.zhihuCalls >= 2) return { ok: true, summary: "limit", data: { found: false, note: "Zhihu lookup limit reached for this reply — skip it." } };
      ctx.zhihuCalls++;
      const q = str("query_zh") ?? "";
      const ev = await findExperience(q, str("topic") ?? q);
      // 搜不到不是工具出错：正常返回「没有结果」，让模型换个说法或跳过
      if (!ev) return { ok: true, summary: "no result", data: { found: false, note: "No verified quote found for this wording. Try different Simplified Chinese keywords once, or skip." } };
      const note = { query: q, quote: ev.quote, author: ev.source.author, ...(ev.source.badge ? { badge: ev.source.badge } : {}), ...(ev.source.votes ? { votes: ev.source.votes } : {}), url: ev.source.url, verified: ev.verified };
      d.notes = [...d.notes.filter((n) => n.quote !== note.quote), note];
      return { ok: true, summary: `@${ev.source.author}`, data: { quote_zh: ev.quote, author: ev.source.author, url: ev.source.url, verified_verbatim: true } };
    }
    // Stage 2: deterministic indoor material calculators, underfloor heating + MEP BOM, and contract audit
    case "estimate_materials": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const reqCalcs = Array.isArray(args.calculators)
        ? (args.calculators as unknown[]).filter((c): c is CalculatorId => typeof c === "string" && CALCULATOR_IDS.includes(c as CalculatorId))
        : undefined;
      const reqRooms = Array.isArray(args.room_ids)
        ? (args.room_ids as unknown[]).filter((id): id is string => typeof id === "string" && fp.rooms.some((r) => r.id === id))
        : scope ?? undefined;
      const tier = (["economy", "mid", "premium"] as const).find((v) => v === args.tier) as RemodelTier | undefined;
      const tilePattern = (["straight", "diagonal", "herringbone"] as const).find((v) => v === args.tile_pattern) as FastTilePattern | undefined;
      const est = estimateWholeHomeMaterials({
        fp,
        market: d.market,
        units,
        ceilingH: d.electric?.ceilingH,
        roomIds: reqRooms,
        calculators: reqCalcs,
        tier,
        coats: num("coats"),
        tilePattern,
      });
      return {
        ok: true,
        summary: `${est.calculators.length} trades · ${est.currency} ${est.grandTotalLow.toLocaleString("en")}–${est.grandTotalHigh.toLocaleString("en")}`,
        data: {
          market: est.market,
          currency: est.currency,
          units: est.units,
          floorplan_metrics: {
            rooms: est.metrics.rooms.length,
            floor_area: fmtArea(est.metrics.totalFloorAreaM2, units),
            net_wall_area: fmtArea(est.metrics.totalNetWallAreaM2, units),
            openings_deducted: fmtArea(est.metrics.totalOpeningAreaM2, units),
            waterproof_area: fmtArea(est.metrics.totalWaterproofAreaM2, units),
          },
          calculators: est.calculators.map((c) => ({
            id: c.id,
            label: c.label.en,
            basis_area: c.basisAreaDisplay,
            quantities: c.quantities,
            cost_range: [c.costRange.low, c.costRange.high],
            materials: c.materials.map((m) => ({ code: m.code, label: m.label.en, qty: m.displayQty, range: [m.totalLow, m.totalHigh] })),
            explain: c.explain.map((e) => e.en),
          })),
          subtotal_range: [est.subtotalLow, est.subtotalHigh],
          markup_and_contingency: {
            range: [est.markup.costRange.low, est.markup.costRange.high],
            explain: est.markup.explain.map((e) => e.en),
          },
          grand_total_range: [est.grandTotalLow, est.grandTotalHigh],
          explain: est.explain.map((e) => e.en),
          note: "All quantities are computed deterministically from the floor plan geometry; cost ranges are sample local-market estimates.",
        },
      };
    }
    case "auto_heating": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const patchObj: Record<string, unknown> = {
        enabled: typeof args.enabled === "boolean" ? args.enabled : true,
      };
      if (str("system")) patchObj.system = str("system");
      if (str("pattern")) patchObj.pattern = str("pattern");
      if (num("spacing_mm") !== undefined) patchObj.spacingMm = num("spacing_mm");
      if (Array.isArray(args.room_ids)) patchObj.rooms = args.room_ids;

      const nextHeating = mergeHeatingSettings(d.electric?.heating, patchObj, fp);
      d.electric = mergeElectric(d.electric, { heating: nextHeating }, fp, d.market);

      const heat = heatingPlan({
        fp,
        market: d.market,
        settings: d.electric.heating,
        utilityPoints: d.utilityPoints,
        shelterRoomId: d.electric.shelterRoomId,
      });
      const includeBom = args.include_mep_bom !== false;
      const elec = includeBom
        ? electricalPlan({ fp, placements: d.placements, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market, lookup: findItem })
        : null;
      const plumb = includeBom
        ? plumbingPlan({ fp, utilityPoints: d.utilityPoints, settings: d.electric, market: d.market })
        : null;
      const bom = includeBom ? buildMepBom({ electrical: elec, plumbing: plumb, heating: heat, market: d.market, units }) : null;

      return {
        ok: true,
        summary: heat.enabled
          ? `${heat.totals.loopCount} loops · ${heat.totals.pipeLengthM} m · ${(heat.totals.totalHeatLoadW / 1000).toFixed(1)} kW`
          : "heating off · MEP BOM ready",
        data: {
          enabled: heat.enabled,
          recommended_for_market: heat.recommendedForMarket,
          climate_note: heat.climateNote.en,
          system: heat.system,
          pattern: heat.pattern,
          spacing_mm: heat.spacingMm,
          manifold: heat.manifold ? { room_id: heat.manifold.roomId, ports: heat.manifold.ports, reason: heat.manifold.reason.en } : null,
          loops: heat.loops.map((l) => ({
            id: l.id,
            room_id: l.roomId,
            room: l.roomName.en,
            heated_area: fmtArea(l.heatedAreaM2, units),
            spacing_mm: l.spacingMm,
            pipe_length_m: l.pipeLengthM,
            heat_load_w: l.heatLoadW,
            pressure_drop_kpa: l.pressureDropKpa,
            balanced: l.balanced,
          })),
          totals: heat.totals,
          issues: heat.issues.map((i) => ({ level: i.level, code: i.code, message: i.message.en })),
          explain: heat.explain.map((e) => e.en),
          mep_bom: bom
            ? {
                currency: bom.currency,
                subtotals: bom.subtotals,
                total_range: [bom.totalLow, bom.totalHigh],
                lines: bom.lines.map((l) => ({ trade: l.trade, code: l.code, label: l.label.en, qty: l.displayQty, range: [l.totalLow, l.totalHigh] })),
                explain: bom.explain.map((e) => e.en),
              }
            : null,
        },
        artifact: chatArtifact(d, "heating"),
      };
    }
    case "audit_contract": {
      const text = (str("text") ?? "").slice(0, 24000);
      if (!text.trim()) return { ok: false, summary: "no contract text", data: { error: "Ask the user to paste the contract clauses." } };
      const m = findMarket(d.market);
      const res = auditRenovationContract(text, {
        market: d.market,
        currency: m?.currency ?? "SGD",
        totalAmount: num("total_amount"),
      });
      return {
        ok: true,
        summary: `score ${res.score}/100 (${res.riskLevel} risk)`,
        data: {
          score: res.score,
          risk_level: res.riskLevel,
          summary: res.summary.en,
          extracted: res.extracted,
          checks: res.checks.map((c) => ({
            id: c.id,
            category: c.category,
            status: c.status,
            threshold: c.threshold,
            title: c.title.en,
            finding: c.finding.en,
            question: c.question.en,
          })),
          explain: res.explain.map((e) => e.en),
          note: "Deterministic clause-risk checklist — not formal legal advice. Present each risk with the concrete amendment to negotiate before signing.",
        },
      };
    }
    // Stage 4: deterministic 2D spatial usage-field & accessibility clearance kernel
    case "check_spatial_clearance": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const reqRooms = Array.isArray(args.room_ids)
        ? (args.room_ids as unknown[]).filter((id): id is string => typeof id === "string" && fp.rooms.some((r) => r.id === id))
        : scope ?? undefined;
      const reqClear = num("required_clearance_m");
      const spatial = analyzeFloorplanUsage(fp, d.placements, {
        cabinets: d.cabinets,
        household: d.household,
        units,
        roomIds: reqRooms,
        requiredClearanceM: reqClear,
        includeBathroomFixtures: args.include_bathroom_fixtures !== false,
      });
      return {
        ok: true,
        summary: spatial.passed
          ? `passed · min ${spatial.minCorridorClearanceM !== null ? fmtLen(spatial.minCorridorClearanceM, units) : fmtLen(spatial.requiredClearanceM, units)}`
          : `${spatial.doorSwingConflicts.length} door conflicts · ${spatial.unreachableTargets.length} blocked paths`,
        data: {
          passed: spatial.passed,
          accessibility_mode: spatial.accessibilityMode,
          required_clearance_m: spatial.requiredClearanceM,
          min_corridor_clearance_m: spatial.minCorridorClearanceM,
          angled_wall_rooms: spatial.angledWallRooms,
          door_swing_conflicts: spatial.doorSwingConflicts.map((c) => ({
            door_id: c.doorId,
            room_id: c.roomId,
            obstacle_id: c.obstacleId,
            source: c.obstacleSource,
            label: c.obstacleLabel.en,
            penetration_m: c.penetrationM,
            message: c.message.en,
          })),
          unreachable_targets: spatial.unreachableTargets.map((t) => ({
            room_id: t.roomId,
            target_id: t.targetId,
            kind: t.kind,
            label: t.label.en,
            bottleneck_width_m: t.bottleneckWidthM,
            required_width_m: t.requiredWidthM,
          })),
          rooms: spatial.rooms.map((r) => ({
            room_id: r.roomId,
            name: r.roomName.en,
            has_angled_walls: r.hasAngledWalls,
            required_clearance_m: r.requiredClearanceM,
            min_corridor_clearance_m: r.minCorridorClearanceM,
            max_open_diameter_m: r.maxOpenDiameterM,
            walkable_area_m2: r.walkableAreaM2,
            passed: r.passed,
            explain: r.explain.map((e) => e.en),
          })),
          explain: spatial.explain.map((e) => e.en),
        },
      };
    }
    case "audit_storage_and_kitchen_bath": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const chefHeightCm = typeof args.chef_height_cm === "number" && Number.isFinite(args.chef_height_cm)
        ? args.chef_height_cm
        : (d.cabinets?.kitchenChefHeightCm ?? 165);
      const storage = auditWholeHomeStorage({
        fp,
        cabinets: d.cabinets,
        placements: d.placements,
        household: d.household,
        profileOverrides: {
          ...(typeof args.adults === "number" ? { adults: args.adults } : {}),
          ...(typeof args.kids === "number" ? { kids: args.kids } : {}),
          ...(typeof args.shoe_pairs === "number" ? { shoePairs: args.shoe_pairs } : {}),
          ...(typeof args.bedding_sets === "number" ? { seasonalBeddingSets: args.bedding_sets } : {}),
          ...(typeof args.kids_toy_bins === "number" ? { kidsBooksToyBins: args.kids_toy_bins } : {}),
        },
      });
      const kb = auditKitchenBathLanding({
        fp,
        cabinets: d.cabinets,
        electric: d.electric,
        placements: d.placements,
        chefHeightCm,
        climateZone: d.climateZone,
      });
      return {
        ok: true,
        summary: `storage ${storage.totalEffectiveVolumeM3} m³ (${storage.storageRatioPct}% vs 12% target) · kitchen ${kb.ergonomics.prepSinkRecommendedCm}/${kb.ergonomics.hobRecommendedCm} cm · ${kb.score}/100`,
        data: {
          storage: {
            usable_area_m2: storage.usableAreaM2,
            effective_volume_m3: storage.totalEffectiveVolumeM3,
            required_volume_m3: storage.totalRequiredVolumeM3,
            storage_ratio_pct: storage.storageRatioPct,
            golden_target_pct: storage.goldenTargetPct,
            meets_golden_ratio: storage.meetsGoldenRatio,
            grade: storage.gradeLabel[d.lang],
            categories: storage.categories.map((c) => ({
              id: c.id,
              label: c.label[d.lang],
              current_m3: c.currentM3,
              required_m3: c.requiredM3,
              pct: c.pct,
              status: c.status,
              recommended_preset_id: c.recommendedPresetId,
            })),
          },
          kitchen_ergonomics: {
            chef_height_cm: kb.ergonomics.chefHeightCm,
            prep_sink_cm: kb.ergonomics.prepSinkRecommendedCm,
            prep_sink_range_cm: [kb.ergonomics.prepSinkMinCm, kb.ergonomics.prepSinkMaxCm],
            hob_cm: kb.ergonomics.hobRecommendedCm,
            step_diff_cm: kb.ergonomics.stepDiffCm,
            wall_cabinet_bottom_cm: kb.ergonomics.wallCabinetBottomCm,
            explanation: kb.ergonomics.explanation[d.lang],
          },
          kitchen_bath_audit: {
            score: kb.score,
            counts: kb.counts,
            checks: kb.checks.map((c) => ({
              id: c.id,
              space: c.space,
              room: c.roomName[d.lang],
              status: c.status,
              title: c.title[d.lang],
              summary: c.summary[d.lang],
              standard_ref: c.standardRef,
            })),
          },
        },
        artifact: chatArtifact(d, "cabinets"),
      };
    }
    case "audit_whole_home_child_safety_and_air": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const safety = auditWholeHomeChildSafety({
        fp,
        placements: d.placements,
        cabinets: d.cabinets,
        tiling: d.tiling,
        state: d.wholeHomeSafety,
      });
      const airSettings = d.airQuality?.records?.length ? d.airQuality : buildDemoAirQualitySettings(fp);
      const air = summarizeAirQuality(fp, airSettings);
      return {
        ok: true,
        summary: `child safety ${safety.score}/100 (${safety.ecoCheckedCount}/${safety.ecoTotalCount} eco) · air ${air.moveInReady ? "ready" : air.overallStatus} (max HCHO ${air.maxHchoMgM3 ?? "n/a"} mg/m³)`,
        data: {
          whole_home_child_safety: {
            score: safety.score,
            eco_material_score: safety.ecoMaterialScore,
            eco_checked: `${safety.ecoCheckedCount}/${safety.ecoTotalCount}`,
            grade: safety.gradeLabel[d.lang],
            counts: safety.counts,
            estimated_kit_cny: safety.totalEstimatedCny,
            checks: safety.checks.map((c) => ({
              id: c.id,
              room: c.roomName[d.lang],
              status: c.status,
              title: c.title[d.lang],
              summary: c.summary[d.lang],
              standard_ref: c.standardRef,
              item_count: c.itemCount,
            })),
          },
          air_quality: {
            standard: "GB/T 18883-2022 (HCHO <= 0.08, Kids <= 0.05; TVOC <= 0.60 mg/m³)",
            using_demo_sample: !d.airQuality?.records?.length,
            move_in_ready: air.moveInReady,
            overall_status: air.overallStatus,
            overall_label: air.overallLabel[d.lang],
            pass_rooms: air.passRooms,
            caution_rooms: air.cautionRooms,
            fail_rooms: air.failRooms,
            untested_rooms: air.untestedRooms,
            max_hcho_mg_m3: air.maxHchoMgM3,
            max_tvoc_mg_m3: air.maxTvocMgM3,
            estimated_extra_vent_days: air.estimatedExtraVentDays,
            rooms: air.rooms.map((r) => ({
              room_id: r.roomId,
              room: r.roomName[d.lang],
              status: r.status,
              hcho_mg_m3: r.latest?.hchoMgM3 ?? null,
              tvoc_mg_m3: r.latest?.tvocMgM3 ?? null,
              sealed_12h: r.latest?.sealed12h ?? null,
              date: r.latest?.date ?? null,
            })),
          },
        },
      };
    }
    case "configure_pet_friendly_home": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const cur = d.petHome ?? defaultPetHomeSettings({ household: d.household, kidsRoom: d.kidsRoom, placements: d.placements, fp });
      const rawPatch: Record<string, unknown> = {
        enabled: true,
        ...(args.pet_type !== undefined ? { petType: args.pet_type } : {}),
        ...(args.pet_count !== undefined ? { petCount: Number(args.pet_count) } : {}),
        ...(args.has_kids !== undefined ? { hasKids: Boolean(args.has_kids) } : {}),
        ...(args.cat_tree !== undefined ? { catTreeOrWallRun: Boolean(args.cat_tree) } : {}),
        ...(args.pet_dryer_or_purifier !== undefined ? { petDryerOrPurifier: Boolean(args.pet_dryer_or_purifier) } : {}),
        ...(args.paw_wash_station !== undefined ? { pawWashStation: Boolean(args.paw_wash_station) } : {}),
        litterBox: {
          ...cur.litterBox,
          ...(args.litter_enabled !== undefined ? { enabled: Boolean(args.litter_enabled) } : {}),
          ...(args.litter_powered !== undefined ? { powered: Boolean(args.litter_powered) } : {}),
          ...(args.litter_location !== undefined ? { location: args.litter_location } : {}),
        },
        waterFountain: {
          ...cur.waterFountain,
          ...(args.water_enabled !== undefined ? { enabled: Boolean(args.water_enabled) } : {}),
          ...(args.water_powered !== undefined ? { powered: Boolean(args.water_powered) } : {}),
        },
        autoFeeder: {
          ...cur.autoFeeder,
          ...(args.feeder_enabled !== undefined ? { enabled: Boolean(args.feeder_enabled) } : {}),
          ...(args.feeder_powered !== undefined ? { powered: Boolean(args.feeder_powered) } : {}),
        },
      };
      const nextSettings = mergePetHomeSettings(cur, rawPatch, { household: d.household, kidsRoom: d.kidsRoom, placements: d.placements, fp });
      const laid = applyPetFriendlyLayout({
        fp,
        placements: d.placements,
        settings: nextSettings,
        cabinets: d.cabinets,
        levels: d.levels,
        kidsRoom: d.kidsRoom,
        levelIndex: d.levels?.activeLevelIndex ?? 0,
      });
      d.petHome = { ...nextSettings, enabled: true };
      d.placements = laid.placements;
      const elec = electricalPlan({
        fp,
        placements: d.placements,
        utilityPoints: d.utilityPoints,
        settings: d.electric,
        market: d.market,
        lookup: findItem,
        levels: d.levels,
        cabinets: d.cabinets,
        petHome: d.petHome,
      });
      const petSockets = elec.points.filter(
        (p) => p.device === "pet_litter_socket" || p.device === "pet_feed_socket" || p.device === "pet_dryer_socket",
      );
      const audit = auditPetFriendlyHome({
        fp,
        placements: d.placements,
        settings: d.petHome,
        electrical: elec,
        finishes: d.finishes,
        cabinets: d.cabinets,
        kidsRoom: d.kidsRoom,
        household: d.household,
      });
      return {
        ok: laid.ok,
        summary: `pet home (${d.petHome.petType}×${d.petHome.petCount}) · ${laid.placed.length} placed · ${petSockets.length} pet MEP outlet(s) · score ${audit.score}/100`,
        data: {
          settings: d.petHome,
          placed: laid.placed.map((p) => ({
            uid: p.uid,
            itemId: p.itemId,
            roomId: p.roomId,
            name: findItem(p.itemId)?.name[d.lang] ?? p.itemId,
          })),
          litter_to_feed_distance_m: laid.litterToFeedDistanceM,
          pet_mep_outlets: petSockets.map((pt) => ({
            id: pt.id,
            device: pt.device,
            label: DEVICE_LABEL[pt.device][d.lang],
            room: pt.roomName?.[d.lang] ?? pt.roomId,
            height_mm: Math.round(pt.h * 1000),
            note: pt.reason[d.lang],
          })),
          audit_score: audit.score,
          audit_checks: audit.checks.map((c) => ({
            id: c.id,
            status: c.status,
            title: c.title[d.lang],
            summary: c.summary[d.lang],
          })),
        },
        artifact: chatArtifact(d, "design"),
      };
    }
    case "audit_pet_friendly_home": {
      if (!fp) return { ok: false, summary: "needs a floor plan", data: { error: "Upload a floor plan first." } };
      const settings = d.petHome ?? defaultPetHomeSettings({ household: d.household, kidsRoom: d.kidsRoom, placements: d.placements, fp });
      const elec = electricalPlan({
        fp,
        placements: d.placements,
        utilityPoints: d.utilityPoints,
        settings: d.electric,
        market: d.market,
        lookup: findItem,
        levels: d.levels,
        cabinets: d.cabinets,
        petHome: settings,
      });
      const audit = auditPetFriendlyHome({
        fp,
        placements: d.placements,
        settings,
        electrical: elec,
        finishes: d.finishes,
        cabinets: d.cabinets,
        kidsRoom: d.kidsRoom,
        household: d.household,
      });
      return {
        ok: true,
        summary: `pet audit ${audit.score}/100 · sep ${audit.litterToFeedDistanceM ?? "n/a"}m · ${audit.poweredPetSocketCount} pet outlet(s)`,
        data: {
          score: audit.score,
          grade: audit.gradeLabel[d.lang],
          counts: audit.counts,
          litter_to_feed_distance_m: audit.litterToFeedDistanceM,
          has_powered_devices: audit.hasPoweredDevices,
          powered_pet_socket_count: audit.poweredPetSocketCount,
          recommended_litter_boxes: audit.recommendedLitterBoxes,
          checks: audit.checks.map((c) => ({
            id: c.id,
            room: c.roomName[d.lang],
            status: c.status,
            title: c.title[d.lang],
            summary: c.summary[d.lang],
            detail: c.detail[d.lang],
            focus3D: c.focus3D,
          })),
        },
      };
    }
  }
  return { ok: false, summary: "unknown tool", data: { error: `unknown tool ${name}` } };
}

export { CATALOG };
