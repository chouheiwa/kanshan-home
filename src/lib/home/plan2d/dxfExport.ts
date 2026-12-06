// Pure-TS ASCII DXF construction-drawing exporter (zero WASM/native binary dependency).
// Clean-room implementation inspired by laurent512/opencalque (MIT).
// Compatible with AutoCAD, LibreCAD, QCAD, and roundtrip parsing via dxf-parser / src/lib/home/cad.ts.

import { roomInterior } from "../geometry";
import type { ElectricalPlan } from "../electric/plan";
import type { HeatingPlan } from "../heating/types";
import { computeStairGeometry, filterPlacementsForLevel, resolveLevelFloorplan } from "../levels";
import type { LevelsSettings } from "../levels/types";
import { detectMepCrossings } from "../mep/crossings";
import { emitRoomElevationsToDxf, type RoomFourWayElevations } from "../elevations";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Lang, Placement, Pt, Room, Units, WallClue } from "../types";
import { fmtArea } from "../units";
import { computeDimensionChains, computeQuantities } from "./dimensions";
import { computeWallMitres, fromFloorplan, openingWorldEndpoints, type Plan2DModel } from "./walls";

export type DxfExportOptions = {
  /** Pre-built 2D wall-graph model (optional; derived from Floorplan when omitted). */
  model?: Plan2DModel;
  /** Output DXF length unit: "mm" ($INSUNITS=4, standard architectural CAD) or "m" ($INSUNITS=6). Default "mm". */
  dxfUnit?: "mm" | "m";
  /** Display language for labels. Default "en". */
  lang?: Lang;
  /** Units for dimension text labels. Default "metric". */
  units?: Units;
  /** Include inferred exterior windows when building from a raw Floorplan. Default true. */
  includeWindows?: boolean;
  /** Include interior/exterior dimension chains. Default true. */
  includeDimensions?: boolean;
  /** Optional furniture placements & catalog lookup. */
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  /** Optional structural wall clues. */
  wallClues?: WallClue[];
  /** Optional electrical plan (emits E-POWER, E-LIGHT, E-DATA, E-SHIELD & E-ELEC layers). */
  electrical?: ElectricalPlan;
  /** Optional plumbing plan (emits P-COLD, P-HOT, P-DRAIN & P-WATER layers). */
  plumbing?: PlumbingPlan;
  /** Optional underfloor heating plan (emits H-HEAT layer). */
  heating?: HeatingPlan | null;
  /** Optional multi-story levels configuration (emits A-STAIR & A-VOID layers and multi-floor plans). */
  levels?: LevelsSettings;
  /** Optional specific level index to export; omit to export all floors side-by-side when levels.enabled. */
  levelIndex?: number;
  /** Optional per-room 4-way (A/B/C/D) wall elevations emitted onto A-ELEV & A-DIM. */
  roomElevations?: RoomFourWayElevations[];
  /** Optional drawing title. */
  title?: string;
};

type LayerDef = { name: string; color: number; linetype?: string };

const LAYERS: LayerDef[] = [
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
  { name: "E-POWER", color: 30 },
  { name: "E-LIGHT", color: 50 },
  { name: "E-ELEC", color: 30 },
  { name: "E-DATA", color: 6 },
  { name: "E-HVAC", color: 4, linetype: "DASHED" },
  { name: "E-SHIELD", color: 9 },
  { name: "P-COLD", color: 5 },
  { name: "P-HOT", color: 1 },
  { name: "P-WATER", color: 5 },
  { name: "P-DRAIN", color: 3 },
  { name: "H-HEAT", color: 10 },
  { name: "A-ELEV", color: 7 },
  { name: "A-TITLE", color: 7 },
];

function sanitizeDxfText(text: string): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\u4e00-\u9fff\u3040-\u30ff]/g, " ").trim();
}

function fmtNum(n: number): string {
  const v = Math.abs(n) < 1e-9 ? 0 : n;
  return (Math.round(v * 1000) / 1000).toString();
}

class DxfBuilder {
  private readonly out: string[] = [];
  private readonly scale: number;

  constructor(dxfUnit: "mm" | "m") {
    this.scale = dxfUnit === "mm" ? 1000 : 1;
  }

