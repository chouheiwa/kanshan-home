// Hatch/grid-resistant one-click raster room capture (flood-fill + boundary trace + simplification).
// Clean-room pure TypeScript inspired by HexNinja555/opentakeoff (Apache-2.0).

import { distanceToEdge, polygonArea } from "../importPlan";
import type { Pt } from "../types";
import { pixelToWorld, type PxPoint, type ScaleCalibration } from "./scale";

export type GrayscaleRaster = {
  pixels: Uint8Array;
  width: number;
  height: number;
};

export type WallBarrierOptions = {
  /** Pixels darker than this luminance (0..255) count as ink. Omit for auto-threshold. */
  inkThreshold?: number;
  /** Minimum stroke thickness (px) treated as a wall rather than hatch/grid/dimension line. Default 3. */
  minWallPx?: number;
  /** Minimum connected-component size (px) kept as structural wall (filters interior text & symbols). */
  minComponentPx?: number;
  /** Bridge collinear wall openings in the doorway range so flood-fill stays in one room. Default true. */
  sealDoorGaps?: boolean;
  /** Minimum doorway gap in pixels. */
  doorMinPx?: number;
  /** Maximum doorway gap in pixels. */
  doorMaxPx?: number;
};

export type WallBarrierResult = {
  barrier: Uint8Array;
  inkThreshold: number;
  hatchFilteredPx: number;
  wallPxCount: number;
};

export type OneClickOptions = WallBarrierOptions & {
  /** Ramer-Douglas-Peucker simplification epsilon in pixels. Default 2.2. */
  simplifyEpsPx?: number;
  /** Snap near-horizontal / near-vertical edges within this angle (degrees). Default 3.5. */
  regularizeAngleDeg?: number;
  /** Minimum pixel area to accept a captured room. Default 120. */
  minAreaPx?: number;
  /** Maximum fraction of total image area allowed before classifying as a leak. Default 0.82. */
  maxAreaFraction?: number;
  /** Optional calibration to also produce metric world coordinates and m² area. */
  calibration?: ScaleCalibration;
  /** Origin pixel for metric coordinate conversion (defaults to { x: 0, y: 0 }). */
  originPx?: PxPoint;
};

export type OneClickResult = {
  ok: boolean;
  reason?: "out_of_bounds" | "on_wall" | "leaked" | "too_small" | "degenerate";
  pixelPolygon: PxPoint[];
  worldPolygon?: Pt[];
  areaPx: number;
  areaM2?: number;
  perimeterPx: number;
  perimeterM?: number;
  seed: PxPoint;
  hatchFilteredPx: number;
  wallPxCount: number;
  fallbackUsed: boolean;
  confidence: "high" | "medium" | "low";
};

/**
 * Convert browser Canvas RGBA pixel buffer into luminance GrayscaleRaster.
 */
export function rgbaToGrayscale(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayscaleRaster {
  const count = width * height;
  const pixels = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const a = rgba[o + 3] / 255;
    // Composite transparent pixels over white paper background
    const r = rgba[o] * a + 255 * (1 - a);
    const g = rgba[o + 1] * a + 255 * (1 - a);
    const b = rgba[o + 2] * a + 255 * (1 - a);
    pixels[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return { pixels, width, height };
}

/**
 * Compute an adaptive ink threshold suited for white-background architectural PDFs and scans.
 * Clamped to [95, 195] so faint grids or light gray scans behave deterministically.
 */
export function estimateInkThreshold(pixels: Uint8Array): number {
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor(pixels.length / 40_000));
  let total = 0;
  for (let i = 0; i < pixels.length; i += step) {
    hist[pixels[i]]++;
    total++;
  }
  if (!total) return 145;
  // Otsu variance maximization on sampled luminance histogram
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestT = 145;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      bestT = t;
    }
  }
  return Math.max(95, Math.min(195, bestT));
}

function measureAxisRun(
  ink: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  cap: number,
): number {
  let run = 1;
  for (let step = 1; step < cap; step++) {
    const nx = x + dx * step;
    const ny = y + dy * step;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height || !ink[ny * width + nx]) break;
    run++;
  }
  for (let step = 1; step < cap; step++) {
    const nx = x - dx * step;
    const ny = y - dy * step;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height || !ink[ny * width + nx]) break;
    run++;
    if (run >= cap) return cap;
  }
  return Math.min(run, cap);
}

