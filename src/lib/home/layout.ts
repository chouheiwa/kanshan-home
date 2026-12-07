// 摆放引擎（确定性，不靠模型）：校验与自动布置。
// 约定：家具局部坐标 +z 为「正面」，rot 绕 y 轴（度）；支持正交 0/90/180/270 与任意角度斜墙摆放。
import { findItem } from "./catalog";
import { isCustomModelItemId } from "./customAssets";
import { getEffectivePlacementSize } from "./furnitureSizing"; // 家具卖场尺码模拟器：改过尺码的摆放按自定义尺码校验
import type { CabinetSettings } from "./cabinet/types";
import type { LevelsSettings } from "./levels/types";
import { getBlockedFloorPolygonsForLevel } from "./levels/multiLevel";
import {
  cabinetDoorClearanceObb,
  cabinetFloorObb,
  cabinetLabel,
  checkFurnitureCabinetConflict,
  makeOrientedBox,
  obbAabb,
  obbCorners,
  obbDoorSwingPenetration,
  obbInsidePolygon,
  obbOverlaps,
  oppositeWallOrientation,
  pointToObbDist,
  resolveRoomDoorSwings,
  sameWallOrientation,
  type OrientedBox,
} from "./spatial/usageField";
import type { CatalogItem, Floorplan, Placement, Pt, Room } from "./types";

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

export type ValidateOptions = {
  /** Optional custom cabinets (Design.cabinets) to prevent furniture-vs-cabinet collisions. */
  cabinets?: CabinetSettings;
  /** When true, reject placements that obstruct an inward-swinging room door arc. */
  checkDoorSwing?: boolean;
  /** Door leaf swing radius in metres (default 0.82m when checkDoorSwing is true). */
  doorLeafM?: number;
  /** Optional multi-story levels config to block stairwell footprints & atrium void cutouts. */
  levels?: LevelsSettings;
  /** Target floor level index (defaults to cand.levelIndex ?? 0). */
  levelIndex?: number;
  /** Explicit blocked 2D floor polygons (overrides deriving from `levels`). */
  blockedPolygons?: Pt[][];
};

const DOOR_CLEAR = 0.5; // 门口留出的通道
const WALL_GAP = 0.065; // 贴墙家具距房间中心线留出半墙厚 (0.06m) + 5mm 缝，避免背板穿入墙体

function segmentsIntersectStrict(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cross = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

/** True when an oriented box overlaps a blocked 2D polygon (stairwell or double-height void). */
export function obbOverlapsPolygon(obb: OrientedBox, poly: Pt[], padM = 0.02): boolean {
  if (poly.length < 3) return false;
  const expanded: OrientedBox = padM > 0
    ? { ...obb, halfW: obb.halfW + padM, halfD: obb.halfD + padM }
    : obb;
  const corners = obbCorners(expanded);
  const samplePts: Pt[] = [
    { x: expanded.cx, z: expanded.cz },
    ...corners,
    { x: (corners[0].x + corners[1].x) / 2, z: (corners[0].z + corners[1].z) / 2 },
    { x: (corners[1].x + corners[2].x) / 2, z: (corners[1].z + corners[2].z) / 2 },
    { x: (corners[2].x + corners[3].x) / 2, z: (corners[2].z + corners[3].z) / 2 },
    { x: (corners[3].x + corners[0].x) / 2, z: (corners[3].z + corners[0].z) / 2 },
  ];
  if (samplePts.some((pt) => pointInPolygon(pt, poly))) return true;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (pointToObbDist(p, expanded) <= 1e-4) return true;
    const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
    if (pointToObbDist(mid, expanded) <= 1e-4) return true;
    for (let j = 0; j < 4; j++) {
      if (segmentsIntersectStrict(corners[j], corners[(j + 1) % 4], p, q)) return true;
    }
  }
  return false;
}