  /** Map kanshan world (x, z) metres -> DXF (X, Y) where Y = -z (matching cad.ts `toPoint`). */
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
    this.out.push(String(code), typeof value === "number" ? fmtNum(value) : value);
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
    const clean = sanitizeDxfText(content);
    if (!clean) return;
    this.pair(0, "TEXT");
    this.pair(8, layer);
    this.pair(10, this.x(pos.x));
    this.pair(20, this.y(pos.z));
    this.pair(40, this.len(heightM));
    this.pair(1, clean);
    if (Math.abs(rotationDeg) > 0.1) {
      this.pair(50, rotationDeg);
    }
  }

  build(dxfUnit: "mm" | "m", bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): string {
    const header: string[] = [];
    const push = (code: number, value: string | number) => {
      header.push(String(code), typeof value === "number" ? fmtNum(value) : value);
    };

    // HEADER section
    push(0, "SECTION");
    push(2, "HEADER");
    push(9, "$ACADVER");
    push(1, "AC1015");
    push(9, "$INSUNITS");
    push(70, dxfUnit === "mm" ? 4 : 6);
    push(9, "$EXTMIN");
    push(10, this.x(bounds.minX - 1.5));
    push(20, this.y(bounds.maxZ + 1.5));
    push(9, "$EXTMAX");
    push(10, this.x(bounds.maxX + 1.5));
    push(20, this.y(bounds.minZ - 1.5));
    push(0, "ENDSEC");

    // TABLES section (LAYER definitions)
    push(0, "SECTION");
    push(2, "TABLES");
    push(0, "TABLE");
    push(2, "LAYER");
    push(70, LAYERS.length);
    for (const layer of LAYERS) {
      push(0, "LAYER");
      push(2, layer.name);
      push(70, 0);
      push(62, layer.color);
      push(6, layer.linetype ?? "CONTINUOUS");
    }
    push(0, "ENDTAB");
    push(0, "ENDSEC");

    // ENTITIES section
    push(0, "SECTION");
    push(2, "ENTITIES");

    return [...header, ...this.out, "0", "ENDSEC", "0", "EOF", ""].join("\n");
  }
}

