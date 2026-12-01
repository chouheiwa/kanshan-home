// 格局风水（传统堪舆 × 现代人居科学）：100% 确定性几何引擎。
// 每一条结论都从真实户型坐标（房间多边形、门洞、外墙窗、家具 OBB、定制柜、楼梯）计算得出，
// AI 只负责解读与决策，绝不生成随机结论。传统讲究与人居科学双视角成对输出，零恐吓话术。
// 纯模块（不依赖 node:fs），前后端共用；如视扫描户型由调用方通过 fpOverride 传入。
import { findItem } from "./catalog";
import { cutDoors, wallSegments, windowFor, type WindowSpec } from "./geometry";
import { pointInPolygon, validate, type ValidateOptions } from "./layout";
import { makeOrientedBox, obbOverlaps, pointToObbDist, cabinetFloorObb, type OrientedBox } from "./spatial/usageField";
import { PRESETS } from "./presets";
import { findEstateFloorplan } from "./estateLibrary";
import { computeStairGeometry, filterCabinetsForLevel, filterPlacementsForLevel, resolveLevelFloorplan } from "./levels";
import { normNorth } from "./north";
import type { CabinetSpec } from "./cabinet/types";
import type { Design, Door, Floorplan, Home, I18n, Placement, Pt, Room } from "./types";

// ---------- 类型 ----------
export type FengshuiSeverity = "warning" | "advisory" | "good";
export const FENGSHUI_RULE_IDS = [
  "through_draft",
  "entry_faces_kitchen_bath",
  "kitchen_bath_door_clash",
  "stove_sink_clash",
  "bed_head_window_or_floating",
  "door_faces_bed",
  "mirror_or_tv_faces_bed",
  "sofa_no_backing",
  "wealth_corner_spot",
  "stair_faces_entry",
  "compass_orientation",
] as const;
export type FengshuiRuleId = (typeof FENGSHUI_RULE_IDS)[number];

export const FENGSHUI_ACTION_TYPES = ["place_entry_screen", "reposition_bed_solid_wall", "align_sofa_solid_wall", "enhance_wealth_corner"] as const;
export type FengshuiActionType = (typeof FENGSHUI_ACTION_TYPES)[number];

export type FengshuiOverlay =
  | { kind: "line"; a: Pt; b: Pt }
  | { kind: "point"; a: Pt; radius: number }
  | { kind: "zone"; a: Pt; w: number; d: number; rot: number };

export type FengshuiFinding = {
  /** 稳定 ID：ruleId + 房间/家具定位，供一键化解与 2D/3D 高亮引用 */
  id: string;
  ruleId: FengshuiRuleId;
  severity: FengshuiSeverity;
  roomId?: string;
  title: I18n;
  traditional: I18n;
  scientific: I18n;
  overlay?: FengshuiOverlay;
  action?: { type: FengshuiActionType; label: I18n; targetUid?: string };
  advice?: I18n;
};

export type FengshuiGrade = "excellent" | "good" | "fair" | "needs_work";

export type FengshuiCompass = {
  northDeg: number;
  hasBearing: boolean;
  facingDeg: number;
  sittingLabel: I18n;
  facingLabel: I18n;
};

export type WealthCornerStatus = "adorned" | "empty" | "blocked";
export type FengshuiWealthCorner = { x: number; z: number; roomId: string; status: WealthCornerStatus };

export type FengshuiReport = {
  score: number;
  grade: FengshuiGrade;
  gradeLabel: I18n;
  compass: FengshuiCompass;
  summary: I18n;
  disclaimer: I18n;
  levelIndex: number;
  entry?: { x: number; z: number; dirX: number; dirZ: number; inferred: boolean };
  wealthCorner?: FengshuiWealthCorner;
  findings: FengshuiFinding[];
  counts: { warning: number; advisory: number; good: number };
};

export type FengshuiRemedyResult = {
  ok: boolean;
  design: Design;
  message: I18n;
  beforeScore: number;
  afterScore: number;
  resolvedFindingId?: string;
  addedItemIds: string[];
};

const L = (en: string, hans: string, hant: string, ja: string): I18n => ({ en, "zh-Hans": hans, "zh-Hant": hant, ja });

export const FENGSHUI_DISCLAIMER: I18n = L(
  "Blends traditional dwelling culture (kanyu) with modern architectural ergonomics — a reference for spatial layout and comfort only, not superstition.",
  "融合传统居住文化（堪舆）与现代建筑环境工学，仅供空间格局与居住舒适度优化参考，非迷信判断。",
  "融合傳統居住文化（堪輿）與現代建築環境工學，僅供空間格局與居住舒適度優化參考，非迷信判斷。",
  "伝統的な住文化（堪輿）と現代建築環境工学を融合した、空間配置と快適性向上のための参考情報です。迷信的な判断ではありません。",
);

const ACTION_LABEL: Record<FengshuiActionType, I18n> = {
  place_entry_screen: L("Place an entry screen", "放置玄关屏风", "放置玄關屏風", "玄関スクリーンを配置"),
  reposition_bed_solid_wall: L("Move bed to a solid wall", "床头靠实墙重排", "床頭靠實牆重排", "ベッドを実壁沿いに移動"),
  align_sofa_solid_wall: L("Back the sofa onto a solid wall", "沙发靠实墙重排", "梳化靠實牆重排", "ソファを実壁沿いに移動"),
  enhance_wealth_corner: L("Add greenery & warm light", "点缀绿植暖光", "點綴綠植暖光", "緑と暖色照明を添える"),
};

// ---------- 基础几何 ----------
type Seg = { a: Pt; b: Pt };

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, z: a.z - b.z });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.z * b.z;
const len = (a: Pt) => Math.hypot(a.x, a.z);
const norm = (a: Pt): Pt => {
  const l = len(a) || 1;
  return { x: a.x / l, z: a.z / l };
};
const add = (a: Pt, b: Pt, s = 1): Pt => ({ x: a.x + b.x * s, z: a.z + b.z * s });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const frontOf = (rotDeg: number): Pt => {
  const r = (rotDeg * Math.PI) / 180;
  return { x: Math.sin(r), z: Math.cos(r) };
};
const rotFromFront = (f: Pt) => ((Math.round((Math.atan2(f.x, f.z) * 180) / Math.PI) % 360) + 360) % 360;

function distPointSeg(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return dist(p, add(a, ab, t));
}

/** 射线 origin + t·dir 与线段 ab 的交点参数 t（无交返回 null） */
function raySeg(origin: Pt, dir: Pt, a: Pt, b: Pt): number | null {
  const e = sub(b, a);
  const denom = dir.x * e.z - dir.z * e.x;
  if (Math.abs(denom) < 1e-9) return null;
  const ao = sub(a, origin);
  const t = (ao.x * e.z - ao.z * e.x) / denom;
  const s = (ao.x * dir.z - ao.z * dir.x) / denom;
  if (t <= 0.04 || s < -1e-6 || s > 1 + 1e-6) return null;
  return t;
}

/** 射线与旋转矩形（家具 OBB）的进入参数 t */
function rayObb(origin: Pt, dir: Pt, obb: OrientedBox): number | null {
  const wx = origin.x - obb.cx;
  const wz = origin.z - obb.cz;
  const ox = wx * obb.ux + wz * obb.uz;
  const oz = wx * obb.fx + wz * obb.fz;
  const dx = dir.x * obb.ux + dir.z * obb.uz;
  const dz = dir.x * obb.fx + dir.z * obb.fz;
  let tMin = -Infinity;
  let tMax = Infinity;
  for (const [o, d, half] of [[ox, dx, obb.halfW], [oz, dz, obb.halfD]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o) > half) return null;
      continue;
    }
    let t0 = (-half - o) / d;
    let t1 = (half - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
    if (tMin > tMax) return null;
  }
  if (tMax < 0.04) return null;
  return tMin > 0.04 ? tMin : null;
}

type DoorInfo = {
  door: Door;
  /** 门所在墙的单位法线（两侧之一） */
  n: Pt;
  /** 法线正向一侧的房间 */
  roomsA: Room[];
  /** 法线负向一侧的房间 */
  roomsB: Room[];
  exterior: boolean;
};

function doorInfos(fp: Floorplan): DoorInfo[] {
  const out: DoorInfo[] = [];
  for (const door of fp.doors) {
    let n: Pt | null = null;
    for (const room of fp.rooms) {
      const poly = room.polygon;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const l = dist(a, b);
        if (l < 0.3) continue;
        const u = norm(sub(b, a));
        const t = dot(sub(door, a), u);
        if (t < 0.05 || t > l - 0.05) continue;
        if (distPointSeg(door, a, b) > 0.2) continue;
        n = { x: -u.z, z: u.x };
        break;
      }
      if (n) break;
    }
    if (!n) continue;
    const pa = add(door, n, 0.3);
    const pb = add(door, n, -0.3);
    const roomsA = fp.rooms.filter((r) => pointInPolygon(pa, r.polygon));
    const roomsB = fp.rooms.filter((r) => pointInPolygon(pb, r.polygon));
    out.push({ door, n, roomsA, roomsB, exterior: roomsA.length === 0 || roomsB.length === 0 });
  }
  return out;
}

/** 门朝某一侧房间的内法线 */
function inwardNormal(info: DoorInfo, room: Room): Pt | null {
  if (info.roomsA.some((r) => r.id === room.id) && !info.roomsB.some((r) => r.id === room.id)) return info.n;
  if (info.roomsB.some((r) => r.id === room.id) && !info.roomsA.some((r) => r.id === room.id)) return { x: -info.n.x, z: -info.n.z };
  return null;
}

