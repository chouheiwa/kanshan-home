// Stage 3: Factory-grade pure-TS exporters for custom cabinets:
// 1. ASCII DXF nested panel cut-sheet exporter (parseable by dxf-parser, AutoCAD, LibreCAD)
// 2. CSV panel cutlist + hardware BOM exporter (RFC-4180)
// 3. Minimal valid glTF 2.0 JSON generator (embedded base64 binary buffer, zero external deps)
// Clean-room native TypeScript inspired by RajwanYair/WoodworkingShop (MIT).
import type { ElectricalPlan } from "../electric/plan";
import type { LevelsSettings } from "../levels/types";
import type { PlumbingPlan } from "../plumbing/plan";
import type { Floorplan, Lang, Room } from "../types";
import type { CabinetBom, CabinetDecomposition, CabinetSpec, CutSheetLayout } from "./types";

export type CabinetMepPoint = {
  id?: string;
  kind: string;
  trade?: "electrical" | "plumbing";
  roomId?: string;
  at: { x: number; z: number };
  h: number;
  mount?: "wall" | "ceiling" | "floor";
  drainDiameterMm?: number;
  label?: string;
};

export type CabinetMepCutoutHit = {
  point: CabinetMepPoint;
  offsetFromLeftMm: number;
  elevationFromFloorMm: number;
  elevationFromCabinetBottomMm: number;
  noteEn: string;
  noteZh: string;
};

const MEP_CUTOUT_CABINET_KINDS = new Set<CabinetSpec["kind"]>([
  "kitchen_base",
  "kitchen_tall",
  "tv_wall",
  "wardrobe",
  "sideboard",
  "balcony_laundry",
  "bath_vanity",
  "entryway",
  "bay_window_desk",
]);

const MEP_KIND_ZH: Record<string, string> = {
  socket: "插座",
  socket_5hole: "五孔插座(10A)",
  socket_switched: "带开关插座",
  socket_16a: "16A大功率插座",
  counter: "台面插座",
  under_sink: "水槽下插座",
  tv: "电视插座组",
  hob: "电磁炉专线",
  oven: "烤箱专线",
  fridge: "冰箱插座",
  water_heater: "热水器口",
  switch: "开关",
  switch_panel: "开关面板",
  data: "弱电网口",
  network_rj45: "六类弱电网口",
  washer: "洗衣机点位",
  dryer: "烘干机插座",
  sink: "水槽冷热/排水",
  dishwasher: "洗碗机水口",
  purifier: "净水器水口",
  disposer: "垃圾处理器排水",
  basin: "台盆水口",
  toilet: "马桶水口",
  shower: "花洒混水口",
  water_cold_hot: "给水冷热口",
  drain_floor: "排水地漏",
  gas_valve: "燃气阀/燃气表口",
  robot_dock: "扫地机上下水基站",
  robot_vacuum_dock: "扫地机上下水基站",
  pet_litter_socket: "智能猫砂盆防泼溅插座",
  pet_feed_socket: "智能喂食/饮水插座",
  pet_dryer_socket: "宠物烘干机专线插座",
};

/** Collect wall-mounted electrical & plumbing MEP points into a normalized list for cabinet back-panel cutout checks. */
export function collectCabinetMepPoints(
  electrical?: ElectricalPlan | null,
  plumbing?: PlumbingPlan | null,
): CabinetMepPoint[] {
  const out: CabinetMepPoint[] = [];
  if (electrical) {
    for (const pt of electrical.points) {
      if (pt.mount !== "wall") continue;
      out.push({
        id: pt.id,
        kind: pt.device,
        trade: "electrical",
        roomId: pt.roomId,
        at: pt.at,
        h: pt.h,
        mount: pt.mount,
        ...(pt.customLabel ? { label: pt.customLabel } : {}),
      });
    }
  }
  if (plumbing) {
    for (const fx of plumbing.fixtures) {
      if (fx.mount !== "wall") continue;
      out.push({
        id: fx.id,
        kind: fx.kind,
        trade: "plumbing",
        roomId: fx.roomId,
        at: fx.at,
        h: fx.h,
        mount: fx.mount,
        drainDiameterMm: fx.drainDiameterMm,
        ...(fx.customLabel ? { label: fx.customLabel } : {}),
      });
    }
  }
  return out;
}

