// 摆放引擎（确定性，不靠模型）：校验与自动布置。
// 约定：家具局部坐标 +z 为「正面」，rot 绕 y 轴（度）。rot 只取 0/90/180/270，因此占地是轴对齐矩形。
import { findItem } from "./catalog";
import type { CatalogItem, Floorplan, Placement, Pt, Room } from "./types";

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

const DOOR_CLEAR = 0.5; // 门口留出的通道
const WALL_GAP = 0.02;

export function footprint(item: CatalogItem, x: number, z: number, rot: number): Rect {
  const turned = ((Math.round(rot / 90) % 2) + 2) % 2 === 1;
  const hw = (turned ? item.d : item.w) / 2;
  const hd = (turned ? item.w : item.d) / 2;
  return { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd };
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function rectInRoom(r: Rect, room: Room): boolean {
  const e = 0.01;
  const pts: Pt[] = [];
  for (const fx of [0, 0.25, 0.5, 0.75, 1]) {
    for (const fz of [0, 0.25, 0.5, 0.75, 1]) {
      pts.push({ x: r.minX + e + (r.maxX - r.minX - 2 * e) * fx, z: r.minZ + e + (r.maxZ - r.minZ - 2 * e) * fz });
    }
  }
  return pts.every((p) => pointInPolygon(p, room.polygon));
}

const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX - 0.005 && a.maxX > b.minX + 0.005 && a.minZ < b.maxZ - 0.005 && a.maxZ > b.minZ + 0.005;

function distToRect(p: Pt, r: Rect) {
  const dx = Math.max(r.minX - p.x, 0, p.x - r.maxX);
  const dz = Math.max(r.minZ - p.z, 0, p.z - r.maxZ);
  return Math.hypot(dx, dz);
}

export type Check = { ok: true } | { ok: false; reason: string };

/** 校验一个摆放：在房间内、不与其他家具重叠（地毯可以压在家具下）、不挡门 */
export function validate(fp: Floorplan, placements: Placement[], cand: Placement): Check {
  const item = findItem(cand.itemId);
  const room = fp.rooms.find((r) => r.id === cand.roomId);
  if (!item) return { ok: false, reason: `unknown item ${cand.itemId}` };
  if (!room) return { ok: false, reason: `unknown room ${cand.roomId}` };
  const r = footprint(item, cand.x, cand.z, cand.rot);
  if (!rectInRoom(r, room)) return { ok: false, reason: `does not fit inside ${room.name.en} at this position` };
  if (item.shape !== "rug") {
    for (const d of fp.doors) {
      if (distToRect(d, r) < DOOR_CLEAR) return { ok: false, reason: `blocks a doorway (needs ${DOOR_CLEAR * 100}cm clearance)` };
    }
  }
  for (const p of placements) {
    if (p.uid === cand.uid) continue;
    const other = findItem(p.itemId);
    if (!other) continue;
    const rugInvolved = item.shape === "rug" || other.shape === "rug";
    const bothRugs = item.shape === "rug" && other.shape === "rug";
    if (rugInvolved && !bothRugs) continue;
    if (overlaps(r, footprint(other, p.x, p.z, p.rot))) return { ok: false, reason: `overlaps ${other.name.en}` };
  }
  return { ok: true };
}

function centroid(poly: Pt[]): Pt {
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, z: poly.reduce((s, p) => s + p.z, 0) / poly.length };
}

/** 墙面候选：轴对齐的墙段，背靠墙、正面朝房内 */
function wallCandidates(item: CatalogItem, room: Room): { x: number; z: number; rot: number; score: number }[] {
  const out: { x: number; z: number; rot: number; score: number }[] = [];
  const poly = room.polygon;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < item.w + 0.05) continue;
    const horizontal = Math.abs(a.z - b.z) < 0.02;
    const vertical = Math.abs(a.x - b.x) < 0.02;
    if (!horizontal && !vertical) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    // 法线朝房内：两个方向里取中点偏移后仍在房内的那个
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let nx = -uz;
    let nz = ux;
    if (!pointInPolygon({ x: mid.x + nx * 0.1, z: mid.z + nz * 0.1 }, poly)) {
      nx = -nx;
      nz = -nz;
    }
    const rot = nz > 0.5 ? 0 : nx > 0.5 ? 90 : nz < -0.5 ? 180 : 270;
    const half = item.w / 2;
    const off = item.d / 2 + WALL_GAP;
    // 从墙段中点向两侧扫描，越靠中间越优先；长墙优先
    for (let s = 0; s <= len / 2; s += 0.1) {
      for (const sign of s === 0 ? [1] : [1, -1]) {
        const t = len / 2 + sign * s;
        if (t < half || t > len - half) continue;
        out.push({ x: a.x + ux * t + nx * off, z: a.z + uz * t + nz * off, rot, score: s - len * 0.5 });
      }
    }
  }
  return out.sort((p, q) => p.score - q.score);
}