type EntryInfo = { info: DoorInfo; dir: Pt; room: Room; inferred: boolean };

/** 入户门：优先外墙上唯一朝内的门；户型未标注时按「入户紧邻餐厨」确定性推断（连通客厅/走廊与厨房的门） */
function findEntry(fp: Floorplan, infos: DoorInfo[]): EntryInfo | null {
  const exterior = infos.filter((i) => i.exterior && (i.roomsA.length || i.roomsB.length));
  if (exterior.length) {
    // 多扇外门时取最宽（相邻门点合并的推拉门除外：优先单扇、靠客厅/玄关者）
    const scored = exterior
      .map((i) => {
        const rooms = i.roomsA.length ? i.roomsA : i.roomsB;
        const dir = i.roomsA.length ? i.n : { x: -i.n.x, z: -i.n.z };
        const room = rooms[0];
        const balcony = rooms.some((r) => r.kind === "balcony" || r.kind === "terrace" || r.kind === "courtyard");
        const neighbors = fp.doors.filter((d) => d.id !== i.door.id && dist(d, i.door) < 1.0).length;
        return { info: i, dir, room, score: (balcony ? 10 : 0) + neighbors * 4 + (room.kind === "living" ? -1 : 0) };
      })
      .sort((a, b) => a.score - b.score);
    const best = scored[0];
    return { info: best.info, dir: best.dir, room: best.room, inferred: false };
  }
  // 推断：客厅/走廊 ↔ 厨房 的门（大陆户型入户常紧邻餐厨），取离厨房中心最近者
  const candidates = infos.filter((i) => {
    const kinds = [...i.roomsA, ...i.roomsB].map((r) => r.kind);
    return kinds.includes("kitchen") && (kinds.includes("living") || kinds.includes("other") || kinds.includes("genkan"));
  });
  if (!candidates.length) return null;
  const living = fp.rooms.find((r) => r.kind === "living");
  for (const i of candidates) {
    const target = i.roomsA.find((r) => r.kind !== "kitchen") ?? i.roomsB.find((r) => r.kind !== "kitchen");
    if (!target) continue;
    const dir = inwardNormal(i, target);
    if (dir) return { info: i, dir, room: target.kind === "living" ? target : living ?? target, inferred: true };
  }
  return null;
}

type RayHit = {
  t: number;
  kind: "wall" | "window" | "gap" | "furniture";
  point: Pt;
  window?: WindowSpec;
  gapRooms?: Room[];
  gapDoor?: Door;
  placement?: Placement;
};

function castRay(fp: Floorplan, origin: Pt, dir: Pt, tall: Placement[], infos: DoorInfo[], maxT = 14): RayHit | null {
  const hits: RayHit[] = [];
  for (const w of wallSegments(fp)) {
    const t = raySeg(origin, dir, w.a, w.b);
    if (t !== null && t < maxT) hits.push({ t, kind: "wall", point: add(origin, dir, t) });
  }
  for (const room of fp.rooms) {
    const win = windowFor(room, fp);
    if (!win) continue;
    const t = raySeg(origin, dir, win.a, win.b);
    if (t !== null && t < maxT) hits.push({ t, kind: "window", point: add(origin, dir, t), window: win });
  }
  // 门洞：墙段已切掉门洞，射线穿过时按洞两侧房间分类
  const gaps = doorGapSegs(fp);
  for (const g of gaps) {
    const t = raySeg(origin, dir, g.a, g.b);
    if (t === null || t >= maxT) continue;
    const mid = { x: (g.a.x + g.b.x) / 2, z: (g.a.z + g.b.z) / 2 };
    const info = infos.find((i) => dist(i.door, mid) < 0.75);
    hits.push({ t, kind: "gap", point: add(origin, dir, t), gapRooms: info ? [...info.roomsA, ...info.roomsB] : [], gapDoor: info?.door });
  }
  for (const p of tall) {
    const item = findItem(p.itemId);
    if (!item) continue;
    const t = rayObb(origin, dir, makeOrientedBox(p.x, p.z, item.w, item.d, p.rot));
    if (t !== null && t < maxT) hits.push({ t, kind: "furniture", point: add(origin, dir, t), placement: p });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.t - b.t);
  const first = hits[0];
  // 窗与外墙共线：同距离时窗优先
  if (first.kind === "wall") {
    const win = hits.find((h) => h.kind === "window" && h.t - first.t < 0.09);
    if (win) return win;
  }
  return first;
}