/** Detect wall-mounted electrical sockets & plumbing valves/drains falling behind a cabinet span. */
export function findCabinetMepCutouts(
  spec: CabinetSpec,
  mepPoints: CabinetMepPoint[],
): CabinetMepCutoutHit[] {
  if (!MEP_CUTOUT_CABINET_KINDS.has(spec.kind) || !spec.worldPos || !mepPoints.length) return [];
  const rad = (spec.worldPos.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const wM = spec.widthMm / 1000;
  const dM = spec.depthMm / 1000;
  const hM = spec.heightMm / 1000;
  const elevM = spec.worldPos.elevationM ?? 0;

  const hits: CabinetMepCutoutHit[] = [];
  for (const pt of mepPoints) {
    if (pt.mount === "ceiling" || pt.mount === "floor") continue;
    if (spec.roomId && pt.roomId && spec.roomId !== pt.roomId) continue;

    const dx = pt.at.x - spec.worldPos.x;
    const dz = pt.at.z - spec.worldPos.z;
    // Right axis along cabinet width: (cos, -sin); Front axis into room: (sin, cos)
    const alongW = dx * cos - dz * sin;
    const alongD = dx * sin + dz * cos;

    if (Math.abs(alongW) > wM / 2 + 0.06) continue;
    if (alongD < -dM / 2 - 0.22 || alongD > dM / 2 + 0.05) continue;
    if (pt.h < elevM - 0.05 || pt.h > elevM + hM + 0.05) continue;

    const offsetFromLeftMm = Math.max(0, Math.min(spec.widthMm, Math.round((alongW + wM / 2) * 1000)));
    const elevationFromFloorMm = Math.round(pt.h * 1000);
    const elevationFromCabinetBottomMm = Math.max(0, Math.round((pt.h - elevM) * 1000));
    const isGas = pt.kind === "gas_valve";
    const isRobotDock = pt.kind === "robot_dock" || pt.kind === "robot_vacuum_dock";
    const isPlumb =
      !isGas &&
      !isRobotDock &&
      (pt.trade === "plumbing" ||
        ["sink", "dishwasher", "purifier", "disposer", "basin", "toilet", "shower", "water_cold_hot", "drain_floor"].includes(pt.kind));
    const tradeEn = isGas ? "GAS" : isRobotDock ? "COMBO" : isPlumb ? "PLUMB" : "ELEC";
    const tradeZh = isGas ? "燃气" : isRobotDock ? "水电基站" : isPlumb ? "水路" : "电路";
    const kindEn = (pt.label || pt.kind).toUpperCase();
    const kindZh = pt.label || MEP_KIND_ZH[pt.kind] || pt.kind.toUpperCase();
    const dn = pt.drainDiameterMm ? ` DN${pt.drainDiameterMm}` : "";

    hits.push({
      point: pt,
      offsetFromLeftMm,
      elevationFromFloorMm,
      elevationFromCabinetBottomMm,
      noteEn: `MEP_Cutout [${tradeEn}] ${kindEn}${dn} H=+${elevationFromFloorMm}mm (L=${offsetFromLeftMm}mm)`,
      noteZh: `背板水电开孔 [${tradeZh}] ${kindZh}${dn} 离地+${elevationFromFloorMm}mm (距左${offsetFromLeftMm}mm)`,
    });
  }

  return hits.sort((a, b) => a.offsetFromLeftMm - b.offsetFromLeftMm || a.elevationFromFloorMm - b.elevationFromFloorMm);
}

function cabinetFloorCode(levelIndex?: number): string {
  const idx = levelIndex ?? 0;
  return idx < 0 ? `B${Math.abs(idx)}` : `${idx + 1}F`;
}

function resolveCabinetRoomCN(
  roomId: string | undefined,
  levelIndex: number,
  levels?: LevelsSettings,
  floorplan?: Floorplan,
): string {
  let room: Room | undefined;
  if (roomId) {
    room = levels?.levels?.find((l) => l.levelIndex === levelIndex)?.rooms?.find((r) => r.id === roomId);
    if (!room) {
      for (const l of levels?.levels ?? []) {
        room = l.rooms?.find((r) => r.id === roomId);
        if (room) break;
      }
    }
    if (!room) room = floorplan?.rooms?.find((r) => r.id === roomId);
  }
  const raw = (room?.name["zh-Hans"] || room?.name.en || "定制区").trim();
  const clean = raw
    .replace(/^(?:B\d+|\d+F|一层|二层|三层|四层|地下室|地下|阁楼层)\s*[·・\-_/ ]*/i, "")
    .replace(/[\s/\\|()（）,-]+/g, "")
    .slice(0, 8);
  return clean || "定制区";
}

/** Build deterministic floor-tagged Foshan packing marks (sorted B1 → 1F → 2F → 3F) keyed by cabinet ID. */
export function buildCabinetPackingMarks(
  decompositions: CabinetDecomposition[],
  opts: { levels?: LevelsSettings; floorplan?: Floorplan } = {},
): Record<string, string> {
  const sorted = [...decompositions].sort((a, b) => {
    const la = a.spec.levelIndex ?? 0;
    const lb = b.spec.levelIndex ?? 0;
    return la !== lb ? la - lb : (a.spec.roomId ?? "").localeCompare(b.spec.roomId ?? "") || a.spec.id.localeCompare(b.spec.id);
  });
  const map: Record<string, string> = {};
  sorted.forEach((dec, idx) => {
    const lvlIdx = dec.spec.levelIndex ?? 0;
    const floor = cabinetFloorCode(lvlIdx);
    const room = resolveCabinetRoomCN(dec.spec.roomId, lvlIdx, opts.levels, opts.floorplan);
    map[dec.spec.id] = `${floor}-${room}-CAB${String(idx + 1).padStart(2, "0")}`;
  });
  return map;
}

function fmtNum(n: number): string {
  const v = Math.abs(n) < 1e-9 ? 0 : n;
  return (Math.round(v * 1000) / 1000).toString();
}

function sanitizeDxfText(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\u4e00-\u9fff\u3040-\u30ff]/g, " ").trim();
}

