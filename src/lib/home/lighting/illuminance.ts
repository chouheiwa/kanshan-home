// Stage 6: Deterministic residential illuminance (Lux) simulation, dark-corner & glare checks,
// Kelvin consistency, elderly +30% Lux boost, and 2D floor illuminance heatmap grid.
import { WALL_H, roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import type { ElectricalPlan } from "../electric/plan";
import type { CatalogItem, Finishes, Floorplan, Household, I18n, Placement, Pt, Room, Units } from "../types";
import { CUSTOM_LIGHT_CATALOG } from "./customLights";
import {
  ELDERLY_LUX_BOOST,
  LIGHTING_PRESETS,
  defaultLightingSettings,
  isElderlyLightingActive,
} from "./presets";
import { runSunStudy } from "./sunPath";
import type {
  FixturePoint,
  IlluminanceCell,
  IlluminanceStatus,
  LightingAnalysis,
  LightingIssue,
  LightingSettings,
  RoomIlluminanceReport,
  RoomSunReport,
} from "./types";

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({
  en,
  "zh-Hans": hans,
  "zh-Hant": hant,
  ja,
});

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Base residential illuminance targets [minLux, maxLux] at 0.75m workplane (GB 50034 / JIS Z 9110 / IES residential). */
export const ROOM_LUX_TARGETS: Record<Room["kind"], [number, number]> = {
  living: [150, 300],
  dining: [200, 350],
  kitchen: [300, 500],
  bedroom: [100, 150],
  washitsu: [120, 220],
  study: [300, 500],
  bathroom: [200, 350],
  laundry: [200, 350],
  genkan: [150, 250],
  basement: [150, 300],
  garage: [100, 200],
  stairwell: [120, 220],
  void: [150, 300],
  balcony: [75, 200],
  terrace: [75, 200],
  courtyard: [50, 150],
  other: [300, 500], // study / dining / multi-purpose work area
};

/** Estimate wall surface reflectance (0.18..0.34 effective room-cavity bounce factor) from finish color. */
function wallBounceFactor(finishes?: Finishes): number {
  const hex = (finishes?.wallColor ?? "#f6f3ee").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return 0.28;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b; // 0..1
  return 0.16 + lum * 0.16; // 0.16 (dark charcoal) .. 0.32 (crisp white)
}

/** Generate default ceiling fixture positions for a room when no electrical lighting points exist. */
function defaultRoomFixtures(room: Room, ceilingH: number, kelvin: number): FixturePoint[] {
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const twin =
    room.area > 20
      ? x1 - x0 >= z1 - z0
        ? [
            { x: x0 + (x1 - x0) / 4, z: (z0 + z1) / 2 },
            { x: x1 - (x1 - x0) / 4, z: (z0 + z1) / 2 },
          ]
        : [
            { x: (x0 + x1) / 2, z: z0 + (z1 - z0) / 4 },
            { x: (x0 + x1) / 2, z: z1 - (z1 - z0) / 4 },
          ]
      : [];
  const spots = twin.length && twin.every((p) => pointInPolygon(p, room.polygon)) ? twin : [roomInterior(room.polygon)];
  const baseWatts =
    room.kind === "living"
      ? 24
      : room.kind === "kitchen"
      ? 18
      : room.kind === "bathroom"
      ? 14
      : room.kind === "balcony"
      ? 10
      : 16;
  const efficacy = 95; // lm/W modern residential LED
  return spots.map((pt, idx) => ({
    id: `def-${room.id}-${idx + 1}`,
    roomId: room.id,
    x: r2(pt.x),
    z: r2(pt.z),
    h: ceilingH,
    watts: baseWatts,
    lumens: baseWatts * efficacy,
    kelvin,
    role: room.kind === "kitchen" || room.kind === "other" ? "task" : "ambient",
    source: "room_default",
  }));
}

/** Convert electrical circuit loadW into realistic actual LED fixture wattage & lumens. */
function electricalPointToFixture(
  pt: { id: string; device: string; roomId: string; at: Pt; h: number; loadW: number },
  room: Room,
  kelvin: number,
): FixturePoint {
  if (pt.device === "mirror") {
    const watts = 12;
    return {
      id: pt.id,
      roomId: pt.roomId,
      x: pt.at.x,
      z: pt.at.z,
      h: pt.h,
      watts,
      lumens: watts * 90,
      kelvin: Math.min(4500, Math.max(3500, kelvin)),
      role: "task",
      source: "electrical",
    };
  }
  // Electrical design loadW (40–60W) reserves circuit headroom; actual LED ceiling fixture is ~14–26W
  const watts =
    room.kind === "living"
      ? 26
      : room.kind === "kitchen"
      ? 20
      : room.kind === "bathroom"
      ? 14
      : room.kind === "balcony"
      ? 10
      : 16;
  return {
    id: pt.id,
    roomId: pt.roomId,
    x: pt.at.x,
    z: pt.at.z,
    h: pt.h,
    watts,
    lumens: watts * 95,
    kelvin,
    role: room.kind === "kitchen" || room.kind === "other" ? "task" : "ambient",
    source: "electrical",
  };
}

/** Build a 2D interior sampling grid for a room polygon at step cellSizeM. */
function sampleRoomCells(room: Room, cellSizeM: number): Pt[] {
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const pts: Pt[] = [];
  for (let x = minX + cellSizeM / 2; x < maxX; x += cellSizeM) {
    for (let z = minZ + cellSizeM / 2; z < maxZ; z += cellSizeM) {
      const p = { x: r2(x), z: r2(z) };
      if (pointInPolygon(p, room.polygon)) pts.push(p);
    }
  }
  if (!pts.length) pts.push(roomInterior(room.polygon));
  return pts;
}

/** Point-by-point horizontal illuminance (Lux) from a set of luminaires at workplane height (0.75m). */
function computeArtificialLuxAt(
  pt: Pt,
  fixtures: FixturePoint[],
  roomAreaM2: number,
  bounceFactor: number,
): number {
  const workplaneH = 0.75;
  let direct = 0;
  let totalLumens = 0;
  for (const f of fixtures) {
    totalLumens += f.lumens;
    const dy = Math.max(0.55, f.h - workplaneH);
    const dx = pt.x - f.x;
    const dz = pt.z - f.z;
    const r2Sq = dx * dx + dz * dz + dy * dy;
    // Exact Lambertian point-source horizontal illuminance: E = (Phi * dy^2) / (PI * r^4)
    direct += (f.lumens * dy * dy) / (Math.PI * r2Sq * r2Sq);
  }
  const bounce = (totalLumens * bounceFactor) / Math.max(2.0, roomAreaM2);
  return direct + bounce;
}

/** Deterministic daylight illuminance (Lux) at a floor point from window diffuse sky + direct sun patch. */
function computeDaylightLuxAt(
  pt: Pt,
  room: Room,
  sunReport: RoomSunReport,
  directSunLux: number,
  diffuseSkyLux: number,
  daylightWeight: number,
): number {
  if (daylightWeight <= 0.001 || !sunReport.hasWindow || !sunReport.windowHit) return 0;
  const hit = sunReport.windowHit;
  const winArea = hit.windowWidthM * hit.windowHeightM;
  const dWin = Math.hypot(pt.x - hit.windowMid.x, pt.z - hit.windowMid.z);

  // Diffuse daylight factor decays exponentially with depth from the window
  const baseDf = Math.min(0.085, 0.055 * (winArea / Math.max(4, room.area)));
  const diffuse = diffuseSkyLux * baseDf * Math.exp(-dWin / 2.9) * daylightWeight;

  // Direct sunlight patch contribution (double-glazed window transmittance ~0.72, softened by interior grazing)
  let direct = 0;
  if (hit.receivingDirectSun && hit.sunPatchPolygon.length >= 3 && pointInPolygon(pt, hit.sunPatchPolygon)) {
    direct = directSunLux * 0.055 * Math.max(0.2, hit.incidenceCos) * daylightWeight;
  }

  return diffuse + direct;
}

export type SimulateLightingInput = {
  fp: Floorplan;
  market: string;
  settings?: LightingSettings;
  northDeg?: number;
  household?: Household;
  finishes?: Finishes;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  elecPlan?: ElectricalPlan | null;
  ceilingH?: number;
  units?: Units;
};

/**
 * Full deterministic Lighting Simulation & Year-Round Sun Study analysis:
 * combines sunPath.ts + ElectricalPlan fixtures + lamp furniture + mood presets + elderly boost + reflection.
 */
export function analyzeLighting(input: SimulateLightingInput): LightingAnalysis {
  const {
    fp,
    market,
    northDeg,
    household,
    finishes,
    placements = [],
    lookup,
    elecPlan,
    ceilingH = WALL_H,
    units = "metric",
  } = input;

  const settings = input.settings ?? defaultLightingSettings(household);
  const preset = LIGHTING_PRESETS[settings.mood] ?? LIGHTING_PRESETS.daylight;
  const elderlyActive = isElderlyLightingActive(settings, household);
  const bounceFactor = wallBounceFactor(finishes);

  const sunStudy = runSunStudy({
    fp,
    market,
    season: settings.season,
    hour: settings.hour,
    northDeg,
    ceilingH,
    units,
  });
  const sunByRoom = new Map(sunStudy.rooms.map((r) => [r.roomId, r]));

  // Adaptive cell size keeps grid crisp (0.45m–0.65m) and fast (<1000 cells even for large villas)
  const span = Math.max(fp.bounds.maxX - fp.bounds.minX, fp.bounds.maxZ - fp.bounds.minZ);
  const cellSizeM = span > 16 ? 0.65 : span > 11 ? 0.55 : 0.45;

  const roomReports: RoomIlluminanceReport[] = [];
  const allGrid: IlluminanceCell[] = [];
  const issues: LightingIssue[] = [];

  for (const room of fp.rooms) {
    const ov = settings.roomOverrides?.[room.id];
    const roomKelvin = ov?.kelvin ?? preset.kelvin;
    const dimmer = ov?.dimmer ?? 1.0;
    const extraCount = ov?.extraFixtures ?? 0;

    // Check if this room has a study desk placed (upgrades bedroom/other to task target)
    const hasDesk =
      lookup !== undefined &&
      placements.some((p) => p.roomId === room.id && lookup(p.itemId)?.shape === "desk");

    const baseTarget: [number, number] =
      hasDesk && room.kind === "bedroom"
        ? [250, 450]
        : ROOM_LUX_TARGETS[room.kind] ?? [150, 300];

    const elderlyBoostApplied = elderlyActive && settings.mood !== "cinema";
    const boost = elderlyBoostApplied ? ELDERLY_LUX_BOOST : 1.0;
    const targetMinLux = Math.round(baseTarget[0] * boost);
    const targetMaxLux = Math.round(baseTarget[1] * boost);

    // 1. Collect base fixtures: prefer user-placed custom ceiling lights in this room if present,
    // otherwise fall back to ElectricalPlan points or sensible room defaults.
    const roomCustomLights = (settings.customLights ?? []).filter(
      (l) => l.roomId === room.id && l.enabled !== false,
    );
    const elecLights = (elecPlan?.points ?? []).filter(
      (pt) => pt.roomId === room.id && (pt.device === "light" || pt.device === "mirror"),
    );
    const rawFixtures: FixturePoint[] = roomCustomLights.length
      ? roomCustomLights.map((cl) => {
          const entry = CUSTOM_LIGHT_CATALOG[cl.kind];
          return {
            id: cl.id,
            roomId: cl.roomId,
            x: cl.x,
            z: cl.z,
            h: cl.kind === "wall_sconce" ? 1.65 : cl.kind === "pendant" ? Math.max(1.85, ceilingH - 0.68) : ceilingH,
            watts: cl.watts,
            lumens: Math.round(cl.watts * entry.efficacyLmPerW),
            kelvin: cl.kelvin,
            role: cl.group === "wall_wash" || cl.group === "ambient" ? "accent" : "ambient",
            source: "override_extra" as const,
          };
        })
      : elecLights.length
      ? elecLights.map((pt) => electricalPointToFixture(pt, room, roomKelvin))
      : defaultRoomFixtures(room, ceilingH, roomKelvin);

    // 2. Add plug-in floor / table lamps from placed furniture
    if (lookup) {
      for (const p of placements) {
        if (p.roomId !== room.id) continue;
        const it = lookup(p.itemId);
        if (!it || it.shape !== "lamp") continue;
        const isFloor = it.h >= 1.0;
        const watts = isFloor ? 9 : 6;
        rawFixtures.push({
          id: `lamp-${p.uid}`,
          roomId: room.id,
          x: p.x,
          z: p.z,
          h: Math.min(ceilingH - 0.2, Math.max(0.95, it.h)),
          watts,
          lumens: isFloor ? 820 : 520,
          kelvin: Math.min(3500, roomKelvin),
          role: "accent",
          source: "lamp_furniture",
        });
      }
    }

    // Apply mood role multipliers & dimmer
    const applyMood = (f: FixturePoint): FixturePoint => {
      const mult =
        f.role === "task"
          ? preset.taskMultiplier
          : f.role === "accent"
          ? preset.accentMultiplier
          : preset.ambientMultiplier;
      return {
        ...f,
        lumens: Math.round(f.lumens * mult * dimmer),
        watts: r1(f.watts * Math.max(0.2, mult * dimmer)),
      };
    };

    const fixtures: FixturePoint[] = rawFixtures.map(applyMood);
    const cellsPts = sampleRoomCells(room, cellSizeM);
    const sunReport = sunByRoom.get(room.id)!;

    // 3. Place optional user-requested extra recessed downlights greedily on darkest floor cells
    for (let k = 0; k < extraCount; k++) {
      let darkestPt = cellsPts[0];
      let darkestLux = Infinity;
      for (const pt of cellsPts) {
        const lx = computeArtificialLuxAt(pt, fixtures, room.area, bounceFactor);
        if (lx < darkestLux) {
          darkestLux = lx;
          darkestPt = pt;
        }
      }
      const extraBase: FixturePoint = {
        id: `extra-${room.id}-${k + 1}`,
        roomId: room.id,
        x: darkestPt.x,
        z: darkestPt.z,
        h: ceilingH,
        watts: 9,
        lumens: 850,
        kelvin: roomKelvin,
        role: room.kind === "kitchen" || room.kind === "other" ? "task" : "ambient",
        source: "override_extra",
      };
      fixtures.push(applyMood(extraBase));
    }

    // 4. Evaluate 2D floor illuminance grid
    let sumTotal = 0;
    let sumArt = 0;
    let sumDay = 0;
    let minLux = Infinity;
    let maxLux = 0;
    let darkCells = 0;

    for (const pt of cellsPts) {
      const art = computeArtificialLuxAt(pt, fixtures, room.area, bounceFactor);
      const day = computeDaylightLuxAt(
        pt,
        room,
        sunReport,
        sunStudy.sun.directSunLux,
        sunStudy.sun.diffuseSkyLux,
        preset.daylightWeight,
      );
      const total = art + day;
      sumArt += art;
      sumDay += day;
      sumTotal += total;
      if (total < minLux) minLux = total;
      if (total > maxLux) maxLux = total;
      if (total < targetMinLux * 0.6) darkCells++;

      allGrid.push({
        x: pt.x,
        z: pt.z,
        roomId: room.id,
        lux: Math.round(total),
        artificialLux: Math.round(art),
        daylightLux: Math.round(day),
        normalized: r2(Math.min(1.5, total / Math.max(100, targetMaxLux))),
      });
    }

    const nCells = cellsPts.length;
    const avgLux = Math.round(sumTotal / nCells);
    const artificialAvgLux = Math.round(sumArt / nCells);
    const daylightAvgLux = Math.round(sumDay / nCells);
    const minLuxRound = Math.round(minLux);
    const maxLuxRound = Math.round(maxLux);
    const uniformityRatio = avgLux > 0 ? r2(minLuxRound / avgLux) : 0;
    const darkCornerRatio = r2(darkCells / nCells);
    const hasDarkCorners = settings.mood !== "cinema" && (darkCornerRatio >= 0.2 || uniformityRatio < 0.35);

    const directSunGlare =
      !!sunReport.windowHit?.receivingDirectSun &&
      sunStudy.sun.altitudeDeg < 32 &&
      preset.daylightWeight >= 0.5 &&
      maxLuxRound > 1100;
    const hasGlareRisk = directSunGlare || maxLuxRound > Math.max(targetMaxLux * 2.4, 950);
    const ugrRisk: "low" | "moderate" | "high" =
      hasGlareRisk && (maxLuxRound > 1800 || sunReport.westSunSeverity === "high")
        ? "high"
        : hasGlareRisk
        ? "moderate"
        : "low";

    const kelvinMismatch = Math.abs(roomKelvin - preset.kelvin) > 800;

    let status: IlluminanceStatus = "pass";
    if (settings.mood !== "cinema") {
      if (hasGlareRisk) status = "glare";
      else if (avgLux < targetMinLux * 0.9 || (hasDarkCorners && avgLux < targetMinLux * 1.15)) status = "dim";
    } else if (hasGlareRisk) {
      status = "glare";
    }

    const totalLumens = fixtures.reduce((s, f) => s + f.lumens, 0);
    const totalWatts = r1(fixtures.reduce((s, f) => s + f.watts, 0));

    // Actionable C-end fixture suggestions
    const suggestions: I18n[] = [];
    if (status === "dim") {
      const deficitLumens = Math.max(600, Math.round((targetMinLux - avgLux) * room.area * 1.35));
      const addSpots = Math.max(1, Math.min(6, Math.ceil(deficitLumens / 850)));
      if (room.kind === "kitchen") {
        suggestions.push(
          I(
            `Add under-cabinet LED task strip (4000K, ~${deficitLumens} lm) above the worktop to prevent body shadow when chopping.`,
            `厨房吊柜底部建议增配手扫感应灯带（4000K、约 ${deficitLumens} lm），切菜洗碗不背光挡影。`,
            `廚房吊櫃底建議加裝手掃感應燈帶（4000K、約 ${deficitLumens} lm），切菜洗碗唔背光起影。`,
            `キッチン吊戸棚下に4000K手元LEDバー（約 ${deficitLumens} lm）を追加すると調理時の手元影を防げます。`,
          ),
        );
      } else if (room.kind === "bathroom") {
        suggestions.push(
          I(
            `Add a CRI≥90 anti-fog mirror front light (3500–4000K) and ${addSpots} IP44 recessed downlight(s).`,
            `卫生间建议加装高显指（Ra≥90）防雾镜前灯（3500–4000K）并补 ${addSpots} 盏 IP44 防水筒灯。`,
            `浴室建議加裝高顯指（Ra≥90）防霧鏡前燈（3500–4000K）並補 ${addSpots} 盞 IP44 防水筒燈。`,
            `洗面ミラー前面に高演色（Ra90+）ライト（3500–4000K）と防湿ダウンライト ${addSpots} 灯の追加を推奨。`,
          ),
        );
      } else {
        suggestions.push(
          I(
            `Add ${addSpots} anti-glare recessed downlight(s) (9W / 850 lm, ${roomKelvin}K) or a corner floor lamp to lift ${room.name.en} into ${targetMinLux}–${targetMaxLux} lx.`,
            `建议在暗角补装 ${addSpots} 盏深杯防眩筒灯（9W/850lm，${roomKelvin}K）或角落落地灯，将${room.name["zh-Hans"]}照度提升至 ${targetMinLux}–${targetMaxLux} lx。`,
            `建議喺暗角補裝 ${addSpots} 盞深杯防眩筒燈（9W/850lm，${roomKelvin}K）或角落落地燈，將${room.name["zh-Hant"]}照度提升到 ${targetMinLux}–${targetMaxLux} lx。`,
            `暗がりに深枠グレアレスダウンライト ${addSpots} 灯（9W/850lm・${roomKelvin}K）またはフロアランプを追加し、${targetMinLux}–${targetMaxLux} lx を確保してください。`,
          ),
        );
      }
    } else if (hasDarkCorners) {
      suggestions.push(
        I(
          `Uniformity is ${uniformityRatio} (${Math.round(darkCornerRatio * 100)}% dark corners). Spread light with 2–4 perimeter wall-wash spots instead of 1 bright center fixture.`,
          `均匀度偏低（${uniformityRatio}，约 ${Math.round(darkCornerRatio * 100)}% 边角偏暗），建议用周边洗墙射灯或线型灯带替代单盏强主灯。`,
          `均勻度偏低（${uniformityRatio}，約 ${Math.round(darkCornerRatio * 100)}% 邊角偏暗），建議用周邊洗牆射燈或線型燈帶取代單盞強主燈。`,
          `均斉度が低め（${uniformityRatio}・隅 ${Math.round(darkCornerRatio * 100)}% が暗い）です。中央1灯より壁面ウォッシュや多灯分散が効果的です。`,
        ),
      );
    }

    if (hasGlareRisk) {
      suggestions.push(
        I(
          `Peak ${maxLuxRound} lx carries ${ugrRisk} glare risk. Use sheer day curtains, deep-baffle UGR<19 downlights, or dim overhead fixtures during peak sun.`,
          `局部峰值达 ${maxLuxRound} lx，存在眩光风险。建议白天拉上柔光纱帘，灯具选用深防眩（UGR<19）款式，或调低白天室内灯亮度。`,
          `局部峰值達 ${maxLuxRound} lx，有眩光風險。建議白天拉上柔光紗簾，燈具選用深防眩（UGR<19）款式，或調低白天室內燈亮度。`,
          `最大 ${maxLuxRound} lx でグレアの恐れがあります。昼間はレースカーテンを併用し、UGR<19 の深枠器具や調光を推奨します。`,
        ),
      );
    }

    if (kelvinMismatch) {
      suggestions.push(
        I(
          `Room color temp (${roomKelvin}K) differs sharply from the home mood (${preset.kelvin}K). Keep adjacent rooms within ±500K for visual comfort.`,
          `该房间色温（${roomKelvin}K）与全屋氛围（${preset.kelvin}K）偏差过大，相邻空间建议控制在 ±500K 以内避免视觉割裂。`,
          `呢間房色溫（${roomKelvin}K）同全屋氛圍（${preset.kelvin}K）相差太大，相鄰空間建議控制喺 ±500K 以內避免視覺割裂。`,
          `色温度（${roomKelvin}K）が全体モード（${preset.kelvin}K）と大きく異なります。隣接室は ±500K 以内に揃えると自然です。`,
        ),
      );
    }

    if (sunReport.westSunWarning) {
      suggestions.push(sunReport.westSunWarning);
    }

    const explain = I(
      `Avg ${avgLux} lx (artificial ${artificialAvgLux} + daylight ${daylightAvgLux}; min ${minLuxRound} / max ${maxLuxRound} lx; uniformity ${uniformityRatio}) vs target ${targetMinLux}–${targetMaxLux} lx${elderlyBoostApplied ? " (+30% elderly standard)" : ""}.`,
      `平均照度 ${avgLux} lx（灯具 ${artificialAvgLux} + 日光 ${daylightAvgLux}；最低 ${minLuxRound} / 最高 ${maxLuxRound} lx；均匀度 ${uniformityRatio}），参考标准 ${targetMinLux}–${targetMaxLux} lx${elderlyBoostApplied ? "（已按适老标准 +30%）" : ""}。`,
      `平均照度 ${avgLux} lx（燈具 ${artificialAvgLux} + 日光 ${daylightAvgLux}；最低 ${minLuxRound} / 最高 ${maxLuxRound} lx；均勻度 ${uniformityRatio}），參考標準 ${targetMinLux}–${targetMaxLux} lx${elderlyBoostApplied ? "（已按適老標準 +30%）" : ""}。`,
      `平均照度 ${avgLux} lx（人工 ${artificialAvgLux}＋自然光 ${daylightAvgLux}・最小 ${minLuxRound}／最大 ${maxLuxRound} lx・均斉度 ${uniformityRatio}）、推奨 ${targetMinLux}–${targetMaxLux} lx${elderlyBoostApplied ? "（シニア基準 +30%）" : ""}。`,
    );

    roomReports.push({
      roomId: room.id,
      roomName: room.name,
      roomKind: room.kind,
      areaM2: room.area,
      targetMinLux,
      targetMaxLux,
      elderlyBoostApplied,
      avgLux,
      minLux: minLuxRound,
      maxLux: maxLuxRound,
      uniformityRatio,
      artificialAvgLux,
      daylightAvgLux,
      kelvin: roomKelvin,
      status,
      darkCornerRatio,
      hasDarkCorners,
      hasGlareRisk,
      ugrRisk,
      kelvinMismatch,
      fixtureCount: fixtures.length,
      totalLumens,
      totalWatts,
      fixtures,
      suggestions,
      explain,
    });

    if (status === "dim") {
      issues.push({
        level: "warn",
        roomId: room.id,
        code: "room_dim",
        message: I(
          `${room.name.en} is under-lit (${avgLux} lx vs ${targetMinLux}–${targetMaxLux} lx target).`,
          `${room.name["zh-Hans"]}偏暗（平均 ${avgLux} lx，建议 ${targetMinLux}–${targetMaxLux} lx）。`,
          `${room.name["zh-Hant"]}偏暗（平均 ${avgLux} lx，建議 ${targetMinLux}–${targetMaxLux} lx）。`,
          `${room.name.ja}の照度が不足しています（平均 ${avgLux} lx／目安 ${targetMinLux}–${targetMaxLux} lx）。`,
        ),
      });
    } else if (status === "glare") {
      issues.push({
        level: ugrRisk === "high" ? "risk" : "warn",
        roomId: room.id,
        code: "room_glare",
        message: I(
          `${room.name.en} has glare risk (peak ${maxLuxRound} lx).`,
          `${room.name["zh-Hans"]}存在眩光风险（局部峰值 ${maxLuxRound} lx）。`,
          `${room.name["zh-Hant"]}有眩光風險（局部峰值 ${maxLuxRound} lx）。`,
          `${room.name.ja}にグレアの恐れがあります（最大 ${maxLuxRound} lx）。`,
        ),
      });
    }

    if (sunReport.westSunSeverity === "high") {
      issues.push({
        level: "warn",
        roomId: room.id,
        code: "west_sun_high",
        message: sunReport.westSunWarning!,
      });
    }
  }

  const kelvins = roomReports.map((r) => r.kelvin);
  const kelvinSpreadK = kelvins.length ? Math.max(...kelvins) - Math.min(...kelvins) : 0;
  const kelvinConsistent = kelvinSpreadK <= 800;

  if (!kelvinConsistent) {
    issues.push({
      level: "warn",
      code: "kelvin_mismatch",
      message: I(
        `Color temperatures vary by ${kelvinSpreadK}K across rooms. Keep whole-home Kelvin spread within 800K for a cohesive look.`,
        `各房间色温跨度达 ${kelvinSpreadK}K，建议全屋色温差控制在 800K 以内（如统一 3000K–3500K 或 4000K）以保证高级感。`,
        `各房間色溫跨度達 ${kelvinSpreadK}K，建議全屋色溫差控制喺 800K 以內以保持視覺統一。`,
        `部屋間の色温度差が ${kelvinSpreadK}K あります。家全体で 800K 以内に揃えると落ち着いた印象になります。`,
      ),
    });
  }

  if (!sunStudy.northSet) {
    issues.push({
      level: "info",
      code: "north_unset",
      message: I(
        "Compass north is not set yet (assuming plan-top = North). Rotate the North Arrow in Floor plan & walls for exact sun & west-glare checks.",
        "尚未设置户型实际朝向（当前按「上北下南」估算）。可在「户型和墙体」中旋转指北针以获得精准日照与西晒分析。",
        "仲未設定戶型實際方向（目前按「上北下南」估算）。可喺「戶型同牆體」旋轉指北針以獲得精準日照同西斜分析。",
        "方位が未設定のため上を北として試算しています。「間取りと壁」で方位記号を合わせると正確な日照解析になります。",
      ),
    });
  }

  const passCount = roomReports.filter((r) => r.status === "pass").length;
  const dimCount = roomReports.filter((r) => r.status === "dim").length;
  const glareCount = roomReports.filter((r) => r.status === "glare").length;
  const totalLightingWatts = r1(roomReports.reduce((s, r) => s + r.totalWatts, 0));
  const totalLightingLumens = roomReports.reduce((s, r) => s + r.totalLumens, 0);

  const rawScore = roomReports.length
    ? (passCount / roomReports.length) * 85 + (kelvinConsistent ? 15 : 5) - sunStudy.westSunAlertRooms.length * 4
    : 100;
  const overallScore = Math.max(10, Math.min(100, Math.round(rawScore)));

  const explain = I(
    `${preset.name.en} (${preset.kelvin}K): ${passCount}/${roomReports.length} rooms pass Lux standards · ${totalLightingWatts}W total LED load (${totalLightingLumens} lm)${elderlyActive ? " · Elderly +30% Lux check active" : ""}.`,
    `${preset.name["zh-Hans"]}（${preset.kelvin}K）：${passCount}/${roomReports.length} 间房照度达标 · 照明总功率约 ${totalLightingWatts}W（${totalLightingLumens} lm）${elderlyActive ? " · 已启用适老 +30% 照度标准" : ""}。`,
    `${preset.name["zh-Hant"]}（${preset.kelvin}K）：${passCount}/${roomReports.length} 間房照度達標 · 照明總功率約 ${totalLightingWatts}W（${totalLightingLumens} lm）${elderlyActive ? " · 已啟用適老 +30% 照度標準" : ""}。`,
    `${preset.name.ja}（${preset.kelvin}K）：${passCount}/${roomReports.length} 室が照度基準適合・合計約 ${totalLightingWatts}W（${totalLightingLumens} lm）${elderlyActive ? "・シニア +30% 基準適用中" : ""}。`,
  );

  return {
    settings,
    preset,
    elderlyActive,
    sunStudy,
    rooms: roomReports,
    grid: allGrid,
    cellSizeM,
    overallScore,
    passCount,
    dimCount,
    glareCount,
    kelvinConsistent,
    kelvinSpreadK,
    totalLightingWatts,
    totalLightingLumens,
    issues,
    explain,
  };
}
