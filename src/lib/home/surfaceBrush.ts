// Item #168 (Kujiale Tier 1): Single-Surface Wall & Floor "Material Eyedropper + Material Brush" Engine
// Supports per-wall (`roomId:wallIndex`) and per-room-floor (`roomId`) overrides with realistic Chinese paint codes,
// accent wall textures (fluted wood slats, microcement, marble slab, wainscoting, vintage brick, fabric),
// and Chevron (12% waste) / Herringbone (10% waste) / Large-Format Tile / Terrazzo / Checkerboard floors.
import { tr } from "./electric/labels";
import { WALL_H } from "./geometry";
import { polygonArea } from "./importPlan";
import type { Floorplan, I18n, Lang } from "./types";

export type SurfaceTargetKind = "wall" | "floor";
export type SurfaceMaterialCategory = "wall_paint" | "wall_feature" | "floor_wood" | "floor_tile";
export type SurfacePatternKind =
  | "matte_paint"
  | "fluted_wood"
  | "microcement"
  | "sintered_marble"
  | "french_moulding"
  | "vintage_brick"
  | "warm_fabric"
  | "chevron_wood"
  | "herringbone_wood"
  | "large_tile_750x1500"
  | "terrazzo"
  | "checkerboard";

export type SurfaceMaterialSpec = {
  id: string;
  target: SurfaceTargetKind;
  category: SurfaceMaterialCategory;
  pattern: SurfacePatternKind;
  name: I18n;
  brandCode?: string;
  swatchHex: string;
  secondaryHex?: string;
  /** Material wastage percentage (e.g. 0.12 = 12% for Chevron, 0.10 = 10% for Herringbone, 0.05 = 5% standard). */
  wastagePct: number;
  /** Material + installation reference unit price (CNY / m²). */
  unitPriceCnyM2: number;
  /** Short badge tag for UI pills. */
  tag: I18n;
  /** Search keywords for AI tool natural-language matching. */
  keywords: string[];
};

export const BASELINE_FLOOR_WASTAGE_PCT = 0.05;

