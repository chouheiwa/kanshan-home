// Homeowner-friendly tiling presets, room-kind defaults, unit formatting, and settings validation.
import { tr } from "../electric/labels";
import { object } from "../importPlan";
import type { Floorplan, I18n, Room, Units } from "../types";
import { IN_PER_M } from "../units";
import {
  DOOR_JOINTS,
  TILING_MATERIALS,
  TILING_PATTERNS,
  WALL_TILING_PATTERNS,
  type DoorJoint,
  type RoomFloorTiling,
  type TilingMaterial,
  type TilingPattern,
  type TilingSettings,
  type WallFaceTiling,
  type WallTilingPattern,
} from "./types";

export type TilingPreset = {
  id: string;
  role: "floor" | "wall";
  name: I18n;
  material: TilingMaterial;
  tileW: number; // mm
  tileH: number; // mm
  pattern: TilingPattern | WallTilingPattern;
  groutMm: number;
  groutColor: string;
  color: string;
  expansionGapMm: number;
  wastagePct: number;
  skirting: boolean;
  skirtingHeightMm: number;
  skirtingLenMm: number;
  pcsPerBox: number;
  kgPerM2: number;
  thicknessMm: number;
};

export const FLOOR_PRESETS: TilingPreset[] = [
  {
    id: "porcelain-800",
    role: "floor",
    name: tr("Warm Ivory Porcelain 800×800", "暖白柔光砖 800×800", "暖白柔光磚 800×800", "ウォームアイボリー磁器タイル 800×800"),
    material: "porcelain",
    tileW: 800,
    tileH: 800,
    pattern: "straight",
    groutMm: 2,
    groutColor: "#cfc9be",
    color: "#e8e3da",
    expansionGapMm: 3,
    wastagePct: 8,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 800,
    pcsPerBox: 3,
    kgPerM2: 22,
    thicknessMm: 10,
  },
  {
    id: "porcelain-600x1200",
    role: "floor",
    name: tr("Large-Format Matte Tile 600×1200", "大板柔光砖 600×1200", "大板柔光磚 600×1200", "大判マットタイル 600×1200"),
    material: "porcelain",
    tileW: 1200,
    tileH: 600,
    pattern: "straight",
    groutMm: 2,
    groutColor: "#c8c2b7",
    color: "#dfd9cf",
    expansionGapMm: 3,
    wastagePct: 10,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 1200,
    pcsPerBox: 2,
    kgPerM2: 23,
    thicknessMm: 10,
  },
  {
    id: "porcelain-750x1500",
    role: "floor",
    name: tr("Seamless Slab Tile 750×1500", "通铺大砖 750×1500", "通鋪大磚 750×1500", "大判スラブタイル 750×1500"),
    material: "porcelain",
    tileW: 1500,
    tileH: 750,
    pattern: "straight",
    groutMm: 1.5,
    groutColor: "#d0cbc2",
    color: "#e6e1d7",
    expansionGapMm: 3,
    wastagePct: 12,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 1500,
    pcsPerBox: 2,
    kgPerM2: 24,
    thicknessMm: 11,
  },
  {
    id: "ceramic-600",
    role: "floor",
    name: tr("Matte Ceramic Tile 600×600", "哑光地砖 600×600", "啞光地磚 600×600", "マットセラミック 600×600"),
    material: "ceramic",
    tileW: 600,
    tileH: 600,
    pattern: "straight",
    groutMm: 2.5,
    groutColor: "#c6c1b8",
    color: "#ddd8ce",
    expansionGapMm: 3,
    wastagePct: 8,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 600,
    pcsPerBox: 4,
    kgPerM2: 20,
    thicknessMm: 9.5,
  },
  {
    id: "wood-oak-1220x195",
    role: "floor",
    name: tr("Light Oak Wood Plank 1220×195", "浅橡木地板 1220×195", "淺橡木地板 1220×195", "ライトオークフローリング 1220×195"),
    material: "wood",
    tileW: 1220,
    tileH: 195,
    pattern: "stagger_369",
    groutMm: 0.5,
    groutColor: "#a8835c",
    color: "#cca47a",
    expansionGapMm: 8,
    wastagePct: 8,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 2400,
    pcsPerBox: 8,
    kgPerM2: 11,
    thicknessMm: 12,
  },
  {
    id: "wood-walnut-1220x195",
    role: "floor",
    name: tr("Warm Walnut Plank 1220×195", "暖胡桃木地板 1220×195", "暖胡桃木地板 1220×195", "ウォールナットフローリング 1220×195"),
    material: "wood",
    tileW: 1220,
    tileH: 195,
    pattern: "stagger_369",
    groutMm: 0.5,
    groutColor: "#6d4831",
    color: "#8f6346",
    expansionGapMm: 8,
    wastagePct: 8,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 2400,
    pcsPerBox: 8,
    kgPerM2: 11,
    thicknessMm: 12,
  },
  {
    id: "antislip-300",
    role: "floor",
    name: tr("Wet-Zone Anti-Slip 300×300", "厨卫防滑砖 300×300", "廚衛防滑磚 300×300", "水回り防滑タイル 300×300"),
    material: "ceramic",
    tileW: 300,
    tileH: 300,
    pattern: "straight",
    groutMm: 3,
    groutColor: "#b8bbb8",
    color: "#d4d7d4",
    expansionGapMm: 2,
    wastagePct: 10,
    skirting: false,
    skirtingHeightMm: 0,
    skirtingLenMm: 600,
    pcsPerBox: 11,
    kgPerM2: 18,
    thicknessMm: 8.5,
  },
  {
    id: "stone-terrazzo-600",
    role: "floor",
    name: tr("Terrazzo Stone Tile 600×600", "水磨石砖 600×600", "水磨石磚 600×600", "テラゾータイル 600×600"),
    material: "stone",
    tileW: 600,
    tileH: 600,
    pattern: "straight",
    groutMm: 2,
    groutColor: "#c5c0b7",
    color: "#dcd8d0",
    expansionGapMm: 3,
    wastagePct: 10,
    skirting: true,
    skirtingHeightMm: 80,
    skirtingLenMm: 600,
    pcsPerBox: 4,
    kgPerM2: 24,
    thicknessMm: 12,
  },
];

