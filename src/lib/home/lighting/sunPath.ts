// Stage 6: Pure-TS deterministic solar path, window sunlight penetration depth, and west-sun glare engine.
// Driven by market latitude (SG/MY/AU/JP/HK/US/AE), season declination, local solar hour (6..20), and north.ts compass.
import { WALL_H, windowFor } from "../geometry";
import { normNorth } from "../north";
import type { Floorplan, I18n, Pt, Room, Units } from "../types";
import { fmtRoomLen } from "../units";
import { kelvinToHex } from "./presets";
import type {
  CardinalDir,
  MarketSolarProfile,
  RoomSunReport,
  Season,
  SunPosition,
  SunStudyReport,
  WestSunSeverity,
  WindowSunHit,
} from "./types";

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

const I = (en: string, hans: string, hant: string, ja: string): I18n => ({
  en,
  "zh-Hans": hans,
  "zh-Hant": hant,
  ja,
});

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export const MARKET_SOLAR_PROFILES: Record<string, MarketSolarProfile> = {
  CN: { code: "CN", latitude: 31.2, climate: "subtropical", peakDirectLux: 82000, peakDiffuseLux: 15000, westSunHeatSeverity: 1.15 },
  SG: { code: "SG", latitude: 1.35, climate: "equatorial", peakDirectLux: 88000, peakDiffuseLux: 16500, westSunHeatSeverity: 1.25 },
  MY: { code: "MY", latitude: 3.14, climate: "equatorial", peakDirectLux: 86000, peakDiffuseLux: 16000, westSunHeatSeverity: 1.25 },
  AU: { code: "AU", latitude: -33.87, climate: "temperate", peakDirectLux: 92000, peakDiffuseLux: 15000, westSunHeatSeverity: 1.15 },
  JP: { code: "JP", latitude: 35.68, climate: "temperate", peakDirectLux: 80000, peakDiffuseLux: 14000, westSunHeatSeverity: 1.0 },
  HK: { code: "HK", latitude: 22.32, climate: "subtropical", peakDirectLux: 84000, peakDiffuseLux: 15000, westSunHeatSeverity: 1.15 },
  US: { code: "US", latitude: 37.77, climate: "temperate", peakDirectLux: 82000, peakDiffuseLux: 14000, westSunHeatSeverity: 1.0 },
  AE: { code: "AE", latitude: 25.2, climate: "arid", peakDirectLux: 98000, peakDiffuseLux: 17000, westSunHeatSeverity: 1.35 },
};

export const SEASON_DECLINATION_DEG: Record<Season, number> = {
  equinox: 0,
  summer: 23.44,
  winter: -23.44,
};

export function marketSolarProfile(marketCode: string): MarketSolarProfile {
  const code = (marketCode || "SG").toUpperCase();
  return MARKET_SOLAR_PROFILES[code] ?? MARKET_SOLAR_PROFILES.SG;
}

export function compassToCardinal(deg: number): CardinalDir {
  const norm = ((deg % 360) + 360) % 360;
  const dirs: CardinalDir[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(norm / 45) % 8];
}

export const CARDINAL_LABEL: Record<CardinalDir, I18n> = {
  N: I("North", "朝北", "朝北", "北向き"),
  NE: I("Northeast", "朝东北", "朝東北", "北東向き"),
  E: I("East", "朝东", "朝東", "東向き"),
  SE: I("Southeast", "朝东南", "朝東南", "南東向き"),
  S: I("South", "朝南", "朝南", "南向き"),
  SW: I("Southwest", "朝西南", "朝西南", "南西向き"),
  W: I("West", "朝西", "朝西", "西向き"),
  NW: I("Northwest", "朝西北", "朝西北", "北西向き"),
};

/**
 * Pure-TS deterministic solar position from market latitude, season declination, local solar hour (6..20),
 * and Floorplan.north compass rotation (degrees clockwise from top of plan = -Z).
 */