export const SURFACE_MATERIALS: readonly SurfaceMaterialSpec[] = [
  // ---------- 1. 热门乳胶漆色号 (Wall Paint) ----------
  {
    id: "paint-nippon-coco-milk",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Nippon Cocoa Milk", "立邦·可可蛋奶", "立邦·可可蛋奶", "ニッポン・ココアエッグミルク"),
    brandCode: "NN0930-4",
    swatchHex: "#E8DDD0",
    wastagePct: 0.05,
    unitPriceCnyM2: 52,
    tag: tr("Creamy Warm", "奶油风顶流", "奶油風頂流", "クリーム人気"),
    keywords: ["可可蛋奶", "nn0930", "立邦", "奶油", "cocoa", "coco"],
  },
  {
    id: "paint-dulux-apricot-gray",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Dulux Apricot Gray", "多乐士·杏子灰", "多樂士·杏子灰", "デュラックス・アプリコットグレー"),
    brandCode: "20YY 69/088",
    swatchHex: "#DDD4C6",
    wastagePct: 0.05,
    unitPriceCnyM2: 56,
    tag: tr("Warm Greige", "原木百搭王", "原木百搭王", "定番グレージュ"),
    keywords: ["杏子灰", "20yy", "多乐士", "apricot", "dulux"],
  },
  {
    id: "paint-nippon-space-walk",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Nippon Space Walk", "立邦·太空漫步", "立邦·太空漫步", "ニッポン・スペースウォーク"),
    brandCode: "NN0037-4",
    swatchHex: "#CDD2D6",
    wastagePct: 0.05,
    unitPriceCnyM2: 52,
    tag: tr("Cool Minimal", "现代极简灰", "現代極簡灰", "クールグレー"),
    keywords: ["太空漫步", "nn0037", "现代灰", "space walk"],
  },
  {
    id: "paint-nippon-milk-coffee",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Nippon Milk Coffee", "立邦·奶咖", "立邦·奶咖", "ニッポン・カフェオレ"),
    brandCode: "NN3401-4",
    swatchHex: "#D2BFA9",
    wastagePct: 0.05,
    unitPriceCnyM2: 54,
    tag: tr("Cozy Latte", "温柔复古咖", "溫柔復古咖", "ラテブラウン"),
    keywords: ["奶咖", "nn3401", "milk coffee", "latte"],
  },
  {
    id: "paint-dulux-pearl-white",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Dulux Pearl White", "多乐士·珍珠白", "多樂士·珍珠白", "デュラックス・パールホワイト"),
    brandCode: "30GY 88/014",
    swatchHex: "#F4F2EC",
    wastagePct: 0.05,
    unitPriceCnyM2: 48,
    tag: tr("Crisp White", "显大百搭白", "顯大百搭白", "パール白"),
    keywords: ["珍珠白", "pearl white", "白墙"],
  },
  {
    id: "paint-nippon-ru-kiln",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Nippon Ru Kiln", "立邦·汝窑", "立邦·汝窯", "ニッポン・汝窯"),
    brandCode: "NN1370-4",
    swatchHex: "#DED6CB",
    wastagePct: 0.05,
    unitPriceCnyM2: 54,
    tag: tr("Wabi-Sabi", "侘寂暖陶灰", "侘寂暖陶灰", "侘寂グレージュ"),
    keywords: ["汝窑", "nn1370", "ru kiln", "侘寂"],
  },
  {
    id: "paint-morandi-sage",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Morandi Sage Green", "莫兰迪鼠尾草绿", "莫蘭迪鼠尾草綠", "モランディ・セージグリーン"),
    brandCode: "GN-3012",
    swatchHex: "#AEBCAE",
    wastagePct: 0.06,
    unitPriceCnyM2: 60,
    tag: tr("Accent Paint", "床头治愈绿", "床頭治癒綠", "アクセント緑"),
    keywords: ["鼠尾草", "莫兰迪", "绿", "sage", "green"],
  },
  {
    id: "paint-deep-haze-blue",
    target: "wall",
    category: "wall_paint",
    pattern: "matte_paint",
    name: tr("Deep Sea Haze Blue", "深海雾霾蓝", "深海霧霾藍", "ディープヘイズブルー"),
    brandCode: "BL-4208",
    swatchHex: "#6F869A",
    wastagePct: 0.06,
    unitPriceCnyM2: 62,
    tag: tr("Calm Blue", "书房沉静蓝", "書房沉靜藍", "ブルーグレー"),
    keywords: ["雾霾蓝", "深海蓝", "蓝", "haze blue", "blue"],
  },

  // ---------- 2. 网红背景墙饰面 (Feature Wall Finishes) ----------
  {
    id: "wall-fluted-oak-slats",
    target: "wall",
    category: "wall_feature",
    pattern: "fluted_wood",
    name: tr("Natural Oak Fluted Slats", "原木竖向木格栅", "原木豎向木格柵", "無垢オーク縦ルーバー"),
    brandCode: "WPC-OAK-24",
    swatchHex: "#C59663",
    secondaryHex: "#8C6139",
    wastagePct: 0.08,
    unitPriceCnyM2: 268,
    tag: tr("3D Relief", "立体凹凸格栅", "立體凹凸格柵", "立体ルーバー"),
    keywords: ["木格栅", "格栅", "木饰面", "原木格栅", "fluted", "slats", "wood wall"],
  },
  {
    id: "wall-microcement-matte",
    target: "wall",
    category: "wall_feature",
    pattern: "microcement",
    name: tr("Matte Microcement Art Paint", "微水泥哑光艺术漆", "微水泥啞光藝術漆", "マイクロセメント塗壁"),
    brandCode: "MC-WARM-02",
    swatchHex: "#CFC9BE",
    secondaryHex: "#B5AEA2",
    wastagePct: 0.06,
    unitPriceCnyM2: 210,
    tag: tr("Seamless", "侘寂一体质感", "侘寂一體質感", "シームレス"),
    keywords: ["微水泥", "艺术漆", "microcement", "cement"],
  },
  {
    id: "wall-calacatta-marble-slab",
    target: "wall",
    category: "wall_feature",
    pattern: "sintered_marble",
    name: tr("Fishbelly White Sintered Slab", "鱼肚白岩板大理石", "魚肚白岩板大理石", "カラカッタ大判岩板"),
    brandCode: "SLAB-1200x2400",
    swatchHex: "#F2F1EE",
    secondaryHex: "#B8B4AC",
    wastagePct: 0.10,
    unitPriceCnyM2: 460,
    tag: tr("Luxury TV Wall", "大宅电视墙", "大宅電視牆", "大理石岩板"),
    keywords: ["岩板", "大理石", "鱼肚白", "marble", "slab", "calacatta"],
  },
  {
    id: "wall-french-wainscoting",
    target: "wall",
    category: "wall_feature",
    pattern: "french_moulding",
    name: tr("French Gypsum Moulding Panel", "法式石膏线护墙板", "法式石膏線護牆板", "フレンチモールディング腰壁"),
    brandCode: "PU-FR-08",
    swatchHex: "#F1ECE3",
    secondaryHex: "#DCD4C6",
    wastagePct: 0.08,
    unitPriceCnyM2: 235,
    tag: tr("French Chic", "法式奶油护墙", "法式奶油護牆", "フレンチ"),
    keywords: ["护墙板", "石膏线", "法式", "moulding", "wainscot", "french"],
  },
  {
    id: "wall-vintage-red-brick",
    target: "wall",
    category: "wall_feature",
    pattern: "vintage_brick",
    name: tr("Vintage Red Brick / Culture Stone", "复古红砖 / 文化石", "復古紅磚 / 文化石", "ヴィンテージ赤レンガ"),
    brandCode: "BRK-1920",
    swatchHex: "#A6533C",
    secondaryHex: "#C9BFB2",
    wastagePct: 0.08,
    unitPriceCnyM2: 195,
    tag: tr("Industrial Loft", "复古文化砖", "復古文化磚", "レンガ壁"),
    keywords: ["红砖", "文化石", "复古砖", "brick", "loft"],
  },
  {
    id: "wall-warm-gray-fabric",
    target: "wall",
    category: "wall_feature",
    pattern: "warm_fabric",
    name: tr("Warm Gray Woven Wallcovering", "暖灰布纹墙布", "暖灰布紋牆布", "ウォームグレー織物クロス"),
    brandCode: "TEX-LN-88",
    swatchHex: "#D6CFC5",
    secondaryHex: "#BEB5A8",
    wastagePct: 0.07,
    unitPriceCnyM2: 128,
    tag: tr("Acoustic Soft", "无缝素色墙布", "無縫素色牆布", "布クロス"),
    keywords: ["墙布", "布纹", "暖灰墙布", "fabric", "linen", "wallcovering"],
  },

  // ---------- 3. 地面铺贴与高端地板拼法 (Floor Materials & Patterns) ----------
  {
    id: "floor-chevron-oak",
    target: "floor",
    category: "floor_wood",
    pattern: "chevron_wood",
    name: tr("French Chevron (Natural Oak)", "法式鱼骨拼（原木色）", "法式魚骨拼（原木色）", "フレンチヘリンボーン（オーク）"),
    brandCode: "CHV-OAK-45°",
    swatchHex: "#C99F72",
    secondaryHex: "#9F744A",
    wastagePct: 0.12,
    unitPriceCnyM2: 398,
    tag: tr("12% Waste", "鱼骨拼 · 12%损耗", "魚骨拼 · 12%損耗", "ロス率12%"),
    keywords: ["鱼骨拼", "法式鱼骨", "原木鱼骨", "chevron", "oak chevron"],
  },
  {
    id: "floor-chevron-walnut",
    target: "floor",
    category: "floor_wood",
    pattern: "chevron_wood",
    name: tr("French Chevron (Smoked Walnut)", "法式鱼骨拼（烟熏胡桃色）", "法式魚骨拼（煙燻胡桃色）", "フレンチヘリンボーン（ウォールナット）"),
    brandCode: "CHV-WAL-45°",
    swatchHex: "#6D4A34",
    secondaryHex: "#493020",
    wastagePct: 0.12,
    unitPriceCnyM2: 438,
    tag: tr("12% Waste", "鱼骨拼 · 12%损耗", "魚骨拼 · 12%損耗", "ロス率12%"),
    keywords: ["胡桃鱼骨", "烟熏胡桃", "深色鱼骨", "walnut chevron", "smoked walnut"],
  },
  {
    id: "floor-herringbone-warm-oak",
    target: "floor",
    category: "floor_wood",
    pattern: "herringbone_wood",
    name: tr("Classic Herringbone (Warm Oak)", "经典人字拼（暖橡木）", "經典人字拼（暖橡木）", "ヘリンボーン（ウォームオーク）"),
    brandCode: "HRB-WOAK-90°",
    swatchHex: "#BA8B5B",
    secondaryHex: "#8D6239",
    wastagePct: 0.10,
    unitPriceCnyM2: 348,
    tag: tr("10% Waste", "人字拼 · 10%损耗", "人字拼 · 10%損耗", "ロス率10%"),
    keywords: ["人字拼", "暖橡木", "暖橡木人字拼", "herringbone", "warm oak"],
  },
  {
    id: "floor-herringbone-light-oak",
    target: "floor",
    category: "floor_wood",
    pattern: "herringbone_wood",
    name: tr("Classic Herringbone (Light Oak)", "经典人字拼（浅原木）", "經典人字拼（淺原木）", "ヘリンボーン（ライトオーク）"),
    brandCode: "HRB-LOAK-90°",
    swatchHex: "#D8BA92",
    secondaryHex: "#B5946B",
    wastagePct: 0.10,
    unitPriceCnyM2: 338,
    tag: tr("10% Waste", "人字拼 · 10%损耗", "人字拼 · 10%損耗", "ロス率10%"),
    keywords: ["浅原木人字拼", "浅色人字拼", "原木人字", "light oak herringbone"],
  },
  {
    id: "floor-tile-750x1500-cream",
    target: "floor",
    category: "floor_tile",
    pattern: "large_tile_750x1500",
    name: tr("750×1500 Soft-Matte Cream Tile", "柔光大板瓷砖 750×1500（奶油微水泥）", "柔光大板瓷磚 750×1500（奶油微水泥）", "750×1500ソフトマット大判タイル（クリーム）"),
    brandCode: "TILE-7515-CR",
    swatchHex: "#E8E1D5",
    secondaryHex: "#D5CCBE",
    wastagePct: 0.06,
    unitPriceCnyM2: 268,
    tag: tr("6% Waste", "750×1500 · 6%损耗", "750×1500 · 6%損耗", "ロス率6%"),
    keywords: ["柔光砖", "奶油砖", "微水泥砖", "大板瓷砖", "750x1500", "cream tile"],
  },
  {
    id: "floor-tile-750x1500-warm-gray",
    target: "floor",
    category: "floor_tile",
    pattern: "large_tile_750x1500",
    name: tr("750×1500 Soft-Matte Warm Gray", "柔光大板瓷砖 750×1500（暖灰素色）", "柔光大板瓷磚 750×1500（暖灰素色）", "750×1500ソフトマット大判タイル（暖灰）"),
    brandCode: "TILE-7515-WG",
    swatchHex: "#C9C5BC",
    secondaryHex: "#B0ABA1",
    wastagePct: 0.06,
    unitPriceCnyM2: 268,
    tag: tr("6% Waste", "750×1500 · 6%损耗", "750×1500 · 6%損耗", "ロス率6%"),
    keywords: ["暖灰砖", "素色砖", "灰色大板", "warm gray tile"],
  },
  {
    id: "floor-terrazzo-mosaic",
    target: "floor",
    category: "floor_tile",
    pattern: "terrazzo",
    name: tr("Artisan Terrazzo Tile", "水磨石花砖", "水磨石花磚", "テラゾータイル"),
    brandCode: "TRZ-600",
    swatchHex: "#E3DDD4",
    secondaryHex: "#8C867E",
    wastagePct: 0.08,
    unitPriceCnyM2: 245,
    tag: tr("8% Waste", "水磨石 · 8%损耗", "水磨石 · 8%損耗", "ロス率8%"),
    keywords: ["水磨石", "花砖", "terrazzo"],
  },
  {
    id: "floor-vintage-checkerboard",
    target: "floor",
    category: "floor_tile",
    pattern: "checkerboard",
    name: tr("Vintage B&W Checkerboard Tile", "复古黑白棋盘格砖", "復古黑白棋盤格磚", "ヴィンテージ市松タイル"),
    brandCode: "CHK-300",
    swatchHex: "#26282C",
    secondaryHex: "#F2EFE9",
    wastagePct: 0.08,
    unitPriceCnyM2: 230,
    tag: tr("8% Waste", "棋盘格 · 8%损耗", "棋盤格 · 8%損耗", "ロス率8%"),
    keywords: ["棋盘格", "黑白砖", "复古花砖", "checkerboard"],
  },
];

