// Stage 6 unit tests: Pure-TS Lighting Simulation & Year-Round Sun Study
// Covers solar altitude/azimuth across Northern/Southern hemispheres & seasons, north.ts rotation & penetration depth,
// west-sun glare detection, residential Lux & elderly +30% boost, dark-corner & Kelvin mismatch checks,
// standalone agent tools, and SQLite/API persistence.
// Run: npx tsx --test scripts/stage6-lighting-sun.test.ts
process.env.KANSHAN_DB = ":memory:";

import assert from "node:assert/strict";
import test from "node:test";
import { AUTH_COOKIE, createAuthSession, createIsolatedJudgeUser } from "../src/lib/auth";
import { findItem } from "../src/lib/home/catalog";
import { electricalPlan } from "../src/lib/home/electric/plan";
import { loadFloorplan } from "../src/lib/home/floorplan";
import { pointInPolygon } from "../src/lib/home/layout";
import {
  ELDERLY_LUX_BOOST,
  LIGHTING_MOODS,
  LIGHTING_PRESETS,
  MARKET_SOLAR_PROFILES,
  ROOM_LUX_TARGETS,
  SEASONS,
  SEASON_LABEL,
  analyzeLighting,
  computeSunPosition,
  computeWindowSunHit,
  defaultLightingSettings,
  kelvinToHex,
  mergeLightingSettings,
  runSunStudy,
} from "../src/lib/home/lighting";
import { LIGHTING_TOOL_DEFS, isLightingTool, runLightingTool } from "../src/lib/home/lighting/agentTools";
import * as store from "../src/lib/home/store";
import { LANGS, type Design, type Floorplan } from "../src/lib/home/types";
import { PATCH as patchDesignApi } from "../src/app/api/designs/[id]/route";

/** Minimal synthetic 3-room floorplan with unambiguous exterior windows for exact geometry tests:
 *  living:  x in [0..5], z in [0..4]   -> longest exterior wall z=4 (5m) -> window faces +Z = South when north=0
 *  study:   x in [0..3], z in [-4..0]  -> x=3 is shared with bedroom, z=0 shared with living -> longest exterior wall x=0 (4m) -> window faces -X = West when north=0
 *  bedroom: x in [3..5], z in [-4..0]  -> longest exterior wall x=5 (4m) -> window faces +X = East when north=0
 */
function syntheticPlan(): Floorplan {
  return {
    id: "test-sun-plan",
    name: { en: "Test Plan", "zh-Hans": "测试户型", "zh-Hant": "測試戶型", ja: "テスト間取り" },
    blurb: { en: "Test", "zh-Hans": "测试", "zh-Hant": "測試", ja: "テスト" },
    source: "test",
    bounds: { minX: 0, maxX: 5, minZ: -4, maxZ: 4 },
    doors: [
      { id: "d1", x: 1.5, z: 0, rad: 0 },
      { id: "d2", x: 4.0, z: 0, rad: 0 },
    ],
    rooms: [
      {
        id: "living",
        name: { en: "Living Room", "zh-Hans": "客厅", "zh-Hant": "客廳", ja: "リビング" },
        kind: "living",
        area: 20,
        polygon: [
          { x: 0, z: 0 },
          { x: 5, z: 0 },
          { x: 5, z: 4 },
          { x: 0, z: 4 },
        ],
      },
      {
        id: "study",
        name: { en: "Study", "zh-Hans": "书房", "zh-Hant": "書房", ja: "書斎" },
        kind: "other",
        area: 12,
        polygon: [
          { x: 0, z: -4 },
          { x: 3, z: -4 },
          { x: 3, z: 0 },
          { x: 0, z: 0 },
        ],
      },
      {
        id: "bedroom",
        name: { en: "Bedroom", "zh-Hans": "卧室", "zh-Hant": "睡房", ja: "寝室" },
        kind: "bedroom",
        area: 8,
        polygon: [
          { x: 3, z: -4 },
          { x: 5, z: -4 },
          { x: 5, z: 0 },
          { x: 3, z: 0 },
        ],
      },
    ],
  };
}