const DXF_LAYERS = [
  { name: "0", color: 7 },
  { name: "C-SHEET", color: 7 },
  { name: "C-PART", color: 3 },
  { name: "C-OFFCUT", color: 8 },
  { name: "C-LABEL", color: 2 },
  { name: "C-TITLE", color: 4 },
];

/**
 * Export a nested 2D CutSheetLayout to pure ASCII DXF (units = mm, $INSUNITS = 4).
 * Each sheet is laid out side-by-side along +X with a 250mm gap for clean CNC/factory inspection.
 */
export function exportCutlistToDxf(
  layout: CutSheetLayout,
  opts: { title?: string; packingMarkByCabinetId?: Record<string, string> } = {},
): string {
  const entities: string[] = [];
  const pair = (code: number, value: string | number) => {
    entities.push(String(code), typeof value === "number" ? fmtNum(value) : value);
  };

  const rect = (layer: string, x: number, y: number, w: number, l: number) => {
    pair(0, "LWPOLYLINE");
    pair(8, layer);
    pair(90, 4);
    pair(70, 1); // closed
    pair(10, x);
    pair(20, y);
    pair(10, x + w);
    pair(20, y);
    pair(10, x + w);
    pair(20, y + l);
    pair(10, x);
    pair(20, y + l);
  };

  const text = (layer: string, x: number, y: number, height: number, content: string) => {
    const clean = sanitizeDxfText(content);
    if (!clean) return;
    pair(0, "TEXT");
    pair(8, layer);
    pair(10, x);
    pair(20, y);
    pair(40, height);
    pair(1, clean);
  };

  const gapX = 250;
  let offsetX = 0;
  let maxX = 1220;
  let maxY = 2440;

  if (opts.title) {
    text("C-TITLE", 0, (layout.boardFormat.lengthMm || 2440) + 180, 60, opts.title);
  }

  for (const sheet of layout.sheets) {
    const sx = offsetX;
    const sw = sheet.boardWidthMm;
    const sl = sheet.boardLengthMm;
    maxX = Math.max(maxX, sx + sw);
    maxY = Math.max(maxY, sl + 220);

    // Outer raw sheet boundary
    rect("C-SHEET", sx, 0, sw, sl);
    text(
      "C-TITLE",
      sx,
      sl + 55,
      42,
      `SHEET #${sheet.sheetIndex} | ${sheet.materialGroup.toUpperCase()} ${sheet.thicknessMm}mm | ${sw}x${sl} | ${sheet.utilizationPct}%`,
    );

    // Nested panel parts
    for (const p of sheet.placements) {
      rect("C-PART", sx + p.xMm, p.yMm, p.widthMm, p.lengthMm);
      const labelH = Math.max(18, Math.min(34, Math.min(p.widthMm, p.lengthMm) * 0.16));
      const mark = opts.packingMarkByCabinetId?.[p.cabinetId];
      const tag = `${mark ? `[${mark}] ` : ""}${p.partId}${p.rotated ? " [R]" : ""}${p.grainLock ? " [G]" : ""} ${p.widthMm}x${p.lengthMm}`;
      text("C-LABEL", sx + p.xMm + 12, p.yMm + Math.min(p.lengthMm / 2, p.lengthMm - labelH - 8), labelH, tag);
    }

    // Reusable offcut rectangles
    for (const o of sheet.offcuts) {
      rect("C-OFFCUT", sx + o.xMm, o.yMm, o.widthMm, o.lengthMm);
      text(
        "C-OFFCUT",
        sx + o.xMm + 10,
        o.yMm + Math.min(o.lengthMm / 2, o.lengthMm - 24),
        22,
        `OFFCUT ${o.widthMm}x${o.lengthMm}`,
      );
    }

    offsetX += sw + gapX;
  }

  const header: string[] = [];
  const push = (code: number, value: string | number) => {
    header.push(String(code), typeof value === "number" ? fmtNum(value) : value);
  };

  push(0, "SECTION");
  push(2, "HEADER");
  push(9, "$ACADVER");
  push(1, "AC1015");
  push(9, "$INSUNITS");
  push(70, 4); // mm
  push(9, "$EXTMIN");
  push(10, -100);
  push(20, -100);
  push(9, "$EXTMAX");
  push(10, maxX + 100);
  push(20, maxY + 100);
  push(0, "ENDSEC");

  push(0, "SECTION");
  push(2, "TABLES");
  push(0, "TABLE");
  push(2, "LAYER");
  push(70, DXF_LAYERS.length);
  for (const layer of DXF_LAYERS) {
    push(0, "LAYER");
    push(2, layer.name);
    push(70, 0);
    push(62, layer.color);
    push(6, "CONTINUOUS");
  }
  push(0, "ENDTAB");
  push(0, "ENDSEC");

  push(0, "SECTION");
  push(2, "ENTITIES");

  return [...header, ...entities, "0", "ENDSEC", "0", "EOF", ""].join("\n");
}