const MATERIAL_BY_ID = new Map<string, SurfaceMaterialSpec>(SURFACE_MATERIALS.map((m) => [m.id, m]));

export function findSurfaceMaterial(id?: string | null): SurfaceMaterialSpec | undefined {
  if (!id) return undefined;
  return MATERIAL_BY_ID.get(id);
}

export function listSurfaceMaterials(category?: SurfaceMaterialCategory): SurfaceMaterialSpec[] {
  if (!category) return [...SURFACE_MATERIALS];
  return SURFACE_MATERIALS.filter((m) => m.category === category);
}

/** Canonical per-wall surface key: `${roomId}:${wallIndex}`. */
export function wallSurfaceKey(roomId: string, wallIndex: number): string {
  return `${roomId}:${wallIndex}`;
}

export function parseWallSurfaceKey(key: string): { roomId: string; wallIndex: number } | null {
  const idx = key.lastIndexOf(":");
  if (idx <= 0) return null;
  const roomId = key.slice(0, idx);
  const wallIndex = Number(key.slice(idx + 1));
  if (!roomId || !Number.isInteger(wallIndex) || wallIndex < 0) return null;
  return { roomId, wallIndex };
}

/** Persisted single-surface finishes state stored on `design.surfaceFinishes`. */
export type SurfaceFinishesState = {
  /** Key: `${roomId}:${wallIndex}` -> materialId (wall_paint / wall_feature) */
  walls: Record<string, string>;
  /** Key: `roomId` -> materialId (floor_wood / floor_tile) */
  floors: Record<string, string>;
};