test("solar altitude & azimuth accuracy across Northern, Southern, and Equatorial markets & seasons", () => {
  // Verify all 7 markets exist with expected hemispheres
  for (const code of ["SG", "MY", "AU", "JP", "HK", "US", "AE"]) {
    assert.ok(MARKET_SOLAR_PROFILES[code], `solar profile exists for ${code}`);
  }

  // 1. Equinox solar noon: altitude = 90 - |lat|
  const jpEqNoon = computeSunPosition({ market: "JP", season: "equinox", hour: 12, northDeg: 0 });
  assert.ok(Math.abs(jpEqNoon.altitudeDeg - (90 - 35.68)) < 0.2, `JP equinox noon alt ${jpEqNoon.altitudeDeg}`);
  assert.ok(Math.abs(jpEqNoon.azimuthDeg - 180) < 0.5, `JP noon sun is due South (${jpEqNoon.azimuthDeg}°)`);
  assert.equal(jpEqNoon.isDaylight, true);

  // 2. Southern Hemisphere (AU -33.87°S): equinox noon sun is due NORTH (azimuth ~ 0°/360°)
  const auEqNoon = computeSunPosition({ market: "AU", season: "equinox", hour: 12, northDeg: 0 });
  assert.ok(Math.abs(auEqNoon.altitudeDeg - (90 - 33.87)) < 0.2, `AU equinox noon alt ${auEqNoon.altitudeDeg}`);
  const auAzFromNorth = Math.min(auEqNoon.azimuthDeg, 360 - auEqNoon.azimuthDeg);
  assert.ok(auAzFromNorth < 0.5, `AU noon sun is due North (got ${auEqNoon.azimuthDeg}°)`);

  // 3. Southern Hemisphere seasonal reversal: Dec solstice ("winter" dec -23.44°) is MUCH higher than June solstice ("summer" dec +23.44°) in Sydney
  const auJune = computeSunPosition({ market: "AU", season: "summer", hour: 12 });
  const auDec = computeSunPosition({ market: "AU", season: "winter", hour: 12 });
  assert.ok(auDec.altitudeDeg > auJune.altitudeDeg + 40, `AU Dec alt (${auDec.altitudeDeg}°) >> June alt (${auJune.altitudeDeg}°)`);

  // 4. Northern Hemisphere (US 37.77°N): June solstice is much higher than Dec solstice
  const usJune = computeSunPosition({ market: "US", season: "summer", hour: 12 });
  const usDec = computeSunPosition({ market: "US", season: "winter", hour: 12 });
  assert.ok(usJune.altitudeDeg > usDec.altitudeDeg + 40, `US June alt (${usJune.altitudeDeg}°) >> Dec alt (${usDec.altitudeDeg}°)`);

  // 5. Equatorial Singapore (1.35°N): June solstice noon sun swings NORTH; Dec solstice noon sun swings SOUTH
  const sgJune = computeSunPosition({ market: "SG", season: "summer", hour: 12 });
  const sgDec = computeSunPosition({ market: "SG", season: "winter", hour: 12 });
  assert.ok(Math.min(sgJune.azimuthDeg, 360 - sgJune.azimuthDeg) < 1, `SG June noon sun is North (${sgJune.azimuthDeg}°)`);
  assert.ok(Math.abs(sgDec.azimuthDeg - 180) < 1, `SG Dec noon sun is South (${sgDec.azimuthDeg}°)`);

  // 6. Morning = East (~90°), Afternoon = West (~270°), unit 3D sun vector
  const morning = computeSunPosition({ market: "HK", season: "equinox", hour: 9 });
  const afternoon = computeSunPosition({ market: "HK", season: "equinox", hour: 15 });
  assert.ok(morning.azimuthDeg > 70 && morning.azimuthDeg < 140, `Morning sun in eastern sky (${morning.azimuthDeg}°)`);
  assert.ok(afternoon.azimuthDeg > 220 && afternoon.azimuthDeg < 290, `Afternoon sun in western sky (${afternoon.azimuthDeg}°)`);
  const len3 = Math.hypot(...afternoon.sunVector3D);
  assert.ok(Math.abs(len3 - 1) < 0.01, `sunVector3D is unit length (${len3})`);
});

