// Item #170: Deterministic Per-Room 4-Way Wall Elevation Construction Drawing Engine (A-North / B-South / C-East / D-West).
// Generates architectural wall elevation data (ceiling clear height, wall finishes, openings with mullions,
// custom cabinets, furniture projections, and MEP 86-box / plumbing heights in mm), vector SVG blueprints,
// and DXF entity emitters. Strictly brand-neutral and share-token safe (zero designId dependency).

import type { CabinetSettings, CabinetSpec } from "./cabinet/types";
import type { CeilingWallSettings } from "./ceilingWall/types";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import type { ElecPoint } from "./electric/fixtures";
import type { ElectricalPlan } from "./electric/plan";
import { roomInterior, WALL_H, windowFor } from "./geometry";
import { computeMullionCells } from "./openings/calc";
import { isDoorKind, OPENING_KIND_LABEL } from "./openings/presets";
import type { OpeningConfig, OpeningKind, OpeningsSettings } from "./openings/types";
import type { PlumbFixture } from "./plumbing/fixtures";
import type { PlumbingPlan } from "./plumbing/plan";
import { findSurfaceMaterial, wallSurfaceKey, type SurfaceFinishesState } from "./surfaceBrush";
import type { CatalogItem, Finishes, Floorplan, I18n, Lang, Placement, Pt, Room } from "./types";
import { doorsOf, project, toSegment, wallIndex, type Wall } from "./walls";

export const ELEVATION_DIRECTIONS = ["A", "B", "C", "D"] as const;
export type ElevationDirection = (typeof ELEVATION_DIRECTIONS)[number];

export const DIRECTION_META: Record<
  ElevationDirection,
  {
    code: ElevationDirection;
    short: I18n;
    label: I18n;
    dxfTag: string;
    targetOutward: Pt;
  }
> = {
  A: {
    code: "A",
    short: tr("A · North", "A-北立面", "A-北立面", "A・北立面"),
    label: tr("Elevation A — North Wall", "A-北立面施工图", "A-北立面施工圖", "A・北側壁面展開図"),
    dxfTag: "A-NORTH",
    targetOutward: { x: 0, z: -1 },
  },
  B: {
    code: "B",
    short: tr("B · South", "B-南立面", "B-南立面", "B・南立面"),
    label: tr("Elevation B — South Wall", "B-南立面施工图", "B-南立面施工圖", "B・南側壁面展開図"),
    dxfTag: "B-SOUTH",
    targetOutward: { x: 0, z: 1 },
  },
  C: {
    code: "C",
    short: tr("C · East", "C-东立面", "C-東立面", "C・東立面"),
    label: tr("Elevation C — East Wall", "C-东立面施工图", "C-東立面施工圖", "C・東側壁面展開図"),
    dxfTag: "C-EAST",
    targetOutward: { x: 1, z: 0 },
  },
  D: {
    code: "D",
    short: tr("D · West", "D-西立面", "D-西立面", "D・西立面"),
    label: tr("Elevation D — West Wall", "D-西立面施工图", "D-西立面施工圖", "D・西側壁面展開図"),
    dxfTag: "D-WEST",
    targetOutward: { x: -1, z: 0 },
  },
};

/**
 * Strip third-party commercial brand names from surface finish labels so engineering drawings
 * and share views remain 100% neutral and compliant.
 */
export function sanitizeNeutralLabel(text: string): string {
  return text
    .replace(/(?:立邦|多乐士|多樂士)\s*[·•・\-]?\s*/g, "")
    .replace(/\b(?:Nippon|Dulux|Kujiale|Coohom|The Sims|Sims-style)\b\s*[·•・\-]?\s*/gi, "")
    .replace(/(?:ニッポン|デュラックス)\s*[·•・\-]?\s*/g, "")
    .replace(/酷家乐|酷家樂|模拟人生|模擬人生/g, "专业级")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function sanitizeNeutralI18n(i18n: I18n): I18n {
  return {
    en: sanitizeNeutralLabel(i18n.en),
    "zh-Hans": sanitizeNeutralLabel(i18n["zh-Hans"]),
    "zh-Hant": sanitizeNeutralLabel(i18n["zh-Hant"]),
    ja: sanitizeNeutralLabel(i18n.ja),
  };
}

export type ElevationWallFinish = {
  materialId?: string;
  name: I18n;
  code: string;
  swatchHex: string;
  secondaryHex?: string;
  pattern: string;
};

export type ElevationOpening = {
  id: string;
  kind: "window" | "door";
  openingKind?: OpeningKind;
  s0Mm: number;
  s1Mm: number;
  bottomMm: number;
  topMm: number;
  widthMm: number;
  heightMm: number;
  mullionCols: number;
  transomRow: boolean;
  transomPosition?: "top" | "bottom" | "both";
  openingSashes: number;
  swingType: "casement" | "tilt_turn" | "sliding" | "folding" | "fixed" | "invisible" | "solid_wood";
  frameColor: string;
  label: I18n;
};

export type ElevationCabinet = {
  id: string;
  name: string;
  kind: string;
  s0Mm: number;
  s1Mm: number;
  bottomMm: number;
  topMm: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  toeKickMm: number;
  cols: number;
  rows: number;
  doorStyle: string;
  colorHex: string;
};

export type ElevationFurniture = {
  uid: string;
  name: I18n;
  s0Mm: number;
  s1Mm: number;
  heightMm: number;
  colorHex: string;
};

export type ElevationMepKind = "socket" | "switch" | "ac" | "light" | "data" | "panel" | "water";

export type ElevationMepPoint = {
  id: string;
  code: string;
  kind: ElevationMepKind;
  label: I18n;
  sMm: number;
  heightMm: number;
  color: string;
  isPlumbing: boolean;
};

export type WallElevationCameraFocus = {
  x: number;
  y: number;
  z: number;
  fromPos: [number, number, number];
  distance: number;
  label: string;
};

export type RoomWallElevation = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  direction: ElevationDirection;
  directionLabel: I18n;
  directionShort: I18n;
  dxfTag: string;
  wallIndex: number;
  wallStart: Pt;
  wallEnd: Pt;
  wallMid: Pt;
  inwardNormal: Pt;
  lengthMm: number;
  ceilingHeightMm: number;
  ceilingDropMm: number;
  clearCeilingHeightMm: number;
  ceilingStyleLabel: I18n;
  exterior: boolean;
  wallFinish: ElevationWallFinish;
  openings: ElevationOpening[];
  cabinets: ElevationCabinet[];
  furniture: ElevationFurniture[];
  mepPoints: ElevationMepPoint[];
  cameraFocus: WallElevationCameraFocus;
};

export type RoomFourWayElevations = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  areaM2: number;
  walls: Record<ElevationDirection, RoomWallElevation>;
  ordered: RoomWallElevation[];
};

export type BuildRoomElevationsInput = {
  fp: Floorplan;
  roomId: string;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  ceilingWall?: CeilingWallSettings;
  cabinets?: CabinetSettings;
  openings?: OpeningsSettings;
  elecPlan?: ElectricalPlan;
  plumbPlan?: PlumbingPlan;
  ceilingH?: number;
};

const r0 = (n: number) => Math.round(n);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

const CEILING_STYLE_LABELS: Record<string, I18n> = {
  flat: tr("Flat plaster ceiling", "原顶平顶", "原頂平頂", "フラット天井"),
  eyelid_border: tr("Double-eyelid stepped soffit", "双眼皮边吊", "雙眼皮邊吊", "二重段差折上げ天井"),
  two_tier_cove: tr("Two-tier indirect LED cove", "回字形跌级灯槽吊顶", "回字形跌級燈槽吊頂", "二段間接照明コーブ天井"),
  floating_trimless: tr("Floating trimless gypsum soffit", "无主灯悬浮平吊", "無主燈懸浮平吊", "フローティング天井"),
  french_moulding: tr("Classical gypsum cornice ceiling", "法式石膏线吊顶", "法式石膏線吊頂", "モールディング天井"),
  aluminum_gusset: tr("300×300 aluminum kitchen/bath ceiling", "厨卫集成铝扣板吊顶", "廚衛集成鋁扣板吊頂", "アルミパネル天井"),
};

function defaultCeilingDropMm(room: Room, ceilingWall?: CeilingWallSettings): { dropMm: number; label: I18n } {
  const rc = ceilingWall?.rooms?.[room.id];
  if (rc) {
    const dropMm = rc.style === "flat" ? 0 : clamp(Math.round(rc.dropMm ?? 220), 60, 480);
    return {
      dropMm,
      label: CEILING_STYLE_LABELS[rc.style] ?? CEILING_STYLE_LABELS.eyelid_border,
    };
  }
  if (room.kind === "kitchen" || room.kind === "bathroom") {
    return { dropMm: 280, label: CEILING_STYLE_LABELS.aluminum_gusset };
  }
  if (room.kind === "living" || room.kind === "dining" || room.kind === "bedroom") {
    return { dropMm: 220, label: CEILING_STYLE_LABELS.eyelid_border };
  }
  return { dropMm: 0, label: CEILING_STYLE_LABELS.flat };
}