export const WALL_PRESETS: TilingPreset[] = [
  {
    id: "wall-300x600",
    role: "wall",
    name: tr("Warm White Wall Tile 300×600", "暖白厨卫墙砖 300×600", "暖白廚衛牆磚 300×600", "ウォームホワイト壁タイル 300×600"),
    material: "ceramic",
    tileW: 600,
    tileH: 300,
    pattern: "straight",
    groutMm: 2,
    groutColor: "#d6d3cc",
    color: "#f2efe9",
    expansionGapMm: 0,
    wastagePct: 10,
    skirting: false,
    skirtingHeightMm: 0,
    skirtingLenMm: 0,
    pcsPerBox: 8,
    kgPerM2: 16,
    thicknessMm: 8,
  },
  {
    id: "wall-400x800",
    role: "wall",
    name: tr("Matte Stone Wall Tile 400×800", "哑光石纹墙砖 400×800", "啞光石紋牆磚 400×800", "マットストーン壁タイル 400×800"),
    material: "porcelain",
    tileW: 800,
    tileH: 400,
    pattern: "straight",
    groutMm: 2,
    groutColor: "#cbc6bd",
    color: "#e7e2d9",
    expansionGapMm: 0,
    wastagePct: 10,
    skirting: false,
    skirtingHeightMm: 0,
    skirtingLenMm: 0,
    pcsPerBox: 5,
    kgPerM2: 19,
    thicknessMm: 9,
  },
  {
    id: "wall-600x1200",
    role: "wall",
    name: tr("Large Wall Slab 600×1200", "中板墙砖 600×1200", "中板牆磚 600×1200", "大判壁タイル 600×1200"),
    material: "porcelain",
    tileW: 1200,
    tileH: 600,
    pattern: "straight",
    groutMm: 1.5,
    groutColor: "#ccc7be",
    color: "#ebe6dd",
    expansionGapMm: 0,
    wastagePct: 12,
    skirting: false,
    skirtingHeightMm: 0,
    skirtingLenMm: 0,
    pcsPerBox: 2,
    kgPerM2: 22,
    thicknessMm: 10,
  },
  {
    id: "wallboard-1200x2400",
    role: "wall",
    name: tr("Moisture-Proof Wallboard 1200×2400", "防潮护墙板 1200×2400", "防潮護牆板 1200×2400", "防湿ウォールパネル 1200×2400"),
    material: "wallboard",
    tileW: 1200,
    tileH: 2400,
    pattern: "straight",
    groutMm: 1,
    groutColor: "#c8b8a6",
    color: "#e5d9c9",
    expansionGapMm: 0,
    wastagePct: 8,
    skirting: false,
    skirtingHeightMm: 0,
    skirtingLenMm: 0,
    pcsPerBox: 2,
    kgPerM2: 10,
    thicknessMm: 8,
  },
];

