// 户型几何（前后端共用）：墙体分段（含门洞）、开窗位置、效果图机位。
import { pointInPolygon } from "./layout";
import type { Floorplan, Pt, Room } from "./types";

export const WALL_H = 2.6;

export function centroid(poly: Pt[]): Pt {
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, z: poly.reduce((s, p) => s + p.z, 0) / poly.length };
}

/** Use an interior point even when a concave room's vertex average is outside. */
export function roomInterior(poly: Pt[]): Pt {
  const middle = centroid(poly);
  if (pointInPolygon(middle, poly)) return middle;
  const levels = [...new Set(poly.map((p) => p.z))].sort((a, b) => a - b);
  let widest = -1;
  let interior = middle;
  for (let i = 1; i < levels.length; i++) {
    const z = (levels[i - 1] + levels[i]) / 2;
    const intersections = poly.flatMap((a, j) => {
      const b = poly[(j + 1) % poly.length];
      return (a.z > z) === (b.z > z) ? [] : [a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z)];
    }).sort((a, b) => a - b);
    for (let j = 0; j + 1 < intersections.length; j += 2) {
      const width = intersections[j + 1] - intersections[j];
      if (width <= widest) continue;
      widest = width;
      interior = { x: (intersections[j + 1] + intersections[j]) / 2, z };
    }
  }
  return interior;
}

/** 在门的位置把墙段切开，留出 0.9m 的门洞 */
export function cutDoors(a: Pt, b: Pt, fp: Floorplan): { a: Pt; b: Pt }[] {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const cuts: number[] = [];
  for (const d of fp.doors) {
    const t = (d.x - a.x) * ux + (d.z - a.z) * uz;
    const dist = Math.abs((d.x - a.x) * -uz + (d.z - a.z) * ux);
    if (dist < 0.2 && t > 0 && t < len) cuts.push(t);
  }
  if (!cuts.length) return [{ a, b }];
  cuts.sort((p, q) => p - q);
  const at = (t: number): Pt => ({ x: a.x + ux * t, z: a.z + uz * t });
  const out: { a: Pt; b: Pt }[] = [];
  let start = 0;
  for (const t of cuts) {
    const s = Math.max(start, t - 0.45);
    if (s > start) out.push({ a: at(start), b: at(s) });
    start = Math.min(len, t + 0.45);
  }
  if (start < len) out.push({ a: at(start), b });
  return out;
}

/** 全部墙段（相邻房间的共用墙去重，门洞已切开） */
export function wallSegments(fp: Floorplan): { a: Pt; b: Pt }[] {
  const out: { a: Pt; b: Pt }[] = [];
  const key = (a: Pt, b: Pt) => [a, b].map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).sort().join("|");
  const seen = new Set<string>();
  for (const r of fp.rooms) {
    const poly = r.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const k = key(a, b);
      if (seen.has(k)) continue;
      seen.add(k);
      for (const s of cutDoors(a, b, fp)) if (Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) > 0.05) out.push(s);
    }
  }
  return out;
}

/** 门洞位置（用来在门洞上方补门楣） */
export function doorGaps(fp: Floorplan): { a: Pt; b: Pt }[] {
  const out: { a: Pt; b: Pt }[] = [];
  const key = (a: Pt, b: Pt) => [a, b].map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).sort().join("|");
  const seen = new Set<string>();
  for (const r of fp.rooms) {
    const poly = r.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const k = key(a, b);
      if (seen.has(k)) continue;
      seen.add(k);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      // 同一面墙上相邻的门点合并成一个洞（宽推拉门）
      const spans: [number, number][] = [];
      for (const d of fp.doors) {
        const t = (d.x - a.x) * ux + (d.z - a.z) * uz;
        const dist = Math.abs((d.x - a.x) * -uz + (d.z - a.z) * ux);
        if (dist >= 0.2 || t <= 0 || t >= len) continue;
        spans.push([Math.max(0, t - 0.45), Math.min(len, t + 0.45)]);
      }
      spans.sort((p, q) => p[0] - q[0]);
      const merged: [number, number][] = [];
      for (const sp of spans) {
        const last = merged[merged.length - 1];
        if (last && sp[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], sp[1]);
        else merged.push([...sp]);
      }
      for (const [s0, s1] of merged) out.push({ a: { x: a.x + ux * s0, z: a.z + uz * s0 }, b: { x: a.x + ux * s1, z: a.z + uz * s1 } });
    }
  }
  return out;
}