function doorGapSegs(fp: Floorplan): Seg[] {
  const out: Seg[] = [];
  const seen = new Set<string>();
  for (const r of fp.rooms) {
    const poly = r.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const key = [a, b].map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`).sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const segs = cutDoors(a, b, fp);
      // cutDoors 返回实体段；洞 = 相邻实体段之间的空隙
      for (let j = 0; j + 1 < segs.length; j++) {
        if (dist(segs[j].b, segs[j + 1].a) > 0.1) out.push({ a: segs[j].b, b: segs[j + 1].a });
      }
      if (segs.length === 1 && dist(segs[0].a, segs[0].b) < dist(a, b) - 0.1) {
        if (dist(segs[0].a, a) > 0.1) out.push({ a, b: segs[0].a });
        if (dist(segs[0].b, b) > 0.1) out.push({ a: segs[0].b, b });
      }
      if (!segs.length) out.push({ a, b });
    }
  }
  return out;
}

// ---------- 户型解析（纯客户端可用；如视扫描户型由调用方传 fpOverride） ----------
export function resolveFengshuiFloorplan(design: Design, fpOverride?: Floorplan): Floorplan | null {
  return fpOverride ?? design.importedFloorplan ?? PRESETS.find((p) => p.id === design.floorplanId) ?? findEstateFloorplan(design.floorplanId) ?? null;
}

// ---------- 主分析 ----------
export function analyzeFengshui(
  home: Pick<Home, "north"> | null | undefined,
  design: Design,
  levelIndex?: number,
  fpOverride?: Floorplan,
): FengshuiReport {
  const base = resolveFengshuiFloorplan(design, fpOverride);
  const lvl = levelIndex ?? design.levels?.activeLevelIndex ?? 0;
  const findings: FengshuiFinding[] = [];
  const northDeg = normNorth(design.north ?? home?.north) ?? 0;
  const hasBearing = (design.north ?? home?.north) !== undefined;

  if (!base || design.awaitingFloorplan) {
    return emptyReport(lvl, northDeg, hasBearing);
  }
  const fp = design.levels?.enabled ? resolveLevelFloorplan(base, design.levels, lvl) : base;
  const placements = filterPlacementsForLevel(design.placements, lvl);
  const cabinets = filterCabinetsForLevel(design.cabinets, lvl);
  const infos = doorInfos(fp);
  const entry = findEntry(fp, infos);
  const tall = placements.filter((p) => (findItem(p.itemId)?.h ?? 0) >= 1.2 && findItem(p.itemId)?.shape !== "rug");
  const solidWalls = wallSegments(fp);
  const windows = fp.rooms.map((r) => ({ room: r, win: windowFor(r, fp) })).filter((w): w is { room: Room; win: WindowSpec } => !!w.win);
  const living = fp.rooms.filter((r) => r.kind === "living").sort((a, b) => b.area - a.area)[0];

  const entryOrigin = entry ? add(entry.info.door, entry.dir, 0.06) : null;
  const entryHit = entry && entryOrigin ? castRay(fp, entryOrigin, entry.dir, tall, infos) : null;

  // ── 1. 入户穿堂煞 ──
  if (entry && entryHit) {
    const balconyGap = entryHit.kind === "gap" && entryHit.gapRooms?.some((r) => r.kind === "balcony" || r.kind === "terrace");
    const bigWindow = entryHit.kind === "window" && (entryHit.window?.width ?? 0) >= 1.2;
    if (balconyGap || bigWindow) {
      // 走廊宽度内（侧向 < 1.2m）已有屏风/高柜遮挡 → 视为已化解
      const screened = tall.some((p) => {
        const rel = sub(p, entry.info.door);
        const along = dot(rel, entry.dir);
        const lateral = Math.abs(rel.x * entry.dir.z - rel.z * entry.dir.x);
        return along > 0.3 && along < entryHit.t - 0.1 && lateral < 1.2;
      });
      if (!screened) {
        findings.push({
          id: `through_draft:${entry.info.door.id}`,
          ruleId: "through_draft",
          severity: "warning",
          roomId: entry.room.id,
          title: L("Entry sightline runs straight to the balcony/window", "入户穿堂 · 大门直对阳台采光面", "入戶穿堂 · 大門直對露台採光面", "玄関からバルコニーへ一直線の視線"),
          traditional: L(
            "Tradition calls this a “through-hall” layout: the entry qi flows straight out, so a screen or cabinet is used to let it settle.",
            "传统称之为「穿堂煞」：大门与阳台/大窗一线直通，讲究「藏风聚气」，宜在入户动线上设屏风或玄关柜缓冲。",
            "傳統稱之為「穿堂煞」：大門與露台/大窗一線直通，講究「藏風聚氣」，宜在入戶動線上設屏風或玄關櫃緩衝。",
            "伝統では「穿堂煞」と呼び、玄関の気がまっすぐ抜けるとされます。スクリーンや玄関収納で気を留めるのがならわしです。",
          ),
          scientific: L(
            "A straight entry-to-window corridor creates a strong cross-draft and exposes the whole living area the moment the door opens — a screen restores privacy and slows the airflow.",
            "大门到阳台/大窗无遮挡直通会形成穿堂强对流，冬季散热快、开门瞬间室内隐私完全暴露；设缓冲隔断可稳定气流并保护入户隐私。",
            "大門到露台/大窗無遮擋直通會形成穿堂強對流，冬季散熱快、開門瞬間室內私隱完全暴露；設緩衝隔斷可穩定氣流並保護入戶私隱。",
            "玄関から窓まで一直線だと強い通り風が生まれ、ドアを開けた瞬間に室内が丸見えになります。スクリーンで気流とプライバシーを確保できます。",
          ),
          overlay: { kind: "line", a: { x: entry.info.door.x, z: entry.info.door.z }, b: entryHit.point },
          action: { type: "place_entry_screen", label: ACTION_LABEL.place_entry_screen },
        });
      } else {
        findings.push(entryCalmFinding(entry, "screen"));
      }
    } else if (entryHit.kind === "wall" || entryHit.kind === "furniture") {
      findings.push(entryCalmFinding(entry, entryHit.kind === "furniture" ? "cabinet" : "wall"));
    }
  }

  // ── 2. 开门见厨 / 开门见卫 ──
  if (entry) {
    const wetRooms = [...entry.info.roomsA, ...entry.info.roomsB].filter((r) => r.kind === "kitchen" || r.kind === "bathroom");
    const entryIntoWet = wetRooms.length > 0 && !entry.inferred;
    const hitWetGap = entryHit?.kind === "gap" && entryHit.gapRooms?.some((r) => r.kind === "kitchen" || r.kind === "bathroom");
    if (entryIntoWet || hitWetGap) {
      const wet = entryIntoWet ? wetRooms[0] : entryHit!.gapRooms!.find((r) => r.kind === "kitchen" || r.kind === "bathroom")!;
      const isBath = wet.kind === "bathroom";
      findings.push({
        id: `entry_faces_kitchen_bath:${wet.id}`,
        ruleId: "entry_faces_kitchen_bath",
        severity: "warning",
        roomId: wet.id,
        title: isBath
          ? L("Entry door faces the bathroom", "开门见卫", "開門見廁", "玄関から浴室が直視")
          : L("Entry door faces the kitchen", "开门见厨", "開門見廚", "玄関からキッチンが直視"),
        traditional: L(
          isBath ? "Tradition prefers the bathroom not to be the first thing seen from the entry — a soft visual buffer is customary." : "Tradition prefers the stove not to be seen straight from the entry — an entry buffer keeps the layout composed.",
          isBath ? "传统讲究「开门不见厕」：入户第一眼不宜正对卫生间门，宜以隔断或门帘作视觉缓冲。" : "传统讲究「开门不见灶」：入户直视厨房灶台宜有玄关缓冲，格局更从容。",
          isBath ? "傳統講究「開門不見廁」：入戶第一眼不宜正對廁所門，宜以隔斷或門簾作視覺緩衝。" : "傳統講究「開門不見灶」：入戶直視廚房灶台宜有玄關緩衝，格局更從容。",
          isBath ? "伝統では玄関から浴室が最初に見える配置は避け、目隠しを設けるのがならわしです。" : "伝統では玄関からコンロが直視される配置は避け、玄関に緩衝を設けます。",
        ),
        scientific: L(
          isBath ? "Seeing the bathroom from the entry exposes a private zone to guests and carries odour/humidity toward the living area; a buffer improves privacy and zoning." : "Cooking fumes and clutter travel straight to the entry; a buffer keeps grease out of the living zone and improves first-impression privacy.",
          isBath ? "入户正对卫生间会把私密区暴露给访客，湿气异味也易飘向客厅；缓冲隔断改善隐私与动静分区。" : "厨房油烟与操作台杂物直冲入户，缓冲隔断可阻油烟入厅并改善入户第一印象与隐私。",
          isBath ? "入戶正對廁所會把私密區暴露給訪客，濕氣異味也易飄向客廳；緩衝隔斷改善私隱與動靜分區。" : "廚房油煙與操作台雜物直衝入戶，緩衝隔斷可阻油煙入廳並改善入戶第一印象與私隱。",
          isBath ? "玄関から浴室が見えるとプライバシーが損なわれ、湿気やにおいがリビングへ流れやすくなります。" : "玄関からキッチンが直視されると油煙がリビングへ流れやすく、第一印象も損なわれます。緩衝が有効です。",
        ),
        overlay: { kind: "line", a: { x: entry.info.door.x, z: entry.info.door.z }, b: entryHit && hitWetGap ? entryHit.point : wetCenter(wet) },
        action: { type: "place_entry_screen", label: ACTION_LABEL.place_entry_screen },
      });
    }
  }

  // ── 3. 厨卫门对冲 ──
  const kitchenDoors = infos.filter((i) => [...i.roomsA, ...i.roomsB].some((r) => r.kind === "kitchen"));
  const bathDoors = infos.filter((i) => [...i.roomsA, ...i.roomsB].some((r) => r.kind === "bathroom"));
  for (const kd of kitchenDoors) {
    const kRoom = [...kd.roomsA, ...kd.roomsB].find((r) => r.kind === "kitchen")!;
    const n1 = kd.roomsA.some((r) => r.id === kRoom.id) ? { x: -kd.n.x, z: -kd.n.z } : kd.n;
    for (const bd of bathDoors) {
      const bRoom = [...bd.roomsA, ...bd.roomsB].find((r) => r.kind === "bathroom")!;
      const n2 = bd.roomsA.some((r) => r.id === bRoom.id) ? { x: -bd.n.x, z: -bd.n.z } : bd.n;
      const v = sub(bd.door, kd.door);
      const d = len(v);
      if (d < 0.4 || d > 4.5) continue;
      const u = norm(v);
      if (dot(n1, u) < 0.8 || dot(n2, { x: -u.x, z: -u.z }) < 0.8) continue;
      const hit = castRay(fp, add(kd.door, u, 0.06), u, [], infos, d + 0.5);
      if (!hit || hit.kind !== "gap" || hit.t > d + 0.3) continue;
      findings.push({
        id: `kitchen_bath_door_clash:${kd.door.id}-${bd.door.id}`,
        ruleId: "kitchen_bath_door_clash",
        severity: "advisory",
        roomId: bRoom.id,
        title: L("Kitchen and bathroom doors face each other", "厨卫门对冲", "廚廁門對沖", "キッチンと浴室のドアが向かい合う"),
        traditional: L(
          "Tradition treats facing kitchen (fire) and bathroom (water) doors as clashing elements; a concealed door or curtain softens the relationship.",
          "传统认为厨（火）卫（水）两门相对为「水火相冲」，宜以隐形门、常闭门或门帘过渡化解。",
          "傳統認為廚（火）廁（水）兩門相對為「水火相沖」，宜以隱形門、常閉門或門簾過渡化解。",
          "伝統ではキッチン（火）と浴室（水）のドアが向かい合う配置を避け、隠し戸やカーテンで和らげます。",
        ),
        scientific: L(
          "Facing doors let bathroom humidity and odour meet cooking airflow in one short hallway; keeping one door closed or concealed improves hygiene and visual calm.",
          "两门相对使卫生间湿气异味与厨房油烟在短走廊交汇，动线互相干扰；常闭门/隐形门/门帘可改善卫生与观感。",
          "兩門相對使廁所濕氣異味與廚房油煙在短走廊交匯，動線互相干擾；常閉門/隱形門/門簾可改善衛生與觀感。",
          "向かい合うドアは浴室の湿気とキッチンの油煙を短い廊下で交差させます。片方を常閉にするか隠し戸にすると衛生的です。",
        ),
        overlay: { kind: "line", a: { x: kd.door.x, z: kd.door.z }, b: { x: bd.door.x, z: bd.door.z } },
        advice: L(
          "Practical fix: fit a concealed (flush) bathroom door, keep it closed, or hang a half curtain as a visual transition.",
          "实用化解：卫生间做隐形门或保持常闭，也可挂半帘作视觉过渡，无需改动墙体。",
          "實用化解：廁所做隱形門或保持常閉，也可掛半簾作視覺過渡，無需改動牆體。",
          "実用策：浴室をフラッシュドアにする・常閉にする・ハーフカーテンで目隠しする、のいずれも壁工事なしで可能です。",
        ),
      });
    }
  }

  // ── 4. 厨房水火相冲（灶台 vs 水槽） ──
  const stoveSink = stoveSinkPoints(cabinets, fp);
  if (stoveSink) {
    const { sink, hob, d, opposing } = stoveSink;
    if (d < 0.65 || (opposing && d < 1.1)) {
      const kitchen = fp.rooms.find((r) => r.kind === "kitchen");
      findings.push({
        id: `stove_sink_clash:${kitchen?.id ?? "kitchen"}`,
        ruleId: "stove_sink_clash",
        severity: "warning",
        roomId: kitchen?.id,
        title: L("Cooktop and sink are too close", "厨房水火相冲 · 灶槽间距不足", "廚房水火相沖 · 灶槽間距不足", "コンロとシンクが近すぎる"),
        traditional: L(
          "Stove (fire) beside sink (water) is the classic “water-fire clash”; tradition keeps a prep buffer between them.",
          "灶台（火）紧贴水槽（水）为「水火相冲」，传统布局讲究两者之间留出备菜缓冲。",
          "灶台（火）緊貼水槽（水）為「水火相沖」，傳統布局講究兩者之間留出備菜緩衝。",
          "コンロ（火）とシンク（水）の隣接は「水火相冲」とされ、間に下ごしらえスペースを設けるのがならわしです。",
        ),
        scientific: L(
          `Only ${Math.round(d * 100)}cm between cooktop and sink: splashing water meets hot oil and there is no landing zone. Keep a ≥600mm prep buffer for safety and workflow.`,
          `灶台与水槽净距仅 ${Math.round(d * 100)}cm：水花易溅入热油、也无备菜落手区。建议保留 ≥600mm 备菜缓冲区，安全且顺手。`,
          `灶台與水槽淨距僅 ${Math.round(d * 100)}cm：水花易濺入熱油、也無備菜落手區。建議保留 ≥600mm 備菜緩衝區，安全且順手。`,
          `コンロとシンクの間隔が ${Math.round(d * 100)}cm しかなく、水はねが熱い油に入る危険があります。600mm 以上の調理バッファを確保しましょう。`,
        ),
        overlay: { kind: "line", a: sink, b: hob },
        advice: L(
          "Re-space the base cabinets so sink → prep zone (≥600mm) → cooktop forms the classic work triangle.",
          "调整地柜排布：水槽 → ≥600mm 备菜区 → 灶台，形成经典洗-切-炒动线。",
          "調整地櫃排布：水槽 → ≥600mm 備菜區 → 灶台，形成經典洗-切-炒動線。",
          "ベースキャビネットを再配置し、シンク→600mm以上の下ごしらえ→コンロの作業動線を作りましょう。",
        ),
      });
    }
  }

  // ── 5/6/7. 卧室：床头靠山 / 门冲床 / 镜电视对床 ──
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom");
  for (const room of bedrooms) {
    const beds = placements.filter((p) => p.roomId === room.id && findItem(p.itemId)?.shape === "bed" && !findItem(p.itemId)?.infant);
    const roomWin = windows.find((w) => w.room.id === room.id)?.win;
    for (const bed of beds) {
      const item = findItem(bed.itemId)!;
      const front = frontOf(bed.rot);
      const head = add(bed, front, -item.d / 2);
      const nearWindow = roomWin ? distPointSeg(head, roomWin.a, roomWin.b) < 0.35 : false;
      const wallGap = Math.min(...solidWalls.map((w) => distPointSeg(head, w.a, w.b)), Infinity);
      if (nearWindow || wallGap > 0.25) {
        findings.push({
          id: `bed_head_window_or_floating:${bed.uid}`,
          ruleId: "bed_head_window_or_floating",
          severity: "warning",
          roomId: room.id,
          title: nearWindow
            ? L("Headboard sits under a window", "床头靠窗", "床頭靠窗", "ベッドの頭側が窓の下")
            : L("Headboard has no solid backing", "床头无靠", "床頭無靠", "ベッドの頭側に壁がない"),
          traditional: L(
            "Tradition asks the headboard to rest on a solid wall — “有靠山” — and not under a window where qi is unsettled.",
            nearWindow ? "传统讲究床头宜靠实墙「有靠山」，靠窗则气场不宁，宜调整床位。" : "传统讲究床头宜靠实墙「有靠山」，床头悬空不靠墙则睡卧不安，宜调整床位。",
            nearWindow ? "傳統講究床頭宜靠實牆「有靠山」，靠窗則氣場不寧，宜調整床位。" : "傳統講究床頭宜靠實牆「有靠山」，床頭懸空不靠牆則睡臥不安，宜調整床位。",
            nearWindow ? "伝統ではベッドの頭側を実壁につけるのがならわしで、窓下は気が落ち着かないとされます。" : "伝統ではベッドの頭側を実壁につけ「靠山」とします。壁から離れると落ち着かないとされます。",
          ),
          scientific: L(
            nearWindow ? "A headboard under a window means drafts, street light and noise right at the sleeper's head, reducing perceived sleep security." : "A floating headboard leaves the sleeper's head exposed to the room's circulation path, lowering perceived sleep security and making the bed drift.",
            nearWindow ? "床头靠窗：头部正对渗风、路灯与噪声源，睡眠安全感与保温性都下降。" : "床头悬空不靠墙：头部暴露在动线开敞侧，睡眠安全感下降，床体也易移位。",
            nearWindow ? "床頭靠窗：頭部正對滲風、街燈與噪聲源，睡眠安全感與保溫性都下降。" : "床頭懸空不靠牆：頭部暴露在動線開敞側，睡眠安全感下降，床體也易移位。",
            nearWindow ? "頭側が窓の下だと隙間風・光・騒音が頭元に集中し、睡眠の安心感が下がります。" : "頭側が壁から離れていると動線にさらされ、睡眠の安心感が低下します。",
          ),
          overlay: { kind: "point", a: head, radius: 0.45 },
          action: { type: "reposition_bed_solid_wall", label: ACTION_LABEL.reposition_bed_solid_wall, targetUid: bed.uid },
        });
      } else {
        findings.push({
          id: `bed_head_window_or_floating:${bed.uid}`,
          ruleId: "bed_head_window_or_floating",
          severity: "good",
          roomId: room.id,
          title: L("Headboard rests on a solid wall", "床头有实墙靠山", "床頭有實牆靠山", "ベッドの頭側は実壁に接する"),
          traditional: L("The headboard rests on a solid wall — the classic “backed by a mountain” arrangement.", "床头贴实墙，正合「床头有靠」的传统佳局。", "床頭貼實牆，正合「床頭有靠」的傳統佳局。", "頭側が実壁に接する、伝統的な「靠山」の良配置です。"),
          scientific: L("A solid-backed headboard keeps the head away from drafts and circulation, supporting stable, secure sleep.", "实墙靠山让头部远离渗风与动线干扰，睡眠安全感与稳定性更好。", "實牆靠山讓頭部遠離滲風與動線干擾，睡眠安全感與穩定性更好。", "実壁についた頭側は隙間風や動線から守られ、安定した睡眠を支えます。"),
          overlay: { kind: "point", a: head, radius: 0.35 },
        });
      }

      // 门冲床：卧室门内法线射线命中床体
      for (const info of infos) {
        if (![...info.roomsA, ...info.roomsB].some((r) => r.id === room.id)) continue;
        const dir = inwardNormal(info, room);
        if (!dir) continue;
        const origin = add(info.door, dir, 0.06);
        const wallHit = castRay(fp, origin, dir, [], infos, 6);
        const maxT = Math.min(wallHit?.t ?? 6, 6);
        const bedObb = makeOrientedBox(bed.x, bed.z, item.w, item.d, bed.rot);
        const tBed = rayObb(origin, dir, bedObb);
        // 门轴须穿过床体核心带（擦边不算冲床）：床心到射线的侧向距离 < 短边 35%
        const lateral = Math.abs((bed.x - origin.x) * dir.z - (bed.z - origin.z) * dir.x);
        if (tBed !== null && tBed < maxT - 0.05 && lateral < Math.min(item.w, item.d) * 0.35) {
          findings.push({
            id: `door_faces_bed:${info.door.id}-${bed.uid}`,
            ruleId: "door_faces_bed",
            severity: "warning",
            roomId: room.id,
            title: L("Bedroom door opens straight onto the bed", "卧门直冲床身", "房門直沖床身", "寝室ドアがベッドに直進"),
            traditional: L("Tradition avoids the door's line running straight into the bed (“门冲床”); shifting the bed off the door axis restores calm.", "传统讲究「门不冲床」：卧门开启方向不宜直对床身，宜将床移出门轴直线。", "傳統講究「門不沖床」：房門開啟方向不宜直對床身，宜將床移出門軸直線。", "伝統ではドアの延長線上にベッドを置く「門冲床」を避け、ベッドを軸線からずらします。"),
            scientific: L("A door aimed at the bed means light, noise and movement hit the sleeper directly at night; offsetting the bed protects the sleep zone.", "门轴直对床身：夜间开门的光线、噪声与走动直扰睡眠者，床侧移出轴线可保护睡眠区。", "門軸直對床身：夜間開門的光線、噪聲與走動直擾睡眠者，床側移出軸線可保護睡眠區。", "ドアがベッドを向くと夜間の光・音・動きが就寝者に直接届きます。ベッドを軸線からずらすと睡眠域を守れます。"),
            overlay: { kind: "line", a: { x: info.door.x, z: info.door.z }, b: { x: bed.x, z: bed.z } },
            action: { type: "reposition_bed_solid_wall", label: ACTION_LABEL.reposition_bed_solid_wall, targetUid: bed.uid },
          });
        }
      }

      // 镜/电视对床
      for (const p of placements) {
        if (p.roomId !== room.id || p.uid === bed.uid) continue;
        const it = findItem(p.itemId);
        if (!it || (it.category !== "tv_cabinet" && it.category !== "mirror")) continue;
        const toBed = sub(bed, p);
        const d = len(toBed);
        if (d < 0.5 || d > 3.5) continue;
        const f = frontOf(p.rot);
        if (dot(f, norm(toBed)) < 0.75) continue;
        const lateral = Math.abs(toBed.x * f.z - toBed.z * f.x);
        if (lateral > item.w / 2 + 0.25) continue;
        const isMirror = it.category === "mirror";
        findings.push({
          id: `mirror_or_tv_faces_bed:${p.uid}-${bed.uid}`,
          ruleId: "mirror_or_tv_faces_bed",
          severity: "advisory",
          roomId: room.id,
          title: isMirror ? L("Dressing mirror faces the bed", "穿衣镜正对床位", "穿衣鏡正對床位", "姿見がベッドに正対") : L("TV screen faces the bed", "电视正对床位", "電視正對床位", "テレビがベッドに正対"),
          traditional: L("Tradition keeps mirrors and screens from reflecting the sleeping bed, so the resting mind stays settled.", "传统讲究镜不照床、屏幕不映床，安睡之处宜静宜定。", "傳統講究鏡不照床、屏幕不映床，安睡之處宜靜宜定。", "伝統では鏡や画面がベッドを映さないようにし、眠る場所を静かに保ちます。"),
          scientific: L(isMirror ? "A mirror catching movement at night can startle a half-awake sleeper; angling it away removes the night-time reflection." : "A screen facing the bed invites late-night viewing and its standby glow disturbs melatonin; re-angling improves sleep hygiene.", isMirror ? "镜面夜视惊扰：半梦半醒时镜中晃动影像易惊醒，侧转镜面即可消除。" : "屏幕正对床位易诱发睡前刷剧与待机光污染，影响褪黑素分泌，侧转或移位更利睡眠。", isMirror ? "鏡面夜視驚擾：半夢半醒時鏡中晃動影像易驚醒，側轉鏡面即可消除。" : "屏幕正對床位易誘發睡前刷劇與待機光污染，影響褪黑素分泌，側轉或移位更利睡眠。", isMirror ? "夜間、鏡に映る動きが半覚醒の人を驚かせることがあります。鏡の角度を変えるだけで解消できます。" : "ベッド正対の画面は就寝前の視聴を誘い、待機光が睡眠を妨げます。角度変更が有効です。"),
          overlay: { kind: "line", a: { x: p.x, z: p.z }, b: { x: bed.x, z: bed.z } },
          advice: L("Move or angle the piece so its face no longer points at the pillow zone.", "将镜子/电视侧转或移位，正面不再指向枕头区即可。", "將鏡子/電視側轉或移位，正面不再指向枕頭區即可。", "鏡・テレビを横向きにするか移動し、枕元を向かないようにします。"),
        });
      }
    }
  }

  // ── 8. 客厅沙发靠山 ──
  if (living) {
    const sofas = placements
      .filter((p) => p.roomId === living.id && findItem(p.itemId)?.shape === "sofa")
      .sort((a, b) => {
        const ia = findItem(a.itemId)!;
        const ib = findItem(b.itemId)!;
        return ib.w * ib.d - ia.w * ia.d;
      });
    const sofa = sofas[0];
    if (sofa) {
      const item = findItem(sofa.itemId)!;
      const front = frontOf(sofa.rot);
      const back = add(sofa, front, -item.d / 2);
      const livingWin = windows.find((w) => w.room.id === living.id)?.win;
      const backToWindow = livingWin ? distPointSeg(back, livingWin.a, livingWin.b) < 0.35 : false;
      const wallGap = Math.min(...solidWalls.map((w) => distPointSeg(back, w.a, w.b)), Infinity);
      if (backToWindow || wallGap > 0.3) {
        findings.push({
          id: `sofa_no_backing:${sofa.uid}`,
          ruleId: "sofa_no_backing",
          severity: "warning",
          roomId: living.id,
          title: L("Main sofa has no solid backing", "客厅沙发无靠山", "客廳梳化無靠山", "メインソファの背後が開けている"),
          traditional: L("Tradition seats the main sofa against a solid wall — “backed by a mountain” — rather than floating or backed by a window.", "传统讲究主沙发宜背靠实墙「有靠山」，背后悬空或靠窗则气不聚，宜贴实墙重排。", "傳統講究主梳化宜背靠實牆「有靠山」，背後懸空或靠窗則氣不聚，宜貼實牆重排。", "伝統ではメインソファを実壁につけ「靠山」とし、背後を開けたり窓につけるのは避けます。"),
          scientific: L("A sofa backed by an aisle or window leaves sitters exposed to movement behind them; a solid backing (or a low console) restores comfort and defines the lounge zone.", "沙发背后是开敞动线或窗：就座者对背后走动缺乏安全感，会客区也不成形；背靠实墙或加矮柜界定客厅区更安定舒适。", "梳化背後是開敞動線或窗：就座者對背後走動缺乏安全感，會客區也不成形；背靠實牆或加矮櫃界定客廳區更安定舒適。", "背後が通路や窓のソファは座る人が背後の動きにさらされ落ち着きません。実壁づけかローコンソールで会客域を定義しましょう。"),
          overlay: { kind: "zone", a: add(back, front, -0.25), w: item.w, d: 0.5, rot: sofa.rot },
          action: { type: "align_sofa_solid_wall", label: ACTION_LABEL.align_sofa_solid_wall, targetUid: sofa.uid },
        });
      } else {
        findings.push({
          id: `sofa_no_backing:${sofa.uid}`,
          ruleId: "sofa_no_backing",
          severity: "good",
          roomId: living.id,
          title: L("Main sofa is backed by a solid wall", "客厅沙发背靠实墙", "客廳梳化背靠實牆", "メインソファは実壁に接する"),
          traditional: L("The main sofa rests against a solid wall — the settled, “backed” arrangement tradition favours.", "主沙发背靠实墙，正合「沙发有靠」的安定佳局。", "主梳化背靠實牆，正合「梳化有靠」的安定佳局。", "メインソファが実壁に接する、伝統が好む安定した配置です。"),
          scientific: L("A solid-backed sofa gives sitters a protected back and a clearly defined lounge zone.", "实墙靠山让就座者背后有安全感，会客区界定清晰。", "實牆靠山讓就座者背後有安全感，會客區界定清晰。", "実壁に背を預けられるソファは安心感があり、リビング域が明確になります。"),
          overlay: { kind: "point", a: back, radius: 0.35 },
        });
      }
    }
  }

  // ── 9. 入户明财位 ──
  let wealthCorner: FengshuiWealthCorner | undefined;
  if (living) {
    const corner = findWealthCorner(living, fp, entry, solidWalls, windows);
    if (corner) {
      const marker = corner.marker;
      const nearDoor = infos.some((i) => dist(i.door, marker) < 0.8);
      const blockers = placements.filter((p) => {
        const it = findItem(p.itemId);
        if (!it || it.shape === "rug" || it.category === "plant" || it.shape === "lamp") return false;
        if (p.roomId !== living.id) return false;
        return pointToObbDist(marker, makeOrientedBox(p.x, p.z, it.w, it.d, p.rot)) < 0.45;
      });
      const cabBlocked = cabinets.some((c) => {
        if (c.roomId && c.roomId !== living.id) return false;
        const obb = cabinetFloorObb(c);
        return obb ? pointToObbDist(marker, obb) < 0.45 : false;
      });
      const adorned = placements.some((p) => {
        const it = findItem(p.itemId);
        return !!it && (it.category === "plant" || it.shape === "lamp") && p.roomId === living.id && dist(p, marker) < 0.95;
      });
      const status: WealthCornerStatus = nearDoor || blockers.length > 0 || cabBlocked || !corner.solid ? "blocked" : adorned ? "adorned" : "empty";
      wealthCorner = { x: marker.x, z: marker.z, roomId: living.id, status };
      const sev: FengshuiSeverity = status === "adorned" ? "good" : "advisory";
      findings.push({
        id: `wealth_corner_spot:${living.id}`,
        ruleId: "wealth_corner_spot",
        severity: sev,
        roomId: living.id,
        title: L("Entry wealth corner (明财位)", "入户明财位", "入戶明財位", "玄関の明財位"),
        traditional: L(
          status === "adorned" ? "The diagonal corner from the entry is solid-backed and adorned with greenery/light — the classic bright wealth corner, well kept." : status === "blocked" ? "The bright wealth corner at the entry's diagonal is blocked or opened by a door/window; tradition keeps it clean, solid and gently adorned." : "The bright wealth corner sits at the entry's diagonal; tradition keeps it clean and adds living greenery or warm light.",
          status === "adorned" ? "入户斜对角的「明财位」背靠实墙、已有绿植暖光点缀，藏风聚气，是保持得很好的佳局。" : status === "blocked" ? "入户斜对角的「明财位」被家具占用或被门窗泄气，传统讲究此处宜净、宜实、宜有生机点缀。" : "入户斜对角即「明财位」，传统讲究此处宜干净、背靠实墙，点缀绿植或暖光更添生气。",
          status === "adorned" ? "入戶斜對角的「明財位」背靠實牆、已有綠植暖光點綴，藏風聚氣，是保持得很好的佳局。" : status === "blocked" ? "入戶斜對角的「明財位」被傢俬佔用或被門窗洩氣，傳統講究此處宜淨、宜實、宜有生機點綴。" : "入戶斜對角即「明財位」，傳統講究此處宜乾淨、背靠實牆，點綴綠植或暖光更添生氣。",
          status === "adorned" ? "玄関の対角にある「明財位」は実壁に背を預け、緑と暖光で整えられた良配置です。" : status === "blocked" ? "玄関の対角の「明財位」が家具や開口で塞がれています。清潔・実壁・適度な飾りがならわしです。" : "玄関の対角が「明財位」です。清潔に保ち、緑や暖色照明を添えると良いとされます。",
        ),
        scientific: L(
          "This quiet diagonal corner is the living room's visual anchor: a clean, solid-backed corner with a plant or warm lamp makes the space feel settled and cared-for.",
          "明财位是客厅视觉安定的锚点角落：干净、有实墙依靠、点缀绿植或暖光，能显著提升空间的秩序感与被照料感。",
          "明財位是客廳視覺安定的錨點角落：乾淨、有實牆依靠、點綴綠植或暖光，能顯著提升空間的秩序感與被照料感。",
          "この静かな対角コーナーはリビングの視覚的な錨です。清潔で実壁に接し、植物や暖色ランプがあると空間が整って見えます。",
        ),
        overlay: { kind: "point", a: marker, radius: 0.4 },
        ...(status !== "adorned" ? { action: { type: "enhance_wealth_corner" as const, label: ACTION_LABEL.enhance_wealth_corner } } : {}),
      });
    }
  }

  // ── 10. 楼梯直冲大门 ──
  if (entry && design.levels?.enabled) {
    const lvlObj = design.levels.levels.find((l) => l.levelIndex === lvl && l.stairSpec);
    if (lvlObj?.stairSpec) {
      const geo = computeStairGeometry(lvlObj.stairSpec);
      const poly = geo.footprintPolygon;
      const wallHit = castRay(fp, add(entry.info.door, entry.dir, 0.06), entry.dir, [], infos, 6);
      const maxT = Math.min(wallHit?.t ?? 6, 6);
      let hitT: number | null = null;
      for (let t = 0.1; t < maxT; t += 0.08) {
        if (pointInPolygon(add(entry.info.door, entry.dir, t), poly)) {
          hitT = t;
          break;
        }
      }
      if (hitT !== null) {
        findings.push({
          id: `stair_faces_entry:${lvlObj.stairSpec.id}`,
          ruleId: "stair_faces_entry",
          severity: "warning",
          title: L("Staircase runs straight at the entry door", "楼梯直冲大门", "樓梯直沖大門", "階段が玄関ドアに直進"),
          traditional: L("Tradition avoids a stair flight aimed straight at the entry, so arriving qi (and arriving guests) meet a buffer first.", "传统讲究楼梯不宜直冲大门，入户宜先见缓冲再上落，气流与动线都更从容。", "傳統講究樓梯不宜直沖大門，入戶宜先見緩衝再上落，氣流與動線都更從容。", "伝統では階段が玄関ドアに直進する配置を避け、まず緩衝を設けます。"),
          scientific: L("A stair landing aimed at the door creates a fall-risk sightline and lets warm air escape upstairs the moment the door opens; a screen buffers both.", "楼梯直对大门：开门即见踏步存在跌倒隐患，热空气也顺楼梯直泄上层；设屏风缓冲气流与视线更安全。", "樓梯直對大門：開門即見踏步存在跌倒隱患，熱空氣也順樓梯直洩上層；設屏風緩衝氣流與視線更安全。", "階段がドアに直進すると転倒リスクの視線が生まれ、暖気が上階へ逃げやすくなります。スクリーンで緩衝しましょう。"),
          overlay: { kind: "line", a: { x: entry.info.door.x, z: entry.info.door.z }, b: add(entry.info.door, entry.dir, hitT + 0.4) },
          action: { type: "place_entry_screen", label: ACTION_LABEL.place_entry_screen },
        });
      }
    }
  }

  // ── 11. 罗盘坐向与采光通风 ──
  const compass = computeCompass(living, windows, northDeg, hasBearing);
  findings.push(compass.finding);

  const counts = {
    warning: findings.filter((f) => f.severity === "warning").length,
    advisory: findings.filter((f) => f.severity === "advisory").length,
    good: findings.filter((f) => f.severity === "good").length,
  };
  const score = Math.max(8, Math.min(98, Math.round(70 + Math.min(counts.good * 5, 26) - counts.warning * 12 - counts.advisory * 6)));
  const grade: FengshuiGrade = score >= 85 ? "excellent" : score >= 70 ? "good" : score >= 55 ? "fair" : "needs_work";
  const gradeLabel = GRADE_LABEL[grade];
  const summary = L(
    `Score ${score}/100 · ${counts.warning} to remedy, ${counts.advisory} advisory, ${counts.good} strengths.`,
    `格局评分 ${score}/100 · ${counts.warning} 项建议化解、${counts.advisory} 项可优化、${counts.good} 项宜居加分。`,
    `格局評分 ${score}/100 · ${counts.warning} 項建議化解、${counts.advisory} 項可優化、${counts.good} 項宜居加分。`,
    `格局スコア ${score}/100 · 化解推奨 ${counts.warning} 件、助言 ${counts.advisory} 件、良配置 ${counts.good} 件。`,
  );
  // 排序：warning → advisory → good，同级按规则顺序
  const order: Record<FengshuiSeverity, number> = { warning: 0, advisory: 1, good: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || FENGSHUI_RULE_IDS.indexOf(a.ruleId) - FENGSHUI_RULE_IDS.indexOf(b.ruleId));

  return {
    score,
    grade,
    gradeLabel,
    compass: compass.compass,
    summary,
    disclaimer: FENGSHUI_DISCLAIMER,
    levelIndex: lvl,
    ...(entry ? { entry: { x: entry.info.door.x, z: entry.info.door.z, dirX: entry.dir.x, dirZ: entry.dir.z, inferred: entry.inferred } } : {}),
    ...(wealthCorner ? { wealthCorner } : {}),
    findings,
    counts,
  };
}

const GRADE_LABEL: Record<FengshuiGrade, I18n> = {
  excellent: L("Excellent harmony", "格局上佳", "格局上佳", "格局優良"),
  good: L("Well balanced", "格局平顺", "格局平順", "格局良好"),
  fair: L("A few adjustments", "小有冲碍", "小有沖礙", "やや調整推奨"),
  needs_work: L("Worth remedying", "建议化解", "建議化解", "化解推奨"),
};

function emptyReport(lvl: number, northDeg: number, hasBearing: boolean): FengshuiReport {
  return {
    score: 0,
    grade: "needs_work",
    gradeLabel: L("Awaiting floor plan", "待上传户型", "待上傳戶型", "間取り待ち"),
    compass: { northDeg, hasBearing, facingDeg: 0, sittingLabel: L("—", "—", "—", "—"), facingLabel: L("—", "—", "—", "—") },
    summary: L("Add a floor plan to run the spatial harmony analysis.", "上传户型后即可计算格局分析。", "上傳戶型後即可計算格局分析。", "間取りを追加すると格局分析を実行できます。"),
    disclaimer: FENGSHUI_DISCLAIMER,
    levelIndex: lvl,
    findings: [],
    counts: { warning: 0, advisory: 0, good: 0 },
  };
}

function entryCalmFinding(entry: EntryInfo, via: "wall" | "screen" | "cabinet"): FengshuiFinding {
  return {
    id: `through_draft:${entry.info.door.id}`,
    ruleId: "through_draft",
    severity: "good",
    roomId: entry.room.id,
    title: L("Entry is buffered — no through-draft", "入户藏风聚气 · 无穿堂直冲", "入戶藏風聚氣 · 無穿堂直沖", "玄関に緩衝あり・通り風なし"),
    traditional: L(
      via === "wall" ? "The entry sightline meets a wall before any window — qi settles, the classic calm-entry layout." : "A screen/cabinet buffers the entry sightline — the deliberate “hide the wind, gather the qi” arrangement.",
      via === "wall" ? "入户视线先遇实墙而不直通阳台大窗，正合「藏风聚气」的入户佳局。" : "入户动线已有屏风/高柜缓冲，正是「藏风聚气」的讲究布局。",
      via === "wall" ? "入戶視線先遇實牆而不直通露台大窗，正合「藏風聚氣」的入戶佳局。" : "入戶動線已有屏風/高櫃緩衝，正是「藏風聚氣」的講究布局。",
      via === "wall" ? "玄関の視線が窓の前に壁で止まる、気が落ち着く良配置です。" : "スクリーンや収納が玄関の視線を緩衝する、「蔵風聚気」の配置です。",
    ),
    scientific: L(
      "The entry view is buffered before reaching the glazing, so opening the door neither exposes the living area nor creates a straight cross-draft.",
      "入户视线在到达采光面前已被缓冲：开门不暴露客厅隐私，也不形成穿堂强对流。",
      "入戶視線在到達採光面前已被緩衝：開門不暴露客廳私隱，也不形成穿堂強對流。",
      "玄関の視線が窓の前に緩衝されるため、ドアを開けても室内が見通されず、通り風も生まれません。",
    ),
  };
}

function wetCenter(room: Room): Pt {
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

/** 定制柜中水槽/灶台 bay 的世界坐标（沿柜宽按 widthRatio 分摊） */
function stoveSinkPoints(cabs: CabinetSpec[], fp: Floorplan): { sink: Pt; hob: Pt; d: number; opposing: boolean } | null {
  const sinks: { p: Pt; rot: number }[] = [];
  const hobs: { p: Pt; rot: number }[] = [];
  for (const c of cabs) {
    if (c.kind !== "kitchen_base" || !c.worldPos) continue;
    if (c.roomId && !fp.rooms.some((r) => r.id === c.roomId && r.kind === "kitchen")) continue;
    const total = c.zones.reduce((s, z) => s + (z.widthRatio || 1), 0) || 1;
    const wM = c.widthMm / 1000;
    const rad = (c.worldPos.rot * Math.PI) / 180;
    let acc = 0;
    for (const z of c.zones) {
      const zw = (wM * (z.widthRatio || 1)) / total;
      const lx = -wM / 2 + acc + zw / 2;
      acc += zw;
      const label = (z.applianceLabel ?? "").toLowerCase();
      const p = { x: c.worldPos.x + lx * Math.cos(rad), z: c.worldPos.z - lx * Math.sin(rad) };
      if (label.includes("sink") || label.includes("水槽")) sinks.push({ p, rot: c.worldPos.rot });
      if (label.includes("hob") || label.includes("stove") || label.includes("灶")) hobs.push({ p, rot: c.worldPos.rot });
    }
  }
  let best: { sink: Pt; hob: Pt; d: number; opposing: boolean } | null = null;
  for (const s of sinks) {
    for (const h of hobs) {
      const d = dist(s.p, h.p);
      const opposing = Math.abs(((s.rot - h.rot + 540) % 360) - 180) < 20;
      if (!best || d < best.d) best = { sink: s.p, hob: h.p, d, opposing };
    }
  }
  return best;
}

/** 明财位：入户门斜对角、两边实墙的客厅角落（确定性评分取最优） */
function findWealthCorner(
  living: Room,
  fp: Floorplan,
  entry: EntryInfo | null,
  solidWalls: Seg[],
  windows: { room: Room; win: WindowSpec }[],
): { marker: Pt; solid: boolean } | null {
  const poly = living.polygon;
  const corners: { v: Pt; prev: Pt; next: Pt }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const v = poly[i];
    const next = poly[(i + 1) % poly.length];
    const u1 = norm(sub(v, prev));
    const u2 = norm(sub(next, v));
    if (Math.abs(u1.x * u2.z - u1.z * u2.x) > 0.34) corners.push({ v, prev, next }); // 转角 > ~20°
  }
  if (!corners.length) return null;
  const ref = entry ? { x: entry.info.door.x, z: entry.info.door.z } : wetCenter(fp.rooms.find((r) => r.kind === "kitchen") ?? living);
  const livingWin = windows.find((w) => w.room.id === living.id)?.win;
  let best: { marker: Pt; solid: boolean; score: number } | null = null;
  for (const c of corners) {
    const bis = norm(add(norm(sub(c.prev, c.v)), norm(sub(c.next, c.v))));
    const marker = add(c.v, bis, 0.42);
    if (!pointInPolygon(marker, poly)) continue;
    const doorNear = fp.doors.some((d) => distPointSeg(d, c.v, c.prev) < 0.8 && dist(d, c.v) < 1.0) || fp.doors.some((d) => distPointSeg(d, c.v, c.next) < 0.8 && dist(d, c.v) < 1.0);
    const winNear = livingWin ? distPointSeg(c.v, livingWin.a, livingWin.b) < 0.6 : false;
    const wallNear = solidWalls.some((w) => distPointSeg(c.v, w.a, w.b) < 0.05);
    const solid = !doorNear && !winNear && wallNear;
    const score = dist(c.v, ref) + (solid ? 2.5 : 0);
    if (!best || score > best.score) best = { marker, solid, score };
  }
  return best ? { marker: best.marker, solid: best.solid } : null;
}

const DIR8: I18n[] = [
  L("N", "北", "北", "北"),
  L("NE", "东北", "東北", "北東"),
  L("E", "东", "東", "東"),
  L("SE", "东南", "東南", "南東"),
  L("S", "南", "南", "南"),
  L("SW", "西南", "西南", "南西"),
  L("W", "西", "西", "西"),
  L("NW", "西北", "西北", "北西"),
];
const dir8 = (deg: number): I18n => DIR8[((Math.round(deg / 45) % 8) + 8) % 8];

function computeCompass(
  living: Room | undefined,
  windows: { room: Room; win: WindowSpec }[],
  northDeg: number,
  hasBearing: boolean,
): { compass: FengshuiCompass; finding: FengshuiFinding } {
  const livingWin = living ? windows.find((w) => w.room.id === living.id)?.win : undefined;
  // 朝向 = 客厅主窗外法线的罗盘方位；图上角度（上=0，顺时针）减去指北针偏角
  const outward = livingWin ? { x: -livingWin.inward.x, z: -livingWin.inward.z } : { x: 0, z: -1 };
  const planAngle = ((Math.atan2(outward.x, -outward.z) * 180) / Math.PI + 360) % 360;
  const facingDeg = ((planAngle - northDeg) % 360 + 360) % 360;
  const sittingDeg = (facingDeg + 180) % 360;
  const facingLabel = dir8(facingDeg);
  const sittingLabel = dir8(sittingDeg);
  const compass: FengshuiCompass = { northDeg, hasBearing, facingDeg, sittingLabel, facingLabel };
  const southish = facingDeg >= 112.5 && facingDeg <= 247.5;
  const crossVent = windows.some((a) => windows.some((b) => a.room.id !== b.room.id && dot({ x: -a.win.inward.x, z: -a.win.inward.z }, { x: -b.win.inward.x, z: -b.win.inward.z }) < -0.6));
  const good = southish || crossVent;
  const finding: FengshuiFinding = {
    id: "compass_orientation:main",
    ruleId: "compass_orientation",
    severity: good ? "good" : "advisory",
    roomId: living?.id,
    title: L(`Sitting ${sittingLabel.en} · facing ${facingLabel.en}`, `坐${sittingLabel["zh-Hans"]}朝${facingLabel["zh-Hans"]}`, `坐${sittingLabel["zh-Hant"]}朝${facingLabel["zh-Hant"]}`, `坐${sittingLabel.ja}・向${facingLabel.ja}`),
    traditional: L(
      `The compass reads “sitting ${sittingLabel.en}, facing ${facingLabel.en}” from the living room's main window${hasBearing ? "" : " (bearing not set — shown as plan-up = north)"}.`,
      `按客厅主窗与指北针推得「坐${sittingLabel["zh-Hans"]}朝${facingLabel["zh-Hans"]}」${hasBearing ? "" : "（未设置指北针，暂按图上为北）"}。`,
      `按客廳主窗與指北針推得「坐${sittingLabel["zh-Hant"]}朝${facingLabel["zh-Hant"]}」${hasBearing ? "" : "（未設置指北針，暫按圖上為北）"}。`,
      `リビングの主窓と方位盤から「坐${sittingLabel.ja}・向${facingLabel.ja}」と読めます${hasBearing ? "" : "（方位未設定・図の上を北として表示）"}。`,
    ),
    scientific: L(
      `${southish ? "South-facing main glazing gives generous winter daylight." : "The main glazing faces away from the sun path; compensate with warm layered lighting."}${crossVent ? " Openings on opposite sides enable cross-ventilation." : " Add an operable opening on the opposite side for cross-ventilation."}`,
      `${southish ? "主采光面朝南向，冬季日照充足。" : "主采光面背向太阳路径，建议以暖色分层照明补偿。"}${crossVent ? " 对侧开窗可形成穿堂自然通风（南北通透）。" : " 建议对侧设可开启扇形成对流通风。"}`,
      `${southish ? "主採光面朝南向，冬季日照充足。" : "主採光面背向太陽路徑，建議以暖色分層照明補償。"}${crossVent ? " 對側開窗可形成穿堂自然通風（南北通透）。" : " 建議對側設可開啟扇形成對流通風。"}`,
      `${southish ? "南向きの主開口で冬の採光が豊富です。" : "主開口が太陽路径に背を向けるため、暖色の重層照明で補いましょう。"}${crossVent ? " 対面の開口で通風が確保できます。" : " 対面に開閉可能な開口を設けると通風が生まれます。"}`,
    ),
  };
  return { compass, finding };
}