export function emptySurfaceFinishes(): SurfaceFinishesState {
  return { walls: {}, floors: {} };
}

/** Apply a wall material to a single wall face `roomId:wallIndex`. */
export function applyWallSurface(
  current: SurfaceFinishesState | undefined,
  roomId: string,
  wallIndex: number,
  materialId: string | null,
): SurfaceFinishesState {
  const next: SurfaceFinishesState = {
    walls: { ...(current?.walls ?? {}) },
    floors: { ...(current?.floors ?? {}) },
  };
  const key = wallSurfaceKey(roomId, wallIndex);
  if (!materialId) {
    delete next.walls[key];
    return next;
  }
  const spec = findSurfaceMaterial(materialId);
  if (!spec || spec.target !== "wall") return next;
  next.walls[key] = spec.id;
  return next;
}

/** Apply a wall material to ALL walls of a given room in one click ("一键刷同房间四面墙"). */
export function applyRoomAllWalls(
  current: SurfaceFinishesState | undefined,
  fp: Floorplan,
  roomId: string,
  materialId: string,
): SurfaceFinishesState {
  const spec = findSurfaceMaterial(materialId);
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!spec || spec.target !== "wall" || !room) {
    return {
      walls: { ...(current?.walls ?? {}) },
      floors: { ...(current?.floors ?? {}) },
    };
  }
  const next: SurfaceFinishesState = {
    walls: { ...(current?.walls ?? {}) },
    floors: { ...(current?.floors ?? {}) },
  };
  for (let i = 0; i < room.polygon.length; i++) {
    next.walls[wallSurfaceKey(room.id, i)] = spec.id;
  }
  return next;
}