export function footprint(item: CatalogItem, x: number, z: number, rot: number, customSize?: Placement["customSize"]): Rect {
  const size = getEffectivePlacementSize({ customSize }, item);
  const norm = ((rot % 90) + 90) % 90;
  if (norm < 1e-4 || Math.abs(norm - 90) < 1e-4) {
    const turned = ((Math.round(rot / 90) % 2) + 2) % 2 === 1;
    const hw = (turned ? size.d : size.w) / 2;
    const hd = (turned ? size.w : size.d) / 2;
    return { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd };
  }
  return obbAabb(makeOrientedBox(x, z, size.w, size.d, rot));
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

export type Check = { ok: true } | { ok: false; reason: string };

/** 校验一个摆放：在房间内（支持斜墙与任意角度旋转）、不与同楼层其他家具或定制柜重叠（地毯可以压在家具下）、不挡门、不落入楼梯间或挑空洞口 */
export function validate(fp: Floorplan, placements: Placement[], cand: Placement, opts?: ValidateOptions): Check {
  const item = findItem(cand.itemId);
  const room = fp.rooms.find((r) => r.id === cand.roomId);
  if (!item) return { ok: false, reason: `unknown item ${cand.itemId}` };
  if (!room) return { ok: false, reason: `unknown room ${cand.roomId}` };
  if (room.kind === "void" || room.kind === "stairwell") {
    return { ok: false, reason: `cannot place furniture inside ${room.kind}` };
  }
  const candLevel = cand.levelIndex ?? opts?.levelIndex ?? 0;
  const candSize = getEffectivePlacementSize(cand, item); // 用户改过尺码的家具按自定义尺码校验
  const obb = makeOrientedBox(cand.x, cand.z, candSize.w, candSize.d, cand.rot);
  if (!obbInsidePolygon(obb, room.polygon, 0.01)) return { ok: false, reason: `does not fit inside ${room.name.en} at this position` };
  const blockedPolys = opts?.blockedPolygons ?? (opts?.levels ? getBlockedFloorPolygonsForLevel(opts.levels, candLevel) : []);
  if (blockedPolys.length) {
    for (const poly of blockedPolys) {
      if (obbOverlapsPolygon(obb, poly, 0.03)) {
        return { ok: false, reason: "blocks a stairwell or double-height void opening" };
      }
    }
  }
  if (item.shape !== "rug") {
    for (const d of fp.doors) {
      if (pointToObbDist(d, obb) < DOOR_CLEAR) return { ok: false, reason: `blocks a doorway (needs ${DOOR_CLEAR * 100}cm clearance)` };
    }
    if (opts?.checkDoorSwing) {
      const swings = resolveRoomDoorSwings(room, fp.doors, { fp, doorLeafM: opts.doorLeafM });
      for (const swing of swings) {
        const pen = obbDoorSwingPenetration(obb, swing);
        if (pen > 0) {
          return { ok: false, reason: `blocks door ${swing.doorId} swing arc by ${Math.round(pen * 100)}cm` };
        }
      }
    }
  }
  for (const p of placements) {
    if (p.uid === cand.uid) continue;
    if ((p.levelIndex ?? 0) !== candLevel) continue;
    const other = findItem(p.itemId);
    if (!other) continue;
    const rugInvolved = item.shape === "rug" || other.shape === "rug";
    const bothRugs = item.shape === "rug" && other.shape === "rug";
    if (rugInvolved && !bothRugs) continue;
    const otherSize = getEffectivePlacementSize(p, other);
    const otherObb = makeOrientedBox(p.x, p.z, otherSize.w, otherSize.d, p.rot);
    if (obbOverlaps(obb, otherObb, 0.005)) return { ok: false, reason: `overlaps ${other.name.en}` };
  }
  if (item.shape !== "rug" && opts?.cabinets?.items?.length) {
    const cabConflict = checkFurnitureCabinetConflict(obb, item, opts.cabinets.items, {
      roomId: room.id,
      levelIndex: candLevel,
      labelOf: (cab) => cabinetLabel(cab).en,
    });
    if (cabConflict) {
      return { ok: false, reason: cabConflict.reason };
    }
  }
  return { ok: true };
}

function centroid(poly: Pt[]): Pt {
  return { x: poly.reduce((s, p) => s + p.x, 0) / poly.length, z: poly.reduce((s, p) => s + p.z, 0) / poly.length };
}

function cutWallByDoors(a: Pt, b: Pt, doors: Floorplan["doors"]): { a: Pt; b: Pt }[] {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 1e-4) return [];
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const cuts: number[] = [];
  for (const d of doors) {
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

/** Detect an adjacent kitchen center (if any) so open-plan living/dining rooms can zone lounge vs dining naturally. */
function adjacentKitchenCenter(room: Room, fp: Floorplan): Pt | null {
  const kitchens = fp.rooms.filter((r) => r.kind === "kitchen" && r.id !== room.id);
  if (!kitchens.length) return null;
  const rc = centroid(room.polygon);
  let best: Pt | null = null;
  let bestDist = Infinity;
  for (const k of kitchens) {
    const kc = centroid(k.polygon);
    const d = Math.hypot(kc.x - rc.x, kc.z - rc.z);
    if (d < bestDist) {
      bestDist = d;
      best = kc;
    }
  }
  return best;
}

/** Detect whether a wall segment is an exterior window-candidate wall (outside any room & no doors). */
function isExteriorWindowWall(a: Pt, b: Pt, nx: number, nz: number, fp: Floorplan): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 1.2) return false;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const outside = { x: mid.x - nx * 0.4, z: mid.z - nz * 0.4 };
  if (fp.rooms.some((r) => pointInPolygon(outside, r.polygon))) return false;
  if (fp.doors.some((d) => Math.hypot(d.x - mid.x, d.z - mid.z) < len / 2)) return false;
  return true;
}