function elecKindAndLabel(pt: ElecPoint): { kind: ElevationMepKind; codePrefix: string; label: I18n; color: string } {
  if (pt.device === "panel") {
    return { kind: "panel", codePrefix: "DB", label: tr("Distribution Box", "强电配电箱", "強電配電箱", "分電盤"), color: "#DC2626" };
  }
  if (pt.device === "data" || pt.device === "ap") {
    return { kind: "data", codePrefix: "NET", label: tr("Data / Fiber 86 Box", "弱电网口 / 光纤 86 盒", "弱電網口 / 光纖 86 盒", "LAN・情報コンセント"), color: "#0284C7" };
  }
  if (pt.device === "switch") {
    return { kind: "switch", codePrefix: "SW", label: tr("86 Wall Switch", "86 照明开关", "86 照明開關", "照明スイッチ"), color: "#D97706" };
  }
  if (pt.device === "ac") {
    return { kind: "ac", codePrefix: "AC", label: tr("AC 16A Socket / Indoor", "空调 16A 插座/内机位", "冷氣 16A 插座/內機位", "エアコン専用コンセント"), color: "#0891B2" };
  }
  if (pt.device === "light" || pt.device === "mirror") {
    return { kind: "light", codePrefix: "WL", label: tr("Wall / Mirror Light", "壁灯 / 镜前灯线盒", "壁燈 / 鏡前燈線盒", "ブラケット照明"), color: "#EAB308" };
  }
  if (pt.device === "tv") {
    return { kind: "socket", codePrefix: "TV", label: tr("TV Media 5-Pin + 50 Tube", "电视背景五孔 + 50 穿线管", "電視背景五孔 + 50 穿線管", "TVマルチコンセント"), color: "#EA580C" };
  }
  if (pt.device === "counter") {
    return { kind: "socket", codePrefix: "CT", label: tr("Countertop 5-Pin Switch Socket", "台面带开关五孔插座", "枱面帶開關五孔插座", "カウンターコンセント"), color: "#EA580C" };
  }
  return { kind: "socket", codePrefix: "SK", label: tr("86 Power Socket", "86 五孔强电插座", "86 五孔強電插座", "86 電源コンセント"), color: "#EA580C" };
}

function plumbLabel(fx: PlumbFixture): I18n {
  const map: Record<string, I18n> = {
    basin: tr("Basin Cold/Hot Water", "洗手盆冷热水口", "洗手盆冷熱水口", "洗面給水・給湯"),
    sink: tr("Kitchen Sink Water/Drain", "厨房水槽冷热水/排水", "廚房水槽冷熱水/排水", "キッチン給排水"),
    shower: tr("Shower Mixer Valve", "花洒混水阀冷热水口", "花灑混水閥冷熱水口", "シャワー混合栓"),
    toilet: tr("Toilet Angle Valve", "马桶进水角阀", "座廁進水角閥", "トイレ止水栓"),
    washer: tr("Washer Faucet & Drain", "洗衣机龙头与地漏", "洗衣機龍頭與地漏", "洗濯機水栓・排水"),
    water_heater: tr("Water Heater Inlet/Outlet", "热水器冷热水接口", "熱水爐冷熱水接口", "給湯器接続口"),
    supply: tr("Main Water Inlet", "主进水总阀", "主進水總閥", "主給水元栓"),
    stack: tr("Drainage Stack", "主排水立管", "主排水立管", "排水立て管"),
  };
  return map[fx.kind] ?? tr("Water Point", "给排水点位", "給排水點位", "給排水ポイント");
}

type SyntheticWall = {
  wall: Wall | null;
  wallIndex: number;
  a: Pt;
  b: Pt;
  len: number;
  inward: Pt;
  outward: Pt;
  exterior: boolean;
};

function assignFourWayWalls(fp: Floorplan, room: Room): Record<ElevationDirection, SyntheticWall> {
  const idx = wallIndex(fp);
  const roomWalls = idx.byRoom.get(room.id) ?? [];
  const center = roomInterior(room.polygon);

  // Build candidate walls with outward normal pointing away from room interior
  const candidates: SyntheticWall[] = roomWalls.map((w) => {
    const mid = { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 };
    const len = w.len || Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1;
    const candN = { x: -(w.b.z - w.a.z) / len, z: (w.b.x - w.a.x) / len };
    const toCenter = { x: center.x - mid.x, z: center.z - mid.z };
    const dotIn = toCenter.x * candN.x + toCenter.z * candN.z;
    const inward = dotIn >= 0 ? candN : { x: -candN.x, z: -candN.z };
    const outward = { x: -inward.x, z: -inward.z };
    // Ensure left-to-right viewing order when standing inside the room facing the wall!
    // Facing outward = (ox, oz), right-hand vector on horizontal XZ plane (Y up) is (-oz, ox).
    const rightX = -outward.z;
    const rightZ = outward.x;
    const edgeDirDotRight = (w.b.x - w.a.x) * rightX + (w.b.z - w.a.z) * rightZ;
    const a = edgeDirDotRight >= 0 ? w.a : w.b;
    const b = edgeDirDotRight >= 0 ? w.b : w.a;
    return {
      wall: w,
      wallIndex: w.index,
      a,
      b,
      len: w.len,
      inward,
      outward,
      exterior: w.exterior > 0.5,
    };
  });

  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);

  const fallbackBox: Record<ElevationDirection, SyntheticWall> = {
    A: {
      wall: null,
      wallIndex: 0,
      a: { x: minX, z: minZ },
      b: { x: maxX, z: minZ },
      len: Math.max(0.8, maxX - minX),
      inward: { x: 0, z: 1 },
      outward: { x: 0, z: -1 },
      exterior: false,
    },
    B: {
      wall: null,
      wallIndex: 2,
      a: { x: maxX, z: maxZ },
      b: { x: minX, z: maxZ },
      len: Math.max(0.8, maxX - minX),
      inward: { x: 0, z: -1 },
      outward: { x: 0, z: 1 },
      exterior: false,
    },
    C: {
      wall: null,
      wallIndex: 1,
      a: { x: maxX, z: minZ },
      b: { x: maxX, z: maxZ },
      len: Math.max(0.8, maxZ - minZ),
      inward: { x: -1, z: 0 },
      outward: { x: 1, z: 0 },
      exterior: false,
    },
    D: {
      wall: null,
      wallIndex: 3,
      a: { x: minX, z: maxZ },
      b: { x: minX, z: minZ },
      len: Math.max(0.8, maxZ - minZ),
      inward: { x: 1, z: 0 },
      outward: { x: -1, z: 0 },
      exterior: false,
    },
  };

  const used = new Set<number>();
  const assigned = {} as Record<ElevationDirection, SyntheticWall>;

  for (const dir of ELEVATION_DIRECTIONS) {
    const tgt = DIRECTION_META[dir].targetOutward;
    let best: SyntheticWall | null = null;
    let bestScore = 0.45;
    for (const c of candidates) {
      if (used.has(c.wallIndex)) continue;
      const align = c.outward.x * tgt.x + c.outward.z * tgt.z;
      if (align < 0.45) continue;
      const score = align * 10 + c.len;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best) {
      used.add(best.wallIndex);
      assigned[dir] = best;
    } else {
      assigned[dir] = fallbackBox[dir];
    }
  }

  return assigned;
}

function projectPointAlongSegment(a: Pt, b: Pt, p: Pt): { s: number; dist: number; len: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (len * len);
  const clamped = clamp(t, 0, 1);
  const px = a.x + dx * clamped;
  const pz = a.z + dz * clamped;
  return {
    s: clamped * len,
    dist: Math.hypot(p.x - px, p.z - pz),
    len,
  };
}

function resolveOpeningSwingType(cfg: OpeningConfig): ElevationOpening["swingType"] {
  if (cfg.kind === "invisible") return "invisible";
  if (cfg.kind === "solid_wood") return "solid_wood";
  if (cfg.kind === "folding_door") return "folding";
  if (cfg.kind === "sliding_door" || cfg.kind === "sliding_window" || cfg.kind === "fluted_glass_door" || cfg.kind === "pocket_sliding") {
    return "sliding";
  }
  if (cfg.sashMode === "fixed_floor_glass" || cfg.openingSashes <= 0) return "fixed";
  if (cfg.sashMode === "tilt_turn") return "tilt_turn";
  return "casement";
}