export type WindowSpec = { a: Pt; b: Pt; inward: Pt; width: number; sill: number; height: number };

/** 户型数据里没有窗户：在房间最长的外墙（外侧不属于任何房间、墙上没有门）上开一扇窗 */
export function windowFor(room: Room, fp: Floorplan): WindowSpec | null {
  const poly = room.polygon;
  let best: { a: Pt; b: Pt; len: number; n: Pt } | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1.2) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let n = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
    if (!pointInPolygon({ x: mid.x + n.x * 0.1, z: mid.z + n.z * 0.1 }, poly)) n = { x: -n.x, z: -n.z };
    const outside = { x: mid.x - n.x * 0.4, z: mid.z - n.z * 0.4 };
    if (fp.rooms.some((r) => pointInPolygon(outside, r.polygon))) continue;
    if (fp.doors.some((d) => Math.hypot(d.x - mid.x, d.z - mid.z) < len / 2)) continue;
    if (!best || len > best.len) best = { a, b, len, n };
  }
  if (!best) return null;
  const width = Math.min(best.len * 0.65, 2.6);
  const mid = { x: (best.a.x + best.b.x) / 2, z: (best.a.z + best.b.z) / 2 };
  const ux = (best.b.x - best.a.x) / best.len;
  const uz = (best.b.z - best.a.z) / best.len;
  return {
    a: { x: mid.x - (ux * width) / 2, z: mid.z - (uz * width) / 2 },
    b: { x: mid.x + (ux * width) / 2, z: mid.z + (uz * width) / 2 },
    inward: best.n,
    width,
    sill: 0.55,
    height: 1.75,
  };
}

/** 人视角机位：对准房间里家具的重心；候选取房间各顶点向内缩进的点。
 *  评分 = 离对焦点越远越好，减去视野锥（±30°）内、机位与对焦点之间的墙体遮挡（越近越重）。 */