/** Apply a floor material/pattern to a single room (`roomId`). */
export function applyFloorSurface(
  current: SurfaceFinishesState | undefined,
  roomId: string,
  materialId: string | null,
): SurfaceFinishesState {
  const next: SurfaceFinishesState = {
    walls: { ...(current?.walls ?? {}) },
    floors: { ...(current?.floors ?? {}) },
  };
  if (!materialId) {
    delete next.floors[roomId];
    return next;
  }
  const spec = findSurfaceMaterial(materialId);
  if (!spec || spec.target !== "floor") return next;
  next.floors[roomId] = spec.id;
  return next;
}

/**
 * Eyedropper lookup: pick the active material ID from a clicked 3D wall face or room floor.
 * Falls back to a sensible default material if the face has no custom override yet.
 */
export function eyedropSurfaceMaterial(
  state: SurfaceFinishesState | undefined,
  target: { kind: "wall"; roomId: string; wallIndex: number } | { kind: "floor"; roomId: string },
): SurfaceMaterialSpec | undefined {
  if (target.kind === "wall") {
    const id = state?.walls?.[wallSurfaceKey(target.roomId, target.wallIndex)];
    return findSurfaceMaterial(id) ?? findSurfaceMaterial("paint-dulux-pearl-white");
  }
  const id = state?.floors?.[target.roomId];
  return findSurfaceMaterial(id) ?? findSurfaceMaterial("floor-herringbone-warm-oak");
}