test("north.ts compass rotation & sunlight penetration depth through windows", () => {
  const fp = syntheticPlan();
  const living = fp.rooms[0];

  // With northDeg = 0, living room's south wall (z=4, inward=(0,-1), outward=(0,+1)) faces 180° (South)
  const sunJPWinterNoon = computeSunPosition({ market: "JP", season: "winter", hour: 12, northDeg: 0 });
  const sunJPSummerNoon = computeSunPosition({ market: "JP", season: "summer", hour: 12, northDeg: 0 });
  const hitWinter = computeWindowSunHit(living, fp, sunJPWinterNoon)!;
  const hitSummer = computeWindowSunHit(living, fp, sunJPSummerNoon)!;

  assert.ok(hitWinter && hitSummer);
  assert.equal(hitWinter.facingCardinal, "S");
  assert.equal(hitWinter.receivingDirectSun, true);
  assert.ok(hitWinter.sunPatchPolygon.length === 4, "produces 4-point sunlit floor patch polygon");
  // Low winter sun penetrates much deeper into a South-facing room than steep summer sun!
  assert.ok(
    hitWinter.penetrationDepthM > hitSummer.penetrationDepthM + 1.0,
    `Winter penetration (${hitWinter.penetrationDepthM}m) >> summer penetration (${hitSummer.penetrationDepthM}m)`,
  );

  // Rotating Floorplan.north by 90° clockwise turns bottom wall (+Z) from South (180°) into East (90°)
  const sunRot90 = computeSunPosition({ market: "JP", season: "equinox", hour: 9, northDeg: 90 });
  const hitRot90 = computeWindowSunHit(living, fp, sunRot90)!;
  assert.equal(hitRot90.facingCardinal, "E", "north=90° makes +Z wall face East");
  assert.equal(hitRot90.receivingDirectSun, true, "morning sun enters rotated East window");

  // Rotating Floorplan.north by 180° turns bottom wall (+Z) into North (0°): noon sun in JP is behind it -> no direct sun
  const sunRot180 = computeSunPosition({ market: "JP", season: "winter", hour: 12, northDeg: 180 });
  const hitRot180 = computeWindowSunHit(living, fp, sunRot180)!;
  assert.equal(hitRot180.facingCardinal, "N");
  assert.equal(hitRot180.receivingDirectSun, false);
  assert.equal(hitRot180.penetrationDepthM, 0);
});

test("afternoon west-sun heat & glare warning detects west-facing windows across climates", () => {
  const fp = syntheticPlan();
  // Study's longest exterior wall is x=0 (outward = -X = West when northDeg=0)
  const studyAE = runSunStudy({ fp, market: "AE", season: "equinox", hour: 16, northDeg: 0 });
  const studyRoomAE = studyAE.rooms.find((r) => r.roomId === "study")!;
  assert.equal(studyRoomAE.windowHit?.facingCardinal, "W");
  assert.ok(studyRoomAE.afternoonWestSunHours >= 3.0, `Expected >=3h afternoon west sun, got ${studyRoomAE.afternoonWestSunHours}h`);
  assert.equal(studyRoomAE.westSunSeverity, "high", "West-facing room in AE triggers high west-sun alert");
  assert.ok(studyRoomAE.westSunWarning !== null, "West-sun warning present");
  assert.ok(studyAE.westSunAlertRooms.includes("study"));

  // Rotate northDeg = 180 -> x=0 now faces East (90°), so zero afternoon west-sun alert!
  const studyEast = runSunStudy({ fp, market: "AE", season: "equinox", hour: 16, northDeg: 180 });
  const studyRoomEast = studyEast.rooms.find((r) => r.roomId === "study")!;
  assert.equal(studyRoomEast.windowHit?.facingCardinal, "E");
  assert.equal(studyRoomEast.afternoonWestSunHours, 0);
  assert.equal(studyRoomEast.westSunSeverity, "none");
  assert.equal(studyRoomEast.westSunWarning, null);
});

