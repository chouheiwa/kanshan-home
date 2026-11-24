// Pure 2D polygon geometry in metres for floor tiling clipping, inward expansion-gap offsets,
// concave polygon convex-decomposition, and coordinate-compression wall opening subtraction.
import type { Pt } from "../types";

const EPS = 1e-7;

export type Rect2D = { x0: number; y0: number; x1: number; y1: number };

/** Signed area of a simple 2D polygon in (x, z) coordinates. Positive = CCW in mathematical (x, z) plane. */
export function polygonSignedArea(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

export function polygonArea(poly: Pt[]): number {
  return Math.abs(polygonSignedArea(poly));
}

export function polygonPerimeter(poly: Pt[]): number {
  let len = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    len += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return len;
}

export function polygonBounds(poly: Pt[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

/** Remove consecutive near-duplicate vertices and strictly collinear redundant vertices. */
export function cleanPolygon(poly: Pt[]): Pt[] {
  const dedup: Pt[] = [];
  for (const p of poly) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > 1e-5) dedup.push(p);
  }
  if (dedup.length > 1 && Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].z - dedup[dedup.length - 1].z) <= 1e-5) {
    dedup.pop();
  }
  if (dedup.length < 3) return dedup;
  const out: Pt[] = [];
  for (let i = 0; i < dedup.length; i++) {
    const prev = dedup[(i - 1 + dedup.length) % dedup.length];
    const curr = dedup[i];
    const next = dedup[(i + 1) % dedup.length];
    const cross = (curr.x - prev.x) * (next.z - curr.z) - (curr.z - prev.z) * (next.x - curr.x);
    if (Math.abs(cross) > 1e-7) out.push(curr);
  }
  return out.length >= 3 ? out : dedup;
}

/** Ensure polygon winding is counter-clockwise (positive signed area). */
export function ensureCCW(poly: Pt[]): Pt[] {
  const cleaned = cleanPolygon(poly);
  return polygonSignedArea(cleaned) < 0 ? [...cleaned].reverse() : cleaned;
}

const cross2 = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);

export function isConvexCCW(poly: Pt[]): boolean {
  if (poly.length < 3) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = poly[(i + 2) % poly.length];
    if (cross2(a, b, c) < -EPS) return false;
  }
  return true;
}

/**
 * Inward miter offset of a simple polygon by `offsetM` metres (e.g. perimeter expansion gap).
 * Falls back safely to the original CCW polygon if the inset collapses the shape.
 */
export function offsetPolygonInward(poly: Pt[], offsetM: number): Pt[] {
  const ccw = ensureCCW(poly);
  if (offsetM <= 1e-6 || ccw.length < 3) return ccw;
  const n = ccw.length;
  const shiftedEdges: { a: Pt; u: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < EPS) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    // Inward normal for CCW polygon is (-uz, ux)
    const nx = -uz;
    const nz = ux;
    shiftedEdges.push({
      a: { x: a.x + nx * offsetM, z: a.z + nz * offsetM },
      u: { x: ux, z: uz },
    });
  }
  if (shiftedEdges.length < 3) return ccw;
  const m = shiftedEdges.length;
  const result: Pt[] = [];
  for (let i = 0; i < m; i++) {
    const e1 = shiftedEdges[(i - 1 + m) % m];
    const e2 = shiftedEdges[i];
    const det = e1.u.x * e2.u.z - e1.u.z * e2.u.x;
    if (Math.abs(det) < 1e-6) {
      result.push(e2.a);
    } else {
      const dx = e2.a.x - e1.a.x;
      const dz = e2.a.z - e1.a.z;
      const t = (dx * e2.u.z - dz * e2.u.x) / det;
      const px = e1.a.x + e1.u.x * t;
      const pz = e1.a.z + e1.u.z * t;
      // Guard against extreme sharp-angle spikes
      const orig = ccw[i % ccw.length];
      if (Math.hypot(px - orig.x, pz - orig.z) > offsetM * 6) {
        result.push(e2.a);
      } else {
        result.push({ x: px, z: pz });
      }
    }
  }
  const origArea = polygonArea(ccw);
  const newSigned = polygonSignedArea(result);
  if (newSigned <= EPS || newSigned > origArea * 1.001) return ccw;
  return cleanPolygon(result);
}

function pointInTri(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  const c1 = cross2(a, b, p);
  const c2 = cross2(b, c, p);
  const c3 = cross2(c, a, p);
  return c1 >= -EPS && c2 >= -EPS && c3 >= -EPS;
}

