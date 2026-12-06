// Deterministic 5GHz Physics & Whole-Home Networking Engine (Item #139):
// - Real home-renovation node placement rules:
//   * Weak-current box (wall_box): recessed into entrance/hallway/living solid wall near entry door (y = 0.45m)
//   * Main Router & Mesh nodes (furniture_top): on TV cabinet / sideboard / desk / nightstand top, or inset 0.22m along
//     longest unobstructed solid wall (y ≈ 0.55m) — NEVER floating in the center of a living room or bedroom!
//   * 86 Wall-Plate APs (wall_86): flush on solid room walls at y = 0.35m (<= 0.03m inset), avoiding doors, windows & wardrobes
//   * Ceiling APs (ceiling): the ONLY node allowed in living/dining/hallway central ceiling zone (y = ceilingH - 0.04m)
//   * FTTR optical sub-APs: follow TV cabinet / wall console or 86 wall-plate rules (never room center)
// - Orthogonal Manhattan wall-hugging backhaul routing (0 diagonal segments):
//   * Floor-wall craft (y = 0.04m along room perimeters) for TV stand / Mesh / 86 wall-plate APs
//   * Ceiling-edge craft (y = ceilingH - 0.06m along cornice then 90° to AP) for Ceiling APs
// - Wall-penetration 5GHz propagation: FSPL(5GHz) + structural concrete (-12 dB) + partition (-7.5 dB)
//   + doorway opening (-2 dB) + inter-floor reinforced concrete slab (-18 dB)
import { findItem } from "../catalog";
import { roomInterior, windowFor } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { DEFAULT_CEILING_H, defaultWifiTopology } from "../electric/settings";
import { along, dist, doorsOf, project, toSegment, wallAt, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import { resolveMepOrigins } from "./origins";
import { MEP_WALL_BOX_SPECS, isBoxContainedInSolidSpan } from "./wallSpans";
import type {
  CatalogItem,
  ElectricSettings,
  Floorplan,
  I18n,
  ImportedFloorplan,
  Placement,
  Pt,
  Room,
  UtilityPoint,
  WallClue,
  WifiTopology,
} from "../types";

export type WifiNodeKind = "router" | "mesh" | "ceiling_ap" | "wall_ap" | "fttr_sub";
export type WifiBackhaulKind = "main" | "cat6a" | "fiber";
export type WifiGrade = "excellent" | "fair" | "dead";
export type WifiMountType = "wall_box" | "furniture_top" | "wall_86" | "ceiling";
export type WifiWiringCraft = "floor_wall" | "ceiling_run" | "wall_box_direct";

export type WifiNode = {
  id: string;
  kind: WifiNodeKind;
  mountType: WifiMountType;
  mountLabel: I18n;
  wiringCraft: WifiWiringCraft;
  wiringLabel: I18n;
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
  /** Wall attachment metadata for flush 86-type wall APs, wall-side furniture & orthogonal routing */
  wallIndex?: number;
  rotY?: number;
  /** Point on the host wall plane aligned with this node (used for vertical wall-chase routing) */
  wallPoint?: Pt;
};

export type WifiBackhaulRun = {
  id: string;
  nodeId: string;
  kind: Exclude<WifiBackhaulKind, "main">;
  craft: WifiWiringCraft;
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

export type WifiNetworkBox = {
  x: number;
  y: number;
  z: number;
  roomId: string;
  roomName: I18n;
  mountType: "wall_box";
  mountLabel: I18n;
  wallIndex?: number;
  rotY?: number;
  wallPoint?: Pt;
};

export type WifiCoverageResult = {
  topology: WifiTopology;
  levelIndex: number;
  totalLevels: number;
  networkBox: WifiNetworkBox;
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

// Standard architectural mounting heights & wall offsets (metres)
export const WIFI_WEAK_BOX_Y = 0.45;
export const WIFI_WALL_86_Y = 0.35;
export const WIFI_FURNITURE_DEFAULT_Y = 0.55;
export const WIFI_FLOOR_RUN_Y = 0.04;
export const WIFI_WALL_FLUSH_INSET = 0.025; // <= 0.03m flush on solid wall
export const WIFI_WALL_CONSOLE_INSET = 0.22; // Wall-side console / cabinet depth

export const WIFI_TOPOLOGY_META: Record<
  WifiTopology,
  { title: I18n; badge: I18n; summary: I18n; backhaul: I18n }
> = {
  single_router: {
    title: tr("Single Router", "单主路由", "單主路由", "単体ルーター"),
    badge: tr("Baseline", "对比死角", "對比死角", "基準比較"),
    summary: tr(
      "1 main Wi-Fi 6/7 router on living TV console / solid wall. Exposes real 5GHz wall dead zones.",
      "客厅电视柜/靠墙台面单台主路由（弱电走地直连），直观暴露穿承重墙后远端卧室/卫生间 5GHz 真实死角。",
      "客廳電視櫃/靠牆檯面單台主路由，直觀暴露穿承重牆後遠端睡房 5GHz 真實死角。",
      "リビングTVボード上に単体ルーター配置。壁貫通による5GHz死角を可視化。",
    ),
    backhaul: tr("Main router uplink (orthogonal floor Cat6A to TV wall)", "弱电箱走地正交布放 1 路 Cat6A 至客厅电视墙主路由", "弱電箱走地正交布放 1 路 Cat6A 至客廳電視牆", "弱電盤からリビングTV壁へCat6A直交配線"),
  },
  wired_mesh: {
    title: tr("Wired Mesh", "全屋有线 Mesh", "全屋有線 Mesh", "有線バックホール Mesh"),
    badge: tr("Best Value", "性价比之选", "性價比之選", "高コスパ"),
    summary: tr(
      "TV console main router + 1–2 Cat6A wired-backhaul Mesh nodes on far bedroom desks / nightstands.",
      "客厅电视柜主路由 + 远端卧室书桌/床头柜 1–2 台 Cat6A 有线回程 Mesh 子节点，沿墙走地正交布线。",
      "客廳電視櫃主路由 + 遠端睡房書枱/床頭櫃 1–2 台 Cat6A 有線回程 Mesh 節點，沿牆走地正交布線。",
      "TVボード親機＋遠端室デスク・ナイトテーブルにCat6A有線Mesh子機を配置。",
    ),
    backhaul: tr("Orthogonal floor-wall Cat6A backhaul from Weak-Current Box", "弱电箱星型走地正交布放 Cat6A 超六类有线回程", "弱電箱星型走地正交布放 Cat6A 超六類有線回程", "弱電盤から床壁沿いCat6A有線バックホール直交配線"),
  },
  ac_poe_ap: {
    title: tr("AC + PoE AP", "AC + PoE 吸顶/面板 AP", "AC + PoE 吸頂/面板 AP", "AC + PoE 天井/壁面AP"),
    badge: tr("Invisible Pro", "隐形旗舰", "隱形旗艦", "隠蔽フラッグシップ"),
    summary: tr(
      "Concealed PoE AC router in weak-current box + ceiling PoE AP (overhead run) + flush 86 wall-plate APs at 0.35m (floor run).",
      "弱电箱内藏 PoE AC 主机 + 客餐厅吊顶吸顶 AP（沿墙走顶）+ 卧室 0.35m 贴墙 86 面板 AP（弱电走地避衣柜），隐形美观 + 802.11k/v/r 无缝漫游。",
      "弱電箱內藏 PoE AC 主機 + 客飯廳吊頂吸頂 AP + 睡房 0.35m 貼牆 86 面板 AP，隱形美觀無縫漫遊。",
      "弱電盤PoE AC＋天井AP（天井配管）＋寝室0.35m 86壁埋込AP（床壁配管）で意匠を損なわずシームレス接続。",
    ),
    backhaul: tr("Cat6A PoE+ star cabling: overhead run to ceiling AP + floor-wall run to 86 wall APs", "Cat6A PoE+ 分工艺星型布线：吸顶 AP 沿墙走顶 + 86 面板 AP 弱电走地爬墙", "Cat6A PoE+ 星型布線：吸頂走頂 + 86 面板走地", "Cat6A PoE+ スター配線（天井APは天井・86APは床壁直交）"),
  },
  fttr: {
    title: tr("FTTR All-Optical", "FTTR 全光组网", "FTTR 全光組網", "FTTR 全光ネットワーク"),
    badge: tr("Villa / Gigabit", "大平层/别墅", "大平層/別墅", "戸建・ギガ光"),
    summary: tr(
      "Optical main gateway in weak-current box + invisible fiber splitter to TV-console & 86 wall-plate optical sub-APs (zero room-center clutter).",
      "弱电箱主光猫 + 隐形光纤分光沿墙走地直达客厅电视柜及各卧室 86 光电复合面板从光猫，穿承重墙与多层楼板零速率衰减。",
      "弱電箱主光貓 + 隱形光纖分光沿牆直達客廳電視櫃及各睡房 86 光電面板從光貓，跨樓層零衰減。",
      "弱電盤主光ゲートウェイ＋透明光ファイバー各室TVボード・86壁面子機へ直交配線。",
    ),
    backhaul: tr("Invisible G.657B3 optical fiber + 1:4/1:8 splitter (orthogonal wall-perimeter routing)", "弱电箱隐形光纤（G.657B3）分光沿墙正交直达各房间从光猫", "弱電箱隱形光纖分光沿牆正交直達各房間", "透明光ファイバー（G.657B3）各室直交配線"),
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
  for (const t of [0.05, 0.12, 0.25, 0.45, 0.7]) {
    const cand = { x: pt.x + (center.x - pt.x) * t, z: pt.z + (center.z - pt.z) * t };
    if (pointInPolygon(cand, room.polygon)) return { x: r3(cand.x), z: r3(cand.z) };
  }
  return { x: r3(center.x), z: r3(center.z) };
}

// ── Furniture & Wall Opening Awareness ────────────────────────────────────────

type FurnitureInfo = {
  placement: Placement;
  item: CatalogItem;
  w: number;
  d: number;
  h: number;
  rad: number;
  fx: number;
  fz: number;
  rx: number;
  rz: number;
  back: Pt;
  wall?: Wall;
  wallS?: number;
};

type WallOpeningInterval = { s0: number; s1: number; kind: "door" | "window" | "wardrobe" | "bed" | "furniture" };

const isTvStandItem = (it: CatalogItem): boolean =>
  /tv_cabinet|tv_stand|tv_console|media/i.test(it.category) || /tv_cabinet|tv_stand|tv_console|media/i.test(it.id);

const isLivingSideboardItem = (it: CatalogItem): boolean =>
  it.h <= 1.25 &&
  (it.category === "shoe_cabinet" ||
    it.category === "altar_cabinet" ||
    (it.shape === "cabinet" && it.category !== "kitchen_counter" && it.category !== "bath_vanity"));

const isDeskItem = (it: CatalogItem): boolean =>
  it.category === "desk" || it.shape === "desk" || /desk/i.test(it.category);

const isNightstandItem = (it: CatalogItem): boolean =>
  it.category === "nightstand" || it.shape === "nightstand" || /nightstand|bedside/i.test(it.category);

const isWardrobeOrTallBlocker = (it: CatalogItem): boolean =>
  it.category === "wardrobe" ||
  it.shape === "wardrobe" ||
  it.category === "fridge" ||
  it.category === "kitchen_counter" ||
  it.category === "shower_enclosure" ||
  it.category === "toilet" ||
  it.category === "bath_vanity" ||
  (it.shape === "shelf" && it.h > 1.2);

const isBedItem = (it: CatalogItem): boolean =>
  it.category === "bed" || it.category === "bunk_bed" || it.category === "crib" || it.shape === "bed";

function analyzeFurniture(
  fp: Floorplan,
  idx: WallIndex,
  placements: Placement[] | undefined,
  lookup: ((id: string) => CatalogItem | undefined) | undefined,
  levelIndex: number,
  totalLevels: number,
): Map<string, FurnitureInfo[]> {
  const byRoom = new Map<string, FurnitureInfo[]>();
  if (!placements?.length) return byRoom;
  const resolveItem = lookup ?? findItem;

  for (const p of placements) {
    if (totalLevels > 1 && (p.levelIndex ?? 0) !== levelIndex) continue;
    const item = resolveItem(p.itemId);
    if (!item) continue;
    const w = p.customSize?.w ?? item.w;
    const d = p.customSize?.d ?? item.d;
    const h = p.customSize?.h ?? item.h;
    const rad = (p.rot * Math.PI) / 180;
    const fx = Math.sin(rad);
    const fz = Math.cos(rad);
    const rx = Math.cos(rad);
    const rz = -Math.sin(rad);
    const back = { x: p.x - (fx * d) / 2, z: p.z - (fz * d) / 2 };

    const walls = idx.byRoom.get(p.roomId) ?? [];
    let bestWall: Wall | undefined;
    let bestD = 0.45;
    for (const wall of walls) {
      const dd = toSegment(wall, back);
      if (dd < bestD) {
        bestD = dd;
        bestWall = wall;
      }
    }
    const wallS = bestWall ? Math.max(0, Math.min(bestWall.len, project(bestWall, p).s)) : undefined;
    const list = byRoom.get(p.roomId) ?? [];
    list.push({ placement: p, item, w, d, h, rad, fx, fz, rx, rz, back, wall: bestWall, wallS });
    byRoom.set(p.roomId, list);
  }
  return byRoom;
}

function collectWallBlockers(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  furnitures: FurnitureInfo[],
): Map<Wall, WallOpeningInterval[]> {
  const map = new Map<Wall, WallOpeningInterval[]>();
  const walls = idx.byRoom.get(room.id) ?? [];
  const push = (w: Wall, iv: WallOpeningInterval) => {
    const arr = map.get(w) ?? [];
    arr.push(iv);
    map.set(w, arr);
  };

  // 1. Doors (0.9m clear opening + 0.1m trim margin on each side)
  for (const d of doorsOf(fp, idx, room.id)) {
    push(d.wall, {
      s0: Math.max(0, d.s - 0.55),
      s1: Math.min(d.wall.len, d.s + 0.55),
      kind: "door",
    });
  }

  // 2. Window opening (full horizontal window span avoided for solid wall mounts)
  const win = windowFor(room, fp);
  if (win) {
    const winWall = walls.find((w) => toSegment(w, win.a) < 0.08 && toSegment(w, win.b) < 0.08);
    if (winWall) {
      const [s0, s1] = [project(winWall, win.a).s, project(winWall, win.b).s].sort((a, b) => a - b);
      push(winWall, {
        s0: Math.max(0, s0 - 0.12),
        s1: Math.min(winWall.len, s1 + 0.12),
        kind: "window",
      });
    }
  }

  // 3. Wardrobes, tall cabinets, beds & sofas along walls
  for (const f of furnitures) {
    if (!f.wall || f.wallS === undefined) continue;
    const kind = isWardrobeOrTallBlocker(f.item)
      ? "wardrobe"
      : isBedItem(f.item)
        ? "bed"
        : f.item.category === "sofa"
          ? "furniture"
          : null;
    if (!kind) continue;
    const halfSpan =
      (Math.abs(f.rx * f.wall.u.x + f.rz * f.wall.u.z) * f.w +
        Math.abs(f.fx * f.wall.u.x + f.fz * f.wall.u.z) * f.d) /
      2;
    push(f.wall, {
      s0: Math.max(0, f.wallS - halfSpan - 0.08),
      s1: Math.min(f.wall.len, f.wallS + halfSpan + 0.08),
      kind,
    });
  }

  return map;
}

function subtractIntervals(lo: number, hi: number, blocked: [number, number][]): [number, number][] {
  if (hi <= lo) return [];
  const sorted = blocked
    .filter(([a, b]) => b > lo && a < hi)
    .map(([a, b]): [number, number] => [Math.max(lo, a), Math.min(hi, b)])
    .sort((x, y) => x[0] - y[0]);
  const open: [number, number][] = [];
  let cursor = lo;
  for (const [a, b] of sorted) {
    if (a > cursor + 0.04) open.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (hi > cursor + 0.04) open.push([cursor, hi]);
  return open;
}

type SolidWallSpot = {
  x: number;
  z: number;
  wall: Wall;
  s: number;
  wallPoint: Pt;
  rotY: number;
  spanLen: number;
  avoidedWardrobe: boolean;
};

/**
 * Pick a guaranteed solid-wall spot inside a room, strictly avoiding doors & windows
 * (and wardrobes/beds/sofas when possible). Never returns room center!
 */
function pickSolidWallSpot(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  furnitures: FurnitureInfo[],
  opts: {
    inset: number;
    preferInterior?: boolean;
    preferLongestSpan?: boolean;
    nearPt?: Pt;
    preferWall?: Wall;
    preferS?: number;
    avoidPts?: { x: number; z: number; minGap: number }[];
  },
): SolidWallSpot | null {
  const walls = idx.byRoom.get(room.id) ?? [];
  if (!walls.length) return null;
  const blockerMap = collectWallBlockers(fp, idx, room, furnitures);
  const avoidPts = opts.avoidPts ?? [];

  // 3 relaxation tiers: (1) avoid doors+windows+wardrobes/beds/sofas, (2) doors+windows, (3) doors only
  const tiers: Set<WallOpeningInterval["kind"]>[] = [
    new Set(["door", "window", "wardrobe", "bed", "furniture"]),
    new Set(["door", "window", "wardrobe", "bed"]),
    new Set(["door", "window"]),
    new Set(["door"]),
  ];

  for (let tierIdx = 0; tierIdx < tiers.length; tierIdx++) {
    const blockedKinds = tiers[tierIdx];
    type Candidate = {
      wall: Wall;
      s: number;
      spanLen: number;
      score: number;
    };
    const candidates: Candidate[] = [];

    for (const w of walls) {
      if (w.len < 0.35) continue;
      const margin = Math.min(0.24, w.len * 0.2);
      const rawBlocked = (blockerMap.get(w) ?? [])
        .filter((b) => blockedKinds.has(b.kind))
        .map((b): [number, number] => [b.s0, b.s1]);
      const spans = subtractIntervals(margin, w.len - margin, rawBlocked);

      for (const [a, b] of spans) {
        const spanLen = b - a;
        if (spanLen < 0.12) continue;

        // Sample candidate points along this clean span
        const sampleS: number[] = [(a + b) / 2];
        if (opts.preferWall === w && opts.preferS !== undefined) {
          sampleS.unshift(Math.max(a, Math.min(b, opts.preferS)));
        }
        if (opts.nearPt) {
          const ps = project(w, opts.nearPt).s;
          sampleS.unshift(Math.max(a, Math.min(b, ps)));
        }
        if (spanLen > 0.6) {
          sampleS.push(a + Math.min(0.35, spanLen * 0.25), b - Math.min(0.35, spanLen * 0.25));
        }

        for (const s of sampleS) {
          const wp = along(w, s);
          if (avoidPts.some((ap) => dist(wp, ap) < ap.minGap)) continue;
          let score = 0;
          if (opts.preferWall === w) score += 6;
          if (opts.preferLongestSpan) {
            score += spanLen * 2.5;
            // Bonus for walls that have zero windows at all
            const hasWindow = (blockerMap.get(w) ?? []).some((iv) => iv.kind === "window");
            if (!hasWindow) score += 3.0;
          } else {
            score += Math.min(spanLen, 4.0) * 0.8;
          }
          if (opts.preferInterior) {
            score += w.exterior < 0.5 ? 2.5 : 0;
          }
          if (opts.nearPt) {
            score -= dist(wp, opts.nearPt) * 1.6;
          }
          candidates.push({ wall: w, s, spanLen, score });
        }
      }
    }

    if (candidates.length > 0) {
      candidates.sort((x, y) => y.score - x.score);
      const best = candidates[0];
      const wallPoint = along(best.wall, best.s);
      const raw = {
        x: wallPoint.x + best.wall.n.x * opts.inset,
        z: wallPoint.z + best.wall.n.z * opts.inset,
      };
      const safe = clampInsideRoom(room, raw);
      return {
        x: safe.x,
        z: safe.z,
        wall: best.wall,
        s: r3(best.s),
        wallPoint: { x: r3(wallPoint.x), z: r3(wallPoint.z) },
        rotY: Math.atan2(best.wall.n.x, best.wall.n.z),
        spanLen: best.spanLen,
        avoidedWardrobe: tierIdx <= 1,
      };
    }
  }

  // Last-resort wall midpoint (still on a wall, never room center)
  const fallback = [...walls].sort((a, b) => b.len - a.len)[0];
  const s = fallback.len * 0.5;
  const wallPoint = along(fallback, s);
  const safe = clampInsideRoom(room, {
    x: wallPoint.x + fallback.n.x * opts.inset,
    z: wallPoint.z + fallback.n.z * opts.inset,
  });
  return {
    x: safe.x,
    z: safe.z,
    wall: fallback,
    s: r3(s),
    wallPoint: { x: r3(wallPoint.x), z: r3(wallPoint.z) },
    rotY: Math.atan2(fallback.n.x, fallback.n.z),
    spanLen: fallback.len,
    avoidedWardrobe: false,
  };
}

/** Check if a wall point falls inside a door or window opening. */
function isInsideDoorOrWindow(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  wall: Wall,
  s: number,
): boolean {
  const blockers = collectWallBlockers(fp, idx, room, []).get(wall) ?? [];
  return blockers.some((b) => (b.kind === "door" || b.kind === "window") && s >= b.s0 && s <= b.s1);
}

/** Resolve realistic entrance/hallway/living solid-wall weak-current box position (y = 0.45m). */
function resolveWeakCurrentBox(
  fp: Floorplan,
  idx: WallIndex,
  origins: ReturnType<typeof resolveMepOrigins>,
  livingRoom: Room | undefined,
  furnByRoom: Map<string, FurnitureInfo[]>,
  shelterRoomId?: string,
): WifiNetworkBox {
  const buildBox = (room: Room, wall: Wall, s: number): WifiNetworkBox => {
    const wp = along(wall, s);
    const safe = clampInsideRoom(room, {
      x: wp.x + wall.n.x * WIFI_WALL_FLUSH_INSET,
      z: wp.z + wall.n.z * WIFI_WALL_FLUSH_INSET,
    });
    return {
      x: safe.x,
      y: WIFI_WEAK_BOX_Y,
      z: safe.z,
      roomId: room.id,
      roomName: room.name,
      mountType: "wall_box",
      mountLabel: tr(
        `${room.name.en} entry solid wall recessed (${WIFI_WEAK_BOX_Y.toFixed(2)}m)`,
        `${room.name["zh-Hans"]}靠门实墙暗装（距地 ${WIFI_WEAK_BOX_Y.toFixed(2)}m）`,
        `${room.name["zh-Hant"]}靠門實牆暗裝（距地 ${WIFI_WEAK_BOX_Y.toFixed(2)}m）`,
        `${room.name.ja}玄関側実壁埋込（床高 ${WIFI_WEAK_BOX_Y.toFixed(2)}m）`,
      ),
      wallIndex: wall.index,
      rotY: Math.atan2(wall.n.x, wall.n.z),
      wallPoint: { x: r3(wp.x), z: r3(wp.z) },
    };
  };

  // Find exterior entry door (if any) to bias placement toward entrance side
  let entryDoorPt: Pt | undefined;
  let entryRoom: Room | undefined;
  const entryOrder: Partial<Record<Room["kind"], number>> = { genkan: 0, living: 1, dining: 2, other: 3 };
  const rankedRooms = [...fp.rooms]
    .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard" && r.kind !== "bathroom")
    .sort((a, b) => (entryOrder[a.kind] ?? 10) - (entryOrder[b.kind] ?? 10));
  for (const r of rankedRooms) {
    const extDoor = doorsOf(fp, idx, r.id).find((d) => !d.other);
    if (extDoor) {
      entryDoorPt = extDoor.at;
      entryRoom = r;
      break;
    }
  }

  // 1. If MEP origins resolved a network box on a solid wall clear of doors & windows, preserve it flush against that wall
  if (origins.network) {
    const netRoom = fp.rooms.find((r) => r.id === origins.network!.roomId);
    const netWall = netRoom ? wallAt(idx, netRoom.id, origins.network.wallIndex) : undefined;
    if (netRoom && netWall) {
      const s = Math.max(0.18, Math.min(netWall.len - 0.18, origins.network.s ?? project(netWall, origins.network).s));
      const boxFits = isBoxContainedInSolidSpan(
        fp,
        netWall,
        s,
        WIFI_WEAK_BOX_Y,
        MEP_WALL_BOX_SPECS.network.widthM,
        MEP_WALL_BOX_SPECS.network.heightM,
        MEP_WALL_BOX_SPECS.network.minMarginM,
        true,
      ).valid;
      if (boxFits && !isInsideDoorOrWindow(fp, idx, netRoom, netWall, s)) {
        return buildBox(netRoom, netWall, s);
      }
      // Shift cleanly along the same room's walls near the entry door / marked point to escape doorway/window
      const clean = pickSolidWallSpot(fp, idx, netRoom, furnByRoom.get(netRoom.id) ?? [], {
        inset: WIFI_WALL_FLUSH_INSET,
        nearPt: entryDoorPt ?? { x: origins.network.x, z: origins.network.z },
        preferWall: entryDoorPt ? undefined : netWall,
        preferS: s,
      });
      if (clean) return buildBox(netRoom, clean.wall, clean.s);
    }
  }

  // 2. Otherwise pick entrance / genkan / hallway / living solid wall closest to entry door
  const hostRoom = entryRoom ?? livingRoom ?? rankedRooms[0] ?? fp.rooms[0];
  if (hostRoom) {
    const spot = pickSolidWallSpot(fp, idx, hostRoom, furnByRoom.get(hostRoom.id) ?? [], {
      inset: WIFI_WALL_FLUSH_INSET,
      nearPt: entryDoorPt,
    });
    if (spot) return buildBox(hostRoom, spot.wall, spot.s);
  }

  // Fallback for degenerate polygon-less floorplan
  const fallbackRoom = livingRoom ?? fp.rooms[0];
  const center = fallbackRoom ? roomInterior(fallbackRoom.polygon) : { x: 0, z: 0 };
  return {
    x: r3(center.x),
    y: WIFI_WEAK_BOX_Y,
    z: r3(center.z),
    roomId: fallbackRoom?.id ?? "living",
    roomName: fallbackRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
    mountType: "wall_box",
    mountLabel: tr("Entry wall recessed weak-current box (0.45m)", "入户实墙暗装弱电箱（距地 0.45m）", "入戶實牆暗裝弱電箱（距地 0.45m）", "玄関実壁埋込弱電盤（0.45m）"),
  };
}

// ── Node Placement Spot Pickers ───────────────────────────────────────────────

type PlacementResult = {
  room: Room;
  x: number;
  y: number;
  z: number;
  mountType: WifiMountType;
  mountLabel: I18n;
  wallIndex?: number;
  rotY?: number;
  wallPoint?: Pt;
};

/**
 * Place living room main router (or FTTR living optical sub-router):
 * 1) TV cabinet top (centered horizontally, near back wall side)
 * 2) Wall-aligned living/dining sideboard top
 * 3) Longest unobstructed door-free & window-free solid wall edge (inset 0.22m, y = 0.55m)
 * NEVER placed in the middle of the living room!
 */
function pickLivingConsoleSpot(
  fp: Floorplan,
  idx: WallIndex,
  livingRoom: Room,
  furnByRoom: Map<string, FurnitureInfo[]>,
  networkBox: WifiNetworkBox,
  isFttr = false,
): PlacementResult {
  const livingFurn = furnByRoom.get(livingRoom.id) ?? [];
  const diningRooms = fp.rooms.filter((r) => r.id !== livingRoom.id && r.kind === "dining");
  const allLivingFurn = [
    ...livingFurn.map((f) => ({ room: livingRoom, f })),
    ...diningRooms.flatMap((dr) => (furnByRoom.get(dr.id) ?? []).map((f) => ({ room: dr, f }))),
  ];

  // Priority 1: TV stand / media console
  const tvEntry = allLivingFurn.find(({ f }) => isTvStandItem(f.item));
  if (tvEntry) {
    const { room, f } = tvEntry;
    const rawPt = {
      x: f.placement.x - f.fx * (f.d * 0.16),
      z: f.placement.z - f.fz * (f.d * 0.16),
    };
    const safe = clampInsideRoom(room, rawPt);
    const topY = r3(Math.max(0.45, Math.min(0.95, f.h)));
    const wallPoint = f.wall && f.wallS !== undefined ? along(f.wall, f.wallS) : undefined;
    return {
      room,
      x: safe.x,
      y: topY,
      z: safe.z,
      mountType: "furniture_top",
      mountLabel: isFttr
        ? tr(
            `${room.name.en} TV console top (optical + dual Cat6A wall port)`,
            `${room.name["zh-Hans"]}电视柜台面（贴墙光电复合网口）`,
            `${room.name["zh-Hant"]}電視櫃檯面（貼牆光電複合網口）`,
            `${room.name.ja}TVボード上（壁面光＋LANポート）`,
          )
        : tr(
            `${room.name.en} TV console top (dual Cat6A wall ports)`,
            `${room.name["zh-Hans"]}电视柜台面（贴墙预留双 Cat6 网口）`,
            `${room.name["zh-Hant"]}電視櫃檯面（貼牆預留雙 Cat6 網口）`,
            `${room.name.ja}TVボード上（壁面Cat6A 2口先行配線）`,
          ),
      wallIndex: f.wall?.index,
      rotY: f.wall ? Math.atan2(f.wall.n.x, f.wall.n.z) : Math.atan2(f.fx, f.fz),
      wallPoint: wallPoint ? { x: r3(wallPoint.x), z: r3(wallPoint.z) } : undefined,
    };
  }

  // Priority 2: Wall-aligned sideboard / console cabinet in living room
  const sideEntry = allLivingFurn.find(({ f }) => isLivingSideboardItem(f.item) && f.wall);
  if (sideEntry) {
    const { room, f } = sideEntry;
    const rawPt = {
      x: f.placement.x - f.fx * (f.d * 0.16),
      z: f.placement.z - f.fz * (f.d * 0.16),
    };
    const safe = clampInsideRoom(room, rawPt);
    const topY = r3(Math.max(0.48, Math.min(1.15, f.h)));
    const wallPoint = f.wall && f.wallS !== undefined ? along(f.wall, f.wallS) : undefined;
    return {
      room,
      x: safe.x,
      y: topY,
      z: safe.z,
      mountType: "furniture_top",
      mountLabel: tr(
        `${room.name.en} wall sideboard top (Cat6A wall port)`,
        `${room.name["zh-Hans"]}靠墙边柜台面（贴墙预留双 Cat6 网口）`,
        `${room.name["zh-Hant"]}靠牆邊櫃檯面（貼牆預留雙 Cat6 網口）`,
        `${room.name.ja}サイドボード上（壁面LANポート）`,
      ),
      wallIndex: f.wall?.index,
      rotY: f.wall ? Math.atan2(f.wall.n.x, f.wall.n.z) : Math.atan2(f.fx, f.fz),
      wallPoint: wallPoint ? { x: r3(wallPoint.x), z: r3(wallPoint.z) } : undefined,
    };
  }

  // Priority 3: Longest door-free & window-free solid wall edge (inset 0.22m, y = 0.55m), avoiding exact overlap with weak-current box
  const spot = pickSolidWallSpot(fp, idx, livingRoom, livingFurn, {
    inset: WIFI_WALL_CONSOLE_INSET,
    preferLongestSpan: true,
    avoidPts: networkBox.roomId === livingRoom.id ? [{ x: networkBox.x, z: networkBox.z, minGap: 0.55 }] : [],
  });

  if (spot) {
    return {
      room: livingRoom,
      x: spot.x,
      y: WIFI_FURNITURE_DEFAULT_Y,
      z: spot.z,
      mountType: "furniture_top",
      mountLabel: isFttr
        ? tr(
            `${livingRoom.name.en} solid-wall console spot (0.22m off wall, optical port)`,
            `${livingRoom.name["zh-Hans"]}靠墙电视/边柜位（距墙 0.22m · 光电复合口）`,
            `${livingRoom.name["zh-Hant"]}靠牆電視/邊櫃位（距牆 0.22m · 光電複合口）`,
            `${livingRoom.name.ja}壁際TVボード予定位置（壁から0.22m）`,
          )
        : tr(
            `${livingRoom.name.en} solid-wall TV/console spot (0.22m off wall, dual Cat6A)`,
            `${livingRoom.name["zh-Hans"]}靠墙电视/边柜位（距墙 0.22m · 预留双 Cat6 网口）`,
            `${livingRoom.name["zh-Hant"]}靠牆電視/邊櫃位（距牆 0.22m · 預留雙 Cat6 網口）`,
            `${livingRoom.name.ja}壁際TVボード予定位置（壁から0.22m・Cat6A 2口）`,
          ),
      wallIndex: spot.wall.index,
      rotY: spot.rotY,
      wallPoint: spot.wallPoint,
    };
  }

  const c = roomInterior(livingRoom.polygon);
  return {
    room: livingRoom,
    x: r3(c.x),
    y: WIFI_FURNITURE_DEFAULT_Y,
    z: r3(c.z),
    mountType: "furniture_top",
    mountLabel: tr(`${livingRoom.name.en} wall console spot`, `${livingRoom.name["zh-Hans"]}靠墙边柜位`, `${livingRoom.name["zh-Hant"]}靠牆邊櫃位`, `${livingRoom.name.ja}壁際コンソール`),
  };
}

/**
 * Place bedroom/study Mesh satellite node:
 * 1) Desk top (rear corner near wall)
 * 2) Nightstand top (near back wall)
 * 3) Unobstructed solid wall edge (inset 0.22m, y = 0.55m, avoiding doors, windows, wardrobes & beds)
 * NEVER placed in the middle of the room or on a bed!
 */
function pickMeshSatelliteSpot(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  furnByRoom: Map<string, FurnitureInfo[]>,
): PlacementResult {
  const furns = furnByRoom.get(room.id) ?? [];

  // Priority 1: Desk top
  const desk = furns.find((f) => isDeskItem(f.item));
  if (desk) {
    const rawPt = {
      x: desk.placement.x - desk.fx * (desk.d * 0.26) + desk.rx * (desk.w * 0.26),
      z: desk.placement.z - desk.fz * (desk.d * 0.26) + desk.rz * (desk.w * 0.26),
    };
    const safe = clampInsideRoom(room, rawPt);
    const topY = r3(Math.max(0.55, Math.min(0.85, desk.h)));
    const wallPoint = desk.wall ? along(desk.wall, Math.max(0.15, Math.min(desk.wall.len - 0.15, project(desk.wall, safe).s))) : undefined;
    return {
      room,
      x: safe.x,
      y: topY,
      z: safe.z,
      mountType: "furniture_top",
      mountLabel: tr(
        `${room.name.en} desk top (wall Cat6A port)`,
        `${room.name["zh-Hans"]}书桌台面（靠墙预留 Cat6A 网口）`,
        `${room.name["zh-Hant"]}書枱檯面（靠牆預留 Cat6A 網口）`,
        `${room.name.ja}デスク天板上（壁面Cat6Aポート）`,
      ),
      wallIndex: desk.wall?.index,
      rotY: desk.wall ? Math.atan2(desk.wall.n.x, desk.wall.n.z) : Math.atan2(desk.fx, desk.fz),
      wallPoint: wallPoint ? { x: r3(wallPoint.x), z: r3(wallPoint.z) } : undefined,
    };
  }

  // Priority 2: Nightstand top
  const ns = furns.find((f) => isNightstandItem(f.item));
  if (ns) {
    const rawPt = {
      x: ns.placement.x - ns.fx * (ns.d * 0.14),
      z: ns.placement.z - ns.fz * (ns.d * 0.14),
    };
    const safe = clampInsideRoom(room, rawPt);
    const topY = r3(Math.max(0.45, Math.min(0.68, ns.h)));
    const wallPoint = ns.wall && ns.wallS !== undefined ? along(ns.wall, ns.wallS) : undefined;
    return {
      room,
      x: safe.x,
      y: topY,
      z: safe.z,
      mountType: "furniture_top",
      mountLabel: tr(
        `${room.name.en} nightstand top (wall Cat6A port)`,
        `${room.name["zh-Hans"]}床头柜台面（靠墙预留 Cat6A 网口）`,
        `${room.name["zh-Hant"]}床頭櫃檯面（靠牆預留 Cat6A 網口）`,
        `${room.name.ja}ナイトテーブル上（壁面Cat6Aポート）`,
      ),
      wallIndex: ns.wall?.index,
      rotY: ns.wall ? Math.atan2(ns.wall.n.x, ns.wall.n.z) : Math.atan2(ns.fx, ns.fz),
      wallPoint: wallPoint ? { x: r3(wallPoint.x), z: r3(wallPoint.z) } : undefined,
    };
  }

  // Priority 3: Unobstructed solid wall edge (inset 0.22m, y = 0.55m)
  const spot = pickSolidWallSpot(fp, idx, room, furns, {
    inset: WIFI_WALL_CONSOLE_INSET,
    preferInterior: true,
    preferLongestSpan: true,
  });
  if (spot) {
    return {
      room,
      x: spot.x,
      y: WIFI_FURNITURE_DEFAULT_Y,
      z: spot.z,
      mountType: "furniture_top",
      mountLabel: tr(
        `${room.name.en} solid-wall console spot (0.22m off wall, clear of bed/wardrobe)`,
        `${room.name["zh-Hans"]}靠墙台面位（距墙 0.22m · 避开门窗与衣柜）`,
        `${room.name["zh-Hant"]}靠牆檯面位（距牆 0.22m · 避開門窗與衣櫃）`,
        `${room.name.ja}壁際台面予定位置（壁から0.22m）`,
      ),
      wallIndex: spot.wall.index,
      rotY: spot.rotY,
      wallPoint: spot.wallPoint,
    };
  }

  const c = roomInterior(room.polygon);
  return {
    room,
    x: r3(c.x),
    y: WIFI_FURNITURE_DEFAULT_Y,
    z: r3(c.z),
    mountType: "furniture_top",
    mountLabel: tr(`${room.name.en} wall-side spot`, `${room.name["zh-Hans"]}靠墙台面位`, `${room.name["zh-Hant"]}靠牆檯面位`, `${room.name.ja}壁際配置`),
  };
}

/**
 * Place flush 86 wall-plate AP or FTTR optical 86 panel:
 * - Strictly flush on a solid wall (inset 0.025m <= 0.03m, y = 0.35m)
 * - Strictly avoids door openings, window openings, wardrobes & beds
 * - Prefers wall beside desk or bed side wall / nightstand
 */
function pickWall86Spot(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  furnByRoom: Map<string, FurnitureInfo[]>,
  isFttr = false,
): PlacementResult {
  const furns = furnByRoom.get(room.id) ?? [];
  const desk = furns.find((f) => isDeskItem(f.item) && f.wall);
  const ns = furns.find((f) => isNightstandItem(f.item) && f.wall);

  const preferredWall = desk?.wall ?? ns?.wall;
  const preferredS = desk?.wallS ?? ns?.wallS;

  const spot = pickSolidWallSpot(fp, idx, room, furns, {
    inset: WIFI_WALL_FLUSH_INSET,
    preferInterior: !preferredWall,
    preferWall: preferredWall,
    preferS: preferredS,
  });

  const prefixZh = isFttr ? "FTTR 86 光电面板" : "86 面板 AP";
  const prefixHant = isFttr ? "FTTR 86 光電面板" : "86 面板 AP";
  const prefixEn = isFttr ? "FTTR 86 optical plate" : "86 wall-plate AP";
  const prefixJa = isFttr ? "FTTR 86光壁面AP" : "86壁埋込AP";

  if (spot) {
    const contextZh =
      desk && spot.wall === desk.wall
        ? "书桌旁实墙暗盒（距地 0.35m）"
        : ns && spot.wall === ns.wall
          ? "床头侧实墙暗盒（距地 0.35m，避开衣柜）"
          : "实墙暗盒（距地 0.35m，避开衣柜）";
    const contextHant =
      desk && spot.wall === desk.wall
        ? "書枱旁實牆暗盒（距地 0.35m）"
        : ns && spot.wall === ns.wall
          ? "床頭側實牆暗盒（距地 0.35m，避開衣櫃）"
          : "實牆暗盒（距地 0.35m，避開衣櫃）";
    const contextEn =
      desk && spot.wall === desk.wall
        ? "beside desk solid wall (0.35m)"
        : ns && spot.wall === ns.wall
          ? "bedside solid wall (0.35m, clear of wardrobe)"
          : "solid wall 86 box (0.35m, clear of wardrobe)";
    const contextJa =
      desk && spot.wall === desk.wall
        ? "デスク横実壁（床高 0.35m）"
        : "実壁86ボックス（床高 0.35m・収納回避）";

    return {
      room,
      x: spot.x,
      y: WIFI_WALL_86_Y,
      z: spot.z,
      mountType: "wall_86",
      mountLabel: tr(
        `${room.name.en} · ${prefixEn} · ${contextEn}`,
        `${room.name["zh-Hans"]} · ${prefixZh} · ${contextZh}`,
        `${room.name["zh-Hant"]} · ${prefixHant} · ${contextHant}`,
        `${room.name.ja}・${prefixJa}・${contextJa}`,
      ),
      wallIndex: spot.wall.index,
      rotY: spot.rotY,
      wallPoint: spot.wallPoint,
    };
  }

  const c = roomInterior(room.polygon);
  return {
    room,
    x: r3(c.x),
    y: WIFI_WALL_86_Y,
    z: r3(c.z),
    mountType: "wall_86",
    mountLabel: tr(
      `${room.name.en} · ${prefixEn} (0.35m)`,
      `${room.name["zh-Hans"]} · ${prefixZh} · 实墙暗盒（距地 0.35m）`,
      `${room.name["zh-Hant"]} · ${prefixHant} · 實牆暗盒（距地 0.35m）`,
      `${room.name.ja}・${prefixJa}（0.35m）`,
    ),
  };
}

// ── Orthogonal Manhattan Wall-Hugging Backhaul Router ─────────────────────────

type P3 = { x: number; y: number; z: number };

/** Enforce strict segment orthogonality (every segment is pure vertical OR pure-X OR pure-Z, zero diagonals). */
function enforceOrthogonalPolyline(rawPts: P3[], fp: Floorplan): P3[] {
  const EPS = 1e-4;
  const insideAnyRoom = (p: Pt) => fp.rooms.some((r) => pointInPolygon(p, r.polygon));

  const cleaned: P3[] = [];
  const push = (pt: P3) => {
    const p = { x: r3(pt.x), y: r3(pt.y), z: r3(pt.z) };
    const prev = cleaned[cleaned.length - 1];
    if (!prev) {
      cleaned.push(p);
      return;
    }
    const dx = Math.abs(p.x - prev.x);
    const dy = Math.abs(p.y - prev.y);
    const dz = Math.abs(p.z - prev.z);
    if (dx < EPS && dy < EPS && dz < EPS) return;

    // Snap micro-drift on unchanged axes so exact === holds
    if (dx < EPS) p.x = prev.x;
    if (dy < EPS) p.y = prev.y;
    if (dz < EPS) p.z = prev.z;

    const hasX = p.x !== prev.x;
    const hasY = p.y !== prev.y;
    const hasZ = p.z !== prev.z;

    // Split vertical + horizontal movement into pure vertical first, then horizontal
    if (hasY && (hasX || hasZ)) {
      push({ x: prev.x, y: p.y, z: prev.z });
      push(p);
      return;
    }

    // Split any horizontal diagonal (both X and Z changed) into a clean 90° orthogonal L-bend
    if (hasX && hasZ) {
      const elbowA: P3 = { x: p.x, y: prev.y, z: prev.z };
      const elbowB: P3 = { x: prev.x, y: prev.y, z: p.z };
      const midA: Pt = { x: (prev.x + elbowA.x) / 2, z: (prev.z + elbowA.z) / 2 };
      const midB: Pt = { x: (prev.x + elbowB.x) / 2, z: (prev.z + elbowB.z) / 2 };
      const aOk = insideAnyRoom(elbowA) && insideAnyRoom(midA);
      const bOk = insideAnyRoom(elbowB) && insideAnyRoom(midB);
      const chosen = aOk && !bOk ? elbowA : bOk && !aOk ? elbowB : elbowA;
      push(chosen);
      push(p);
      return;
    }

    cleaned.push(p);
  };

  for (const pt of rawPts) push(pt);

  // Merge collinear consecutive segments so straight wall runs remain crisp single segments
  const merged: P3[] = [];
  for (const pt of cleaned) {
    if (merged.length >= 2) {
      const a = merged[merged.length - 2];
      const b = merged[merged.length - 1];
      const sameXZ = a.x === b.x && b.x === pt.x && a.z === b.z && b.z === pt.z;
      const sameYZ = a.y === b.y && b.y === pt.y && a.z === b.z && b.z === pt.z;
      const sameXY = a.x === b.x && b.x === pt.x && a.y === b.y && b.y === pt.y;
      if (sameXZ || sameYZ || sameXY) {
        merged[merged.length - 1] = pt;
        continue;
      }
    }
    merged.push(pt);
  }
  return merged;
}

/** Build a 2D wall-perimeter channel graph and run Dijkstra for a single orthogonal backhaul run. */
function buildOrthogonalBackhaulRun(
  node: WifiNode,
  netBox: WifiNetworkBox,
  ceilingH: number,
  fp: Floorplan,
  idx: WallIndex,
  shelterRoomId: string | undefined,
  laneIndex: number,
): WifiBackhaulRun {
  const isCeiling = node.mountType === "ceiling";
  const craft: WifiWiringCraft = isCeiling ? "ceiling_run" : "floor_wall";
  const runY = isCeiling ? r3(ceilingH - 0.06) : WIFI_FLOOR_RUN_Y;
  // Slight parallel lane offset per run (0.09m / 0.115m / 0.14m) so parallel cables comb cleanly without overlap
  const baseInset = 0.09 + (laneIndex % 3) * 0.024;

  // Build room wall-perimeter channel graph
  type GNode = { x: number; z: number };
  type GEdge = { to: number; cost: number };
  type Ring = { wall: Wall; a: Pt; b: Pt; insetD: number; stops: { t: number; id: number }[] };

  const gNodes: GNode[] = [];
  const gAdj: GEdge[][] = [];
  const addNode = (x: number, z: number): number => {
    gNodes.push({ x: r3(x), z: r3(z) });
    gAdj.push([]);
    return gNodes.length - 1;
  };
  const link = (a: number, b: number, penalty = 0) => {
    if (a === b || a < 0 || b < 0) return;
    const len = Math.hypot(gNodes[b].x - gNodes[a].x, gNodes[b].z - gNodes[a].z);
    const cost = len + penalty;
    gAdj[a].push({ to: b, cost });
    gAdj[b].push({ to: a, cost });
  };

  const rings = new Map<Wall, Ring>();
  for (const room of fp.rooms) {
    if (room.id === shelterRoomId || room.kind === "void" || room.kind === "courtyard") continue;
    const walls = idx.byRoom.get(room.id) ?? [];
    if (walls.length < 3) continue;
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const minSpan = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const roomInset = Math.min(baseInset, Math.max(0.04, minSpan * 0.25));

    const corners: Pt[] = walls.map((w, i) => {
      const prev = walls[(i + walls.length - 1) % walls.length];
      const n1 = prev.n;
      const n2 = w.n;
      const k = 1 + n1.x * n2.x + n1.z * n2.z;
      const m =
        k < 0.2
          ? { x: n2.x * roomInset, z: n2.z * roomInset }
          : { x: ((n1.x + n2.x) * roomInset) / k, z: ((n1.z + n2.z) * roomInset) / k };
      return { x: r3(w.a.x + m.x), z: r3(w.a.z + m.z) };
    });

    const cornerIds = corners.map((c) => addNode(c.x, c.z));
    walls.forEach((w, i) => {
      const j = (i + 1) % walls.length;
      rings.set(w, {
        wall: w,
        a: corners[i],
        b: corners[j],
        insetD: roomInset,
        stops: [
          { t: 0, id: cornerIds[i] },
          { t: 1, id: cornerIds[j] },
        ],
      });
    });
  }

  const addStop = (w: Wall, s: number): number => {
    const ring = rings.get(w);
    if (!ring) return -1;
    const p = {
      x: w.a.x + w.u.x * s + w.n.x * ring.insetD,
      z: w.a.z + w.u.z * s + w.n.z * ring.insetD,
    };
    const rx = ring.b.x - ring.a.x;
    const rz = ring.b.z - ring.a.z;
    const denom = rx * rx + rz * rz || 1;
    const t = Math.max(0.001, Math.min(0.999, ((p.x - ring.a.x) * rx + (p.z - ring.a.z) * rz) / denom));
    const near = ring.stops.find((st) => Math.abs(st.t - t) * Math.hypot(rx, rz) < 0.01);
    if (near) return near.id;
    const id = addNode(ring.a.x + rx * t, ring.a.z + rz * t);
    ring.stops.push({ t, id });
    return id;
  };

  // Inter-room connections through doorways (preferred)
  for (const room of fp.rooms) {
    if (room.id === shelterRoomId) continue;
    for (const d of doorsOf(fp, idx, room.id)) {
      if (!d.other || d.other.roomId === shelterRoomId || room.id > d.other.roomId) continue;
      const a = addStop(d.wall, d.s);
      const b = addStop(d.other, project(d.other, d.at).s);
      link(a, b, 0.25);
    }
  }

  // Inter-room connections through shared wall corners/ends (modest penalty so doorways/hallways are preferred)
  for (const sp of idx.shared) {
    if (sp.a.roomId === shelterRoomId || sp.b.roomId === shelterRoomId) continue;
    const span = sp.s1 - sp.s0;
    const pts = span > 1.0 ? [sp.s0 + 0.25, (sp.s0 + sp.s1) / 2, sp.s1 - 0.25] : [(sp.s0 + sp.s1) / 2];
    for (const s of pts) {
      const p = along(sp.a, s);
      if (fp.doors.some((d) => dist(d, p) < 0.5)) continue;
      const a = addStop(sp.a, s);
      const b = addStop(sp.b, project(sp.b, p).s);
      link(a, b, 1.4);
    }
  }

  // Resolve start wall stop (Weak-Current Box)
  const startWall =
    wallAt(idx, netBox.roomId, netBox.wallIndex) ??
    [...(idx.byRoom.get(netBox.roomId) ?? [])].sort((a, b) => toSegment(a, netBox) - toSegment(b, netBox))[0];
  const startStop = startWall ? addStop(startWall, Math.max(0.1, Math.min(startWall.len - 0.1, project(startWall, netBox).s))) : -1;

  // Resolve end wall stop (target node)
  let endWall: Wall | undefined;
  let endS = 0;
  if (isCeiling) {
    // Route along ceiling edge perimeter to the room wall that minimizes total overhead cornice + 90° drop length
    const roomWalls = idx.byRoom.get(node.roomId) ?? [];
    endWall = [...roomWalls].sort((a, b) => {
      const sa = Math.max(0.15, Math.min(a.len - 0.15, project(a, node).s));
      const sb = Math.max(0.15, Math.min(b.len - 0.15, project(b, node).s));
      const pa = along(a, sa);
      const pb = along(b, sb);
      const costA = dist(netBox, pa) + dist(pa, node);
      const costB = dist(netBox, pb) + dist(pb, node);
      return costA - costB;
    })[0];
    if (endWall) {
      endS = Math.max(0.15, Math.min(endWall.len - 0.15, project(endWall, node).s));
    }
  } else {
    endWall =
      wallAt(idx, node.roomId, node.wallIndex) ??
      [...(idx.byRoom.get(node.roomId) ?? [])].sort((a, b) => toSegment(a, node) - toSegment(b, node))[0];
    if (endWall) {
      const anchor = node.wallPoint ?? node;
      endS = Math.max(0.1, Math.min(endWall.len - 0.1, project(endWall, anchor).s));
    }
  }
  const endStop = endWall ? addStop(endWall, endS) : -1;

  // Stitch wall perimeter stops along each wall
  for (const ring of rings.values()) {
    ring.stops.sort((a, b) => a.t - b.t);
    for (let i = 1; i < ring.stops.length; i++) {
      link(ring.stops[i - 1].id, ring.stops[i].id, 0);
    }
  }

  // Dijkstra shortest path from startStop -> endStop
  let channelPath: Pt[] = [];
  if (startStop >= 0 && endStop >= 0) {
    const n = gNodes.length;
    const best = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const visited = new Uint8Array(n);
    best[startStop] = 0;

    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      let uCost = Infinity;
      for (let i = 0; i < n; i++) {
        if (!visited[i] && best[i] < uCost) {
          uCost = best[i];
          u = i;
        }
      }
      if (u < 0 || u === endStop) break;
      visited[u] = 1;
      for (const e of gAdj[u]) {
        const nd = uCost + e.cost;
        if (nd < best[e.to]) {
          best[e.to] = nd;
          prev[e.to] = u;
        }
      }
    }

    if (best[endStop] < Infinity) {
      const rev: Pt[] = [];
      let cur = endStop;
      while (cur >= 0) {
        rev.push({ x: gNodes[cur].x, z: gNodes[cur].z });
        cur = prev[cur];
      }
      channelPath = rev.reverse();
    }
  }

  // Assemble full 3D orthogonal polyline
  const raw: P3[] = [
    { x: netBox.x, y: netBox.y, z: netBox.z },
    { x: netBox.x, y: runY, z: netBox.z },
  ];

  if (channelPath.length >= 1) {
    for (const pt of channelPath) {
      raw.push({ x: pt.x, y: runY, z: pt.z });
    }
  } else {
    // Fallback Manhattan elbow at runY if rooms are geometrically disconnected
    raw.push({ x: netBox.x, y: runY, z: node.z });
    raw.push({ x: node.x, y: runY, z: node.z });
  }

  if (isCeiling) {
    // From ceiling edge channel -> orthogonal 90° across ceiling slab -> ceiling AP center
    raw.push({ x: node.x, y: runY, z: node.z });
    raw.push({ x: node.x, y: node.y, z: node.z });
  } else if (node.mountType === "wall_86") {
    // From floor perimeter channel -> flush wall base -> vertical wall chase straight up to 0.35m 86 box
    raw.push({ x: node.x, y: runY, z: node.z });
    raw.push({ x: node.x, y: node.y, z: node.z });
  } else {
    // furniture_top (TV stand / desk / nightstand / wall console):
    // Route from floor channel -> wall base behind furniture -> vertical wall chase up to furniture top height -> orthogonal patch onto furniture top
    const riserBase = endWall
      ? (() => {
          const wp = along(endWall, endS);
          return {
            x: r3(wp.x + endWall.n.x * WIFI_WALL_FLUSH_INSET),
            z: r3(wp.z + endWall.n.z * WIFI_WALL_FLUSH_INSET),
          };
        })()
      : { x: node.x, z: node.z };
    raw.push({ x: riserBase.x, y: runY, z: riserBase.z });
    raw.push({ x: riserBase.x, y: node.y, z: riserBase.z });
    raw.push({ x: node.x, y: node.y, z: node.z });
  }

  const pts = enforceOrthogonalPolyline(raw, fp);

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
    craft,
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
      return tr("86 Wall AP", "86 面板 AP", "86 面板 AP", "86壁面AP");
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

function wiringCraftLabel(craft: WifiWiringCraft, backhaul: WifiBackhaulKind): I18n {
  const mediaZh = backhaul === "fiber" ? "隐形光纤" : "Cat6A";
  const mediaEn = backhaul === "fiber" ? "G.657B3 Fiber" : "Cat6A";
  if (craft === "ceiling_run") {
    return tr(
      `Overhead ceiling-edge 90° PoE+ (${mediaEn})`,
      `沿墙走顶 90° 转角（${mediaZh} PoE 单线供电）`,
      `沿牆走頂 90° 轉角（${mediaZh} PoE 單線供電）`,
      `天井際直交配管（${mediaEn} PoE単線給電）`,
    );
  }
  return tr(
    `Orthogonal floor-wall chase (${mediaEn})`,
    `弱电走地正交爬墙（${mediaZh}）`,
    `弱電走地正交爬牆（${mediaZh}）`,
    `床壁沿い直交配線（${mediaEn}）`,
  );
}

/**
 * Compute deterministic 5GHz Wi-Fi coverage heatmap, auto-placed nodes (strictly adhering to real
 * architectural placement rules), orthogonal Manhattan wall-hugging backhaul runs from weak-current box,
 * per-room dBm stats & weak-box specs.
 */
export function computeWifiCoverage(
  fp: Floorplan,
  settings?: Partial<ElectricSettings> | null,
  levelIndex = 0,
  totalLevels = 1,
  utilityPoints?: UtilityPoint[],
  placements?: Placement[],
  lookup?: (id: string) => CatalogItem | undefined,
): WifiCoverageResult {
  const ceilingH = settings?.ceilingH ?? DEFAULT_CEILING_H;
  const shelterRoomId = settings?.shelterRoomId;
  const topology: WifiTopology = settings?.wifiTopology ?? defaultWifiTopology(fp, totalLevels);
  const idx = wallIndex(fp);
  const walls = extractWifiWalls(fp, idx, shelterRoomId);
  const furnByRoom = analyzeFurniture(fp, idx, placements, lookup, levelIndex, totalLevels);

  // 1. Resolve weak-current box (NET box) flush against entrance/hallway/living solid wall (y = 0.45m)
  const origins = resolveMepOrigins(fp, utilityPoints, null, {
    shelterRoomId,
    activeLevelIndex: levelIndex,
  });
  const livingRoom =
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "living") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "dining") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind !== "bathroom" && r.kind !== "void") ??
    fp.rooms[0];

  const networkBox = resolveWeakCurrentBox(fp, idx, origins, livingRoom, furnByRoom, shelterRoomId);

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

  // 2. Auto-place nodes per topology following strict real-world renovation rules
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

  const makeNode = (
    id: string,
    kind: WifiNodeKind,
    spot: PlacementResult,
    backhaul: WifiBackhaulKind,
    nodeLevel = levelIndex,
  ): WifiNode => {
    const safe = clampInsideRoom(spot.room, { x: spot.x, z: spot.z });
    const wiringCraft: WifiWiringCraft = spot.mountType === "ceiling" ? "ceiling_run" : "floor_wall";
    return {
      id,
      kind,
      mountType: spot.mountType,
      mountLabel: spot.mountLabel,
      wiringCraft,
      wiringLabel: wiringCraftLabel(wiringCraft, backhaul),
      label: nodeLongLabel(kind, spot.room.name),
      shortLabel: nodeShortLabel(kind),
      roomId: spot.room.id,
      roomName: spot.room.name,
      x: safe.x,
      y: r3(spot.y),
      z: safe.z,
      txDbm: WIFI_TX_DBM,
      backhaul,
      levelIndex: nodeLevel,
      wallIndex: spot.wallIndex,
      rotY: spot.rotY,
      wallPoint: spot.wallPoint,
    };
  };

  if (fp.rooms.length > 0 && livingRoom) {
    if (topology === "single_router") {
      // Single main router sits on living TV console or solid wall edge (NEVER room center!)
      // Lives on ground floor (level 0); upper/lower floors suffer inter-floor slab attenuation.
      const mainSpot = pickLivingConsoleSpot(fp, idx, livingRoom, furnByRoom, networkBox, false);
      nodes.push(makeNode("wifi-main", "router", mainSpot, "main", 0));
    } else if (topology === "wired_mesh") {
      // Main Mesh router sits strictly on living TV console / solid wall edge (NEVER room center!)
      const mainSpot = pickLivingConsoleSpot(fp, idx, livingRoom, furnByRoom, networkBox, false);
      nodes.push(makeNode("wifi-main", "router", mainSpot, levelIndex === 0 ? "main" : "cat6a", levelIndex));

      // Greedily add 1–3 Cat6A wired-backhaul Mesh satellites on bedroom/study desks, nightstands, or solid walls
      const totalArea = fp.rooms.reduce((s, r) => s + r.area, 0);
      const maxSats = totalArea >= 130 ? 3 : 2;
      const usedRooms = new Set<string>([mainSpot.room.id]);
      const candidates = dryRooms.filter((r) => r.kind !== "balcony" && r.kind !== "kitchen");

      for (let iter = 0; iter < maxSats; iter++) {
        const worstRooms = fp.rooms
          .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
          .map((r) => ({ room: r, sig: evalBestAt(roomCenters.get(r.id)!, nodes).dbm }))
          .sort((a, b) => a.sig - b.sig);
        if (!worstRooms.length || worstRooms[0].sig >= -64) break;

        const avail = candidates.filter((r) => !usedRooms.has(r.id));
        if (!avail.length) break;
        let bestCand = avail[0];
        let bestSpot = pickMeshSatelliteSpot(fp, idx, bestCand, furnByRoom);
        let bestGain = -Infinity;

        for (const cand of avail) {
          const candSpot = pickMeshSatelliteSpot(fp, idx, cand, furnByRoom);
          let gain = 0;
          for (const wr of worstRooms) {
            if (wr.sig >= -64) continue;
            const after = evaluateRaySignalDbm(
              { x: candSpot.x, z: candSpot.z },
              roomCenters.get(wr.room.id)!,
              walls,
              { txDbm: WIFI_TX_DBM },
            ).dbm;
            if (after > wr.sig) {
              const weight = wr.room.kind === "bedroom" || wr.room.kind === "study" ? 1.5 : 1.0;
              gain += (Math.min(-50, after) - wr.sig) * weight;
            }
          }
          if (cand.kind === "bedroom" || cand.kind === "study" || cand.kind === "other") gain += 4;
          if (gain > bestGain) {
            bestGain = gain;
            bestCand = cand;
            bestSpot = candSpot;
          }
        }
        usedRooms.add(bestCand.id);
        nodes.push(makeNode(`wifi-mesh-${iter + 1}`, "mesh", bestSpot, "cat6a", levelIndex));
      }
    } else if (topology === "ac_poe_ap") {
      // Weak-current box houses concealed PoE AC router;
      // Ceiling PoE AP is the ONLY node mounted in living/hallway central ceiling (y = ceilingH - 0.04m);
      // Enclosed bedrooms/studies get flush 86 wall-plate APs at y = 0.35m avoiding doors, windows & wardrobes.
      const placedRooms = new Set<string>();
      const ceilY = r3(ceilingH - 0.04);

      const makeCeilingSpot = (r: Room): PlacementResult => {
        const c = roomCenters.get(r.id)!;
        return {
          room: r,
          x: r3(c.x),
          y: ceilY,
          z: r3(c.z),
          mountType: "ceiling",
          mountLabel: tr(
            `${r.name.en} ceiling center · ${ceilY.toFixed(2)}m (overhead PoE+)`,
            `${r.name["zh-Hans"]}吊顶吸顶 AP · 距地 ${ceilY.toFixed(2)}m（PoE 单线供电）`,
            `${r.name["zh-Hant"]}吊頂吸頂 AP · 距地 ${ceilY.toFixed(2)}m（PoE 單線供電）`,
            `${r.name.ja}天井中央AP・高さ ${ceilY.toFixed(2)}m（PoE単線給電）`,
          ),
        };
      };

      nodes.push(makeNode("wifi-ap-ceil-1", "ceiling_ap", makeCeilingSpot(livingRoom), "cat6a", levelIndex));
      placedRooms.add(livingRoom.id);

      // Optional 2nd ceiling AP in a distinct central hallway or dining room far from living ceiling AP
      const hallRoom = dryRooms.find(
        (r) =>
          !placedRooms.has(r.id) &&
          (r.kind === "other" || r.kind === "dining") &&
          r.area >= 3.2 &&
          evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -58,
      );
      if (hallRoom) {
        nodes.push(makeNode("wifi-ap-ceil-2", "ceiling_ap", makeCeilingSpot(hallRoom), "cat6a", levelIndex));
        placedRooms.add(hallRoom.id);
      }

      // Slim 86 wall-plate PoE APs in enclosed bedrooms / study / far rooms at y = 0.35m flush on solid wall
      const wallCandidates = dryRooms.filter(
        (r) =>
          !placedRooms.has(r.id) &&
          (r.kind === "bedroom" || r.kind === "study" || r.kind === "washitsu" || r.kind === "dining" || r.kind === "other"),
      );
      let wallIdx = 1;
      for (const r of wallCandidates) {
        const center = roomCenters.get(r.id)!;
        const cur = evalBestAt(center, nodes).dbm;
        if (cur < -60 || r.kind === "bedroom" || r.kind === "study") {
          const spot = pickWall86Spot(fp, idx, r, furnByRoom, false);
          nodes.push(makeNode(`wifi-ap-wall-${wallIdx++}`, "wall_ap", spot, "cat6a", levelIndex));
          placedRooms.add(r.id);
        }
      }

      // Safety sweep: if ANY room is still < -65 dBm, add 1 flush 86 wall-plate AP in nearest indoor dry room (avoiding kitchen/balcony)
      const stillWeak = fp.rooms
        .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
        .filter((r) => evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -65);
      if (stillWeak.length > 0) {
        const dryNonKitchen = dryRooms.filter(
          (r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace" && r.kind !== "kitchen",
        );
        const pool = dryNonKitchen.length > 0
          ? dryNonKitchen
          : dryRooms.filter((r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace");
        const extraHost = pool.sort(
          (a, b) =>
            dist(roomCenters.get(a.id)!, roomCenters.get(stillWeak[0].id)!) -
            dist(roomCenters.get(b.id)!, roomCenters.get(stillWeak[0].id)!),
        )[0];
        if (extraHost) {
          const spot = pickWall86Spot(fp, idx, extraHost, furnByRoom, false);
          nodes.push(makeNode(`wifi-ap-wall-${wallIdx++}`, "wall_ap", spot, "cat6a", levelIndex));
          placedRooms.add(extraHost.id);
        }
      }
    } else {
      // FTTR: Optical main gateway inside weak-current box (wall_box);
      // Living sub-AP sits on TV console / solid wall edge (furniture_top), NEVER room center;
      // Bedroom / study / other room optical sub-APs mount flush as 86 optical wall plates (wall_86, y = 0.35m).
      const placedRooms = new Set<string>();
      const livingFttrSpot = pickLivingConsoleSpot(fp, idx, livingRoom, furnByRoom, networkBox, true);
      nodes.push(makeNode("wifi-fttr-living", "fttr_sub", livingFttrSpot, "fiber", levelIndex));
      placedRooms.add(livingRoom.id);

      let subIdx = 1;
      const majorRooms = dryRooms.filter(
        (r) =>
          !placedRooms.has(r.id) &&
          (r.kind === "bedroom" || r.kind === "study" || r.kind === "dining" || r.kind === "washitsu" || r.kind === "living"),
      );
      for (const r of majorRooms) {
        const spot = pickWall86Spot(fp, idx, r, furnByRoom, true);
        nodes.push(makeNode(`wifi-fttr-sub-${subIdx++}`, "fttr_sub", spot, "fiber", levelIndex));
        placedRooms.add(r.id);
      }

      // Cover any remaining weak room via a flush 86 optical wall panel in nearest indoor dry room (prefer non-kitchen)
      const weakAfter = fp.rooms
        .filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
        .filter((r) => evalBestAt(roomCenters.get(r.id)!, nodes).dbm < -64);
      if (weakAfter.length > 0) {
        const dryNonKitchen = dryRooms.filter(
          (r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace" && r.kind !== "kitchen",
        );
        const pool = dryNonKitchen.length > 0
          ? dryNonKitchen
          : dryRooms.filter((r) => !placedRooms.has(r.id) && r.kind !== "balcony" && r.kind !== "terrace");
        const host = pool.sort(
          (a, b) =>
            dist(roomCenters.get(a.id)!, roomCenters.get(weakAfter[0].id)!) -
            dist(roomCenters.get(b.id)!, roomCenters.get(weakAfter[0].id)!),
        )[0];
        if (host) {
          const spot = pickWall86Spot(fp, idx, host, furnByRoom, true);
          nodes.push(makeNode(`wifi-fttr-sub-${subIdx++}`, "fttr_sub", spot, "fiber", levelIndex));
          placedRooms.add(host.id);
        }
      }
    }
  }

  // 3. Build strictly orthogonal Manhattan backhaul runs from Weak-Current Box to every active node on this floor
  const backhaulRuns: WifiBackhaulRun[] = nodes
    .filter((n) => n.levelIndex === levelIndex)
    .map((n, runIdx) => buildOrthogonalBackhaulRun(n, networkBox, ceilingH, fp, idx, shelterRoomId, runIdx));
  const totalBackhaulM = r1(backhaulRuns.reduce((s, r) => s + r.lengthM, 0));

  // 4. Evaluate 2D spatial heatmap grid clipped cleanly to interior room polygons using REAL node coordinates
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