function sealBarrierDoorGaps(
  barrier: Uint8Array,
  width: number,
  height: number,
  minGap: number,
  maxGap: number,
): void {
  if (minGap < 4 || maxGap <= minGap) return;
  const minRun = Math.max(4, Math.round(minGap * 0.35));

  for (const horizontal of [true, false]) {
    const span = horizontal ? width : height;
    const lines = horizontal ? height : width;
    const idx = (line: number, pos: number) => (horizontal ? line * width + pos : pos * width + line);
    let prevGaps: Array<[number, number]> = [];
    for (let line = 0; line < lines; line++) {
      const gaps: Array<[number, number]> = [];
      let lastEnd = -1;
      let lastWidth = 0;
      for (let cursor = 0; cursor < span; ) {
        while (cursor < span && !barrier[idx(line, cursor)]) cursor++;
        const start = cursor;
        while (cursor < span && barrier[idx(line, cursor)]) cursor++;
        const gap = start - lastEnd;
        const wallRun = cursor - start;
        if (lastEnd >= 0 && gap >= minGap && gap <= maxGap && Math.min(lastWidth, wallRun) >= minRun) {
          gaps.push([lastEnd, start]);
        }
        lastEnd = cursor;
        lastWidth = wallRun;
      }
      for (const [start, end] of gaps) {
        if (!prevGaps.some(([a, b]) => Math.abs(start - a) <= 2 && Math.abs(end - b) <= 2)) continue;
        for (let p = start; p < end; p++) {
          if (line > 0) barrier[idx(line - 1, p)] = 1;
          barrier[idx(line, p)] = 1;
        }
      }
      prevGaps = gaps;
    }
  }
}

/**
 * Build a hatch/grid/text-resistant binary wall barrier mask (1 = wall barrier, 0 = traversable floor).
 * Uses 4-axis minimum stroke thickness to strip thin tile grids, diagonal hatches, and dimension lines,
 * then removes small isolated interior ink islands (text/furniture symbols) and optionally seals door gaps.
 */
export function buildWallBarrierMask(raster: GrayscaleRaster, opts: WallBarrierOptions = {}): WallBarrierResult {
  const { pixels, width, height } = raster;
  const total = width * height;
  const inkThreshold = opts.inkThreshold ?? estimateInkThreshold(pixels);
  const minWallPx = Math.max(1, Math.round(opts.minWallPx ?? 3));
  const minComponentPx = Math.max(0, Math.round(opts.minComponentPx ?? Math.max(24, Math.round(Math.min(width, height) * 0.14))));

  const ink = new Uint8Array(total);
  let inkCount = 0;
  for (let i = 0; i < total; i++) {
    if (pixels[i] < inkThreshold) {
      ink[i] = 1;
      inkCount++;
    }
  }

  const barrier = new Uint8Array(total);
  let wallPxCount = 0;

  if (minWallPx <= 1) {
    barrier.set(ink);
    wallPxCount = inkCount;
  } else {
    const cap = minWallPx + 1;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        if (!ink[row + x]) continue;
        const rH = measureAxisRun(ink, width, height, x, y, 1, 0, cap);
        if (rH < minWallPx) continue;
        const rV = measureAxisRun(ink, width, height, x, y, 0, 1, cap);
        if (rV < minWallPx) continue;
        const rD1 = measureAxisRun(ink, width, height, x, y, 1, 1, cap);
        if (rD1 < minWallPx) continue;
        const rD2 = measureAxisRun(ink, width, height, x, y, 1, -1, cap);
        if (rD2 < minWallPx) continue;
        barrier[row + x] = 1;
        wallPxCount++;
      }
    }

    // Close 1px notches/pinholes inside surviving thick walls (prevents scan speckles from leaking)
    const closed = new Uint8Array(barrier);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (barrier[idx] || !ink[idx]) continue;
        const n = barrier[idx - 1] + barrier[idx + 1] + barrier[idx - width] + barrier[idx + width];
        if (n >= 2) {
          closed[idx] = 1;
          wallPxCount++;
        }
      }
    }
    barrier.set(closed);
  }

  // Strip small isolated ink components (room name letters, small furniture symbols)
  if (minComponentPx > 0) {
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (!barrier[i] || visited[i]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;
      while (head < tail) {
        const cur = queue[head++];
        const x = cur % width;
        const y = (cur - x) / width;
        if (x > 0 && barrier[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; queue[tail++] = cur - 1; }
        if (x + 1 < width && barrier[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; queue[tail++] = cur + 1; }
        if (y > 0 && barrier[cur - width] && !visited[cur - width]) { visited[cur - width] = 1; queue[tail++] = cur - width; }
        if (y + 1 < height && barrier[cur + width] && !visited[cur + width]) { visited[cur + width] = 1; queue[tail++] = cur + width; }
      }
      if (tail < minComponentPx) {
        for (let k = 0; k < tail; k++) barrier[queue[k]] = 0;
        wallPxCount -= tail;
      }
    }
  }

  if (opts.sealDoorGaps !== false) {
    const doorMinPx = Math.max(5, Math.round(opts.doorMinPx ?? Math.min(width, height) * 0.03));
    const doorMaxPx = Math.max(doorMinPx + 4, Math.round(opts.doorMaxPx ?? Math.min(width, height) * 0.16));
    sealBarrierDoorGaps(barrier, width, height, doorMinPx, doorMaxPx);
  }

  const hatchFilteredPx = Math.max(0, inkCount - wallPxCount);
  return { barrier, inkThreshold, hatchFilteredPx, wallPxCount };
}

function findNearbyOpenPixel(barrier: Uint8Array, width: number, height: number, sx: number, sy: number, maxRadius = 6): PxPoint | null {
  if (!barrier[sy * width + sx]) return { x: sx, y: sy };
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = sx + dx;
        const y = sy + dy;
        if (x >= 0 && x < width && y >= 0 && y < height && !barrier[y * width + x]) {
          return { x, y };
        }
      }
    }
  }
  return null;
}