/** 墙面候选：支持正交墙与斜墙（背靠墙、正面沿墙内法线朝房内） */
function wallCandidates(item: CatalogItem, room: Room, fp?: Floorplan): { x: number; z: number; rot: number; score: number }[] {
  const out: { x: number; z: number; rot: number; score: number }[] = [];
  const poly = room.polygon;
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const roomW = Math.max(...xs) - Math.min(...xs);
  const roomD = Math.max(...zs) - Math.min(...zs);
  const wideLiving = room.kind === "living" && Math.max(roomW, roomD) >= 5.2;
  const kitchenC = wideLiving && fp && item.shape === "sofa" ? adjacentKitchenCenter(room, fp) : null;
  const roomC = centroid(poly);

  // Match geometry.ts:windowFor — only the single longest doorless exterior wall carries the room's window
  let actualWindowEdgeIdx = -1;
  if (fp) {
    let bestWinLen = -1;
    for (let j = 0; j < poly.length; j++) {
      const ja = poly[j];
      const jb = poly[(j + 1) % poly.length];
      const jLen = Math.hypot(jb.x - ja.x, jb.z - ja.z);
      if (jLen < 1.2) continue;
      const jMid = { x: (ja.x + jb.x) / 2, z: (ja.z + jb.z) / 2 };
      let jnx = -(jb.z - ja.z) / jLen;
      let jnz = (jb.x - ja.x) / jLen;
      if (!pointInPolygon({ x: jMid.x + jnx * 0.1, z: jMid.z + jnz * 0.1 }, poly)) {
        jnx = -jnx;
        jnz = -jnz;
      }
      if (isExteriorWindowWall(ja, jb, jnx, jnz, fp) && jLen > bestWinLen) {
        bestWinLen = jLen;
        actualWindowEdgeIdx = j;
      }
    }
  }

  for (let i = 0; i < poly.length; i++) {
    const rawA = poly[i];
    const rawB = poly[(i + 1) % poly.length];
    const rawLen = Math.hypot(rawB.x - rawA.x, rawB.z - rawA.z);
    if (rawLen < item.w + 0.05) continue;
    const ux = (rawB.x - rawA.x) / rawLen;
    const uz = (rawB.z - rawA.z) / rawLen;
    const rawMid = { x: (rawA.x + rawB.x) / 2, z: (rawA.z + rawB.z) / 2 };
    let nx = -uz;
    let nz = ux;
    if (!pointInPolygon({ x: rawMid.x + nx * 0.1, z: rawMid.z + nz * 0.1 }, poly)) {
      nx = -nx;
      nz = -nz;
    }
    const horizontal = Math.abs(rawA.z - rawB.z) < 0.02;
    const vertical = Math.abs(rawA.x - rawB.x) < 0.02;
    const rot =
      horizontal || vertical
        ? nz > 0.5
          ? 0
          : nx > 0.5
            ? 90
            : nz < -0.5
              ? 180
              : 270
        : ((Math.round((Math.atan2(nx, nz) * 180) / Math.PI) % 360) + 360) % 360;

    // Avoid placing beds under the room's actual window wall, and tall/fixture items across exterior windows when solid walls exist
    const windowPenalty =
      fp &&
      ((item.shape === "bed" && i === actualWindowEdgeIdx) ||
        ((item.shape === "wardrobe" ||
          item.shape === "shelf" ||
          item.shape === "sofa" ||
          item.category === "tv_cabinet" ||
          item.category === "bath_vanity" ||
          item.category === "toilet" ||
          item.category === "fridge" ||
          item.category === "kitchen_counter") &&
          isExteriorWindowWall(rawA, rawB, nx, nz, fp)))
        ? 1.4
        : 0;

    const segs = fp ? cutWallByDoors(rawA, rawB, fp.doors) : [{ a: rawA, b: rawB }];
    const half = item.w / 2;
    const off = item.d / 2 + WALL_GAP;
    const anglePenalty = horizontal || vertical ? 0 : 0.15;
    const isCornerFixture = item.category === "shower_enclosure" || item.category === "fridge";
    const needsSideWallPad =
      isCornerFixture ||
      item.category === "bath_vanity" ||
      item.category === "toilet" ||
      item.category === "kitchen_counter" ||
      item.category === "planter_box";
    const roomDoors = fp
      ? fp.doors.filter((dr) =>
          poly.some((p, idx) => {
            const q = poly[(idx + 1) % poly.length];
            const sl = Math.hypot(q.x - p.x, q.z - p.z) || 1;
            const tProj = Math.max(0, Math.min(1, ((dr.x - p.x) * (q.x - p.x) + (dr.z - p.z) * (q.z - p.z)) / (sl * sl)));
            return Math.hypot(dr.x - (p.x + (q.x - p.x) * tProj), dr.z - (p.z + (q.z - p.z) * tProj)) < 0.25;
          }),
        )
      : [];

    for (const seg of segs) {
      const a = seg.a;
      const b = seg.b;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < item.w + 0.05) continue;

      const endPad = needsSideWallPad && len >= item.w + 0.14 ? 0.065 : 0;
      const minT = half + endPad;
      const maxT = len - half - endPad;

      // In wide open-plan living/dining rooms, bias the sofa toward the quiet lounge end (away from the kitchen)
      // so the kitchen-adjacent half stays cleanly open for the dining zone and faces an opposite TV wall segment.
      let idealT = len / 2;
      if (kitchenC && len >= 4.2) {
        const kx = kitchenC.x - roomC.x;
        const kz = kitchenC.z - roomC.z;
        const proj = kx * ux + kz * uz;
        if (Math.abs(proj) > 0.5) {
          const awayFromKitchen = proj > 0 ? -1 : 1;
          idealT = Math.max(half + 0.35, Math.min(len - half - 0.35, len * (0.5 + awayFromKitchen * 0.2)));
        }
      }

      const step = isCornerFixture || item.category === "bath_vanity" || item.category === "toilet" ? 0.06 : 0.1;
      for (let t = minT; t <= maxT + 1e-6; t += step) {
        const tc = Math.min(t, maxT);
        const cx = a.x + ux * tc + nx * off;
        const cz = a.z + uz * tc + nz * off;
        let score: number;
        if (item.category === "shower_enclosure") {
          // Tuck shower enclosure cleanly into the farthest corner from the bathroom door (wet zone at back)
          const edgeDist = Math.min(tc - minT, maxT - tc);
          const minDoorDist = roomDoors.length ? Math.min(...roomDoors.map((dr) => Math.hypot(cx - dr.x, cz - dr.z))) : 1.5;
          score = edgeDist * 2.2 - minDoorDist * 1.8 + anglePenalty + windowPenalty * 0.3;
        } else if (item.category === "fridge") {
          // Tuck refrigerator cleanly near a wall corner so the main run stays open for kitchen cabinets
          const edgeDist = Math.min(tc - minT, maxT - tc);
          score = edgeDist * 1.4 - len * 0.25 + anglePenalty + windowPenalty;
        } else {
          const s = Math.abs(tc - idealT);
          score = s - len * 0.5 + anglePenalty + windowPenalty;
        }
        out.push({ x: cx, z: cz, rot, score });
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
    if (ai.shape === "desk") push(0, ai.d / 2 + item.d / 2 + 0.04);
    else {
      // 长桌：两条长边按每 0.65 米一个座位排（至少两个），再放两端；圆桌：四面
      const gapZ = ai.d / 2 + item.d / 2 + 0.04; // 留 4cm 舒适间距，避免视觉穿模
      const gapX = ai.w / 2 + item.d / 2 + 0.04;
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
  } else if (item.shape === "rug" && ai.shape === "bed") {
    // Soft bedside rug centered cleanly beneath the lower two-thirds of the bed
    push(0, ai.d * 0.22, a.rot);
    push(0, ai.d * 0.12, (a.rot + 90) % 360);
  } else if (item.category === "plant" && (ai.shape === "sofa" || ai.category === "tv_cabinet" || ai.shape === "bed")) {
    const lz = ai.shape === "bed" ? ai.d * 0.35 : -ai.d / 2 + item.d / 2 + 0.04;
    for (const s of [1, -1]) push(s * (ai.w / 2 + item.w / 2 + 0.14), lz, a.rot);
  } else if (item.shape === "lamp" && ai.shape === "sofa") {
    for (const s of [1, -1]) push(s * (ai.w / 2 + item.w / 2 + 0.08), -ai.d / 2 + item.d / 2 + 0.05, a.rot);
  } else if (item.category === "armchair" && ai.shape === "sofa") {
    for (const s of [1, -1]) push(s * (ai.w / 2 + item.w / 2 + 0.25), ai.d / 2 + item.d / 2 + 0.22);
  }
  return out;
}

/** 自动找一个合法位置：靠墙类家具贴墙（支持斜墙），其他家具靠近锚点或房间中心 */
export function autoPlace(
  fp: Floorplan,
  placements: Placement[],
  uid: string,
  itemId: string,
  roomId: string,
  nearUid?: string,
  facingUid?: string,
  opts?: ValidateOptions,
): Placement | null {
  const item = findItem(itemId);
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!item || !room) return null;

  const targetLevel = opts?.levelIndex ?? 0;
  const levelTag = opts?.levelIndex !== undefined ? { levelIndex: opts.levelIndex } : {};
  const roomPlacements = placements.filter((p) => p.roomId === roomId && p.uid !== uid && (p.levelIndex ?? 0) === targetLevel);

  // Auto-pair dining chairs with the room's dining table when nearUid is omitted
  let effectiveNearUid = nearUid;
  if (!effectiveNearUid && item.category === "dining_chair") {
    const din = roomPlacements.find((p) => findItem(p.itemId)?.category === "dining_table");
    if (din) effectiveNearUid = din.uid;
  }

  // Auto-face TV cabinet <-> sofa (or sofa <-> custom TV wall cabinet) when neither nearUid nor facingUid is given
  let effectiveFacingUid = facingUid;
  let virtualFace: { x: number; z: number; rot: number } | undefined;
  if (!effectiveNearUid && !effectiveFacingUid) {
    if (item.category === "tv_cabinet") {
      const sofa = roomPlacements.find((p) => findItem(p.itemId)?.shape === "sofa");
      if (sofa) effectiveFacingUid = sofa.uid;
    } else if (item.shape === "sofa") {
      const tv = roomPlacements.find((p) => findItem(p.itemId)?.category === "tv_cabinet");
      if (tv) {
        effectiveFacingUid = tv.uid;
      } else {
        const tvWall = opts?.cabinets?.items?.find((c) => c.kind === "tv_wall" && c.roomId === roomId && c.worldPos);
        if (tvWall?.worldPos) virtualFace = { x: tvWall.worldPos.x, z: tvWall.worldPos.z, rot: tvWall.worldPos.rot };
      }
    }
  }

  const anchorP = effectiveNearUid ? placements.find((p) => p.uid === effectiveNearUid) : undefined;
  const anchor = anchorP ? { p: anchorP, item: findItem(anchorP.itemId)! } : undefined;
  const paired = anchor ? pairedCandidates(item, anchor) : [];
  // 床头柜只能在床头两侧：两侧都放不下就直接失败，不要退到床尾
  const strict = item.shape === "nightstand" && anchor?.item.shape === "bed";
  // 靠墙类家具（衣柜、书桌、书架、电视柜、床、沙发、厨卫洁具、阳台花箱）即使误传了 nearUid，也优先贴墙而不是飘在房间中央
  const keepWallAligned = item.wallAligned && item.shape !== "nightstand" && (item.shape !== "lamp" || item.category === "planter_box");
  let cands: { x: number; z: number; rot: number; score: number }[];
  if (strict) {
    cands = [...paired];
  } else if (keepWallAligned) {
    const wallCands = wallCandidates(item, room, fp);
    if (anchor) {
      cands = [
        ...paired,
        ...wallCands
          .map((c) => ({ ...c, score: c.score + Math.hypot(c.x - anchor.p.x, c.z - anchor.p.z) * 0.4 }))
          .sort((p, q) => p.score - q.score),
      ];
    } else {
      cands = [...paired, ...wallCands];
    }
  } else {
    cands = [...paired, ...freeCandidates(item, room, anchor)];
  }

  // Dining table zoning: in a room that already has lounge furniture (sofa / coffee table), place the dining table
  // in the separate dining zone (toward the opposite / kitchen side) with clearance for dining chairs around it.
  if (item.category === "dining_table" && !anchor) {
    const loungeObs = roomPlacements
      .map((p) => ({ p, it: findItem(p.itemId) }))
      .filter((x): x is { p: Placement; it: CatalogItem } => !!x.it && (x.it.shape === "sofa" || x.it.category === "coffee_table" || x.it.category === "armchair"));
    if (loungeObs.length) {
      const loungeCx = loungeObs.reduce((s, o) => s + o.p.x, 0) / loungeObs.length;
      const loungeCz = loungeObs.reduce((s, o) => s + o.p.z, 0) / loungeObs.length;
      const rc = centroid(room.polygon);
      const kitchenC = adjacentKitchenCenter(room, fp);
      const xs = room.polygon.map((p) => p.x);
      const zs = room.polygon.map((p) => p.z);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      // Aim toward the opposite half from the lounge, biased toward the kitchen if adjacent
      let targetX = rc.x + (rc.x - loungeCx) * 0.85;
      let targetZ = rc.z;
      if (kitchenC) {
        const dx = kitchenC.x - rc.x;
        const dz = kitchenC.z - rc.z;
        const d = Math.hypot(dx, dz) || 1;
        targetX = rc.x + (dx / d) * Math.min(2.0, (maxX - minX) * 0.28);
        targetZ = rc.z + (dz / d) * Math.min(1.4, (maxZ - minZ) * 0.18);
      }
      targetX = Math.max(minX + 1.0, Math.min(maxX - 1.0, targetX));
      targetZ = Math.max(minZ + 1.0, Math.min(maxZ - 1.0, targetZ));

      const loungeObbs = loungeObs.map((o) => makeOrientedBox(o.p.x, o.p.z, o.it.w, o.it.d, o.p.rot));
      const allNonRugObbs = roomPlacements
        .map((p) => {
          const it = findItem(p.itemId);
          return it && it.shape !== "rug" ? makeOrientedBox(p.x, p.z, it.w, it.d, p.rot) : null;
        })
        .filter((x): x is ReturnType<typeof makeOrientedBox> => x !== null);
      const cabObbs = (opts?.cabinets?.items ?? [])
        .filter((c) => (c.levelIndex ?? 0) === targetLevel && (!c.roomId || c.roomId === roomId))
        .map((c) => cabinetFloorObb(c))
        .filter((x): x is ReturnType<typeof makeOrientedBox> => x !== null);
      const cabDoorObbs = (opts?.cabinets?.items ?? [])
        .filter((c) => (c.levelIndex ?? 0) === targetLevel && (!c.roomId || c.roomId === roomId))
        .map((c) => cabinetDoorClearanceObb(c))
        .filter((x): x is ReturnType<typeof makeOrientedBox> => x !== null);
      const chairW = 0.56;
      const chairD = 0.56;
      const chairGapZ = item.d / 2 + chairD / 2 + 0.04;
      const longTable = item.w > item.d + 0.2;
      const seatCount = Math.max(2, Math.floor(item.w / 0.65));
      const seatXs = longTable
        ? Array.from({ length: seatCount }, (_, i) => -item.w / 2 + (item.w * (i + 0.5)) / seatCount)
        : [0];

      cands = cands
        .map((c) => {
          const tblObb = makeOrientedBox(c.x, c.z, item.w, item.d, c.rot);
          const rad = (c.rot * Math.PI) / 180;
          const cr = Math.cos(rad);
          const sr = Math.sin(rad);
          // Count how many paired chair positions on the two long sides fit cleanly (inside room, clear of doors & obstacles)
          let chairsOk = 0;
          let chairsTotal = 0;
          for (const lx of seatXs) {
            for (const sz of [chairGapZ, -chairGapZ]) {
              chairsTotal++;
              const cx = c.x + lx * cr + sz * sr;
              const cz = c.z - lx * sr + sz * cr;
              const chObb = makeOrientedBox(cx, cz, chairW, chairD, c.rot);
              const ok =
                obbInsidePolygon(chObb, room.polygon, 0.01) &&
                fp.doors.every((d) => pointToObbDist(d, chObb) >= DOOR_CLEAR) &&
                !allNonRugObbs.some((o) => obbOverlaps(chObb, o, 0.005)) &&
                !cabObbs.some((o) => obbOverlaps(chObb, o, 0.005));
              if (ok) chairsOk++;
            }
          }
          const loungeClear = !loungeObbs.some((lo) =>
            obbOverlaps(
              makeOrientedBox(c.x, c.z, item.w + 0.9, item.d + 0.9, c.rot),
              lo,
              0,
            ),
          );
          const minLoungeDist = Math.min(...loungeObbs.map((lo) => pointToObbDist({ x: tblObb.cx, z: tblObb.cz }, lo)));
          const distPenalty = Math.hypot(c.x - targetX, c.z - targetZ);
          const missingChairs = chairsTotal - chairsOk;
          const cabDoorPenalty = cabDoorObbs.some((cd) => obbOverlaps(tblObb, cd, 0.01)) ? 10.0 : 0;
          const penalty =
            distPenalty +
            missingChairs * 3.5 +
            cabDoorPenalty +
            (loungeClear ? 0 : 4.0) +
            Math.max(0, 1.8 - minLoungeDist) * 2.0 +
            (c.rot === 0 ? 0 : 0.15);
          return { ...c, score: penalty };
        })
        .sort((p, q) => p.score - q.score);
    }
  }

  // Wardrobe clearance: prefer walls with clear door-opening space in front and NEVER share the bed's headboard wall
  if (item.shape === "wardrobe" && !anchor) {
    const roomBeds = roomPlacements
      .map((p) => ({ p, it: findItem(p.itemId) }))
      .filter((x): x is { p: Placement; it: CatalogItem } => !!x.it && x.it.shape === "bed");
    const otherObbs = roomPlacements
      .map((p) => {
        const it = findItem(p.itemId);
        return it && it.shape !== "rug" ? makeOrientedBox(p.x, p.z, it.w, it.d, p.rot) : null;
      })
      .filter((x): x is ReturnType<typeof makeOrientedBox> => x !== null);
    if (otherObbs.length) {
      cands = cands
        .map((c) => {
          const rad = (c.rot * Math.PI) / 180;
          const fx = Math.sin(rad);
          const fz = Math.cos(rad);
          const frontBox = makeOrientedBox(
            c.x + fx * (item.d / 2 + 0.35),
            c.z + fz * (item.d / 2 + 0.35),
            item.w,
            0.65,
            c.rot,
          );
          const frontBlocked = otherObbs.some((o) => obbOverlaps(frontBox, o, 0.01));
          const sameWallAsBed = roomBeds.some((b) => sameWallOrientation(b.p.rot, c.rot, 0.7));
          return { ...c, score: c.score + (frontBlocked ? 6.0 : 0) + (sameWallAsBed ? 4.5 : 0) };
        })
        .sort((p, q) => p.score - q.score);
    }
  }

  // Bed placement vs existing custom wardrobes: avoid sharing the wardrobe's wall orientation
  if (item.shape === "bed" && !anchor && opts?.cabinets?.items?.length) {
    const roomWardrobes = opts.cabinets.items.filter(
      (c) =>
        c.kind === "wardrobe" &&
        c.worldPos &&
        (c.levelIndex ?? 0) === targetLevel &&
        (!c.roomId || c.roomId === roomId),
    );
    if (roomWardrobes.length) {
      cands = cands
        .map((c) => {
          const sameWallAsWdr = roomWardrobes.some(
            (w) => w.worldPos && sameWallOrientation(w.worldPos.rot, c.rot, 0.7),
          );
          return { ...c, score: c.score + (sameWallAsWdr ? 6.0 : 0) };
        })
        .sort((p, q) => p.score - q.score);
    }
  }

  // Bathroom fixture ergonomics: vanity and toilet prefer clear standing/legroom in front (not jammed face-first into the shower)
  if ((item.category === "bath_vanity" || item.category === "toilet") && !anchor) {
    const otherObbs = roomPlacements
      .map((p) => {
        const it = findItem(p.itemId);
        return it && it.shape !== "rug" ? makeOrientedBox(p.x, p.z, it.w, it.d, p.rot) : null;
      })
      .filter((x): x is ReturnType<typeof makeOrientedBox> => x !== null);
    if (otherObbs.length) {
      const clearDepth = item.category === "toilet" ? 0.52 : 0.48;
      cands = cands
        .map((c) => {
          const rad = (c.rot * Math.PI) / 180;
          const fx = Math.sin(rad);
          const fz = Math.cos(rad);
          const frontBox = makeOrientedBox(
            c.x + fx * (item.d / 2 + clearDepth / 2),
            c.z + fz * (item.d / 2 + clearDepth / 2),
            Math.max(0.32, item.w * 0.85),
            clearDepth,
            c.rot,
          );
          const frontBlocked = otherObbs.some((o) => obbOverlaps(frontBox, o, 0.01));
          const frontInsideRoom = obbInsidePolygon(frontBox, room.polygon, 0.01);
          return { ...c, score: c.score + (frontBlocked ? 3.5 : 0) + (frontInsideRoom ? 0 : 2.5) };
        })
        .sort((p, q) => p.score - q.score);
    }
  }

  // 面对面：电视柜对着沙发、沙发对着电视柜。候选的正面要朝向目标、目标的正面也要朝向候选，且尽量在目标的正前方
  const faceP = (effectiveFacingUid ? placements.find((p) => p.uid === effectiveFacingUid) : undefined) ?? virtualFace;
  if (faceP && !anchor) {
    const tr = (faceP.rot * Math.PI) / 180;
    const tf = { x: Math.sin(tr), z: Math.cos(tr) };
    // For wide/open living rooms (e.g. balcony glass door opposite a custom TV wall), add floating sofa candidates facing the TV wall
    const wallCandCount = cands.length;
    if (item.shape === "sofa") {
      const oppRot = (Math.round(faceP.rot) + 180) % 360;
      const rightX = Math.cos(tr);
      const rightZ = -Math.sin(tr);
      for (const viewDist of [2.6, 2.9, 3.2, 2.3, 3.5]) {
        for (const lat of [0, -0.4, 0.4, -0.8, 0.8]) {
          cands.push({
            x: round(faceP.x + tf.x * viewDist + rightX * lat),
            z: round(faceP.z + tf.z * viewDist + rightZ * lat),
            rot: oppRot,
            score: 0.45 + Math.abs(viewDist - 2.8) * 0.2,
          });
        }
      }
    }
    cands = cands
      .map((c, idx) => {
        const r = (c.rot * Math.PI) / 180;
        const dx = faceP.x - c.x;
        const dz = faceP.z - c.z;
        const d = Math.hypot(dx, dz) || 1;
        const a = (Math.sin(r) * dx + Math.cos(r) * dz) / d; // 候选正面朝向目标的程度
        const b = -(tf.x * dx + tf.z * dz) / d; // 目标正面朝向候选的程度
        const lateral = Math.abs(dx * tf.z - dz * tf.x); // 偏离目标正前方的距离
        const sameWallPenalty = sameWallOrientation(c.rot, faceP.rot, 0.5) ? 24 : 0;
        const oppBonus = oppositeWallOrientation(c.rot, faceP.rot, 0.5) ? -1.5 : 0;
        // Prefer solid-wall backed sofa whenever an opposing solid wall exists; use floating sofa in open-plan rooms
        const floatingPenalty = idx >= wallCandCount ? 2.5 : 0;
        return { ...c, score: -(a + b) * 5 + lateral + sameWallPenalty + oppBonus + floatingPenalty };
      })
      .sort((p, q) => p.score - q.score);
  }
  // Prefer candidates that also clear inward door-swing arcs; fall back to standard validate() only in tight rooms
  const swingOpts: ValidateOptions = { ...opts, checkDoorSwing: true };
  const passes = (cand: Placement, strictSwing: boolean) => validate(fp, placements, cand, strictSwing ? swingOpts : opts).ok;

  // 床：优先选床头两侧都能放下床头柜且不挡门扇/不堵定制柜门的位置
  if (item.shape === "bed") {
    const ns = { w: 0.45, d: 0.4, h: 0.5, shape: "nightstand", category: "nightstand" } as CatalogItem;
    const roomCabItems = (opts?.cabinets?.items ?? []).filter(
      (c) => (c.levelIndex ?? 0) === targetLevel && (!c.roomId || c.roomId === roomId),
    );
    for (const strictSwing of opts?.checkDoorSwing ? [true] : [true, false]) {
      for (const c of cands.slice(0, 4000)) {
        const cand: Placement = { uid, itemId, roomId, x: round(c.x), z: round(c.z), rot: c.rot, ...levelTag };
        if (!passes(cand, strictSwing)) continue;
        const rad = (c.rot * Math.PI) / 180;
        const ok = [-1, 1].every((s) => {
          const lx = s * (item.w / 2 + ns.w / 2 + 0.05);
          const lz = -item.d / 2 + ns.d / 2 + 0.02;
          const p = { x: c.x + lx * Math.cos(rad) + lz * Math.sin(rad), z: c.z - lx * Math.sin(rad) + lz * Math.cos(rad) };
          const nsObb = makeOrientedBox(p.x, p.z, ns.w, ns.d, c.rot);
          const corners = obbCorners(nsObb);
          if (!corners.every((q) => pointInPolygon(q, room.polygon))) return false;
          if (!fp.doors.every((dr) => Math.hypot(dr.x - p.x, dr.z - p.z) > 0.7)) return false;
          if (roomCabItems.length && checkFurnitureCabinetConflict(nsObb, ns, roomCabItems, { roomId, levelIndex: targetLevel })) {
            return false;
          }
          return true;
        });
        if (ok) return cand;
      }
    }
  }
  for (const strictSwing of opts?.checkDoorSwing ? [true] : [true, false]) {
    for (const c of cands.slice(0, 4000)) {
      const cand: Placement = { uid, itemId, roomId, x: round(c.x), z: round(c.z), rot: c.rot, ...levelTag };
      if (passes(cand, strictSwing)) return cand;
    }
  }
  return null;
}

export type MoveBlockCode = "out_of_room" | "doorway" | "overlap" | "blocked";
export type MoveResolution =
  | { ok: true; placement: Placement; clamped: boolean }
  | { ok: false; reason: string; code: MoveBlockCode };

function classifyValidateFailure(reason: string): MoveBlockCode {
  if (
    reason.startsWith("does not fit inside") ||
    reason.startsWith("unknown room") ||
    reason.startsWith("cannot place furniture inside")
  ) {
    return "out_of_room";
  }
  if (reason.startsWith("blocks a doorway") || reason.startsWith("blocks door")) return "doorway";
  if (reason.startsWith("overlaps ")) return "overlap";
  return "blocked";
}

function closestPointOnSegment(pt: Pt, a: Pt, b: Pt): { point: Pt; dist: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.z - a.z) * dz) / lenSq)) : 0;
  const px = a.x + dx * t;
  const pz = a.z + dz * t;
  return { point: { x: px, z: pz }, dist: Math.hypot(pt.x - px, pt.z - pz) };
}