export const ALL_TILING_PRESETS: TilingPreset[] = [...FLOOR_PRESETS, ...WALL_PRESETS];

export function findTilingPreset(id?: string): TilingPreset | undefined {
  if (!id) return undefined;
  return ALL_TILING_PRESETS.find((p) => p.id === id);
}

export function floorFromPreset(preset: TilingPreset): RoomFloorTiling {
  return {
    material: preset.material,
    presetId: preset.id,
    tileW: preset.tileW,
    tileH: preset.tileH,
    pattern: (TILING_PATTERNS.includes(preset.pattern as TilingPattern) ? preset.pattern : "straight") as TilingPattern,
    groutMm: preset.groutMm,
    groutColor: preset.groutColor,
    color: preset.color,
    expansionGapMm: preset.expansionGapMm,
    wastagePct: preset.wastagePct,
    skirting: preset.skirting,
    skirtingHeightMm: preset.skirtingHeightMm,
    skirtingLenMm: preset.skirtingLenMm,
    pcsPerBox: preset.pcsPerBox,
    kgPerM2: preset.kgPerM2,
    thicknessMm: preset.thicknessMm,
  };
}

export function wallFromPreset(preset: TilingPreset, enabled = true): WallFaceTiling {
  return {
    enabled,
    material: preset.material,
    presetId: preset.id,
    tileW: preset.tileW,
    tileH: preset.tileH,
    pattern: (WALL_TILING_PATTERNS.includes(preset.pattern as WallTilingPattern) ? preset.pattern : "straight") as WallTilingPattern,
    groutMm: preset.groutMm,
    groutColor: preset.groutColor,
    color: preset.color,
    bottomM: 0,
    wastagePct: preset.wastagePct,
    pcsPerBox: preset.pcsPerBox,
    kgPerM2: preset.kgPerM2,
    thicknessMm: preset.thicknessMm,
  };
}

export function defaultWastageForPattern(pattern: TilingPattern | WallTilingPattern): number {
  if (pattern === "diagonal") return 15;
  if (pattern === "brick" || pattern === "vbrick" || pattern === "stagger_369") return 10;
  return 8;
}

export function defaultRoomFloorTiling(kind: Room["kind"]): RoomFloorTiling {
  if (kind === "bedroom") return floorFromPreset(findTilingPreset("wood-oak-1220x195")!);
  if (kind === "bathroom") return floorFromPreset(findTilingPreset("antislip-300")!);
  if (kind === "balcony") {
    return { ...floorFromPreset(findTilingPreset("antislip-300")!), color: "#c9c5bc", groutColor: "#a8a49c" };
  }
  if (kind === "kitchen") return floorFromPreset(findTilingPreset("ceramic-600")!);
  // living / other (hallway, dining, study): continuous 800×800 warm porcelain
  return floorFromPreset(findTilingPreset("porcelain-800")!);
}

export function defaultWallFaceTiling(kind: Room["kind"]): WallFaceTiling {
  if (kind === "bathroom") return wallFromPreset(findTilingPreset("wall-300x600")!, true);
  if (kind === "kitchen") return wallFromPreset(findTilingPreset("wall-400x800")!, true);
  return wallFromPreset(findTilingPreset("wall-300x600")!, false);
}

export function isWetRoom(kind?: Room["kind"]): boolean {
  return kind === "bathroom" || kind === "balcony";
}

export function specsCompatibleForContinuous(a: RoomFloorTiling, b: RoomFloorTiling): boolean {
  return (
    a.material === b.material &&
    a.tileW === b.tileW &&
    a.tileH === b.tileH &&
    a.pattern === b.pattern &&
    Math.abs(a.groutMm - b.groutMm) < 0.01 &&
    (a.rotationDeg ?? 0) === (b.rotationDeg ?? 0)
  );
}

