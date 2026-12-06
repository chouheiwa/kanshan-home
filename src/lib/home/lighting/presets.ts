// Stage 6: 5 C-end lighting mood presets, Kelvin-to-hex color math, elderly Lux boost, and settings validation.
import type { Floorplan, Household, I18n } from "../types";
import { sanitizeCustomLights } from "./customLights";
import {
  LIGHTING_MOODS,
  SEASONS,
  type LightingMood,
  type LightingMoodPreset,
  type LightingSettings,
  type RoomLightingOverride,
  type Season,
} from "./types";

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({
  en,
  "zh-Hans": hans,
  "zh-Hant": hant,
  ja,
});

/** +30% Lux target & boost when household includes seniors (65+) or Elderly Bright mood is active. */
export const ELDERLY_LUX_BOOST = 1.3;

/** Deterministic correlated color temperature (Kelvin 1800–10000K) to sRGB hex string. */
export function kelvinToHex(kelvin: number): string {
  const k = Math.max(1800, Math.min(10000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (k <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(k) - 161.1195681661;
    b = k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(k - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(k - 60, -0.0755148492);
    b = 255;
  }

  const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export const LIGHTING_PRESETS: Record<LightingMood, LightingMoodPreset> = {
  daylight: {
    id: "daylight",
    name: I("Daylight", "日光白天", "日光白天", "デイライト"),
    blurb: I(
      "Natural sun-forward balance (4500K) with crisp daylight fill",
      "自然采光为主（4500K），清爽通透的白天观感",
      "自然採光為主（4500K），清爽通透嘅白天觀感",
      "自然光を活かした爽やかな昼間のバランス（4500K）",
    ),
    kelvin: 4500,
    ambientMultiplier: 0.65,
    taskMultiplier: 0.85,
    accentMultiplier: 0.45,
    daylightWeight: 1.0,
    interiorColorHex: kelvinToHex(4500),
    skyTintHex: "#eaf3ff",
    sunIntensityScale: 1.1,
    envIntensity: 0.58,
    recommendedHour: 11,
    elderlyFriendly: true,
  },
  warm_home: {
    id: "warm_home",
    name: I("Warm Home", "温馨归家", "溫馨歸家", "くつろぎ暖色"),
    blurb: I(
      "Cozy 3000K evening glow — warm ambient + soft accent layers",
      "3000K 暖白归家氛围，柔和主光搭配层次洗墙",
      "3000K 暖白歸家氛圍，柔和主光配搭層次洗牆",
      "3000Kの温かい帰宅モード。柔らかな主照明と間接光",
    ),
    kelvin: 3000,
    ambientMultiplier: 1.0,
    taskMultiplier: 0.95,
    accentMultiplier: 1.2,
    daylightWeight: 0.25,
    interiorColorHex: kelvinToHex(3000),
    skyTintHex: "#ffe6cc",
    sunIntensityScale: 0.35,
    envIntensity: 0.34,
    recommendedHour: 18,
    elderlyFriendly: true,
  },
  focus: {
    id: "focus",
    name: I("Focus & Study", "专注读写", "專注讀寫", "集中・読書"),
    blurb: I(
      "4000K neutral white with boosted task illumination for study & cooking",
      "4000K 中性白光，强化书桌与厨卫操作台重点照明",
      "4000K 中性白光，強化書枱同廚衛操作台重點照明",
      "4000Kの中性白色。デスクやキッチンの手元照度を強化",
    ),
    kelvin: 4000,
    ambientMultiplier: 1.12,
    taskMultiplier: 1.38,
    accentMultiplier: 0.72,
    daylightWeight: 0.65,
    interiorColorHex: kelvinToHex(4000),
    skyTintHex: "#f3f6fb",
    sunIntensityScale: 0.75,
    envIntensity: 0.48,
    recommendedHour: 15,
    elderlyFriendly: true,
  },
  cinema: {
    id: "cinema",
    name: I("Cinema Night", "影院夜灯", "影院夜燈", "シネマ・夜灯"),
    blurb: I(
      "Low-glare 2700K dimmed ambient with soft accent light for movies & rest",
      "2700K 低眩光观影模式，压低主光、保留柔和氛围夜灯",
      "2700K 低眩光觀影模式，調低主光、保留柔和氛圍夜燈",
      "2700Kの低グレア観賞モード。主照明を抑え間接光で演出",
    ),
    kelvin: 2700,
    ambientMultiplier: 0.28,
    taskMultiplier: 0.25,
    accentMultiplier: 0.88,
    daylightWeight: 0.05,
    interiorColorHex: kelvinToHex(2700),
    skyTintHex: "#2a354d",
    sunIntensityScale: 0.06,
    envIntensity: 0.16,
    recommendedHour: 20,
    elderlyFriendly: false,
  },
  elderly_bright: {
    id: "elderly_bright",
    name: I("Elderly Bright", "适老高亮", "適老高亮", "シニア高照度"),
    blurb: I(
      "High-uniformity 3800K (+30% Lux boost) to eliminate dark corners & trip hazards",
      "3800K 柔和适老高亮（+30% 照度标准），消除暗角防跌倒、低眩光",
      "3800K 柔和適老高亮（+30% 照度標準），消除暗角防跌倒、低眩光",
      "3800Kの高均一・高照度（+30%基準）。暗がりや段差リスクを低減",
    ),
    kelvin: 3800,
    ambientMultiplier: 1.4,
    taskMultiplier: 1.5,
    accentMultiplier: 1.1,
    daylightWeight: 0.8,
    interiorColorHex: kelvinToHex(3800),
    skyTintHex: "#fff7ea",
    sunIntensityScale: 0.85,
    envIntensity: 0.56,
    recommendedHour: 10,
    elderlyFriendly: true,
  },
};

export const LIGHTING_PRESET_LIST: LightingMoodPreset[] = LIGHTING_MOODS.map((id) => LIGHTING_PRESETS[id]);

export const SEASON_LABEL: Record<Season, I18n> = {
  equinox: I("Equinox (Mar/Sep)", "春分 / 秋分", "春分 / 秋分", "春分・秋分"),
  summer: I("June Solstice", "夏至 (6月)", "夏至 (6月)", "夏至 (6月)"),
  winter: I("Dec Solstice", "冬至 (12月)", "冬至 (12月)", "冬至 (12月)"),
};

export function hasSeniorMember(household?: Household): boolean {
  return !!household?.members?.some((m) => m.age === "senior");
}

export function isElderlyLightingActive(settings: LightingSettings, household?: Household): boolean {
  if (settings.mood === "elderly_bright") return true;
  if (settings.elderlyBoost === true) return true;
  if (settings.elderlyBoost === false) return false;
  return hasSeniorMember(household);
}

export function defaultLightingSettings(household?: Household): LightingSettings {
  const senior = hasSeniorMember(household);
  return {
    mood: senior ? "elderly_bright" : "daylight",
    season: "equinox",
    hour: 10,
    showHeatmap: false,
    ...(senior ? { elderlyBoost: true } : {}),
  };
}

export function clampHour(hour: unknown, fallback = 10): number {
  const n = typeof hour === "number" ? hour : typeof hour === "string" && hour.trim() ? Number(hour) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(6, Math.min(20, n));
  return Math.round(clamped * 2) / 2;
}

function sanitizeOverride(raw: unknown): RoomLightingOverride | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: RoomLightingOverride = {};
  if (typeof r.kelvin === "number" && Number.isFinite(r.kelvin)) {
    out.kelvin = Math.round(Math.max(2700, Math.min(6500, r.kelvin)) / 100) * 100;
  }
  if (typeof r.dimmer === "number" && Number.isFinite(r.dimmer)) {
    out.dimmer = Math.round(Math.max(0.1, Math.min(1.5, r.dimmer)) * 100) / 100;
  }
  if (typeof r.extraFixtures === "number" && Number.isFinite(r.extraFixtures)) {
    out.extraFixtures = Math.max(0, Math.min(8, Math.round(r.extraFixtures)));
  }
  return Object.keys(out).length ? out : null;
}

/** Validate and merge incoming lighting settings safely for persistence & API PATCH. */
export function mergeLightingSettings(
  prev: LightingSettings | undefined,
  patch: unknown,
  fp?: Floorplan,
): LightingSettings {
  const base: LightingSettings = prev ?? { mood: "daylight", season: "equinox", hour: 10, showHeatmap: false };
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return { ...base };
  const p = patch as Record<string, unknown>;

  const mood: LightingMood = LIGHTING_MOODS.includes(p.mood as LightingMood)
    ? (p.mood as LightingMood)
    : base.mood;
  const season: Season = SEASONS.includes(p.season as Season)
    ? (p.season as Season)
    : base.season;
  const hour = p.hour !== undefined ? clampHour(p.hour, base.hour) : base.hour;
  const showHeatmap = typeof p.showHeatmap === "boolean" ? p.showHeatmap : base.showHeatmap ?? false;

  const out: LightingSettings = { mood, season, hour, showHeatmap };

  if (typeof p.elderlyBoost === "boolean") out.elderlyBoost = p.elderlyBoost;
  else if (p.elderlyBoost !== null && base.elderlyBoost !== undefined) out.elderlyBoost = base.elderlyBoost;

  if (typeof p.nightMode === "boolean") out.nightMode = p.nightMode;
  else if (p.nightMode !== null && base.nightMode !== undefined) out.nightMode = base.nightMode;

  if (p.customLights === null) {
    // explicitly cleared
  } else if (Array.isArray(p.customLights)) {
    const cleanLights = sanitizeCustomLights(p.customLights, fp);
    if (cleanLights && cleanLights.length) out.customLights = cleanLights;
  } else if (base.customLights?.length) {
    const keptLights = sanitizeCustomLights(base.customLights, fp);
    if (keptLights && keptLights.length) out.customLights = keptLights;
  }

  const validRoomIds = fp ? new Set(fp.rooms.map((r) => r.id)) : null;
  if (p.roomOverrides === null) {
    // explicitly cleared
  } else if (p.roomOverrides && typeof p.roomOverrides === "object" && !Array.isArray(p.roomOverrides)) {
    const merged: Record<string, RoomLightingOverride> = {};
    if (base.roomOverrides) {
      for (const [k, v] of Object.entries(base.roomOverrides)) {
        if (!validRoomIds || validRoomIds.has(k)) merged[k] = { ...v };
      }
    }
    for (const [roomId, raw] of Object.entries(p.roomOverrides as Record<string, unknown>)) {
      if (validRoomIds && !validRoomIds.has(roomId)) continue;
      if (raw === null) {
        delete merged[roomId];
        continue;
      }
      const clean = sanitizeOverride(raw);
      if (clean) merged[roomId] = { ...(merged[roomId] ?? {}), ...clean };
    }
    if (Object.keys(merged).length) out.roomOverrides = merged;
  } else if (base.roomOverrides) {
    const kept: Record<string, RoomLightingOverride> = {};
    for (const [k, v] of Object.entries(base.roomOverrides)) {
      if (!validRoomIds || validRoomIds.has(k)) kept[k] = { ...v };
    }
    if (Object.keys(kept).length) out.roomOverrides = kept;
  }

  return out;
}