function closestPointOnPolygon(pt: Pt, poly: Pt[]): { point: Pt; dist: number } {
  let best = { point: poly[0] ?? pt, dist: Infinity };
  for (let i = 0; i < poly.length; i++) {
    const res = closestPointOnSegment(pt, poly[i], poly[(i + 1) % poly.length]);
    if (res.dist < best.dist) best = res;
  }
  return best;
}

function interiorPointOfPolygon(poly: Pt[]): Pt {
  const middle = centroid(poly);
  if (pointInPolygon(middle, poly)) return middle;
  const levels = [...new Set(poly.map((p) => p.z))].sort((a, b) => a - b);
  let widest = -1;
  let interior = middle;
  for (let i = 1; i < levels.length; i++) {
    const z = (levels[i - 1] + levels[i]) / 2;
    const xs = poly
      .flatMap((a, j) => {
        const b = poly[(j + 1) % poly.length];
        return (a.z > z) === (b.z > z) ? [] : [a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z)];
      })
      .sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const w = xs[j + 1] - xs[j];
      if (w > widest) {
        widest = w;
        interior = { x: (xs[j] + xs[j + 1]) / 2, z };
      }
    }
  }
  return interior;
}

const WALL_CLAMP_DIRS: readonly [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.707, 0.707], [-0.707, -0.707], [0.707, -0.707], [-0.707, 0.707],
];

