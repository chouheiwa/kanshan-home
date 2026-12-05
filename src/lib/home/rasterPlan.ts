import { distanceToEdge, polygonArea, validateImportedPlan } from "./importPlan";
import type { ImportedFloorplan, Pt, WallClue } from "./types";

export type Raster = { pixels: Uint8Array; width: number; height: number };
type Region = { boundary: Pt[] };

function outline(cells: number[], ids: Int32Array, region: number, width: number): Pt[] {
  const stride = width + 1;
  const edges = new Map<number, number[]>();
  function edge(from: number, to: number) {
    const ends = edges.get(from);
    if (ends) ends.push(to);
    else edges.set(from, [to]);
  }
  for (const cell of cells) {
    const x = cell % width, y = Math.floor(cell / width), v = y * stride + x;
    if (ids[cell - width] !== region) edge(v, v + 1);
    if (ids[cell + 1] !== region) edge(v + 1, v + 1 + stride);
    if (ids[cell + width] !== region) edge(v + 1 + stride, v + stride);
    if (ids[cell - 1] !== region) edge(v + stride, v);
  }
  let largest: Pt[] = [];
  let area = 0;
  while (edges.size) {
    const first = edges.keys().next().value!;
    const loop: Pt[] = [];
    let at = first;
    do {
      loop.push({ x: at % stride, z: Math.floor(at / stride) });
      const ends = edges.get(at);
      if (!ends) break;
      const next = ends.pop()!;
      if (!ends.length) edges.delete(at);
      at = next;
    } while (at !== first);
    const size = at === first ? polygonArea(loop) : 0;
    if (size > area) {
      largest = loop;
      area = size;
    }
  }
  // Remove collinear runs, then approximate stair-step edges on scans.
  const line = largest.filter((p, i, all) => {
    const a = all[(i + all.length - 1) % all.length], b = all[(i + 1) % all.length];
    return (a.x - p.x) * (b.z - p.z) !== (a.z - p.z) * (b.x - p.x);
  });
  function simplify(points: Pt[], epsilon: number): Pt[] {
    if (points.length < 3) return points;
    let split = 0, farthest = epsilon;
    for (let i = 1; i < points.length - 1; i++) {
      const d = distanceToEdge(points[i], points[0], points[points.length - 1]);
      if (d > farthest) { split = i; farthest = d; }
    }
    if (!split) return [points[0], points[points.length - 1]];
    return [...simplify(points.slice(0, split + 1), epsilon).slice(0, -1), ...simplify(points.slice(split), epsilon)];
  }
  const end = Math.floor(line.length / 2);
  return line.length < 5 ? line : [...simplify(line.slice(0, end + 1), 2).slice(0, -1), ...simplify([...line.slice(end), line[0]], 2).slice(0, -1)];
}

function sealDoorGaps(raster: Raster, scale: number, ids: Int32Array): Pt[] {
  if (0.5 / scale < 5) return [];
  const { width, height, pixels } = raster;
  const candidates: Pt[] = [];
  for (const across of [true, false]) {
    const length = across ? width : height;
    const count = across ? height : width;
    const minimumRun = Math.max(3, Math.round(0.16 / scale));
    const minGap = Math.round(0.52 / scale), maxGap = Math.round(1.15 / scale);
    const pixel = (line: number, position: number) => across ? line * width + position : position * width + line;
    let previous: Array<[number, number]> = [];
    for (let line = 0; line < count; line++) {
      const gaps: Array<[number, number]> = [];
      let lastEnd = -1, lastWidth = 0;
      for (let cursor = 0; cursor < length;) {
        while (cursor < length && pixels[pixel(line, cursor)] >= 100) cursor++;
        const start = cursor;
        while (cursor < length && pixels[pixel(line, cursor)] < 100) cursor++;
        const gap = start - lastEnd;
        if (lastEnd >= 0 && gap >= minGap && gap <= maxGap && Math.min(lastWidth, cursor - start) >= minimumRun) gaps.push([lastEnd, start]);
        lastEnd = cursor;
        lastWidth = cursor - start;
      }
      for (const [start, end] of gaps) {
        if (!previous.some(([a, b]) => Math.abs(start - a) <= 1 && Math.abs(end - b) <= 1)) continue;
        for (let p = start; p < end; p++) {
          ids[pixel(line - 1, p)] = -1;
          ids[pixel(line, p)] = -1;
        }
        const mid = (start + end) / 2;
        const point = across ? { x: mid, z: line - 0.5 } : { x: line - 0.5, z: mid };
        if (candidates.length < 72 && !candidates.some((p) => Math.hypot(p.x - point.x, p.z - point.z) * scale < 0.35)) candidates.push(point);
      }
      previous = gaps;
    }
  }
  return candidates;
}