/** Validate and sanitize `design.surfaceFinishes` for PATCH /api/designs/[id] persistence. */
export function mergeSurfaceFinishes(
  prev: SurfaceFinishesState | undefined,
  raw: unknown,
  fp?: Floorplan,
): SurfaceFinishesState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid surfaceFinishes payload.");
  }
  const obj = raw as Record<string, unknown>;
  const validRooms = fp ? new Set(fp.rooms.map((r) => r.id)) : null;

  const walls: Record<string, string> = {};
  const rawWalls = obj.walls !== undefined ? obj.walls : prev?.walls ?? {};
  if (rawWalls && typeof rawWalls === "object" && !Array.isArray(rawWalls)) {
    for (const [k, v] of Object.entries(rawWalls as Record<string, unknown>)) {
      if (typeof v !== "string") continue;
      const parsed = parseWallSurfaceKey(k);
      if (!parsed) continue;
      if (validRooms && !validRooms.has(parsed.roomId)) continue;
      const spec = findSurfaceMaterial(v);
      if (!spec || spec.target !== "wall") continue;
      walls[k] = spec.id;
    }
  }

  const floors: Record<string, string> = {};
  const rawFloors = obj.floors !== undefined ? obj.floors : prev?.floors ?? {};
  if (rawFloors && typeof rawFloors === "object" && !Array.isArray(rawFloors)) {
    for (const [roomId, v] of Object.entries(rawFloors as Record<string, unknown>)) {
      if (typeof v !== "string") continue;
      if (validRooms && !validRooms.has(roomId)) continue;
      const spec = findSurfaceMaterial(v);
      if (!spec || spec.target !== "floor") continue;
      floors[roomId] = spec.id;
    }
  }

  return { walls, floors };
}

export type SurfaceBomLine = {
  materialId: string;
  spec: SurfaceMaterialSpec;
  surfaceCount: number;
  netAreaM2: number;
  wastagePct: number;
  wastageAreaM2: number;
  grossAreaM2: number;
  estimatedCostCny: number;
  /** Extra wastage cost compared to 5% standard straight-lay baseline (for floor materials). */
  extraWastageAreaM2: number;
  extraWastageCostCny: number;
  /** For paint: estimated 5L buckets (1L ≈ 6 m² two coats => 5L ≈ 30 m²). */
  paintBuckets5L?: number;
};

