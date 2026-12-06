// Stage 9: Pure-TS PBR Material Presets & Sky/Outdoor Horizon Environment Dome math.
// Clean-room native TypeScript — shared between procedural CanvasTexture PBR generators, Scene3D, and unit tests.
import type { LightingSettings } from "./lighting/types";
import type { I18n, Room } from "./types";

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({
  en,
  "zh-Hans": hans,
  "zh-Hant": hant,
  ja,
});

export const PBR_PRESET_IDS = [
  "oak_plank",
  "walnut_plank",
  "herringbone_wood",
  "travertine_tile",
  "porcelain_tile",
  "plaster_wall",
  "fluted_wood_slats",
  "boucle_fabric",
] as const;

export type PbrPresetId = (typeof PBR_PRESET_IDS)[number];

export type PbrMaterialKind = "wood" | "tile" | "wall" | "fabric";

export type PbrMaterialPreset = {
  id: PbrPresetId;
  kind: PbrMaterialKind;
  label: I18n;
  baseHex: string;
  secondaryHex: string;
  /** Physical roughness range [low, high] baked into roughnessMap */
  roughnessRange: readonly [number, number];
  /** Scalar multiplier passed to MeshStandardMaterial.roughness */
  roughnessScalar: number;
  /** Bump scale in world metres passed to MeshStandardMaterial.bumpScale */
  bumpScale: number;
  metalness: number;
  envMapIntensity: number;
  /** World-space repeat period in metres */
  tilePeriodM: number;
  /** Recessed matte grout roughness (for tile materials) */
  groutRoughness?: number;
};

export const PBR_MATERIAL_PRESETS: Record<PbrPresetId, PbrMaterialPreset> = {
  oak_plank: {
    id: "oak_plank",
    kind: "wood",
    label: I("Natural Oak Plank", "原木橡木地板", "原木橡木地板", "ナチュラルオークフローリング"),
    baseHex: "#c9a47c",
    secondaryHex: "#9b744d",
    roughnessRange: [0.46, 0.78],
    roughnessScalar: 0.72,
    bumpScale: 0.014,
    metalness: 0.02,
    envMapIntensity: 0.72,
    tilePeriodM: 1.2,
  },
  walnut_plank: {
    id: "walnut_plank",
    kind: "wood",
    label: I("American Walnut Plank", "北美胡桃木地板", "北美胡桃木地板", "アメリカンウォールナット床"),
    baseHex: "#7b5238",
    secondaryHex: "#4d301e",
    roughnessRange: [0.38, 0.72],
    roughnessScalar: 0.64,
    bumpScale: 0.015,
    metalness: 0.03,
    envMapIntensity: 0.82,
    tilePeriodM: 1.2,
  },
  herringbone_wood: {
    id: "herringbone_wood",
    kind: "wood",
    label: I("Herringbone Oak Parquet", "鱼骨/人字拼橡木地板", "魚骨/人字拼橡木地板", "ヘリンボーンオーク床"),
    baseHex: "#c49d72",
    secondaryHex: "#8c653f",
    roughnessRange: [0.42, 0.76],
    roughnessScalar: 0.68,
    bumpScale: 0.018,
    metalness: 0.02,
    envMapIntensity: 0.78,
    tilePeriodM: 1.0,
  },
  travertine_tile: {
    id: "travertine_tile",
    kind: "tile",
    label: I("Warm Travertine Tile", "暖色洞石柔光砖", "暖色洞石柔光磚", "ウォームトラバーチンタイル"),
    baseHex: "#dfd7ca",
    secondaryHex: "#bfb4a2",
    roughnessRange: [0.34, 0.88],
    roughnessScalar: 0.62,
    bumpScale: 0.016,
    metalness: 0.03,
    envMapIntensity: 0.88,
    tilePeriodM: 1.2,
    groutRoughness: 0.94,
  },
  porcelain_tile: {
    id: "porcelain_tile",
    kind: "tile",
    label: I("Satin Porcelain Tile", "柔光微水泥/通体砖", "柔光微水泥/通體磚", "サテン磁器質タイル"),
    baseHex: "#e6e3dd",
    secondaryHex: "#c7c2b9",
    roughnessRange: [0.24, 0.86],
    roughnessScalar: 0.52,
    bumpScale: 0.012,
    metalness: 0.04,
    envMapIntensity: 0.96,
    tilePeriodM: 1.2,
    groutRoughness: 0.92,
  },
  plaster_wall: {
    id: "plaster_wall",
    kind: "wall",
    label: I("Matte Micro-Plaster Wall", "微纹理哑光艺术漆墙面", "微紋理啞光藝術漆牆面", "マット漆喰・左官壁"),
    baseHex: "#f5f2ec",
    secondaryHex: "#dfd9ce",
    roughnessRange: [0.76, 0.95],
    roughnessScalar: 0.9,
    bumpScale: 0.008,
    metalness: 0.0,
    envMapIntensity: 0.45,
    tilePeriodM: 1.5,
  },
  fluted_wood_slats: {
    id: "fluted_wood_slats",
    kind: "wall",
    label: I("Fluted Wood Slats", "建筑感木格栅护墙板", "建築感木格柵護牆板", "リブ木ルーバー壁"),
    baseHex: "#b88e62",
    secondaryHex: "#5d3f24",
    roughnessRange: [0.46, 0.82],
    roughnessScalar: 0.68,
    bumpScale: 0.032,
    metalness: 0.02,
    envMapIntensity: 0.72,
    tilePeriodM: 0.6,
  },
  boucle_fabric: {
    id: "boucle_fabric",
    kind: "fabric",
    label: I("Tactile Bouclé Fabric", "羊羔绒/粗纺布艺肌理", "羊羔絨/粗紡布藝肌理", "ブークレ織ファブリック"),
    baseHex: "#e5ded2",
    secondaryHex: "#c7beb0",
    roughnessRange: [0.84, 0.99],
    roughnessScalar: 0.95,
    bumpScale: 0.018,
    metalness: 0.0,
    envMapIntensity: 0.42,
    tilePeriodM: 0.5,
  },
};