export function computeSunPosition(input: {
  market: string;
  season: Season;
  hour: number;
  northDeg?: number;
}): SunPosition {
  const profile = marketSolarProfile(input.market);
  const latDeg = profile.latitude;
  const decDeg = SEASON_DECLINATION_DEG[input.season];
  const hour = Math.max(0, Math.min(24, input.hour));
  const hourAngleDeg = (hour - 12) * 15;

  const lat = latDeg * DEG;
  const dec = decDeg * DEG;
  const ha = hourAngleDeg * DEG;

  // Exact ENU (East-North-Up) unit vector toward the sun:
  //   e = -cos(dec) * sin(ha)                 (morning ha<0 -> East > 0; afternoon ha>0 -> West < 0)
  //   n = sin(dec)*cos(lat) - cos(dec)*sin(lat)*cos(ha)
  //   u = sin(lat)*sin(dec) + cos(lat)*cos(dec)*cos(ha)
  const e = -Math.cos(dec) * Math.sin(ha);
  const n = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha);
  const u = Math.max(-1, Math.min(1, Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha)));

  const altitudeDeg = Math.asin(u) * RAD;
  const azimuthDeg = ((Math.atan2(e, n) * RAD) % 360 + 360) % 360;
  const isDaylight = altitudeDeg > 0.5;

  // Map compass azimuth into floorplan/Three.js horizontal coordinates:
  // Plan top (-Z) is 0°, clockwise (+X right = 90°, +Z bottom = 180°, -X left = 270°).
  // When Floorplan.north = northDeg, True North points at planAngle = northDeg.
  // Therefore compass azimuth az points at planAngle = northDeg + az.
  const northDeg = normNorth(input.northDeg) ?? 0;
  const planAngleRad = (northDeg + azimuthDeg) * DEG;
  const hx = Math.sin(planAngleRad);
  const hz = -Math.cos(planAngleRad);
  const cosAlt = Math.cos(altitudeDeg * DEG);

  const sunVector3D: [number, number, number] = [r3(cosAlt * hx), r3(u), r3(cosAlt * hz)];
  const rayDir2D: Pt = { x: r3(-hx), z: r3(-hz) };

  // Atmospheric transmission & sky color temperature by solar elevation
  let directSunLux = 0;
  let diffuseSkyLux = 0;
  let sunColorHex = "#ffd8a8";
  let skyColorHex = "#24304a";

  if (isDaylight) {
    const sinAlt = Math.max(0.01, u);
    // Kasten-Young style air-mass approximation (clamped for low horizon)
    const airMass = 1 / Math.max(0.08, sinAlt + 0.15 * Math.pow(altitudeDeg + 3.885, -1.253));
    const transmittance = Math.pow(0.76, Math.pow(airMass, 0.678));
    directSunLux = Math.round(profile.peakDirectLux * transmittance * Math.min(1, altitudeDeg / 12));
    diffuseSkyLux = Math.round(profile.peakDiffuseLux * Math.pow(sinAlt, 0.55));

    // Sun Kelvin warms dramatically near horizon (~2700K at 5°) and reaches ~5600K above 45°
    const sunKelvin = Math.round(2500 + 3100 * Math.min(1, Math.pow(altitudeDeg / 45, 0.65)));
    sunColorHex = kelvinToHex(sunKelvin);

    if (altitudeDeg < 12) skyColorHex = "#f4c89a";
    else if (altitudeDeg < 25) skyColorHex = "#e8e4da";
    else skyColorHex = "#dcebfa";
  } else if (altitudeDeg > -6) {
    // Civil twilight residual sky glow
    const tw = (altitudeDeg + 6) / 6.5;
    diffuseSkyLux = Math.round(450 * tw);
    skyColorHex = "#42506d";
    sunColorHex = "#e2956b";
  }

  return {
    market: profile.code,
    latitude: latDeg,
    season: input.season,
    declinationDeg: decDeg,
    hour,
    hourAngleDeg: r1(hourAngleDeg),
    altitudeDeg: r2(altitudeDeg),
    azimuthDeg: r2(azimuthDeg),
    isDaylight,
    northDeg,
    sunVector3D,
    rayDir2D,
    skyColorHex,
    sunColorHex,
    directSunLux,
    diffuseSkyLux,
  };
}

/** Distance from an origin point along a 2D unit ray to the room's polygon boundary (far wall). */
function rayDistanceToRoomWall(origin: Pt, dir: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const den = dir.x * ez - dir.z * ex;
    if (Math.abs(den) < 1e-8) continue;
    const t = ((a.x - origin.x) * ez - (a.z - origin.z) * ex) / den;
    const u = ((a.x - origin.x) * dir.z - (a.z - origin.z) * dir.x) / den;
    if (t > 0.05 && u >= -1e-4 && u <= 1 + 1e-4) {
      best = Math.min(best, t);
    }
  }
  return Number.isFinite(best) ? best : 4.0;
}