function csvCell(v: string | number | boolean): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Export complete panel cutlist, hardware BOM, and factory cost summary to RFC-4180 CSV.
 * For multi-story residences, sorts rows by floor (B1 → 1F → 2F → 3F) and attaches explicit Floor Packing Marks.
 * When `opts.mepPoints` (or `opts.electrical`/`opts.plumbing`) is supplied, appends an actionable `MEP_Cutout` column
 * on cabinet back-panel rows whenever sockets/water valves/drains fall behind `kitchen_base`, `kitchen_tall`, `tv_wall`, or `wardrobe` spans.
 */
export function exportCabinetBomToCsv(
  bom: CabinetBom,
  lang: Lang = "en",
  opts: {
    levels?: LevelsSettings;
    floorplan?: Floorplan;
    mepPoints?: CabinetMepPoint[];
    electrical?: ElectricalPlan | null;
    plumbing?: PlumbingPlan | null;
  } = {},
): string {
  const rows: string[] = [];
  const pushRow = (cells: (string | number | boolean)[]) => rows.push(cells.map(csvCell).join(","));
  const isMultiLevel = Boolean(
    (opts.levels?.enabled && opts.levels.levels.length > 1) ||
      bom.decompositions.some((dec) => dec.spec.levelIndex !== undefined && dec.spec.levelIndex !== 0),
  );
  const resolvedMepPoints =
    opts.mepPoints ??
    (opts.electrical || opts.plumbing ? collectCabinetMepPoints(opts.electrical, opts.plumbing) : undefined);
  const includeMepCol = resolvedMepPoints !== undefined;
  const isZh = lang === "zh-Hans" || lang === "zh-Hant";
  const packingMarks = isMultiLevel ? buildCabinetPackingMarks(bom.decompositions, opts) : {};
  const orderedDecomps = isMultiLevel
    ? [...bom.decompositions].sort((a, b) => {
        const la = a.spec.levelIndex ?? 0;
        const lb = b.spec.levelIndex ?? 0;
        return la !== lb ? la - lb : (a.spec.roomId ?? "").localeCompare(b.spec.roomId ?? "") || a.spec.id.localeCompare(b.spec.id);
      })
    : bom.decompositions;

  pushRow(["# SECTION: PANEL CUTLIST"]);
  pushRow([
    ...(isMultiLevel ? ["Floor", "Floor Packing Mark"] : []),
    "Cabinet ID",
    "Part ID",
    "Role",
    "Label",
    "Material Group",
    "Material",
    "Thickness (mm)",
    "Width (mm)",
    "Length (mm)",
    "Qty",
    "Grain Lock",
    "Edge Band (mm/pc)",
    "Edge Thickness (mm)",
    "Area (m2/pc)",
    ...(includeMepCol ? ["MEP_Cutout"] : []),
  ]);

  let cutoutCabinetCount = 0;
  for (const dec of orderedDecomps) {
    const floorCode = cabinetFloorCode(dec.spec.levelIndex);
    const packingMark = packingMarks[dec.spec.id] ?? `${floorCode}-定制区-CAB01`;
    const mepHits = includeMepCol ? findCabinetMepCutouts(dec.spec, resolvedMepPoints!) : [];
    if (mepHits.length > 0) cutoutCabinetCount += 1;
    const mepNote = mepHits.length > 0 ? mepHits.map((h) => (isZh ? h.noteZh : h.noteEn)).join(" ; ") : "";
    const hasBackPanel = dec.panels.some((p) => p.role === "back");

    dec.panels.forEach((p, idx) => {
      const attachNote = mepNote && (p.role === "back" || (!hasBackPanel && idx === 0)) ? mepNote : "";
      pushRow([
        ...(isMultiLevel ? [floorCode, packingMark] : []),
        p.cabinetId,
        p.id,
        p.role,
        p.label[lang],
        p.materialGroup,
        p.material,
        p.thicknessMm,
        p.widthMm,
        p.lengthMm,
        p.qty,
        p.grainLock ? "LOCKED" : "FREE",
        p.edgeBandMm,
        p.edgeBandThicknessMm,
        Math.round(p.areaM2 * 1000) / 1000,
        ...(includeMepCol ? [attachNote] : []),
      ]);
    });
  }

  pushRow([]);
  pushRow(["# SECTION: HARDWARE BOM"]);
  pushRow(["Kind", "Label", "Tier", "Qty", "Unit", "Unit Price (CNY)", "Total (CNY)"]);
  for (const hw of bom.hardwareSummary) {
    pushRow([hw.kind, hw.label[lang], hw.tier, hw.qty, hw.unit[lang], hw.unitPriceCny, hw.totalCny]);
  }

  pushRow([]);
  pushRow(["# SECTION: SUMMARY"]);
  pushRow(["Metric", "Value"]);
  pushRow(["Total Cabinets", bom.totalCabinets]);
  pushRow(["Total Panels", bom.totalPanels]);
  pushRow(["Board Format", `${bom.layout.boardFormat.widthMm}x${bom.layout.boardFormat.lengthMm}mm`]);
  pushRow(["Total Sheets", bom.totalSheets]);
  pushRow(["Overall Utilization (%)", bom.layout.overallUtilizationPct]);
  pushRow(["Total Edge Banding (m)", bom.totalEdgeBandingM]);
  pushRow(["Projection Area (m2)", bom.cost.projectionAreaM2]);
  pushRow(["Expanded Panel Area (m2)", bom.cost.expandedAreaM2]);
  pushRow(["Factory Direct Total (CNY)", bom.cost.factoryDirectCny]);
  pushRow(["Showroom Projection Benchmark (CNY)", bom.cost.projectionQuoteCny]);
  pushRow(["Showroom Expanded Benchmark (CNY)", bom.cost.expandedQuoteCny]);
  pushRow(["Flat-Pack Volume (CBM)", bom.flatPackCbm]);
  pushRow(["Flat-Pack Weight (kg)", bom.flatPackWeightKg]);
  if (cutoutCabinetCount > 0) {
    pushRow(["MEP Back-Panel Cutout Cabinets", cutoutCabinetCount]);
  }

  return rows.join("\r\n") + "\r\n";
}

