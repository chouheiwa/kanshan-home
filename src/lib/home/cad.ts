import DxfParser, { type IEntity, type IInsertEntity, type ILineEntity, type ILwpolylineEntity, type IMtextEntity, type IPoint, type IPointEntity, type IPolylineEntity, type ITextEntity } from "dxf-parser";
import { polygonArea, roomKind, validateImportedPlan } from "./importPlan";
import { pointInPolygon } from "./layout";
import { planFromRaster } from "./rasterPlan";
import type { ImportedFloorplan, Pt, WallClue } from "./types";

const units: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 10: 0.9144, 14: 0.1 };
const structural = /load.?bearing|structur|shear|^s[-_ ]?wall|承重|剪力|結構|结构/i;
const walls = /wall|墙|牆/i;
const door = /door|门洞|門洞/i;
const toPoint = (p: IPoint): Pt => ({ x: p.x, z: -p.y });
const valid = (p: IPoint | undefined): p is IPoint => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

function polyline(entity: IEntity) {
  if (entity.type !== "LWPOLYLINE" && entity.type !== "POLYLINE" && entity.type !== "LINE") return null;
  const line = entity as ILwpolylineEntity | IPolylineEntity | ILineEntity;
  if (!line.vertices?.every(valid) || line.vertices.length < 2 || line.vertices.length > 1500) return null;
  return { points: line.vertices.map(toPoint), closed: "shape" in line && line.shape, width: "width" in line ? line.width : 0 };
}

export function parseDxf(text: string, widthMetres?: number, format: "dxf" | "dwg" = "dxf"): ImportedFloorplan {
  if (!/^\s*0\s*\r?\n(?:SECTION|EOF)/im.test(text)) throw new Error("Use an ASCII DXF exported from CAD.");
  const dxf = new DxfParser().parseSync(text);
  if (!dxf?.entities?.length || dxf.entities.length > 20000) throw new Error("The CAD drawing has no usable geometry or contains too many entities.");
  const entities = dxf.entities.filter((e) => !e.inPaperSpace && e.visible !== false);
  const lines = entities.flatMap((e) => {
    const line = polyline(e);
    return line ? [{ ...line, layer: e.layer ?? "" }] : [];
  });
  const labels = entities.flatMap((e) => {
    const text = e as ITextEntity | IMtextEntity;
    const pos = text.type === "TEXT" ? (text as ITextEntity).startPoint : text.type === "MTEXT" ? (text as IMtextEntity).position : undefined;
    const label = text.text;
    return valid(pos) && typeof label === "string" && roomKind(label) !== "other" ? [{ pos: toPoint(pos), label }] : [];
  });
  const candidates = lines.filter((l) => l.closed && l.points.length >= 3 && l.points.length <= 100 && !walls.test(l.layer) && !structural.test(l.layer) && !door.test(l.layer));
  const named = candidates.filter((l) => /room|space|房间|房間|房|厅|廳/i.test(l.layer) || roomKind(l.layer) !== "other");
  const described = candidates.filter((l) => labels.some(({ pos }) => pointInPolygon(pos, l.points)));
  const wallLines = lines.filter((l) => walls.test(l.layer) || structural.test(l.layer));
  const outlines = named.length ? named : described.length ? described : wallLines.length ? [] : candidates;
  const extentLines = outlines.length ? outlines : wallLines.length ? wallLines : lines.filter((l) => !/furn|家具|dim|标注|標註/i.test(l.layer));
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const { points } of extentLines) for (const p of points) {
    minX = Math.min(minX, p.x); minZ = Math.min(minZ, p.z);
    maxX = Math.max(maxX, p.x); maxZ = Math.max(maxZ, p.z);
  }
  const span = maxX - minX;
  const unit = units[Number(dxf.header?.$INSUNITS)];
  if (!(span > 0) || !(maxZ > minZ)) throw new Error("No usable floor outlines or wall layers found.");
  if (!unit && !widthMetres) throw new Error("The CAD drawing has no recognized unit. Enter the plan width in metres.");
  const scale = widthMetres ? widthMetres / span : unit;
  if (Math.max(span, maxZ - minZ) * scale > 60) throw new Error("Crop to one dwelling or correct the plan width.");
  const convert = (p: Pt) => ({ x: (p.x - minX) * scale, z: (p.z - minZ) * scale });
  const doors = entities.flatMap((e) => {
    const pos = e.type === "POINT" ? (e as IPointEntity).position : e.type === "INSERT" ? (e as IInsertEntity).position : undefined;
    return door.test(`${e.layer} ${e.type === "INSERT" ? (e as IInsertEntity).name : ""}`) && valid(pos) ? [convert(toPoint(pos))] : [];
  });
  const wallClues: WallClue[] = lines.flatMap<WallClue>((l) => {
    const reason = structural.test(l.layer) ? "label" : walls.test(l.layer) && l.width * scale >= 0.22 && l.width * scale <= 0.8 ? "thick" : null;
    if (!reason) return [];
    const pts = l.closed ? [...l.points, l.points[0]] : l.points;
    return pts.slice(1).map((b, i) => ({ a: convert(pts[i]), b: convert(b), reason }));
  }).slice(0, 140);
  if (!outlines.length) {
    if (extentLines.reduce((count, line) => count + line.points.length, 0) > 30000) throw new Error("Export only the relevant wall layers or room outlines.");
    const factor = 660 / Math.max(span, maxZ - minZ);
    const width = Math.round(span * factor) + 14, height = Math.round((maxZ - minZ) * factor) + 14;
    const pixels = new Uint8Array(width * height).fill(255);
    const plot = (a: Pt, b: Pt) => {
      const steps = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) * factor));
      for (let i = 0; i <= steps; i++) {
        const x = 6 + Math.round((a.x - minX + (b.x - a.x) * i / steps) * factor);
        const z = 6 + Math.round((a.z - minZ + (b.z - a.z) * i / steps) * factor);
        pixels[z * width + x] = pixels[(z + 1) * width + x] = pixels[z * width + x + 1] = 0;
      }
    };
    for (const l of extentLines) l.points.forEach((p, i) => {
      if (i || l.closed) plot(l.points[(i + l.points.length - 1) % l.points.length], p);
    });
    const raster = planFromRaster({ pixels, width, height }, (Math.round(span * factor) + 2) / factor * scale);
    return validateImportedPlan({
      ...raster, format, doors, wallClues,
      rooms: raster.rooms.map((room) => {
        const label = labels.find((l) => pointInPolygon(convert(l.pos), room.polygon))?.label;
        return { polygon: room.polygon, kind: label ? roomKind(label) : "other", label };
      }),
    });
  }
  const usable = outlines
    .map((l) => ({ ...l, area: polygonArea(l.points) * scale * scale }))
    .filter((l) => l.area >= 0.6 && l.area <= 1000);
  const containsOther = (line: typeof usable[number]) => usable.some((other) => (
    other.area < line.area * 0.8 && other.points.every((p) => pointInPolygon(p, line.points))
  ));
  if (!named.length && !described.length && usable.some(containsOther))
    throw new Error("Nested outlines have no room labels. Export the room or wall layers only.");
  const rooms = usable.filter((line) => !containsOther(line)).map((l) => {
      const label = labels.find(({ pos }) => pointInPolygon(pos, l.points))?.label;
      return { polygon: l.points.map(convert), label, kind: roomKind(label ?? l.layer) };
    });
  return validateImportedPlan({ format, rooms, doors, wallClues });
}