export function planFromRaster(
  { pixels, width, height }: Raster,
  widthMetres: number,
  format: "png" | "jpg" | "webp" = "png",
): ImportedFloorplan {
  const ids = new Int32Array(width * height);
  const regions: Region[] = [];
  let minX = width, maxX = 0, minY = height, maxY = 0;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] >= 100) continue;
    ids[i] = -1;
    const x = i % width, y = Math.floor(i / width);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const scale = widthMetres / (maxX - minX + 1);
  if (!Number.isFinite(scale) || scale <= 0 || maxX - minX < 8) throw new Error("No wall strokes found in the image.");
  const doorCandidates = sealDoorGaps({ pixels, width, height }, scale, ids);
  let id = 0;
  const minCells = Math.max(75, 0.8 / (scale * scale));
  for (let i = 0; i < ids.length; i++) {
    if (ids[i]) continue;
    const cells = [i];
    const region = ++id;
    ids[i] = region;
    let outside = false;
    for (let j = 0; j < cells.length; j++) {
      const cell = cells[j], x = cell % width;
      const neighbors = [cell - width, cell + width];
      if (x > 0) neighbors.push(cell - 1);
      if (x < width - 1) neighbors.push(cell + 1);
      if (x === 0 || x === width - 1 || cell < width || cell >= ids.length - width) outside = true;
      for (const next of neighbors) if (ids[next] === 0) { ids[next] = region; cells.push(next); }
    }
    if (!outside && cells.length >= minCells) {
      if (regions.length >= 36) throw new Error("Too many enclosed areas. Crop to a single apartment.");
      regions.push({ boundary: outline(cells, ids, region, width) });
    }
  }
  const convert = (p: Pt) => ({ x: (p.x - minX) * scale, z: (p.z - minY) * scale });
  const wallClues: WallClue[] = [];
  for (const { boundary } of regions) boundary.forEach((a, i) => {
    const b = boundary[(i + 1) % boundary.length];
    const len = Math.hypot(a.x - b.x, a.z - b.z);
    if (len * scale < 0.9) return;
    const runs = [0.25, 0.5, 0.75].map((t) => {
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const dx = (b.z - a.z) / len, dz = (a.x - b.x) / len;
      let run = 0;
      for (let k = 0.5; k * scale <= 0.65; k += 1) {
        const px = Math.floor(x + dx * k), pz = Math.floor(z + dz * k);
        if (px < 0 || px >= width || pz < 0 || pz >= height || pixels[pz * width + px] >= 100) break;
        run++;
      }
      return run * scale;
    });
    if (runs.every((size) => size >= 0.22 && size < 0.64)) wallClues.push({ a: convert(a), b: convert(b), reason: "thick" });
  });
  if (!regions.length) throw new Error("No enclosed rooms found. Use a clean, cropped plan or configure a vision model.");
  return validateImportedPlan({ format, rooms: regions.map(({ boundary }) => ({ polygon: boundary.map(convert) })), doors: doorCandidates.map(convert), wallClues });
}