function resolveWallFinish(
  room: Room,
  wallIndexNum: number,
  surfaceFinishes?: SurfaceFinishesState,
  ceilingWall?: CeilingWallSettings,
  finishes?: Finishes,
): ElevationWallFinish {
  const matId = surfaceFinishes?.walls?.[wallSurfaceKey(room.id, wallIndexNum)];
  const spec = findSurfaceMaterial(matId);
  if (spec) {
    return {
      materialId: spec.id,
      name: sanitizeNeutralI18n(spec.name),
      code: spec.brandCode ?? spec.id.toUpperCase(),
      swatchHex: spec.swatchHex,
      secondaryHex: spec.secondaryHex,
      pattern: spec.pattern,
    };
  }

  const feature = ceilingWall?.featureWalls?.find((fw) => fw.roomId === room.id && (fw.wallIndex === undefined || fw.wallIndex === wallIndexNum));
  if (feature) {
    const labelMap: Record<string, { name: I18n; code: string; pattern: string; hex: string }> = {
      slat_wood: {
        name: tr("Fluted Oak Wood Slats", "原木竖向木格栅护墙板", "原木豎向木格柵護牆板", "縦木ルーバー壁"),
        code: "FW-SLAT-01",
        pattern: "fluted_wood",
        hex: "#C59663",
      },
      marble_tv: {
        name: tr("Sintered Marble Feature Slab", "鱼肚白岩板电视背景墙", "魚肚白岩板電視背景牆", "大判岩板アクセント壁"),
        code: "FW-SLAB-01",
        pattern: "sintered_marble",
        hex: "#F0EFEA",
      },
      wainscoting: {
        name: tr("Gypsum Moulding Wainscoting", "法式石膏线护墙板", "法式石膏線護牆板", "モールディング腰壁"),
        code: "FW-MOULD-01",
        pattern: "french_moulding",
        hex: "#EFEAE1",
      },
      accent_paint: {
        name: tr("Matte Accent Wall Paint", "哑光撞色艺术漆", "啞光撞色藝術漆", "マットアクセント塗装"),
        code: "KS-ACC-01",
        pattern: "matte_paint",
        hex: feature.accentColor || "#D6CFC5",
      },
    };
    const hit = labelMap[feature.style] ?? labelMap.accent_paint;
    return {
      name: hit.name,
      code: hit.code,
      swatchHex: feature.accentColor || hit.hex,
      pattern: hit.pattern,
    };
  }

  const paintHex = finishes?.wallColor ?? "#F4EFE6";
  return {
    name: tr("Matte Eco Wall Paint", "哑光环保乳胶漆饰面", "啞光環保乳膠漆飾面", "マット塗装仕上げ"),
    code: `KS-${paintHex.replace("#", "").toUpperCase()}`,
    swatchHex: paintHex,
    pattern: "matte_paint",
  };
}

/**
 * Deterministically build all 4 architectural wall elevations (A-North, B-South, C-East, D-West) for one room.
 */
