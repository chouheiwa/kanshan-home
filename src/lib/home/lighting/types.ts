// Stage 6: Pure-TS Lighting Simulation & Year-Round Sun Study domain types.
import type { I18n, Pt, Room } from "../types";

export const LIGHTING_MOODS = ["daylight", "warm_home", "focus", "cinema", "elderly_bright"] as const;
export type LightingMood = (typeof LIGHTING_MOODS)[number];

export const SEASONS = ["equinox", "summer", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export type LightingMoodPreset = {
  id: LightingMood;
  name: I18n;
  blurb: I18n;
  kelvin: number;
  ambientMultiplier: number;
  taskMultiplier: number;
  accentMultiplier: number;
  daylightWeight: number;
  interiorColorHex: string;
  skyTintHex: string;
  sunIntensityScale: number;
  envIntensity: number;
  recommendedHour: number;
  elderlyFriendly: boolean;
};

export const CUSTOM_LIGHT_KINDS = [
  "downlight",
  "spotlight",
  "linear",
  "pendant",
  "wall_sconce",
  "yuba",
] as const;
export type CustomLightKind = (typeof CUSTOM_LIGHT_KINDS)[number];

export const CUSTOM_LIGHT_KELVINS = [2700, 3000, 3500, 4000, 5000] as const;
export type CustomLightKelvin = (typeof CUSTOM_LIGHT_KELVINS)[number];

export const CUSTOM_LIGHT_BEAM_ANGLES = [15, 24, 36, 60] as const;
export type CustomLightBeamAngle = (typeof CUSTOM_LIGHT_BEAM_ANGLES)[number];

export const CUSTOM_LIGHT_CUTOUTS = [
  "55mm",
  "75mm",
  "95mm",
  "slot_20mm",
  "300x600mm",
  "surface",
] as const;
export type CustomLightCutout = (typeof CUSTOM_LIGHT_CUTOUTS)[number];

export const CUSTOM_LIGHT_GROUPS = ["main", "wall_wash", "ambient"] as const;
export type CustomLightGroup = (typeof CUSTOM_LIGHT_GROUPS)[number];

export type CustomLightFixture = {
  id: string;
  roomId: string;
  kind: CustomLightKind;
  /** World X coordinate in metres. */
  x: number;
  /** World Z coordinate in metres. */
  z: number;
  /** Color temperature in Kelvin (2700 / 3000 / 3500 / 4000 / 5000). */
  kelvin: number;
  /** Electrical power in Watts (for linear strips, total watts = 12W/m * lengthM). */
  watts: number;
  /** Optical beam spread angle in degrees (15 / 24 / 36 / 60). */
  beamAngleDeg: number;
  /** Ceiling/wall cutout aperture specification for carpenter handover. */
  cutoutMm: CustomLightCutout;
  /** Switch circuit group: main / wall_wash / ambient. */
  group: CustomLightGroup;
  /** Linear strip / magnetic track length in metres (default 1.6m for kind === "linear"). */
  lengthM?: number;
  /** Orientation angle in degrees around Y axis (for linear strips, yuba, wall sconces). */
  rotDeg?: number;
  /** Color rendering index (default Ra≥97). */
  cri?: number;
  /** Toggle individual light on/off (default true). */
  enabled?: boolean;
};

export type LightingCutoutBomItem = {
  key: string;
  kind: CustomLightKind;
  label: I18n;
  cutoutMm: CustomLightCutout;
  cutoutLabel: I18n;
  kelvin: number;
  cri: number;
  beamAngleDeg: number;
  unitWatts: number;
  qty: number;
  totalLinearM?: number;
  unitPriceCny: number;
  subtotalCny: number;
  roomNames: string[];
};

export type LightingCutoutBom = {
  items: LightingCutoutBomItem[];
  totalFixtures: number;
  totalCutoutHoles: number;
  totalLinearMeters: number;
  totalWatts: number;
  estimatedTotalCny: number;
  byRoom: {
    roomId: string;
    roomName: I18n;
    count: number;
    cutoutSummary: string;
    watts: number;
  }[];
};

export type RoomLightingOverride = {
  kelvin?: number; // 2700–6500K
  dimmer?: number; // 0.1–1.5
  extraFixtures?: number; // 0–8 additional recessed downlights / task strips
};

export type LightingSettings = {
  mood: LightingMood;
  season: Season;
  hour: number; // local solar hour 6..20 (step 0.5)
  showHeatmap?: boolean;
  elderlyBoost?: boolean; // explicit override; undefined = auto from household seniors
  roomOverrides?: Record<string, RoomLightingOverride>;
  /** Item #169: Explicit Day natural light vs Night lights-on atmosphere toggle. */
  nightMode?: boolean;
  /** Item #169: Per-room custom ceiling/wall lighting fixtures for free layout & IES wall-wash. */
  customLights?: CustomLightFixture[];
};

export type MarketSolarProfile = {
  code: string;
  latitude: number; // degrees North (+ = N, - = S)
  climate: "equatorial" | "subtropical" | "temperate" | "arid";
  peakDirectLux: number;
  peakDiffuseLux: number;
  westSunHeatSeverity: number; // thermal/glare multiplier
};

export type SunPosition = {
  market: string;
  latitude: number;
  season: Season;
  declinationDeg: number;
  hour: number;
  hourAngleDeg: number;
  altitudeDeg: number;
  azimuthDeg: number; // compass degrees clockwise from True North (0=N, 90=E, 180=S, 270=W)
  isDaylight: boolean;
  northDeg: number;
  /** Unit vector pointing FROM scene center TOWARD the sun in Three.js space (+X right, +Y up, +Z down on plan) */
  sunVector3D: [number, number, number];
  /** Horizontal unit vector of sunlight rays traveling INTO rooms on the 2D floorplan */
  rayDir2D: Pt;
  skyColorHex: string;
  sunColorHex: string;
  directSunLux: number;
  diffuseSkyLux: number;
};

export type CardinalDir = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export type WindowSunHit = {
  roomId: string;
  windowA: Pt;
  windowB: Pt;
  windowMid: Pt;
  windowWidthM: number;
  sillM: number;
  windowHeightM: number;
  facingCompassDeg: number;
  facingCardinal: CardinalDir;
  incidenceCos: number;
  receivingDirectSun: boolean;
  penetrationDepthM: number;
  sunPatchPolygon: Pt[];
};

export type WestSunSeverity = "none" | "moderate" | "high";

export type RoomSunReport = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  hasWindow: boolean;
  windowHit: WindowSunHit | null;
  dailyDirectSunHours: number;
  afternoonWestSunHours: number;
  maxPenetrationM: number;
  westSunSeverity: WestSunSeverity;
  westSunWarning: I18n | null;
  daylightScore: number; // 0..100
  explain: I18n;
};