export function photoCamera(
  room: Room,
  items: Pt[] = [],
  walls: Pt[][] = [room.polygon],
  avoid: Pt[][] = [],
  tall: Pt[][] = [],
  doors: Pt[] = [],
): { pos: [number, number, number]; target: [number, number, number] } {
  const poly = room.polygon;
  // 对焦点：房间里家具的重心，按占地面积加权（床、沙发这类主件分量更重）
  const inRoom = (items as (Pt & { area?: number })[]).filter((p) => pointInPolygon(p, poly));
  const wsum = inRoom.reduce((s, p) => s + (p.area ?? 1), 0);
  const cc = roomInterior(poly);
  const c = inRoom.length
    ? { x: inRoom.reduce((s, p) => s + p.x * (p.area ?? 1), 0) / wsum, z: inRoom.reduce((s, p) => s + p.z * (p.area ?? 1), 0) / wsum }
    : cc;
  const target = pointInPolygon(c, poly) ? c : cc;
  const cands: Pt[] = [];
  const loose: Pt[] = []; // 不考虑避让家具时的候选，所有候选都被挡住时兜底
  for (const v of poly) {
    const d = Math.hypot(cc.x - v.x, cc.z - v.z) || 1;
    for (const k of [0.5, 0.8, 1.1]) {
      const p = { x: v.x + ((cc.x - v.x) / d) * k, z: v.z + ((cc.z - v.z) / d) * k };
      const clear = avoid.every((a) => !pointInPolygon(p, a));
      if (pointInPolygon(p, poly)) loose.push(p);
      if (pointInPolygon(p, poly) && clear) cands.push(p);
    }
  }
  // 每面墙中点向房内退 0.45m 也作为候选（小房间里角落常被家具占着，站在墙边中间拍更自然）
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1.5) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let n = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
    if (!pointInPolygon({ x: mid.x + n.x * 0.1, z: mid.z + n.z * 0.1 }, poly)) n = { x: -n.x, z: -n.z };
    const p = { x: mid.x + n.x * 0.45, z: mid.z + n.z * 0.45 };
    if (pointInPolygon(p, poly)) {
      loose.push(p);
      if (avoid.every((q) => !pointInPolygon(p, q))) cands.push(p);
    }
  }
  // 门口（往房内退 0.3m）：地产照最常见的「站在门口往里拍」，给一点加分
  const doorCands: Pt[] = [];
  for (const d of doors) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (segDist(d, a, b) > 0.15) continue;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      let n = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
      if (!pointInPolygon({ x: d.x + n.x * 0.1, z: d.z + n.z * 0.1 }, poly)) n = { x: -n.x, z: -n.z };
      const p = { x: d.x + n.x * 0.3, z: d.z + n.z * 0.3 };
      if (pointInPolygon(p, poly) && avoid.every((q) => !pointInPolygon(p, q))) {
        cands.push(p);
        doorCands.push(p);
      }
    }
  }
  const wallPts: Pt[] = [];
  for (const w of walls)
    for (let i = 0; i < w.length; i++) {
      const a = w[i];
      const b = w[(i + 1) % w.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let t = 0; t <= len; t += 0.1) wallPts.push({ x: a.x + ((b.x - a.x) * t) / len, z: a.z + ((b.z - a.z) * t) / len });
    }
  const score = (p: Pt) => {
    const fx = target.x - p.x;
    const fz = target.z - p.z;
    const dist = Math.hypot(fx, fz) || 1;
    let blocked = 0;
    for (const w of wallPts) {
      const wx = w.x - p.x;
      const wz = w.z - p.z;
      const wd = Math.hypot(wx, wz);
      if (wd < 0.05 || wd > dist * 0.85) continue;
      const cos = (wx * fx + wz * fz) / (wd * dist);
      if (cos > Math.cos((30 * Math.PI) / 180)) blocked += 0.1 / wd;
    }
    // 离家具太近（前景会被大块侧板占掉）扣分
    let near = 0;
    for (const a of avoid) {
      const d = Math.min(...a.map((q, i) => segDist(p, q, a[(i + 1) % a.length])));
      if (d < 1.0) near += (1.0 - d) * 2.5;
    }
    // 视野里贴近镜头的高家具（衣柜侧板）会占掉一大块前景
    const hfov = Math.cos((42 * Math.PI) / 180);
    let side = 0;
    for (const t of tall)
      for (let i = 0; i < t.length; i++) {
        const a = t[i];
        const b = t[(i + 1) % t.length];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        for (let s = 0; s <= len; s += 0.1) {
          const wx = a.x + ((b.x - a.x) * s) / len - p.x;
          const wz = a.z + ((b.z - a.z) * s) / len - p.z;
          const wd = Math.hypot(wx, wz);
          if (wd < 0.05 || wd > 1.8) continue;
          if ((wx * fx + wz * fz) / (wd * dist) > hfov) side += 0.12 / wd;
        }
      }
    const atDoor = doorCands.some((q) => q.x === p.x && q.z === p.z) ? 0.8 : 0;
    return dist - blocked * 3 - near - side * 2 + atDoor;
  };
  const best = (cands.length ? cands : loose.length ? loose : [cc]).sort((a, b) => score(b) - score(a))[0];
  return { pos: [best.x, 1.45, best.z], target: [target.x, 0.8, target.z] };
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

// Stage 2: Parametric wall opening breakdown (doors + exterior windows) for true 3D cutouts & low-wall cutaway mode.
export type WallSpanOpening = {
  kind: "door" | "window";
  /** Start and end offset along wall segment [0..len] in metres */
  s0: number;
  s1: number;
  bottom: number;
  top: number;
};

export type WallBoxPart = {
  /** Center offset along wall [0..len], width along wall, bottom y, height */
  cx: number;
  w: number;
  y0: number;
  h: number;
};

export type WallWithOpenings = {
  a: Pt;
  b: Pt;
  mid: Pt;
  n: Pt;
  len: number;
  ang: number;
  openings: WallSpanOpening[];
  /** Solid wall rectangular panels remaining after subtracting door & window openings */
  panels: WallBoxPart[];
  /** Skirting segments along wall base (omitted inside door openings) */
  skirting: { cx: number; w: number }[];
};

const DOOR_H_3D = 2.1;

/**
 * Deduplicate all room walls and compute exact door + exterior window cutouts on each wall,
 * returning solid wall panels (piers, sills, lintels), skirting spans, and opening specs for frames/glass.
 * Supports optional `maxH` clamping for Low-Wall Cutaway / Dollhouse view.
 */