export function buildRoomFourWayElevations(input: BuildRoomElevationsInput): RoomFourWayElevations | null {
  const {
    fp,
    roomId,
    placements = [],
    lookup = findItem,
    finishes,
    surfaceFinishes,
    ceilingWall,
    cabinets,
    openings,
    elecPlan,
    plumbPlan,
  } = input;

  const room = fp.rooms.find((r) => r.id === roomId) ?? fp.rooms[0];
  if (!room) return null;

  const ceilingHM = input.ceilingH ?? ceilingWall?.ceilingHeightM ?? elecPlan?.settings.ceilingH ?? WALL_H;
  const ceilingHeightMm = Math.max(2200, Math.min(4800, r0(ceilingHM * 1000)));
  const { dropMm: ceilingDropMm, label: ceilingStyleLabel } = defaultCeilingDropMm(room, ceilingWall);
  const clearCeilingHeightMm = Math.max(2000, ceilingHeightMm - ceilingDropMm);

  const fourWalls = assignFourWayWalls(fp, room);
  const idx = wallIndex(fp);
  const roomDoors = doorsOf(fp, idx, room.id);
  const inferredWin = windowFor(room, fp);

  // Pre-assign room openings (configured + floorplan doors + inferred windows) to directions
  const openingsByDir: Record<ElevationDirection, ElevationOpening[]> = { A: [], B: [], C: [], D: [] };
  const roomOpenings = (openings?.items ?? []).filter((o) => o.roomId === room.id);

  // Helper: pick best direction for a world point
  const nearestDirForPt = (pt: Pt, preferExterior?: boolean): { dir: ElevationDirection; proj: { s: number; dist: number; len: number } } => {
    let bestDir: ElevationDirection = "A";
    let bestProj = projectPointAlongSegment(fourWalls.A.a, fourWalls.A.b, pt);
    let bestScore = bestProj.dist - (preferExterior && fourWalls.A.exterior ? 0.25 : 0);
    for (const d of ELEVATION_DIRECTIONS) {
      const w = fourWalls[d];
      const pr = projectPointAlongSegment(w.a, w.b, pt);
      const score = pr.dist - (preferExterior && w.exterior ? 0.25 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestDir = d;
        bestProj = pr;
      }
    }
    return { dir: bestDir, proj: bestProj };
  };

  // Match configured openings for this room
  for (const op of roomOpenings) {
    const doorFlag = isDoorKind(op.kind);
    let targetDir: ElevationDirection = "A";
    let centerSMm = 0;

    if (op.worldPos) {
      const hit = nearestDirForPt({ x: op.worldPos.x, z: op.worldPos.z }, !doorFlag);
      targetDir = hit.dir;
      centerSMm = r0(hit.proj.s * 1000);
    } else if (!doorFlag && inferredWin) {
      const winMid = { x: (inferredWin.a.x + inferredWin.b.x) / 2, z: (inferredWin.a.z + inferredWin.b.z) / 2 };
      const hit = nearestDirForPt(winMid, true);
      targetDir = hit.dir;
      centerSMm = r0(hit.proj.s * 1000);
    } else if (doorFlag && roomDoors.length > 0) {
      const hit = nearestDirForPt(roomDoors[0].at, false);
      targetDir = hit.dir;
      centerSMm = r0(hit.proj.s * 1000);
    } else {
      const extDir = ELEVATION_DIRECTIONS.find((d) => fourWalls[d].exterior) ?? "B";
      targetDir = doorFlag ? "A" : extDir;
      centerSMm = r0((fourWalls[targetDir].len * 1000) / 2);
    }

    const wallLenMm = r0(fourWalls[targetDir].len * 1000);
    const clampedW = Math.min(Math.max(400, op.widthMm), Math.max(400, wallLenMm - 120));
    const halfW = clampedW / 2;
    const s0Mm = r0(clamp(centerSMm - halfW, 60, Math.max(60, wallLenMm - clampedW - 60)));
    const s1Mm = r0(Math.min(wallLenMm - 40, s0Mm + clampedW));
    const bottomMm = doorFlag ? 0 : clamp(op.sillHeightMm, 0, clearCeilingHeightMm - 400);
    const topMm = Math.min(clearCeilingHeightMm - 40, bottomMm + op.heightMm);

    openingsByDir[targetDir].push({
      id: op.id,
      kind: doorFlag ? "door" : "window",
      openingKind: op.kind,
      s0Mm,
      s1Mm,
      bottomMm,
      topMm,
      widthMm: Math.max(400, s1Mm - s0Mm),
      heightMm: Math.max(400, topMm - bottomMm),
      mullionCols: op.mullionCols,
      transomRow: Boolean(op.transomRow),
      transomPosition: op.transomPosition,
      openingSashes: op.openingSashes,
      swingType: resolveOpeningSwingType(op),
      frameColor: op.frameColor,
      label: sanitizeNeutralI18n(OPENING_KIND_LABEL[op.kind]),
    });
  }

  // Add floorplan interior doors not already covered by configured doors
  for (const d of roomDoors) {
    const hit = nearestDirForPt(d.at, false);
    const wallLenMm = r0(fourWalls[hit.dir].len * 1000);
    const sCenterMm = r0(hit.proj.s * 1000);
    const alreadyHasDoor = openingsByDir[hit.dir].some(
      (o) => o.kind === "door" && Math.abs((o.s0Mm + o.s1Mm) / 2 - sCenterMm) < 750,
    );
    if (alreadyHasDoor) continue;
    const s0Mm = r0(clamp(sCenterMm - 450, 40, Math.max(40, wallLenMm - 900)));
    const s1Mm = r0(Math.min(wallLenMm - 40, s0Mm + 900));
    openingsByDir[hit.dir].push({
      id: `fp-door-${d.doorId}`,
      kind: "door",
      openingKind: "solid_wood",
      s0Mm,
      s1Mm,
      bottomMm: 0,
      topMm: Math.min(clearCeilingHeightMm - 60, 2100),
      widthMm: s1Mm - s0Mm,
      heightMm: Math.min(clearCeilingHeightMm - 60, 2100),
      mullionCols: 1,
      transomRow: false,
      openingSashes: 1,
      swingType: "solid_wood",
      frameColor: "#8C6F52",
      label: tr("Interior Door", "室内门", "室內門", "室内ドア"),
    });
  }

  // Add inferred exterior window if room has no configured window on that wall
  if (inferredWin) {
    const winMid = { x: (inferredWin.a.x + inferredWin.b.x) / 2, z: (inferredWin.a.z + inferredWin.b.z) / 2 };
    const hit = nearestDirForPt(winMid, true);
    const alreadyHasWin = openingsByDir[hit.dir].some((o) => o.kind === "window");
    if (!alreadyHasWin) {
      const w = fourWalls[hit.dir];
      const pa = projectPointAlongSegment(w.a, w.b, inferredWin.a).s;
      const pb = projectPointAlongSegment(w.a, w.b, inferredWin.b).s;
      const s0Mm = r0(Math.min(pa, pb) * 1000);
      const s1Mm = r0(Math.max(pa, pb) * 1000);
      if (s1Mm - s0Mm >= 400) {
        const bottomMm = r0(inferredWin.sill * 1000);
        const topMm = Math.min(clearCeilingHeightMm - 80, r0((inferredWin.sill + inferredWin.height) * 1000));
        openingsByDir[hit.dir].push({
          id: `fp-win-${room.id}`,
          kind: "window",
          openingKind: "casement_window",
          s0Mm,
          s1Mm,
          bottomMm,
          topMm,
          widthMm: s1Mm - s0Mm,
          heightMm: Math.max(500, topMm - bottomMm),
          mullionCols: s1Mm - s0Mm >= 2100 ? 3 : 2,
          transomRow: false,
          openingSashes: 1,
          swingType: "casement",
          frameColor: "#2D3136",
          label: tr("Exterior Window", "外窗", "外窗", "外窓"),
        });
      }
    }
  }

  // Pre-assign custom cabinets to walls
  const cabinetsByDir: Record<ElevationDirection, ElevationCabinet[]> = { A: [], B: [], C: [], D: [] };
  const roomCabs: CabinetSpec[] = (cabinets?.items ?? []).filter((c) => c.roomId === room.id);
  for (const cab of roomCabs) {
    let dir: ElevationDirection = "A";
    let centerSMm = 0;
    if (cab.worldPos) {
      const hit = nearestDirForPt({ x: cab.worldPos.x, z: cab.worldPos.z }, false);
      dir = hit.dir;
      centerSMm = r0(hit.proj.s * 1000);
    } else {
      // Pick longest wall without windows
      const sortedDirs = [...ELEVATION_DIRECTIONS].sort((a, b) => {
        const aWin = openingsByDir[a].some((o) => o.kind === "window") ? 1 : 0;
        const bWin = openingsByDir[b].some((o) => o.kind === "window") ? 1 : 0;
        if (aWin !== bWin) return aWin - bWin;
        return fourWalls[b].len - fourWalls[a].len;
      });
      dir = sortedDirs[0];
      centerSMm = r0((fourWalls[dir].len * 1000) / 2);
    }
    const wallLenMm = r0(fourWalls[dir].len * 1000);
    const wMm = Math.min(cab.widthMm, Math.max(500, wallLenMm - 80));
    const s0Mm = r0(clamp(centerSMm - wMm / 2, 40, Math.max(40, wallLenMm - wMm - 40)));
    const s1Mm = r0(Math.min(wallLenMm - 20, s0Mm + wMm));
    const hMm = Math.min(clearCeilingHeightMm, cab.heightMm);
    const cols = cab.zones?.length ? Math.max(2, Math.min(6, cab.zones.length)) : Math.max(2, Math.min(6, Math.round(wMm / 550)));
    const rows = cab.kind === "kitchen_base" ? 2 : 3;
    cabinetsByDir[dir].push({
      id: cab.id,
      name: sanitizeNeutralLabel(cab.name || cab.kind),
      kind: cab.kind,
      s0Mm,
      s1Mm,
      bottomMm: 0,
      topMm: hMm,
      widthMm: s1Mm - s0Mm,
      heightMm: hMm,
      depthMm: cab.depthMm,
      toeKickMm: cab.toeKickMm ?? 80,
      cols,
      rows,
      doorStyle: cab.doorStyle,
      colorHex: cab.doorColor || "#E7E1D6",
    });
  }

  // Pre-assign wall-mounted MEP points (Electrical + Plumbing) to their exact wall direction
  const mepByDir: Record<ElevationDirection, ElevationMepPoint[]> = { A: [], B: [], C: [], D: [] };
  const codeCounters: Record<string, number> = {};
  const nextCode = (prefix: string) => {
    codeCounters[prefix] = (codeCounters[prefix] ?? 0) + 1;
    return `${prefix}${codeCounters[prefix]}`;
  };

  const pushMepOnWall = (pt: Pt, wallIdxHint: number | undefined, entry: Omit<ElevationMepPoint, "sMm">) => {
    let dir: ElevationDirection | undefined;
    if (wallIdxHint !== undefined) {
      dir = ELEVATION_DIRECTIONS.find((d) => fourWalls[d].wallIndex === wallIdxHint);
    }
    if (!dir) {
      dir = nearestDirForPt(pt, false).dir;
    }
    const w = fourWalls[dir];
    const pr = projectPointAlongSegment(w.a, w.b, pt);
    const wallLenMm = r0(w.len * 1000);
    const sMm = r0(clamp(pr.s * 1000, 120, Math.max(120, wallLenMm - 120)));
    mepByDir[dir].push({ ...entry, sMm });
  };

  if (elecPlan) {
    const wallElecPts: ElecPoint[] = [
      ...(elecPlan.panel && elecPlan.panel.roomId === room.id ? [elecPlan.panel] : []),
      ...(elecPlan.networkBox && elecPlan.networkBox.roomId === room.id ? [elecPlan.networkBox] : []),
      ...elecPlan.points.filter((p) => p.mount === "wall" && p.roomId === room.id),
    ];
    for (const ep of wallElecPts) {
      const meta = elecKindAndLabel(ep);
      pushMepOnWall(ep.at, ep.wall, {
        id: ep.id,
        code: nextCode(meta.codePrefix),
        kind: meta.kind,
        label: meta.label,
        heightMm: clamp(r0(ep.h * 1000), 150, clearCeilingHeightMm - 80),
        color: meta.color,
        isPlumbing: false,
      });
    }
  }

  if (plumbPlan) {
    const wallPlumbPts: PlumbFixture[] = [
      ...(plumbPlan.supply && plumbPlan.supply.roomId === room.id ? [plumbPlan.supply] : []),
      ...plumbPlan.stacks.filter((s) => s.roomId === room.id),
      ...plumbPlan.fixtures.filter((f) => f.mount === "wall" && f.roomId === room.id),
    ];
    for (const fx of wallPlumbPts) {
      pushMepOnWall(fx.at, fx.wall, {
        id: fx.id,
        code: nextCode("W"),
        kind: "water",
        label: plumbLabel(fx),
        heightMm: clamp(r0(fx.h * 1000), 150, clearCeilingHeightMm - 100),
        color: "#2563EB",
        isPlumbing: true,
      });
    }
  }

  // Ensure every room has realistic baseline MEP wall points even if elecPlan was omitted by a caller
  if (!elecPlan) {
    const doorDir = ELEVATION_DIRECTIONS.find((d) => openingsByDir[d].some((o) => o.kind === "door")) ?? "A";
    const wLen = r0(fourWalls[doorDir].len * 1000);
    mepByDir[doorDir].push({
      id: `auto-sw-${room.id}`,
      code: "SW1",
      kind: "switch",
      label: tr("86 Wall Switch", "86 照明开关", "86 照明開關", "照明スイッチ"),
      sMm: clamp(r0(wLen * 0.28), 220, Math.max(220, wLen - 220)),
      heightMm: 1300,
      color: "#D97706",
      isPlumbing: false,
    });
    mepByDir[doorDir].push({
      id: `auto-sk-${room.id}`,
      code: "SK1",
      kind: "socket",
      label: tr("86 Power Socket", "86 五孔强电插座", "86 五孔強電插座", "86 電源コンセント"),
      sMm: clamp(r0(wLen * 0.65), 250, Math.max(250, wLen - 250)),
      heightMm: 300,
      color: "#EA580C",
      isPlumbing: false,
    });
  }

  // Assemble all 4 directions
  const walls = {} as Record<ElevationDirection, RoomWallElevation>;
  const ordered: RoomWallElevation[] = [];

  for (const dir of ELEVATION_DIRECTIONS) {
    const sw = fourWalls[dir];
    const lengthMm = Math.max(800, r0(sw.len * 1000));
    const wallMid: Pt = { x: (sw.a.x + sw.b.x) / 2, z: (sw.a.z + sw.b.z) / 2 };

    // Project wall-adjacent furniture onto this wall
    const furniture: ElevationFurniture[] = [];
    for (const p of placements) {
      if (p.roomId !== room.id) continue;
      const item = lookup(p.itemId);
      if (!item || item.shape === "rug") continue;
      const wM = p.customSize?.w ?? item.w;
      const dM = p.customSize?.d ?? item.d;
      const hM = p.customSize?.h ?? item.h;
      const pr = projectPointAlongSegment(sw.a, sw.b, p);
      if (pr.dist > dM * 0.65 + 0.45) continue;
      const s0Mm = r0(clamp((pr.s - wM / 2) * 1000, 20, Math.max(20, lengthMm - 100)));
      const s1Mm = r0(clamp((pr.s + wM / 2) * 1000, s0Mm + 80, lengthMm - 20));
      furniture.push({
        uid: p.uid,
        name: sanitizeNeutralI18n(item.name),
        s0Mm,
        s1Mm,
        heightMm: Math.min(clearCeilingHeightMm, r0(hM * 1000)),
        colorHex: item.color,
      });
    }

    // Sort MEP points left-to-right for crisp dimensioning
    const mepPoints = [...mepByDir[dir]].sort((a, b) => a.sMm - b.sMm || a.heightMm - b.heightMm);

    // Compute head-on 3D camera position facing this exact wall from inside the room
    const camDist = clamp(Math.max(1.5, Math.min(2.8, Math.sqrt(room.area) * 0.55)), 1.4, 2.8);
    const camY = Math.min(1.65, clearCeilingHeightMm / 2000 + 0.25);
    const camFocus: WallElevationCameraFocus = {
      x: Math.round(wallMid.x * 100) / 100,
      y: Math.round((clearCeilingHeightMm / 2000) * 100) / 100,
      z: Math.round(wallMid.z * 100) / 100,
      fromPos: [
        Math.round((wallMid.x + sw.inward.x * camDist) * 100) / 100,
        Math.round(camY * 100) / 100,
        Math.round((wallMid.z + sw.inward.z * camDist) * 100) / 100,
      ],
      distance: Math.round(camDist * 100) / 100,
      label: `${room.name["zh-Hans"]} · ${DIRECTION_META[dir].short["zh-Hans"]}`,
    };

    const elev: RoomWallElevation = {
      roomId: room.id,
      roomName: room.name,
      roomKind: room.kind,
      direction: dir,
      directionLabel: DIRECTION_META[dir].label,
      directionShort: DIRECTION_META[dir].short,
      dxfTag: DIRECTION_META[dir].dxfTag,
      wallIndex: sw.wallIndex,
      wallStart: sw.a,
      wallEnd: sw.b,
      wallMid,
      inwardNormal: sw.inward,
      lengthMm,
      ceilingHeightMm,
      ceilingDropMm,
      clearCeilingHeightMm,
      ceilingStyleLabel,
      exterior: sw.exterior,
      wallFinish: resolveWallFinish(room, sw.wallIndex, surfaceFinishes, ceilingWall, finishes),
      openings: openingsByDir[dir].sort((a, b) => a.s0Mm - b.s0Mm),
      cabinets: cabinetsByDir[dir].sort((a, b) => a.s0Mm - b.s0Mm),
      furniture,
      mepPoints,
      cameraFocus: camFocus,
    };

    walls[dir] = elev;
    ordered.push(elev);
  }

  return {
    roomId: room.id,
    roomName: room.name,
    roomKind: room.kind,
    areaM2: room.area,
    walls,
    ordered,
  };
}