export type SunStudyReport = {
  sun: SunPosition;
  marketProfile: MarketSolarProfile;
  northSet: boolean;
  rooms: RoomSunReport[];
  westSunAlertRooms: string[];
  avgDailySunHours: number;
  summary: I18n;
};

export type IlluminanceStatus = "pass" | "dim" | "glare";

export type IlluminanceCell = {
  x: number;
  z: number;
  roomId: string;
  lux: number;
  artificialLux: number;
  daylightLux: number;
  normalized: number; // 0..1 scaled against targetMaxLux for heatmap rendering
};

export type FixturePoint = {
  id: string;
  roomId: string;
  x: number;
  z: number;
  h: number;
  lumens: number;
  watts: number;
  kelvin: number;
  role: "ambient" | "task" | "accent";
  source: "electrical" | "lamp_furniture" | "room_default" | "override_extra";
};

export type RoomIlluminanceReport = {
  roomId: string;
  roomName: I18n;
  roomKind: Room["kind"];
  areaM2: number;
  targetMinLux: number;
  targetMaxLux: number;
  elderlyBoostApplied: boolean;
  avgLux: number;
  minLux: number;
  maxLux: number;
  uniformityRatio: number; // minLux / avgLux
  artificialAvgLux: number;
  daylightAvgLux: number;
  kelvin: number;
  status: IlluminanceStatus;
  darkCornerRatio: number; // fraction of floor cells < 0.6 * targetMinLux
  hasDarkCorners: boolean;
  hasGlareRisk: boolean;
  ugrRisk: "low" | "moderate" | "high";
  kelvinMismatch: boolean;
  fixtureCount: number;
  totalLumens: number;
  totalWatts: number;
  fixtures: FixturePoint[];
  suggestions: I18n[];
  explain: I18n;
};

export type LightingIssue = {
  level: "info" | "warn" | "risk";
  roomId?: string;
  code: string;
  message: I18n;
};

export type LightingAnalysis = {
  settings: LightingSettings;
  preset: LightingMoodPreset;
  elderlyActive: boolean;
  sunStudy: SunStudyReport;
  rooms: RoomIlluminanceReport[];
  grid: IlluminanceCell[];
  cellSizeM: number;
  overallScore: number; // 0..100
  passCount: number;
  dimCount: number;
  glareCount: number;
  kelvinConsistent: boolean;
  kelvinSpreadK: number;
  totalLightingWatts: number;
  totalLightingLumens: number;
  issues: LightingIssue[];
  explain: I18n;
};