/** Compute window sunlight hit, penetration depth, and 2D sunlit floor patch for a single room at a given sun position. */
export function computeWindowSunHit(
  room: Room,
  fp: Floorplan,
  sun: SunPosition,
  ceilingH = WALL_H,
): WindowSunHit | null {
  const win = windowFor(room, fp);
  if (!win) return null;

  const outward: Pt = { x: -win.inward.x, z: -win.inward.z };
  const windowMid: Pt = { x: r3((win.a.x + win.b.x) / 2), z: r3((win.a.z + win.b.z) / 2) };
  // Plan angle of outward normal clockwise from plan top (-Z)
  const outPlanDeg = ((Math.atan2(outward.x, -outward.z) * RAD) % 360 + 360) % 360;
  const facingCompassDeg = r1(((outPlanDeg - sun.northDeg) % 360 + 360) % 360);
  const facingCardinal = compassToCardinal(facingCompassDeg);

  // Horizontal unit vector toward sun on plan
  const sunH: Pt = { x: -sun.rayDir2D.x, z: -sun.rayDir2D.z };
  const incidenceCos = r3(sunH.x * outward.x + sunH.z * outward.z);
  const receivingDirectSun = sun.isDaylight && sun.altitudeDeg >= 2 && incidenceCos > 0.08;

  const headH = Math.min(ceilingH - 0.1, win.sill + win.height);
  let penetrationDepthM = 0;
  let sunPatchPolygon: Pt[] = [];

  if (receivingDirectSun) {
    const tanAlt = Math.max(0.05, Math.tan(sun.altitudeDeg * DEG));
    const rawHeadRay = headH / tanAlt;
    const rawSillRay = win.sill / tanAlt;

    // Slight inward nudge so ray origin is strictly inside room
    const nudge = (p: Pt): Pt => ({ x: p.x + win.inward.x * 0.03, z: p.z + win.inward.z * 0.03 });
    const midMaxRay = rayDistanceToRoomWall(nudge(windowMid), sun.rayDir2D, room.polygon);
    const aMaxRay = rayDistanceToRoomWall(nudge(win.a), sun.rayDir2D, room.polygon);
    const bMaxRay = rayDistanceToRoomWall(nudge(win.b), sun.rayDir2D, room.polygon);

    const effMidRay = Math.min(rawHeadRay, midMaxRay);
    // Perpendicular penetration depth from window plane into room
    penetrationDepthM = r2(Math.max(0, effMidRay * incidenceCos));

    const projectPt = (base: Pt, distRay: number): Pt => ({
      x: r3(base.x + sun.rayDir2D.x * distRay),
      z: r3(base.z + sun.rayDir2D.z * distRay),
    });

    const nearA = Math.min(rawSillRay, aMaxRay * 0.92);
    const farA = Math.min(rawHeadRay, aMaxRay);
    const nearB = Math.min(rawSillRay, bMaxRay * 0.92);
    const farB = Math.min(rawHeadRay, bMaxRay);

    if (farA > nearA + 0.05 || farB > nearB + 0.05) {
      sunPatchPolygon = [
        projectPt(win.a, nearA),
        projectPt(win.b, nearB),
        projectPt(win.b, farB),
        projectPt(win.a, farA),
      ];
    }
  }

  return {
    roomId: room.id,
    windowA: win.a,
    windowB: win.b,
    windowMid,
    windowWidthM: r2(win.width),
    sillM: win.sill,
    windowHeightM: win.height,
    facingCompassDeg,
    facingCardinal,
    incidenceCos,
    receivingDirectSun,
    penetrationDepthM,
    sunPatchPolygon,
  };
}