function furnitureFootprint(p: Placement, item: CatalogItem): Pt[] {
  const rad = (p.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = item.w / 2;
  const hd = item.d / 2;
  const corners: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return corners.map(([lx, lz]) => ({
    x: p.x + lx * cos - lz * sin,
    z: p.z + lx * sin + lz * cos,
  }));
}

function dxfFloorCode(levelIndex: number): string {
  return levelIndex < 0 ? `B${Math.abs(levelIndex)}` : `${levelIndex + 1}F`;
}

/** Emit 2D architectural staircase symbols (A-STAIR) and double-height void cross-hatching (A-VOID) into a DXF builder. */
function emitStairsAndVoidsToDxf(
  dxf: DxfBuilder,
  levels: LevelsSettings | undefined,
  levelIndex: number,
  rooms: Room[],
  offsetX = 0,
): void {
  const sh = (p: Pt): Pt => ({ x: p.x + offsetX, z: p.z });

  if (levels?.enabled) {
    const lvl = levels.levels.find((l) => l.levelIndex === levelIndex);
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
        const treadCount = Math.max(6, geo.riserCount - 1);
        const sweepRad = ((spec.totalSweepDeg ?? 360) * Math.PI) / 180;
        const sign = spec.turnDirection === "left" ? -1 : 1;
        const baseRad = ((spec.rotationDeg || 0) * Math.PI) / 180;
        for (let i = 0; i < treadCount; i++) {
          const theta = baseRad + sign * (i / treadCount) * sweepRad;
          dxf.line(
            "A-STAIR",
            sh({ x: spec.origin.x + Math.cos(theta) * innerR, z: spec.origin.z + Math.sin(theta) * innerR }),
            sh({ x: spec.origin.x + Math.cos(theta) * outerR, z: spec.origin.z + Math.sin(theta) * outerR }),
          );
        }
        // Diagonal cut-line + UP annotation
        dxf.line(
          "A-STAIR",
          sh({ x: spec.origin.x - outerR * 0.7, z: spec.origin.z - outerR * 0.4 }),
          sh({ x: spec.origin.x + outerR * 0.7, z: spec.origin.z + outerR * 0.4 }),
        );
        dxf.text("A-STAIR", sh({ x: spec.origin.x - 0.3, z: spec.origin.z + outerR + 0.14 }), 0.12, `UP ${geo.riserCount}R`);
      } else {
        const treads = geo.boxes.filter((b) => b.kind === "tread");
        for (const t of treads) {
          const latX = Math.cos(t.rotY);
          const latZ = -Math.sin(t.rotY);
          const hw = t.sx / 2;
          dxf.line(
            "A-STAIR",
            sh({ x: t.cx - latX * hw, z: t.cz - latZ * hw }),
            sh({ x: t.cx + latX * hw, z: t.cz + latZ * hw }),
          );
        }
        if (treads.length >= 2) {
          const first = treads[0];
          const midIdx = Math.min(treads.length - 1, Math.max(1, Math.floor(treads.length * 0.45)));
          const mid = treads[midIdx];
          // Diagonal architectural cut-line across mid-flight
          const latX = Math.cos(mid.rotY);
          const latZ = -Math.sin(mid.rotY);
          const fwdX = Math.sin(mid.rotY);
          const fwdZ = Math.cos(mid.rotY);
          const hw = mid.sx / 2 + 0.06;
          dxf.line(
            "A-STAIR",
            sh({ x: mid.cx - latX * hw - fwdX * 0.12, z: mid.cz - latZ * hw - fwdZ * 0.12 }),
            sh({ x: mid.cx + latX * hw + fwdX * 0.12, z: mid.cz + latZ * hw + fwdZ * 0.12 }),
          );
          // UP centerline arrow from first tread toward mid tread
          const fStart = { x: first.cx, z: first.cz };
          const fEnd = { x: mid.cx, z: mid.cz };
          dxf.line("A-STAIR", sh(fStart), sh(fEnd));
          const dx = fEnd.x - fStart.x;
          const dz = fEnd.z - fStart.z;
          const len = Math.hypot(dx, dz) || 1;
          const ux = dx / len;
          const uz = dz / len;
          const head = 0.16;
          dxf.line("A-STAIR", sh(fEnd), sh({ x: fEnd.x - ux * head - uz * head * 0.5, z: fEnd.z - uz * head + ux * head * 0.5 }));
          dxf.line("A-STAIR", sh(fEnd), sh({ x: fEnd.x - ux * head + uz * head * 0.5, z: fEnd.z - uz * head - ux * head * 0.5 }));
          dxf.text("A-STAIR", sh({ x: fEnd.x + 0.08, z: fEnd.z }), 0.12, `UP ${geo.riserCount}R`);
        }
      }
    }
  }

  // Double-height void polygons (explicit levels.voids + room.kind === "void")
  const voidPolys: Array<{ label: string; poly: Pt[] }> = [];
  for (const v of levels?.voids ?? []) {
    if (v.polygon.length < 3) continue;
    const applies =
      v.kind === "atrium"
        ? levelIndex > v.fromLevelIndex && levelIndex <= v.toLevelIndex
        : levelIndex > v.fromLevelIndex && levelIndex <= v.toLevelIndex;
    if (applies) {
      voidPolys.push({ label: v.kind === "atrium" ? "X VOID" : "X STAIRWELL VOID", poly: v.polygon.map(([x, z]) => ({ x, z })) });
    }
  }
  for (const r of rooms) {
    if (r.kind === "void" && r.polygon.length >= 3) {
      const c = roomInterior(r.polygon);
      const dup = voidPolys.some((vp) => {
        const vc = roomInterior(vp.poly);
        return Math.hypot(vc.x - c.x, vc.z - c.z) < 0.5;
      });
      if (!dup) voidPolys.push({ label: "X VOID", poly: r.polygon });
    }
  }

  for (const vp of voidPolys) {
    dxf.lwpolyline("A-VOID", vp.poly.map(sh), true);
    const xs = vp.poly.map((p) => p.x);
    const zs = vp.poly.map((p) => p.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    // Architectural X cross-hatch across the void opening
    dxf.line("A-VOID", sh({ x: minX, z: minZ }), sh({ x: maxX, z: maxZ }));
    dxf.line("A-VOID", sh({ x: maxX, z: minZ }), sh({ x: minX, z: maxZ }));
    const c = roomInterior(vp.poly);
    dxf.text("A-VOID", sh({ x: c.x - 0.3, z: c.z }), 0.13, vp.label);
  }
}

/**
 * Export a Floorplan (and optional 2D model, furniture placements, multi-story stairs/voids, and MEP plans) as ASCII DXF.
 */