test("room Lux illuminance, elderly +30% boost, dark-corner flagging, extra fixtures & Kelvin consistency", () => {
  const fp = loadFloorplan("sg-hdb-4rm");
  const elec = electricalPlan({ fp, placements: [], market: "SG", lookup: findItem });

  // 1. Standard adult household vs senior household (+30% Lux target boost)
  const baseAnalysis = analyzeLighting({
    fp,
    market: "SG",
    settings: { mood: "warm_home", season: "equinox", hour: 19 },
    elecPlan: elec,
    lookup: findItem,
  });
  const seniorAnalysis = analyzeLighting({
    fp,
    market: "SG",
    settings: { mood: "warm_home", season: "equinox", hour: 19 },
    household: { members: [{ id: "m1", age: "senior" }] },
    elecPlan: elec,
    lookup: findItem,
  });

  assert.equal(baseAnalysis.elderlyActive, false);
  assert.equal(seniorAnalysis.elderlyActive, true);
  const baseLiving = baseAnalysis.rooms.find((r) => r.roomKind === "living")!;
  const seniorLiving = seniorAnalysis.rooms.find((r) => r.roomKind === "living")!;
  assert.equal(baseLiving.targetMinLux, ROOM_LUX_TARGETS.living[0]);
  assert.equal(seniorLiving.targetMinLux, Math.round(ROOM_LUX_TARGETS.living[0] * ELDERLY_LUX_BOOST));
  assert.equal(seniorLiving.elderlyBoostApplied, true);

  // 2. Elderly Bright mood raises output lumens so rooms achieve higher avgLux
  const elderlyBright = analyzeLighting({
    fp,
    market: "SG",
    settings: { mood: "elderly_bright", season: "equinox", hour: 19 },
    household: { members: [{ id: "m1", age: "senior" }] },
    elecPlan: elec,
    lookup: findItem,
  });
  const ebLiving = elderlyBright.rooms.find((r) => r.roomKind === "living")!;
  assert.ok(ebLiving.avgLux > seniorLiving.avgLux, `elderly_bright (${ebLiving.avgLux} lx) > warm_home (${seniorLiving.avgLux} lx)`);

  // 3. Dimmed room triggers dark-corner flagging; adding extraFixtures boosts Lux & reduces dark corners
  const dimAnalysis = analyzeLighting({
    fp,
    market: "SG",
    settings: {
      mood: "warm_home",
      season: "equinox",
      hour: 20,
      roomOverrides: { [baseLiving.roomId]: { dimmer: 0.35 } },
    },
    elecPlan: elec,
  });
  const dimLiving = dimAnalysis.rooms.find((r) => r.roomId === baseLiving.roomId)!;
  assert.equal(dimLiving.status, "dim", "severely dimmed living room flagged as dim");
  assert.equal(dimLiving.hasDarkCorners, true, "dimmed living room flags dark corners");
  assert.ok(dimLiving.suggestions.length > 0, "provides actionable fixture suggestions");

  const boostedAnalysis = analyzeLighting({
    fp,
    market: "SG",
    settings: {
      mood: "warm_home",
      season: "equinox",
      hour: 20,
      roomOverrides: { [baseLiving.roomId]: { dimmer: 0.35, extraFixtures: 6 } },
    },
    elecPlan: elec,
  });
  const boostedLiving = boostedAnalysis.rooms.find((r) => r.roomId === baseLiving.roomId)!;
  assert.ok(boostedLiving.avgLux > dimLiving.avgLux * 1.4, `extraFixtures lifted avgLux (${dimLiving.avgLux} -> ${boostedLiving.avgLux})`);
  assert.ok(boostedLiving.darkCornerRatio < dimLiving.darkCornerRatio, "extraFixtures reduced darkCornerRatio");

  // 4. Kelvin consistency check: overriding one room to 5000K in a 3000K mood triggers kelvinMismatch
  const mismatch = analyzeLighting({
    fp,
    market: "SG",
    settings: {
      mood: "warm_home",
      season: "equinox",
      hour: 19,
      roomOverrides: { [baseLiving.roomId]: { kelvin: 5000 } },
    },
  });
  assert.equal(mismatch.kelvinConsistent, false);
  assert.equal(mismatch.kelvinSpreadK, 2000);
  assert.equal(mismatch.rooms.find((r) => r.roomId === baseLiving.roomId)!.kelvinMismatch, true);

  // 5. All grid cells lie inside their assigned room polygons
  const polyById = new Map(fp.rooms.map((r) => [r.id, r.polygon]));
  assert.ok(baseAnalysis.grid.length > 20, "heatmap grid populated");
  for (const cell of baseAnalysis.grid) {
    assert.ok(pointInPolygon({ x: cell.x, z: cell.z }, polyById.get(cell.roomId)!), `cell inside room ${cell.roomId}`);
  }
});

