// Stage 7: Kujiale-Standard 6-Sheet Construction Drawing Pack (Multi-Page PDF via pdf-lib + Layered ASCII DXF).
// 100% clean-room native TypeScript, zero WASM/GPL dependencies, works identically in Node and browser.
// Sheets:
//   01/06 A-01 Original Dimensions & Room Areas (原始尺寸图)
//   02/06 A-02 Furniture & Circulation Layout (平面布置图)
//   03/06 A-03 Floor Tiling & Material Spec Plan (地面铺贴图)
//   04/06 A-04 Ceiling & Lighting Layout Plan (天花吊顶及灯位图)
//   05/06 A-05 Electrical, Plumbing & Heating MEP Plan (水电暖通点位图)
//   06/06 A-06 Custom Cabinet & Key Wall Elevations (定制柜与立面图)

import { LineCapStyle, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { buildCabinetBom } from "../cabinet";
import { BOARD_MATERIAL_LABEL, CABINET_KIND_LABEL, DOOR_STYLE_LABEL, HARDWARE_TIER_LABEL } from "../cabinet/presets";
import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import { ceilingWallPlan } from "../ceilingWall"; // Stage 5 synergy
import type { CeilingWallPlan, CeilingWallSettings } from "../ceilingWall/types"; // Stage 5 synergy
import { findItem } from "../catalog";
import { CLASS_COLOUR, tr, type CircuitClass } from "../electric/labels";
import { electricalPlan, type ElectricalPlan } from "../electric/plan";
import { roomInterior } from "../geometry";
import { heatingPlan, sampleSmoothHeatingPath2D } from "../heating";
import type { HeatingPlan } from "../heating/types";
import { computeStairGeometry, filterCabinetsForLevel, filterPlacementsForLevel, resolveLevelFloorplan } from "../levels";
import type { FloorLevel, LevelsSettings } from "../levels/types";
import { detectMepCrossings } from "../mep/crossings";
import { resolveMepStandard } from "../mep/standards";
import { buildMepBom } from "../mepBom";
import { plumbingPlan, type PlumbingPlan } from "../plumbing/plan";
import { toPdfSafeText } from "../takeoff/markedPdf";
import { CEILING_STYLE_LABEL, LIGHTING_MOOD_LABEL } from "../themes/presets";
import type { ThemeMetadata } from "../themes/types";
import { tilingPlan } from "../tiling";
import { fmtTileSize } from "../tiling/presets";
import type { TilingPlan, TilingSettings } from "../tiling/types";
import { evaluateDemolition } from "../renovation/demolition"; // Stage 11
import type { RenovationSettings } from "../renovation/types"; // Stage 11
import { buildAllRoomElevations, emitRoomElevationsToDxf, type RoomWallElevation } from "../elevations"; // Item #170
import type { OpeningsSettings } from "../openings/types"; // Item #170
import type { SurfaceFinishesState } from "../surfaceBrush"; // Item #170
import type { CatalogItem, Design, Finishes, Floorplan, I18n, Lang, Placement, Pt, Room, Units, WallClue } from "../types";
import { fmtArea, fmtDims, fmtRoomLen, unitsOf } from "../units";
import { computeDimensionChains, computeQuantities } from "./dimensions";
import { computeWallMitres, fromFloorplan, openingWorldEndpoints, type Plan2DModel } from "./walls";

export type SheetId =
  | "dimensions"
  | "layout"
  | "tiling"
  | "ceiling_lighting"
  | "mep"
  | "cabinets_elevations";

export type SheetMeta = {
  index: number; // 1..6
  sheetNo: string; // "01/06".."06/06"
  code: string; // "A-01".."A-06"
  id: SheetId;
  title: I18n;
  pdfTitle: string; // WinAnsi-safe architectural sheet title
};

export const CONSTRUCTION_SHEETS: SheetMeta[] = [
  {
    index: 1,
    sheetNo: "01/06",
    code: "A-01",
    id: "dimensions",
    title: tr("Original Dimensions & Room Areas", "01 原始尺寸图", "01 原始尺寸圖", "01 現況寸法・面積図"),
    pdfTitle: "SHEET 01/06 - ORIGINAL DIMENSIONS & ROOM AREAS",
  },
  {
    index: 2,
    sheetNo: "02/06",
    code: "A-02",
    id: "layout",
    title: tr("Furniture & Circulation Layout", "02 平面布置图", "02 平面佈置圖", "02 家具レイアウト図"),
    pdfTitle: "SHEET 02/06 - FURNITURE & CIRCULATION LAYOUT",
  },
  {
    index: 3,
    sheetNo: "03/06",
    code: "A-03",
    id: "tiling",
    title: tr("Floor Tiling & Material Spec Plan", "03 地面铺贴图", "03 地面鋪貼圖", "03 床タイル割付・仕様図"),
    pdfTitle: "SHEET 03/06 - FLOOR TILING & MATERIAL SPEC PLAN",
  },
  {
    index: 4,
    sheetNo: "04/06",
    code: "A-04",
    id: "ceiling_lighting",
    title: tr("Ceiling & Lighting Layout Plan", "04 天花吊顶及灯位图", "04 天花假天花及燈位圖", "04 天井伏・照明配置図"),
    pdfTitle: "SHEET 04/06 - CEILING & LIGHTING LAYOUT PLAN",
  },
  {
    index: 5,
    sheetNo: "05/06",
    code: "A-05",
    id: "mep",
    title: tr("Electrical, Plumbing & Heating MEP Plan", "05 水电暖通点位图", "05 水電暖通點位圖", "05 電気・給排水・床暖房設備図"),
    pdfTitle: "SHEET 05/06 - ELECTRICAL, PLUMBING & HEATING MEP PLAN",
  },
  {
    index: 6,
    sheetNo: "06/06",
    code: "A-06",
    id: "cabinets_elevations",
    title: tr("Custom Cabinet & Key Wall Elevations", "06 定制柜与立面图", "06 訂造櫃與立面圖", "06 造作収納・主要立面図"),
    pdfTitle: "SHEET 06/06 - CUSTOM CABINET & KEY WALL ELEVATIONS",
  },
];

export type SheetPackInput = {
  fp: Floorplan & { wallClues?: WallClue[]; levels?: LevelsSettings };
  /** Privacy-safe project display name (never pass designId in share mode). */
  projectName?: string;
  market?: string;
  lang?: Lang;
  units?: Units;
  pageSize?: "A4" | "A3";
  dxfUnit?: "mm" | "m";
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings;
  ceilingWall?: CeilingWallSettings; // Stage 5 synergy
  openings?: OpeningsSettings; // Item #170: 4-way elevation openings & mullions
  surfaceFinishes?: SurfaceFinishesState; // Item #170: single-wall material codes on elevations
  finishes?: Finishes;
  /** Item #170: When true, append dedicated per-room A/B/C/D 4-way wall elevation pages to the PDF pack. */
  includeRoomElevationPages?: boolean;
  renovation?: RenovationSettings; // Stage 11: Red/Blue demolition & structural overlay on Sheet 01
  levels?: LevelsSettings; // Villa Stage B-2: Multi-floor per-level sheets + 2D stair & void overlays
  themeMeta?: ThemeMetadata;
  electrical?: ElectricalPlan;
  plumbing?: PlumbingPlan;
  heating?: HeatingPlan | null;
  electricSettings?: Design["electric"];
  utilityPoints?: Design["utilityPoints"];
  ceilingH?: number;
  northDeg?: number;
  createdAt?: number;
};

export type SheetPackSummary = {
  projectName: string;
  sheetCount: number;
  isMultiFloor?: boolean;
  levelCount?: number;
  totalAreaM2: number;
  roomCount: number;
  furnitureCount: number;
  tileSpecCount: number;
  lightingFixtureCount: number;
  mepPointCount: number;
  cabinetCount: number;
  sheets: Array<SheetMeta & { itemCount: number; levelIndex?: number; floorCode?: string }>;
};

const ROOM_FILL: Record<Room["kind"], [number, number, number]> = {
  living: [0.975, 0.96, 0.925],
  dining: [0.97, 0.955, 0.92],
  bedroom: [0.945, 0.96, 0.985],
  washitsu: [0.94, 0.96, 0.91],
  study: [0.945, 0.955, 0.98],
  kitchen: [0.985, 0.945, 0.915],
  bathroom: [0.915, 0.965, 0.97],
  laundry: [0.92, 0.96, 0.975],
  balcony: [0.935, 0.975, 0.935],
  terrace: [0.93, 0.97, 0.925],
  courtyard: [0.91, 0.97, 0.91],
  basement: [0.935, 0.94, 0.95],
  garage: [0.925, 0.93, 0.94],
  genkan: [0.955, 0.945, 0.93],
  stairwell: [0.94, 0.94, 0.94],
  void: [0.96, 0.975, 0.99],
  other: [0.96, 0.96, 0.95],
};

const KIND_ASCII: Record<Room["kind"], string> = {
  living: "Living",
  dining: "Dining",
  bedroom: "Bedroom",
  washitsu: "Washitsu",
  study: "Study",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  laundry: "Laundry",
  balcony: "Balcony",
  terrace: "Terrace",
  courtyard: "Courtyard",
  basement: "Basement",
  garage: "Garage",
  genkan: "Genkan",
  stairwell: "Stairwell",
  void: "Void",
  other: "Room",
};

const CEIL_DEVICES = new Set(["light", "fan", "mirror", "curtain", "ap"]);

type ResolvedPackContext = {
  fp: Floorplan & { wallClues?: WallClue[] };
  projectName: string;
  market: string;
  lang: Lang;
  units: Units;
  ceilingH: number;
  northDeg: number;
  createdAt: number;
  model: Plan2DModel;
  placements: Placement[];
  lookup: (id: string) => CatalogItem | undefined;
  tiling: TilingPlan;
  electrical: ElectricalPlan;
  plumbing: PlumbingPlan;
  heating: HeatingPlan | null;
  electricSettings?: Design["electric"];
  utilityPoints?: Design["utilityPoints"];
  cabinets?: CabinetSettings;
  ceilingWall?: CeilingWallSettings;
  ceilingPlan: CeilingWallPlan | null;
  openings?: OpeningsSettings;
  surfaceFinishes?: SurfaceFinishesState;
  finishes?: Finishes;
  renovation?: RenovationSettings; // Stage 11
  levels?: LevelsSettings; // Villa Stage B-2
  themeMeta?: ThemeMetadata;
};

function packFloorCode(levelIndex: number): string {
  return levelIndex < 0 ? `B${Math.abs(levelIndex)}` : `${levelIndex + 1}F`;
}

function getSortedMultiLevels(levels?: LevelsSettings): FloorLevel[] {
  if (!levels?.enabled || levels.levels.length <= 1) return [];
  return [...levels.levels].sort((a, b) => a.levelIndex - b.levelIndex);
}

function resolveContext(input: SheetPackInput): ResolvedPackContext {
  const effectiveLevels = input.levels ?? input.fp.levels;
  const market = (input.market ?? input.fp.market ?? "SG").toUpperCase();
  const lang = input.lang ?? "en";
  const units = input.units ?? unitsOf({ market });
  const ceilingH = input.ceilingH ?? input.ceilingWall?.ceilingHeightM ?? input.electricSettings?.ceilingH ?? 2.6;
  const placements = input.placements ?? [];
  const lookup = input.lookup ?? findItem;
  const model = fromFloorplan(input.fp, { includeInferredWindows: true });

  const electrical =
    input.electrical ??
    electricalPlan({
      fp: input.fp,
      placements,
      utilityPoints: input.utilityPoints,
      settings: input.electricSettings,
      market,
      lookup,
      levels: effectiveLevels,
    });

  const plumbing =
    input.plumbing ??
    plumbingPlan({
      fp: input.fp,
      utilityPoints: input.utilityPoints,
      settings: input.electricSettings,
      market,
      levels: effectiveLevels,
    });

  const heating =
    input.heating !== undefined
      ? input.heating
      : input.electricSettings?.heating?.enabled
        ? heatingPlan({
            fp: input.fp,
            market,
            settings: input.electricSettings.heating,
            utilityPoints: input.utilityPoints,
            shelterRoomId: input.electricSettings.shelterRoomId,
            placements,
            cabinets: input.cabinets,
            lookup,
          })
        : null;

  const tiling = tilingPlan({
    fp: input.fp,
    settings: input.tiling,
    placements,
    lookup,
    elecPlan: electrical,
    plumbPlan: plumbing,
    ceilingH,
  });

  const ceilingPlan = input.ceilingWall
    ? ceilingWallPlan({ fp: input.fp, settings: input.ceilingWall, ceilingH, elecPlan: electrical })
    : null;

  const projectName = toPdfSafeText(
    input.projectName ?? input.fp.name.en ?? input.fp.name[lang] ?? "Kanshan Home Project",
    "Kanshan Home Project",
  );

  return {
    fp: input.fp,
    projectName,
    market,
    lang,
    units,
    ceilingH,
    northDeg: input.northDeg ?? 0,
    createdAt: input.createdAt ?? Date.now(),
    model,
    placements,
    lookup,
    tiling,
    electrical,
    plumbing,
    heating,
    electricSettings: input.electricSettings,
    utilityPoints: input.utilityPoints,
    cabinets: input.cabinets,
    ceilingWall: input.ceilingWall,
    ceilingPlan,
    openings: input.openings,
    surfaceFinishes: input.surfaceFinishes,
    finishes: input.finishes,
    renovation: input.renovation, // Stage 11
    levels: effectiveLevels,
    themeMeta: input.themeMeta,
  };
}

/** Build structured metadata summary for all construction sheets (6 sheets for flat apartments, dynamically expanded per floor for multi-story villas). */
export function buildSheetPackSummary(input: SheetPackInput): SheetPackSummary {
  const ctx = resolveContext(input);
  const multiLevels = getSortedMultiLevels(ctx.levels);
  const qty = computeQuantities(ctx.model);
  const lightCount = ctx.electrical.points.filter((p) => CEIL_DEVICES.has(p.device)).length;
  const mepCount =
    ctx.electrical.points.length +
    ctx.plumbing.fixtures.length +
    (ctx.heating?.enabled ? ctx.heating.loops.length : 0);
  const cabCount = ctx.cabinets?.items?.length ?? 0;

  if (!multiLevels.length) {
    const counts: Record<SheetId, number> = {
      dimensions: qty.rooms.length,
      layout: ctx.placements.length,
      tiling: ctx.tiling.bom.lines.length,
      ceiling_lighting: lightCount,
      mep: mepCount,
      cabinets_elevations: cabCount || Math.min(2, qty.rooms.length),
    };

    return {
      projectName: ctx.projectName,
      sheetCount: 6,
      totalAreaM2: qty.totalAreaM2,
      roomCount: qty.rooms.length,
      furnitureCount: ctx.placements.length,
      tileSpecCount: ctx.tiling.bom.lines.length,
      lightingFixtureCount: lightCount,
      mepPointCount: mepCount,
      cabinetCount: cabCount,
      sheets: CONSTRUCTION_SHEETS.map((s) => ({ ...s, itemCount: counts[s.id] })),
    };
  }

  // Multi-story villa: expand Sheet 01 (Dimensions), Sheet 02 (Layout), and Sheet 05 (MEP) into per-floor sheets
  const totalSheets = multiLevels.length * 3 + 3;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const sheets: Array<SheetMeta & { itemCount: number; levelIndex?: number; floorCode?: string }> = [];
  let seq = 1;
  let totalAreaM2 = 0;
  let totalRoomCount = 0;

  for (const lvl of multiLevels) {
    const code = packFloorCode(lvl.levelIndex);
    const lvlFp = resolveLevelFloorplan(ctx.fp, ctx.levels, lvl.levelIndex);
    const lvlArea = Math.round(lvlFp.rooms.filter((r) => r.kind !== "void").reduce((s, r) => s + r.area, 0) * 10) / 10;
    totalAreaM2 += lvlArea;
    totalRoomCount += lvlFp.rooms.length;
    const sheetNo = `${pad2(seq)}/${pad2(totalSheets)}`;
    sheets.push({
      index: seq,
      sheetNo,
      code: `A-01-${code}`,
      id: "dimensions",
      title: tr(
        `${code} Original Dimensions & Stairs/Voids`,
        `${code} 原始尺寸与楼梯挑空图`,
        `${code} 原始尺寸與樓梯挑空圖`,
        `${code} 現況寸法・階段・吹抜図`,
      ),
      pdfTitle: `SHEET ${sheetNo} - ${code} DIMENSIONS, STAIRS & VOIDS`,
      itemCount: lvlFp.rooms.length,
      levelIndex: lvl.levelIndex,
      floorCode: code,
    });
    seq++;
  }

  for (const lvl of multiLevels) {
    const code = packFloorCode(lvl.levelIndex);
    const lvlItems = filterPlacementsForLevel(ctx.placements, lvl.levelIndex).length;
    const sheetNo = `${pad2(seq)}/${pad2(totalSheets)}`;
    sheets.push({
      index: seq,
      sheetNo,
      code: `A-02-${code}`,
      id: "layout",
      title: tr(
        `${code} Furniture & Circulation Layout`,
        `${code} 平面布置图`,
        `${code} 平面佈置圖`,
        `${code} 家具レイアウト図`,
      ),
      pdfTitle: `SHEET ${sheetNo} - ${code} FURNITURE & CIRCULATION LAYOUT`,
      itemCount: lvlItems,
      levelIndex: lvl.levelIndex,
      floorCode: code,
    });
    seq++;
  }

  const fixedCounts: Record<SheetId, number> = {
    dimensions: totalRoomCount,
    layout: ctx.placements.length,
    tiling: ctx.tiling.bom.lines.length,
    ceiling_lighting: lightCount,
    mep: mepCount,
    cabinets_elevations: cabCount || Math.min(2, totalRoomCount),
  };

  for (const baseSheet of CONSTRUCTION_SHEETS.slice(2)) {
    if (baseSheet.id === "mep") {
      for (const lvl of multiLevels) {
        const code = packFloorCode(lvl.levelIndex);
        const sheetNo = `${pad2(seq)}/${pad2(totalSheets)}`;
        sheets.push({
          index: seq,
          sheetNo,
          code: `A-05-${code}`,
          id: "mep",
          title: tr(
            `${code} Electrical, Plumbing & Heating MEP Plan`,
            `${code} 水电暖通点位图`,
            `${code} 水電暖通點位圖`,
            `${code} 電気・給排水・床暖房設備図`,
          ),
          pdfTitle: `SHEET ${sheetNo} - ${code} ELECTRICAL, PLUMBING & HEATING MEP PLAN`,
          itemCount: mepCount,
          levelIndex: lvl.levelIndex,
          floorCode: code,
        });
        seq++;
      }
      continue;
    }
    const sheetNo = `${pad2(seq)}/${pad2(totalSheets)}`;
    sheets.push({
      ...baseSheet,
      index: seq,
      sheetNo,
      pdfTitle: baseSheet.pdfTitle.replace(/SHEET \d+\/\d+/, `SHEET ${sheetNo}`),
      itemCount: fixedCounts[baseSheet.id],
    });
    seq++;
  }

  return {
    projectName: ctx.projectName,
    sheetCount: totalSheets,
    isMultiFloor: true,
    levelCount: multiLevels.length,
    totalAreaM2: Math.round(totalAreaM2 * 10) / 10,
    roomCount: totalRoomCount,
    furnitureCount: ctx.placements.length,
    tileSpecCount: ctx.tiling.bom.lines.length,
    lightingFixtureCount: lightCount,
    mepPointCount: mepCount,
    cabinetCount: cabCount,
    sheets,
  };
}

// ---------- Shared Geometry & PDF Helpers ----------

function pdfRoomName(room: Pick<Room, "id" | "name" | "kind">, lang: Lang): string {
  const preferred = toPdfSafeText(room.name[lang] ?? "");
  if (preferred) return preferred;
  const english = toPdfSafeText(room.name.en ?? "");
  if (english) return english;
  return `${KIND_ASCII[room.kind]} (${room.id})`;
}

function drawPolygonPath(
  page: PDFPage,
  pts: Array<{ x: number; y: number }>,
  opts: { fill?: ReturnType<typeof rgb>; stroke?: ReturnType<typeof rgb>; strokeWidth?: number; opacity?: number },
): void {
  if (pts.length < 3) return;
  const h = page.getHeight();
  const svgParts = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${(h - p.y).toFixed(2)}`);
  svgParts.push("Z");
  page.drawSvgPath(svgParts.join(" "), {
    x: 0,
    y: h,
    color: opts.fill,
    borderColor: opts.stroke,
    borderWidth: opts.strokeWidth ?? 0,
    opacity: opts.opacity ?? 1,
  });
}

function drawCenteredText(
  page: PDFPage,
  font: PDFFont,
  text: string,
  cx: number,
  cy: number,
  size: number,
  color: ReturnType<typeof rgb>,
): void {
  const safe = toPdfSafeText(text);
  if (!safe) return;
  const w = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: cx - w / 2, y: cy - size / 3, size, font, color });
}

function furnitureBox(p: Placement, item: CatalogItem): Pt[] {
  const rad = (p.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = item.w / 2;
  const hd = item.d / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => ({
    x: p.x + lx * cos - lz * sin,
    z: p.z + lx * sin + lz * cos,
  }));
}

function cabinetFootprint(spec: CabinetSpec): Pt[] | null {
  if (!spec.worldPos) return null;
  const rad = (spec.worldPos.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = spec.widthMm / 2000;
  const hd = spec.depthMm / 2000;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => ({
    x: spec.worldPos!.x + lx * cos - lz * sin,
    z: spec.worldPos!.z + lx * sin + lz * cos,
  }));
}

/** Inset a room polygon slightly toward its interior center for reflected ceiling soffit outlines. */
function insetPolygon(poly: Pt[], insetM: number): Pt[] {
  const c = roomInterior(poly);
  return poly.map((p) => {
    const dx = c.x - p.x;
    const dz = c.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const step = Math.min(insetM, d * 0.35);
    return { x: p.x + (dx / d) * step, z: p.z + (dz / d) * step };
  });
}

type ViewportTransform = {
  vpX: number;
  vpY: number;
  vpW: number;
  vpH: number;
  ptPerM: number;
  worldW: number;
  toPdf: (p: Pt) => { x: number; y: number };
};

function createViewportTransform(
  fp: Floorplan,
  vpX: number,
  vpY: number,
  vpW: number,
  vpH: number,
  padM = 1.35,
): ViewportTransform {
  const worldMinX = fp.bounds.minX - padM;
  const worldMaxX = fp.bounds.maxX + padM;
  const worldMinZ = fp.bounds.minZ - padM;
  const worldMaxZ = fp.bounds.maxZ + padM;
  const worldW = Math.max(1, worldMaxX - worldMinX);
  const worldD = Math.max(1, worldMaxZ - worldMinZ);
  const ptPerM = Math.min((vpW - 22) / worldW, (vpH - 36) / worldD);
  const offsetX = vpX + (vpW - worldW * ptPerM) / 2;
  const offsetY = vpY + 18 + (vpH - 26 - worldD * ptPerM) / 2;
  return {
    vpX,
    vpY,
    vpW,
    vpH,
    ptPerM,
    worldW,
    toPdf: (p: Pt) => ({
      x: offsetX + (p.x - worldMinX) * ptPerM,
      y: offsetY + (worldMaxZ - p.z) * ptPerM,
    }),
  };
}

// ---------- Unified Architectural Sheet Frame (Title Block + North Arrow + Scale Bar + Legend) ----------

const COLORS = {
  ink: rgb(0.16, 0.18, 0.16),
  muted: rgb(0.44, 0.44, 0.42),
  line: rgb(0.82, 0.81, 0.78),
  accent: rgb(0.16, 0.42, 0.31),
  warn: rgb(0.82, 0.42, 0.14),
  blue: rgb(0.14, 0.38, 0.68),
  teal: rgb(0.08, 0.48, 0.40),
  violet: rgb(0.46, 0.25, 0.72),
  heat: rgb(0.86, 0.32, 0.10),
  gold: rgb(0.72, 0.53, 0.12),
};

function drawNorthArrow(page: PDFPage, font: PDFFont, bold: PDFFont, cx: number, cy: number, radius: number, northDeg: number): void {
  page.drawCircle({ x: cx, y: cy, size: radius, borderColor: COLORS.ink, borderWidth: 0.8, color: rgb(1, 1, 1) });
  // northDeg is clockwise from up (+Y in PDF)
  const rad = ((90 - northDeg) * Math.PI) / 180;
  const tipX = cx + Math.cos(rad) * (radius - 2);
  const tipY = cy + Math.sin(rad) * (radius - 2);
  const tailX = cx - Math.cos(rad) * (radius * 0.65);
  const tailY = cy - Math.sin(rad) * (radius * 0.65);
  const leftRad = rad + (140 * Math.PI) / 180;
  const rightRad = rad - (140 * Math.PI) / 180;
  const lx = cx + Math.cos(leftRad) * (radius * 0.58);
  const ly = cy + Math.sin(leftRad) * (radius * 0.58);
  const rx = cx + Math.cos(rightRad) * (radius * 0.58);
  const ry = cy + Math.sin(rightRad) * (radius * 0.58);
  drawPolygonPath(page, [{ x: tipX, y: tipY }, { x: lx, y: ly }, { x: cx, y: cy }], { fill: COLORS.ink });
  drawPolygonPath(page, [{ x: tipX, y: tipY }, { x: cx, y: cy }, { x: rx, y: ry }], { fill: rgb(0.95, 0.95, 0.95), stroke: COLORS.ink, strokeWidth: 0.5 });
  page.drawLine({ start: { x: cx, y: cy }, end: { x: tailX, y: tailY }, thickness: 0.6, color: COLORS.muted });
  const nx = cx + Math.cos(rad) * (radius + 6.5);
  const ny = cy + Math.sin(rad) * (radius + 6.5);
  drawCenteredText(page, bold, "N", nx, ny, 7, COLORS.ink);
  if (northDeg !== 0) {
    drawCenteredText(page, font, `${Math.round(northDeg)} deg`, cx, cy - radius - 7, 5.5, COLORS.muted);
  }
}

function drawScaleBar(page: PDFPage, font: PDFFont, vp: ViewportTransform, units: Units): void {
  const barMetres = vp.worldW > 12 ? 2 : 1;
  const barPt = barMetres * vp.ptPerM;
  const barX = vp.vpX + 12;
  const barY = vp.vpY + 10;
  page.drawRectangle({ x: barX, y: barY, width: barPt / 2, height: 3.5, color: COLORS.ink });
  page.drawRectangle({ x: barX + barPt / 2, y: barY, width: barPt / 2, height: 3.5, borderColor: COLORS.ink, borderWidth: 0.6, color: rgb(1, 1, 1) });
  page.drawText("0", { x: barX - 2, y: barY + 5.5, size: 6.2, font, color: COLORS.muted });
  page.drawText(toPdfSafeText(fmtRoomLen(barMetres, units)), { x: barX + barPt - 10, y: barY + 5.5, size: 6.2, font, color: COLORS.muted });
  const printRatio = Math.max(10, Math.round((1 / (vp.ptPerM / (72 / 0.0254))) / 5) * 5);
  page.drawText(`SCALE ~ 1:${printRatio}`, { x: barX + barPt + 12, y: barY + 0.5, size: 6.5, font, color: COLORS.muted });
  // Compact sales-office architectural wall legend next to scale bar
  const legX = barX + barPt + 84;
  page.drawRectangle({ x: legX, y: barY, width: 10, height: 3.8, color: rgb(0.06, 0.09, 0.16) });
  page.drawText("Load-bearing", { x: legX + 13, y: barY + 0.5, size: 5.8, font, color: COLORS.ink });
  page.drawRectangle({ x: legX + 64, y: barY, width: 10, height: 3.8, color: rgb(1, 1, 1), borderColor: rgb(0.18, 0.22, 0.28), borderWidth: 0.7 });
  page.drawText("Partition", { x: legX + 77, y: barY + 0.5, size: 5.8, font, color: COLORS.ink });
}

function drawBasePlan(
  page: PDFPage,
  ctx: ResolvedPackContext,
  vp: ViewportTransform,
  opts: { fillRooms?: boolean; highlightStructural?: boolean; fadeWalls?: boolean } = {},
): void {
  const mitres = computeWallMitres(ctx.model);
  const wallById = new Map(ctx.model.walls.map((w) => [w.id, w]));

  // Rooms
  for (const room of ctx.model.rooms) {
    const [r, g, b] = ROOM_FILL[room.kind] ?? ROOM_FILL.other;
    drawPolygonPath(page, room.polygon.map(vp.toPdf), {
      fill: opts.fillRooms ? rgb(r, g, b) : rgb(0.995, 0.992, 0.985),
      stroke: COLORS.line,
      strokeWidth: 0.4,
    });
  }

  // Sales-office architectural wall rendering:
  // - Load-bearing / exterior / structural walls: solid charcoal-black fill (#0F172A)
  // - Non-load-bearing interior partition walls: crisp hollow double-line (white core + dark outline)
  for (const mitre of mitres) {
    const wall = wallById.get(mitre.wallId);
    const isLoadBearing = wall?.role === "structural" || wall?.role === "exterior";
    drawPolygonPath(page, mitre.outline.map(vp.toPdf), {
      fill: isLoadBearing
        ? opts.fadeWalls
          ? rgb(0.32, 0.36, 0.42)
          : rgb(0.06, 0.09, 0.16)
        : rgb(1, 1, 1),
      stroke: isLoadBearing
        ? opts.fadeWalls
          ? rgb(0.25, 0.28, 0.34)
          : rgb(0.06, 0.09, 0.16)
        : opts.fadeWalls
          ? rgb(0.45, 0.48, 0.52)
          : rgb(0.18, 0.22, 0.28),
      strokeWidth: isLoadBearing ? 0.5 : 0.65,
    });
  }

  // Subtle crimson accent on special structural clues (shelter / counterweight) when highlighting structural
  if (opts.highlightStructural) {
    for (const clue of ctx.model.wallClues ?? ctx.fp.wallClues ?? []) {
      if (clue.reason !== "shelter" && clue.reason !== "counterweight") continue;
      page.drawLine({
        start: vp.toPdf(clue.a),
        end: vp.toPdf(clue.b),
        thickness: 1.6,
        color: rgb(0.86, 0.15, 0.15),
        lineCap: LineCapStyle.Round,
      });
    }
  }

  // Doors & Windows
  for (const op of ctx.model.openings) {
    const geom = openingWorldEndpoints(op, ctx.model);
    if (!geom) continue;
    const pa = vp.toPdf(geom.a);
    const pb = vp.toPdf(geom.b);
    if (op.kind === "door") {
      page.drawLine({ start: pa, end: pb, thickness: Math.max(2.6, 0.22 * vp.ptPerM), color: rgb(1, 1, 1) });
      const swing = op.swingDir ?? 1;
      const leafEnd: Pt = { x: geom.a.x + geom.nx * swing * op.width, z: geom.a.z + geom.nz * swing * op.width };
      page.drawLine({ start: pa, end: vp.toPdf(leafEnd), thickness: 0.9, color: COLORS.accent });
      let prev = pb;
      for (let s = 1; s <= 6; s++) {
        const theta = (s / 6) * (Math.PI / 2);
        const arcPt: Pt = {
          x: geom.a.x + (geom.ux * Math.cos(theta) + geom.nx * swing * Math.sin(theta)) * op.width,
          z: geom.a.z + (geom.uz * Math.cos(theta) + geom.nz * swing * Math.sin(theta)) * op.width,
        };
        const cur = vp.toPdf(arcPt);
        page.drawLine({ start: prev, end: cur, thickness: 0.55, color: COLORS.accent, dashArray: [2, 2] });
        prev = cur;
      }
    } else {
      page.drawLine({ start: pa, end: pb, thickness: Math.max(2.2, 0.16 * vp.ptPerM), color: rgb(0.95, 0.98, 1) });
      page.drawLine({ start: pa, end: pb, thickness: 1, color: COLORS.blue });
    }
  }
}

function drawRoomTags(page: PDFPage, ctx: ResolvedPackContext, vp: ViewportTransform, font: PDFFont, bold: PDFFont, showArea = true): void {
  for (const room of ctx.model.rooms) {
    const c = vp.toPdf(roomInterior(room.polygon));
    drawCenteredText(page, bold, pdfRoomName(room, ctx.lang), c.x, c.y + (showArea ? 3.5 : 0), 7.2, COLORS.ink);
    if (showArea) {
      drawCenteredText(page, font, fmtArea(room.area, ctx.units), c.x, c.y - 5.5, 6.4, COLORS.muted);
    }
  }
}

function drawLegendBox(
  page: PDFPage,
  font: PDFFont,
  bold: PDFFont,
  x: number,
  y: number,
  w: number,
  items: Array<{ label: string; color: ReturnType<typeof rgb>; dashed?: boolean; circle?: boolean }>,
): void {
  const rowH = 11.5;
  const h = 18 + items.length * rowH;
  page.drawRectangle({
    x,
    y,
    width: w,
    height: h,
    color: rgb(0.98, 0.975, 0.96),
    borderColor: COLORS.line,
    borderWidth: 0.7,
  });
  page.drawText("LEGEND", { x: x + 6, y: y + h - 12, size: 7.2, font: bold, color: COLORS.accent });
  let cy = y + h - 23;
  for (const it of items) {
    if (it.circle) {
      page.drawCircle({ x: x + 12, y: cy + 2.5, size: 3.2, color: it.color });
    } else {
      page.drawLine({
        start: { x: x + 6, y: cy + 2.5 },
        end: { x: x + 19, y: cy + 2.5 },
        thickness: 2,
        color: it.color,
        dashArray: it.dashed ? [3, 2] : undefined,
      });
    }
    page.drawText(toPdfSafeText(it.label).slice(0, 34), { x: x + 24, y: cy, size: 6.8, font, color: COLORS.ink });
    cy -= rowH;
  }
}

function setupSheetFrame(
  doc: PDFDocument,
  meta: SheetMeta,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
) {
  const [pageW, pageH] = pageSize === "A3" ? [1190.55, 841.89] : [841.89, 595.28];
  const page = doc.addPage([pageW, pageH]);
  const margin = 22;
  const headerH = 42;
  const sidebarW = pageSize === "A3" ? 285 : 220;

  // Outer architectural border
  page.drawRectangle({
    x: margin,
    y: margin,
    width: pageW - margin * 2,
    height: pageH - margin * 2,
    borderColor: COLORS.ink,
    borderWidth: 1.1,
    color: rgb(1, 1, 1),
  });

  // Top Title Block
  const headerY = pageH - margin - headerH;
  page.drawRectangle({
    x: margin,
    y: headerY,
    width: pageW - margin * 2,
    height: headerH,
    color: rgb(0.965, 0.955, 0.925),
    borderColor: COLORS.line,
    borderWidth: 0.8,
  });

  // Sheet Code Badge (left)
  page.drawRectangle({
    x: margin,
    y: headerY,
    width: 66,
    height: headerH,
    color: COLORS.accent,
  });
  drawCenteredText(page, bold, meta.code, margin + 33, headerY + 25, 11.5, rgb(1, 1, 1));
  drawCenteredText(page, font, meta.sheetNo, margin + 33, headerY + 11, 7.5, rgb(0.92, 0.96, 0.93));

  // Project + Sheet Title
  const dateStr = new Date(ctx.createdAt).toISOString().slice(0, 10);
  page.drawText(meta.pdfTitle, { x: margin + 76, y: headerY + 24, size: 11.5, font: bold, color: COLORS.ink });
  const sub = `${ctx.projectName}  |  Market: ${ctx.market} (${ctx.units})  |  Ceiling: ${ctx.ceilingH.toFixed(2)}m  |  ${dateStr}`;
  page.drawText(toPdfSafeText(sub).slice(0, 96), { x: margin + 76, y: headerY + 9, size: 7.8, font, color: COLORS.muted });

  // Brand mark (right)
  page.drawText("KANSHAN HOME", { x: pageW - margin - 92, y: headerY + 23, size: 9, font: bold, color: COLORS.accent });
  page.drawText("CONSTRUCTION PACK", { x: pageW - margin - 92, y: headerY + 11, size: 6.4, font, color: COLORS.muted });

  // Plan viewport rectangle
  const vpX = margin + 9;
  const vpY = margin + 12;
  const vpW = pageW - margin * 2 - sidebarW - 18;
  const vpH = headerY - margin - 20;
  page.drawRectangle({
    x: vpX,
    y: vpY,
    width: vpW,
    height: vpH,
    color: rgb(0.992, 0.988, 0.978),
    borderColor: COLORS.line,
    borderWidth: 0.7,
  });

  // Footer disclaimer
  page.drawText(
    "Kanshan Home 6-Sheet Construction Drawing Pack (Concept & Site Verification). Verify structural walls, beams & tolerances on site before fabrication.",
    { x: margin + 9, y: margin + 3, size: 6, font, color: COLORS.muted },
  );

  return {
    page,
    margin,
    headerY,
    sidebarW,
    sideX: vpX + vpW + 10,
    vpX,
    vpY,
    vpW,
    vpH,
  };
}

// ---------- Individual Sheet Renderers ----------

function drawStairsAndVoidsPdf(
  page: PDFPage,
  vp: ViewportTransform,
  levels: LevelsSettings | undefined,
  levelIndex: number,
  rooms: Room[],
  font: PDFFont,
  bold: PDFFont,
): { hasStair: boolean; hasVoid: boolean } {
  let hasStair = false;
  let hasVoid = false;

  // 1. 2D Architectural Staircase symbol (footprint, tread lines, diagonal cut-line, UP arrow + tread count)
  const lvl = levels?.enabled ? levels.levels.find((l) => l.levelIndex === levelIndex) : undefined;
  if (lvl?.stairSpec) {
    hasStair = true;
    const spec = lvl.stairSpec;
    const geo = computeStairGeometry(spec, { ceilingHeightM: lvl.ceilingHeightM });
    if (geo.footprintPolygon.length >= 3) {
      drawPolygonPath(page, geo.footprintPolygon.map(vp.toPdf), {
        fill: rgb(0.95, 0.93, 0.89),
        stroke: COLORS.warn,
        strokeWidth: 0.9,
      });
    }
    if (spec.kind === "spiral") {
      const c = vp.toPdf(spec.origin);
      const innerR = (spec.innerRadiusM ?? 0.12) * vp.ptPerM;
      const outerR = (spec.outerRadiusM ?? (spec.innerRadiusM ?? 0.12) + spec.widthM) * vp.ptPerM;
      page.drawCircle({ x: c.x, y: c.y, size: Math.max(2, innerR), color: COLORS.ink });
      page.drawCircle({ x: c.x, y: c.y, size: Math.max(4, outerR), borderColor: COLORS.warn, borderWidth: 0.9 });
      const treadCount = Math.max(6, geo.riserCount - 1);
      const sweepRad = ((spec.totalSweepDeg ?? 360) * Math.PI) / 180;
      const sign = spec.turnDirection === "left" ? -1 : 1;
      const baseRad = ((spec.rotationDeg || 0) * Math.PI) / 180;
      for (let i = 0; i < treadCount; i++) {
        const theta = baseRad + sign * (i / treadCount) * sweepRad;
        const pIn = vp.toPdf({
          x: spec.origin.x + Math.cos(theta) * (spec.innerRadiusM ?? 0.12),
          z: spec.origin.z + Math.sin(theta) * (spec.innerRadiusM ?? 0.12),
        });
        const pOut = vp.toPdf({
          x: spec.origin.x + Math.cos(theta) * (spec.outerRadiusM ?? (spec.innerRadiusM ?? 0.12) + spec.widthM),
          z: spec.origin.z + Math.sin(theta) * (spec.outerRadiusM ?? (spec.innerRadiusM ?? 0.12) + spec.widthM),
        });
        page.drawLine({ start: pIn, end: pOut, thickness: 0.55, color: COLORS.ink });
      }
      // Diagonal cut-line + UP label
      page.drawLine({
        start: { x: c.x - outerR * 0.75, y: c.y - outerR * 0.4 },
        end: { x: c.x + outerR * 0.75, y: c.y + outerR * 0.4 },
        thickness: 1.0,
        color: COLORS.warn,
      });
      drawCenteredText(page, bold, `UP ${geo.riserCount}R`, c.x, c.y + outerR + 6, 5.8, COLORS.warn);
    } else {
      const treads = geo.boxes.filter((b) => b.kind === "tread");
      for (const t of treads) {
        const latX = Math.cos(t.rotY);
        const latZ = -Math.sin(t.rotY);
        const hw = t.sx / 2;
        const a = vp.toPdf({ x: t.cx - latX * hw, z: t.cz - latZ * hw });
        const b = vp.toPdf({ x: t.cx + latX * hw, z: t.cz + latZ * hw });
        page.drawLine({ start: a, end: b, thickness: 0.55, color: COLORS.ink });
      }
      if (treads.length >= 2) {
        const first = treads[0];
        const midIdx = Math.min(treads.length - 1, Math.max(1, Math.floor(treads.length * 0.45)));
        const mid = treads[midIdx];
        const latX = Math.cos(mid.rotY);
        const latZ = -Math.sin(mid.rotY);
        const fwdX = Math.sin(mid.rotY);
        const fwdZ = Math.cos(mid.rotY);
        const hw = mid.sx / 2 + 0.06;
        // Diagonal cut-line across mid-flight
        page.drawLine({
          start: vp.toPdf({ x: mid.cx - latX * hw - fwdX * 0.12, z: mid.cz - latZ * hw - fwdZ * 0.12 }),
          end: vp.toPdf({ x: mid.cx + latX * hw + fwdX * 0.12, z: mid.cz + latZ * hw + fwdZ * 0.12 }),
          thickness: 1.05,
          color: COLORS.warn,
        });
        // UP travel arrow
        const pStart = vp.toPdf({ x: first.cx, z: first.cz });
        const pEnd = vp.toPdf({ x: mid.cx, z: mid.cz });
        page.drawLine({ start: pStart, end: pEnd, thickness: 1.0, color: COLORS.warn });
        const dx = pEnd.x - pStart.x;
        const dy = pEnd.y - pStart.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        page.drawLine({
          start: pEnd,
          end: { x: pEnd.x - ux * 5 - uy * 3, y: pEnd.y - uy * 5 + ux * 3 },
          thickness: 1.0,
          color: COLORS.warn,
        });
        page.drawLine({
          start: pEnd,
          end: { x: pEnd.x - ux * 5 + uy * 3, y: pEnd.y - uy * 5 - ux * 3 },
          thickness: 1.0,
          color: COLORS.warn,
        });
        drawCenteredText(page, bold, `UP (${geo.riserCount}R)`, pEnd.x, pEnd.y + 7, 5.6, COLORS.warn);
      }
    }
  }

  // 2. Double-Height Void cross-hatching ("X VOID / OPEN BELOW")
  const voidPolys: Array<{ label: string; poly: Pt[] }> = [];
  for (const v of levels?.voids ?? []) {
    if (v.polygon.length < 3) continue;
    const applies = levelIndex > v.fromLevelIndex && levelIndex <= v.toLevelIndex;
    if (applies) {
      voidPolys.push({
        label: v.kind === "atrium" ? "X VOID / ATRIUM" : "X STAIRWELL VOID",
        poly: v.polygon.map(([x, z]) => ({ x, z })),
      });
    }
  }
  for (const r of rooms) {
    if (r.kind === "void" && r.polygon.length >= 3) {
      const c = roomInterior(r.polygon);
      const dup = voidPolys.some((vpItem) => {
        const vc = roomInterior(vpItem.poly);
        return Math.hypot(vc.x - c.x, vc.z - c.z) < 0.5;
      });
      if (!dup) voidPolys.push({ label: "X VOID / ATRIUM", poly: r.polygon });
    }
  }

  for (const v of voidPolys) {
    hasVoid = true;
    const pdfPts = v.poly.map(vp.toPdf);
    drawPolygonPath(page, pdfPts, {
      fill: rgb(0.95, 0.97, 1.0),
      stroke: COLORS.blue,
      strokeWidth: 0.9,
      opacity: 0.72,
    });
    const xs = v.poly.map((p) => p.x);
    const zs = v.poly.map((p) => p.z);
    const pTL = vp.toPdf({ x: Math.min(...xs), z: Math.min(...zs) });
    const pTR = vp.toPdf({ x: Math.max(...xs), z: Math.min(...zs) });
    const pBR = vp.toPdf({ x: Math.max(...xs), z: Math.max(...zs) });
    const pBL = vp.toPdf({ x: Math.min(...xs), z: Math.max(...zs) });
    // Architectural diagonal cross-hatching
    page.drawLine({ start: pTL, end: pBR, thickness: 0.75, color: COLORS.blue, dashArray: [4, 2] });
    page.drawLine({ start: pTR, end: pBL, thickness: 0.75, color: COLORS.blue, dashArray: [4, 2] });
    const c = vp.toPdf(roomInterior(v.poly));
    drawCenteredText(page, bold, v.label, c.x, c.y + 8, 5.8, COLORS.blue);
    drawCenteredText(page, font, "OPEN TO BELOW", c.x, c.y - 2, 4.9, COLORS.muted);
  }

  return { hasStair, hasVoid };
}

function renderSheet01Dimensions(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
  levelIndex = 0,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[0], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin } = frame;
  const vp = createViewportTransform(ctx.fp, frame.vpX, frame.vpY, frame.vpW, frame.vpH, 1.45);
  const qty = computeQuantities(ctx.model);
  const dims = computeDimensionChains(ctx.model, { units: ctx.units });

  drawBasePlan(page, ctx, vp, { fillRooms: true, highlightStructural: true });
  const { hasStair, hasVoid } = drawStairsAndVoidsPdf(page, vp, ctx.levels, levelIndex, ctx.model.rooms, font, bold);

  // Stage 11: Red/Blue Wall Demolition & Reconstruction + Structural Overlay on Sheet 01
  const reno = ctx.renovation;
  const demoSummary = reno?.walls?.length ? evaluateDemolition(reno.walls, { fp: ctx.fp, marketCode: ctx.market }) : null;
  if (reno) {
    const RED_DEMO = rgb(0.86, 0.15, 0.15);
    const BLUE_NEW = rgb(0.15, 0.39, 0.92);
    const STRUCT_CLR = rgb(0.45, 0.35, 0.65);
    for (const w of reno.walls) {
      const a = vp.toPdf(w.p1);
      const b = vp.toPdf(w.p2);
      const thickPx = Math.max(2.6, Math.min(7, (w.thicknessMm / 1000) * vp.ptPerM));
      if (w.kind === "demolish") {
        page.drawLine({
          start: a,
          end: b,
          thickness: thickPx,
          color: RED_DEMO,
          dashArray: w.isLoadBearing ? [2, 2] : [5, 3],
        });
      } else {
        page.drawLine({
          start: a,
          end: b,
          thickness: thickPx,
          color: BLUE_NEW,
        });
      }
    }
    for (const el of reno.structural) {
      const p = vp.toPdf({ x: el.x, z: el.z });
      const rw = Math.max(4, (el.widthMm / 1000) * vp.ptPerM);
      const rd = Math.max(4, (el.depthMm / 1000) * vp.ptPerM);
      page.drawRectangle({
        x: p.x - rw / 2,
        y: p.y - rd / 2,
        width: rw,
        height: rd,
        color: rgb(0.93, 0.91, 0.97),
        borderColor: STRUCT_CLR,
        borderWidth: 1.0,
      });
    }
  }

  // Dimension chains
  const dimColor = rgb(0.28, 0.30, 0.28);
  for (const dim of dims) {
    const oa = vp.toPdf(dim.offsetA);
    const ob = vp.toPdf(dim.offsetB);
    page.drawLine({ start: oa, end: ob, thickness: dim.kind === "exterior_overall" ? 0.8 : 0.55, color: dimColor });
    if (dim.kind !== "interior") {
      page.drawLine({ start: vp.toPdf(dim.a), end: oa, thickness: 0.35, color: COLORS.line });
      page.drawLine({ start: vp.toPdf(dim.b), end: ob, thickness: 0.35, color: COLORS.line });
    }
    page.drawLine({ start: { x: oa.x - 2, y: oa.y - 2 }, end: { x: oa.x + 2, y: oa.y + 2 }, thickness: 0.7, color: dimColor });
    page.drawLine({ start: { x: ob.x - 2, y: ob.y - 2 }, end: { x: ob.x + 2, y: ob.y + 2 }, thickness: 0.7, color: dimColor });
    const mx = (oa.x + ob.x) / 2;
    const my = (oa.y + ob.y) / 2;
    drawCenteredText(page, font, dim.label, dim.orientation === "vertical" ? mx - 9 : mx, dim.orientation === "vertical" ? my : my + 5, 6.2, dimColor);
  }

  drawRoomTags(page, ctx, vp, font, bold, true);
  drawScaleBar(page, font, vp, ctx.units);
  drawNorthArrow(page, font, bold, vp.vpX + vp.vpW - 26, vp.vpY + 28, 12, ctx.northDeg);

  // Sidebar: Room Area & Perimeter Takeoff
  let y = headerY - 16;
  page.drawText("ROOM AREA SCHEDULE", { x: sideX, y, size: 8.2, font: bold, color: COLORS.accent });
  y -= 13;
  page.drawText("Room", { x: sideX, y, size: 6.8, font: bold, color: COLORS.muted });
  page.drawText("Area", { x: sideX + sidebarW - 92, y, size: 6.8, font: bold, color: COLORS.muted });
  page.drawText("Perim.", { x: sideX + sidebarW - 44, y, size: 6.8, font: bold, color: COLORS.muted });
  y -= 11;
  for (const r of qty.rooms.slice(0, 14)) {
    page.drawText(pdfRoomName({ id: r.roomId, name: r.name, kind: r.kind }, ctx.lang).slice(0, 18), { x: sideX, y, size: 7.1, font, color: COLORS.ink });
    page.drawText(toPdfSafeText(fmtArea(r.areaM2, ctx.units)), { x: sideX + sidebarW - 92, y, size: 7.1, font, color: COLORS.ink });
    page.drawText(toPdfSafeText(fmtRoomLen(r.perimeterM, ctx.units)), { x: sideX + sidebarW - 44, y, size: 7.1, font, color: COLORS.muted });
    y -= 11.5;
  }
  page.drawLine({ start: { x: sideX, y: y + 6 }, end: { x: sideX + sidebarW - 8, y: y + 6 }, thickness: 0.75, color: COLORS.ink });
  page.drawText("TOTAL NET AREA", { x: sideX, y: y - 4, size: 7.4, font: bold, color: COLORS.ink });
  page.drawText(toPdfSafeText(fmtArea(qty.totalAreaM2, ctx.units)), { x: sideX + sidebarW - 72, y: y - 4, size: 7.8, font: bold, color: COLORS.accent });
  y -= 20;

  const stats = [
    `Footprint: ${toPdfSafeText(fmtRoomLen(qty.overallWidthM, ctx.units))} x ${toPdfSafeText(fmtRoomLen(qty.overallDepthM, ctx.units))}`,
    `Total Walls: ${toPdfSafeText(fmtRoomLen(qty.totalWallLengthM, ctx.units))}`,
    `Net Wall Area: ${toPdfSafeText(fmtArea(qty.totalNetWallAreaM2, ctx.units))}`,
    `Openings: ${qty.doorCount} doors, ${qty.windowCount} windows`,
    ...(demoSummary
      ? [
          `Demo (Red): ${toPdfSafeText(fmtArea(demoSummary.demolishAreaM2, ctx.units))} (${demoSummary.rubbleBags} bags)`,
          `New Wall (Blue): ${toPdfSafeText(fmtArea(demoSummary.newWallAreaM2, ctx.units))}`,
        ]
      : []),
  ];
  for (const s of stats) {
    page.drawText(s, { x: sideX, y, size: 7, font, color: COLORS.ink });
    y -= 10.5;
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, [
    { label: "Partition / Interior Wall", color: rgb(0.24, 0.27, 0.23) },
    { label: "Structural / Load-Bearing Clue", color: COLORS.warn },
    { label: "Door Swing & Opening", color: COLORS.accent },
    { label: "Exterior Window Glazing", color: COLORS.blue },
    ...(hasStair ? [{ label: "Staircase Treads & UP Arrow", color: COLORS.warn }] : []),
    ...(hasVoid ? [{ label: "X Double-Height Void / Atrium", color: COLORS.blue, dashed: true }] : []),
    ...(reno?.walls?.length
      ? [
          { label: "Demolish Wall (Red)", color: rgb(0.86, 0.15, 0.15), dashed: true },
          { label: "Build New Wall (Blue)", color: rgb(0.15, 0.39, 0.92) },
        ]
      : []),
  ]);
}

function renderSheet02Layout(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
  levelIndex = 0,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[1], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin } = frame;
  const vp = createViewportTransform(ctx.fp, frame.vpX, frame.vpY, frame.vpW, frame.vpH, 1.15);

  drawBasePlan(page, ctx, vp, { fillRooms: false });
  const { hasStair, hasVoid } = drawStairsAndVoidsPdf(page, vp, ctx.levels, levelIndex, ctx.model.rooms, font, bold);

  // Furniture footprints & short labels
  const itemCounts = new Map<string, { item: CatalogItem; count: number; roomIds: Set<string> }>();
  for (const p of ctx.placements) {
    const item = ctx.lookup(p.itemId);
    if (!item) continue;
    const rec = itemCounts.get(item.id) ?? { item, count: 0, roomIds: new Set<string>() };
    rec.count++;
    rec.roomIds.add(p.roomId);
    itemCounts.set(item.id, rec);

    const box = furnitureBox(p, item).map(vp.toPdf);
    drawPolygonPath(page, box, {
      fill: rgb(0.91, 0.87, 0.79),
      stroke: rgb(0.45, 0.37, 0.28),
      strokeWidth: 0.75,
      opacity: 0.85,
    });
    const center = vp.toPdf({ x: p.x, z: p.z });
    drawCenteredText(page, font, item.shape.toUpperCase().slice(0, 6), center.x, center.y, 5.4, COLORS.ink);
  }

  // Also show custom cabinet footprints on layout plan
  for (const cab of ctx.cabinets?.items ?? []) {
    const poly = cabinetFootprint(cab);
    if (!poly) continue;
    drawPolygonPath(page, poly.map(vp.toPdf), {
      fill: rgb(0.84, 0.90, 0.85),
      stroke: COLORS.accent,
      strokeWidth: 0.85,
    });
  }

  drawRoomTags(page, ctx, vp, font, bold, false);
  drawScaleBar(page, font, vp, ctx.units);
  drawNorthArrow(page, font, bold, vp.vpX + vp.vpW - 26, vp.vpY + 28, 12, ctx.northDeg);

  // Sidebar: Furniture Schedule
  let y = headerY - 16;
  page.drawText("FURNITURE & LAYOUT SCHEDULE", { x: sideX, y, size: 8, font: bold, color: COLORS.accent });
  y -= 13;
  if (!itemCounts.size) {
    page.drawText("No loose furniture placed yet.", { x: sideX, y, size: 7.2, font, color: COLORS.muted });
  } else {
    for (const { item, count } of [...itemCounts.values()].slice(0, 17)) {
      const label = toPdfSafeText(item.name.en, item.id).slice(0, 22);
      const dims = toPdfSafeText(fmtDims([item.w, item.d], ctx.units));
      page.drawText(`${label} x${count}`, { x: sideX, y, size: 7, font: bold, color: COLORS.ink });
      page.drawText(dims, { x: sideX + sidebarW - 58, y, size: 6.5, font, color: COLORS.muted });
      y -= 11;
    }
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, [
    { label: "Loose Furniture Footprint", color: rgb(0.55, 0.46, 0.35) },
    { label: "Built-In Custom Cabinet", color: COLORS.accent },
    { label: "Door Swing Clearance", color: COLORS.accent, dashed: true },
    ...(hasStair ? [{ label: "Staircase Footprint (UP)", color: COLORS.warn }] : []),
    ...(hasVoid ? [{ label: "X Double-Height Void", color: COLORS.blue, dashed: true }] : []),
  ]);
}

function renderSheet03Tiling(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[2], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin } = frame;
  const vp = createViewportTransform(ctx.fp, frame.vpX, frame.vpY, frame.vpW, frame.vpH, 1.15);

  drawBasePlan(page, ctx, vp, { fillRooms: false, fadeWalls: false });

  // Draw clipped floor tile grid per room (cap per-room tile polygons to keep PDF lightweight & fast)
  const tileStroke = rgb(0.68, 0.65, 0.60);
  const cutFill = rgb(0.97, 0.94, 0.88);
  for (const rt of ctx.tiling.rooms) {
    const stride = rt.tiles.length > 260 ? Math.ceil(rt.tiles.length / 220) : 1;
    for (let i = 0; i < rt.tiles.length; i += stride) {
      const tile = rt.tiles[i];
      if (tile.poly.length < 3) continue;
      drawPolygonPath(page, tile.poly.map(vp.toPdf), {
        fill: tile.kind === "cut" ? cutFill : undefined,
        stroke: tileStroke,
        strokeWidth: 0.32,
      });
    }
    // Origin crosshair
    const orig = vp.toPdf(rt.origin);
    page.drawCircle({ x: orig.x, y: orig.y, size: 2.8, borderColor: COLORS.warn, borderWidth: 0.8 });
    page.drawLine({ start: { x: orig.x - 4.5, y: orig.y }, end: { x: orig.x + 4.5, y: orig.y }, thickness: 0.7, color: COLORS.warn });
    page.drawLine({ start: { x: orig.x, y: orig.y - 4.5 }, end: { x: orig.x, y: orig.y + 4.5 }, thickness: 0.7, color: COLORS.warn });

    // Room spec code badge
    const room = ctx.model.rooms.find((r) => r.id === rt.roomId);
    if (room) {
      const c = vp.toPdf(roomInterior(room.polygon));
      page.drawRectangle({ x: c.x - 18, y: c.y - 7, width: 36, height: 14, color: rgb(1, 1, 1), borderColor: COLORS.accent, borderWidth: 0.7 });
      drawCenteredText(page, bold, rt.specCode, c.x, c.y, 7.2, COLORS.accent);
    }
  }

  // Door joint markers
  for (const d of ctx.tiling.doors) {
    if (!d.roomB) continue;
    const p = vp.toPdf(d.at);
    const tag = d.joint === "continuous" ? "==" : d.joint === "strip" ? "TR" : "TH";
    drawCenteredText(page, bold, tag, p.x, p.y, 5.5, d.joint === "continuous" ? COLORS.accent : COLORS.warn);
  }

  drawScaleBar(page, font, vp, ctx.units);
  drawNorthArrow(page, font, bold, vp.vpX + vp.vpW - 26, vp.vpY + 28, 12, ctx.northDeg);

  // Sidebar: Tiling Material Spec & BOM
  let y = headerY - 16;
  page.drawText("TILING & FLOORING SPEC BOM", { x: sideX, y, size: 8, font: bold, color: COLORS.accent });
  y -= 13;
  for (const line of ctx.tiling.bom.lines.slice(0, 10)) {
    const sizeTxt = toPdfSafeText(fmtTileSize(line.tileW, line.tileH, ctx.units));
    page.drawText(`${line.specCode} [${line.role.toUpperCase()}] ${sizeTxt}`, { x: sideX, y, size: 7.1, font: bold, color: COLORS.ink });
    y -= 9.5;
    page.drawText(
      `Net ${toPdfSafeText(fmtArea(line.netAreaM2, ctx.units))} | Buy ${line.buyCount} pcs (${line.boxes} box, +${line.wastagePct}%)`,
      { x: sideX + 4, y, size: 6.5, font, color: COLORS.muted },
    );
    y -= 11;
  }

  y -= 4;
  page.drawLine({ start: { x: sideX, y: y + 6 }, end: { x: sideX + sidebarW - 8, y: y + 6 }, thickness: 0.7, color: COLORS.ink });
  const aux = [
    `Total Buy Area: ${toPdfSafeText(fmtArea(ctx.tiling.bom.totalBuyAreaM2, ctx.units))}`,
    `Offcuts Reused: -${ctx.tiling.bom.totalOffcutSaved} tiles`,
    `Grout: ${ctx.tiling.bom.totalGroutTubes} tubes (${ctx.tiling.bom.totalGroutLengthM} m)`,
    `Adhesive: ${ctx.tiling.bom.totalAdhesiveBags} bags (20 kg)`,
    `Skirting: ${ctx.tiling.bom.skirtingLengthM} m (${ctx.tiling.bom.skirtingPieces} pcs)`,
    `Thresholds: ${ctx.tiling.bom.thresholdCount}  |  Strips: ${ctx.tiling.bom.stripCount}`,
  ];
  for (const a of aux) {
    page.drawText(a, { x: sideX, y: y - 4, size: 6.9, font, color: COLORS.ink });
    y -= 10.5;
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, [
    { label: "Tile Layout Grid / Cut Edge", color: tileStroke },
    { label: "Start Origin Crosshair (+)", color: COLORS.warn, circle: true },
    { label: "== Continuous / TH Threshold", color: COLORS.accent },
  ]);
}

function renderSheet04CeilingLighting(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[3], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin } = frame;
  const vp = createViewportTransform(ctx.fp, frame.vpX, frame.vpY, frame.vpW, frame.vpH, 1.15);

  drawBasePlan(page, ctx, vp, { fillRooms: false, fadeWalls: true });

  const ceilingStyle = ctx.themeMeta?.ceilingStyle ?? "eyelid_border";
  const hasCove = ctx.ceilingPlan
    ? ctx.ceilingPlan.rooms.some((r) => r.config.coveLed)
    : ctx.themeMeta?.ceilingCoveLight ?? ceilingStyle !== "flat";
  const dropDepthM = ceilingStyle === "flat" ? 0 : ceilingStyle === "floating_trimless" ? 0.18 : 0.14;
  const ceilByRoom = new Map((ctx.ceilingPlan?.rooms ?? []).map((r) => [r.roomId, r]));

  // Reflected ceiling soffit/cove lines, curtain boxes & downlights per room (live Stage 5 ceilingWall when present)
  let liveDownlightTotal = 0;
  let liveCurtainBoxM = 0;
  const drawnDownlights: { x: number; z: number; roomId: string }[] = [];
  for (const room of ctx.model.rooms) {
    if (room.polygon.length < 3) continue;
    const rc = ceilByRoom.get(room.id);
    if (rc) {
      if (rc.innerPolygon.length >= 3 && rc.config.style !== "flat") {
        const inner = rc.innerPolygon.map(vp.toPdf);
        for (let i = 0; i < inner.length; i++) {
          page.drawLine({
            start: inner[i],
            end: inner[(i + 1) % inner.length],
            thickness: 0.9,
            color: rc.config.coveLed ? COLORS.gold : COLORS.muted,
            dashArray: [4, 2.5],
          });
        }
        if (rc.config.style === "double_eyelid" || rc.config.style === "cove") {
          const inner2 = insetPolygon(rc.innerPolygon, 0.16).map(vp.toPdf);
          for (let i = 0; i < inner2.length; i++) {
            page.drawLine({
              start: inner2[i],
              end: inner2[(i + 1) % inner2.length],
              thickness: 0.55,
              color: COLORS.muted,
              dashArray: [2, 2],
            });
          }
        }
      }
      if (rc.curtainBox) {
        const cb = rc.curtainBox;
        liveCurtainBoxM += cb.lengthM;
        const depthM = cb.depthMm / 1000;
        const a2 = vp.toPdf({ x: cb.a.x + cb.inward.x * depthM, z: cb.a.z + cb.inward.z * depthM });
        const b2 = vp.toPdf({ x: cb.b.x + cb.inward.x * depthM, z: cb.b.z + cb.inward.z * depthM });
        page.drawLine({ start: a2, end: b2, thickness: 1.1, color: COLORS.blue });
        drawCenteredText(page, bold, "CB", (a2.x + b2.x) / 2, (a2.y + b2.y) / 2 + 4, 4.8, COLORS.blue);
      }
      for (const dl of rc.downlights) {
        liveDownlightTotal += 1;
        drawnDownlights.push({ x: dl.x, z: dl.z, roomId: room.id });
        const dp = vp.toPdf({ x: dl.x, z: dl.z });
        page.drawCircle({ x: dp.x, y: dp.y, size: 2.8, borderColor: COLORS.gold, borderWidth: 0.85, color: rgb(1, 0.97, 0.86) });
      }
      const c = vp.toPdf(roomInterior(room.polygon));
      const netH = rc.clearHeight.mainClearHeightM.toFixed(2);
      drawCenteredText(page, font, `CH ${netH}m (-${rc.config.dropMm}mm)`, c.x, c.y - 11, 5.4, COLORS.muted);
    } else {
      const isDry = room.kind === "living" || room.kind === "bedroom" || room.kind === "other";
      if (isDry && ceilingStyle !== "flat") {
        const inner = insetPolygon(room.polygon, 0.35).map(vp.toPdf);
        for (let i = 0; i < inner.length; i++) {
          const a = inner[i];
          const b = inner[(i + 1) % inner.length];
          page.drawLine({
            start: a,
            end: b,
            thickness: 0.9,
            color: hasCove ? COLORS.gold : COLORS.muted,
            dashArray: [4, 2.5],
          });
        }
        if (ceilingStyle === "two_tier_cove" || ceilingStyle === "french_moulding") {
          const inner2 = insetPolygon(room.polygon, 0.52).map(vp.toPdf);
          for (let i = 0; i < inner2.length; i++) {
            page.drawLine({
              start: inner2[i],
              end: inner2[(i + 1) % inner2.length],
              thickness: 0.55,
              color: COLORS.muted,
              dashArray: [2, 2],
            });
          }
        }
      }
      const c = vp.toPdf(roomInterior(room.polygon));
      const netH = (ctx.ceilingH - (isDry ? dropDepthM : 0.12)).toFixed(2);
      drawCenteredText(page, font, `CH ${netH}m`, c.x, c.y - 11, 5.8, COLORS.muted);
    }
  }

  // Lighting fixtures & switch control arcs (deduplicating CeilingWall downlights vs overlapping electrical lights)
  const roomsWithLiveDownlights = new Set(drawnDownlights.map((d) => d.roomId));
  const lights = ctx.electrical.points.filter((p) => {
    if (!CEIL_DEVICES.has(p.device)) return false;
    if (p.device === "light" && roomsWithLiveDownlights.has(p.roomId)) {
      const overlaps = drawnDownlights.some(
        (dl) => dl.roomId === p.roomId && Math.hypot(dl.x - p.at.x, dl.z - p.at.z) < 0.6,
      );
      if (overlaps) return false;
    }
    return true;
  });
  const switches = ctx.electrical.points.filter((p) => p.device === "switch");

  for (const sw of switches) {
    const sp = vp.toPdf(sw.at);
    page.drawRectangle({ x: sp.x - 3, y: sp.y - 3, width: 6, height: 6, borderColor: COLORS.accent, borderWidth: 0.8, color: rgb(1, 1, 1) });
    drawCenteredText(page, bold, "S", sp.x, sp.y, 5, COLORS.accent);
    // Dashed control line to lights in the same room
    for (const lt of lights.filter((l) => l.roomId === sw.roomId && (l.device === "light" || l.device === "fan"))) {
      page.drawLine({
        start: sp,
        end: vp.toPdf(lt.at),
        thickness: 0.55,
        color: COLORS.gold,
        dashArray: [2.5, 2.5],
      });
    }
  }

  for (const pt of lights) {
    const p = vp.toPdf(pt.at);
    if (pt.device === "light" || pt.device === "mirror") {
      page.drawCircle({ x: p.x, y: p.y, size: 4.5, borderColor: COLORS.gold, borderWidth: 1, color: rgb(1, 0.98, 0.90) });
      page.drawLine({ start: { x: p.x - 3, y: p.y - 3 }, end: { x: p.x + 3, y: p.y + 3 }, thickness: 0.65, color: COLORS.gold });
      page.drawLine({ start: { x: p.x - 3, y: p.y + 3 }, end: { x: p.x + 3, y: p.y - 3 }, thickness: 0.65, color: COLORS.gold });
    } else if (pt.device === "fan") {
      page.drawRectangle({ x: p.x - 4.5, y: p.y - 4.5, width: 9, height: 9, borderColor: COLORS.teal, borderWidth: 0.9, color: rgb(0.93, 0.98, 0.97) });
      drawCenteredText(page, bold, "EF", p.x, p.y, 5.2, COLORS.teal);
    } else if (pt.device === "ap") {
      page.drawCircle({ x: p.x, y: p.y, size: 4.5, borderColor: COLORS.violet, borderWidth: 0.9, color: rgb(0.96, 0.94, 1) });
      drawCenteredText(page, bold, "AP", p.x, p.y, 5, COLORS.violet);
    } else {
      page.drawCircle({ x: p.x, y: p.y, size: 3.5, borderColor: COLORS.blue, borderWidth: 0.8, color: rgb(0.94, 0.97, 1) });
    }
  }

  drawRoomTags(page, ctx, vp, font, bold, false);
  drawScaleBar(page, font, vp, ctx.units);
  drawNorthArrow(page, font, bold, vp.vpX + vp.vpW - 26, vp.vpY + 28, 12, ctx.northDeg);

  // Sidebar: Reflected Ceiling & Lighting Schedule
  let y = headerY - 16;
  page.drawText("CEILING & LIGHTING SCHEDULE", { x: sideX, y, size: 8, font: bold, color: COLORS.accent });
  y -= 13;
  const moodLabel = ctx.themeMeta?.lightingMood
    ? LIGHTING_MOOD_LABEL[ctx.themeMeta.lightingMood].en
    : `Warm White (${ctx.themeMeta?.colorTempK ?? 3500}K)`;
  const ceilMeta = [
    `Slab Height: ${(ctx.ceilingPlan?.slabHeightM ?? ctx.ceilingH).toFixed(2)} m`,
    `Ceiling Style: ${ctx.ceilingPlan ? `Live (${ctx.ceilingPlan.rooms.length} rooms)` : CEILING_STYLE_LABEL[ceilingStyle].en}`,
    `Indirect Cove: ${hasCove ? (ctx.ceilingPlan ? `${ctx.ceilingPlan.bom.ledStripM.toFixed(1)} m LED strip` : "Included (LED strip)") : "None"}`,
    ...(liveCurtainBoxM > 0 ? [`Curtain Boxes: ${liveCurtainBoxM.toFixed(1)} m recessed`] : []),
    `Lighting Mood: ${moodLabel}`,
    `Ceiling Fixtures: ${lights.length}${liveDownlightTotal > 0 ? ` + ${liveDownlightTotal} DL` : ""}  |  Switches: ${switches.length}`,
  ];
  for (const line of ceilMeta) {
    page.drawText(toPdfSafeText(line).slice(0, 38), { x: sideX, y, size: 7, font, color: COLORS.ink });
    y -= 11;
  }

  y -= 6;
  page.drawText("FIXTURES BY ROOM", { x: sideX, y, size: 7.4, font: bold, color: COLORS.accent });
  y -= 11;
  for (const room of ctx.model.rooms.slice(0, 10)) {
    const rLights = lights.filter((l) => l.roomId === room.id).length;
    const rSw = switches.filter((s) => s.roomId === room.id).length;
    page.drawText(pdfRoomName(room, ctx.lang).slice(0, 18), { x: sideX, y, size: 7, font, color: COLORS.ink });
    page.drawText(`${rLights} fixt / ${rSw} sw`, { x: sideX + sidebarW - 68, y, size: 6.8, font, color: COLORS.muted });
    y -= 10.5;
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, [
    { label: "Ceiling Light / Mirror Light", color: COLORS.gold, circle: true },
    { label: "S - Wall Switch & Control Arc", color: COLORS.accent, dashed: true },
    { label: "EF - Exhaust Fan (Wet Zone)", color: COLORS.teal },
    { label: "Soffit / Cove Ceiling Line", color: COLORS.gold, dashed: true },
  ]);
}

function hexToPdfRgb(hex: string) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex.trim());
  if (!m) return COLORS.warn;
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}

function circuitPdfColor(cls: CircuitClass) {
  return hexToPdfRgb(CLASS_COLOUR[cls] ?? "#D97706");
}

function elecPointShortTag(device: string): string {
  const map: Record<string, string> = {
    ac: "AC",
    switch: "SW",
    counter: "CT",
    tv: "TV",
    water_heater: "WH",
    hob: "HOB",
    oven: "OV",
    fridge: "FR",
    washer: "WM",
    dryer: "DR",
    data: "LAN",
    thermostat: "TH",
    under_sink: "US",
    socket: "SK",
    doorbell: "BELL",
  };
  return map[device] ?? device.toUpperCase().slice(0, 4);
}

function plumbPointShortTag(kind: string): string {
  const map: Record<string, string> = {
    water_heater: "WH",
    sink: "SNK",
    basin: "BSN",
    shower: "SHW",
    toilet: "WC",
    washer: "WM",
    dishwasher: "DW",
    purifier: "PUR",
    disposer: "DSP",
    floor_drain: "FD",
  };
  return map[kind] ?? kind.toUpperCase().slice(0, 4);
}

function formatMepElevTag(tag: string, h: number): string {
  return `${tag} +${h.toFixed(1)}m`;
}

function circuitPurposeShortPdf(cls: CircuitClass, topology?: string): string {
  if (cls === "general" && topology === "ring_final") return "Gen-Ring";
  const map: Record<CircuitClass, string> = {
    lighting: "Light",
    general: "Socket",
    kitchen: "Kitchen",
    bathroom: "Bath",
    laundry: "Laundry",
    ac: "AC",
    water_heater: "Heater",
    hob: "Hob",
    oven: "Oven",
    data: "Data",
  };
  return map[cls] ?? cls;
}

function renderSheet05Mep(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[4], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin } = frame;
  const vp = createViewportTransform(ctx.fp, frame.vpX, frame.vpY, frame.vpW, frame.vpH, 1.15);

  drawBasePlan(page, ctx, vp, { fillRooms: false, fadeWalls: true });

  const std = ctx.electrical.standard ?? resolveMepStandard(ctx.market);
  const crossings = detectMepCrossings({
    circuits: ctx.electrical.circuits,
    dataRoute: ctx.electrical.dataRoute,
    plumbingRuns: ctx.plumbing.runs,
  });
  const foilCrossings = crossings.filter((c) => c.kind === "power_data_bridge");
  const waterCrossings = crossings.filter((c) => c.kind === "water_power_crossing");

  // Underfloor heating loops + manifold supply/return tails + UFH origin box (if enabled)
  if (ctx.heating?.enabled) {
    const supplyCol = rgb(0.92, 0.35, 0.05);
    const returnCol = rgb(0.01, 0.52, 0.78);
    const drawSmoothHeat = (pts: Pt[], color: ReturnType<typeof rgb>, thickness: number, opacity: number, dashArray?: number[]) => {
      const smooth = sampleSmoothHeatingPath2D(pts);
      for (let i = 1; i < smooth.length; i++) {
        page.drawLine({
          start: vp.toPdf(smooth[i - 1]),
          end: vp.toPdf(smooth[i]),
          thickness,
          color,
          opacity,
          ...(dashArray ? { dashArray } : {}),
        });
      }
    };
    for (const loop of ctx.heating.loops) {
      drawSmoothHeat(loop.supplyTrunk, supplyCol, 0.85, 0.85);
      drawSmoothHeat(loop.returnTrunk, returnCol, 0.85, 0.85, [2, 1.5]);
      const smoothCoil = sampleSmoothHeatingPath2D(loop.path);
      const half = Math.ceil((smoothCoil.length - 1) / 2);
      for (let i = 1; i < smoothCoil.length; i++) {
        page.drawLine({
          start: vp.toPdf(smoothCoil[i - 1]),
          end: vp.toPdf(smoothCoil[i]),
          thickness: 0.7,
          color: i - 1 < half ? supplyCol : returnCol,
          opacity: 0.74,
        });
      }
    }
    if (ctx.heating.manifold) {
      const mp = vp.toPdf(ctx.heating.manifold.at);
      page.drawRectangle({ x: mp.x - 7, y: mp.y - 4.5, width: 14, height: 9, color: supplyCol });
      drawCenteredText(page, bold, "UFH", mp.x, mp.y, 4.6, rgb(1, 1, 1));
    }
  }

  // Color-coded Electrical circuits, HK/SG ring-final return legs & per-circuit C1..Cn labels
  const MIN_HORIZ_M = 0.005;
  const ringReturnCol = rgb(0.06, 0.58, 0.38);
  for (const c of ctx.electrical.circuits) {
    const col = circuitPdfColor(c.cls);
    let bestSeg: { a: Pt; b: Pt; len: number } | null = null;
    for (const seg of c.segments) {
      const len2d = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
      if (len2d < MIN_HORIZ_M) {
        const pt = vp.toPdf({ x: seg.a.x, z: seg.a.z });
        page.drawCircle({ x: pt.x, y: pt.y, size: 1.4, color: col });
        continue;
      }
      page.drawLine({
        start: vp.toPdf({ x: seg.a.x, z: seg.a.z }),
        end: vp.toPdf({ x: seg.b.x, z: seg.b.z }),
        thickness: 0.9,
        color: col,
        dashArray: c.cls === "lighting" ? [3, 1.8] : undefined,
      });
      if (!bestSeg || len2d > bestSeg.len) {
        bestSeg = { a: { x: seg.a.x, z: seg.a.z }, b: { x: seg.b.x, z: seg.b.z }, len: len2d };
      }
    }
    // HK/SG 32A Ring Final closing return legs back to DB
    for (const seg of c.returnLegSegments ?? []) {
      const len2d = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
      if (len2d < MIN_HORIZ_M) {
        const pt = vp.toPdf({ x: seg.a.x, z: seg.a.z });
        page.drawCircle({ x: pt.x, y: pt.y, size: 1.4, color: ringReturnCol });
        continue;
      }
      page.drawLine({
        start: vp.toPdf({ x: seg.a.x, z: seg.a.z }),
        end: vp.toPdf({ x: seg.b.x, z: seg.b.z }),
        thickness: 0.85,
        color: ringReturnCol,
        dashArray: [2.5, 1.5],
      });
    }
    if (bestSeg) {
      const mid = vp.toPdf({ x: (bestSeg.a.x + bestSeg.b.x) / 2, z: (bestSeg.a.z + bestSeg.b.z) / 2 });
      const tagText = c.topology === "ring_final" ? `${c.id} RING` : c.id;
      const tagW = Math.max(11, tagText.length * 4.0 + 4);
      page.drawRectangle({
        x: mid.x - tagW / 2,
        y: mid.y - 3.6,
        width: tagW,
        height: 7.2,
        color: rgb(1, 1, 1),
        borderColor: col,
        borderWidth: 0.65,
      });
      drawCenteredText(page, bold, toPdfSafeText(tagText), mid.x, mid.y, 4.4, col);
    }
  }
  if (ctx.electrical.dataRoute) {
    for (const seg of ctx.electrical.dataRoute.segments) {
      const len2d = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
      if (len2d < MIN_HORIZ_M) {
        const pt = vp.toPdf({ x: seg.a.x, z: seg.a.z });
        page.drawCircle({ x: pt.x, y: pt.y, size: 1.4, color: COLORS.violet });
        continue;
      }
      page.drawLine({
        start: vp.toPdf({ x: seg.a.x, z: seg.a.z }),
        end: vp.toPdf({ x: seg.b.x, z: seg.b.z }),
        thickness: 0.85,
        color: COLORS.violet,
        dashArray: [2.2, 1.8],
      });
    }
  }

  // HVAC refrigerant trunk & AC outdoor condenser units (teal dashed)
  const hvacCol = rgb(0.03, 0.57, 0.7);
  if (ctx.electrical.refrigerant) {
    for (const seg of ctx.electrical.refrigerant.segments) {
      const len2d = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
      if (len2d < MIN_HORIZ_M) continue;
      page.drawLine({
        start: vp.toPdf({ x: seg.a.x, z: seg.a.z }),
        end: vp.toPdf({ x: seg.b.x, z: seg.b.z }),
        thickness: 1.0,
        color: hvacCol,
        dashArray: [4, 2],
      });
    }
  }
  for (const od of ctx.electrical.acOutdoors ?? []) {
    const p = vp.toPdf(od.at);
    page.drawRectangle({ x: p.x - 8, y: p.y - 4.5, width: 16, height: 9, color: hvacCol, borderColor: rgb(0.02, 0.35, 0.45), borderWidth: 0.7 });
    drawCenteredText(page, bold, "AC-OD", p.x, p.y, 4.2, rgb(1, 1, 1));
  }

  // Plumbing runs & fixtures (cold blue, hot red, sloped drain dashed)
  for (const run of ctx.plumbing.runs) {
    const col = run.system === "drain" ? COLORS.teal : run.system === "hot" ? rgb(0.86, 0.15, 0.15) : COLORS.blue;
    for (const seg of run.segments) {
      const len2d = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
      if (len2d < MIN_HORIZ_M) {
        const pt = vp.toPdf({ x: seg.a.x, z: seg.a.z });
        page.drawCircle({ x: pt.x, y: pt.y, size: 1.6, color: col });
        continue;
      }
      page.drawLine({
        start: vp.toPdf({ x: seg.a.x, z: seg.a.z }),
        end: vp.toPdf({ x: seg.b.x, z: seg.b.z }),
        thickness: run.system === "drain" ? 1.15 : 1.0,
        color: col,
        dashArray: run.system === "drain" ? [2.2, 1.8] : undefined,
      });
    }
  }

  // Multi-floor vertical risers (concentric ◎ shaft symbols)
  const allRisers = [
    ...(ctx.electrical.risers ?? []).map((r) => ({ ...r, col: COLORS.warn, tag: "ER" })),
    ...(ctx.plumbing.risers ?? []).map((r) => ({ ...r, col: COLORS.blue, tag: "PR" })),
  ];
  for (const riser of allRisers) {
    const rp = vp.toPdf({ x: riser.x, z: riser.z });
    page.drawCircle({ x: rp.x, y: rp.y, size: 4.2, borderColor: riser.col, borderWidth: 0.9, color: rgb(1, 1, 1) });
    page.drawCircle({ x: rp.x, y: rp.y, size: 1.8, color: riser.col });
    page.drawText(riser.tag, { x: rp.x + 5, y: rp.y - 2, size: 4.3, font: bold, color: riser.col });
  }

  // Crossing-foil shield markers (过桥弯/锡箔屏蔽)
  for (const cr of foilCrossings) {
    const cp = vp.toPdf({ x: cr.x, z: cr.z });
    page.drawRectangle({
      x: cp.x - 4.2,
      y: cp.y - 3.2,
      width: 8.4,
      height: 6.4,
      color: rgb(0.88, 0.91, 0.94),
      borderColor: rgb(0.28, 0.33, 0.41),
      borderWidth: 0.7,
    });
    drawCenteredText(page, bold, "FOIL", cp.x, cp.y, 3.6, rgb(0.15, 0.2, 0.28));
  }

  // De-conflicted device + elevation label helper (e.g. AC +2.2m, SW +1.3m, CT +1.1m, TV +0.7m, WH +1.9m, DB +1.5m)
  const placedLabels: { x: number; y: number }[] = [];
  const tryDrawTag = (px: number, py: number, text: string, color: ReturnType<typeof rgb>, force = false) => {
    const lx = px + 4.5;
    const ly = py + 2.5;
    if (!force && placedLabels.some((o) => Math.abs(o.x - lx) < 25 && Math.abs(o.y - ly) < 7.2)) return;
    placedLabels.push({ x: lx, y: ly });
    const safe = toPdfSafeText(text);
    const w = safe.length * 2.55 + 3;
    page.drawRectangle({ x: lx - 1, y: ly - 1.5, width: w, height: 6.2, color: rgb(1, 1, 1), opacity: 0.85 });
    page.drawText(safe, { x: lx + 0.5, y: ly, size: 4.3, font: bold, color });
  };

  // Electrical points + DB & NET origin boxes with device/elevation annotations
  const wallElecPoints = ctx.electrical.points.filter((pt) => !CEIL_DEVICES.has(pt.device));
  for (const pt of wallElecPoints) {
    const p = vp.toPdf(pt.at);
    page.drawCircle({
      x: p.x,
      y: p.y,
      size: 2.3,
      color: circuitPdfColor(pt.cls),
    });
  }
  if (ctx.electrical.panel) {
    const p = vp.toPdf(ctx.electrical.panel.at);
    page.drawRectangle({ x: p.x - 6, y: p.y - 4.5, width: 12, height: 9, color: rgb(0.06, 0.09, 0.16), borderColor: COLORS.warn, borderWidth: 0.9 });
    drawCenteredText(page, bold, "DB", p.x, p.y, 5.0, rgb(0.99, 0.9, 0.54));
    tryDrawTag(p.x + 3, p.y + 1, formatMepElevTag("DB", ctx.electrical.panel.h || 1.5), COLORS.warn, true);
  }
  if (ctx.electrical.networkBox) {
    const np = vp.toPdf(ctx.electrical.networkBox.at);
    page.drawRectangle({ x: np.x - 6.5, y: np.y - 4.5, width: 13, height: 9, color: COLORS.violet });
    drawCenteredText(page, bold, "NET", np.x, np.y, 4.6, rgb(1, 1, 1));
    tryDrawTag(np.x + 3, np.y + 1, formatMepElevTag("NET", ctx.electrical.networkBox.h || 0.4), COLORS.violet, true);
  }

  // Prioritize labeling key wall electrical points first (AC, WH, HOB, TV, CT, SW, TH, etc.)
  const priorityOrder = new Set(["ac", "water_heater", "hob", "oven", "tv", "counter", "switch", "thermostat", "fridge", "washer"]);
  const orderedElecForLabels = [
    ...wallElecPoints.filter((p) => priorityOrder.has(p.device)),
    ...wallElecPoints.filter((p) => !priorityOrder.has(p.device)),
  ];
  for (const pt of orderedElecForLabels) {
    const p = vp.toPdf(pt.at);
    tryDrawTag(p.x, p.y, formatMepElevTag(elecPointShortTag(pt.device), pt.h), circuitPdfColor(pt.cls));
  }

  for (const fx of ctx.plumbing.fixtures) {
    const p = vp.toPdf(fx.at);
    page.drawCircle({ x: p.x, y: p.y, size: 2.6, borderColor: COLORS.blue, borderWidth: 0.8, color: rgb(0.92, 0.96, 1) });
    if (fx.kind !== "floor_drain") {
      tryDrawTag(p.x, p.y, formatMepElevTag(plumbPointShortTag(fx.kind), fx.h), COLORS.blue);
    }
  }
  if (ctx.plumbing.headerBox) {
    const hp = vp.toPdf(ctx.plumbing.headerBox.at);
    page.drawRectangle({ x: hp.x - 7, y: hp.y - 4.5, width: 14, height: 9, color: rgb(0.05, 0.45, 0.72), borderColor: rgb(0.95, 0.25, 0.37), borderWidth: 0.9 });
    drawCenteredText(page, bold, "HDR", hp.x, hp.y, 4.5, rgb(1, 1, 1));
  } else if (ctx.plumbing.supply) {
    const p = vp.toPdf(ctx.plumbing.supply.at);
    page.drawCircle({ x: p.x, y: p.y, size: 4.2, color: COLORS.blue });
    drawCenteredText(page, bold, "W", p.x, p.y, 4.5, rgb(1, 1, 1));
  }
  for (const st of ctx.plumbing.stacks) {
    const p = vp.toPdf(st.at);
    page.drawCircle({ x: p.x, y: p.y, size: 4.2, color: COLORS.teal });
    drawCenteredText(page, bold, "S", p.x, p.y, 4.5, rgb(1, 1, 1));
  }

  drawRoomTags(page, ctx, vp, font, bold, false);
  drawScaleBar(page, font, vp, ctx.units);
  drawNorthArrow(page, font, bold, vp.vpX + vp.vpW - 26, vp.vpY + 28, 12, ctx.northDeg);

  // Sidebar: MEP Standard, BOM Summary & Compact DB Circuit Schedule (guaranteed zero overlap with Legend)
  let y = headerY - 14;
  page.drawText("MEP STANDARD & DB SCHEDULE", { x: sideX, y, size: 7.8, font: bold, color: COLORS.accent });
  y -= 11;
  page.drawText(toPdfSafeText(`[${std.region}] ${std.pdfCode}`).slice(0, 44), { x: sideX, y, size: 6.4, font: bold, color: COLORS.warn });
  y -= 9.5;
  const totalChase = Math.round((ctx.electrical.totals.chaseM + ctx.plumbing.totals.chaseM) * 10) / 10;
  const ringCount = ctx.electrical.circuits.filter((c) => c.topology === "ring_final" && c.ringClosed).length;
  const isJpHeader = std.plumbingTopology === "jp_header_star";
  const mepBom = buildMepBom({
    electrical: ctx.electrical,
    plumbing: ctx.plumbing,
    heating: ctx.heating ?? undefined,
    market: ctx.market,
    units: ctx.units,
  });
  const mepLines = [
    `Volt: ${ctx.electrical.voltage}V | Peak: ${ctx.electrical.totals.demandA}A | AC: ${ctx.electrical.settings.acType}`,
    `Wire: ${std.wireColorsPdf}`,
    ringCount > 0
      ? `Topology: 13A Ring (${ringCount}x32A) | Chasing: ${std.wallChasingAllowed ? `${totalChase}m` : "PROHIBITED"}`
      : `Topology: Radial | Chasing: ${std.wallChasingAllowed ? `${totalChase}m` : "PROHIBITED"}`,
    `Conduit: ${ctx.electrical.totals.conduitM}m | Cat6: ${ctx.electrical.totals.cat6M}m | Foil: ${foilCrossings.length} | W/P: ${waterCrossings.length}`,
    isJpHeader
      ? `Water: JP Header PEX (${ctx.plumbing.totals.coldPipeM}/${ctx.plumbing.totals.hotPipeM}m) | Drain: ${Math.round((ctx.plumbing.totals.drain50M + ctx.plumbing.totals.drain110M) * 10) / 10}m`
      : `Cold/Hot: ${ctx.plumbing.totals.coldPipeM}/${ctx.plumbing.totals.hotPipeM}m | Drain: ${Math.round((ctx.plumbing.totals.drain50M + ctx.plumbing.totals.drain110M) * 10) / 10}m`,
    `MEP Est: ${mepBom.currency} ${Math.round(mepBom.totalLow).toLocaleString("en")}-${Math.round(mepBom.totalHigh).toLocaleString("en")}`,
  ];
  if (ctx.heating?.enabled) {
    mepLines.push(
      `UFH: ${ctx.heating.totals.manifoldPorts}-port (${ctx.heating.totals.loopCount} loops, ${ctx.heating.totals.pipeLengthM}m)`,
    );
  }
  for (const line of mepLines) {
    page.drawText(toPdfSafeText(line).slice(0, 48), { x: sideX, y, size: 6.2, font, color: COLORS.ink });
    y -= 9.0;
  }

  // Build legend items first so we know exact legend height to prevent any overlap
  const legendItems: Array<{ label: string; color: ReturnType<typeof rgb>; dashed?: boolean; circle?: boolean }> = [
    { label: ringCount > 0 ? "DB / 13A Ring Final (32A MCB)" : "DB / Strong Power (C1..Cn)", color: COLORS.warn },
    ...(ringCount > 0 ? [{ label: "Ring Final Return Leg", color: ringReturnCol, dashed: true }] : []),
    { label: "NET / Weak Current Cat6", color: COLORS.violet, dashed: true },
    { label: "HVAC Refrigerant / AC-OD", color: hvacCol, dashed: true },
    {
      label: isJpHeader
        ? "HDR / JP Header Star PEX"
        : std.region === "SG"
          ? "PUB SS 636 Box-up Water"
          : "Cold (P-COLD) / Hot (P-HOT)",
      color: COLORS.blue,
    },
    { label: "Drain Stack & Waste (P-DRAIN)", color: COLORS.teal, dashed: true },
    { label: allRisers.length > 0 ? "ER/PR Vertical Riser Shaft" : "UFH Supply & Return Tails", color: allRisers.length > 0 ? COLORS.warn : COLORS.heat, circle: allRisers.length > 0 },
  ];
  const legendH = 18 + legendItems.length * 11.5;
  const minTableY = margin + 12 + legendH + 12;

  // Compact DB Circuit Schedule Table (ID | Purpose | MCB | mm2 | RCD | Load)
  y -= 4;
  if (y > minTableY + 24 && ctx.electrical.circuits.length > 0) {
    page.drawText(`DB CIRCUIT SCHEDULE (${ctx.electrical.circuits.length})`, { x: sideX, y, size: 6.8, font: bold, color: COLORS.accent });
    y -= 9.5;
    const colPurpose = sideX + 20;
    const colMcb = sideX + Math.min(82, sidebarW * 0.42);
    const colWire = colMcb + 26;
    const colRcd = colWire + 26;
    const colLoad = colRcd + 25;

    page.drawText("ID", { x: sideX, y, size: 5.8, font: bold, color: COLORS.muted });
    page.drawText("Purpose", { x: colPurpose, y, size: 5.8, font: bold, color: COLORS.muted });
    page.drawText("MCB", { x: colMcb, y, size: 5.8, font: bold, color: COLORS.muted });
    page.drawText("mm2", { x: colWire, y, size: 5.8, font: bold, color: COLORS.muted });
    page.drawText("RCD", { x: colRcd, y, size: 5.8, font: bold, color: COLORS.muted });
    page.drawText("Load", { x: colLoad, y, size: 5.8, font: bold, color: COLORS.muted });
    y -= 2.5;
    page.drawLine({ start: { x: sideX, y }, end: { x: sideX + sidebarW - 8, y }, thickness: 0.5, color: COLORS.line });
    y -= 7.5;

    const rowStep = 8.4;
    const maxRows = Math.max(1, Math.floor((y - minTableY) / rowStep));
    const totalCircuits = ctx.electrical.circuits.length;
    const showCount = totalCircuits > maxRows ? Math.max(1, maxRows - 1) : totalCircuits;

    for (let i = 0; i < showCount; i++) {
      const c = ctx.electrical.circuits[i];
      const purpose = circuitPurposeShortPdf(c.cls, c.topology).slice(0, 10);
      page.drawText(toPdfSafeText(c.id), { x: sideX, y, size: 5.8, font: bold, color: circuitPdfColor(c.cls) });
      page.drawText(toPdfSafeText(purpose), { x: colPurpose, y, size: 5.8, font, color: COLORS.ink });
      page.drawText(`${c.breakerA}A`, { x: colMcb, y, size: 5.8, font, color: COLORS.ink });
      page.drawText(`${c.cableMm2}`, { x: colWire, y, size: 5.8, font, color: COLORS.ink });
      page.drawText(c.rcd ? "30mA" : "-", { x: colRcd, y, size: 5.8, font, color: c.rcd ? COLORS.teal : COLORS.muted });
      page.drawText(`${c.loadW}W`, { x: colLoad, y, size: 5.8, font, color: COLORS.ink });
      y -= rowStep;
    }
    if (totalCircuits > showCount) {
      page.drawText(`+${totalCircuits - showCount} more circuits (see full BOM)`, { x: sideX, y, size: 5.6, font, color: COLORS.muted });
    }
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, legendItems);
}

function drawCabinetFrontElevation(
  page: PDFPage,
  spec: CabinetSpec,
  index: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  units: Units,
  font: PDFFont,
  bold: PDFFont,
): void {
  const padTop = 18;
  const padBot = 20;
  const padSide = 16;
  const availW = boxW - padSide * 2;
  const availH = boxH - padTop - padBot;
  const scale = Math.min(availW / spec.widthMm, availH / spec.heightMm);
  const drawW = spec.widthMm * scale;
  const drawH = spec.heightMm * scale;
  const x0 = boxX + (boxW - drawW) / 2;
  const y0 = boxY + padBot;

  // Frame box
  page.drawRectangle({ x: boxX, y: boxY, width: boxW, height: boxH, borderColor: COLORS.line, borderWidth: 0.6, color: rgb(1, 1, 1) });
  const title = `E${index + 1}: ${CABINET_KIND_LABEL[spec.kind].en} (${spec.id})`;
  page.drawText(toPdfSafeText(title).slice(0, 34), { x: boxX + 6, y: boxY + boxH - 11, size: 7, font: bold, color: COLORS.accent });

  // Outer cabinet carcass
  page.drawRectangle({ x: x0, y: y0, width: drawW, height: drawH, borderColor: COLORS.ink, borderWidth: 1.0, color: rgb(0.96, 0.94, 0.90) });

  // Toe-kick
  const kickH = spec.toeKickMm * scale;
  if (kickH > 1) {
    page.drawRectangle({ x: x0, y: y0, width: drawW, height: kickH, color: rgb(0.84, 0.80, 0.74), borderColor: COLORS.ink, borderWidth: 0.5 });
  }

  // Zones (bays, dividers, shelves, drawers, rods)
  const totalRatio = spec.zones.reduce((s, z) => s + z.widthRatio, 0) || 1;
  let curX = x0;
  const bodyY0 = y0 + kickH;
  const bodyH = Math.max(4, drawH - kickH);

  for (let zi = 0; zi < spec.zones.length; zi++) {
    const z = spec.zones[zi];
    const zw = (z.widthRatio / totalRatio) * drawW;
    if (zi > 0) {
      page.drawLine({ start: { x: curX, y: bodyY0 }, end: { x: curX, y: y0 + drawH }, thickness: 0.7, color: COLORS.ink });
    }
    const drawerCount = z.drawers ?? 0;
    const shelfCount = z.shelves ?? 0;
    const rodCount = z.hangingRods ?? 0;

    // Drawers at bottom of bay
    const drawerBandH = drawerCount > 0 ? Math.min(bodyH * 0.45, drawerCount * 180 * scale) : 0;
    if (drawerCount > 0) {
      const dh = drawerBandH / drawerCount;
      for (let d = 0; d < drawerCount; d++) {
        const dy = bodyY0 + d * dh;
        page.drawRectangle({ x: curX + 1.5, y: dy + 1, width: Math.max(2, zw - 3), height: Math.max(2, dh - 2), borderColor: COLORS.muted, borderWidth: 0.5, color: rgb(0.92, 0.89, 0.84) });
        // Handle bar
        page.drawLine({ start: { x: curX + zw * 0.35, y: dy + dh / 2 }, end: { x: curX + zw * 0.65, y: dy + dh / 2 }, thickness: 0.9, color: COLORS.ink });
      }
    }

    // Shelves in upper zone
    const upperY0 = bodyY0 + drawerBandH;
    const upperH = Math.max(2, bodyH - drawerBandH);
    if (shelfCount > 0) {
      for (let s = 1; s <= shelfCount; s++) {
        const sy = upperY0 + (upperH * s) / (shelfCount + 1);
        page.drawLine({ start: { x: curX + 1, y: sy }, end: { x: curX + zw - 1, y: sy }, thickness: 0.55, color: COLORS.muted });
      }
    }

    // Hanging rods (dashed)
    if (rodCount > 0) {
      for (let r = 0; r < rodCount; r++) {
        const ry = upperY0 + upperH * (rodCount === 1 ? 0.84 : r === 0 ? 0.86 : 0.44);
        page.drawLine({ start: { x: curX + 2, y: ry }, end: { x: curX + zw - 2, y: ry }, thickness: 1.0, color: COLORS.accent, dashArray: [2, 1.5] });
      }
    }

    curX += zw;
  }

  // Width & Height dimension labels
  const dimsText = toPdfSafeText(fmtDims([spec.widthMm / 1000, spec.depthMm / 1000, spec.heightMm / 1000], units));
  drawCenteredText(page, font, `W x D x H: ${dimsText}`, boxX + boxW / 2, boxY + 8, 6.2, COLORS.muted);
}

/** Draw a single scaled room wall elevation (A/B/C/D) inside a PDF box cell. */
function drawRoomWallElevationPdfCell(
  page: PDFPage,
  elev: RoomWallElevation,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  font: PDFFont,
  bold: PDFFont,
): void {
  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    borderColor: COLORS.line,
    borderWidth: 0.6,
    color: rgb(1, 1, 1),
  });
  const roomEn = toPdfSafeText(elev.roomName.en || elev.roomId);
  const title = `${elev.dxfTag} - ${roomEn} (${elev.wallFinish.code})`;
  page.drawText(toPdfSafeText(title).slice(0, 42), { x: boxX + 6, y: boxY + boxH - 11, size: 6.8, font: bold, color: COLORS.accent });

  const padTop = 18;
  const padBot = 20;
  const padSide = 22;
  const sc = Math.min((boxW - padSide * 2) / Math.max(800, elev.lengthMm), (boxH - padTop - padBot) / Math.max(2000, elev.ceilingHeightMm));
  const wPt = elev.lengthMm * sc;
  const hPt = elev.ceilingHeightMm * sc;
  const wx0 = boxX + (boxW - wPt) / 2;
  const wy0 = boxY + padBot;

  page.drawRectangle({ x: wx0, y: wy0, width: wPt, height: hPt, borderColor: COLORS.ink, borderWidth: 0.9, color: rgb(0.985, 0.98, 0.965) });
  // Ceiling drop soffit
  if (elev.ceilingDropMm > 0) {
    const dropPt = elev.ceilingDropMm * sc;
    page.drawRectangle({ x: wx0, y: wy0 + hPt - dropPt, width: wPt, height: dropPt, color: rgb(0.90, 0.92, 0.95), borderColor: COLORS.blue, borderWidth: 0.5 });
  }
  // Openings with mullions
  for (const op of elev.openings) {
    const ox = wx0 + op.s0Mm * sc;
    const ow = Math.max(4, op.widthMm * sc);
    const oy = wy0 + op.bottomMm * sc;
    const oh = Math.max(4, op.heightMm * sc);
    page.drawRectangle({
      x: ox,
      y: oy,
      width: ow,
      height: oh,
      color: op.kind === "window" ? rgb(0.86, 0.94, 0.99) : rgb(0.94, 0.90, 0.84),
      borderColor: op.kind === "window" ? COLORS.blue : COLORS.ink,
      borderWidth: 0.7,
    });
    for (let c = 1; c < Math.max(1, op.mullionCols); c++) {
      const mx = ox + (ow * c) / op.mullionCols;
      page.drawLine({ start: { x: mx, y: oy }, end: { x: mx, y: oy + oh }, thickness: 0.5, color: COLORS.ink });
    }
  }
  // Cabinets
  for (const cab of elev.cabinets) {
    const cx = wx0 + cab.s0Mm * sc;
    const cw = Math.max(4, cab.widthMm * sc);
    const ch = Math.max(4, cab.heightMm * sc);
    page.drawRectangle({ x: cx, y: wy0, width: cw, height: ch, color: rgb(0.93, 0.90, 0.85), borderColor: COLORS.ink, borderWidth: 0.7 });
  }
  // MEP points + mm leaders
  for (const pt of elev.mepPoints.slice(0, 8)) {
    const px = wx0 + pt.sMm * sc;
    const py = wy0 + pt.heightMm * sc;
    const c = pt.isPlumbing ? COLORS.blue : COLORS.warn;
    page.drawLine({ start: { x: px, y: wy0 }, end: { x: px, y: py }, thickness: 0.4, color: c, dashArray: [2, 2] });
    page.drawCircle({ x: px, y: py, size: 2.2, color: c });
    page.drawText(`${pt.code}+${pt.heightMm}`, { x: Math.min(wx0 + wPt - 22, px + 3), y: py + 1.5, size: 4.8, font, color: c });
  }

  const footer = `W=${elev.lengthMm}mm | H=${elev.ceilingHeightMm}mm / Clear ${elev.clearCeilingHeightMm}mm | MEP:${elev.mepPoints.length}`;
  drawCenteredText(page, font, footer, boxX + boxW / 2, boxY + 8, 5.8, COLORS.muted);
}

function renderSheet06CabinetsElevations(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
  metaOverride?: SheetMeta,
): void {
  const frame = setupSheetFrame(doc, metaOverride ?? CONSTRUCTION_SHEETS[5], ctx, pageSize, font, bold);
  const { page, sideX, sidebarW, headerY, margin, vpX, vpY, vpW, vpH } = frame;

  // Top 40% of viewport: Key Plan showing cabinet locations / elevation callouts
  const keyH = vpH * 0.40;
  const elevH = vpH - keyH - 8;
  const keyVp = createViewportTransform(ctx.fp, vpX + 4, vpY + elevH + 6, vpW - 8, keyH - 4, 0.9);
  drawBasePlan(page, ctx, keyVp, { fillRooms: false, fadeWalls: true });

  const cabinets = ctx.cabinets?.items ?? [];
  for (let i = 0; i < cabinets.length; i++) {
    const cab = cabinets[i];
    const poly = cabinetFootprint(cab);
    if (poly) {
      drawPolygonPath(page, poly.map(keyVp.toPdf), {
        fill: rgb(0.80, 0.90, 0.82),
        stroke: COLORS.accent,
        strokeWidth: 1.0,
      });
      const c = keyVp.toPdf({ x: cab.worldPos!.x, z: cab.worldPos!.z });
      drawCenteredText(page, bold, `E${i + 1}`, c.x, c.y, 6.2, COLORS.ink);
    }
  }
  drawScaleBar(page, font, keyVp, ctx.units);
  drawNorthArrow(page, font, bold, keyVp.vpX + keyVp.vpW - 22, keyVp.vpY + 24, 10, ctx.northDeg);

  // Bottom 58% of viewport: Scaled Elevation Grid (up to 4 cabinets, or 2 key room wall elevations)
  if (cabinets.length > 0) {
    const shown = cabinets.slice(0, 4);
    const cols = shown.length === 1 ? 1 : 2;
    const rows = shown.length > 2 ? 2 : 1;
    const cellW = (vpW - 14 - (cols - 1) * 6) / cols;
    const cellH = (elevH - 10 - (rows - 1) * 6) / rows;
    shown.forEach((cab, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const bx = vpX + 7 + col * (cellW + 6);
      const by = vpY + elevH - 4 - (row + 1) * cellH - row * 6;
      drawCabinetFrontElevation(page, cab, idx, bx, by, cellW, cellH, ctx.units, font, bold);
    });
  } else {
    // Draw real 4-way A/B/C/D elevations for primary room when no custom cabinets are configured
    const primaryRoom = ctx.model.rooms.find((r) => r.kind === "living") ?? ctx.model.rooms[0];
    const allElevs = buildAllRoomElevations({
      fp: ctx.fp,
      placements: ctx.placements,
      lookup: ctx.lookup,
      finishes: ctx.finishes,
      surfaceFinishes: ctx.surfaceFinishes,
      ceilingWall: ctx.ceilingWall,
      cabinets: ctx.cabinets,
      openings: ctx.openings,
      elecPlan: ctx.electrical,
      plumbPlan: ctx.plumbing,
      ceilingH: ctx.ceilingH,
    });
    const roomElev = allElevs.find((e) => e.roomId === primaryRoom?.id) ?? allElevs[0];
    if (roomElev) {
      const cols = 2;
      const rows = 2;
      const cellW = (vpW - 14 - 6) / cols;
      const cellH = (elevH - 10 - 6) / rows;
      roomElev.ordered.forEach((elev, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const bx = vpX + 7 + col * (cellW + 6);
        const by = vpY + elevH - 4 - (row + 1) * cellH - row * 6;
        drawRoomWallElevationPdfCell(page, elev, bx, by, cellW, cellH, font, bold);
      });
    }
  }

  // Sidebar: Custom Cabinet / Wall Elevation Schedule
  let y = headerY - 16;
  page.drawText("CABINET & ELEVATION SCHEDULE", { x: sideX, y, size: 8, font: bold, color: COLORS.accent });
  y -= 13;

  if (cabinets.length > 0) {
    const bom = buildCabinetBom(ctx.cabinets!, ctx.market);
    for (let i = 0; i < Math.min(cabinets.length, 8); i++) {
      const c = cabinets[i];
      page.drawText(`E${i + 1} ${CABINET_KIND_LABEL[c.kind].en} (${c.widthMm}x${c.heightMm}x${c.depthMm})`, { x: sideX, y, size: 6.9, font: bold, color: COLORS.ink });
      y -= 9.5;
      page.drawText(
        `${toPdfSafeText(BOARD_MATERIAL_LABEL[c.material].en).slice(0, 18)} | ${toPdfSafeText(DOOR_STYLE_LABEL[c.doorStyle].en).slice(0, 14)}`,
        { x: sideX + 4, y, size: 6.3, font, color: COLORS.muted },
      );
      y -= 10.5;
    }
    y -= 3;
    page.drawLine({ start: { x: sideX, y: y + 6 }, end: { x: sideX + sidebarW - 8, y: y + 6 }, thickness: 0.7, color: COLORS.ink });
    const totals = [
      `Total Cabinets: ${bom.totalCabinets} (${bom.totalPanels} panels)`,
      `2D Cut Sheets: ${bom.totalSheets} (${bom.layout.overallUtilizationPct}% util.)`,
      `PUR Edge Banding: ${bom.totalEdgeBandingM} m`,
      `Hardware: ${toPdfSafeText(HARDWARE_TIER_LABEL[cabinets[0].hardwareTier].en).slice(0, 26)}`,
      `Flat-Pack: ${bom.flatPackCbm} m3 / ${bom.flatPackWeightKg} kg`,
    ];
    for (const t of totals) {
      page.drawText(t, { x: sideX, y: y - 4, size: 6.9, font, color: COLORS.ink });
      y -= 10.5;
    }
  } else {
    const notes = [
      "No custom cabinets configured yet.",
      "Showing standard interior wall elevations:",
      `- Ceiling slab height: ${ctx.ceilingH.toFixed(2)} m`,
      "- Baseboard / skirting datum: +80 mm",
      "- General socket datum: +300 mm",
      "- Light switch datum: +1300 mm",
      "Configure cabinets in Cabinet Studio",
      "to populate cutlists & elevations.",
    ];
    for (const n of notes) {
      page.drawText(n, { x: sideX, y, size: 7, font, color: COLORS.ink });
      y -= 11;
    }
  }

  drawLegendBox(page, font, bold, sideX, margin + 12, sidebarW - 8, [
    { label: "Cabinet Footprint / Carcass", color: COLORS.accent },
    { label: "Shelves & Drawer Fronts", color: COLORS.muted },
    { label: "Hanging Rod / Cove Datum", color: COLORS.gold, dashed: true },
  ]);
}

/**
 * Export the complete Construction Drawing Pack as a multi-page PDF (Uint8Array) using pdf-lib.
 * Single-level apartments emit 6 sheets (A-01..A-06); multi-story villas expand Sheet 01 & Sheet 02
 * into per-floor sheets (A-01-B1, A-01-1F, A-01-2F..., A-02-B1, A-02-1F...) with 2D stairs & void hatching.
 */
export async function exportConstructionPackPdf(input: SheetPackInput): Promise<Uint8Array> {
  const ctx = resolveContext(input);
  const multiLevels = getSortedMultiLevels(ctx.levels);
  const summary = buildSheetPackSummary(input);
  const pageSize = input.pageSize ?? "A4";
  const doc = await PDFDocument.create();
  doc.setTitle(`${ctx.projectName} - ${summary.sheetCount}-Sheet Construction Drawing Pack`);
  doc.setCreator("Kanshan Home (kanshan-home)");
  doc.setProducer("pdf-lib (MIT)");

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  if (!multiLevels.length) {
    renderSheet01Dimensions(doc, ctx, pageSize, font, bold);
    renderSheet02Layout(doc, ctx, pageSize, font, bold);
    renderSheet03Tiling(doc, ctx, pageSize, font, bold);
    renderSheet04CeilingLighting(doc, ctx, pageSize, font, bold);
    renderSheet05Mep(doc, ctx, pageSize, font, bold);
    renderSheet06CabinetsElevations(doc, ctx, pageSize, font, bold);
    if (input.includeRoomElevationPages) {
      appendRoomElevationPages(doc, ctx, pageSize, font, bold);
    }
    return doc.save();
  }

  // Multi-floor villa pack: per-floor Sheet 01 (Dimensions/Stairs/Voids) + per-floor Sheet 02 (Layout) + Sheets 03/04 + per-floor Sheet 05 (MEP) + Sheet 06
  const dimMetas = summary.sheets.filter((s) => s.id === "dimensions");
  const layMetas = summary.sheets.filter((s) => s.id === "layout");
  const mepMetas = summary.sheets.filter((s) => s.id === "mep");
  const fixedMeta = (id: SheetId) => summary.sheets.find((s) => s.id === id);

  for (let i = 0; i < multiLevels.length; i++) {
    const lvl = multiLevels[i];
    const lvlFp = resolveLevelFloorplan(ctx.fp, ctx.levels, lvl.levelIndex);
    const lvlModel = fromFloorplan(lvlFp, { includeInferredWindows: true });
    const lvlCtx: ResolvedPackContext = {
      ...ctx,
      fp: lvlFp,
      model: lvlModel,
      ceilingH: lvl.ceilingHeightM,
      placements: filterPlacementsForLevel(ctx.placements, lvl.levelIndex),
      cabinets: ctx.cabinets ? { ...ctx.cabinets, items: filterCabinetsForLevel(ctx.cabinets, lvl.levelIndex) } : undefined,
      renovation: lvl.levelIndex === 0 ? ctx.renovation : undefined,
    };
    renderSheet01Dimensions(doc, lvlCtx, pageSize, font, bold, dimMetas[i], lvl.levelIndex);
  }

  for (let i = 0; i < multiLevels.length; i++) {
    const lvl = multiLevels[i];
    const lvlFp = resolveLevelFloorplan(ctx.fp, ctx.levels, lvl.levelIndex);
    const lvlModel = fromFloorplan(lvlFp, { includeInferredWindows: true });
    const lvlCtx: ResolvedPackContext = {
      ...ctx,
      fp: lvlFp,
      model: lvlModel,
      ceilingH: lvl.ceilingHeightM,
      placements: filterPlacementsForLevel(ctx.placements, lvl.levelIndex),
      cabinets: ctx.cabinets ? { ...ctx.cabinets, items: filterCabinetsForLevel(ctx.cabinets, lvl.levelIndex) } : undefined,
    };
    renderSheet02Layout(doc, lvlCtx, pageSize, font, bold, layMetas[i], lvl.levelIndex);
  }

  renderSheet03Tiling(doc, ctx, pageSize, font, bold, fixedMeta("tiling"));
  renderSheet04CeilingLighting(doc, ctx, pageSize, font, bold, fixedMeta("ceiling_lighting"));

  for (let i = 0; i < multiLevels.length; i++) {
    const lvl = multiLevels[i];
    const lvlFp = resolveLevelFloorplan(ctx.fp, ctx.levels, lvl.levelIndex);
    const lvlModel = fromFloorplan(lvlFp, { includeInferredWindows: true });
    const lvlPlacements = filterPlacementsForLevel(ctx.placements, lvl.levelIndex);
    const lvlCabinets = ctx.cabinets ? { ...ctx.cabinets, items: filterCabinetsForLevel(ctx.cabinets, lvl.levelIndex) } : undefined;
    const lvlElec =
      lvl.levelIndex === 0
        ? ctx.electrical
        : electricalPlan({
            fp: lvlFp,
            placements: lvlPlacements,
            utilityPoints: ctx.utilityPoints,
            settings: ctx.electricSettings,
            market: ctx.market,
            lookup: ctx.lookup,
            levels: ctx.levels,
          });
    const lvlPlumb =
      lvl.levelIndex === 0
        ? ctx.plumbing
        : plumbingPlan({
            fp: lvlFp,
            utilityPoints: ctx.utilityPoints,
            settings: ctx.electricSettings,
            market: ctx.market,
            levels: ctx.levels,
          });
    const lvlHeat =
      lvl.levelIndex === 0
        ? ctx.heating
        : ctx.electricSettings?.heating?.enabled
          ? heatingPlan({
              fp: lvlFp,
              market: ctx.market,
              settings: ctx.electricSettings.heating,
              utilityPoints: ctx.utilityPoints,
              shelterRoomId: ctx.electricSettings.shelterRoomId,
              placements: lvlPlacements,
              cabinets: lvlCabinets,
              lookup: ctx.lookup,
            })
          : null;
    const lvlCtx: ResolvedPackContext = {
      ...ctx,
      fp: lvlFp,
      model: lvlModel,
      ceilingH: lvl.ceilingHeightM,
      placements: lvlPlacements,
      cabinets: lvlCabinets,
      electrical: lvlElec,
      plumbing: lvlPlumb,
      heating: lvlHeat,
    };
    renderSheet05Mep(doc, lvlCtx, pageSize, font, bold, mepMetas[i]);
  }

  renderSheet06CabinetsElevations(doc, ctx, pageSize, font, bold, fixedMeta("cabinets_elevations"));

  if (input.includeRoomElevationPages) {
    appendRoomElevationPages(doc, ctx, pageSize, font, bold);
  }

  return doc.save();
}

function appendRoomElevationPages(
  doc: PDFDocument,
  ctx: ResolvedPackContext,
  pageSize: "A4" | "A3",
  font: PDFFont,
  bold: PDFFont,
): void {
  const roomElevs = buildAllRoomElevations({
    fp: ctx.fp,
    placements: ctx.placements,
    lookup: ctx.lookup,
    finishes: ctx.finishes,
    surfaceFinishes: ctx.surfaceFinishes,
    ceilingWall: ctx.ceilingWall,
    cabinets: ctx.cabinets,
    openings: ctx.openings,
    elecPlan: ctx.electrical,
    plumbPlan: ctx.plumbing,
    ceilingH: ctx.ceilingH,
  });
  for (let ri = 0; ri < roomElevs.length; ri++) {
    const re = roomElevs[ri];
    const roomEn = toPdfSafeText(re.roomName.en || re.roomId);
    const elevMeta: SheetMeta = {
      index: 7 + ri,
      sheetNo: `EL-${String(ri + 1).padStart(2, "0")}`,
      code: `EL-${String(ri + 1).padStart(2, "0")}`,
      id: "cabinets_elevations",
      title: tr(`${roomEn} 4-Way Elevations`, `${re.roomName["zh-Hans"]} 四向立面图`, `${re.roomName["zh-Hant"]} 四向立面圖`, `${re.roomName.ja} 4方向立面図`),
      pdfTitle: `ELEVATION SHEET EL-${String(ri + 1).padStart(2, "0")} - ${roomEn.toUpperCase()} (A-NORTH / B-SOUTH / C-EAST / D-WEST)`,
    };
    const frame = setupSheetFrame(doc, elevMeta, ctx, pageSize, font, bold);
    const { page, sideX, headerY, vpX, vpY, vpW, vpH } = frame;
    const cellW = (vpW - 18) / 2;
    const cellH = (vpH - 18) / 2;
    re.ordered.forEach((elev, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = vpX + 6 + col * (cellW + 6);
      const by = vpY + vpH - 6 - (row + 1) * cellH - row * 6;
      drawRoomWallElevationPdfCell(page, elev, bx, by, cellW, cellH, font, bold);
    });
    let y = headerY - 14;
    page.drawText(`ROOM: ${roomEn}`, { x: sideX, y, size: 8, font: bold, color: COLORS.ink });
    y -= 13;
    for (const elev of re.ordered) {
      page.drawText(`${elev.dxfTag}: ${elev.lengthMm}x${elev.ceilingHeightMm}mm`, { x: sideX, y, size: 6.8, font: bold, color: COLORS.accent });
      y -= 9.5;
      page.drawText(`  Clear: ${elev.clearCeilingHeightMm}mm | ${elev.wallFinish.code}`, { x: sideX, y, size: 6.2, font, color: COLORS.muted });
      y -= 9;
      page.drawText(`  Openings: ${elev.openings.length} | Cab: ${elev.cabinets.length} | MEP: ${elev.mepPoints.length}`, { x: sideX, y, size: 6.2, font, color: COLORS.ink });
      y -= 11;
    }
  }
}

/** Item #170: Standalone multi-page Room 4-Way Wall Elevation (A/B/C/D) PDF exporter. */
export async function exportRoomElevationsPdf(input: SheetPackInput): Promise<Uint8Array> {
  const ctx = resolveContext(input);
  const pageSize = input.pageSize ?? "A4";
  const doc = await PDFDocument.create();
  doc.setTitle(`${ctx.projectName} - Room 4-Way Wall Elevations (A/B/C/D)`);
  doc.setCreator("Kanshan Home Engineering");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const roomElevs = buildAllRoomElevations({
    fp: ctx.fp,
    placements: ctx.placements,
    lookup: ctx.lookup,
    finishes: ctx.finishes,
    surfaceFinishes: ctx.surfaceFinishes,
    ceilingWall: ctx.ceilingWall,
    cabinets: ctx.cabinets,
    openings: ctx.openings,
    elecPlan: ctx.electrical,
    plumbPlan: ctx.plumbing,
    ceilingH: ctx.ceilingH,
  });

  for (let ri = 0; ri < roomElevs.length; ri++) {
    const re = roomElevs[ri];
    const roomEn = toPdfSafeText(re.roomName.en || re.roomId);
    const elevMeta: SheetMeta = {
      index: ri + 1,
      sheetNo: `${String(ri + 1).padStart(2, "0")}/${String(roomElevs.length).padStart(2, "0")}`,
      code: `EL-${String(ri + 1).padStart(2, "0")}`,
      id: "cabinets_elevations",
      title: tr(`${roomEn} 4-Way Elevations`, `${re.roomName["zh-Hans"]} 四向立面图`, `${re.roomName["zh-Hant"]} 四向立面圖`, `${re.roomName.ja} 4方向立面図`),
      pdfTitle: `ELEVATION ${String(ri + 1).padStart(2, "0")}/${String(roomElevs.length).padStart(2, "0")} - ${roomEn.toUpperCase()} (A/B/C/D)`,
    };
    const frame = setupSheetFrame(doc, elevMeta, ctx, pageSize, font, bold);
    const { page, sideX, headerY, vpX, vpY, vpW, vpH } = frame;
    const cellW = (vpW - 18) / 2;
    const cellH = (vpH - 18) / 2;
    re.ordered.forEach((elev, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = vpX + 6 + col * (cellW + 6);
      const by = vpY + vpH - 6 - (row + 1) * cellH - row * 6;
      drawRoomWallElevationPdfCell(page, elev, bx, by, cellW, cellH, font, bold);
    });
    let y = headerY - 14;
    page.drawText(`ROOM: ${roomEn} (${re.areaM2} m2)`, { x: sideX, y, size: 7.8, font: bold, color: COLORS.ink });
    y -= 13;
    for (const elev of re.ordered) {
      page.drawText(`${elev.dxfTag}: W=${elev.lengthMm} H=${elev.ceilingHeightMm}mm`, { x: sideX, y, size: 6.6, font: bold, color: COLORS.accent });
      y -= 9;
      page.drawText(`  Clear: ${elev.clearCeilingHeightMm}mm | ${elev.wallFinish.code}`, { x: sideX, y, size: 6.1, font, color: COLORS.muted });
      y -= 9;
      const mepSummary = elev.mepPoints.slice(0, 4).map((p) => `${p.code}:${p.heightMm}`).join(" ");
      if (mepSummary) {
        page.drawText(`  MEP(mm): ${mepSummary}`.slice(0, 36), { x: sideX, y, size: 5.8, font, color: COLORS.warn });
        y -= 9;
      }
      y -= 3;
    }
  }

  return doc.save();
}

// ---------- Layered Construction Pack ASCII DXF Exporter ----------

type PackDxfLayer = { name: string; color: number; linetype?: string };

export const CONSTRUCTION_PACK_DXF_LAYERS: PackDxfLayer[] = [
  { name: "0", color: 7 },
  { name: "A-WALL", color: 7 },
  { name: "S-WALL", color: 30 },
  { name: "A-ROOM", color: 3 },
  { name: "A-ROOM-TEXT", color: 7 },
  { name: "A-DOOR", color: 1 },
  { name: "A-WIND", color: 4 },
  { name: "A-DIM", color: 8 },
  { name: "A-FURN", color: 2 },
  { name: "A-STAIR", color: 30 },
  { name: "A-VOID", color: 4, linetype: "DASHED" },
  { name: "A-TILE", color: 9 },
  { name: "A-TILE-TEXT", color: 40 },
  { name: "A-CEIL", color: 51 },
  { name: "E-LIGHT", color: 50 },
  { name: "E-POWER", color: 30 },
  { name: "E-ELEC", color: 30 },
  { name: "E-DATA", color: 6 },
  { name: "E-HVAC", color: 4, linetype: "DASHED" },
  { name: "E-SHIELD", color: 9 },
  { name: "P-COLD", color: 5 },
  { name: "P-HOT", color: 1 },
  { name: "P-WATER", color: 5 },
  { name: "P-DRAIN", color: 3 },
  { name: "H-HEAT", color: 10 },
  { name: "A-CAB", color: 3 },
  { name: "A-ELEV", color: 7 },
  { name: "A-TITLE", color: 7 },
  // Stage 11: Demolition/Reconstruction & Structural CAD layers
  { name: "A-DEMO", color: 1, linetype: "DASHED" },
  { name: "A-NEW-WALL", color: 5 },
  { name: "A-STRUCT", color: 6 },
];

function cleanDxfText(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\u4e00-\u9fff\u3040-\u30ff]/g, " ").trim();
}

function fmtDxfNum(n: number): string {
  const v = Math.abs(n) < 1e-9 ? 0 : n;
  return (Math.round(v * 1000) / 1000).toString();
}

class PackDxfBuilder {
  private readonly out: string[] = [];
  private readonly scale: number;

  constructor(unit: "mm" | "m") {
    this.scale = unit === "mm" ? 1000 : 1;
  }

  private x(v: number): number {
    return v * this.scale;
  }
  private y(v: number): number {
    return -v * this.scale;
  }
  private len(v: number): number {
    return v * this.scale;
  }

  pair(code: number, value: string | number): void {
    this.out.push(String(code), typeof value === "number" ? fmtDxfNum(value) : value);
  }

  line(layer: string, a: Pt, b: Pt): void {
    this.pair(0, "LINE");
    this.pair(8, layer);
    this.pair(10, this.x(a.x));
    this.pair(20, this.y(a.z));
    this.pair(11, this.x(b.x));
    this.pair(21, this.y(b.z));
  }

  lwpolyline(layer: string, pts: Pt[], closed: boolean): void {
    if (pts.length < 2) return;
    this.pair(0, "LWPOLYLINE");
    this.pair(8, layer);
    this.pair(90, pts.length);
    this.pair(70, closed ? 1 : 0);
    for (const p of pts) {
      this.pair(10, this.x(p.x));
      this.pair(20, this.y(p.z));
    }
  }

  point(layer: string, p: Pt): void {
    this.pair(0, "POINT");
    this.pair(8, layer);
    this.pair(10, this.x(p.x));
    this.pair(20, this.y(p.z));
  }

  circle(layer: string, center: Pt, radiusM: number): void {
    this.pair(0, "CIRCLE");
    this.pair(8, layer);
    this.pair(10, this.x(center.x));
    this.pair(20, this.y(center.z));
    this.pair(40, this.len(radiusM));
  }

  arc(layer: string, center: Pt, radiusM: number, startDeg: number, endDeg: number): void {
    this.pair(0, "ARC");
    this.pair(8, layer);
    this.pair(10, this.x(center.x));
    this.pair(20, this.y(center.z));
    this.pair(40, this.len(radiusM));
    this.pair(50, ((startDeg % 360) + 360) % 360);
    this.pair(51, ((endDeg % 360) + 360) % 360);
  }

  text(layer: string, pos: Pt, heightM: number, content: string, rotationDeg = 0): void {
    const clean = cleanDxfText(content);
    if (!clean) return;
    this.pair(0, "TEXT");
    this.pair(8, layer);
    this.pair(10, this.x(pos.x));
    this.pair(20, this.y(pos.z));
    this.pair(40, this.len(heightM));
    this.pair(1, clean);
    if (Math.abs(rotationDeg) > 0.1) this.pair(50, rotationDeg);
  }

  build(dxfUnit: "mm" | "m", bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): string {
    const header: string[] = [];
    const push = (code: number, value: string | number) => {
      header.push(String(code), typeof value === "number" ? fmtDxfNum(value) : value);
    };

    push(0, "SECTION");
    push(2, "HEADER");
    push(9, "$ACADVER");
    push(1, "AC1015");
    push(9, "$INSUNITS");
    push(70, dxfUnit === "mm" ? 4 : 6);
    push(9, "$EXTMIN");
    push(10, this.x(bounds.minX - 2));
    push(20, this.y(bounds.maxZ + 6));
    push(9, "$EXTMAX");
    push(10, this.x(bounds.maxX + 2));
    push(20, this.y(bounds.minZ - 2));
    push(0, "ENDSEC");

    push(0, "SECTION");
    push(2, "TABLES");
    push(0, "TABLE");
    push(2, "LAYER");
    push(70, CONSTRUCTION_PACK_DXF_LAYERS.length);
    for (const layer of CONSTRUCTION_PACK_DXF_LAYERS) {
      push(0, "LAYER");
      push(2, layer.name);
      push(70, 0);
      push(62, layer.color);
      push(6, layer.linetype ?? "CONTINUOUS");
    }
    push(0, "ENDTAB");
    push(0, "ENDSEC");

    push(0, "SECTION");
    push(2, "ENTITIES");

    return [...header, ...this.out, "0", "ENDSEC", "0", "EOF", ""].join("\n");
  }
}

/**
 * Export the complete 6-Sheet Construction Pack as a multi-layer ASCII DXF (parseable by dxf-parser / AutoCAD / LibreCAD).
 * Layers cleanly separate all 6 sheets: Dimensions, Furniture, Floor Tiling, Ceiling & Lighting, MEP & Heating, and Cabinet/Wall Elevations.
 */
export function exportConstructionPackDxf(input: SheetPackInput): string {
  const ctx = resolveContext(input);
  const dxfUnit = input.dxfUnit ?? "mm";
  const dxf = new PackDxfBuilder(dxfUnit);
  const mitres = computeWallMitres(ctx.model);
  const wallById = new Map(ctx.model.walls.map((w) => [w.id, w]));
  const qty = computeQuantities(ctx.model);

  // Sheet 01 Layers: A-ROOM, A-ROOM-TEXT, A-WALL, S-WALL, A-DOOR, A-WIND, A-DIM
  for (const room of ctx.model.rooms) {
    if (room.polygon.length >= 3) {
      dxf.lwpolyline("A-ROOM", room.polygon, true);
      const c = roomInterior(room.polygon);
      dxf.text("A-ROOM-TEXT", { x: c.x - 0.35, z: c.z - 0.08 }, 0.16, room.name[ctx.lang] || room.name.en || room.id);
      dxf.text("A-ROOM-TEXT", { x: c.x - 0.3, z: c.z + 0.16 }, 0.12, fmtArea(room.area, ctx.units));
    }
  }
  for (const mitre of mitres) {
    const wall = wallById.get(mitre.wallId);
    dxf.lwpolyline(wall?.role === "structural" ? "S-WALL" : "A-WALL", mitre.outline, true);
  }
  for (const clue of ctx.model.wallClues ?? ctx.fp.wallClues ?? []) {
    dxf.line("S-WALL", clue.a, clue.b);
  }
  // Stage 11: Red/Blue Demolition & New-Wall + Structural DXF layers
  if (ctx.renovation) {
    for (const w of ctx.renovation.walls) {
      dxf.line(w.kind === "demolish" ? "A-DEMO" : "A-NEW-WALL", w.p1, w.p2);
    }
    for (const el of ctx.renovation.structural) {
      const hw = el.widthMm / 2000;
      const hd = el.depthMm / 2000;
      dxf.lwpolyline(
        "A-STRUCT",
        [
          { x: el.x - hw, z: el.z - hd },
          { x: el.x + hw, z: el.z - hd },
          { x: el.x + hw, z: el.z + hd },
          { x: el.x - hw, z: el.z + hd },
        ],
        true,
      );
      dxf.text("A-STRUCT", { x: el.x, z: el.z }, 0.1, el.kind.toUpperCase());
    }
  }
  for (const op of ctx.model.openings) {
    const geom = openingWorldEndpoints(op, ctx.model);
    if (!geom) continue;
    if (op.kind === "door") {
      dxf.point("A-DOOR", geom.center);
      const swing = op.swingDir ?? 1;
      const leafEnd: Pt = { x: geom.a.x + geom.nx * swing * op.width, z: geom.a.z + geom.nz * swing * op.width };
      dxf.line("A-DOOR", geom.a, leafEnd);
      const angClosed = (Math.atan2(-(geom.b.z - geom.a.z), geom.b.x - geom.a.x) * 180) / Math.PI;
      const angOpen = (Math.atan2(-(leafEnd.z - geom.a.z), leafEnd.x - geom.a.x) * 180) / Math.PI;
      const diff = (((angOpen - angClosed) % 360) + 360) % 360;
      dxf.arc("A-DOOR", geom.a, op.width, diff <= 180 ? angClosed : angOpen, diff <= 180 ? angOpen : angClosed);
    } else {
      dxf.line("A-WIND", geom.a, geom.b);
    }
  }
  for (const dim of computeDimensionChains(ctx.model, { units: ctx.units })) {
    dxf.line("A-DIM", dim.offsetA, dim.offsetB);
    if (dim.kind !== "interior") {
      dxf.line("A-DIM", dim.a, dim.offsetA);
      dxf.line("A-DIM", dim.b, dim.offsetB);
    }
    const mid: Pt = { x: (dim.offsetA.x + dim.offsetB.x) / 2, z: (dim.offsetA.z + dim.offsetB.z) / 2 };
    dxf.text("A-DIM", mid, 0.11, dim.label, dim.orientation === "vertical" ? 90 : 0);
  }

  // Sheet 02 Layer: A-FURN
  for (const p of ctx.placements) {
    const item = ctx.lookup(p.itemId);
    if (!item) continue;
    dxf.lwpolyline("A-FURN", furnitureBox(p, item), true);
    dxf.text("A-FURN", { x: p.x - 0.25, z: p.z }, 0.09, item.name[ctx.lang] || item.name.en);
  }

  // Villa Stage B-2 Layers: A-STAIR & A-VOID (for single or multi-floor plans; multi-floor upper/lower levels laid out cleanly along +X)
  const emitPackStairVoid = (lvlIdx: number, rooms: Room[], offsetX: number) => {
    const sh = (p: Pt): Pt => ({ x: p.x + offsetX, z: p.z });
    const lvl = ctx.levels?.enabled ? ctx.levels.levels.find((l) => l.levelIndex === lvlIdx) : undefined;
    if (lvl?.stairSpec) {
      const spec = lvl.stairSpec;
      const geo = computeStairGeometry(spec, { ceilingHeightM: lvl.ceilingHeightM });
      if (geo.footprintPolygon.length >= 3) {
        dxf.lwpolyline("A-STAIR", geo.footprintPolygon.map(sh), true);
      }
      if (spec.kind === "spiral") {
        const innerR = spec.innerRadiusM ?? 0.12;
        const outerR = spec.outerRadiusM ?? innerR + spec.widthM;
        dxf.circle("A-STAIR", sh(spec.origin), innerR);
        dxf.circle("A-STAIR", sh(spec.origin), outerR);
        dxf.text("A-STAIR", sh({ x: spec.origin.x - 0.25, z: spec.origin.z + outerR + 0.14 }), 0.12, `UP ${geo.riserCount}R`);
      } else {
        const treads = geo.boxes.filter((b) => b.kind === "tread");
        for (const t of treads) {
          const latX = Math.cos(t.rotY);
          const latZ = -Math.sin(t.rotY);
          const hw = t.sx / 2;
          dxf.line("A-STAIR", sh({ x: t.cx - latX * hw, z: t.cz - latZ * hw }), sh({ x: t.cx + latX * hw, z: t.cz + latZ * hw }));
        }
        if (treads.length >= 2) {
          const mid = treads[Math.min(treads.length - 1, Math.max(1, Math.floor(treads.length * 0.45)))];
          dxf.line("A-STAIR", sh({ x: treads[0].cx, z: treads[0].cz }), sh({ x: mid.cx, z: mid.cz }));
          dxf.text("A-STAIR", sh({ x: mid.cx + 0.08, z: mid.cz }), 0.12, `UP ${geo.riserCount}R`);
        }
      }
    }
    for (const v of ctx.levels?.voids ?? []) {
      if (v.polygon.length < 3) continue;
      if (lvlIdx > v.fromLevelIndex && lvlIdx <= v.toLevelIndex) {
        const pts = v.polygon.map(([x, z]) => ({ x, z }));
        dxf.lwpolyline("A-VOID", pts.map(sh), true);
        const xs = pts.map((p) => p.x);
        const zs = pts.map((p) => p.z);
        dxf.line("A-VOID", sh({ x: Math.min(...xs), z: Math.min(...zs) }), sh({ x: Math.max(...xs), z: Math.max(...zs) }));
        dxf.line("A-VOID", sh({ x: Math.max(...xs), z: Math.min(...zs) }), sh({ x: Math.min(...xs), z: Math.max(...zs) }));
        const c = roomInterior(pts);
        dxf.text("A-VOID", sh({ x: c.x - 0.3, z: c.z }), 0.12, "X VOID");
      }
    }
    for (const r of rooms) {
      if (r.kind === "void" && r.polygon.length >= 3) {
        dxf.lwpolyline("A-VOID", r.polygon.map(sh), true);
        const xs = r.polygon.map((p) => p.x);
        const zs = r.polygon.map((p) => p.z);
        dxf.line("A-VOID", sh({ x: Math.min(...xs), z: Math.min(...zs) }), sh({ x: Math.max(...xs), z: Math.max(...zs) }));
        dxf.line("A-VOID", sh({ x: Math.max(...xs), z: Math.min(...zs) }), sh({ x: Math.min(...xs), z: Math.max(...zs) }));
      }
    }
  };

  emitPackStairVoid(0, ctx.model.rooms, 0);
  const multiLevels = getSortedMultiLevels(ctx.levels);
  let maxPackX = ctx.fp.bounds.maxX;
  if (multiLevels.length > 1) {
    let floorOffsetX = Math.max(4, ctx.fp.bounds.maxX - ctx.fp.bounds.minX) + 4.0;
    for (const lvl of multiLevels) {
      if (lvl.levelIndex === 0) continue;
      const lvlFp = resolveLevelFloorplan(ctx.fp, ctx.levels, lvl.levelIndex);
      const lvlModel = fromFloorplan(lvlFp, { includeInferredWindows: true });
      const sh = (p: Pt): Pt => ({ x: p.x + floorOffsetX, z: p.z });
      for (const room of lvlModel.rooms) {
        if (room.polygon.length >= 3) {
          dxf.lwpolyline("A-ROOM", room.polygon.map(sh), true);
          const c = roomInterior(room.polygon);
          dxf.text("A-ROOM-TEXT", sh({ x: c.x - 0.35, z: c.z - 0.08 }), 0.16, room.name[ctx.lang] || room.name.en || room.id);
        }
      }
      for (const mtr of computeWallMitres(lvlModel)) {
        dxf.lwpolyline("A-WALL", mtr.outline.map(sh), true);
      }
      for (const p of filterPlacementsForLevel(ctx.placements, lvl.levelIndex)) {
        const item = ctx.lookup(p.itemId);
        if (!item) continue;
        dxf.lwpolyline("A-FURN", furnitureBox(p, item).map(sh), true);
      }
      emitPackStairVoid(lvl.levelIndex, lvlModel.rooms, floorOffsetX);
      dxf.text("A-TITLE", sh({ x: lvlFp.bounds.minX, z: lvlFp.bounds.maxZ + 0.9 }), 0.16, `${packFloorCode(lvl.levelIndex)} | ${lvl.label[ctx.lang] || lvl.label.en}`);
      maxPackX = Math.max(maxPackX, lvlFp.bounds.maxX + floorOffsetX);
      floorOffsetX += Math.max(4, lvlFp.bounds.maxX - lvlFp.bounds.minX) + 4.0;
    }
  }

  // Sheet 03 Layers: A-TILE, A-TILE-TEXT
  for (const rt of ctx.tiling.rooms) {
    const stride = rt.tiles.length > 200 ? Math.ceil(rt.tiles.length / 180) : 1;
    for (let i = 0; i < rt.tiles.length; i += stride) {
      if (rt.tiles[i].poly.length >= 3) {
        dxf.lwpolyline("A-TILE", rt.tiles[i].poly, true);
      }
    }
    dxf.circle("A-TILE-TEXT", rt.origin, 0.08);
    dxf.text("A-TILE-TEXT", { x: rt.origin.x + 0.1, z: rt.origin.z }, 0.1, `${rt.specCode} ${rt.spec.tileW}x${rt.spec.tileH}`);
  }

  // Sheet 04 Layers: A-CEIL, E-LIGHT (uses live Stage 5 ceilingWall when present, deduplicating overlapping downlights)
  const ceilingStyle = ctx.themeMeta?.ceilingStyle ?? "eyelid_border";
  const dxfCeilByRoom = new Map((ctx.ceilingPlan?.rooms ?? []).map((r) => [r.roomId, r]));
  const dxfCeilingDownlights: { x: number; z: number; roomId: string }[] = [];
  for (const room of ctx.model.rooms) {
    const rc = dxfCeilByRoom.get(room.id);
    if (rc) {
      if (rc.innerPolygon.length >= 3 && rc.config.style !== "flat") {
        dxf.lwpolyline("A-CEIL", rc.innerPolygon, true);
      }
      if (rc.curtainBox) {
        const cb = rc.curtainBox;
        const dm = cb.depthMm / 1000;
        dxf.line(
          "A-CEIL",
          { x: cb.a.x + cb.inward.x * dm, z: cb.a.z + cb.inward.z * dm },
          { x: cb.b.x + cb.inward.x * dm, z: cb.b.z + cb.inward.z * dm },
        );
      }
      const dxfDrawnDownlights: { x: number; z: number; roomId: string }[] = [];
      for (const dl of rc.downlights) {
        dxfDrawnDownlights.push({ x: dl.x, z: dl.z, roomId: room.id });
        dxf.circle("E-LIGHT", { x: dl.x, z: dl.z }, 0.06);
      }
      if (dxfDrawnDownlights.length) {
        dxfCeilingDownlights.push(...dxfDrawnDownlights);
      }
    } else if (room.polygon.length >= 3 && (room.kind === "living" || room.kind === "bedroom" || room.kind === "other")) {
      dxf.lwpolyline("A-CEIL", insetPolygon(room.polygon, 0.35), true);
    }
  }
  for (const pt of ctx.electrical.points.filter((p) => CEIL_DEVICES.has(p.device) || p.device === "switch")) {
    if (
      pt.device === "light" &&
      dxfCeilingDownlights.some((dl) => dl.roomId === pt.roomId && Math.hypot(dl.x - pt.at.x, dl.z - pt.at.z) < 0.6)
    ) {
      continue;
    }
    dxf.circle("E-LIGHT", pt.at, pt.device === "switch" ? 0.06 : 0.11);
    dxf.text("E-LIGHT", { x: pt.at.x + 0.12, z: pt.at.z }, 0.08, pt.device === "switch" ? formatMepElevTag("SW", pt.h) : pt.device.toUpperCase());
  }

  // Sheet 05 Layers: E-POWER, E-LIGHT, E-ELEC, E-DATA, E-HVAC, E-SHIELD, P-COLD, P-HOT, P-WATER, P-DRAIN, H-HEAT
  const emitPackMepSeg = (layer: string, a: Pt, b: Pt) => {
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.005) {
      dxf.circle(layer, a, 0.035);
    } else {
      dxf.line(layer, a, b);
    }
  };
  if (ctx.electrical.panel) {
    dxf.circle("E-ELEC", ctx.electrical.panel.at, 0.14);
    dxf.text("E-ELEC", { x: ctx.electrical.panel.at.x + 0.16, z: ctx.electrical.panel.at.z }, 0.11, formatMepElevTag("DB", ctx.electrical.panel.h || 1.5));
  }
  if (ctx.electrical.networkBox) {
    dxf.circle("E-DATA", ctx.electrical.networkBox.at, 0.12);
    dxf.text("E-DATA", { x: ctx.electrical.networkBox.at.x + 0.14, z: ctx.electrical.networkBox.at.z }, 0.1, formatMepElevTag("NET", ctx.electrical.networkBox.h || 0.4));
  }
  for (const pt of ctx.electrical.points.filter((p) => !CEIL_DEVICES.has(p.device))) {
    const layer = pt.cls === "data" ? "E-DATA" : pt.cls === "lighting" ? "E-LIGHT" : "E-POWER";
    dxf.circle(layer, pt.at, 0.07);
    dxf.text(layer, { x: pt.at.x + 0.09, z: pt.at.z }, 0.07, formatMepElevTag(elecPointShortTag(pt.device), pt.h));
  }
  for (const c of ctx.electrical.circuits) {
    const layer = c.cls === "lighting" ? "E-LIGHT" : "E-POWER";
    for (const seg of c.segments) emitPackMepSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
    for (const seg of c.returnLegSegments ?? []) emitPackMepSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
  }
  if (ctx.electrical.dataRoute) {
    for (const seg of ctx.electrical.dataRoute.segments) emitPackMepSeg("E-DATA", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
  }
  if (ctx.electrical.refrigerant) {
    for (const seg of ctx.electrical.refrigerant.segments) emitPackMepSeg("E-HVAC", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
  }
  for (const od of ctx.electrical.acOutdoors ?? []) {
    dxf.circle("E-HVAC", od.at, 0.16);
    dxf.text("E-HVAC", { x: od.at.x + 0.18, z: od.at.z }, 0.1, "AC-OD");
  }
  for (const riser of ctx.electrical.risers ?? []) {
    dxf.circle("E-ELEC", { x: riser.x, z: riser.z }, 0.13);
    dxf.circle("E-ELEC", { x: riser.x, z: riser.z }, 0.06);
    dxf.text("E-ELEC", { x: riser.x + 0.15, z: riser.z }, 0.08, "E-RISER");
  }
  const packCrossings = detectMepCrossings({
    circuits: ctx.electrical.circuits,
    dataRoute: ctx.electrical.dataRoute,
    plumbingRuns: ctx.plumbing.runs,
  });
  for (const cr of packCrossings) {
    if (cr.kind !== "power_data_bridge") continue;
    dxf.circle("E-SHIELD", { x: cr.x, z: cr.z }, 0.08);
    dxf.text("E-SHIELD", { x: cr.x + 0.1, z: cr.z }, 0.08, "FOIL");
  }
  if (ctx.plumbing.headerBox) {
    dxf.circle("P-WATER", ctx.plumbing.headerBox.at, 0.14);
    dxf.text("P-WATER", { x: ctx.plumbing.headerBox.at.x + 0.16, z: ctx.plumbing.headerBox.at.z }, 0.1, "HDR");
  }
  if (ctx.plumbing.supply) {
    dxf.circle("P-WATER", ctx.plumbing.supply.at, 0.12);
    dxf.text("P-WATER", { x: ctx.plumbing.supply.at.x + 0.14, z: ctx.plumbing.supply.at.z }, 0.1, "W-IN");
  }
  for (const st of ctx.plumbing.stacks) {
    dxf.circle("P-DRAIN", st.at, 0.12);
    dxf.text("P-DRAIN", { x: st.at.x + 0.14, z: st.at.z }, 0.1, "STACK");
  }
  for (const fx of ctx.plumbing.fixtures) {
    const layer = fx.systems.includes("drain") && !fx.systems.includes("cold") && !fx.systems.includes("hot") ? "P-DRAIN" : "P-WATER";
    dxf.circle(layer, fx.at, 0.075);
    dxf.text(layer, { x: fx.at.x + 0.09, z: fx.at.z }, 0.07, formatMepElevTag(plumbPointShortTag(fx.kind), fx.h));
  }
  for (const run of ctx.plumbing.runs) {
    const layer = run.system === "drain" ? "P-DRAIN" : run.system === "hot" ? "P-HOT" : "P-COLD";
    for (const seg of run.segments) emitPackMepSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
  }
  for (const riser of ctx.plumbing.risers ?? []) {
    const layer = riser.system === "drain" ? "P-DRAIN" : "P-WATER";
    dxf.circle(layer, { x: riser.x, z: riser.z }, 0.13);
    dxf.circle(layer, { x: riser.x, z: riser.z }, 0.06);
    dxf.text(layer, { x: riser.x + 0.15, z: riser.z }, 0.08, "P-RISER");
  }
  if (ctx.heating?.enabled) {
    if (ctx.heating.manifold) {
      dxf.circle("H-HEAT", ctx.heating.manifold.at, 0.12);
      dxf.text("H-HEAT", { x: ctx.heating.manifold.at.x + 0.14, z: ctx.heating.manifold.at.z }, 0.1, "UFH");
    }
    for (const loop of ctx.heating.loops) {
      for (const seg of loop.supplySegments ?? []) emitPackMepSeg("H-HEAT", seg.a, seg.b);
      for (const seg of loop.segments) emitPackMepSeg("H-HEAT", seg.a, seg.b);
      for (const seg of loop.returnSegments ?? []) emitPackMepSeg("H-HEAT", seg.a, seg.b);
    }
  }

  // Sheet 06 Layers: A-CAB (plan footprints) + A-ELEV (cabinet/wall elevations placed below the plan)
  const cabinets = ctx.cabinets?.items ?? [];
  let elevX = ctx.fp.bounds.minX;
  const elevBaseZ = ctx.fp.bounds.maxZ + 2.4;
  if (cabinets.length > 0) {
    for (let i = 0; i < cabinets.length; i++) {
      const cab = cabinets[i];
      const fpPoly = cabinetFootprint(cab);
      if (fpPoly) {
        dxf.lwpolyline("A-CAB", fpPoly, true);
        dxf.text("A-CAB", { x: cab.worldPos!.x, z: cab.worldPos!.z }, 0.1, `E${i + 1}`);
      }
      const wM = cab.widthMm / 1000;
      const hM = cab.heightMm / 1000;
      const kickM = cab.toeKickMm / 1000;
      // Elevation rectangle (Z downward in world, so top is elevBaseZ and bottom is elevBaseZ + hM)
      dxf.lwpolyline(
        "A-ELEV",
        [
          { x: elevX, z: elevBaseZ },
          { x: elevX + wM, z: elevBaseZ },
          { x: elevX + wM, z: elevBaseZ + hM },
          { x: elevX, z: elevBaseZ + hM },
        ],
        true,
      );
      if (kickM > 0.01) {
        dxf.line("A-ELEV", { x: elevX, z: elevBaseZ + hM - kickM }, { x: elevX + wM, z: elevBaseZ + hM - kickM });
      }
      dxf.text("A-ELEV", { x: elevX, z: elevBaseZ - 0.18 }, 0.11, `E${i + 1} ${cab.kind} ${cab.widthMm}x${cab.heightMm}mm`);
      elevX += wM + 0.8;
    }
  } else {
    // Emit schematic interior wall elevation on A-ELEV
    const wallW = Math.max(3, Math.min(6, qty.overallWidthM * 0.5));
    dxf.lwpolyline(
      "A-ELEV",
      [
        { x: elevX, z: elevBaseZ },
        { x: elevX + wallW, z: elevBaseZ },
        { x: elevX + wallW, z: elevBaseZ + ctx.ceilingH },
        { x: elevX, z: elevBaseZ + ctx.ceilingH },
      ],
      true,
    );
    dxf.text("A-ELEV", { x: elevX, z: elevBaseZ - 0.18 }, 0.12, `E1 KEY WALL ELEVATION H=${ctx.ceilingH.toFixed(2)}m`);
  }

  // Item #170: Per-Room 4-Way Wall Elevations (A-North / B-South / C-East / D-West) on A-ELEV & A-DIM
  const packRoomElevs = buildAllRoomElevations({
    fp: ctx.fp,
    placements: ctx.placements,
    lookup: ctx.lookup,
    finishes: ctx.finishes,
    surfaceFinishes: ctx.surfaceFinishes,
    ceilingWall: ctx.ceilingWall,
    cabinets: ctx.cabinets,
    openings: ctx.openings,
    elecPlan: ctx.electrical,
    plumbPlan: ctx.plumbing,
    ceilingH: ctx.ceilingH,
  });
  const elevDxfBounds = emitRoomElevationsToDxf(packRoomElevs, dxf, {
    originX: ctx.fp.bounds.minX,
    originZ: elevBaseZ + ctx.ceilingH + 1.4,
    maxRooms: 6,
  });
  maxPackX = Math.max(maxPackX, elevDxfBounds.maxX);

  // Title Block & 6-Sheet Index (A-TITLE)
  dxf.text(
    "A-TITLE",
    { x: ctx.fp.bounds.minX, z: ctx.fp.bounds.maxZ + 1.15 },
    0.18,
    `${ctx.projectName} | 6-SHEET CONSTRUCTION PACK (A-01..A-06) | Area: ${fmtArea(qty.totalAreaM2, ctx.units)} | Ceiling: ${ceilingStyle} | Units: ${dxfUnit}`,
  );

  return dxf.build(dxfUnit, { ...ctx.fp.bounds, maxX: maxPackX });
}