function traceOuterBoundary(cells: Int32Array, count: number, filled: Uint8Array, width: number, height: number): PxPoint[] {
  const stride = width + 1;
  const edges = new Map<number, number[]>();
  const addEdge = (from: number, to: number) => {
    const list = edges.get(from);
    if (list) list.push(to);
    else edges.set(from, [to]);
  };

  for (let i = 0; i < count; i++) {
    const cell = cells[i];
    const x = cell % width;
    const y = (cell - x) / width;
    const v = y * stride + x;
    if (y === 0 || !filled[cell - width]) addEdge(v, v + 1);
    if (x + 1 >= width || !filled[cell + 1]) addEdge(v + 1, v + 1 + stride);
    if (y + 1 >= height || !filled[cell + width]) addEdge(v + 1 + stride, v + stride);
    if (x === 0 || !filled[cell - 1]) addEdge(v + stride, v);
  }

  let largest: PxPoint[] = [];
  let bestArea = 0;

  while (edges.size > 0) {
    const start = edges.keys().next().value!;
    const loop: PxPoint[] = [];
    let cur = start;
    do {
      loop.push({ x: cur % stride, y: Math.floor(cur / stride) });
      const nexts = edges.get(cur);
      if (!nexts || !nexts.length) break;
      const next = nexts.pop()!;
      if (!nexts.length) edges.delete(cur);
      cur = next;
    } while (cur !== start);

    if (cur === start && loop.length >= 3) {
      const area = polygonArea(loop.map((p) => ({ x: p.x, z: p.y })));
      if (area > bestArea) {
        bestArea = area;
        largest = loop;
      }
    }
  }

  return largest;
}

function removeCollinear(points: PxPoint[]): PxPoint[] {
  if (points.length < 3) return points;
  return points.filter((p, i, all) => {
    const prev = all[(i + all.length - 1) % all.length];
    const next = all[(i + 1) % all.length];
    const cross = (prev.x - p.x) * (next.y - p.y) - (prev.y - p.y) * (next.x - p.x);
    return Math.abs(cross) > 1e-6;
  });
}

function rdpOpen(points: PxPoint[], epsilon: number): PxPoint[] {
  if (points.length < 3) return points;
  const first = points[0];
  const last = points[points.length - 1];
  const a: Pt = { x: first.x, z: first.y };
  const b: Pt = { x: last.x, z: last.y };
  let split = 0;
  let farthest = epsilon;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToEdge({ x: points[i].x, z: points[i].y }, a, b);
    if (d > farthest) {
      farthest = d;
      split = i;
    }
  }
  if (split === 0) return [first, last];
  const left = rdpOpen(points.slice(0, split + 1), epsilon);
  const right = rdpOpen(points.slice(split), epsilon);
  return [...left.slice(0, -1), ...right];
}