export function defaultDoorJoint(roomA: Room, roomB: Room | undefined, specA: RoomFloorTiling, specB?: RoomFloorTiling): DoorJoint {
  if (!roomB || !specB) return "threshold";
  if (isWetRoom(roomA.kind) || isWetRoom(roomB.kind)) return "threshold";
  if (specsCompatibleForContinuous(specA, specB)) return "continuous";
  if (specA.material === "wood" || specB.material === "wood") return "strip";
  return "threshold";
}

/** Generate complete sensible C-end defaults for every room and interior door of a floorplan. */
export function defaultTilingSettings(fp: Floorplan): TilingSettings {
  const rooms: Record<string, RoomFloorTiling> = {};
  const walls: Record<string, WallFaceTiling> = {};
  for (const r of fp.rooms) {
    rooms[r.id] = defaultRoomFloorTiling(r.kind);
    if (r.kind === "bathroom" || r.kind === "kitchen") {
      walls[r.id] = defaultWallFaceTiling(r.kind);
    }
  }
  return { rooms, walls, doors: {}, kerfMm: 3, minOffcutMm: 40 };
}

/** Format a tile dimension pair in metric (mm) or imperial (in). */
export function fmtTileSize(wMm: number, hMm: number, units: Units): string {
  if (units === "imperial") {
    const wi = Math.round((wMm / 1000) * IN_PER_M * 10) / 10;
    const hi = Math.round((hMm / 1000) * IN_PER_M * 10) / 10;
    return `${wi} × ${hi} in`;
  }
  return `${Math.round(wMm)}×${Math.round(hMm)} mm`;
}

export const MATERIAL_LABEL: Record<TilingMaterial, I18n> = {
  ceramic: tr("Ceramic tile", "瓷砖", "瓷磚", "セラミックタイル"),
  porcelain: tr("Porcelain tile", "玻化 / 柔光砖", "玻化 / 柔光磚", "磁器質タイル"),
  wood: tr("Wood plank", "木地板", "木地板", "木質フローリング"),
  stone: tr("Stone / Terrazzo", "石材 / 水磨石", "石材 / 水磨石", "石材・テラゾー"),
  wallboard: tr("Wallboard", "护墙板", "護牆板", "ウォールパネル"),
};

export const PATTERN_LABEL: Record<TilingPattern | WallTilingPattern, I18n> = {
  straight: tr("Straight grid", "正铺（直铺）", "正鋪（直鋪）", "芋目地（ストレート）"),
  brick: tr("Brick 1/2 stagger", "工字铺（1/2 错缝）", "工字鋪（1/2 錯縫）", "馬目地（1/2 ずらし）"),
  stagger_369: tr("369 1/3 stagger", "369 步步高（1/3 错缝）", "369 步步高（1/3 錯縫）", "1/3 ずらし（369）"),
  diagonal: tr("Diagonal 45°", "菱形斜铺 45°", "菱形斜鋪 45°", "斜め貼り 45°"),
  vbrick: tr("Vertical brick", "竖向工字铺", "豎向工字鋪", "縦馬目地"),
};

export const DOOR_JOINT_LABEL: Record<DoorJoint, I18n> = {
  continuous: tr("Continuous", "通铺（不断缝）", "通鋪（不斷縫）", "連続貼り（見切りなし）"),
  threshold: tr("Threshold stone", "过门石", "過門石", "沓摺り石（敷居石）"),
  align: tr("Aligned seam", "对缝衔接", "對縫銜接", "目地合わせ"),
  strip: tr("Transition strip", "压边条 / 收口条", "壓邊條 / 收口條", "見切り材（トリム）"),
  hard: tr("Hard butt joint", "直接硬拼", "直接硬拼", "突き付け"),
};

// ---------- Validation & Merge (used by PATCH /api/designs/[id] & agent tools) ----------

const HEX_RX = /^#[0-9a-f]{6}$/i;
const clampNum = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

