// Stage 6: Public barrel exports for Lighting Simulation & Year-Round Sun Study engine.
export {
  LIGHTING_MOODS,
  SEASONS,
  type CardinalDir,
  type FixturePoint,
  type IlluminanceCell,
  type IlluminanceStatus,
  type LightingAnalysis,
  type LightingIssue,
  type LightingMood,
  type LightingMoodPreset,
  type LightingSettings,
  type MarketSolarProfile,
  type RoomIlluminanceReport,
  type RoomLightingOverride,
  type RoomSunReport,
  type Season,
  type SunPosition,
  type SunStudyReport,
  type WestSunSeverity,
  type WindowSunHit,
} from "./types";

export {
  ELDERLY_LUX_BOOST,
  LIGHTING_PRESETS,
  LIGHTING_PRESET_LIST,
  SEASON_LABEL,
  clampHour,
  defaultLightingSettings,
  hasSeniorMember,
  isElderlyLightingActive,
  kelvinToHex,
  mergeLightingSettings,
} from "./presets";

export {
  CARDINAL_LABEL,
  MARKET_SOLAR_PROFILES,
  SEASON_DECLINATION_DEG,
  compassToCardinal,
  computeSunPosition,
  computeWindowSunHit,
  marketSolarProfile,
  runSunStudy,
} from "./sunPath";

export {
  ROOM_LUX_TARGETS,
  analyzeLighting,
  type SimulateLightingInput,
} from "./illuminance";
// Note: agentTools.ts uses server-side floorplan.ts (node:fs); import from "./agentTools" in server/agent modules.