export function simplifyClosedPolygon(points: PxPoint[], epsilon: number): PxPoint[] {
  const clean = removeCollinear(points);
  if (clean.length < 4) return clean;
  // Split at the two mutually farthest points to avoid seam artifacts
  let idxA = 0;
  let idxB = Math.floor(clean.length / 2);
  let bestDist = -1;
  const step = Math.max(1, Math.floor(clean.length / 48));
  for (let i = 0; i < clean.length; i += step) {
    for (let j = i + 1; j < clean.length; j += step) {
      const d = Math.hypot(clean[j].x - clean[i].x, clean[j].y - clean[i].y);
      if (d > bestDist) {
        bestDist = d;
        idxA = i;
        idxB = j;
      }
    }
  }
  const rotated = [...clean.slice(idxA), ...clean.slice(0, idxA)];
  const split = (idxB - idxA + clean.length) % clean.length;
  const firstHalf = rdpOpen(rotated.slice(0, split + 1), epsilon);
  const secondHalf = rdpOpen([...rotated.slice(split), rotated[0]], epsilon);
  return removeCollinear([...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)]);
}

/**
 * Gently snap nearly horizontal / nearly vertical polygon edges (typical of scanned walls)
 * while preserving genuine diagonal/bay walls.
 */
function regularizePolygon(points: PxPoint[], maxAngleDeg: number): PxPoint[] {
  if (points.length < 4 || maxAngleDeg <= 0) return points;
  const tanMax = Math.tan((maxAngleDeg * Math.PI) / 180);
  const pts = points.map((p) => ({ ...p }));
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx > 4 && dy > 0 && dy / dx <= tanMax) {
      const midY = Math.round(((a.y + b.y) / 2) * 10) / 10;
      a.y = midY;
      b.y = midY;
    } else if (dy > 4 && dx > 0 && dx / dy <= tanMax) {
      const midX = Math.round(((a.x + b.x) / 2) * 10) / 10;
      a.x = midX;
      b.x = midX;
    }
  }
  return removeCollinear(pts);
}