export function buildWallOpenings(
  fp: Floorplan,
  wallH = WALL_H,
  center?: Pt,
  maxH?: number,
): WallWithOpenings[] {
  const H = maxH !== undefined ? Math.min(wallH, maxH) : wallH;
  const c = center ?? {
    x: (fp.bounds.minX + fp.bounds.maxX) / 2,
    z: (fp.bounds.minZ + fp.bounds.maxZ) / 2,
  };
  const roomWindows = fp.rooms
    .map((r) => windowFor(r, fp))
    .filter((w): w is WindowSpec => !!w);

  const out: WallWithOpenings[] = [];
  const key = (a: Pt, b: Pt) => [a, b].map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).sort().join("|");
  const seen = new Set<string>();

  for (const r of fp.rooms) {
    const poly = r.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const k = key(a, b);
      if (seen.has(k)) continue;
      seen.add(k);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.05) continue;
      const ux = (b.x - a.x) / len;
      const uz = (b.z - a.z) / len;
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      let n = { x: -uz, z: ux };
      if (n.x * (mid.x - c.x) + n.z * (mid.z - c.z) < 0) n = { x: -n.x, z: -n.z };

      const rawOpenings: WallSpanOpening[] = [];
      // Doors on this wall
      const doorSpans: [number, number][] = [];
      for (const d of fp.doors) {
        const t = (d.x - a.x) * ux + (d.z - a.z) * uz;
        const dist = Math.abs((d.x - a.x) * -uz + (d.z - a.z) * ux);
        if (dist < 0.2 && t > 0 && t < len) {
          doorSpans.push([Math.max(0.02, t - 0.45), Math.min(len - 0.02, t + 0.45)]);
        }
      }
      doorSpans.sort((p, q) => p[0] - q[0]);
      const mergedDoors: [number, number][] = [];
      for (const sp of doorSpans) {
        const last = mergedDoors[mergedDoors.length - 1];
        if (last && sp[0] <= last[1] + 0.02) last[1] = Math.max(last[1], sp[1]);
        else mergedDoors.push([...sp]);
      }
      for (const [s0, s1] of mergedDoors) {
        if (s1 - s0 > 0.1) rawOpenings.push({ kind: "door", s0, s1, bottom: 0, top: Math.min(wallH, DOOR_H_3D) });
      }

      // Exterior windows on this wall
      for (const win of roomWindows) {
        if (segDist(win.a, a, b) < 0.08 && segDist(win.b, a, b) < 0.08) {
          const ta = (win.a.x - a.x) * ux + (win.a.z - a.z) * uz;
          const tb = (win.b.x - a.x) * ux + (win.b.z - a.z) * uz;
          const s0 = Math.max(0.05, Math.min(ta, tb));
          const s1 = Math.min(len - 0.05, Math.max(ta, tb));
          if (s1 - s0 > 0.25 && !rawOpenings.some((o) => !(s1 <= o.s0 || s0 >= o.s1))) {
            rawOpenings.push({
              kind: "window",
              s0,
              s1,
              bottom: win.sill,
              top: Math.min(wallH - 0.12, win.sill + win.height),
            });
          }
        }
      }

      rawOpenings.sort((p, q) => p.s0 - q.s0);

      const panels: WallBoxPart[] = [];
      const skirting: { cx: number; w: number }[] = [];
      let cursor = 0;

      const pushSolidSpan = (s0: number, s1: number) => {
        if (s1 - s0 > 0.02) {
          panels.push({ cx: (s0 + s1) / 2 - len / 2, w: s1 - s0, y0: 0, h: H });
          skirting.push({ cx: (s0 + s1) / 2 - len / 2, w: s1 - s0 });
        }
      };

      for (const op of rawOpenings) {
        pushSolidSpan(cursor, op.s0);
        const cx = (op.s0 + op.s1) / 2 - len / 2;
        const w = op.s1 - op.s0;
        // Sill wall below window (clamped to H in cutaway mode)
        if (op.bottom > 0.02) {
          const sillH = Math.min(op.bottom, H);
          if (sillH > 0.02) {
            panels.push({ cx, w, y0: 0, h: sillH });
            skirting.push({ cx, w });
          }
        }
        // Lintel wall above door or window (only visible when wall height exceeds opening top)
        if (H > op.top + 0.02) {
          panels.push({ cx, w, y0: op.top, h: H - op.top });
        }
        cursor = op.s1;
      }
      pushSolidSpan(cursor, len);

      out.push({
        a,
        b,
        mid,
        n,
        len,
        ang: Math.atan2(b.z - a.z, b.x - a.x),
        openings: rawOpenings,
        panels,
        skirting,
      });
    }
  }
  return out;
}