function sanitizeRoomSpec(raw: unknown, fallback: RoomFloorTiling): RoomFloorTiling {
  const o = object(raw);
  const preset = typeof o.presetId === "string" ? findTilingPreset(o.presetId) : undefined;
  const base = preset && preset.role === "floor" ? floorFromPreset(preset) : fallback;
  const material = TILING_MATERIALS.includes(o.material as TilingMaterial) ? (o.material as TilingMaterial) : base.material;
  const pattern = TILING_PATTERNS.includes(o.pattern as TilingPattern) ? (o.pattern as TilingPattern) : base.pattern;
  return {
    material,
    ...(typeof o.presetId === "string" ? { presetId: o.presetId.slice(0, 48) } : base.presetId ? { presetId: base.presetId } : {}),
    tileW: Math.round(clampNum(o.tileW, 50, 3000, base.tileW)),
    tileH: Math.round(clampNum(o.tileH, 50, 3000, base.tileH)),
    pattern,
    groutMm: Math.round(clampNum(o.groutMm, 0, 15, base.groutMm) * 10) / 10,
    groutColor: typeof o.groutColor === "string" && HEX_RX.test(o.groutColor) ? o.groutColor.toLowerCase() : base.groutColor,
    color: typeof o.color === "string" && HEX_RX.test(o.color) ? o.color.toLowerCase() : base.color,
    ...(typeof o.originX === "number" && Number.isFinite(o.originX) ? { originX: Math.round(o.originX * 1000) / 1000 } : base.originX !== undefined ? { originX: base.originX } : {}),
    ...(typeof o.originZ === "number" && Number.isFinite(o.originZ) ? { originZ: Math.round(o.originZ * 1000) / 1000 } : base.originZ !== undefined ? { originZ: base.originZ } : {}),
    ...(typeof o.rotationDeg === "number" && Number.isFinite(o.rotationDeg) ? { rotationDeg: Math.round(o.rotationDeg) % 360 } : base.rotationDeg ? { rotationDeg: base.rotationDeg } : {}),
    expansionGapMm: Math.round(clampNum(o.expansionGapMm, 0, 25, base.expansionGapMm ?? (material === "wood" ? 8 : 3)) * 10) / 10,
    wastagePct: Math.round(clampNum(o.wastagePct, 0, 40, base.wastagePct ?? defaultWastageForPattern(pattern)) * 10) / 10,
    skirting: typeof o.skirting === "boolean" ? o.skirting : base.skirting ?? (material !== "ceramic" || true),
    skirtingHeightMm: Math.round(clampNum(o.skirtingHeightMm, 0, 250, base.skirtingHeightMm ?? 80)),
    skirtingLenMm: Math.round(clampNum(o.skirtingLenMm, 200, 3000, base.skirtingLenMm ?? (material === "wood" ? 2400 : 800))),
    pcsPerBox: Math.max(1, Math.round(clampNum(o.pcsPerBox, 1, 100, base.pcsPerBox ?? 4))),
    kgPerM2: Math.round(clampNum(o.kgPerM2, 2, 80, base.kgPerM2 ?? (material === "wood" ? 11 : 21)) * 10) / 10,
    thicknessMm: Math.round(clampNum(o.thicknessMm, 3, 40, base.thicknessMm ?? 10) * 10) / 10,
  };
}