function polygonPerimeterPx(points: PxPoint[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

function attemptFloodCapture(
  raster: GrayscaleRaster,
  seedX: number,
  seedY: number,
  opts: OneClickOptions,
  minWallPx: number,
): {
  status: "ok" | "on_wall" | "leaked" | "too_small" | "degenerate";
  pixelPolygon: PxPoint[];
  areaPx: number;
  seed: PxPoint;
  hatchFilteredPx: number;
  wallPxCount: number;
} {
  const { width, height } = raster;
  const total = width * height;
  const doorMinPx = opts.doorMinPx ?? (opts.calibration ? Math.round(0.5 * opts.calibration.pixelsPerMetre) : undefined);
  const doorMaxPx = opts.doorMaxPx ?? (opts.calibration ? Math.round(1.3 * opts.calibration.pixelsPerMetre) : undefined);

  const { barrier, hatchFilteredPx, wallPxCount } = buildWallBarrierMask(raster, {
    inkThreshold: opts.inkThreshold,
    minWallPx,
    minComponentPx: opts.minComponentPx,
    sealDoorGaps: opts.sealDoorGaps,
    doorMinPx,
    doorMaxPx,
  });

  const openSeed = findNearbyOpenPixel(barrier, width, height, seedX, seedY);
  if (!openSeed) {
    return { status: "on_wall", pixelPolygon: [], areaPx: 0, seed: { x: seedX, y: seedY }, hatchFilteredPx, wallPxCount };
  }

  const maxAreaFraction = opts.maxAreaFraction ?? 0.82;
  const maxCells = Math.floor(total * maxAreaFraction);
  const filled = new Uint8Array(total);
  const cells = new Int32Array(maxCells + 1);
  const startIdx = openSeed.y * width + openSeed.x;
  filled[startIdx] = 1;
  cells[0] = startIdx;

  let head = 0;
  let tail = 1;
  let leaked = false;

  while (head < tail) {
    const cur = cells[head++];
    const x = cur % width;
    const y = (cur - x) / width;
    if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
      leaked = true;
      break;
    }
    const n1 = cur - 1;
    if (!barrier[n1] && !filled[n1]) {
      if (tail >= maxCells) { leaked = true; break; }
      filled[n1] = 1; cells[tail++] = n1;
    }
    const n2 = cur + 1;
    if (!barrier[n2] && !filled[n2]) {
      if (tail >= maxCells) { leaked = true; break; }
      filled[n2] = 1; cells[tail++] = n2;
    }
    const n3 = cur - width;
    if (!barrier[n3] && !filled[n3]) {
      if (tail >= maxCells) { leaked = true; break; }
      filled[n3] = 1; cells[tail++] = n3;
    }
    const n4 = cur + width;
    if (!barrier[n4] && !filled[n4]) {
      if (tail >= maxCells) { leaked = true; break; }
      filled[n4] = 1; cells[tail++] = n4;
    }
  }

  if (leaked) {
    return { status: "leaked", pixelPolygon: [], areaPx: tail, seed: openSeed, hatchFilteredPx, wallPxCount };
  }

  const minAreaPx = opts.minAreaPx ?? 120;
  if (tail < minAreaPx) {
    return { status: "too_small", pixelPolygon: [], areaPx: tail, seed: openSeed, hatchFilteredPx, wallPxCount };
  }

  const rawLoop = traceOuterBoundary(cells, tail, filled, width, height);
  const eps = opts.simplifyEpsPx ?? Math.max(2.0, minWallPx * 0.7);
  const simplified = simplifyClosedPolygon(rawLoop, eps);
  const regularized = regularizePolygon(simplified, opts.regularizeAngleDeg ?? 3.5);
  const finalPoly = regularized.length >= 3 ? regularized : simplified;

  if (finalPoly.length < 3 || finalPoly.length > 96) {
    return { status: "degenerate", pixelPolygon: finalPoly, areaPx: tail, seed: openSeed, hatchFilteredPx, wallPxCount };
  }

  return { status: "ok", pixelPolygon: finalPoly, areaPx: tail, seed: openSeed, hatchFilteredPx, wallPxCount };
}

/**
 * One-click room polygon capture: given a rasterized PDF/PNG floorplan and a click point inside a room,
 * extracts a clean simplified room polygon while resisting tile grids, diagonal hatches, and room text.
 */
export function captureRoomAtPoint(
  raster: GrayscaleRaster,
  click: PxPoint,
  opts: OneClickOptions = {},
): OneClickResult {
  const sx = Math.round(click.x);
  const sy = Math.round(click.y);
  if (sx < 0 || sx >= raster.width || sy < 0 || sy >= raster.height) {
    return {
      ok: false,
      reason: "out_of_bounds",
      pixelPolygon: [],
      areaPx: 0,
      perimeterPx: 0,
      seed: { x: sx, y: sy },
      hatchFilteredPx: 0,
      wallPxCount: 0,
      fallbackUsed: false,
      confidence: "low",
    };
  }

  const initialWallPx = Math.max(1, Math.round(opts.minWallPx ?? 3));
  let attempt = attemptFloodCapture(raster, sx, sy, opts, initialWallPx);
  let fallbackUsed = false;

  // If thick-wall filtering leaked (e.g. crisp thin-line CAD PDF with 1–2px walls), gracefully step down
  if (attempt.status === "leaked" && initialWallPx > 1) {
    for (let step = initialWallPx - 1; step >= 1; step--) {
      const retry = attemptFloodCapture(raster, sx, sy, { ...opts, minComponentPx: step === 1 ? 12 : opts.minComponentPx }, step);
      if (retry.status === "ok") {
        attempt = retry;
        fallbackUsed = true;
        break;
      }
      if (retry.status !== "leaked") {
        attempt = retry;
        fallbackUsed = true;
      }
    }
  }

  if (attempt.status !== "ok") {
    return {
      ok: false,
      reason: attempt.status,
      pixelPolygon: attempt.pixelPolygon,
      areaPx: attempt.areaPx,
      perimeterPx: polygonPerimeterPx(attempt.pixelPolygon),
      seed: attempt.seed,
      hatchFilteredPx: attempt.hatchFilteredPx,
      wallPxCount: attempt.wallPxCount,
      fallbackUsed,
      confidence: "low",
    };
  }

  const perimeterPx = Math.round(polygonPerimeterPx(attempt.pixelPolygon) * 10) / 10;
  let worldPolygon: Pt[] | undefined;
  let areaM2: number | undefined;
  let perimeterM: number | undefined;

  if (opts.calibration) {
    const origin = opts.originPx ?? { x: 0, y: 0 };
    worldPolygon = attempt.pixelPolygon.map((p) => pixelToWorld(p, origin, opts.calibration!));
    areaM2 = Math.round(polygonArea(worldPolygon) * 100) / 100;
    perimeterM = Math.round(perimeterPx * opts.calibration.metresPerPixel * 100) / 100;
  }

  const confidence: OneClickResult["confidence"] =
    !fallbackUsed && attempt.pixelPolygon.length <= 24 ? "high" : attempt.pixelPolygon.length <= 40 ? "medium" : "low";

  return {
    ok: true,
    pixelPolygon: attempt.pixelPolygon,
    worldPolygon,
    areaPx: attempt.areaPx,
    areaM2,
    perimeterPx,
    perimeterM,
    seed: attempt.seed,
    hatchFilteredPx: attempt.hatchFilteredPx,
    wallPxCount: attempt.wallPxCount,
    fallbackUsed,
    confidence,
  };
}