// ---------- 一键化解 ----------
const REMEDY_ITEMS: Record<FengshuiActionType, string> = {
  place_entry_screen: "SCR-ENTRY-OAK",
  reposition_bed_solid_wall: "",
  align_sofa_solid_wall: "",
  enhance_wealth_corner: "PLT-MONSTERA",
};

export function applyFengshuiRemedy(
  home: Pick<Home, "north"> | null | undefined,
  design: Design,
  findingIdOrRuleId: string,
  fpOverride?: Floorplan,
): FengshuiRemedyResult {
  const base = resolveFengshuiFloorplan(design, fpOverride);
  const before = analyzeFengshui(home, design, undefined, fpOverride);
  const fail = (message: I18n): FengshuiRemedyResult => ({ ok: false, design, message, beforeScore: before.score, afterScore: before.score, addedItemIds: [] });
  if (!base || design.awaitingFloorplan) {
    return fail(L("Add a floor plan first.", "请先上传户型。", "請先上傳戶型。", "先に間取りを追加してください。"));
  }
  const finding =
    before.findings.find((f) => f.id === findingIdOrRuleId && f.action) ??
    before.findings.find((f) => f.ruleId === findingIdOrRuleId && f.action);
  if (!finding?.action) {
    return fail(L("This finding has no one-click spatial remedy.", "该条目暂无一键空间化解。", "該條目暫無一鍵空間化解。", "この項目にワンクリック化解はありません。"));
  }
  const lvl = before.levelIndex;
  const fp = design.levels?.enabled ? resolveLevelFloorplan(base, design.levels, lvl) : base;
  const next: Design = { ...design, placements: design.placements.map((p) => ({ ...p })) };
  const opts: ValidateOptions = {
    ...(design.cabinets?.items?.length ? { cabinets: design.cabinets } : {}),
    ...(design.levels?.enabled ? { levels: design.levels, levelIndex: lvl } : {}),
  };
  const addedItemIds: string[] = [];
  let message: I18n;

  if (finding.action.type === "place_entry_screen") {
    const infos = doorInfos(fp);
    const entry = findEntry(fp, infos);
    if (!entry) return fail(L("No entry door could be located.", "未能定位入户门。", "未能定位入戶門。", "玄関ドアを特定できません。"));
    const uid = `fs-screen-${entry.info.door.id}`;
    if (next.placements.some((p) => p.uid === uid)) {
      return fail(L("An entry screen is already in place.", "玄关屏风已就位。", "玄關屏風已就位。", "玄関スクリーンは配置済みです。"));
    }
    const item = findItem(REMEDY_ITEMS.place_entry_screen)!;
    const rot = rotFromFront({ x: -entry.dir.x, z: -entry.dir.z });
    const perp = { x: -entry.dir.z, z: entry.dir.x };
    let placed: Placement | null = null;
    for (const t of [1.05, 1.4, 1.8, 2.2]) {
      for (const s of [0, 0.35, -0.35, 0.7, -0.7]) {
        const c = add(add(entry.info.door, entry.dir, t), perp, s);
        const room = fp.rooms.find((r) => r.kind !== "void" && r.kind !== "stairwell" && pointInPolygon(c, r.polygon));
        if (!room) continue;
        const cand: Placement = { uid, itemId: item.id, roomId: room.id, x: round2(c.x), z: round2(c.z), rot, ...(design.levels?.enabled ? { levelIndex: lvl } : {}) };
        if (validate(fp, next.placements, cand, opts).ok) {
          placed = cand;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed) return fail(L("No clear spot for a screen near the entry — try freeing the entry zone first.", "入户附近暂无可放屏风的空位，请先腾出入户区。", "入戶附近暫無可放屏風的空位，請先騰出入戶區。", "玄関近くにスクリーンの空きスペースがありません。先に玄関周りを整理してください。"));
    next.placements.push(placed);
    addedItemIds.push(item.id);
    message = L("Placed an oak-slat entry screen to buffer the entry sightline.", "已在入户动线放置橡木格栅屏风，缓冲视线与气流。", "已在入戶動線放置橡木格柵屏風，緩衝視線與氣流。", "オークスラットの玄関スクリーンを配置し、視線と気流を緩衝しました。");
  } else if (finding.action.type === "reposition_bed_solid_wall" || finding.action.type === "align_sofa_solid_wall") {
    const uid = finding.action.targetUid;
    const p = next.placements.find((q) => q.uid === uid);
    const item = p ? findItem(p.itemId) : undefined;
    const room = p ? fp.rooms.find((r) => r.id === p.roomId) : undefined;
    if (!p || !item || !room) return fail(L("The target piece is no longer in the plan.", "目标家具已不在方案中。", "目標傢俬已不在方案中。", "対象の家具がプランにありません。"));
    const cand = bestWallPlacement(fp, next.placements, p, item, room, opts, finding.action.type === "reposition_bed_solid_wall");
    if (!cand) return fail(L("No solid-wall spot fits this piece right now.", "暂无可贴实墙的空位。", "暫無可貼實牆的空位。", "実壁沿いに置ける空きスペースがありません。"));
    next.placements = next.placements.map((q) => (q.uid === uid ? cand : q));
    message = finding.action.type === "reposition_bed_solid_wall"
      ? L("Moved the bed so its headboard rests on a solid wall, clear of the door axis.", "已将床头贴实墙重排，并避开卧门直冲轴线。", "已將床頭貼實牆重排，並避開房門直沖軸線。", "ベッドの頭側を実壁につけ、ドアの軸線から外しました。")
      : L("Re-backed the sofa onto a solid wall.", "已将沙发背靠实墙重排。", "已將梳化背靠實牆重排。", "ソファを実壁沿いに再配置しました。");
  } else {
    // enhance_wealth_corner
    const wc = before.wealthCorner;
    if (!wc) return fail(L("No wealth corner located yet.", "尚未定位明财位。", "尚未定位明財位。", "明財位がまだ特定されていません。"));
    const room = fp.rooms.find((r) => r.id === wc.roomId);
    if (!room) return fail(L("The living room changed.", "客厅已变化。", "客廳已變化。", "リビングが変わりました。"));
    const uid = `fs-plant-${room.id}`;
    if (next.placements.some((q) => q.uid === uid)) {
      return fail(L("Greenery is already in place at the wealth corner.", "明财位绿植已就位。", "明財位綠植已就位。", "明財位の緑は配置済みです。"));
    }
    const item = findItem(REMEDY_ITEMS.enhance_wealth_corner)!;
    let placed: Placement | null = null;
    const dirs: Pt[] = [{ x: 0, z: 0 }, ...Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), z: Math.sin((i * Math.PI) / 4) }))];
    for (const r of [0, 0.3, 0.55, 0.8]) {
      for (const dv of dirs) {
        const c = { x: wc.x + dv.x * r, z: wc.z + dv.z * r };
        if (!pointInPolygon(c, room.polygon)) continue;
        const cand: Placement = { uid, itemId: item.id, roomId: room.id, x: round2(c.x), z: round2(c.z), rot: 0, ...(design.levels?.enabled ? { levelIndex: lvl } : {}) };
        if (validate(fp, next.placements, cand, opts).ok) {
          placed = cand;
          break;
        }
      }
      if (placed) break;
    }
    if (!placed) return fail(L("The corner is too crowded for greenery — clear it first.", "财位角落太拥挤，请先腾出空间。", "財位角落太擠迫，請先騰出空間。", "コーナーが混み合っています。先にスペースを空けてください。"));
    next.placements.push(placed);
    addedItemIds.push(item.id);
    // 再补一盏暖光落地灯（若财位附近尚无灯且有空位）
    const hasLamp = next.placements.some((q) => q.roomId === room.id && findItem(q.itemId)?.shape === "lamp" && findItem(q.itemId)?.category !== "plant" && dist(q, wc) < 1.2);
    if (!hasLamp) {
      const lamp = findItem("LMP-FLR-LINEN")!;
      const lampUid = `fs-lamp-${room.id}`;
      for (const dv of dirs.slice(1)) {
        const c = { x: placed.x + dv.x * 0.65, z: placed.z + dv.z * 0.65 };
        if (!pointInPolygon(c, room.polygon)) continue;
        const cand: Placement = { uid: lampUid, itemId: lamp.id, roomId: room.id, x: round2(c.x), z: round2(c.z), rot: 0, ...(design.levels?.enabled ? { levelIndex: lvl } : {}) };
        if (validate(fp, next.placements, cand, opts).ok) {
          next.placements.push(cand);
          addedItemIds.push(lamp.id);
          break;
        }
      }
    }
    message = L("Adorned the wealth corner with clean greenery and warm light.", "已为明财位点缀绿植与暖光，干净有生气。", "已為明財位點綴綠植與暖光，乾淨有生氣。", "明財位に緑と暖色照明を添え、清潔で生き生きとしたコーナーになりました。");
  }

  const after = analyzeFengshui(home, next, lvl, fpOverride);
  if (after.score < before.score) {
    return fail(L("That adjustment would lower the harmony score, so it was not applied.", "该调整会降低格局评分，未应用。", "該調整會降低格局評分，未應用。", "この調整はスコアを下げるため適用しませんでした。"));
  }
  const stillThere = after.findings.some((f) => f.id === finding.id && f.severity !== "good");
  return {
    ok: true,
    design: next,
    message,
    beforeScore: before.score,
    afterScore: after.score,
    ...(stillThere ? {} : { resolvedFindingId: finding.id }),
    addedItemIds,
  };
}

