// Pure-TS ASCII DXF construction-drawing exporter (zero WASM/native binary dependency).
// Clean-room implementation inspired by laurent512/opencalque (MIT).
// Compatible with AutoCAD, LibreCAD, QCAD, and roundtrip parsing via dxf-parser / src/lib/home/cad.ts.

import { roomInterior } from "../geometry";
import type { ElectricalPlan } from "../electric/plan";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Lang, Placement, Pt, Units, WallClue } from "../types";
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
  /** Optional electrical plan (emits E-ELEC and E-DATA layers). */
  electrical?: ElectricalPlan;
  /** Optional plumbing plan (emits P-WATER and P-DRAIN layers). */
  plumbing?: PlumbingPlan;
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
  { name: "E-ELEC", color: 30 },
  { name: "E-DATA", color: 6 },
  { name: "P-WATER", color: 5 },
  { name: "P-DRAIN", color: 3 },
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

/**
 * Export a Floorplan (and optional 2D model, furniture placements, and MEP plans) as ASCII DXF.
 */
export function exportPlanToDxf(fp: Floorplan & { wallClues?: WallClue[] }, opts: DxfExportOptions = {}): string {
  const dxfUnit = opts.dxfUnit ?? "mm";
  const lang = opts.lang ?? "en";
  const units = opts.units ?? "metric";
  const includeWindows = opts.includeWindows !== false;
  const includeDimensions = opts.includeDimensions !== false;

  const model = opts.model ?? fromFloorplan(fp, { includeInferredWindows: includeWindows });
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
    for (const p of opts.placements) {
      const item = opts.lookup(p.itemId);
      if (!item) continue;
      const box = furnitureFootprint(p, item);
      dxf.lwpolyline("A-FURN", box, true);
      dxf.text("A-FURN", { x: p.x - 0.25, z: p.z }, 0.1, item.name[lang] || item.name.en);
    }
  }

  // 6. Electrical MEP layers (when present)
  if (opts.electrical) {
    const elec = opts.electrical;
    if (elec.panel) {
      dxf.circle("E-ELEC", elec.panel.at, 0.14);
      dxf.text("E-ELEC", { x: elec.panel.at.x + 0.16, z: elec.panel.at.z }, 0.11, "DB");
    }
    for (const pt of elec.points) {
      const layer = pt.cls === "data" ? "E-DATA" : "E-ELEC";
      dxf.circle(layer, pt.at, 0.07);
    }
    for (const circuit of elec.circuits) {
      for (const seg of circuit.segments) {
        dxf.line("E-ELEC", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
    if (elec.dataRoute) {
      for (const seg of elec.dataRoute.segments) {
        dxf.line("E-DATA", { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
  }

  // 7. Plumbing MEP layers (when present)
  if (opts.plumbing) {
    const plumb = opts.plumbing;
    if (plumb.supply) {
      dxf.circle("P-WATER", plumb.supply.at, 0.12);
      dxf.text("P-WATER", { x: plumb.supply.at.x + 0.14, z: plumb.supply.at.z }, 0.1, "W-IN");
    }
    for (const st of plumb.stacks) {
      dxf.circle("P-DRAIN", st.at, 0.12);
      dxf.text("P-DRAIN", { x: st.at.x + 0.14, z: st.at.z }, 0.1, "STACK");
    }
    for (const run of plumb.runs) {
      const layer = run.system === "drain" ? "P-DRAIN" : "P-WATER";
      for (const seg of run.segments) {
        dxf.line(layer, { x: seg.a.x, z: seg.a.z }, { x: seg.b.x, z: seg.b.z });
      }
    }
  }

  // 8. Title block footer
  const qty = computeQuantities(model);
  const titleText = opts.title ?? fp.name[lang] ?? fp.name.en ?? "Kanshan Home Plan";
  dxf.text(
    "A-TITLE",
    { x: fp.bounds.minX, z: fp.bounds.maxZ + 1.1 },
    0.18,
    `${titleText} | Area: ${fmtArea(qty.totalAreaM2, units)} | Rooms: ${qty.rooms.length} | Units: ${dxfUnit}`,
  );

  return dxf.build(dxfUnit, fp.bounds);
}