export type SurfaceFinishesBom = {
  lines: SurfaceBomLine[];
  totalWallPaintAreaM2: number;
  totalFeatureWallAreaM2: number;
  totalFloorAreaM2: number;
  totalCostCny: number;
  totalExtraFloorWastageCostCny: number;
  overriddenWallCount: number;
  overriddenFloorCount: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Compute real-time auxiliary material takeoff & wastage delta from single-surface brush overrides.
 * Explicitly exposes extra wastage cost for Chevron (12%) & Herringbone (10%) vs 5% straight lay!
 */
export function computeSurfaceFinishBom(
  fp: Floorplan,
  state: SurfaceFinishesState | undefined,
  ceilingH = WALL_H,
): SurfaceFinishesBom {
  const walls = state?.walls ?? {};
  const floors = state?.floors ?? {};
  const roomMap = new Map(fp.rooms.map((r) => [r.id, r]));

  const accum = new Map<string, { spec: SurfaceMaterialSpec; count: number; netAreaM2: number }>();
  const add = (spec: SurfaceMaterialSpec, areaM2: number) => {
    const prev = accum.get(spec.id);
    if (prev) {
      prev.count += 1;
      prev.netAreaM2 += areaM2;
    } else {
      accum.set(spec.id, { spec, count: 1, netAreaM2: areaM2 });
    }
  };

  let overriddenWallCount = 0;
  for (const [k, matId] of Object.entries(walls)) {
    const parsed = parseWallSurfaceKey(k);
    const spec = findSurfaceMaterial(matId);
    if (!parsed || !spec || spec.target !== "wall") continue;
    const room = roomMap.get(parsed.roomId);
    if (!room || parsed.wallIndex >= room.polygon.length) continue;
    const a = room.polygon[parsed.wallIndex];
    const b = room.polygon[(parsed.wallIndex + 1) % room.polygon.length];
    const edgeLen = Math.hypot(b.x - a.x, b.z - a.z);
    const areaM2 = Math.max(0.5, edgeLen * ceilingH * 0.9); // slight deduction for skirting/openings
    add(spec, areaM2);
    overriddenWallCount++;
  }

  let overriddenFloorCount = 0;
  for (const [roomId, matId] of Object.entries(floors)) {
    const spec = findSurfaceMaterial(matId);
    const room = roomMap.get(roomId);
    if (!spec || spec.target !== "floor" || !room) continue;
    const areaM2 = Math.max(0.5, polygonArea(room.polygon));
    add(spec, areaM2);
    overriddenFloorCount++;
  }

  const lines: SurfaceBomLine[] = [];
  let totalWallPaintAreaM2 = 0;
  let totalFeatureWallAreaM2 = 0;
  let totalFloorAreaM2 = 0;
  let totalCostCny = 0;
  let totalExtraFloorWastageCostCny = 0;

  for (const { spec, count, netAreaM2 } of accum.values()) {
    const net = r2(netAreaM2);
    const wastageAreaM2 = r2(net * spec.wastagePct);
    const grossAreaM2 = r2(net + wastageAreaM2);
    const estimatedCostCny = Math.round(grossAreaM2 * spec.unitPriceCnyM2);

    const extraPct = spec.target === "floor" ? Math.max(0, spec.wastagePct - BASELINE_FLOOR_WASTAGE_PCT) : 0;
    const extraWastageAreaM2 = r2(net * extraPct);
    const extraWastageCostCny = Math.round(extraWastageAreaM2 * spec.unitPriceCnyM2);

    if (spec.category === "wall_paint") totalWallPaintAreaM2 += net;
    else if (spec.category === "wall_feature") totalFeatureWallAreaM2 += net;
    else totalFloorAreaM2 += net;

    totalCostCny += estimatedCostCny;
    totalExtraFloorWastageCostCny += extraWastageCostCny;

    lines.push({
      materialId: spec.id,
      spec,
      surfaceCount: count,
      netAreaM2: net,
      wastagePct: spec.wastagePct,
      wastageAreaM2,
      grossAreaM2,
      estimatedCostCny,
      extraWastageAreaM2,
      extraWastageCostCny,
      ...(spec.category === "wall_paint" ? { paintBuckets5L: Math.max(1, Math.ceil(grossAreaM2 / 30)) } : {}),
    });
  }

  return {
    lines,
    totalWallPaintAreaM2: r2(totalWallPaintAreaM2),
    totalFeatureWallAreaM2: r2(totalFeatureWallAreaM2),
    totalFloorAreaM2: r2(totalFloorAreaM2),
    totalCostCny,
    totalExtraFloorWastageCostCny,
    overriddenWallCount,
    overriddenFloorCount,
  };
}

/** Fuzzy lookup of a surface material by ID, brand code, or natural-language name (for AI tool `apply_surface_material`). */
export function findSurfaceMaterialByQuery(
  query: string,
  target?: SurfaceTargetKind,
): SurfaceMaterialSpec | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const pool = target ? SURFACE_MATERIALS.filter((m) => m.target === target) : SURFACE_MATERIALS;

  // 1. Exact ID or brand code
  const exact = pool.find(
    (m) => m.id.toLowerCase() === q || (m.brandCode && m.brandCode.toLowerCase() === q),
  );
  if (exact) return exact;

  // 2. Score by name & keyword overlap
  let best: SurfaceMaterialSpec | undefined;
  let bestScore = 0;
  for (const m of pool) {
    let score = 0;
    const hay = `${m.id} ${m.brandCode ?? ""} ${m.name["zh-Hans"]} ${m.name["zh-Hant"]} ${m.name.en} ${m.name.ja}`.toLowerCase();
    if (hay.includes(q)) score += 10;
    for (const kw of m.keywords) {
      const k = kw.toLowerCase();
      if (q.includes(k)) score += k.length * 3;
      else if (k.includes(q) && q.length >= 2) score += q.length * 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return bestScore > 0 ? best : undefined;
}

/** Pick the primary feature wall index (longest solid interior wall) of a room when AI omits wall_index. */
export function pickPrimaryWallIndex(fp: Floorplan, roomId: string): number {
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room || room.polygon.length === 0) return 0;
  let bestIdx = 0;
  let bestLen = -1;
  for (let i = 0; i < room.polygon.length; i++) {
    const a = room.polygon[i];
    const b = room.polygon[(i + 1) % room.polygon.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > bestLen) {
      bestLen = len;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function formatSurfaceMaterialName(spec: SurfaceMaterialSpec, lang: Lang): string {
  return spec.brandCode ? `${spec.name[lang]} (${spec.brandCode})` : spec.name[lang];
}