/** Ear-clipping triangulation of a simple CCW polygon into CCW triangles. */
export function earClipTriangulate(poly: Pt[]): Pt[][] {
  const pts = ensureCCW(poly);
  if (pts.length < 3) return [];
  if (pts.length === 3) return [pts];
  const idx = pts.map((_, i) => i);
  const tris: Pt[][] = [];
  let guard = pts.length * pts.length + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i - 1 + idx.length) % idx.length];
      const ib = idx[i];
      const ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross2(a, b, c) <= EPS) continue;
      let containsOther = false;
      for (let j = 0; j < idx.length; j++) {
        const ik = idx[j];
        if (ik === ia || ik === ib || ik === ic) continue;
        if (pointInTri(pts[ik], a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        tris.push([a, b, c]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) {
    tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  }
  return tris;
}

/** Decompose any simple polygon into non-overlapping convex CCW polygons (fast path for convex rooms). */
export function convexDecompose(poly: Pt[]): Pt[][] {
  const ccw = ensureCCW(poly);
  if (ccw.length < 3) return [];
  if (isConvexCCW(ccw)) return [ccw];
  return earClipTriangulate(ccw);
}

/** Sutherland-Hodgman clip: clip an arbitrary subject polygon against a convex CCW clip polygon. */
export function clipPolygonByConvex(subject: Pt[], clipConvex: Pt[]): Pt[] {
  let output = subject;
  if (output.length < 3 || clipConvex.length < 3) return [];
  for (let i = 0; i < clipConvex.length; i++) {
    const cp1 = clipConvex[i];
    const cp2 = clipConvex[(i + 1) % clipConvex.length];
    const input = output;
    output = [];
    if (!input.length) break;
    const inside = (p: Pt) => cross2(cp1, cp2, p) >= -EPS;
    const intersect = (s: Pt, e: Pt): Pt => {
      const dsx = e.x - s.x, dsz = e.z - s.z;
      const dcx = cp2.x - cp1.x, dcz = cp2.z - cp1.z;
      const denom = dsx * dcz - dsz * dcx;
      if (Math.abs(denom) < 1e-12) return e;
      const t = ((cp1.x - s.x) * dcz - (cp1.z - s.z) * dcx) / denom;
      return { x: s.x + dsx * t, z: s.z + dsz * t };
    };
    let s = input[input.length - 1];
    for (const e of input) {
      const eIn = inside(e);
      const sIn = inside(s);
      if (eIn) {
        if (!sIn) output.push(intersect(s, e));
        output.push(e);
      } else if (sIn) {
        output.push(intersect(s, e));
      }
      s = e;
    }
  }
  return output.length >= 3 ? cleanPolygon(output) : [];
}

/**
 * Clip a tile polygon against a room represented by its convex decomposition.
 * Returns all non-empty clipped fragments and the exact total intersection area.
 */
export function clipTileToConvexParts(tile: Pt[], parts: Pt[][]): { polys: Pt[][]; areaM2: number } {
  const polys: Pt[][] = [];
  let areaM2 = 0;
  for (const part of parts) {
    const clipped = clipPolygonByConvex(tile, part);
    if (clipped.length < 3) continue;
    const a = polygonArea(clipped);
    if (a > 1e-6) {
      polys.push(clipped);
      areaM2 += a;
    }
  }
  return { polys, areaM2 };
}

/**
 * Coordinate-compression grid subtraction: given a wall rectangle [0, width] × [yMin, yMax]
 * and rectangular openings (doors/windows), returns non-overlapping solid wall rectangles.
 */
export function rectMinusHoles(width: number, yMin: number, yMax: number, holes: Rect2D[]): Rect2D[] {
  if (width <= EPS || yMax <= yMin + EPS) return [];
  const xs = new Set<number>([0, width]);
  const ys = new Set<number>([yMin, yMax]);
  const clampedHoles: Rect2D[] = [];
  for (const h of holes) {
    const x0 = Math.max(0, Math.min(width, h.x0));
    const x1 = Math.max(0, Math.min(width, h.x1));
    const y0 = Math.max(yMin, Math.min(yMax, h.y0));
    const y1 = Math.max(yMin, Math.min(yMax, h.y1));
    if (x1 - x0 <= EPS || y1 - y0 <= EPS) continue;
    clampedHoles.push({ x0, y0, x1, y1 });
    xs.add(x0);
    xs.add(x1);
    ys.add(y0);
    ys.add(y1);
  }
  const sortedX = [...xs].sort((a, b) => a - b);
  const sortedY = [...ys].sort((a, b) => a - b);
  const out: Rect2D[] = [];
  for (let ix = 0; ix < sortedX.length - 1; ix++) {
    const x0 = sortedX[ix], x1 = sortedX[ix + 1];
    if (x1 - x0 <= EPS) continue;
    const mx = (x0 + x1) / 2;
    for (let iy = 0; iy < sortedY.length - 1; iy++) {
      const y0 = sortedY[iy], y1 = sortedY[iy + 1];
      if (y1 - y0 <= EPS) continue;
      const my = (y0 + y1) / 2;
      const insideHole = clampedHoles.some((h) => mx > h.x0 + EPS && mx < h.x1 - EPS && my > h.y0 + EPS && my < h.y1 - EPS);
      if (!insideHole) out.push({ x0, y0, x1, y1 });
    }
  }
  return out;
}