/** 自由摆放候选：围绕锚点（另一件家具的正前方）或房间中心的网格点 */
function freeCandidates(item: CatalogItem, room: Room, anchor?: { p: Placement; item: CatalogItem }) {
  let target = centroid(room.polygon);
  let rot = 0;
  if (anchor) {
    const rad = (anchor.p.rot * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fz = Math.cos(rad);
    const dist = item.shape === "rug" ? 0.3 : anchor.item.d / 2 + item.d / 2 + 0.45;
    target = { x: anchor.p.x + fx * dist, z: anchor.p.z + fz * dist };
    rot = anchor.p.rot;
  }
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const out: { x: number; z: number; rot: number; score: number }[] = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.1) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.1) {
      for (const r of [rot, (rot + 90) % 360]) {
        out.push({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, rot: r, score: Math.hypot(x - target.x, z - target.z) + (r === rot ? 0 : 0.3) });
      }
    }
  }
  return out.sort((p, q) => p.score - q.score);
}

/** 搭配规则：椅子围着桌子、床头柜在床头两侧、落地灯在沙发扶手旁。返回按优先级排序的候选。 */
function pairedCandidates(item: CatalogItem, anchor: { p: Placement; item: CatalogItem }) {
  const a = anchor.p;
  const ai = anchor.item;
  const rad = (a.rot * Math.PI) / 180;
  // 锚点局部坐标 → 世界坐标（局部 +z 为正面，+x 为右手）
  const toWorld = (lx: number, lz: number) => ({
    x: a.x + lx * Math.cos(rad) + lz * Math.sin(rad),
    z: a.z - lx * Math.sin(rad) + lz * Math.cos(rad),
  });
  const facing = (p: Pt) => {
    // 让 +z 正面朝向锚点中心，吸附到 90°
    const deg = (Math.atan2(a.x - p.x, a.z - p.z) * 180) / Math.PI;
    return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  };
  const out: { x: number; z: number; rot: number; score: number }[] = [];
  const push = (lx: number, lz: number, rot?: number) => {
    const p = toWorld(lx, lz);
    out.push({ ...p, rot: rot ?? facing(p), score: out.length });
  };
  if ((item.shape === "chair" || item.shape === "cushion") && (ai.shape === "table" || ai.shape === "desk")) {
    if (ai.shape === "desk") push(0, ai.d / 2 + item.d / 2 + 0.02);
    else {
      // 长桌：两条长边按每 0.65 米一个座位排（至少两个），再放两端；圆桌：四面
      const gapZ = ai.d / 2 + item.d / 2 + 0.02; // 紧贴桌边（重叠检查不允许塞进桌下）
      const gapX = ai.w / 2 + item.d / 2 + 0.02;
      const long = ai.w > ai.d + 0.2;
      if (long) {
        const n = Math.max(2, Math.floor(ai.w / 0.65));
        for (const lx of Array.from({ length: n }, (_, i) => -ai.w / 2 + (ai.w * (i + 0.5)) / n)) {
          push(lx, gapZ);
          push(lx, -gapZ);
        }
      } else {
        push(0, gapZ);
        push(0, -gapZ);
      }
      push(gapX, 0);
      push(-gapX, 0);
    }
  } else if (item.shape === "nightstand" && ai.shape === "bed") {
    const lz = -ai.d / 2 + item.d / 2 + 0.02; // 床头一侧
    for (const s of [-1, 1]) push(s * (ai.w / 2 + item.w / 2 + 0.05), lz, a.rot);
  } else if (item.shape === "lamp" && ai.shape === "sofa") {
    for (const s of [1, -1]) push(s * (ai.w / 2 + item.w / 2 + 0.08), -ai.d / 2 + item.d / 2 + 0.05, a.rot);
  } else if (item.shape === "chair" && ai.shape === "sofa") {
    for (const s of [1, -1]) push(s * (ai.w / 2 + 0.2), ai.d / 2 + item.d / 2 + 0.2);
  }
  return out;
}

