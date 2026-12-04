// Deterministic 5GHz Physics & Whole-Home Networking Engine (Item #139):
// - Auto-places realistic nodes for 4 topologies: single_router, wired_mesh, ac_poe_ap, fttr
// - Wall-penetration 5GHz propagation: FSPL(5GHz) + structural concrete (-12 dB) + partition (-7.5 dB)
//   + doorway opening (-2 dB) + inter-floor reinforced concrete slab (-18 dB)
// - Evaluates a crisp room-clipped 2D spatial grid (dBm per cell, NaN outside interior room polygons),
//   per-room stats, orthogonal Cat6A / optical fiber backhaul runs from Weak-Current Box, and weak-box specs.
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { DEFAULT_CEILING_H, defaultWifiTopology } from "../electric/settings";
import { along, dist, doorsOf, project, toSegment, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import { resolveMepOrigins } from "./origins";
import type {
  ElectricSettings,
  Floorplan,
  I18n,
  ImportedFloorplan,
  Pt,
  Room,
  UtilityPoint,
  WallClue,
  WifiTopology,
} from "../types";

export type WifiNodeKind = "router" | "mesh" | "ceiling_ap" | "wall_ap" | "fttr_sub";
export type WifiBackhaulKind = "main" | "cat6a" | "fiber";
export type WifiGrade = "excellent" | "fair" | "dead";

export type WifiNode = {
  id: string;
  kind: WifiNodeKind;
  label: I18n;
  shortLabel: I18n;
  roomId: string;
  roomName: I18n;
  x: number;
  y: number;
  z: number;
  txDbm: number;
  backhaul: WifiBackhaulKind;
  levelIndex: number;
  /** Optional wall attachment metadata for flush 86-type wall APs / FTTR optical panels */
  wallIndex?: number;
  rotY?: number;
};

export type WifiBackhaulRun = {
  id: string;
  nodeId: string;
  kind: Exclude<WifiBackhaulKind, "main">;
  points: { x: number; y: number; z: number }[];
  lengthM: number;
};

export type WifiRoomStat = {
  roomId: string;
  roomName: I18n;
  kind: Room["kind"];
  center: Pt;
  avgDbm: number;
  minDbm: number;
  maxDbm: number;
  coveragePct: number;
  grade: WifiGrade;
  wallsCrossed: number;
  tip: I18n;
};

export type WifiHeatmapGrid = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  step: number;
  cols: number;
  rows: number;
  /** dBm per cell (row-major: row * cols + col); NaN outside interior room polygons */
  cells: number[];
};

export type WifiWeakBoxSpec = {
  boxSizeMm: string;
  powerOutlets: number;
  tvWallCat6aPorts: number;
  summary: I18n;
  tvWallTip: I18n;
  backhaulSpec: I18n;
};

export type WifiCoverageResult = {
  topology: WifiTopology;
  levelIndex: number;
  totalLevels: number;
  networkBox: { x: number; y: number; z: number; roomId: string };
  nodes: WifiNode[];
  backhaulRuns: WifiBackhaulRun[];
  totalBackhaulM: number;
  grid: WifiHeatmapGrid;
  roomStats: WifiRoomStat[];
  overallCoveragePct: number;
  deadRoomCount: number;
  fairRoomCount: number;
  avgDbm: number;
  weakBoxSpec: WifiWeakBoxSpec;
};

export type WifiWallSegment = {
  a: Pt;
  b: Pt;
  len: number;
  isStructural: boolean;
  isExterior: boolean;
  doorIntervals: [number, number][];
};

// ── 5GHz Physical Constants ───────────────────────────────────────────────────
export const WIFI_TX_DBM = 20; // +20 dBm (100 mW indoor 5GHz Wi-Fi 6/7 EIRP)
export const WIFI_INDOOR_CLUTTER_DB = 11.0; // Realistic indoor receiver antenna + furniture/body multipath clutter (1m ≈ -37 dBm)
export const WIFI_FSPL_1M_5GHZ_DB = 46.4; // 5GHz Free-Space Path Loss at 1m (46.4 + 20*log10(max(0.6, d)))
export const WIFI_CONCRETE_LOSS_DB = 12.0; // Concrete / load-bearing / SG HDB structural / wet-core wall
export const WIFI_PARTITION_LOSS_DB = 7.5; // Normal interior partition wall
export const WIFI_DOOR_LOSS_DB = 2.0; // Open / wood doorway opening
export const WIFI_SLAB_LOSS_DB = 18.0; // Inter-floor reinforced concrete slab per floor

export const WIFI_GOOD_THRESHOLD_DBM = -62; // Emerald: -35 .. -62 dBm
export const WIFI_FAST_COVERAGE_DBM = -68; // 5GHz fast-coverage threshold for overallCoveragePct
export const WIFI_DEAD_THRESHOLD_DBM = -73; // Red dead zone: < -73 dBm

export const WIFI_TOPOLOGY_META: Record<
  WifiTopology,
  { title: I18n; badge: I18n; summary: I18n; backhaul: I18n }