// ---------- Minimal Valid glTF 2.0 JSON Generator (Zero external deps) ----------

// 24-vertex unit cube centered at origin [-0.5, 0.5]^3 with outward face normals (36 triangle indices)
const CUBE_POSITIONS = new Float32Array([
  // +Z front
  -0.5, -0.5, 0.5,  0.5, -0.5, 0.5,  0.5, 0.5, 0.5,  -0.5, 0.5, 0.5,
  // -Z back
  0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5,  0.5, 0.5, -0.5,
  // +X right
  0.5, -0.5, 0.5,  0.5, -0.5, -0.5,  0.5, 0.5, -0.5,  0.5, 0.5, 0.5,
  // -X left
  -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5,
  // +Y top
  -0.5, 0.5, 0.5,  0.5, 0.5, 0.5,  0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
  // -Y bottom
  -0.5, -0.5, -0.5,  0.5, -0.5, -0.5,  0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
]);

const CUBE_NORMALS = new Float32Array([
  0, 0, 1,  0, 0, 1,  0, 0, 1,  0, 0, 1,
  0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
  1, 0, 0,  1, 0, 0,  1, 0, 0,  1, 0, 0,
  -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0,
  0, 1, 0,  0, 1, 0,  0, 1, 0,  0, 1, 0,
  0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0,
]);