const WALL_CLAMP_RADII = [0.04, 0.08, 0.12, 0.18, 0.25, 0.35, 0.48, 0.65, 0.85, 1.05, 1.25] as const;

function findClosestWallClampedSpot(
  fp: Floorplan,
  others: Placement[],
  base: Placement,
  room: Room,
  target: Pt,
  anchor: Pt,
  maxClamp: number,
  opts?: ValidateOptions,
): Placement | null {
  let best: Placement | null = null;
  let bestDist = Infinity;
  const tryCand = (cx: number, cz: number) => {
    const rx = round(cx);
    const rz = round(cz);
    const d = Math.hypot(rx - target.x, rz - target.z);
    if (d >= bestDist) return;
    const cand: Placement = { ...base, roomId: room.id, x: rx, z: rz };
    if (validate(fp, others, cand, opts).ok) {
      best = cand;
      bestDist = d;
    }
  };

  // 1. Nudge along vector from anchor toward room interior (handles wall-hugging sofa/bed slides cleanly)
  const ctr = interiorPointOfPolygon(room.polygon);
  const toCtrX = ctr.x - anchor.x;
  const toCtrZ = ctr.z - anchor.z;
  const toCtrLen = Math.hypot(toCtrX, toCtrZ);
  if (toCtrLen > 1e-4) {
    const ux = toCtrX / toCtrLen;
    const uz = toCtrZ / toCtrLen;
    for (const r of WALL_CLAMP_RADII) {
      if (r > maxClamp) break;
      tryCand(anchor.x + ux * r, anchor.z + uz * r);
    }
  }

  // 2. Cardinal & diagonal wall-slide offsets around anchor
  for (const r of WALL_CLAMP_RADII) {
    if (r > maxClamp) break;
    for (const [dx, dz] of WALL_CLAMP_DIRS) {
      tryCand(anchor.x + dx * r, anchor.z + dz * r);
    }
  }
  return best;
}