export function getPbrPreset(id: string): PbrMaterialPreset | undefined {
  return (PBR_MATERIAL_PRESETS as Record<string, PbrMaterialPreset | undefined>)[id];
}

export function listPbrPresets(kind?: PbrMaterialKind): PbrMaterialPreset[] {
  const all = PBR_PRESET_IDS.map((id) => PBR_MATERIAL_PRESETS[id]);
  return kind ? all.filter((p) => p.kind === kind) : all;
}

/** Resolve the best procedural PBR floor preset for a room given global finishes or tiling material. */
export function resolveFloorPbrPreset(
  floorFinish?: string,
  roomKind?: Room["kind"],
  tilingMaterial?: string,
): PbrMaterialPreset {
  if (tilingMaterial === "wood") {
    return floorFinish === "walnut" ? PBR_MATERIAL_PRESETS.walnut_plank : PBR_MATERIAL_PRESETS.oak_plank;
  }
  if (tilingMaterial === "stone") return PBR_MATERIAL_PRESETS.travertine_tile;
  if (tilingMaterial === "ceramic" || tilingMaterial === "porcelain") return PBR_MATERIAL_PRESETS.porcelain_tile;

  if (roomKind === "bathroom" || roomKind === "kitchen") return PBR_MATERIAL_PRESETS.porcelain_tile;
  if (roomKind === "balcony") return PBR_MATERIAL_PRESETS.travertine_tile;

  if (floorFinish === "walnut") return PBR_MATERIAL_PRESETS.walnut_plank;
  if (floorFinish === "tile") return PBR_MATERIAL_PRESETS.travertine_tile;
  if (floorFinish === "herringbone") return PBR_MATERIAL_PRESETS.herringbone_wood;
  return PBR_MATERIAL_PRESETS.oak_plank;
}

/** Resolve the best procedural PBR wall preset given wallpaper style. */
export function resolveWallPbrPreset(wallpaper?: string): PbrMaterialPreset {
  if (wallpaper === "fluted") return PBR_MATERIAL_PRESETS.fluted_wood_slats;
  if (wallpaper === "linen") return PBR_MATERIAL_PRESETS.boucle_fabric;
  return PBR_MATERIAL_PRESETS.plaster_wall;
}