> = {
  single_router: {
    title: tr("Single Router", "单主路由", "單主路由", "単体ルーター"),
    badge: tr("Baseline", "对比死角", "對比死角", "基準比較"),
    summary: tr(
      "1 main Wi-Fi 6/7 router near living / weak-current box. Exposes real 5GHz wall dead zones.",
      "客厅/弱电箱单台主路由，直观暴露承重墙后与远端卧室/卫生间 5GHz 真实死角。",
      "客廳/弱電箱單台主路由，直觀暴露承重牆後與遠端睡房 5GHz 真實死角。",
      "リビング単体ルーター配置。壁貫通による5GHz死角を可視化。",
    ),
    backhaul: tr("Main router only (1× Cat6A drop)", "单路由直连（客厅预留 1 路 Cat6A）", "單路由直連", "単体接続"),
  },
  wired_mesh: {
    title: tr("Wired Mesh", "全屋有线 Mesh", "全屋有線 Mesh", "有線バックホール Mesh"),
    badge: tr("Best Value", "性价比之选", "性價比之選", "高コスパ"),
    summary: tr(
      "Main router + 1–2 Cat6A wired-backhaul Mesh nodes in far bedrooms / opposite wing.",
      "主路由 + 远端卧室/走廊 1–2 台 Cat6A 有线回程 Mesh 子节点，高性价比稳定漫游。",
      "主路由 + 遠端睡房/走廊 1–2 台 Cat6A 有線回程 Mesh 節點，高性價比穩定漫遊。",
      "親機＋遠端室Cat6A有線バックホールMesh子機で高コスパ安定ローミング。",
    ),
    backhaul: tr("Cat6A shielded wired backhaul from Weak-Current Box", "弱电箱星型布放 Cat6A 超六类有线回程", "弱電箱星型布放 Cat6A 超六類有線回程", "弱電盤からCat6A有線バックホール配線"),
  },
  ac_poe_ap: {
    title: tr("AC + PoE AP", "AC + PoE 吸顶/面板 AP", "AC + PoE 吸頂/面板 AP", "AC + PoE 天井/壁面AP"),
    badge: tr("Invisible Pro", "隐形旗舰", "隱形旗艦", "隠蔽フラッグシップ"),
    summary: tr(
      "Concealed PoE AC router in weak-current box + ceiling PoE AP + slim 86 wall-plate APs (802.11k/v/r).",
      "弱电箱内藏 PoE AC 主机 + 客餐厅吸顶 AP + 卧室 86 面板 AP，隐形美观 + 802.11k/v/r 无缝漫游。",
      "弱電箱內藏 PoE AC 主機 + 客飯廳吸頂 AP + 睡房 86 面板 AP，隱形美觀無縫漫遊。",
      "弱電盤PoE AC＋天井AP＋86壁埋込APで意匠を損なわず802.11k/v/rシームレス接続。",
    ),
    backhaul: tr("Cat6A PoE+ star cabling (power + gigabit data over 1 cable)", "全屋 Cat6A PoE+ 单线供电与千兆回程（弱电箱星型汇聚）", "全屋 Cat6A PoE+ 單線供電回程", "Cat6A PoE+ 単線給電スター配線"),
  },
  fttr: {
    title: tr("FTTR All-Optical", "FTTR 全光组网", "FTTR 全光組網", "FTTR 全光ネットワーク"),
    badge: tr("Villa / Gigabit", "大平层/别墅", "大平層/別墅", "戸建・ギガ光"),
    summary: tr(
      "Optical main gateway + invisible fiber splitter to 1 optical sub-AP per major room (zero concrete/slab bottleneck).",
      "弱电箱主光猫 + 隐形光纤分光直达各主要起居/卧室，穿承重墙与多层楼板零速率衰减。",
      "弱電箱主光貓 + 隱形光纖分光直達各主要房間，跨樓層零速率衰減。",
      "主光ゲートウェイ＋透明光ファイバー各室分岐。コンクリート壁・複層階でも完全ギガ対応。",
    ),
    backhaul: tr("Invisible G.657B3 optical fiber + 1:4/1:8 splitter", "弱电箱隐形光纤（G.657B3）分光直达各房间从光猫", "弱電箱隱形光纖分光直達各房間", "透明光ファイバー（G.657B3）各室直結"),
  },
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

function segIntersectParams(a: Pt, b: Pt, c: Pt, d: Pt): { u: number; v: number } | null {
  const rX = b.x - a.x;
  const rZ = b.z - a.z;
  const sX = d.x - c.x;
  const sZ = d.z - c.z;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = c.x - a.x;
  const qpz = c.z - a.z;
  const u = (qpx * sZ - qpz * sX) / denom;
  const v = (qpx * rZ - qpz * rX) / denom;
  if (u > 1e-4 && u < 1 - 1e-4 && v >= -1e-4 && v <= 1 + 1e-4) {
    return { u, v: Math.max(0, Math.min(1, v)) };
  }
  return null;
}

function pointToSegDist(p: Pt, a: Pt, b: Pt): { s: number; off: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;
  const s = (p.x - a.x) * ux + (p.z - a.z) * uz;
  const clampedS = Math.max(0, Math.min(len, s));
  const px = a.x + ux * clampedS;
  const pz = a.z + uz * clampedS;
  return { s, off: Math.hypot(p.x - px, p.z - pz) };
}

function overlapsWallClue(a: Pt, b: Pt, clues: WallClue[]): boolean {
  if (!clues.length) return false;
  const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  for (const c of clues) {
    if (pointToSegDist(mid, c.a, c.b).off < 0.25) return true;
  }
  return false;
}

/** Extract deduplicated physical wall segments + doorway openings from Floorplan geometry. */
export function extractWifiWalls(
  fp: Floorplan,
  idx: WallIndex,
  shelterRoomId?: string,
): WifiWallSegment[] {
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter(
    (c) => c.reason === "label" || c.reason === "thick",
  );
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const walls: WifiWallSegment[] = [];

  const collectDoorIntervals = (a: Pt, b: Pt, len: number): [number, number][] => {
    const intervals: [number, number][] = [];
    for (const d of fp.doors) {
      const { s, off } = pointToSegDist(d, a, b);
      if (off <= 0.24 && s >= -0.35 && s <= len + 0.35) {
        intervals.push([Math.max(0, s - 0.45), Math.min(len, s + 0.45)]);
      }
    }
    return intervals;
  };

  // 1. Interior shared wall spans (each counted strictly once)
  const sharedIntervalsByWall = new Map<Wall, [number, number][]>();
  for (const sp of idx.shared) {
    const a = along(sp.a, sp.s0);
    const b = along(sp.a, sp.s1);
    const len = dist(a, b);
    if (len < 0.08) continue;

    const rA = roomById.get(sp.a.roomId);
    const rB = roomById.get(sp.b.roomId);
    const touchesShelter = sp.a.roomId === shelterRoomId || sp.b.roomId === shelterRoomId;
    const touchesWetCore =
      rA?.kind === "bathroom" ||
      rB?.kind === "bathroom" ||
      rA?.kind === "kitchen" ||
      rB?.kind === "kitchen";
    const touchesLivingBedroomSpine =
      len >= 3.0 &&
      ((rA?.kind === "living" && rB?.kind === "bedroom") ||
        (rB?.kind === "living" && rA?.kind === "bedroom") ||
        (rA?.kind === "living" && rB?.kind === "other") ||
        (rB?.kind === "living" && rA?.kind === "other"));

    const isStructural =
      touchesShelter ||
      touchesWetCore ||
      touchesLivingBedroomSpine ||
      overlapsWallClue(a, b, clues);

    walls.push({
      a,
      b,
      len,
      isStructural,
      isExterior: false,
      doorIntervals: collectDoorIntervals(a, b, len),
    });

    const listA = sharedIntervalsByWall.get(sp.a) ?? [];
    listA.push([sp.s0, sp.s1]);
    sharedIntervalsByWall.set(sp.a, listA);

    const p0 = project(sp.b, a).s;
    const p1 = project(sp.b, b).s;
    const listB = sharedIntervalsByWall.get(sp.b) ?? [];
    listB.push([Math.max(0, Math.min(p0, p1)), Math.min(sp.b.len, Math.max(p0, p1))]);
    sharedIntervalsByWall.set(sp.b, listB);
  }

  // 2. Remaining exterior wall spans (for L-shaped / courtyard floorplans where rays may cross exterior)
  for (const roomWalls of idx.byRoom.values()) {
    for (const w of roomWalls) {
      const covered = (sharedIntervalsByWall.get(w) ?? []).sort((x, y) => x[0] - y[0]);
      let cursor = 0;
      const gaps: [number, number][] = [];
      for (const [s0, s1] of covered) {
        if (s0 > cursor + 0.12) gaps.push([cursor, s0]);
        cursor = Math.max(cursor, s1);
      }
      if (w.len > cursor + 0.12) gaps.push([cursor, w.len]);

      for (const [g0, g1] of gaps) {
        const a = along(w, g0);
        const b = along(w, g1);
        const len = dist(a, b);
        if (len < 0.12) continue;
        walls.push({
          a,
          b,
          len,
          isStructural: true,
          isExterior: true,
          doorIntervals: collectDoorIntervals(a, b, len),
        });
      }
    }
  }

  return walls;
}

/** Physics-based 5GHz received power (dBm) from a single AP/router to target point. */
export function evaluateRaySignalDbm(
  src: Pt,
  dst: Pt,
  walls: WifiWallSegment[],
  opts?: { txDbm?: number; floorDelta?: number },
): { dbm: number; wallsCrossed: number; concreteCrossed: number; doorsCrossed: number } {
  const txDbm = opts?.txDbm ?? WIFI_TX_DBM;
  const floorDelta = Math.abs(opts?.floorDelta ?? 0);
  const d = Math.max(0.6, dist(src, dst));
  const fspl = WIFI_FSPL_1M_5GHZ_DB + 20 * Math.log10(d);

  let wallLoss = 0;
  let wallsCrossed = 0;
  let concreteCrossed = 0;
  let doorsCrossed = 0;

  for (const w of walls) {
    const hit = segIntersectParams(src, dst, w.a, w.b);
    if (!hit) continue;
    const hitS = hit.v * w.len;
    const throughDoor = w.doorIntervals.some(([s0, s1]) => hitS >= s0 && hitS <= s1);
    if (throughDoor) {
      wallLoss += WIFI_DOOR_LOSS_DB;
      doorsCrossed++;
    } else if (w.isStructural) {
      wallLoss += WIFI_CONCRETE_LOSS_DB;
      wallsCrossed++;
      concreteCrossed++;
    } else {
      wallLoss += WIFI_PARTITION_LOSS_DB;
      wallsCrossed++;
    }
  }

  const slabLoss = floorDelta * WIFI_SLAB_LOSS_DB;
  const dbm = Math.max(-100, Math.min(-28, txDbm - WIFI_INDOOR_CLUTTER_DB - fspl - wallLoss - slabLoss));
  return { dbm, wallsCrossed, concreteCrossed, doorsCrossed };
}

function clampInsideRoom(room: Room, pt: Pt): Pt {
  if (pointInPolygon(pt, room.polygon)) return { x: r3(pt.x), z: r3(pt.z) };
  const center = roomInterior(room.polygon);
  for (const t of [0.2, 0.4, 0.6, 0.8]) {
    const cand = { x: pt.x + (center.x - pt.x) * t, z: pt.z + (center.z - pt.z) * t };
    if (pointInPolygon(cand, room.polygon)) return { x: r3(cand.x), z: r3(cand.z) };
  }
  return { x: r3(center.x), z: r3(center.z) };
}

/** Find a clean wall-mounted spot inside a room away from doorways (for 86 wall-plate AP / FTTR sub-AP). */
function pickWallMountSpot(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  inset = 0.08,
  preferShared = true,
): { x: number; z: number; wallIndex?: number; rotY?: number } {
  const walls = idx.byRoom.get(room.id) ?? [];
  if (!walls.length) {
    const c = roomInterior(room.polygon);
    return { x: r3(c.x), z: r3(c.z) };
  }
  const doors = doorsOf(fp, idx, room.id);
  const ranked = [...walls].sort((a, b) => {
    if (preferShared) {
      const aInt = a.exterior < 0.5 ? 0 : 1;
      const bInt = b.exterior < 0.5 ? 0 : 1;
      if (aInt !== bInt) return aInt - bInt;
    }
    return b.len - a.len;
  });

  for (const w of ranked) {
    if (w.len < 0.7) continue;
    const wDoors = doors.filter((d) => d.wall === w);
    const mid = w.len * 0.5;
    const tries = [mid, w.len * 0.35, w.len * 0.65, w.len * 0.22, w.len * 0.78];
    for (const s of tries) {
      if (s < 0.28 || s > w.len - 0.28) continue;
      if (wDoors.some((d) => Math.abs(d.s - s) < 0.55)) continue;
      const base = along(w, s);
      const raw = { x: base.x + w.n.x * inset, z: base.z + w.n.z * inset };
      const pt = clampInsideRoom(room, raw);
      return {
        x: pt.x,
        z: pt.z,
        wallIndex: w.index,
        rotY: Math.atan2(w.n.x, w.n.z),
      };
    }
  }

  const fallbackWall = ranked[0];
  const base = along(fallbackWall, fallbackWall.len * 0.5);
  const pt = clampInsideRoom(room, { x: base.x + fallbackWall.n.x * inset, z: base.z + fallbackWall.n.z * inset });
  return {
    x: pt.x,
    z: pt.z,
    wallIndex: fallbackWall.index,
    rotY: Math.atan2(fallbackWall.n.x, fallbackWall.n.z),
  };
}

function buildBackhaulRun(
  node: WifiNode,
  netBox: { x: number; y: number; z: number },
  ceilingH: number,
  fp: Floorplan,
): WifiBackhaulRun {
  const bandY = r3(Math.max(1.75, Math.min(2.22, ceilingH - 0.26)));
  const midX = r3(
    Math.max(fp.bounds.minX + 0.15, Math.min(fp.bounds.maxX - 0.15, netBox.x)),
  );
  const midZ = r3(
    Math.max(fp.bounds.minZ + 0.15, Math.min(fp.bounds.maxZ - 0.15, node.z)),
  );
  const pts: { x: number; y: number; z: number }[] = [
    { x: r3(netBox.x), y: r3(netBox.y), z: r3(netBox.z) },
    { x: r3(netBox.x), y: bandY, z: r3(netBox.z) },
  ];
  // Orthogonal elbow along ceiling low-voltage band
  if (Math.hypot(midX - node.x, midZ - netBox.z) > 0.12) {
    pts.push({ x: midX, y: bandY, z: midZ });
  }
  pts.push({ x: r3(node.x), y: bandY, z: r3(node.z) });
  if (Math.abs(bandY - node.y) > 0.08) {
    pts.push({ x: r3(node.x), y: r3(node.y), z: r3(node.z) });
  }

  let lengthM = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    lengthM += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return {
    id: `bh-${node.id}`,
    nodeId: node.id,
    kind: node.backhaul === "fiber" ? "fiber" : "cat6a",
    points: pts,
    lengthM: r1(Math.max(1.2, lengthM)),
  };
}

function nodeShortLabel(kind: WifiNodeKind): I18n {
  switch (kind) {
    case "router":
      return tr("Main Router", "主路由", "主路由", "メインルーター");
    case "mesh":
      return tr("Mesh Node", "Mesh 节点", "Mesh 節點", "Mesh子機");
    case "ceiling_ap":
      return tr("Ceiling AP", "吸顶 AP", "吸頂 AP", "天井AP");
    case "wall_ap":
      return tr("86 Wall AP", "面板 AP", "面板 AP", "86壁面AP");
    case "fttr_sub":
      return tr("FTTR Sub-AP", "FTTR 从光猫", "FTTR 從光貓", "FTTR子機");
  }
}

function nodeLongLabel(kind: WifiNodeKind, roomName: I18n): I18n {
  const s = nodeShortLabel(kind);
  return tr(
    `${roomName.en} · ${s.en}`,
    `${roomName["zh-Hans"]} · ${s["zh-Hans"]}`,
    `${roomName["zh-Hant"]} · ${s["zh-Hant"]}`,
    `${roomName.ja}・${s.ja}`,
  );
}

/**
 * Compute deterministic 5GHz Wi-Fi coverage heatmap, auto-placed nodes,
 * orthogonal backhaul runs from weak-current box, per-room dBm stats & weak-box specs.
 */
export function computeWifiCoverage(
  fp: Floorplan,
  settings?: Partial<ElectricSettings> | null,
  levelIndex = 0,
  totalLevels = 1,
  utilityPoints?: UtilityPoint[],
): WifiCoverageResult {
  const ceilingH = settings?.ceilingH ?? DEFAULT_CEILING_H;
  const shelterRoomId = settings?.shelterRoomId;
  const topology: WifiTopology = settings?.wifiTopology ?? defaultWifiTopology(fp, totalLevels);
  const idx = wallIndex(fp);
  const walls = extractWifiWalls(fp, idx, shelterRoomId);

  // 1. Resolve weak-current box (NET box) position from MEP origins
  const origins = resolveMepOrigins(fp, utilityPoints, null, {
    shelterRoomId,
    activeLevelIndex: levelIndex,
  });
  const livingRoom =
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "living") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "dining") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind !== "bathroom" && r.kind !== "void") ??
    fp.rooms[0];

  const netRoom =
    (origins.network ? fp.rooms.find((r) => r.id === origins.network!.roomId) : undefined) ??
    livingRoom;
  const rawNet = origins.network
    ? { x: origins.network.x, z: origins.network.z }
    : netRoom
      ? roomInterior(netRoom.polygon)
      : { x: (fp.bounds.minX + fp.bounds.maxX) / 2, z: (fp.bounds.minZ + fp.bounds.maxZ) / 2 };
  const safeNetPt = netRoom ? clampInsideRoom(netRoom, rawNet) : rawNet;
  const networkBox = {
    x: r3(safeNetPt.x),
    y: 0.5,
    z: r3(safeNetPt.z),
    roomId: netRoom?.id ?? fp.rooms[0]?.id ?? "living",
  };

  // Helper to evaluate a point against a list of candidate nodes
  const evalBestAt = (pt: Pt, nodeList: WifiNode[]) => {
    if (!nodeList.length) return { dbm: -95, wallsCrossed: 0 };
    let bestDbm = -100;
    let bestWalls = 0;
    for (const n of nodeList) {
      const res = evaluateRaySignalDbm(
        { x: n.x, z: n.z },
        pt,
        walls,
        { txDbm: n.txDbm, floorDelta: Math.abs(levelIndex - n.levelIndex) },
      );
      if (res.dbm > bestDbm) {
        bestDbm = res.dbm;
        bestWalls = res.wallsCrossed;
      }
    }
    return { dbm: bestDbm, wallsCrossed: bestWalls };
  };

  // 2. Auto-place nodes per topology
  const nodes: WifiNode[] = [];
  const dryRooms = fp.rooms.filter(
    (r) =>
      r.id !== shelterRoomId &&
      r.kind !== "bathroom" &&
      r.kind !== "void" &&
      r.kind !== "courtyard" &&
      r.kind !== "garage",
  );
  const roomCenters = new Map(fp.rooms.map((r) => [r.id, roomInterior(r.polygon)]));

  // Pick realistic main router spot near networkBox / living TV wall
  const pickMainRouterSpot = (): { room: Room; x: number; z: number } => {
    const hostRoom = livingRoom ?? netRoom ?? fp.rooms[0];
    if (!hostRoom) return { room: fp.rooms[0], x: networkBox.x, z: networkBox.z };
    const hostWalls = idx.byRoom.get(hostRoom.id) ?? [];
    // If networkBox is inside hostRoom, pull slightly inward (0.28m) into the room so it's realistic and valid
    if (hostRoom.id === networkBox.roomId && hostWalls.length) {
      const closestWall = [...hostWalls].sort((a, b) => toSegment(a, networkBox) - toSegment(b, networkBox))[0];
      const pt = clampInsideRoom(hostRoom, {
        x: networkBox.x + closestWall.n.x * 0.28,
        z: networkBox.z + closestWall.n.z * 0.28,
      });
      return { room: hostRoom, x: pt.x, z: pt.z };
    }
    // Otherwise pick a living room wall nearest networkBox
    const spot = pickWallMountSpot(fp, idx, hostRoom, 0.28, false);
    return { room: hostRoom, x: spot.x, z: spot.z };
  };

  const makeNode = (
    id: string,
    kind: WifiNodeKind,
    room: Room,
    x: number,
    y: number,
    z: number,
    backhaul: WifiBackhaulKind,
    nodeLevel = levelIndex,
    wallMeta?: { wallIndex?: number; rotY?: number },
  ): WifiNode => {
    const safe = clampInsideRoom(room, { x, z });
    return {
      id,
      kind,
      label: nodeLongLabel(kind, room.name),
      shortLabel: nodeShortLabel(kind),
      roomId: room.id,
      roomName: room.name,
      x: safe.x,
      y: r3(y),
      z: safe.z,
      txDbm: WIFI_TX_DBM,
      backhaul,
      levelIndex: nodeLevel,
      wallIndex: wallMeta?.wallIndex,
      rotY: wallMeta?.rotY,
    };
  };

  if (fp.rooms.length > 0) {
    const mainSpot = pickMainRouterSpot();

    if (topology === "single_router") {
      // Single main router lives on ground floor (level 0); upper/lower floors suffer inter-floor slab attenuation!
      nodes.push(
        makeNode("wifi-main", "router", mainSpot.room, mainSpot.x, 0.78, mainSpot.z, "main", 0),
      );
    } else if (topology === "wired_mesh") {
      // Main Mesh router in living room center-ish / TV wall
      const livingCenter = livingRoom ? roomInterior(livingRoom.polygon) : { x: mainSpot.x, z: mainSpot.z };
      const primaryX = (mainSpot.x + livingCenter.x) / 2;
      const primaryZ = (mainSpot.z + livingCenter.z) / 2;
      nodes.push(
        makeNode(
          "wifi-main",
          "router",
          mainSpot.room,
          primaryX,
          0.78,
          primaryZ,
          levelIndex === 0 ? "main" : "cat6a",
          levelIndex,
        ),
      );

      // Greedily add 1–3 Cat6A wired-backhaul Mesh satellites in worst-covered dry zones
      const totalArea = fp.rooms.reduce((s, r) => s + r.area, 0);
      const maxSats = totalArea >= 130 ? 3 : 2;
      const usedRooms = new Set<string>([mainSpot.room.id]);
      const candidates = dryRooms.filter((r) => r.kind !== "balcony" && r.kind !== "kitchen");

      for (let iter = 0; iter < maxSats; iter++) {
        // Find worst-covered room overall (including bathrooms/bedrooms)
        const worstRooms = fp.rooms
          .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
          .map((r) => ({ room: r, sig: evalBestAt(roomCenters.get(r.id)!, nodes).dbm }))
          .sort((a, b) => a.sig - b.sig);
        if (!worstRooms.length || worstRooms[0].sig >= -64) break;

        // Pick best eligible dry room that improves coverage the most for all weak rooms
        const avail = candidates.filter((r) => !usedRooms.has(r.id));
        if (!avail.length) break;
        let bestCand = avail[0];
        let bestGain = -Infinity;
        for (const cand of avail) {
          const cPt = roomCenters.get(cand.id)!;
          let gain = 0;
          for (const wr of worstRooms) {
            if (wr.sig >= -64) continue;
            const after = evaluateRaySignalDbm(cPt, roomCenters.get(wr.room.id)!, walls, { txDbm: WIFI_TX_DBM }).dbm;
            if (after > wr.sig) {
              const weight = wr.room.kind === "bedroom" || wr.room.kind === "study" ? 1.5 : 1.0;
              gain += (Math.min(-50, after) - wr.sig) * weight;
            }
          }
          // Prefer bedroom / hallway / study over tiny rooms
          if (cand.kind === "bedroom" || cand.kind === "study" || cand.kind === "other") gain += 4;
          if (gain > bestGain) {
            bestGain = gain;
            bestCand = cand;
          }
        }
        usedRooms.add(bestCand.id);
        const spot = pickWallMountSpot(fp, idx, bestCand, 0.26, true);
        nodes.push(
          makeNode(`wifi-mesh-${iter + 1}`, "mesh", bestCand, spot.x, 0.78, spot.z, "cat6a", levelIndex),
        );
      }
    } else if (topology === "ac_poe_ap") {
      // Weak-current box houses concealed PoE AC router; ceiling PoE AP in living + slim 86 wall-plate APs in bedrooms/far wing
      const placedRooms = new Set<string>();
      if (livingRoom) {
        const lc = roomCenters.get(livingRoom.id)!;
        nodes.push(
          makeNode("wifi-ap-ceil-1", "ceiling_ap", livingRoom, lc.x, ceilingH - 0.04, lc.z, "cat6a", levelIndex),
        );
        placedRooms.add(livingRoom.id);
      }
      // If there's a distinct dining or central hallway far from living AP, check if a 2nd ceiling AP helps
      const hallRoom = dryRooms.find(
        (r) =>
          !placedRooms.has(r.id) &&
          (r.kind === "other" || r.kind === "dining") &&
          r.area >= 3.2 &&
          evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -58,
      );
      if (hallRoom) {
        const hc = roomCenters.get(hallRoom.id)!;
        nodes.push(
          makeNode("wifi-ap-ceil-2", "ceiling_ap", hallRoom, hc.x, ceilingH - 0.04, hc.z, "cat6a", levelIndex),
        );
        placedRooms.add(hallRoom.id);
      }

      // Slim 86 wall-plate PoE APs in enclosed bedrooms / study / far rooms that fall below -62 dBm
      const wallCandidates = dryRooms.filter(
        (r) => !placedRooms.has(r.id) && (r.kind === "bedroom" || r.kind === "study" || r.kind === "washitsu" || r.kind === "dining" || r.kind === "other"),
      );
      let wallIdx = 1;
      for (const r of wallCandidates) {
        const center = roomCenters.get(r.id)!;
        const cur = evalBestAt(center, nodes).dbm;
        if (cur < -60 || r.kind === "bedroom" || r.kind === "study") {
          // Place 86 wall-plate AP at h = 0.30m on an interior wall (preferring shared wall adjacent to wet/far zone)
          const spot = pickWallMountSpot(fp, idx, r, 0.08, true);
          nodes.push(
            makeNode(`wifi-ap-wall-${wallIdx++}`, "wall_ap", r, spot.x, 0.3, spot.z, "cat6a", levelIndex, {
              wallIndex: spot.wallIndex,
              rotY: spot.rotY,
            }),
          );
          placedRooms.add(r.id);
        }
      }

      // Safety sweep: if ANY room (including service yard/balcony) is still < -65 dBm, add 1 AP in nearest indoor room (never outdoors)
      const stillWeak = fp.rooms
        .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
        .filter((r) => evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -65);
      if (stillWeak.length > 0) {
        const extraHost = dryRooms
          .filter((r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace")
          .sort(
            (a, b) =>
              dist(roomCenters.get(a.id)!, roomCenters.get(stillWeak[0].id)!) -
              dist(roomCenters.get(b.id)!, roomCenters.get(stillWeak[0].id)!),
          )[0];
        if (extraHost) {
          const spot = pickWallMountSpot(fp, idx, extraHost, 0.08, true);
          nodes.push(
            makeNode(`wifi-ap-wall-${wallIdx++}`, "wall_ap", extraHost, spot.x, 0.3, spot.z, "cat6a", levelIndex, {
              wallIndex: spot.wallIndex,
              rotY: spot.rotY,
            }),
          );
          placedRooms.add(extraHost.id);
        }
      }
    } else {
      // FTTR: Optical main gateway at networkBox + invisible optical fiber sub-AP per major living/bedroom/study/hall zone
      const placedRooms = new Set<string>();
      if (livingRoom) {
        const lc = roomCenters.get(livingRoom.id)!;
        nodes.push(
          makeNode("wifi-fttr-living", "fttr_sub", livingRoom, lc.x, ceilingH - 0.04, lc.z, "fiber", levelIndex),
        );
        placedRooms.add(livingRoom.id);
      }
      let subIdx = 1;
      const majorRooms = dryRooms.filter(
        (r) =>
          !placedRooms.has(r.id) &&
          (r.kind === "bedroom" || r.kind === "study" || r.kind === "dining" || r.kind === "washitsu" || r.kind === "living"),
      );
      for (const r of majorRooms) {
        const spot = pickWallMountSpot(fp, idx, r, 0.08, true);
        nodes.push(
          makeNode(`wifi-fttr-sub-${subIdx++}`, "fttr_sub", r, spot.x, 0.3, spot.z, "fiber", levelIndex, {
            wallIndex: spot.wallIndex,
            rotY: spot.rotY,
          }),
        );
        placedRooms.add(r.id);
      }
      // Also cover any remaining weak room (including service yard/balcony) via nearest indoor room (never outdoors)
      const weakAfter = fp.rooms
        .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
        .filter((r) => evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -64);
      if (weakAfter.length > 0) {
        const host = dryRooms
          .filter((r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace")
          .sort(
            (a, b) =>
              dist(roomCenters.get(a.id)!, roomCenters.get(weakAfter[0].id)!) -
              dist(roomCenters.get(b.id)!, roomCenters.get(weakAfter[0].id)!),
          )[0];
        if (host) {
          const hc = roomCenters.get(host.id)!;
          nodes.push(
            makeNode(`wifi-fttr-sub-${subIdx++}`, "fttr_sub", host, hc.x, ceilingH - 0.04, hc.z, "fiber", levelIndex),
          );
          placedRooms.add(host.id);
        }
      }
    }
  }

  // 3. Build orthogonal backhaul cable runs from Weak-Current Box to every wired/fiber satellite node
  const backhaulRuns: WifiBackhaulRun[] = nodes
    .filter((n) => n.backhaul !== "main")
    .map((n) => buildBackhaulRun(n, networkBox, ceilingH, fp));
  const totalBackhaulM = r1(backhaulRuns.reduce((s, r) => s + r.lengthM, 0));

  // 4. Evaluate 2D spatial heatmap grid clipped cleanly to interior room polygons
  const { minX, maxX, minZ, maxZ } = fp.bounds;
  const spanW = Math.max(0.5, maxX - minX);
  const spanD = Math.max(0.5, maxZ - minZ);
  const step = Math.max(0.26, Math.min(0.35, Math.max(spanW, spanD) / 42));
  const cols = Math.max(4, Math.ceil(spanW / step));
  const rows = Math.max(4, Math.ceil(spanD / step));
  const cells: number[] = new Array(rows * cols).fill(Number.NaN);

  const roomSamples = new Map<string, { sum: number; min: number; max: number; count: number; fast: number; wallSum: number }>();
  for (const r of fp.rooms) {
    roomSamples.set(r.id, { sum: 0, min: Infinity, max: -Infinity, count: 0, fast: 0, wallSum: 0 });
  }

  let validCells = 0;
  let fastCells = 0;
  let totalDbmSum = 0;

  for (let row = 0; row < rows; row++) {
    const gz = minZ + (row + 0.5) * (spanD / rows);
    for (let col = 0; col < cols; col++) {
      const gx = minX + (col + 0.5) * (spanW / cols);
      const pt = { x: gx, z: gz };
      const room = fp.rooms.find((r) => pointInPolygon(pt, r.polygon));
      if (!room) continue;
      const res = evalBestAt(pt, nodes);
      const dbm = r1(res.dbm);
      cells[row * cols + col] = dbm;
      validCells++;
      totalDbmSum += dbm;
      if (dbm >= WIFI_FAST_COVERAGE_DBM) fastCells++;

      const bucket = roomSamples.get(room.id)!;
      bucket.sum += dbm;
      bucket.min = Math.min(bucket.min, dbm);
      bucket.max = Math.max(bucket.max, dbm);
      bucket.count++;
      bucket.wallSum += res.wallsCrossed;
      if (dbm >= WIFI_FAST_COVERAGE_DBM) bucket.fast++;
    }
  }

  // 5. Compute per-room statistics & actionable tips
  const roomStats: WifiRoomStat[] = fp.rooms
    .filter((r) => r.kind !== "void" && r.kind !== "courtyard")
    .map((r) => {
      const center = roomCenters.get(r.id)!;
      const b = roomSamples.get(r.id)!;
      let avgDbm: number;
      let minDbm: number;
      let maxDbm: number;
      let coveragePct: number;
      let wallsCrossed: number;

      if (b.count > 0) {
        avgDbm = Math.round(b.sum / b.count);
        minDbm = Math.round(b.min);
        maxDbm = Math.round(b.max);
        coveragePct = Math.round((b.fast / b.count) * 100);
        wallsCrossed = Math.round(b.wallSum / b.count);
      } else {
        const res = evalBestAt(center, nodes);
        avgDbm = Math.round(res.dbm);
        minDbm = avgDbm;
        maxDbm = avgDbm;
        coveragePct = avgDbm >= WIFI_FAST_COVERAGE_DBM ? 100 : 0;
        wallsCrossed = res.wallsCrossed;
      }

      const grade: WifiGrade =
        avgDbm >= WIFI_GOOD_THRESHOLD_DBM && coveragePct >= 75
          ? "excellent"
          : avgDbm >= WIFI_DEAD_THRESHOLD_DBM + 1 && coveragePct >= 40
            ? "fair"
            : "dead";

      const tip: I18n =
        grade === "dead"
          ? tr(
              `Severe 5GHz attenuation (${wallsCrossed} wall${wallsCrossed > 1 ? "s" : ""}). Upgrade to Wired Mesh or 86 Wall AP.`,
              `穿 ${Math.max(1, wallsCrossed)} 道墙衰减严重（5GHz 易断流），建议升级有线 Mesh 或 86 面板 AP。`,
              `穿 ${Math.max(1, wallsCrossed)} 道牆衰減嚴重（5GHz 易斷流），建議升級有線 Mesh 或 86 面板 AP。`,
              `壁 ${Math.max(1, wallsCrossed)} 枚貫通により5GHz減衰大。有線Meshまたは壁面APへの切替を推奨。`,
            )
          : grade === "fair"
            ? tr(
                "Edge 5GHz attenuation; video calls may drop to 2.4GHz in corners.",
                "边缘存在穿墙衰减，角落刷视频/会议偶发降速回落 2.4GHz。",
                "邊緣存在穿牆衰減，角落視訊會議偶發降速。",
                "コーナー部で5GHz減衰あり。会議や動画再生時に速度低下の可能性。",
              )
            : tr(
                "Full-bar gigabit 5GHz coverage with seamless roaming.",
                "5GHz 满格千兆高速覆盖，支持全屋无缝漫游。",
                "5GHz 滿格千兆高速覆蓋，支援全屋無縫漫遊。",
                "5GHzフルスピード通信・シームレスローミング対応。",
              );

      return {
        roomId: r.id,
        roomName: r.name,
        kind: r.kind,
        center,
        avgDbm,
        minDbm,
        maxDbm,
        coveragePct,
        grade,
        wallsCrossed,
        tip,
      };
    })
    // Show dead zones first so homeowners spot weak rooms immediately
    .sort((a, b) => a.avgDbm - b.avgDbm);

  const overallCoveragePct = validCells > 0 ? Math.round((fastCells / validCells) * 100) : 0;
  const deadRoomCount = roomStats.filter((r) => r.grade === "dead").length;
  const fairRoomCount = roomStats.filter((r) => r.grade === "fair").length;
  const avgDbm = validCells > 0 ? Math.round(totalDbmSum / validCells) : -80;

  // 6. Weak-current box & cabling reserve specs
  const isPro = topology === "ac_poe_ap" || topology === "fttr";
  const boxSizeMm = isPro ? "≥ 450×350×120mm" : "≥ 400×300×120mm";
  const powerOutlets = isPro ? 3 : 2;
  const weakBoxSpec: WifiWeakBoxSpec = {
    boxSizeMm,
    powerOutlets,
    tvWallCat6aPorts: 2,
    summary: isPro
      ? tr(
          `Weak-current box ${boxSizeMm} (${powerOutlets}× power outlets + ventilation slots for ONT & ${topology === "fttr" ? "FTTR optical gateway" : "PoE AC router"})`,
          `建议弱电箱尺寸 ${boxSizeMm}（含 ${powerOutlets} 位强电插座+散热孔，容纳光猫与${topology === "fttr" ? "FTTR 主光猫" : "PoE AC 路由"}）`,
          `建議弱電箱尺寸 ${boxSizeMm}（含 ${powerOutlets} 位強電插座+散熱孔）`,
          `弱電ボックス推奨寸法 ${boxSizeMm}（電源${powerOutlets}口＋放熱スリット付）`,
        )
      : tr(
          `Weak-current box ${boxSizeMm} (${powerOutlets}× power outlets + ventilation slots)`,
          `建议弱电箱尺寸 ≥ 400×300mm（含 ${powerOutlets} 位强电插座+散热孔）`,
          `建議弱電箱尺寸 ≥ 400×300mm（含 ${powerOutlets} 位強電插座+散熱孔）`,
          `弱電ボックス推奨寸法 ≥ 400×300mm（電源${powerOutlets}口＋放熱孔付）`,
        ),
    tvWallTip: tr(
      "Reserve dual Cat6A ports behind living TV wall (IPTV + router/Mesh backhaul)",
      "客厅电视墙建议预留双 Cat6A 网口（IPTV + 主路由/有线回程）",
      "客廳電視牆建議預留雙 Cat6A 網口（IPTV + 主路由/有線回程）",
      "リビングTV壁裏にCat6A LANを2系統先行配線（IPTV＋ルーター回線）",
    ),
    backhaulSpec: WIFI_TOPOLOGY_META[topology].backhaul,
  };

  return {
    topology,
    levelIndex,
    totalLevels,
    networkBox,
    nodes,
    backhaulRuns,
    totalBackhaulM,
    grid: {
      minX,
      maxX,
      minZ,
      maxZ,
      step: r3(step),
      cols,
      rows,
      cells,
    },
    roomStats,
    overallCoveragePct,
    deadRoomCount,
    fairRoomCount,
    avgDbm,
    weakBoxSpec,
  };
}