const CUBE_INDICES = new Uint16Array([
  0, 1, 2, 0, 2, 3,
  4, 5, 6, 4, 6, 7,
  8, 9, 10, 8, 10, 11,
  12, 13, 14, 12, 14, 15,
  16, 17, 18, 16, 18, 19,
  20, 21, 22, 20, 22, 23,
]);

function hexToRgba(hex: string, alpha = 1): [number, number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0.85, 0.82, 0.78, alpha];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  // Convert sRGB hex to linear color space per glTF 2.0 spec
  const lin = (c: number) => Math.round(Math.pow(c, 2.2) * 10000) / 10000;
  return [lin(r), lin(g), lin(b), alpha];
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export type Gltf2Document = {
  asset: { version: "2.0"; generator: string };
  scene: number;
  scenes: { name: string; nodes: number[] }[];
  nodes: {
    name: string;
    children?: number[];
    mesh?: number;
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
    scale?: [number, number, number];
  }[];
  meshes: {
    name: string;
    primitives: {
      attributes: { POSITION: number; NORMAL: number };
      indices: number;
      material: number;
    }[];
  }[];
  materials: {
    name: string;
    pbrMetallicRoughness: {
      baseColorFactor: [number, number, number, number];
      metallicFactor: number;
      roughnessFactor: number;
    };
    alphaMode?: "BLEND" | "OPAQUE";
  }[];
  accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: "VEC3" | "SCALAR";
    min?: number[];
    max?: number[];
  }[];
  bufferViews: {
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target: number;
  }[];
  buffers: { byteLength: number; uri: string }[];
};

/**
 * Generate a minimal spec-compliant glTF 2.0 JSON document representing all configured custom cabinets.
 * Uses instanced unit-cube geometry with per-panel node transforms and PBR materials (compact & valid).
 * When `opts.levels` is provided for multi-story residences, offsets each cabinet's Y position by its level's `elevationM`.
 */