/** Run full-day & instantaneous sun study across every room of the floorplan. */
export function runSunStudy(input: {
  fp: Floorplan;
  market: string;
  season: Season;
  hour: number;
  northDeg?: number;
  ceilingH?: number;
  units?: Units;
}): SunStudyReport {
  const { fp, market, season, hour, ceilingH = WALL_H, units = "metric" } = input;
  const profile = marketSolarProfile(market);
  const northSet = input.northDeg !== undefined && normNorth(input.northDeg) !== undefined;
  const sun = computeSunPosition({ market, season, hour, northDeg: input.northDeg });

  // Sample 06:00..20:00 every 0.5h (29 steps) for deterministic daily direct-sun & west-sun hours
  const daySamples: SunPosition[] = [];
  for (let h = 6; h <= 20 + 1e-6; h += 0.5) {
    daySamples.push(computeSunPosition({ market, season, hour: h, northDeg: input.northDeg }));
  }

  const rooms: RoomSunReport[] = fp.rooms.map((room) => {
    const windowHit = computeWindowSunHit(room, fp, sun, ceilingH);
    if (!windowHit) {
      return {
        roomId: room.id,
        roomName: room.name,
        roomKind: room.kind,
        hasWindow: false,
        windowHit: null,
        dailyDirectSunHours: 0,
        afternoonWestSunHours: 0,
        maxPenetrationM: 0,
        westSunSeverity: "none",
        westSunWarning: null,
        daylightScore: 15,
        explain: I(
          `${room.name.en} has no exterior window — relies on artificial lighting.`,
          `${room.name["zh-Hans"]}无外窗，采光完全依赖室内人工照明。`,
          `${room.name["zh-Hant"]}無外窗，採光完全依賴室內人工照明。`,
          `${room.name.ja}は外窓がないため、人工照明に依存します。`,
        ),
      };
    }

    let directSteps = 0;
    let westSteps = 0;
    let maxPen = windowHit.penetrationDepthM;

    for (const sample of daySamples) {
      const hit = computeWindowSunHit(room, fp, sample, ceilingH);
      if (!hit || !hit.receivingDirectSun) continue;
      directSteps++;
      if (hit.penetrationDepthM > maxPen) maxPen = hit.penetrationDepthM;
      // Afternoon west sun: 13:30–19:00 with sun in western sky (azimuth 210°–330°)
      if (sample.hour >= 13.5 && sample.hour <= 19.0 && sample.azimuthDeg >= 210 && sample.azimuthDeg <= 330 && hit.incidenceCos > 0.12) {
        westSteps++;
      }
    }

    const dailyDirectSunHours = r1(directSteps * 0.5);
    const afternoonWestSunHours = r1(westSteps * 0.5);
    const maxPenetrationM = r2(maxPen);
    const weightedWest = afternoonWestSunHours * profile.westSunHeatSeverity;
    const westSunSeverity: WestSunSeverity = weightedWest >= 3.0 ? "high" : weightedWest >= 1.5 ? "moderate" : "none";

    const dirLbl = CARDINAL_LABEL[windowHit.facingCardinal];
    let westSunWarning: I18n | null = null;
    if (westSunSeverity === "high") {
      westSunWarning = I(
        `Strong afternoon west sun (${afternoonWestSunHours}h, ${dirLbl.en} window): expect heat buildup & screen glare. Add double-layer blackout + sheer curtains or Low-E solar film.`,
        `重度西晒预警（午后直晒 ${afternoonWestSunHours} 小时，${dirLbl["zh-Hans"]}窗）：易闷热及电视/书桌反光，建议配双层遮光+纱帘或贴隔热防晒膜。`,
        `重度西斜預警（午後直曬 ${afternoonWestSunHours} 小時，${dirLbl["zh-Hant"]}窗）：容易悶熱同反光，建議配雙層遮光+紗簾或貼隔熱防曬膜。`,
        `強い西日注意（午後 ${afternoonWestSunHours} 時間直射・${dirLbl.ja}）：室温上昇とグレア対策に遮光＋レースの二重カーテンや遮熱フィルムを推奨。`,
      );
    } else if (westSunSeverity === "moderate") {
      westSunWarning = I(
        `Moderate afternoon glare (${afternoonWestSunHours}h, ${dirLbl.en} window): use daytime sheer curtains and angle TV/desk perpendicular to the window.`,
        `轻度西晒提示（午后直晒 ${afternoonWestSunHours} 小时，${dirLbl["zh-Hans"]}窗）：建议加装幻影纱/百叶帘，电视和书桌与窗户垂直摆放防反光。`,
        `輕度西斜提示（午後直曬 ${afternoonWestSunHours} 小時，${dirLbl["zh-Hant"]}窗）：建議加裝柔紗簾/百葉簾，電視同書枱與窗戶垂直擺放防反光。`,
        `午後の西日あり（${afternoonWestSunHours} 時間・${dirLbl.ja}）：レースカーテンやブラインド併用、TV・デスクは窓と垂直配置が安心です。`,
      );
    }

    // Daylight score favors 2–5h gentle direct sun, penalizes 0h or severe west glare
    const baseScore = Math.min(85, 35 + dailyDirectSunHours * 11) + (maxPenetrationM >= 1.2 ? 15 : Math.round(maxPenetrationM * 10));
    const penalty = westSunSeverity === "high" ? 18 : westSunSeverity === "moderate" ? 6 : 0;
    const daylightScore = Math.max(15, Math.min(100, Math.round(baseScore - penalty)));

    const depthTxt = fmtRoomLen(windowHit.penetrationDepthM, units);
    const maxTxt = fmtRoomLen(maxPenetrationM, units);
    const explain = windowHit.receivingDirectSun
      ? I(
          `${dirLbl.en} window (${windowHit.facingCompassDeg}°): direct sunlight reaches ${depthTxt} indoors right now (${dailyDirectSunHours}h/day, peak depth ${maxTxt}).`,
          `${dirLbl["zh-Hans"]}窗（方位 ${windowHit.facingCompassDeg}°）：当前阳光进深 ${depthTxt}，全日直晒约 ${dailyDirectSunHours} 小时（最大进深 ${maxTxt}）。`,
          `${dirLbl["zh-Hant"]}窗（方位 ${windowHit.facingCompassDeg}°）：目前陽光進深 ${depthTxt}，全日直曬約 ${dailyDirectSunHours} 小時（最大進深 ${maxTxt}）。`,
          `${dirLbl.ja}窓（方位 ${windowHit.facingCompassDeg}°）：現在の日射到達 ${depthTxt}、1日合計 ${dailyDirectSunHours} 時間（最大 ${maxTxt}）。`,
        )
      : I(
          `${dirLbl.en} window (${windowHit.facingCompassDeg}°): indirect sky light at this hour (${dailyDirectSunHours}h/day direct sun, peak depth ${maxTxt}).`,
          `${dirLbl["zh-Hans"]}窗（方位 ${windowHit.facingCompassDeg}°）：此时段为柔和漫射天光，全日直晒约 ${dailyDirectSunHours} 小时（最大进深 ${maxTxt}）。`,
          `${dirLbl["zh-Hant"]}窗（方位 ${windowHit.facingCompassDeg}°）：此時段為柔和漫射天光，全日直曬約 ${dailyDirectSunHours} 小時（最大進深 ${maxTxt}）。`,
          `${dirLbl.ja}窓（方位 ${windowHit.facingCompassDeg}°）：この時刻は間接天空光。1日の直射は約 ${dailyDirectSunHours} 時間（最大 ${maxTxt}）。`,
        );

    return {
      roomId: room.id,
      roomName: room.name,
      roomKind: room.kind,
      hasWindow: true,
      windowHit,
      dailyDirectSunHours,
      afternoonWestSunHours,
      maxPenetrationM,
      westSunSeverity,
      westSunWarning,
      daylightScore,
      explain,
    };
  });

  const windowed = rooms.filter((r) => r.hasWindow);
  const avgDailySunHours = windowed.length
    ? r1(windowed.reduce((s, r) => s + r.dailyDirectSunHours, 0) / windowed.length)
    : 0;
  const westSunAlertRooms = rooms.filter((r) => r.westSunSeverity !== "none").map((r) => r.roomId);

  const hemiNote = profile.latitude < 0 ? `${Math.abs(profile.latitude)}°S` : `${profile.latitude}°N`;
  const summary = I(
    `${profile.code} (${hemiNote}) · Sun alt ${sun.altitudeDeg}°, az ${sun.azimuthDeg}° · Avg ${avgDailySunHours}h direct sun/day${westSunAlertRooms.length ? ` · ${westSunAlertRooms.length} room(s) with afternoon west-sun glare` : ""}.`,
    `${profile.code}（纬度 ${hemiNote}）· 太阳高度角 ${sun.altitudeDeg}°、方位角 ${sun.azimuthDeg}° · 窗房日均直晒 ${avgDailySunHours} 小时${westSunAlertRooms.length ? ` · ${westSunAlertRooms.length} 间房有午后西晒风险` : ""}。`,
    `${profile.code}（緯度 ${hemiNote}）· 太陽高度角 ${sun.altitudeDeg}°、方位角 ${sun.azimuthDeg}° · 有窗房日均直曬 ${avgDailySunHours} 小時${westSunAlertRooms.length ? ` · ${westSunAlertRooms.length} 間房有午後西斜風險` : ""}。`,
    `${profile.code}（緯度 ${hemiNote}）・太陽高度 ${sun.altitudeDeg}°・方位 ${sun.azimuthDeg}°・平均直射 ${avgDailySunHours} 時間/日${westSunAlertRooms.length ? `・西日注意 ${westSunAlertRooms.length} 室` : ""}。`,
  );

  return {
    sun,
    marketProfile: profile,
    northSet,
    rooms,
    westSunAlertRooms,
    avgDailySunHours,
    summary,
  };
}