function hasDirectOverlap(
  placements: Placement[],
  cand: Placement,
  item: CatalogItem,
  opts?: ValidateOptions,
): string | null {
  const candLevel = cand.levelIndex ?? opts?.levelIndex ?? 0;
  const candSize = getEffectivePlacementSize(cand, item);
  const obb = makeOrientedBox(cand.x, cand.z, candSize.w, candSize.d, cand.rot);
  for (const p of placements) {
    if (p.uid === cand.uid) continue;
    if ((p.levelIndex ?? 0) !== candLevel) continue;
    const other = findItem(p.itemId);
    if (!other) continue;
    const rugInvolved = item.shape === "rug" || other.shape === "rug";
    const bothRugs = item.shape === "rug" && other.shape === "rug";
    if (rugInvolved && !bothRugs) continue;
    const otherSize = getEffectivePlacementSize(p, other);
    const otherObb = makeOrientedBox(p.x, p.z, otherSize.w, otherSize.d, p.rot);
    if (obbOverlaps(obb, otherObb, 0.005)) return `overlaps ${other.name.en}`;
  }
  if (item.shape !== "rug" && opts?.cabinets?.items?.length) {
    const cabConflict = checkFurnitureCabinetConflict(obb, item, opts.cabinets.items, {
      roomId: cand.roomId,
      levelIndex: candLevel,
      labelOf: (cab) => cabinetLabel(cab).en,
    });
    if (cabConflict) return cabConflict.reason;
  }
  return null;
}