export function exportCabinetsToGltf(
  decompositions: CabinetDecomposition[],
  opts: { levels?: LevelsSettings } = {},
): Gltf2Document {
  // Pack shared unit-cube POSITION (288 bytes) + NORMAL (288 bytes) + INDICES (72 bytes) = 648 bytes (all 4-byte aligned)
  const posBytes = new Uint8Array(CUBE_POSITIONS.buffer, CUBE_POSITIONS.byteOffset, CUBE_POSITIONS.byteLength);
  const normBytes = new Uint8Array(CUBE_NORMALS.buffer, CUBE_NORMALS.byteOffset, CUBE_NORMALS.byteLength);
  const idxBytes = new Uint8Array(CUBE_INDICES.buffer, CUBE_INDICES.byteOffset, CUBE_INDICES.byteLength);
  const totalBytes = posBytes.byteLength + normBytes.byteLength + idxBytes.byteLength;
  const combined = new Uint8Array(totalBytes);
  combined.set(posBytes, 0);
  combined.set(normBytes, posBytes.byteLength);
  combined.set(idxBytes, posBytes.byteLength + normBytes.byteLength);

  const materials: Gltf2Document["materials"] = [];
  const matIndexMap = new Map<string, number>();
  const meshes: Gltf2Document["meshes"] = [];
  const meshIndexMap = new Map<number, number>();

  const getMaterialMesh = (color: string, group: string): number => {
    const key = `${group}|${color}`;
    let matIdx = matIndexMap.get(key);
    if (matIdx === undefined) {
      matIdx = materials.length;
      matIndexMap.set(key, matIdx);
      const isMetal = group === "metal";
      const isGlass = group === "glass";
      materials.push({
        name: `mat_${group}_${matIdx}`,
        pbrMetallicRoughness: {
          baseColorFactor: hexToRgba(color, isGlass ? 0.45 : 1),
          metallicFactor: isMetal ? 0.8 : 0.02,
          roughnessFactor: isMetal ? 0.35 : isGlass ? 0.15 : group === "door" ? 0.5 : 0.72,
        },
        ...(isGlass ? { alphaMode: "BLEND" } : {}),
      });
    }
    let meshIdx = meshIndexMap.get(matIdx);
    if (meshIdx === undefined) {
      meshIdx = meshes.length;
      meshIndexMap.set(matIdx, meshIdx);
      meshes.push({
        name: `panel_mesh_${meshIdx}`,
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: matIdx }],
      });
    }
    return meshIdx;
  };

  const nodes: Gltf2Document["nodes"] = [];
  const rootChildren: number[] = [];
  let cursorX = 0;

  const levelElevationMap = new Map<number, number>();
  if (opts.levels?.enabled && opts.levels.levels?.length) {
    for (const lvl of opts.levels.levels) {
      levelElevationMap.set(lvl.levelIndex, lvl.elevationM);
    }
  }

  for (const dec of decompositions) {
    const cabNodeIdx = nodes.length;
    const childIndices: number[] = [];

    const wp = dec.spec.worldPos;
    const lvlIdx = dec.spec.levelIndex ?? 0;
    const lvlElevation = levelElevationMap.get(lvlIdx) ?? 0;
    const tx = wp ? wp.x : cursorX + dec.spec.widthMm / 2000;
    const ty = lvlElevation + (wp?.elevationM ?? 0);
    const tz = wp ? wp.z : 0;
    const rad = wp ? (wp.rot * Math.PI) / 180 : 0;
    const qy = Math.round(Math.sin(rad / 2) * 1e6) / 1e6;
    const qw = Math.round(Math.cos(rad / 2) * 1e6) / 1e6;

    nodes.push({
      name: dec.spec.name || `${dec.spec.kind}_${dec.spec.id}`,
      translation: [Math.round(tx * 1000) / 1000, Math.round(ty * 1000) / 1000, Math.round(tz * 1000) / 1000],
      ...(rad !== 0 ? { rotation: [0, qy, 0, qw] } : {}),
      children: childIndices,
    });
    rootChildren.push(cabNodeIdx);

    for (const box of dec.meshes) {
      const meshIdx = getMaterialMesh(box.color, box.materialGroup);
      const childIdx = nodes.length;
      nodes.push({
        name: `${box.role}_${box.id}`,
        mesh: meshIdx,
        translation: [box.cx, box.cy, box.cz],
        scale: [box.sx, box.sy, box.sz],
      });
      childIndices.push(childIdx);
    }

    if (!wp) cursorX += dec.spec.widthMm / 1000 + 0.4;
  }

  return {
    asset: { version: "2.0", generator: "kanshan-home cabinet-studio" },
    scene: 0,
    scenes: [{ name: "CustomCabinets", nodes: rootChildren }],
    nodes,
    meshes,
    materials,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 24, type: "VEC3", min: [-1, -1, -1], max: [1, 1, 1] },
      { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR", min: [0], max: [23] },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength, target: 34962 },
      { buffer: 0, byteOffset: posBytes.byteLength, byteLength: normBytes.byteLength, target: 34962 },
      { buffer: 0, byteOffset: posBytes.byteLength + normBytes.byteLength, byteLength: idxBytes.byteLength, target: 34963 },
    ],
    buffers: [
      {
        byteLength: totalBytes,
        uri: `data:application/octet-stream;base64,${bytesToBase64(combined)}`,
      },
    ],
  };
}