/** 贴实墙最优位：避开窗墙与门轴，确定性评分 */
function bestWallPlacement(
  fp: Floorplan,
  placements: Placement[],
  p: Placement,
  item: { w: number; d: number; id: string },
  room: Room,
  opts: ValidateOptions,
  isBed: boolean,
): Placement | null {
  const poly = room.polygon;
  const win = windowFor(room, fp);
  const infos = doorInfos(fp);
  const others = placements.filter((q) => q.uid !== p.uid);
  let best: { cand: Placement; score: number } | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const segs = cutDoors(a, b, fp);
    for (const seg of segs) {
      const l = dist(seg.a, seg.b);
      if (l < item.w + 0.08) continue;
      const u = norm(sub(seg.b, seg.a));
      let n = { x: -u.z, z: u.x };
      const mid = { x: (seg.a.x + seg.b.x) / 2, z: (seg.a.z + seg.b.z) / 2 };
      if (!pointInPolygon(add(mid, n, 0.1), poly)) n = { x: -n.x, z: -n.z };
      const rot = rotFromFront(n);
      const windowWall = win ? distPointSeg(mid, win.a, win.b) < l / 2 : false;
      for (let t = item.w / 2; t <= l - item.w / 2 + 1e-6; t += 0.12) {
        const tc = Math.min(t, l - item.w / 2);
        const c = add(add(seg.a, u, tc), n, item.d / 2 + 0.065);
        const cand: Placement = { ...p, x: round2(c.x), z: round2(c.z), rot };
        if (!validate(fp, others, cand, opts).ok) continue;
        let score = dist(c, p) * 0.25 + (windowWall ? 6 : 0);
        if (isBed) {
          // 门冲床惩罚：任一卧室门内法线射线命中新床位
          const obb = makeOrientedBox(cand.x, cand.z, item.w, item.d, rot);
          for (const info of infos) {
            if (![...info.roomsA, ...info.roomsB].some((r) => r.id === room.id)) continue;
            const dir = inwardNormal(info, room);
            if (!dir) continue;
            const origin = add(info.door, dir, 0.06);
            const wallHit = castRay(fp, origin, dir, [], infos, 6);
            const tBed = rayObb(origin, dir, obb);
            const lateral = Math.abs((cand.x - origin.x) * dir.z - (cand.z - origin.z) * dir.x);
            if (tBed !== null && tBed < (wallHit?.t ?? 6) - 0.05 && lateral < Math.min(item.w, item.d) * 0.35) score += 8;
          }
        }
        if (!best || score < best.score) best = { cand, score };
      }
    }
  }
  return best?.cand ?? null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;