export type SkyDomePalette = {
  /** Top zenith sky color */
  zenithHex: string;
  /** Horizon band sky color */
  horizonHex: string;
  /** Distant outdoor ground bounce color */
  groundHex: string;
  /** Warm sun halo color near the solar disk */
  sunHaloHex: string;
  /** Normalized solar elevation [0..1] for dome sun glow */
  sunElevationNorm: number;
  /** Solar azimuth angle in radians */
  sunAzimuthRad: number;
  /** Scene background color */
  backgroundHex: string;
  /** Environment HDRI reflection intensity */
  envIntensity: number;
  /** Physical glass specular reflectivity [0.4..1.0] */
  glassReflectivity: number;
  /** Atmospheric phase label */
  phase: "dawn" | "daylight" | "golden_hour" | "twilight";
};

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function lerpHex(hexA: string, hexB: string, rawT: number): string {
  const t = Math.max(0, Math.min(1, rawT));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = lerpChannel((a >> 16) & 255, (b >> 16) & 255, t);
  const g = lerpChannel((a >> 8) & 255, (b >> 8) & 255, t);
  const bl = lerpChannel(a & 255, b & 255, t);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

/**
 * Compute outdoor sky/horizon dome palette driven by Stage 6 LightingSettings (hour & mood).
 * Smoothly shifts from soft morning dawn -> crisp daylight sky -> warm golden-hour sunset -> night cinema twilight.
 */
export function resolveSkyDomePalette(lighting?: LightingSettings): SkyDomePalette {
  const mood = lighting?.mood ?? "daylight";
  const hour = typeof lighting?.hour === "number" && Number.isFinite(lighting.hour) ? lighting.hour : 10;

  // Item #169 Night lights-on mode, Cinema night mood, or late evening >= 19.5h -> deep architectural twilight
  if (lighting?.nightMode === true || mood === "cinema" || hour >= 19.5) {
    const isNightLights = lighting?.nightMode === true;
    return {
      zenithHex: isNightLights ? "#0f172a" : "#172038",
      horizonHex: isNightLights ? "#1e293b" : "#2d3b59",
      groundHex: isNightLights ? "#141c2b" : "#1c2434",
      sunHaloHex: "#f59e0b",
      sunElevationNorm: 0.03,
      sunAzimuthRad: Math.PI * 1.42,
      backgroundHex: isNightLights ? "#131c2e" : "#1f293d",
      envIntensity: isNightLights ? 0.14 : 0.24,
      glassReflectivity: 0.92,
      phase: "twilight",
    };
  }

  // Golden hour sunset (16.5h .. 19.5h) or Warm Home mood
  if (mood === "warm_home" || hour >= 16.5) {
    const t = mood === "warm_home" && hour < 16.5 ? 0.65 : Math.min(1, Math.max(0, (hour - 16.5) / 2.5));
    return {
      zenithHex: lerpHex("#6e97c8", "#3b4c7a", t),
      horizonHex: lerpHex("#f8cba0", "#e68a5c", t),
      groundHex: lerpHex("#d8cec2", "#8a786d", t),
      sunHaloHex: lerpHex("#ffe0a3", "#ff9b54", t),
      sunElevationNorm: Math.max(0.08, 0.34 - t * 0.24),
      sunAzimuthRad: Math.PI * (1.15 + t * 0.22),
      backgroundHex: lerpHex("#f3dfd0", "#d9c2b2", t),
      envIntensity: Math.round((0.52 - t * 0.16) * 100) / 100,
      glassReflectivity: 0.88,
      phase: "golden_hour",
    };
  }

  // Soft morning dawn (6h .. 8.5h)
  if (hour <= 8.5) {
    const t = Math.max(0, Math.min(1, (hour - 6) / 2.5));
    return {
      zenithHex: lerpHex("#7c9fd1", "#8fb8e6", t),
      horizonHex: lerpHex("#f7dcc7", "#eef4fa", t),
      groundHex: lerpHex("#d7d5d0", "#e3e8ee", t),
      sunHaloHex: "#ffe7bd",
      sunElevationNorm: 0.14 + t * 0.26,
      sunAzimuthRad: Math.PI * (0.28 + t * 0.16),
      backgroundHex: lerpHex("#f0e9e2", "#edf2f7", t),
      envIntensity: Math.round((0.46 + t * 0.14) * 100) / 100,
      glassReflectivity: 0.82,
      phase: "dawn",
    };
  }

  // Crisp daylight / focus / elderly_bright (8.5h .. 16.5h)
  const noonDist = Math.abs(hour - 12.5) / 4; // 0 at solar noon, 1 near 8.5 or 16.5
  const warmBoost = mood === "elderly_bright" ? 0.18 : 0;
  return {
    zenithHex: lerpHex("#80b4e8", "#9bc2e8", noonDist),
    horizonHex: lerpHex("#f3f7fb", "#f7efe4", Math.min(1, noonDist * 0.45 + warmBoost)),
    groundHex: "#e3e8ef",
    sunHaloHex: "#fff7e0",
    sunElevationNorm: Math.max(0.35, 0.78 - noonDist * 0.35),
    sunAzimuthRad: Math.PI * (0.45 + ((hour - 8.5) / 8) * 0.65),
    backgroundHex: "#eef2f6",
    envIntensity: mood === "elderly_bright" ? 0.62 : 0.56,
    glassReflectivity: 0.78,
    phase: "daylight",
  };
}