/** Build 4-way wall elevations for every room in the floorplan. */
export function buildAllRoomElevations(
  input: Omit<BuildRoomElevationsInput, "roomId">,
): RoomFourWayElevations[] {
  const out: RoomFourWayElevations[] = [];
  for (const room of input.fp.rooms) {
    const res = buildRoomFourWayElevations({ ...input, roomId: room.id });
    if (res) out.push(res);
  }
  return out;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Pure-TS deterministic vector SVG generator for a single wall elevation construction drawing.
 * Shows ceiling step & clear height datum, wall material pattern & code, openings with mullions/swing symbols,
 * wall cabinets, furniture silhouettes, and MEP 86-box / plumbing icons with millimeter floor-elevation leaders.
 */
export function renderWallElevationSvg(
  elev: RoomWallElevation,
  opts: { lang?: Lang; width?: number; height?: number; compact?: boolean } = {},
): string {
  const lang = opts.lang ?? "zh-Hans";
  const W = opts.width ?? 760;
  const H = opts.height ?? 440;
  const padL = opts.compact ? 58 : 76;
  const padR = opts.compact ? 58 : 82;
  const padT = opts.compact ? 48 : 58;
  const padB = opts.compact ? 56 : 70;

  const drawW = Math.max(180, W - padL - padR);
  const drawH = Math.max(120, H - padT - padB);
  const scale = Math.min(drawW / Math.max(800, elev.lengthMm), drawH / Math.max(2000, elev.ceilingHeightMm));
  const wallPxW = elev.lengthMm * scale;
  const wallPxH = elev.ceilingHeightMm * scale;
  const x0 = padL + (drawW - wallPxW) / 2;
  const yFloor = padT + drawH;
  const yCeil = yFloor - wallPxH;
  const yClearCeil = yFloor - elev.clearCeilingHeightMm * scale;
  const sx = (mm: number) => x0 + mm * scale;
  const sy = (mm: number) => yFloor - mm * scale;

  const patId = `wf-${elev.roomId}-${elev.direction}`.replace(/[^a-zA-Z0-9_-]/g, "");
  const wf = elev.wallFinish;
  const wfSec = wf.secondaryHex ?? "#CBD5E1";

  const patternDef = (() => {
    if (wf.pattern === "fluted_wood") {
      return `<pattern id="${patId}" width="8" height="24" patternUnits="userSpaceOnUse"><rect width="8" height="24" fill="${wf.swatchHex}"/><line x1="4" y1="0" x2="4" y2="24" stroke="${wfSec}" stroke-width="1.4" opacity="0.65"/></pattern>`;
    }
    if (wf.pattern === "french_moulding") {
      return `<pattern id="${patId}" width="46" height="46" patternUnits="userSpaceOnUse"><rect width="46" height="46" fill="${wf.swatchHex}"/><rect x="5" y="5" width="36" height="36" fill="none" stroke="${wfSec}" stroke-width="1.2"/></pattern>`;
    }
    if (wf.pattern === "sintered_marble") {
      return `<pattern id="${patId}" width="60" height="40" patternUnits="userSpaceOnUse"><rect width="60" height="40" fill="${wf.swatchHex}"/><path d="M0 12 Q20 4 40 18 T60 14" fill="none" stroke="${wfSec}" stroke-width="0.9" opacity="0.6"/></pattern>`;
    }
    if (wf.pattern === "vintage_brick") {
      return `<pattern id="${patId}" width="24" height="12" patternUnits="userSpaceOnUse"><rect width="24" height="12" fill="${wf.swatchHex}" opacity="0.28"/><path d="M0 6 H24 M12 0 V6 M0 6 V12 M24 6 V12" stroke="${wfSec}" stroke-width="0.9"/></pattern>`;
    }
    return `<pattern id="${patId}" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="${wf.swatchHex}" opacity="0.52"/></pattern>`;
  })();

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escapeXml(
      `${elev.roomName[lang]} ${elev.directionShort[lang]}`,
    )}">`,
  );
  parts.push(`<defs>${patternDef}<pattern id="${patId}-drop" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#E2E8F0"/><line x1="0" y1="0" x2="0" y2="8" stroke="#94A3B8" stroke-width="1.2"/></pattern></defs>`);

  // Clean blueprint sheet backdrop
  parts.push(`<rect width="${W}" height="${H}" fill="#FFFFFF" rx="8"/>`);
  parts.push(`<rect x="6" y="6" width="${W - 12}" height="${H - 12}" fill="none" stroke="#CBD5E1" stroke-width="1" rx="6"/>`);

  // Header strip
  const titleStr = `${elev.directionShort[lang]} · ${elev.roomName[lang]}`;
  const ceilInfoStr =
    elev.ceilingDropMm > 0
      ? lang === "en"
        ? `H=${elev.ceilingHeightMm}mm / Clear ${elev.clearCeilingHeightMm}mm (${elev.ceilingStyleLabel[lang]})`
        : `层高 H=${elev.ceilingHeightMm}mm / 吊顶净高 ${elev.clearCeilingHeightMm}mm · ${elev.ceilingStyleLabel[lang]}`
      : lang === "en"
        ? `H=${elev.ceilingHeightMm}mm · Flat Ceiling`
        : `层高 H=${elev.ceilingHeightMm}mm · 原顶平顶`;

  parts.push(`<text x="18" y="25" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="13" font-weight="700" fill="#0F172A">${escapeXml(titleStr)}</text>`);
  parts.push(`<text x="18" y="40" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="10.5" fill="#475569">${escapeXml(ceilInfoStr)}</text>`);

  // Wall finish badge top-right
  const finishText = `${wf.name[lang]} · ${wf.code}`;
  parts.push(`<rect x="${W - 228}" y="12" width="210" height="26" rx="5" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`);
  parts.push(`<rect x="${W - 220}" y="19" width="12" height="12" rx="2" fill="${wf.swatchHex}" stroke="#64748B" stroke-width="0.8"/>`);
  parts.push(`<text x="${W - 202}" y="29" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="10" font-weight="600" fill="#1E293B">${escapeXml(finishText.slice(0, 26))}</text>`);

  // Main wall rectangle with finish pattern fill
  parts.push(`<rect x="${x0.toFixed(1)}" y="${yCeil.toFixed(1)}" width="${wallPxW.toFixed(1)}" height="${wallPxH.toFixed(1)}" fill="url(#${patId})" stroke="#0F172A" stroke-width="2"/>`);

  // Dropped ceiling soffit band
  if (elev.ceilingDropMm > 0) {
    const dropPx = elev.ceilingDropMm * scale;
    parts.push(`<rect x="${x0.toFixed(1)}" y="${yCeil.toFixed(1)}" width="${wallPxW.toFixed(1)}" height="${dropPx.toFixed(1)}" fill="url(#${patId}-drop)" stroke="#334155" stroke-width="1.3"/>`);
    // Recessed cove step indicator line
    const stepInset = Math.min(wallPxW * 0.14, 34);
    if (wallPxW > 90) {
      parts.push(`<line x1="${(x0 + stepInset).toFixed(1)}" y1="${(yClearCeil - Math.min(8, dropPx * 0.35)).toFixed(1)}" x2="${(x0 + wallPxW - stepInset).toFixed(1)}" y2="${(yClearCeil - Math.min(8, dropPx * 0.35)).toFixed(1)}" stroke="#2563EB" stroke-width="1.2" stroke-dasharray="4 3"/>`);
    }
  }

  // Skirting line (80mm)
  const skirtY = sy(80);
  parts.push(`<line x1="${x0.toFixed(1)}" y1="${skirtY.toFixed(1)}" x2="${(x0 + wallPxW).toFixed(1)}" y2="${skirtY.toFixed(1)}" stroke="#94A3B8" stroke-width="0.9"/>`);

  // Furniture dashed silhouettes (background reference)
  for (const f of elev.furniture) {
    const fx = sx(f.s0Mm);
    const fw = Math.max(8, (f.s1Mm - f.s0Mm) * scale);
    const fy = sy(f.heightMm);
    const fh = f.heightMm * scale;
    parts.push(`<rect x="${fx.toFixed(1)}" y="${fy.toFixed(1)}" width="${fw.toFixed(1)}" height="${fh.toFixed(1)}" fill="${f.colorHex}" fill-opacity="0.16" stroke="#64748B" stroke-width="1" stroke-dasharray="4 3"/>`);
    if (fw > 42 && !opts.compact) {
      parts.push(`<text x="${(fx + fw / 2).toFixed(1)}" y="${(fy + 13).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#475569">${escapeXml(f.name[lang].slice(0, 10))}</text>`);
    }
  }

  // Wall-mounted custom cabinets with free-grid divisions & dimensions
  for (const cab of elev.cabinets) {
    const cx = sx(cab.s0Mm);
    const cw = Math.max(14, cab.widthMm * scale);
    const cy = sy(cab.topMm);
    const ch = cab.heightMm * scale;
    const kickPx = cab.toeKickMm * scale;
    parts.push(`<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" fill="${cab.colorHex}" fill-opacity="0.72" stroke="#1E293B" stroke-width="1.5"/>`);
    if (kickPx > 2) {
      parts.push(`<line x1="${cx.toFixed(1)}" y1="${(yFloor - kickPx).toFixed(1)}" x2="${(cx + cw).toFixed(1)}" y2="${(yFloor - kickPx).toFixed(1)}" stroke="#334155" stroke-width="1"/>`);
    }
    const cols = Math.max(1, cab.cols);
    for (let c = 1; c < cols; c++) {
      const lx = cx + (cw * c) / cols;
      parts.push(`<line x1="${lx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${(yFloor - kickPx).toFixed(1)}" stroke="#475569" stroke-width="0.9"/>`);
    }
    // Cabinet dimension badge
    const cabDim = `${cab.widthMm}×${cab.heightMm}`;
    parts.push(`<rect x="${(cx + cw / 2 - 34).toFixed(1)}" y="${(cy + ch / 2 - 9).toFixed(1)}" width="68" height="16" rx="3" fill="#FFFFFF" fill-opacity="0.9" stroke="#94A3B8" stroke-width="0.7"/>`);
    parts.push(`<text x="${(cx + cw / 2).toFixed(1)}" y="${(cy + ch / 2 + 2).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#0F172A">${escapeXml(cabDim)}</text>`);
  }

  // Openings (windows with mullions/transoms + doors with swing/sliding/invisible symbols)
  for (const op of elev.openings) {
    const ox = sx(op.s0Mm);
    const ow = Math.max(16, op.widthMm * scale);
    const oy = sy(op.topMm);
    const oh = Math.max(18, op.heightMm * scale);

    if (op.kind === "window") {
      parts.push(`<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(1)}" fill="#E0F2FE" stroke="${op.frameColor}" stroke-width="2.4"/>`);
      const cols = Math.max(1, op.mullionCols);
      for (let c = 1; c < cols; c++) {
        const mx = ox + (ow * c) / cols;
        parts.push(`<line x1="${mx.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${mx.toFixed(1)}" y2="${(oy + oh).toFixed(1)}" stroke="${op.frameColor}" stroke-width="1.6"/>`);
      }
      // Transom lines (top / bottom / both)
      const tPos = op.transomPosition ?? (op.transomRow ? "bottom" : undefined);
      if (tPos === "top" || tPos === "both") {
        const ty = oy + oh * 0.24;
        parts.push(`<line x1="${ox.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(ox + ow).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${op.frameColor}" stroke-width="1.5"/>`);
      }
      if (tPos === "bottom" || tPos === "both") {
        const by = oy + oh * 0.74;
        parts.push(`<line x1="${ox.toFixed(1)}" y1="${by.toFixed(1)}" x2="${(ox + ow).toFixed(1)}" y2="${by.toFixed(1)}" stroke="${op.frameColor}" stroke-width="1.5"/>`);
      }
      // Operable sash symbols (casement dashed triangle / sliding arrow)
      const colW = ow / cols;
      const sashes = Math.min(cols, Math.max(0, op.openingSashes));
      for (let s = 0; s < sashes; s++) {
        const colIdx = s === 0 ? 0 : s === 1 ? cols - 1 : Math.min(cols - 1, s);
        const cx0 = ox + colIdx * colW + 3;
        const cx1 = ox + (colIdx + 1) * colW - 3;
        const cy0 = oy + 3;
        const cy1 = oy + oh - 3;
        if (op.swingType === "sliding") {
          const midY = (cy0 + cy1) / 2;
          parts.push(`<line x1="${(cx0 + colW * 0.2).toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(cx1 - colW * 0.2).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="#0369A1" stroke-width="1.2"/>`);
          parts.push(`<polyline points="${(cx1 - colW * 0.28).toFixed(1)},${(midY - 3.5).toFixed(1)} ${(cx1 - colW * 0.2).toFixed(1)},${midY.toFixed(1)} ${(cx1 - colW * 0.28).toFixed(1)},${(midY + 3.5).toFixed(1)}" fill="none" stroke="#0369A1" stroke-width="1.2"/>`);
        } else {
          parts.push(`<polyline points="${cx0.toFixed(1)},${cy0.toFixed(1)} ${cx1.toFixed(1)},${((cy0 + cy1) / 2).toFixed(1)} ${cx0.toFixed(1)},${cy1.toFixed(1)}" fill="none" stroke="#0369A1" stroke-width="1.1" stroke-dasharray="4 3"/>`);
          if (op.swingType === "tilt_turn") {
            parts.push(`<polyline points="${cx0.toFixed(1)},${cy1.toFixed(1)} ${((cx0 + cx1) / 2).toFixed(1)},${cy0.toFixed(1)} ${cx1.toFixed(1)},${cy1.toFixed(1)}" fill="none" stroke="#0369A1" stroke-width="1" stroke-dasharray="3 3"/>`);
          }
        }
      }
      parts.push(`<text x="${(ox + ow / 2).toFixed(1)}" y="${(oy - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#0369A1">W ${op.widthMm}×${op.heightMm} (${cols}格)</text>`);
    } else {
      // Interior door
      const isInv = op.swingType === "invisible";
      const isFluted = op.openingKind === "fluted_glass_door";
      const doorFill = isInv ? wf.swatchHex : isFluted ? "#E2EEF4" : "#EFE6D8";
      const doorStroke = isInv ? "#475569" : op.frameColor;
      parts.push(`<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${ow.toFixed(1)}" height="${oh.toFixed(1)}" fill="${doorFill}" stroke="${doorStroke}" stroke-width="${isInv ? 1.4 : 2.2}" ${isInv ? 'stroke-dasharray="5 2"' : ""}/>`);
      if (isFluted) {
        const ribs = Math.max(4, Math.min(12, Math.floor(ow / 7)));
        for (let r = 1; r < ribs; r++) {
          const rx = ox + (ow * r) / ribs;
          parts.push(`<line x1="${rx.toFixed(1)}" y1="${(oy + 2).toFixed(1)}" x2="${rx.toFixed(1)}" y2="${(oy + oh - 2).toFixed(1)}" stroke="#94A3B8" stroke-width="0.7"/>`);
        }
      }
      if (op.swingType === "sliding" || op.swingType === "folding") {
        const cols = Math.max(2, op.mullionCols);
        for (let c = 1; c < cols; c++) {
          const mx = ox + (ow * c) / cols;
          parts.push(`<line x1="${mx.toFixed(1)}" y1="${oy.toFixed(1)}" x2="${mx.toFixed(1)}" y2="${(oy + oh).toFixed(1)}" stroke="${doorStroke}" stroke-width="1.3"/>`);
        }
        const midY = oy + oh * 0.5;
        parts.push(`<line x1="${(ox + ow * 0.25).toFixed(1)}" y1="${midY.toFixed(1)}" x2="${(ox + ow * 0.75).toFixed(1)}" y2="${midY.toFixed(1)}" stroke="#1E293B" stroke-width="1.2"/>`);
        parts.push(`<polyline points="${(ox + ow * 0.68).toFixed(1)},${(midY - 3.5).toFixed(1)} ${(ox + ow * 0.75).toFixed(1)},${midY.toFixed(1)} ${(ox + ow * 0.68).toFixed(1)},${(midY + 3.5).toFixed(1)}" fill="none" stroke="#1E293B" stroke-width="1.2"/>`);
      } else {
        // Swing dashed triangle + handle dot
        parts.push(`<polyline points="${(ox + 2).toFixed(1)},${(oy + 2).toFixed(1)} ${(ox + ow - 2).toFixed(1)},${(oy + oh / 2).toFixed(1)} ${(ox + 2).toFixed(1)},${(oy + oh - 2).toFixed(1)}" fill="none" stroke="#64748B" stroke-width="1" stroke-dasharray="4 3"/>`);
        parts.push(`<circle cx="${(ox + ow - 7).toFixed(1)}" cy="${(oy + oh * 0.54).toFixed(1)}" r="2.5" fill="#1E293B"/>`);
      }
      parts.push(`<text x="${(ox + ow / 2).toFixed(1)}" y="${(oy - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#334155">${escapeXml(`${op.label[lang]} ${op.widthMm}×${op.heightMm}`)}</text>`);
    }
  }

  // MEP 86-box sockets / switches / AC / water points with exact floor height mm leader lines
  let lastLabelX = -999;
  let staggerRow = 0;
  for (const pt of elev.mepPoints) {
    const px = sx(pt.sMm);
    const py = sy(pt.heightMm);
    // Dashed leader down to ±0.000 floor
    parts.push(`<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${px.toFixed(1)}" y2="${yFloor.toFixed(1)}" stroke="${pt.color}" stroke-width="1" stroke-dasharray="3 2" opacity="0.8"/>`);
    // 86 box / plumbing symbol
    if (pt.isPlumbing) {
      parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="5" fill="#EFF6FF" stroke="${pt.color}" stroke-width="1.8"/>`);
    } else {
      parts.push(`<rect x="${(px - 5).toFixed(1)}" y="${(py - 5).toFixed(1)}" width="10" height="10" rx="2" fill="#FFFFFF" stroke="${pt.color}" stroke-width="1.8"/>`);
      parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="1.8" fill="${pt.color}"/>`);
    }

    // Stagger overlapping height badges cleanly
    if (Math.abs(px - lastLabelX) < 58) {
      staggerRow = (staggerRow + 1) % 3;
    } else {
      staggerRow = 0;
    }
    lastLabelX = px;
    const tagY = Math.max(yClearCeil + 12, Math.min(yFloor - 14, py - 10 - staggerRow * 14));
    const tagText = `${pt.code} ${pt.heightMm}mm`;
    const tagW = Math.max(48, tagText.length * 5.6 + 8);
    const tagX = clamp(px - tagW / 2, x0 + 2, x0 + wallPxW - tagW - 2);
    parts.push(`<rect x="${tagX.toFixed(1)}" y="${(tagY - 9).toFixed(1)}" width="${tagW.toFixed(1)}" height="13" rx="3" fill="#FFFFFF" fill-opacity="0.95" stroke="${pt.color}" stroke-width="0.9"/>`);
    parts.push(`<text x="${(tagX + tagW / 2).toFixed(1)}" y="${(tagY + 0.5).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,SFMono-Regular,monospace" font-size="8.2" font-weight="700" fill="${pt.color}">${escapeXml(tagText)}</text>`);
  }

  // Left vertical dimension chain: Total height H & Clear ceiling height
  const dimLeftX = x0 - 22;
  parts.push(`<line x1="${dimLeftX.toFixed(1)}" y1="${yCeil.toFixed(1)}" x2="${dimLeftX.toFixed(1)}" y2="${yFloor.toFixed(1)}" stroke="#334155" stroke-width="1"/>`);
  parts.push(`<line x1="${(dimLeftX - 4).toFixed(1)}" y1="${yCeil.toFixed(1)}" x2="${(dimLeftX + 4).toFixed(1)}" y2="${yCeil.toFixed(1)}" stroke="#334155" stroke-width="1"/>`);
  parts.push(`<line x1="${(dimLeftX - 4).toFixed(1)}" y1="${yFloor.toFixed(1)}" x2="${(dimLeftX + 4).toFixed(1)}" y2="${yFloor.toFixed(1)}" stroke="#334155" stroke-width="1"/>`);
  parts.push(`<text x="${(dimLeftX - 7).toFixed(1)}" y="${((yCeil + yFloor) / 2).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="9.5" font-weight="700" fill="#0F172A" transform="rotate(-90 ${(dimLeftX - 7).toFixed(1)} ${((yCeil + yFloor) / 2).toFixed(1)})">H=${elev.ceilingHeightMm}mm</text>`);

  // Right elevation datum markers (+ceiling, +clear, ±0.000)
  const datumX = x0 + wallPxW + 8;
  parts.push(`<text x="${datumX.toFixed(1)}" y="${(yCeil + 3).toFixed(1)}" font-family="ui-monospace,monospace" font-size="8.5" fill="#475569">+${elev.ceilingHeightMm}</text>`);
  if (elev.ceilingDropMm > 0) {
    parts.push(`<line x1="${(x0 + wallPxW).toFixed(1)}" y1="${yClearCeil.toFixed(1)}" x2="${(datumX + 36).toFixed(1)}" y2="${yClearCeil.toFixed(1)}" stroke="#2563EB" stroke-width="0.9" stroke-dasharray="2 2"/>`);
    parts.push(`<text x="${datumX.toFixed(1)}" y="${(yClearCeil - 3).toFixed(1)}" font-family="ui-monospace,monospace" font-size="8.5" font-weight="700" fill="#2563EB">+${elev.clearCeilingHeightMm}</text>`);
  }
  parts.push(`<text x="${datumX.toFixed(1)}" y="${(yFloor + 3).toFixed(1)}" font-family="ui-monospace,monospace" font-size="8.5" font-weight="700" fill="#0F172A">±0.000</text>`);

  // Bottom wall width dimension line
  const dimBotY = yFloor + 24;
  parts.push(`<line x1="${x0.toFixed(1)}" y1="${yFloor.toFixed(1)}" x2="${x0.toFixed(1)}" y2="${(dimBotY + 5).toFixed(1)}" stroke="#64748B" stroke-width="0.8"/>`);
  parts.push(`<line x1="${(x0 + wallPxW).toFixed(1)}" y1="${yFloor.toFixed(1)}" x2="${(x0 + wallPxW).toFixed(1)}" y2="${(dimBotY + 5).toFixed(1)}" stroke="#64748B" stroke-width="0.8"/>`);
  parts.push(`<line x1="${x0.toFixed(1)}" y1="${dimBotY.toFixed(1)}" x2="${(x0 + wallPxW).toFixed(1)}" y2="${dimBotY.toFixed(1)}" stroke="#0F172A" stroke-width="1.2"/>`);
  parts.push(`<text x="${(x0 + wallPxW / 2).toFixed(1)}" y="${(dimBotY + 14).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10.5" font-weight="700" fill="#0F172A">W = ${elev.lengthMm} mm</text>`);

  // Legend footer
  const footerInfo =
    lang === "en"
      ? `Openings: ${elev.openings.length} · Cabinets: ${elev.cabinets.length} · MEP Points: ${elev.mepPoints.length} · Unit: mm`
      : `门窗洞口 ${elev.openings.length} · 定制柜 ${elev.cabinets.length} · 水电点位 ${elev.mepPoints.length} · 单位: mm`;
  parts.push(`<text x="18" y="${H - 14}" font-family="-apple-system,BlinkMacSystemFont,sans-serif" font-size="9.5" fill="#64748B">${escapeXml(footerInfo)}</text>`);
  parts.push(`</svg>`);
  return parts.join("");
}