function sanitizeWallSpec(raw: unknown, fallback: WallFaceTiling): WallFaceTiling {
  const o = object(raw);
  const preset = typeof o.presetId === "string" ? findTilingPreset(o.presetId) : undefined;
  const base = preset && preset.role === "wall" ? wallFromPreset(preset, fallback.enabled) : fallback;
  const material = TILING_MATERIALS.includes(o.material as TilingMaterial) ? (o.material as TilingMaterial) : base.material;
  const pattern = WALL_TILING_PATTERNS.includes(o.pattern as WallTilingPattern) ? (o.pattern as WallTilingPattern) : base.pattern;
  const bottomM = Math.round(clampNum(o.bottomM, 0, 3.5, base.bottomM ?? 0) * 100) / 100;
  const topM = o.topM === undefined || o.topM === null ? base.topM : Math.round(clampNum(o.topM, bottomM + 0.1, 4.5, base.topM ?? 2.6) * 100) / 100;
  return {
    enabled: typeof o.enabled === "boolean" ? o.enabled : base.enabled,
    material,
    ...(typeof o.presetId === "string" ? { presetId: o.presetId.slice(0, 48) } : base.presetId ? { presetId: base.presetId } : {}),
    tileW: Math.round(clampNum(o.tileW, 50, 3000, base.tileW)),
    tileH: Math.round(clampNum(o.tileH, 50, 3000, base.tileH)),
    pattern,
    groutMm: Math.round(clampNum(o.groutMm, 0, 15, base.groutMm) * 10) / 10,
    groutColor: typeof o.groutColor === "string" && HEX_RX.test(o.groutColor) ? o.groutColor.toLowerCase() : base.groutColor,
    color: typeof o.color === "string" && HEX_RX.test(o.color) ? o.color.toLowerCase() : base.color,
    bottomM,
    ...(topM !== undefined ? { topM } : {}),
    wastagePct: Math.round(clampNum(o.wastagePct, 0, 40, base.wastagePct ?? defaultWastageForPattern(pattern)) * 10) / 10,
    pcsPerBox: Math.max(1, Math.round(clampNum(o.pcsPerBox, 1, 100, base.pcsPerBox ?? 6))),
    kgPerM2: Math.round(clampNum(o.kgPerM2, 2, 80, base.kgPerM2 ?? 18) * 10) / 10,
    thicknessMm: Math.round(clampNum(o.thicknessMm, 3, 30, base.thicknessMm ?? 9) * 10) / 10,
  };
}

/** Validate and merge a partial/full TilingSettings patch against the floorplan's rooms and doors. */
export function mergeTilingSettings(base: TilingSettings | undefined, input: unknown, fp: Floorplan): TilingSettings {
  const raw = object(input);
  const roomMap = new Map(fp.rooms.map((r) => [r.id, r]));
  const doorIds = new Set(fp.doors.map((d) => d.id));
  const out: TilingSettings = {
    rooms: { ...(base?.rooms ?? {}) },
    walls: { ...(base?.walls ?? {}) },
    doors: { ...(base?.doors ?? {}) },
    kerfMm: base?.kerfMm ?? 3,
    minOffcutMm: base?.minOffcutMm ?? 40,
  };

  // Prune stale room / door IDs not present in the current floorplan
  for (const id of Object.keys(out.rooms!)) if (!roomMap.has(id)) delete out.rooms![id];
  for (const id of Object.keys(out.walls!)) if (!roomMap.has(id)) delete out.walls![id];
  for (const id of Object.keys(out.doors!)) if (!doorIds.has(id)) delete out.doors![id];

  if (raw.kerfMm !== undefined) out.kerfMm = Math.round(clampNum(raw.kerfMm, 0, 15, 3) * 10) / 10;
  if (raw.minOffcutMm !== undefined) out.minOffcutMm = Math.round(clampNum(raw.minOffcutMm, 10, 300, 40));

  if (raw.rooms !== undefined) {
    const roomsIn = object(raw.rooms);
    for (const [roomId, spec] of Object.entries(roomsIn)) {
      const room = roomMap.get(roomId);
      if (!room) continue;
      if (spec === null) {
        delete out.rooms![roomId];
      } else {
        const fb = out.rooms![roomId] ?? defaultRoomFloorTiling(room.kind);
        out.rooms![roomId] = sanitizeRoomSpec(spec, fb);
      }
    }
  }

  if (raw.walls !== undefined) {
    const wallsIn = object(raw.walls);
    for (const [roomId, spec] of Object.entries(wallsIn)) {
      const room = roomMap.get(roomId);
      if (!room) continue;
      if (spec === null) {
        delete out.walls![roomId];
      } else {
        const fb = out.walls![roomId] ?? defaultWallFaceTiling(room.kind);
        out.walls![roomId] = sanitizeWallSpec(spec, fb);
      }
    }
  }

  if (raw.doors !== undefined) {
    const doorsIn = object(raw.doors);
    for (const [doorId, joint] of Object.entries(doorsIn)) {
      if (!doorIds.has(doorId)) continue;
      if (joint === null) delete out.doors![doorId];
      else if (DOOR_JOINTS.includes(joint as DoorJoint)) out.doors![doorId] = joint as DoorJoint;
    }
  }

  return out;
}