export function exportPlanToDxf(fp: Floorplan & { wallClues?: WallClue[]; levels?: LevelsSettings }, opts: DxfExportOptions = {}): string {
  const dxfUnit = opts.dxfUnit ?? "mm";
  const lang = opts.lang ?? "en";
  const units = opts.units ?? "metric";
  const includeWindows = opts.includeWindows !== false;
  const includeDimensions = opts.includeDimensions !== false;
  const effectiveLevels = opts.levels ?? fp.levels;

  const isMultiFloorAll = Boolean(effectiveLevels?.enabled && effectiveLevels.levels.length > 1 && opts.levelIndex === undefined);

  if (isMultiFloorAll && effectiveLevels) {
    const dxf = new DxfBuilder(dxfUnit);
    const sortedLevels = [...effectiveLevels.levels].sort((a, b) => a.levelIndex - b.levelIndex);
    let offsetX = 0;
    let totalArea = 0;
    let totalRooms = 0;
    let globalMinX = Infinity;
    let globalMaxX = -Infinity;
    let globalMinZ = Infinity;
    let globalMaxZ = -Infinity;

    for (const lvl of sortedLevels) {
      const lvlFp = resolveLevelFloorplan(fp, effectiveLevels, lvl.levelIndex);
      const lvlModel = fromFloorplan(lvlFp, { includeInferredWindows: includeWindows });
      const mitres = computeWallMitres(lvlModel);
      const wallById = new Map(lvlModel.walls.map((w) => [w.id, w]));
      const sh = (p: Pt): Pt => ({ x: p.x + offsetX, z: p.z });
      const fCode = dxfFloorCode(lvl.levelIndex);

      globalMinX = Math.min(globalMinX, lvlFp.bounds.minX + offsetX);
      globalMaxX = Math.max(globalMaxX, lvlFp.bounds.maxX + offsetX);
      globalMinZ = Math.min(globalMinZ, lvlFp.bounds.minZ);
      globalMaxZ = Math.max(globalMaxZ, lvlFp.bounds.maxZ);

      for (const room of lvlModel.rooms) {
        if (room.polygon.length >= 3) {
          dxf.lwpolyline("A-ROOM", room.polygon.map(sh), true);
          const center = roomInterior(room.polygon);
          const labelName = room.name[lang] || room.name.en || room.id;
          dxf.text("A-ROOM-TEXT", sh({ x: center.x - 0.35, z: center.z - 0.08 }), 0.18, labelName);
          dxf.text("A-ROOM-TEXT", sh({ x: center.x - 0.3, z: center.z + 0.18 }), 0.13, fmtArea(room.area, units));
        }
      }
      for (const mitre of mitres) {
        const wall = wallById.get(mitre.wallId);
        dxf.lwpolyline(wall?.role === "structural" ? "S-WALL" : "A-WALL", mitre.outline.map(sh), true);
      }
      for (const op of lvlModel.openings) {
        const geom = openingWorldEndpoints(op, lvlModel);
        if (!geom) continue;
        if (op.kind === "door") {
          dxf.point("A-DOOR", sh(geom.center));
          const swing = op.swingDir ?? 1;
          const hinge = geom.a;
          const leafEnd: Pt = { x: hinge.x + geom.nx * swing * op.width, z: hinge.z + geom.nz * swing * op.width };
          dxf.line("A-DOOR", sh(hinge), sh(leafEnd));
          const angClosed = (Math.atan2(-(geom.b.z - hinge.z), geom.b.x - hinge.x) * 180) / Math.PI;
          const angOpen = (Math.atan2(-(leafEnd.z - hinge.z), leafEnd.x - hinge.x) * 180) / Math.PI;
          const diff = (((angOpen - angClosed) % 360) + 360) % 360;
          dxf.arc("A-DOOR", sh(hinge), op.width, diff <= 180 ? angClosed : angOpen, diff <= 180 ? angOpen : angClosed);
        } else {
          dxf.line("A-WIND", sh(geom.a), sh(geom.b));
        }
      }
      if (includeDimensions) {
        for (const dim of computeDimensionChains(lvlModel, { units })) {
          dxf.line("A-DIM", sh(dim.offsetA), sh(dim.offsetB));
          if (dim.kind !== "interior") {
            dxf.line("A-DIM", sh(dim.a), sh(dim.offsetA));
            dxf.line("A-DIM", sh(dim.b), sh(dim.offsetB));
          }
          const mid: Pt = { x: (dim.offsetA.x + dim.offsetB.x) / 2, z: (dim.offsetA.z + dim.offsetB.z) / 2 };
          dxf.text("A-DIM", sh(mid), 0.12, dim.label, dim.orientation === "vertical" ? 90 : 0);
        }
      }
      if (opts.placements?.length && opts.lookup) {
        for (const p of filterPlacementsForLevel(opts.placements, lvl.levelIndex)) {
          const item = opts.lookup(p.itemId);
          if (!item) continue;
          dxf.lwpolyline("A-FURN", furnitureFootprint(p, item).map(sh), true);
          dxf.text("A-FURN", sh({ x: p.x - 0.25, z: p.z }), 0.1, item.name[lang] || item.name.en);
        }
      }
      emitStairsAndVoidsToDxf(dxf, effectiveLevels, lvl.levelIndex, lvlModel.rooms, offsetX);
      if (lvl.levelIndex === (effectiveLevels.activeLevelIndex ?? 0)) {
        emitMepToDxf(dxf, opts.electrical, opts.plumbing, opts.heating, offsetX);
      }

      const lvlQty = computeQuantities(lvlModel);
      totalArea += lvlQty.totalAreaM2;
      totalRooms += lvlQty.rooms.length;
      dxf.text(
        "A-TITLE",
        sh({ x: lvlFp.bounds.minX, z: lvlFp.bounds.maxZ + 0.9 }),
        0.18,
        `${fCode} | ${lvl.label[lang] || lvl.label.en} | Area: ${fmtArea(lvlQty.totalAreaM2, units)}`,
      );
      offsetX += Math.max(4, lvlFp.bounds.maxX - lvlFp.bounds.minX) + 4.0;
    }

    const titleText = opts.title ?? fp.name[lang] ?? fp.name.en ?? "Kanshan Multi-Floor Plan";
    dxf.text(
      "A-TITLE",
      { x: globalMinX, z: globalMaxZ + 1.55 },
      0.2,
      `${titleText} | ${sortedLevels.length} FLOORS | Total Area: ${fmtArea(totalArea, units)} | Rooms: ${totalRooms} | Units: ${dxfUnit}`,
    );
    return dxf.build(dxfUnit, { minX: globalMinX, maxX: globalMaxX, minZ: globalMinZ, maxZ: globalMaxZ + 1.5 });
  }

  const targetLevelIndex = opts.levelIndex ?? effectiveLevels?.activeLevelIndex ?? 0;
  const resolvedFp = effectiveLevels?.enabled ? resolveLevelFloorplan(fp, effectiveLevels, targetLevelIndex) : fp;
  const model = opts.model ?? fromFloorplan(resolvedFp, { includeInferredWindows: includeWindows });
  const mitres = computeWallMitres(model);
  const wallById = new Map(model.walls.map((w) => [w.id, w]));
  const dxf = new DxfBuilder(dxfUnit);

  // 1. Rooms (closed LWPOLYLINE on A-ROOM for clean roundtrip parsing + area labels on A-ROOM-TEXT)
  for (const room of model.rooms) {
    if (room.polygon.length >= 3) {
      dxf.lwpolyline("A-ROOM", room.polygon, true);
      const center = roomInterior(room.polygon);
      const labelName = room.name[lang] || room.name.en || room.id;
      dxf.text("A-ROOM-TEXT", { x: center.x - 0.35, z: center.z - 0.08 }, 0.18, labelName);
      dxf.text("A-ROOM-TEXT", { x: center.x - 0.3, z: center.z + 0.18 }, 0.13, fmtArea(room.area, units));
    }
  }

  // 2. Walls (thick mitre outlines on A-WALL / S-WALL)
  for (const mitre of mitres) {
    const wall = wallById.get(mitre.wallId);
    const layer = wall?.role === "structural" ? "S-WALL" : "A-WALL";
    dxf.lwpolyline(layer, mitre.outline, true);
  }

  // Additional explicit structural wall clues
  for (const clue of opts.wallClues ?? model.wallClues ?? fp.wallClues ?? []) {
    dxf.line("S-WALL", clue.a, clue.b);
  }

  // 3. Doors & Windows (hosted on walls)
  for (const op of model.openings) {
    const geom = openingWorldEndpoints(op, model);
    if (!geom) continue;
    if (op.kind === "door") {
      // POINT marker ensures cad.ts roundtrip recovers exact door centers
      dxf.point("A-DOOR", geom.center);
      // Architectural door leaf + 90-degree swing arc
      const swing = op.swingDir ?? 1;
      const hinge = geom.a;
      const leafEnd: Pt = {
        x: hinge.x + geom.nx * swing * op.width,
        z: hinge.z + geom.nz * swing * op.width,
      };
      dxf.line("A-DOOR", hinge, leafEnd);
      // DXF angles are CCW in (X, Y) where Y = -z
      const angClosed = (Math.atan2(-(geom.b.z - hinge.z), geom.b.x - hinge.x) * 180) / Math.PI;
      const angOpen = (Math.atan2(-(leafEnd.z - hinge.z), leafEnd.x - hinge.x) * 180) / Math.PI;
      const diff = (((angOpen - angClosed) % 360) + 360) % 360;
      const startDeg = diff <= 180 ? angClosed : angOpen;
      const endDeg = diff <= 180 ? angOpen : angClosed;
      dxf.arc("A-DOOR", hinge, op.width, startDeg, endDeg);
    } else {
      // Window frame + double-glazing lines
      const halfFrame = 0.04;
      const p1a: Pt = { x: geom.a.x + geom.nx * halfFrame, z: geom.a.z + geom.nz * halfFrame };
      const p1b: Pt = { x: geom.b.x + geom.nx * halfFrame, z: geom.b.z + geom.nz * halfFrame };
      const p2a: Pt = { x: geom.a.x - geom.nx * halfFrame, z: geom.a.z - geom.nz * halfFrame };
      const p2b: Pt = { x: geom.b.x - geom.nx * halfFrame, z: geom.b.z - geom.nz * halfFrame };
      dxf.line("A-WIND", geom.a, geom.b);
      dxf.line("A-WIND", p1a, p1b);
      dxf.line("A-WIND", p2a, p2b);
      dxf.line("A-WIND", p1a, p2a);
      dxf.line("A-WIND", p1b, p2b);
    }
  }

  // 4. Deterministic Dimension Chains
  if (includeDimensions) {
    const dims = computeDimensionChains(model, { units });
    const tick = 0.08;
    for (const dim of dims) {
      // Main dimension bar
      dxf.line("A-DIM", dim.offsetA, dim.offsetB);
      // Extension lines (for exterior dimensions)
      if (dim.kind !== "interior") {
        dxf.line("A-DIM", dim.a, dim.offsetA);
        dxf.line("A-DIM", dim.b, dim.offsetB);
      }
      // Architectural 45° tick marks at both ends
      dxf.line("A-DIM", { x: dim.offsetA.x - tick, z: dim.offsetA.z - tick }, { x: dim.offsetA.x + tick, z: dim.offsetA.z + tick });
      dxf.line("A-DIM", { x: dim.offsetB.x - tick, z: dim.offsetB.z - tick }, { x: dim.offsetB.x + tick, z: dim.offsetB.z + tick });
      const mid: Pt = { x: (dim.offsetA.x + dim.offsetB.x) / 2, z: (dim.offsetA.z + dim.offsetB.z) / 2 };
      const labelPos: Pt = dim.orientation === "vertical"
        ? { x: mid.x - 0.14, z: mid.z }
        : { x: mid.x - 0.22, z: mid.z - 0.08 };
      dxf.text("A-DIM", labelPos, 0.12, dim.label, dim.orientation === "vertical" ? 90 : 0);
    }
  }

  // 5. Furniture placements (when present)
  if (opts.placements?.length && opts.lookup) {
    const lvlPlacements = effectiveLevels?.enabled
      ? filterPlacementsForLevel(opts.placements, targetLevelIndex)
      : opts.placements;
    for (const p of lvlPlacements) {
      const item = opts.lookup(p.itemId);
      if (!item) continue;
      const box = furnitureFootprint(p, item);
      dxf.lwpolyline("A-FURN", box, true);
      dxf.text("A-FURN", { x: p.x - 0.25, z: p.z }, 0.1, item.name[lang] || item.name.en);
    }
  }

  // 5b. Multi-story stairs (A-STAIR) & double-height voids (A-VOID)
  emitStairsAndVoidsToDxf(dxf, effectiveLevels, targetLevelIndex, model.rooms, 0);

  // 6 & 7. Split Electrical, Plumbing & Heating MEP layers (skips degenerate zero-length vertical LINEs -> emits riser CIRCLEs)
  emitMepToDxf(dxf, opts.electrical, opts.plumbing, opts.heating, 0);

  // 7b. Optional 4-Way Room Wall Elevations (A-North / B-South / C-East / D-West)
  let outMaxX = resolvedFp.bounds.maxX;
  let outMaxZ = resolvedFp.bounds.maxZ;
  if (opts.roomElevations?.length) {
    const eb = emitRoomElevationsToDxf(opts.roomElevations, dxf, {
      originX: resolvedFp.bounds.minX,
      originZ: resolvedFp.bounds.maxZ + 2.2,
      maxRooms: 6,
    });
    outMaxX = Math.max(outMaxX, eb.maxX);
    outMaxZ = Math.max(outMaxZ, eb.maxZ);
  }

  // 8. Title block footer
  const qty = computeQuantities(model);
  const titleText = opts.title ?? resolvedFp.name[lang] ?? resolvedFp.name.en ?? "Kanshan Home Plan";
  dxf.text(
    "A-TITLE",
    { x: resolvedFp.bounds.minX, z: resolvedFp.bounds.maxZ + 1.1 },
    0.18,
    `${titleText} | Area: ${fmtArea(qty.totalAreaM2, units)} | Rooms: ${qty.rooms.length} | Units: ${dxfUnit}`,
  );

  return dxf.build(dxfUnit, { ...resolvedFp.bounds, maxX: outMaxX, maxZ: outMaxZ });
}