/**
 * Resolve a dragged furniture drop `(x, z)` deterministically (shared by PATCH /api/designs/[id] and 3D drag preview):
 * - Supports dragging furniture across rooms by automatically updating `roomId` to the target room containing `(x, z)`;
 * - Smoothly clamps minor wall-boundary overshoots when sliding wall-hugging pieces along walls;
 * - Strictly rejects drops far outside the floor plan, into doorways, or overlapping other furniture/cabinets.
 */
export function resolveMovedPlacement(
  fp: Floorplan,
  placements: Placement[],
  p: Placement,
  x: number,
  z: number,
  opts?: ValidateOptions,
): MoveResolution {
  const rx = round(x);
  const rz = round(z);
  const target: Pt = { x: rx, z: rz };
  const others = placements.filter((q) => q.uid !== p.uid);
  const validRooms = fp.rooms.filter((r) => r.kind !== "void" && r.kind !== "stairwell");

  const containingRoom =
    validRooms.find((r) => r.id === p.roomId && pointInPolygon(target, r.polygon)) ??
    validRooms.find((r) => pointInPolygon(target, r.polygon));

  if (isCustomModelItemId(p.itemId)) {
    if (containingRoom) {
      return { ok: true, placement: { ...p, roomId: containingRoom.id, x: rx, z: rz }, clamped: false };
    }
    let nearest: { room: Room; point: Pt; dist: number } | null = null;
    for (const r of validRooms) {
      const c = closestPointOnPolygon(target, r.polygon);
      const preferBias = r.id === p.roomId ? -1e-4 : 0;
      if (!nearest || c.dist + preferBias < nearest.dist) {
        nearest = { room: r, point: c.point, dist: c.dist };
      }
    }
    if (nearest && nearest.dist <= 0.35) {
      const ctr = interiorPointOfPolygon(nearest.room.polygon);
      const vx = ctr.x - nearest.point.x;
      const vz = ctr.z - nearest.point.z;
      const len = Math.hypot(vx, vz) || 1;
      const clampedPt = { x: round(nearest.point.x + (vx / len) * 0.05), z: round(nearest.point.z + (vz / len) * 0.05) };
      if (pointInPolygon(clampedPt, nearest.room.polygon)) {
        return { ok: true, placement: { ...p, roomId: nearest.room.id, x: clampedPt.x, z: clampedPt.z }, clamped: true };
      }
    }
    return { ok: false, reason: "Keep the custom model inside the room.", code: "out_of_room" };
  }

  const item = findItem(p.itemId);
  if (!item) return { ok: false, reason: `unknown item ${p.itemId}`, code: "blocked" };
  const size = getEffectivePlacementSize(p, item);
  const maxClamp = Math.min(1.3, Math.max(size.w, size.d) / 2 + 0.18);

  if (containingRoom) {
    const exact: Placement = { ...p, roomId: containingRoom.id, x: rx, z: rz };
    const chk = validate(fp, others, exact, opts);
    if (chk.ok) return { ok: true, placement: exact, clamped: false };
    // Never wall-clamp away from an explicit overlap with another piece, custom cabinet, or cabinet door clearance
    const overlapReason = hasDirectOverlap(others, exact, item, opts);
    if (overlapReason) {
      return {
        ok: false,
        reason: overlapReason,
        code: overlapReason.startsWith("blocks custom cabinet") ? "blocked" : "overlap",
      };
    }
    const code = classifyValidateFailure(chk.reason);
    if (code === "out_of_room") {
      const clamped = findClosestWallClampedSpot(fp, others, exact, containingRoom, target, target, maxClamp, opts);
      if (clamped) return { ok: true, placement: clamped, clamped: true };
    }
    return { ok: false, reason: chk.reason, code };
  }

  // Pointer drifted slightly past a wall boundary (<= 0.35m) while sliding furniture: clamp cleanly inside nearest room.
  let nearest: { room: Room; point: Pt; dist: number } | null = null;
  for (const r of validRooms) {
    const c = closestPointOnPolygon(target, r.polygon);
    const preferBias = r.id === p.roomId ? -1e-4 : 0;
    if (!nearest || c.dist + preferBias < nearest.dist) {
      nearest = { room: r, point: c.point, dist: c.dist };
    }
  }
  if (!nearest || nearest.dist > 0.35) {
    return { ok: false, reason: "does not fit inside any room at this position", code: "out_of_room" };
  }

  const clamped = findClosestWallClampedSpot(fp, others, { ...p, roomId: nearest.room.id }, nearest.room, target, nearest.point, maxClamp, opts);
  if (clamped) return { ok: true, placement: clamped, clamped: true };
  return { ok: false, reason: `does not fit inside ${nearest.room.name.en} at this position`, code: "out_of_room" };
}

const round = (n: number) => Math.round(n * 100) / 100;