/** Minimal DXF writer interface shared with dxfExport.ts and sheetPack.ts. */
export type ElevationDxfEmitter = {
  line: (layer: string, a: Pt, b: Pt) => void;
  lwpolyline: (layer: string, pts: Pt[], closed: boolean) => void;
  circle: (layer: string, center: Pt, radiusM: number) => void;
  text: (layer: string, pos: Pt, heightM: number, content: string, rotationDeg?: number) => void;
};

/**
 * Emit per-room 4-way (A/B/C/D) wall elevations onto CAD layers `A-ELEV` & `A-DIM`
 * positioned cleanly below the floor plan (`originX`, `originZ` in metres).
 */
export function emitRoomElevationsToDxf(
  roomElevations: RoomFourWayElevations[],
  dxf: ElevationDxfEmitter,
  opts: { originX: number; originZ: number; maxRooms?: number } = { originX: 0, originZ: 6 },
): { maxX: number; maxZ: number } {
  const roomsToEmit = roomElevations.slice(0, opts.maxRooms ?? 6);
  let curZ = opts.originZ;
  let maxX = opts.originX;

  for (const re of roomsToEmit) {
    let curX = opts.originX;
    let rowMaxH = 2.8;
    const roomAscii = re.roomName.en || re.roomId;

    for (const elev of re.ordered) {
      const wM = elev.lengthMm / 1000;
      const hM = elev.ceilingHeightMm / 1000;
      const dropM = elev.ceilingDropMm / 1000;
      rowMaxH = Math.max(rowMaxH, hM);

      // Wall outer outline (top = curZ, floor = curZ + hM)
      dxf.lwpolyline(
        "A-ELEV",
        [
          { x: curX, z: curZ },
          { x: curX + wM, z: curZ },
          { x: curX + wM, z: curZ + hM },
          { x: curX, z: curZ + hM },
        ],
        true,
      );

      // Ceiling soffit clear-height line
      if (dropM > 0.02) {
        dxf.line("A-ELEV", { x: curX, z: curZ + dropM }, { x: curX + wM, z: curZ + dropM });
        dxf.text("A-DIM", { x: curX + wM + 0.08, z: curZ + dropM }, 0.09, `CLG +${elev.clearCeilingHeightMm}mm`);
      }

      // Openings + mullions
      for (const op of elev.openings) {
        const ox0 = curX + op.s0Mm / 1000;
        const ox1 = curX + op.s1Mm / 1000;
        const ozTop = curZ + (elev.ceilingHeightMm - op.topMm) / 1000;
        const ozBot = curZ + (elev.ceilingHeightMm - op.bottomMm) / 1000;
        const layer = op.kind === "door" ? "A-DOOR" : "A-WIND";
        dxf.lwpolyline(
          layer,
          [
            { x: ox0, z: ozTop },
            { x: ox1, z: ozTop },
            { x: ox1, z: ozBot },
            { x: ox0, z: ozBot },
          ],
          true,
        );
        const cols = Math.max(1, op.mullionCols);
        for (let c = 1; c < cols; c++) {
          const mx = ox0 + ((ox1 - ox0) * c) / cols;
          dxf.line(layer, { x: mx, z: ozTop }, { x: mx, z: ozBot });
        }
      }

      // Cabinets
      for (const cab of elev.cabinets) {
        const cx0 = curX + cab.s0Mm / 1000;
        const cx1 = curX + cab.s1Mm / 1000;
        const czTop = curZ + (elev.ceilingHeightMm - cab.topMm) / 1000;
        const czBot = curZ + hM;
        dxf.lwpolyline(
          "A-ELEV",
          [
            { x: cx0, z: czTop },
            { x: cx1, z: czTop },
            { x: cx1, z: czBot },
            { x: cx0, z: czBot },
          ],
          true,
        );
      }

      // MEP points + mm height annotations
      for (const pt of elev.mepPoints) {
        const px = curX + pt.sMm / 1000;
        const pz = curZ + (elev.ceilingHeightMm - pt.heightMm) / 1000;
        dxf.circle("A-ELEV", { x: px, z: pz }, 0.045);
        dxf.line("A-DIM", { x: px, z: pz }, { x: px, z: curZ + hM });
        dxf.text("A-DIM", { x: px + 0.06, z: pz }, 0.075, `${pt.code} +${pt.heightMm}mm`);
      }

      // Title & width dim
      dxf.text(
        "A-ELEV",
        { x: curX, z: curZ - 0.16 },
        0.11,
        `${elev.dxfTag} ${roomAscii} W=${elev.lengthMm}mm H=${elev.ceilingHeightMm}mm (${elev.wallFinish.code})`,
      );
      dxf.line("A-DIM", { x: curX, z: curZ + hM + 0.22 }, { x: curX + wM, z: curZ + hM + 0.22 });
      dxf.text("A-DIM", { x: curX + wM / 2 - 0.25, z: curZ + hM + 0.36 }, 0.1, `${elev.lengthMm}mm`);

      curX += wM + 1.1;
      maxX = Math.max(maxX, curX);
    }

    curZ += rowMaxH + 1.3;
  }

  return { maxX, maxZ: curZ };
}