function dxfElecTag(device: string, h: number): string {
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
    light: "LT",
    fan: "EF",
    ap: "AP",
    mirror: "ML",
    curtain: "CUR",
  };
  const tag = map[device] ?? device.toUpperCase().slice(0, 4);
  return `${tag} +${h.toFixed(1)}m`;
}

function dxfPlumbTag(kind: string, h: number): string {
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
  const tag = map[kind] ?? kind.toUpperCase().slice(0, 4);
  return `${tag} +${h.toFixed(1)}m`;
}

/**
 * Emit split MEP CAD layers (`E-POWER`, `E-LIGHT`, `E-DATA`, `E-HVAC`, `E-SHIELD`, `P-COLD`, `P-HOT`, `P-DRAIN`, `H-HEAT`,
 * plus equipment origin markers, ring-final return legs, device elevation TEXT, plumbing fixtures/headerBox & multi-floor risers).
 */
function emitMepToDxf(
  dxf: DxfBuilder,
  electrical?: ElectricalPlan,
  plumbing?: PlumbingPlan,
  heating?: HeatingPlan | null,
  offsetX = 0,
): void {
  const sh = (p: Pt): Pt => ({ x: p.x + offsetX, z: p.z });
  const emitSeg = (layer: string, a: Pt, b: Pt) => {
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.005) {
      dxf.circle(layer, sh(a), 0.035);
    } else {
      dxf.line(layer, sh(a), sh(b));
    }
  };

  if (electrical) {
    if (electrical.panel) {
      dxf.circle("E-ELEC", sh(electrical.panel.at), 0.14);
      dxf.text("E-ELEC", sh({ x: electrical.panel.at.x + 0.16, z: electrical.panel.at.z }), 0.11, `DB +${(electrical.panel.h || 1.5).toFixed(1)}m`);
    }
    if (electrical.networkBox) {
      dxf.circle("E-DATA", sh(electrical.networkBox.at), 0.12);
      dxf.text("E-DATA", sh({ x: electrical.networkBox.at.x + 0.14, z: electrical.networkBox.at.z }), 0.1, `NET +${(electrical.networkBox.h || 0.4).toFixed(1)}m`);
    }
    for (const pt of electrical.points) {
      const layer = pt.cls === "data" ? "E-DATA" : pt.cls === "lighting" ? "E-LIGHT" : "E-POWER";
      dxf.circle(layer, sh(pt.at), 0.07);
      if (pt.mount === "wall") {
        dxf.text(layer, sh({ x: pt.at.x + 0.09, z: pt.at.z }), 0.07, dxfElecTag(pt.device, pt.h));
      }
    }
    for (const circuit of electrical.circuits) {
      const layer = circuit.cls === "lighting" ? "E-LIGHT" : "E-POWER";
      for (const seg of circuit.segments) {
        emitSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
      for (const seg of circuit.returnLegSegments ?? []) {
        emitSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
    if (electrical.dataRoute) {
      for (const seg of electrical.dataRoute.segments) {
        emitSeg("E-DATA", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
    // HVAC refrigerant piping & outdoor AC condenser markers on E-HVAC
    if (electrical.refrigerant) {
      for (const seg of electrical.refrigerant.segments) {
        emitSeg("E-HVAC", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
    for (const od of electrical.acOutdoors ?? []) {
      dxf.circle("E-HVAC", sh(od.at), 0.16);
      dxf.text("E-HVAC", sh({ x: od.at.x + 0.18, z: od.at.z }), 0.1, "AC-OD");
    }
    // Multi-floor vertical electrical risers
    for (const riser of electrical.risers ?? []) {
      dxf.circle("E-ELEC", sh({ x: riser.x, z: riser.z }), 0.13);
      dxf.circle("E-ELEC", sh({ x: riser.x, z: riser.z }), 0.06);
      dxf.text("E-ELEC", sh({ x: riser.x + 0.15, z: riser.z }), 0.08, "E-RISER");
    }
  }

  if (plumbing) {
    if (plumbing.headerBox) {
      dxf.circle("P-WATER", sh(plumbing.headerBox.at), 0.14);
      dxf.text("P-WATER", sh({ x: plumbing.headerBox.at.x + 0.16, z: plumbing.headerBox.at.z }), 0.1, "HDR");
    }
    if (plumbing.supply) {
      dxf.circle("P-WATER", sh(plumbing.supply.at), 0.12);
      dxf.text("P-WATER", sh({ x: plumbing.supply.at.x + 0.14, z: plumbing.supply.at.z }), 0.1, "W-IN");
    }
    for (const st of plumbing.stacks) {
      dxf.circle("P-DRAIN", sh(st.at), 0.12);
      dxf.text("P-DRAIN", sh({ x: st.at.x + 0.14, z: st.at.z }), 0.1, "STACK");
    }
    for (const fx of plumbing.fixtures) {
      const layer = fx.systems.includes("drain") && !fx.systems.includes("cold") && !fx.systems.includes("hot") ? "P-DRAIN" : "P-WATER";
      dxf.circle(layer, sh(fx.at), 0.075);
      dxf.text(layer, sh({ x: fx.at.x + 0.09, z: fx.at.z }), 0.07, dxfPlumbTag(fx.kind, fx.h));
    }
    for (const run of plumbing.runs) {
      const layer = run.system === "drain" ? "P-DRAIN" : run.system === "hot" ? "P-HOT" : "P-COLD";
      for (const seg of run.segments) {
        emitSeg(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
    // Multi-floor vertical plumbing risers
    for (const riser of plumbing.risers ?? []) {
      const layer = riser.system === "drain" ? "P-DRAIN" : "P-WATER";
      dxf.circle(layer, sh({ x: riser.x, z: riser.z }), 0.13);
      dxf.circle(layer, sh({ x: riser.x, z: riser.z }), 0.06);
      dxf.text(layer, sh({ x: riser.x + 0.15, z: riser.z }), 0.08, "P-RISER");
    }
  }

  if (electrical) {
    const crossings = detectMepCrossings({
      circuits: electrical.circuits,
      dataRoute: electrical.dataRoute,
      plumbingRuns: plumbing?.runs ?? [],
    });
    for (const cr of crossings) {
      if (cr.kind !== "power_data_bridge") continue;
      dxf.circle("E-SHIELD", sh({ x: cr.x, z: cr.z }), 0.08);
      dxf.text("E-SHIELD", sh({ x: cr.x + 0.1, z: cr.z }), 0.08, "FOIL");
    }
  }

  if (heating?.enabled) {
    if (heating.manifold) {
      dxf.circle("H-HEAT", sh(heating.manifold.at), 0.12);
      dxf.text("H-HEAT", sh({ x: heating.manifold.at.x + 0.14, z: heating.manifold.at.z }), 0.1, "UFH");
    }
    for (const loop of heating.loops) {
      for (const seg of loop.supplySegments ?? []) emitSeg("H-HEAT", seg.a, seg.b);
      for (const seg of loop.segments) emitSeg("H-HEAT", seg.a, seg.b);
      for (const seg of loop.returnSegments ?? []) emitSeg("H-HEAT", seg.a, seg.b);
    }
  }
}