/** 自动找一个合法位置：靠墙类家具贴墙，其他家具靠近锚点或房间中心 */
export function autoPlace(fp: Floorplan, placements: Placement[], uid: string, itemId: string, roomId: string, nearUid?: string, facingUid?: string): Placement | null {
  const item = findItem(itemId);
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!item || !room) return null;
  const anchorP = nearUid ? placements.find((p) => p.uid === nearUid) : undefined;
  const anchor = anchorP ? { p: anchorP, item: findItem(anchorP.itemId)! } : undefined;
  const paired = anchor ? pairedCandidates(item, anchor) : [];
  // 床头柜只能在床头两侧：两侧都放不下就直接失败，不要退到床尾
  const strict = item.shape === "nightstand" && anchor?.item.shape === "bed";
  let cands = [...paired, ...(strict ? [] : item.wallAligned && !anchor ? wallCandidates(item, room) : freeCandidates(item, room, anchor))];
  // 面对面：电视柜对着沙发、沙发对着电视柜。候选的正面要朝向目标、目标的正面也要朝向候选，且尽量在目标的正前方
  const faceP = facingUid ? placements.find((p) => p.uid === facingUid) : undefined;
  if (faceP && !anchor) {
    const tr = (faceP.rot * Math.PI) / 180;
    const tf = { x: Math.sin(tr), z: Math.cos(tr) };
    cands = cands
      .map((c) => {
        const r = (c.rot * Math.PI) / 180;
        const dx = faceP.x - c.x;
        const dz = faceP.z - c.z;
        const d = Math.hypot(dx, dz) || 1;
        const a = (Math.sin(r) * dx + Math.cos(r) * dz) / d; // 候选正面朝向目标的程度
        const b = -(tf.x * dx + tf.z * dz) / d; // 目标正面朝向候选的程度
        const lateral = Math.abs(dx * tf.z - dz * tf.x); // 偏离目标正前方的距离
        return { ...c, score: -(a + b) * 5 + lateral };
      })
      .sort((p, q) => p.score - q.score);
  }
  // 床：优先选床头两侧都能放下床头柜的位置
  if (item.shape === "bed") {
    const ns = { w: 0.45, d: 0.4, h: 0.5 } as CatalogItem;
    for (const c of cands.slice(0, 4000)) {
      const cand: Placement = { uid, itemId, roomId, x: round(c.x), z: round(c.z), rot: c.rot };
      if (!validate(fp, placements, cand).ok) continue;
      const rad = (c.rot * Math.PI) / 180;
      const ok = [-1, 1].every((s) => {
        const lx = s * (item.w / 2 + ns.w / 2 + 0.05);
        const lz = -item.d / 2 + ns.d / 2 + 0.02;
        const p = { x: c.x + lx * Math.cos(rad) + lz * Math.sin(rad), z: c.z - lx * Math.sin(rad) + lz * Math.cos(rad) };
        const r = footprint(ns, p.x, p.z, c.rot);
        const corners = [
          { x: r.minX, z: r.minZ },
          { x: r.maxX, z: r.minZ },
          { x: r.maxX, z: r.maxZ },
          { x: r.minX, z: r.maxZ },
        ];
        return corners.every((q) => pointInPolygon(q, room.polygon)) && fp.doors.every((dr) => Math.hypot(dr.x - p.x, dr.z - p.z) > 0.7);
      });
      if (ok) return cand;
    }
  }
  for (const c of cands.slice(0, 4000)) {
    const cand: Placement = { uid, itemId, roomId, x: round(c.x), z: round(c.z), rot: c.rot };
    if (validate(fp, placements, cand).ok) return cand;
  }
  return null;
}

const round = (n: number) => Math.round(n * 100) / 100;