/** Generate a standalone parseable ASCII DXF document containing a room's 4-way A/B/C/D elevations. */
export function exportRoomElevationsDxf(roomElevations: RoomFourWayElevations[], title = "Room 4-Way Elevations"): string {
  const entities: string[] = [];
  const scale = 1000; // mm
  const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString();
  const push = (code: number, val: string | number) => {
    entities.push(String(code), typeof val === "number" ? fmt(val) : val);
  };
  const emitter: ElevationDxfEmitter = {
    line(layer, a, b) {
      push(0, "LINE");
      push(8, layer);
      push(10, a.x * scale);
      push(20, -a.z * scale);
      push(11, b.x * scale);
      push(21, -b.z * scale);
    },
    lwpolyline(layer, pts, closed) {
      push(0, "LWPOLYLINE");
      push(8, layer);
      push(90, pts.length);
      push(70, closed ? 1 : 0);
      for (const p of pts) {
        push(10, p.x * scale);
        push(20, -p.z * scale);
      }
    },
    circle(layer, c, r) {
      push(0, "CIRCLE");
      push(8, layer);
      push(10, c.x * scale);
      push(20, -c.z * scale);
      push(40, r * scale);
    },
    text(layer, pos, h, content) {
      const clean = sanitizeNeutralLabel(content).replace(/[\r\n\t]+/g, " ").trim();
      if (!clean) return;
      push(0, "TEXT");
      push(8, layer);
      push(10, pos.x * scale);
      push(20, -pos.z * scale);
      push(40, h * scale);
      push(1, clean);
    },
  };

  const bounds = emitRoomElevationsToDxf(roomElevations, emitter, { originX: 0, originZ: 0 });
  emitter.text("A-TITLE", { x: 0, z: -0.6 }, 0.16, `${title} | A-NORTH / B-SOUTH / C-EAST / D-WEST | UNIT: mm`);

  const layers = ["0", "A-ELEV", "A-DIM", "A-DOOR", "A-WIND", "A-TITLE"];
  const header: string[] = [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1015",
    "9", "$INSUNITS", "70", "4",
    "9", "$EXTMIN", "10", "0", "20", fmt(-bounds.maxZ * scale),
    "9", "$EXTMAX", "10", fmt(bounds.maxX * scale), "20", "1000",
    "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES",
    "0", "TABLE", "2", "LAYER", "70", String(layers.length),
    ...layers.flatMap((name, i) => ["0", "LAYER", "2", name, "70", "0", "62", String(i === 0 ? 7 : i + 1), "6", "CONTINUOUS"]),
    "0", "ENDTAB", "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES",
  ];
  return [...header, ...entities, "0", "ENDSEC", "0", "EOF", ""].join("\n");
}
