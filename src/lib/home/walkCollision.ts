// First-Person Walkthrough collision & navigation engine (pure, zero React/Three dependencies).
// Extracts walkable wall segments with generous interior doorway cutouts, resolves smooth
// wall-sliding circle movement without tunneling or corner lockups, locates rooms, and picks
// unobstructed room spawn points.
import { roomInterior } from "./geometry";
import { footprint, pointInPolygon } from "./layout";
import { polygonBounds } from "./tiling/geometry";
import type { CatalogItem, Floorplan, Placement, Pt, Room } from "./types";

export const DEFAULT_WALK_RADIUS_M = 0.24;
/** Generous doorway half-width (m): 3D doors are 0.90m wide (±0.45m); ±0.52m gives smooth shoulder clearance. */
export const DEFAULT_DOOR_HALF_WIDTH_M = 0.52;

export type WalkSegment = {
  a: Pt;
  b: Pt;
  roomId?: string;
  isExterior?: boolean;
};

export type WalkSpawnOptions = {
  placements?: Placement[];
  catalog?: Map<string, CatalogItem>;
  segments?: WalkSegment[];
  radius?: number;
};

/** Closest point on segment AB to point P and squared distance. */
function closestPointOnSegment(p: Pt, a: Pt, b: Pt): { q: Pt; distSq: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-10) {
    const vx = p.x - a.x;
    const vz = p.z - a.z;
    return { q: a, distSq: vx * vx + vz * vz };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  const qx = a.x + dx * t;
  const qz = a.z + dz * t;
  const vx = p.x - qx;
  const vz = p.z - qz;
  return { q: { x: qx, z: qz }, distSq: vx * vx + vz * vz };
}

/** Distance from point P to segment AB. */
export function pointToSegmentDist(p: Pt, a: Pt, b: Pt): number {
  return Math.sqrt(closestPointOnSegment(p, a, b).distSq);
}

/** Strict 2D segment-segment intersection test (prevents tunneling across thin walls). */
function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  const eps = 1e-9;
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) {
    return true;
  }
  return false;
}

function pointInAnyRoom(p: Pt, rooms: Room[]): boolean {
  for (const r of rooms) {
    if (pointInPolygon(p, r.polygon)) return true;
  }
  return false;
}

/**
 * Determine whether a wall point connects two interior spaces (both sides inside rooms)
 * rather than facing exterior void. Probing two distances handles both narrow corridors and slight polygon gaps.
 */
function isInteriorDoorPoint(pt: Pt, nx: number, nz: number, rooms: Room[]): boolean {
  for (const offset of [0.22, 0.36]) {
    const sideA: Pt = { x: pt.x + nx * offset, z: pt.z + nz * offset };
    const sideB: Pt = { x: pt.x - nx * offset, z: pt.z - nz * offset };
    if (pointInAnyRoom(sideA, rooms) && pointInAnyRoom(sideB, rooms)) {
      return true;
    }
  }
  return false;
}

/**
 * Extract solid wall collision segments for the active floorplan:
 * - Deduplicates shared room edges.
 * - Explicitly subtracts interior doorway openings with generous clearance so the user walks
 *   smoothly between rooms without getting stuck on doorjambs.
 * - Keeps exterior perimeter doors solid so the user cannot walk out into empty void.
 */