test("standalone agent tools: set_lighting_mood, simulate_lighting, sun_study, and configure_room_lighting", () => {
  assert.ok(LIGHTING_TOOL_DEFS.length >= 4);
  assert.equal(isLightingTool("set_lighting_mood"), true);
  assert.equal(isLightingTool("simulate_lighting"), true);
  assert.equal(isLightingTool("sun_study"), true);
  assert.equal(isLightingTool("configure_room_lighting"), true);
  assert.equal(isLightingTool("nonexistent"), false);

  const design: Design = {
    id: "d-lighting-1",
    createdAt: Date.now(),
    market: "US",
    lang: "en",
    floorplanId: "sg-hdb-4rm",
    north: 45,
    units: "imperial",
    placements: [],
    messages: [],
    notes: [],
  };

  // 1. set_lighting_mood persists onto design.lighting and returns artifact
  const r1 = runLightingTool("set_lighting_mood", { mood: "focus", season: "winter", hour: 14, show_heatmap: true }, { design });
  assert.equal(r1.ok, true);
  assert.equal(r1.artifact?.kind, "lighting");
  assert.equal(design.lighting?.mood, "focus");
  assert.equal(design.lighting?.season, "winter");
  assert.equal(design.lighting?.hour, 14);
  assert.equal(design.lighting?.showHeatmap, true);

  // 2. Room scope guard blocks out-of-scope room override
  const rScope = runLightingTool(
    "set_lighting_mood",
    { room_id: "kitchen", kelvin: 4000 },
    { design, scope: ["living"] },
  );
  assert.equal(rScope.ok, false);

  // 3. simulate_lighting returns structured room Lux data without mutating saved mood
  const r2 = runLightingTool("simulate_lighting", { mood: "cinema", hour: 20 }, { design });
  assert.equal(r2.ok, true);
  assert.equal(design.lighting?.mood, "focus", "simulate_lighting does not overwrite saved mood");
  const d2 = r2.data as { mood: string; rooms: unknown[]; overall_score: number };
  assert.equal(d2.mood, "cinema");
  assert.ok(d2.rooms.length > 0 && d2.overall_score >= 10);

  // 4. sun_study formats penetration in imperial units for US market
  const r3 = runLightingTool("sun_study", { season: "summer", hour: 15 }, { design });
  assert.equal(r3.ok, true);
  const d3 = r3.data as { market: string; latitude: number; rooms: { penetration_display: string }[] };
  assert.equal(d3.market, "US");
  assert.equal(d3.latitude, 37.77);
  assert.ok(d3.rooms.some((r) => r.penetration_display.includes("′")), "imperial feet formatting applied for US");
});

test("persistence: Design.lighting round-trips via PATCH /api/designs/[id], store duplicate & mergeDesign", async () => {
  const { user } = createIsolatedJudgeUser();
  const cookie = `${AUTH_COOKIE}=${createAuthSession(user.id).token}`;
  const { home, design } = await store.createHome({
    name: "Stage 6 Lighting Home",
    market: "JP",
    lang: "ja",
    floorplanId: "sg-hdb-4rm",
    north: 30,
    userId: user.id,
  });

  const patchRes = await patchDesignApi(
    new Request(`http://localhost/api/designs/${design.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({
        lighting: {
          mood: "warm_home",
          season: "winter",
          hour: 16.5,
          showHeatmap: true,
          roomOverrides: { living: { kelvin: 3000, extraFixtures: 2 } },
        },
      }),
    }),
    { params: Promise.resolve({ id: design.id }) },
  );
  assert.equal(patchRes.status, 200);

  const loaded = await store.loadDesign(design.id);
  assert.equal(loaded?.lighting?.mood, "warm_home");
  assert.equal(loaded?.lighting?.season, "winter");
  assert.equal(loaded?.lighting?.hour, 16.5);
  assert.equal(loaded?.lighting?.showHeatmap, true);
  assert.equal(loaded?.lighting?.roomOverrides?.living?.extraFixtures, 2);

  // Duplicate plan in same home copies lighting settings
  const copy = await store.createDesignInHome(home.id, "ja", { from: design.id });
  assert.deepEqual(copy?.lighting, loaded?.lighting);

  // mergeDesign preserves lighting updates cleanly
  const base = structuredClone(loaded!);
  const mine = structuredClone(loaded!);
  mine.lighting = mergeLightingSettings(mine.lighting, { mood: "elderly_bright", hour: 11 });
  const merged = store.mergeDesign(base, mine, structuredClone(loaded!));
  assert.equal(merged.lighting?.mood, "elderly_bright");
  assert.equal(merged.lighting?.hour, 11);
});

test("4-language i18n coverage & Kelvin hex validation across all presets and reports", () => {
  for (const mood of LIGHTING_MOODS) {
    const p = LIGHTING_PRESETS[mood];
    assert.match(p.interiorColorHex, /^#[0-9a-f]{6}$/);
    for (const lang of LANGS) {
      assert.ok(p.name[lang].trim().length > 0, `preset ${mood} name[${lang}]`);
      assert.ok(p.blurb[lang].trim().length > 0, `preset ${mood} blurb[${lang}]`);
    }
  }
  for (const s of SEASONS) {
    for (const lang of LANGS) {
      assert.ok(SEASON_LABEL[s][lang].trim().length > 0, `season ${s}[${lang}]`);
    }
  }
  assert.match(kelvinToHex(2700), /^#[0-9a-f]{6}$/);
  assert.match(kelvinToHex(6500), /^#[0-9a-f]{6}$/);
  assert.equal(defaultLightingSettings({ members: [{ id: "m1", age: "senior" }] }).mood, "elderly_bright");
});