export function extractWalkCollisionSegments(
  fp: Floorplan,
  opts?: { doorHalfWidthM?: number },
): WalkSegment[] {
  const halfW = opts?.doorHalfWidthM ?? DEFAULT_DOOR_HALF_WIDTH_M;
  const out: WalkSegment[] = [];
  const seen = new Set<string>();
  const edgeKey = (a: Pt, b: Pt) =>
    [a, b]
      .map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`)
      .sort()
      .join("|");

  for (const room of fp.rooms) {
    const poly = room.polygon;
    if (poly.length < 3) continue;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const k = edgeKey(a, b);
      if (seen.has(k)) continue;
      seen.add(k);

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.04) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;

      const mid: Pt = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const isExterior = !isInteriorDoorPoint(mid, nx, nz, fp.rooms);

      // Find all interior doorways lying on this wall segment and merge overlapping spans
      const doorSpans: [number, number][] = [];
      for (const d of fp.doors) {
        const t = (d.x - a.x) * ux + (d.z - a.z) * uz;
        const perp = Math.abs((d.x - a.x) * nx + (d.z - a.z) * nz);
        if (perp > 0.24 || t < -0.15 || t > len + 0.15) continue;
        const clampedT = Math.max(0, Math.min(len, t));
        const projPt: Pt = { x: a.x + ux * clampedT, z: a.z + uz * clampedT };
        if (!isInteriorDoorPoint(projPt, nx, nz, fp.rooms)) continue;
        doorSpans.push([Math.max(0, t - halfW), Math.min(len, t + halfW)]);
      }

      if (!doorSpans.length) {
        out.push({ a, b, roomId: room.id, isExterior });
        continue;
      }

      doorSpans.sort((p, q) => p[0] - q[0]);
      const merged: [number, number][] = [];
      for (const sp of doorSpans) {
        const last = merged[merged.length - 1];
        if (last && sp[0] <= last[1] + 0.04) {
          last[1] = Math.max(last[1], sp[1]);
        } else {
          merged.push([sp[0], sp[1]]);
        }
      }

      const ptAt = (s: number): Pt => ({ x: a.x + ux * s, z: a.z + uz * s });
      let cursor = 0;
      for (const [s0, s1] of merged) {
        if (s0 - cursor > 0.03) {
          out.push({ a: ptAt(cursor), b: ptAt(s0), roomId: room.id, isExterior });
        }
        cursor = Math.max(cursor, s1);
      }
      if (len - cursor > 0.03) {
        out.push({ a: ptAt(cursor), b, roomId: room.id, isExterior });
      }
    }
  }

  return out;
}

/**
 * Resolve desired movement from `pos` to `targetPos` against solid wall `segments` with circle `radius`.
 * - Sub-steps large deltas so frame hitches never tunnel through walls.
 * - Slides smoothly along walls and resolves corners without locking up.
 */
export function resolveWalkMovement(
  pos: Pt,
  targetPos: Pt,
  segments: WalkSegment[],
  radius = DEFAULT_WALK_RADIUS_M,
): Pt {
  const r = Math.max(0.05, radius);
  const totalDx = targetPos.x - pos.x;
  const totalDz = targetPos.z - pos.z;
  const totalDist = Math.hypot(totalDx, totalDz);

  if (!segments.length) {
    return { x: targetPos.x, z: targetPos.z };
  }

  const maxStep = Math.max(0.04, r * 0.35);
  const steps = totalDist < 1e-6 ? 1 : Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = totalDx / steps;
  const stepDz = totalDz / steps;

  let curX = pos.x;
  let curZ = pos.z;

  const pushOut = (cx: number, cz: number, prevX: number, prevZ: number): Pt => {
    let x = cx;
    let z = cz;
    for (let iter = 0; iter < 5; iter++) {
      let pushed = false;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const { q, distSq } = closestPointOnSegment({ x, z }, seg.a, seg.b);
        if (distSq >= r * r) continue;
        const d = Math.sqrt(distSq);
        let nx: number;
        let nz: number;
        if (d > 1e-6) {
          nx = (x - q.x) / d;
          nz = (z - q.z) / d;
        } else {
          // Point landed right on the segment: push back toward prev's side
          const pvx = prevX - q.x;
          const pvz = prevZ - q.z;
          const pvd = Math.hypot(pvx, pvz);
          if (pvd > 1e-6) {
            nx = pvx / pvd;
            nz = pvz / pvd;
          } else {
            const sdx = seg.b.x - seg.a.x;
            const sdz = seg.b.z - seg.a.z;
            const sl = Math.hypot(sdx, sdz) || 1;
            nx = -sdz / sl;
            nz = sdx / sl;
          }
        }
        const push = r - d + 1e-4;
        x += nx * push;
        z += nz * push;
        pushed = true;
      }
      if (!pushed) break;
    }
    return { x, z };
  };

  for (let s = 0; s < steps; s++) {
    const prev: Pt = { x: curX, z: curZ };
    let candX = curX + stepDx;
    let candZ = curZ + stepDz;

    // If this micro-step crosses a wall segment directly, project onto the wall tangent first
    let crossedSeg: WalkSegment | null = null;
    for (let i = 0; i < segments.length; i++) {
      if (segmentsIntersect(prev, { x: candX, z: candZ }, segments[i].a, segments[i].b)) {
        crossedSeg = segments[i];
        break;
      }
    }
    if (crossedSeg) {
      const sdx = crossedSeg.b.x - crossedSeg.a.x;
      const sdz = crossedSeg.b.z - crossedSeg.a.z;
      const sl = Math.hypot(sdx, sdz) || 1;
      const tx = sdx / sl;
      const tz = sdz / sl;
      const slide = stepDx * tx + stepDz * tz;
      candX = curX + tx * slide;
      candZ = curZ + tz * slide;
    }

    const resolved = pushOut(candX, candZ, curX, curZ);

    // Final strict anti-tunneling check: never cross any solid segment from prev -> resolved
    let tunneled = false;
    for (let i = 0; i < segments.length; i++) {
      if (segmentsIntersect(prev, resolved, segments[i].a, segments[i].b)) {
        tunneled = true;
        break;
      }
    }
    if (!tunneled) {
      curX = resolved.x;
      curZ = resolved.z;
    } else {
      // Try pure axis/tangent slide fallback from prev if corner pushover attempted a cross
      const safePrev = pushOut(curX, curZ, curX, curZ);
      let prevTunneled = false;
      for (let i = 0; i < segments.length; i++) {
        if (segmentsIntersect(prev, safePrev, segments[i].a, segments[i].b)) {
          prevTunneled = true;
          break;
        }
      }
      if (!prevTunneled) {
        curX = safePrev.x;
        curZ = safePrev.z;
      }
    }
  }

  return { x: curX, z: curZ };
}

/**
 * Find the room containing point `(x, z)`.
 * Falls back to a small 0.15m edge tolerance so crossing a doorway threshold never flickers to null.
 */
export function findRoomAtPoint(x: number, z: number, rooms: Room[]): Room | null {
  const pt: Pt = { x, z };
  for (const room of rooms) {
    if (room.polygon.length >= 3 && pointInPolygon(pt, room.polygon)) {
      return room;
    }
  }
  let bestRoom: Room | null = null;
  let bestDist = 0.15;
  for (const room of rooms) {
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const d = pointToSegmentDist(pt, poly[i], poly[(i + 1) % poly.length]);
      if (d < bestDist) {
        bestDist = d;
        bestRoom = room;
      }
    }
  }
  return bestRoom;
}

/**
 * Choose an unobstructed interior spawn point inside `room`:
 * - Stays safely inside `room.polygon` and away from solid walls.
 * - Avoids furniture footprints (ignoring rugs) whenever open floor space exists.
 */
export function getRoomSpawnPoint(room: Room, opts?: WalkSpawnOptions): Pt {
  const poly = room.polygon;
  const fallback = roomInterior(poly);
  if (poly.length < 3) return fallback;

  const radius = opts?.radius ?? DEFAULT_WALK_RADIUS_M;
  const wallClearance = radius + 0.08;
  const bounds = polygonBounds(poly);
  const spanX = Math.max(0.2, bounds.maxX - bounds.minX);
  const spanZ = Math.max(0.2, bounds.maxZ - bounds.minZ);

  // Collect non-rug furniture boxes in this room
  const boxes: { minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  if (opts?.placements && opts?.catalog) {
    for (const p of opts.placements) {
      if (p.roomId !== room.id) continue;
      const item = opts.catalog.get(p.itemId);
      if (!item || item.shape === "rug") continue;
      boxes.push(footprint(item, p.x, p.z, p.rot));
    }
  }

  const distToPolyEdges = (pt: Pt): number => {
    let minD = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const d = pointToSegmentDist(pt, poly[i], poly[(i + 1) % poly.length]);
      if (d < minD) minD = d;
    }
    return minD;
  };

  const distToSegments = (pt: Pt): number => {
    if (!opts?.segments?.length) return distToPolyEdges(pt);
    let minD = Infinity;
    for (const seg of opts.segments) {
      const d = pointToSegmentDist(pt, seg.a, seg.b);
      if (d < minD) minD = d;
    }
    return minD;
  };

  const furnitureClearance = (pt: Pt): number => {
    if (!boxes.length) return 1.5;
    let minD = Infinity;
    for (const b of boxes) {
      const dx = Math.max(b.minX - pt.x, 0, pt.x - b.maxX);
      const dz = Math.max(b.minZ - pt.z, 0, pt.z - b.maxZ);
      const d = dx === 0 && dz === 0
        ? -Math.min(pt.x - b.minX, b.maxX - pt.x, pt.z - b.minZ, b.maxZ - pt.z)
        : Math.hypot(dx, dz);
      if (d < minD) minD = d;
    }
    return minD;
  };

  // Build deterministic grid of candidate points + roomInterior
  const candidates: Pt[] = [fallback];
  const cols = Math.min(9, Math.max(3, Math.round(spanX / 0.45)));
  const rows = Math.min(9, Math.max(3, Math.round(spanZ / 0.45)));
  const marginX = Math.min(0.32, spanX * 0.18);
  const marginZ = Math.min(0.32, spanZ * 0.18);
  for (let r = 0; r < rows; r++) {
    const z = rows === 1 ? (bounds.minZ + bounds.maxZ) / 2 : bounds.minZ + marginZ + ((spanZ - 2 * marginZ) * r) / (rows - 1);
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? (bounds.minX + bounds.maxX) / 2 : bounds.minX + marginX + ((spanX - 2 * marginX) * c) / (cols - 1);
      const pt = { x, z };
      if (pointInPolygon(pt, poly)) candidates.push(pt);
    }
  }

  let best = fallback;
  let bestScore = -Infinity;
  for (const pt of candidates) {
    if (!pointInPolygon(pt, poly)) continue;
    const wd = distToSegments(pt);
    const fd = furnitureClearance(pt);
    const centerDist = Math.hypot(pt.x - fallback.x, pt.z - fallback.z);

    // Strongly prefer unobstructed spots clear of both furniture and walls, while staying close to room center
    let score = 0;
    if (fd >= 0.25) score += 10 + Math.min(fd, 1.2) * 2;
    else if (fd >= 0) score += 4 + fd * 12;
    else score += fd * 20; // inside furniture footprint -> heavy penalty

    if (wd >= wallClearance) score += 6 + Math.min(wd, 1.2);
    else score += (wd - wallClearance) * 18;

    score -= centerDist * 0.65;

    if (score > bestScore) {
      bestScore = score;
      best = pt;
    }
  }

  return best;
}

/** Compute an inviting initial yaw angle (radians, Three.js YXZ convention) looking toward the open room center. */
export function getRoomInitialYaw(room: Room, spawn: Pt): number {
  const center = roomInterior(room.polygon);
  const dx = center.x - spawn.x;
  const dz = center.z - spawn.z;
  if (Math.hypot(dx, dz) > 0.2) {
    // In Three.js YXZ, forward = (-sin(yaw), 0, -cos(yaw)) => yaw = atan2(-dx, -dz)
    return Math.atan2(-dx, -dz);
  }
  // If spawned right at room center, look along the longest room axis
  const b = polygonBounds(room.polygon);
  return b.maxX - b.minX >= b.maxZ - b.minZ ? -Math.PI / 2 : 0;
}
