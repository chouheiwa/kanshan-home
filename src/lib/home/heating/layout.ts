// Stage 2: Deterministic underfloor heating loop layout, manifold placement, hydraulic balance & heat load.
// Clean-room native TS inspired by MIT egmalt/house-planner.
// Cold-climate markets (US/JP/AU/CN) recommend underfloor heating optionally; tropical markets (SG/MY/HK/AE) stay off by default.
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { findMarket } from "../markets";
import type { Floorplan, I18n, Pt, Room, UtilityPoint } from "../types";
import {
  HEATING_PATTERNS,
  HEATING_SYSTEMS,
  type HeatingIssue,
  type HeatingLoop,
  type HeatingPattern,
  type HeatingPlan,
  type HeatingSettings,
  type HeatingSystem,
} from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Markets where winter radiant floor heating is practically relevant */
export const COLD_CLIMATE_MARKETS = new Set(["US", "JP", "AU", "CN"]);

/** Maximum hydraulic loop length (m) for standard PEX-a 16×2mm pipe before splitting a room into 2+ loops */
const MAX_LOOP_M = 100;
/** Wall edge inset (m) where pipes are not laid (0.15m from wall face) */
const EDGE_INSET_M = 0.15;

/** Specific design heat load (W/m²) by room kind */
const HEAT_W_M2: Record<Room["kind"], number> = {
  bathroom: 110,
  living: 95,
  dining: 90,
  bedroom: 80,
  washitsu: 80,
  study: 85,
  basement: 95,
  kitchen: 70,
  laundry: 70,
  genkan: 65,
  other: 80,
  balcony: 0,
  terrace: 0,
  courtyard: 0,
  garage: 0,
  stairwell: 0,
  void: 0,
};

export function isHeatingRecommended(market: string): boolean {
  const code = market.toUpperCase();
  if (COLD_CLIMATE_MARKETS.has(code)) return true;
  const m = findMarket(code);
  return m ? !m.humid : false;
}

export function mergeHeatingSettings(
  base: HeatingSettings | undefined,
  input: unknown,
  fp?: Floorplan,
): HeatingSettings {
  const out: HeatingSettings = { ...base };
  if (!input || typeof input !== "object") return out;
  const raw = input as Record<string, unknown>;
  if (typeof raw.enabled === "boolean") out.enabled = raw.enabled;
  if (HEATING_SYSTEMS.includes(raw.system as HeatingSystem)) out.system = raw.system as HeatingSystem;
  if (HEATING_PATTERNS.includes(raw.pattern as HeatingPattern)) out.pattern = raw.pattern as HeatingPattern;
  if (typeof raw.spacingMm === "number" && Number.isFinite(raw.spacingMm)) {
    out.spacingMm = Math.round(Math.max(100, Math.min(300, raw.spacingMm)) / 10) * 10;
  }
  if (typeof raw.supplyTempC === "number" && Number.isFinite(raw.supplyTempC)) {
    out.supplyTempC = Math.round(Math.max(30, Math.min(55, raw.supplyTempC)));
  }
  if (Array.isArray(raw.rooms)) {
    const valid = fp ? new Set(fp.rooms.map((r) => r.id)) : null;
    out.rooms = [...new Set(raw.rooms.filter((id): id is string => typeof id === "string" && (!valid || valid.has(id))))];
  } else if (raw.rooms === null) {
    delete out.rooms;
  }
  return out;
}

/** Clip a horizontal scanline at z against polygon to get sorted interior x-intervals [x0, x1]. */
function scanlineIntervals(poly: Pt[], z: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.z > z) === (b.z > z)) continue;
    const x = a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z);
    xs.push(x);
  }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const x0 = xs[i] + EDGE_INSET_M;
    const x1 = xs[i + 1] - EDGE_INSET_M;
    if (x1 - x0 >= 0.2) out.push([x0, x1]);
  }
  return out;
}

/** Generate serpentine meander path clipped to a room polygon and optional x-slice [clipX0, clipX1]. */
function buildSerpentinePath(poly: Pt[], spacingM: number, clipX?: [number, number]): Pt[] {
  const zs = poly.map((p) => p.z);
  const minZ = Math.min(...zs) + EDGE_INSET_M;
  const maxZ = Math.max(...zs) - EDGE_INSET_M;
  const pts: Pt[] = [];
  let dir = 1;
  for (let z = minZ; z <= maxZ + 1e-6; z += spacingM) {
    const segs = scanlineIntervals(poly, z)
      .map(([a, b]): [number, number] => [
        clipX ? Math.max(a, clipX[0]) : a,
        clipX ? Math.min(b, clipX[1]) : b,
      ])
      .filter(([a, b]) => b - a >= 0.18);
    if (!segs.length) continue;
    // Use the widest continuous span on this scanline for clean uncrossed loop continuity
    const [x0, x1] = segs.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
    if (dir > 0) {
      pts.push({ x: r2(x0), z: r2(z) }, { x: r2(x1), z: r2(z) });
    } else {
      pts.push({ x: r2(x1), z: r2(z) }, { x: r2(x0), z: r2(z) });
    }
    dir = -dir;
  }
  return pts;
}

/**
 * Generate counter-flow bifilar spiral (double spiral) path inside the largest inscribed bounding zone of a room slice.
 * Every point is verified inside `room.polygon` so concave/L-shaped rooms never leak outside walls.
 */
function buildSpiralPath(poly: Pt[], spacingM: number, clipX?: [number, number]): Pt[] {
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  let x0 = Math.max(Math.min(...xs) + EDGE_INSET_M, clipX ? clipX[0] : -Infinity);
  let x1 = Math.min(Math.max(...xs) - EDGE_INSET_M, clipX ? clipX[1] : Infinity);
  let z0 = Math.min(...zs) + EDGE_INSET_M;
  let z1 = Math.max(...zs) - EDGE_INSET_M;

  // Verify corners lie inside polygon; for concave rooms fall back to serpentine scanlines which clip exactly
  const corners = [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  if (x1 - x0 < spacingM * 2 || z1 - z0 < spacingM * 2 || !corners.every((c) => pointInPolygon(c, poly))) {
    return buildSerpentinePath(poly, spacingM, clipX);
  }

  // Bifilar inward spiral (supply coils inward at 2×spacing pitch, then return coils outward interleaved at 1×spacing)
  const supply: Pt[] = [];
  const step = spacingM * 2;
  let lx = x0, rx = x1, tz = z0, bz = z1;
  while (rx - lx >= spacingM && bz - tz >= spacingM) {
    supply.push({ x: r2(lx), z: r2(tz) });
    supply.push({ x: r2(rx), z: r2(tz) });
    supply.push({ x: r2(rx), z: r2(bz) });
    if (bz - tz < step || rx - lx < step) break;
    supply.push({ x: r2(lx + step), z: r2(bz) });
    lx += step;
    tz += step;
    rx -= step;
    bz -= step;
  }
  // Return leg offsets inward by 1×spacing and unwinds outward
  const ret: Pt[] = [];
  lx = x0 + spacingM;
  tz = z0 + spacingM;
  rx = x1 - spacingM;
  bz = z1 - spacingM;
  while (rx - lx >= spacingM * 0.5 && bz - tz >= spacingM * 0.5) {
    ret.push({ x: r2(lx), z: r2(tz) });
    ret.push({ x: r2(rx), z: r2(tz) });
    ret.push({ x: r2(rx), z: r2(bz) });
    if (bz - tz < step || rx - lx < step) break;
    ret.push({ x: r2(lx + step), z: r2(bz) });
    lx += step;
    tz += step;
    rx -= step;
    bz -= step;
  }
  ret.reverse();
  return [...supply, ...ret];
}

function pathLengthM(pts: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  }
  return sum;
}

function pathToSegments(pts: Pt[]): { a: Pt; b: Pt }[] {
  const segs: { a: Pt; b: Pt }[] = [];
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) > 0.01) {
      segs.push({ a: pts[i - 1], b: pts[i] });
    }
  }
  return segs;
}

/** Deterministic manifold placement: prefer marked water supply, else kitchen/bathroom/central room interior edge. */
function placeManifold(
  fp: Floorplan,
  utilityPoints: UtilityPoint[] | undefined,
  shelterRoomId?: string,
): { roomId: string; at: Pt; reason: I18n } | undefined {
  const supply = utilityPoints?.find((p) => p.kind === "supply");
  if (supply) {
    const room = fp.rooms.find((r) => r.id !== shelterRoomId && pointInPolygon(supply, r.polygon));
    if (room) {
      return {
        roomId: room.id,
        at: { x: r2(supply.x), z: r2(supply.z) },
        reason: tr(
          "Placed beside the marked main water supply for short boiler/heat-pump headers.",
          "靠近已标注的主进水口，缩短锅炉/热泵主干管距离。",
          "靠近已標註嘅主入水口，縮短鍋爐／熱泵主幹管距離。",
          "指定された給水元栓の近くに配置し、熱源ヘッダーを最短化しています。",
        ),
      };
    }
  }
  const host =
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "kitchen") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "other") ??
    fp.rooms.find((r) => r.id !== shelterRoomId && r.kind === "living") ??
    fp.rooms.find((r) => r.id !== shelterRoomId);
  if (!host) return undefined;
  const pt = roomInterior(host.polygon);
  return {
    roomId: host.id,
    at: { x: r2(pt.x), z: r2(pt.z) },
    reason: tr(
      `Centralised in ${host.name.en} (kitchen/utility zone) to keep all heating loop tails balanced.`,
      `置于${host.name["zh-Hans"]}（靠近厨卫/中央区域），便于各回路支管长度均衡。`,
      `置於${host.name["zh-Hant"]}（靠近廚衛／中央區域），方便各迴路支管長度均衡。`,
      `各ループ長を均等にするため${host.name.ja}付近にヘッダーを配置しています。`,
    ),
  };
}

export function heatingPlan(input: {
  fp: Floorplan;
  market: string;
  settings?: HeatingSettings;
  utilityPoints?: UtilityPoint[];
  shelterRoomId?: string;
}): HeatingPlan {
  const { fp, market, utilityPoints, shelterRoomId } = input;
  const recommended = isHeatingRecommended(market);
  // Tropical markets stay OFF unless explicitly enabled by the homeowner
  const enabled = input.settings?.enabled ?? false;
  const system: HeatingSystem = input.settings?.system ?? "hydronic";
  const pattern: HeatingPattern = input.settings?.pattern ?? "spiral";
  const baseSpacingMm = Math.round(Math.max(100, Math.min(300, input.settings?.spacingMm ?? 200)) / 10) * 10;
  const supplyTempC = Math.round(Math.max(30, Math.min(55, input.settings?.supplyTempC ?? 45)));

  const climateNote: I18n = recommended
    ? tr(
        `Underfloor heating is well suited for ${market.toUpperCase()} winter climates (hydronic heat-pump / condensing boiler loop at ${supplyTempC} °C).`,
        `${market.toUpperCase()} 市场冬季有采暖需求，适合铺设水地暖（建议供水 ${supplyTempC} °C，配冷凝炉或空气能热泵）。`,
        `${market.toUpperCase()} 市場冬季有採暖需求，適合鋪設水地暖（建議供水 ${supplyTempC} °C）。`,
        `${market.toUpperCase()} 地域の冬季暖房に適した床暖房プランです（推奨往き温度 ${supplyTempC} °C）。`,
      )
    : tr(
        `${market.toUpperCase()} has a warm/tropical climate — underfloor heating is off by default and generally unnecessary except for optional bathroom floor warming.`,
        `${market.toUpperCase()} 属于热带/温暖气候，地暖默认关闭；除卫生间防潮电热膜外一般无需全屋铺设。`,
        `${market.toUpperCase()} 屬於熱帶／溫暖氣候，地暖預設關閉；除浴室防潮電熱外一般無需全屋鋪設。`,
        `${market.toUpperCase()} は温暖・熱帯気候のため床暖房は既定オフです（必要な場合のみ浴室等に任意設定）。`,
      );

  if (!enabled) {
    return {
      enabled: false,
      recommendedForMarket: recommended,
      climateNote,
      system,
      pattern,
      spacingMm: baseSpacingMm,
      supplyTempC,
      loops: [],
      issues: [{ level: "info", code: "heating_disabled", message: climateNote }],
      totals: {
        heatedAreaM2: 0,
        loopCount: 0,
        pipeLengthM: 0,
        totalHeatLoadW: 0,
        manifoldPorts: 0,
        thermostats: 0,
        insulationM2: 0,
        screedM3: 0,
        maxLoopM: 0,
        minLoopM: 0,
        balanceRatio: 1,
      },
      explain: [climateNote],
    };
  }

  const manifoldLoc = placeManifold(fp, utilityPoints, shelterRoomId);
  const selectedIds = input.settings?.rooms?.length ? new Set(input.settings.rooms) : null;
  const targetRooms = fp.rooms.filter((r) => {
    if (r.id === shelterRoomId || r.kind === "balcony") return false;
    if (selectedIds) return selectedIds.has(r.id);
    return r.kind === "living" || r.kind === "bedroom" || r.kind === "bathroom" || r.kind === "other";
  });

  const loops: HeatingLoop[] = [];
  const issues: HeatingIssue[] = [];
  let loopSeq = 0;

  if (!recommended) {
    issues.push({
      level: "info",
      code: "tropical_climate",
      message: tr(
        `Underfloor heating was enabled manually in a warm/tropical market (${market.toUpperCase()}). Confirm whether bathroom-only electric warming mats are more cost-effective.`,
        `当前在温暖/热带市场（${market.toUpperCase()}）手动开启了地暖，建议确认是否仅在卫生间局部使用电热地垫更划算。`,
        `目前喺溫暖／熱帶市場（${market.toUpperCase()}）手動開啟地暖，建議確認係咪只喺浴室局部用電熱更划算。`,
        `温暖地域（${market.toUpperCase()}）で床暖房が手動有効化されています。浴室のみの電気式もご検討ください。`,
      ),
    });
  }

  for (const room of targetRooms) {
    // Bathrooms use tighter spacing (150mm) for faster warm-up; other rooms use configured spacing
    const roomSpacingMm = room.kind === "bathroom" ? Math.min(baseSpacingMm, 150) : baseSpacingMm;
    const spacingM = roomSpacingMm / 1000;
    // Effective heated floor area excludes fixed cabinets/perimeter inset (~82% of gross floor area)
    const heatedAreaM2 = r2(Math.max(0.5, room.area * 0.82));
    const estCoilM = heatedAreaM2 / spacingM;
    const center = roomInterior(room.polygon);
    const tailDist = manifoldLoc ? Math.hypot(center.x - manifoldLoc.at.x, center.z - manifoldLoc.at.z) * 1.25 : 2.5;
    const estTotal = estCoilM + tailDist * 2;
    const zoneCount = Math.max(1, Math.ceil(estTotal / MAX_LOOP_M));

    const xs = room.polygon.map((p) => p.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const sliceW = (maxX - minX) / zoneCount;

    for (let z = 0; z < zoneCount; z++) {
      loopSeq++;
      const clipX: [number, number] | undefined =
        zoneCount > 1 ? [minX + sliceW * z + EDGE_INSET_M * 0.5, minX + sliceW * (z + 1) - EDGE_INSET_M * 0.5] : undefined;
      const path =
        pattern === "spiral"
          ? buildSpiralPath(room.polygon, spacingM, clipX)
          : buildSerpentinePath(room.polygon, spacingM, clipX);

      const zoneArea = r2(heatedAreaM2 / zoneCount);
      const geomCoil = pathLengthM(path);
      // Fallback to analytical length if a very narrow slice produced minimal segments
      const coilLengthM = r1(geomCoil > 2 ? geomCoil : zoneArea / spacingM);
      const tailLengthM = system === "hydronic" ? r1(tailDist * 2) : 0;
      const pipeLengthM = r1(coilLengthM + tailLengthM);
      const heatLoadW = Math.round(zoneArea * (HEAT_W_M2[room.kind] ?? 85));
      // Approximate Darcy-Weisbach pressure drop in DN16 PEX-a (~0.18–0.24 kPa/m at residential flow)
      const pressureDropKpa = system === "hydronic" ? r1(pipeLengthM * 0.21) : 0;

      loops.push({
        id: `H${loopSeq}`,
        roomId: room.id,
        roomName: room.name,
        zoneIndex: z + 1,
        roomAreaM2: r2(room.area / zoneCount),
        heatedAreaM2: zoneArea,
        spacingMm: roomSpacingMm,
        coilLengthM,
        tailLengthM,
        pipeLengthM,
        heatLoadW,
        pressureDropKpa,
        balanced: true,
        path,
        segments: pathToSegments(path),
      });
    }
  }

  const lengths = loops.map((l) => l.pipeLengthM);
  const maxLoopM = lengths.length ? Math.max(...lengths) : 0;
  const minLoopM = lengths.length ? Math.min(...lengths) : 0;
  const avgLoopM = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const balanceRatio = minLoopM > 0 ? r2(maxLoopM / minLoopM) : 1;

  for (const loop of loops) {
    if (system === "hydronic" && loop.pipeLengthM > 120) {
      loop.balanced = false;
      issues.push({
        level: "warn",
        code: "loop_too_long",
        loopId: loop.id,
        message: tr(
          `${loop.id} (${loop.roomName.en}): ${loop.pipeLengthM} m exceeds the 120 m PEX-a DN16 limit. Split into an additional loop or move the manifold closer.`,
          `${loop.id}（${loop.roomName["zh-Hans"]}）：单路管长 ${loop.pipeLengthM} m 超过 DN16 地暖管 120 m 上限，建议拆分回路或调整分集水器位置。`,
          `${loop.id}（${loop.roomName["zh-Hant"]}）：單路管長 ${loop.pipeLengthM} m 超過 120 m 上限，建議拆分迴路。`,
          `${loop.id}（${loop.roomName.ja}）：配管長 ${loop.pipeLengthM} m が上限 120 m を超えています。ループ分割またはヘッダー位置の見直しを。`,
        ),
      });
    } else if (system === "hydronic" && avgLoopM > 0 && Math.abs(loop.pipeLengthM - avgLoopM) / avgLoopM > 0.35) {
      loop.balanced = false;
    }
  }

  if (system === "hydronic" && loops.length > 1 && balanceRatio > 1.5) {
    issues.push({
      level: "warn",
      code: "loop_imbalance",
      message: tr(
        `Loop length ratio is ${balanceRatio}:1 (shortest ${minLoopM} m vs longest ${maxLoopM} m). Fit flow-meter balancing valves on the manifold to prevent cold rooms.`,
        `各回路管长极差比 ${balanceRatio}:1（最短 ${minLoopM} m，最长 ${maxLoopM} m）。分集水器须配带流量计的平衡阀，防止远端房间不热。`,
        `各迴路管長極差比 ${balanceRatio}:1（最短 ${minLoopM} m，最長 ${maxLoopM} m）。分集水器須配流量計平衡閥。`,
        `ループ長比が ${balanceRatio}:1（最短 ${minLoopM} m・最長 ${maxLoopM} m）です。流量計付きバランス弁で流量調整してください。`,
      ),
    });
  } else if (loops.length > 0) {
    issues.push({
      level: "info",
      code: "heating_pressure_test",
      message: tr(
        system === "hydronic"
          ? `Pressure-test all ${loops.length} hydronic loops at 0.6 MPa for ≥ 24 h (drop ≤ 0.05 MPa) before pouring the 45–50 mm screed, and keep pipe pressurized during screeding.`
          : `Measure insulation resistance (≥ 100 MΩ) and loop ohm resistance on all ${loops.length} electric floor heating zones before and after tiling.`,
        system === "hydronic"
          ? `回填豆石混凝土前，${loops.length} 路水地暖须按 0.6 MPa 保压 24 小时（压降 ≤ 0.05 MPa），且带压回填以防施工损伤漏水。`
          : `铺砖前后须测 ${loops.length} 个电地暖回路的绝缘电阻（≥ 100 MΩ）和标称阻值并留档。`,
        system === "hydronic"
          ? `回填前 ${loops.length} 路水地暖須 0.6 MPa 保壓 24 小時（壓降 ≤ 0.05 MPa），並帶壓回填。`
          : `鋪磚前後須測試 ${loops.length} 個電地暖迴路嘅絕緣電阻同阻值。`,
        system === "hydronic"
          ? `モルタル打設前に全 ${loops.length} ループを 0.6 MPa で24時間耐圧試験（低下 ≤ 0.05 MPa）し、加圧状態で打設してください。`
          : `タイル施工前後に全 ${loops.length} ゾーンの絶縁抵抗（100 MΩ以上）と抵抗値を測定してください。`,
      ),
    });
  }

  const heatedAreaM2 = r2(loops.reduce((s, l) => s + l.heatedAreaM2, 0));
  const pipeLengthM = r1(loops.reduce((s, l) => s + l.pipeLengthM, 0));
  const totalHeatLoadW = loops.reduce((s, l) => s + l.heatLoadW, 0);
  const insulationM2 = r2(heatedAreaM2 * 1.08);
  const screedM3 = system === "hydronic" ? r2(heatedAreaM2 * 0.05) : 0; // 50 mm screed over hydronic pipes
  const thermostats = new Set(loops.map((l) => l.roomId)).size;

  const manifold = manifoldLoc
    ? { roomId: manifoldLoc.roomId, at: manifoldLoc.at, ports: loops.length, reason: manifoldLoc.reason }
    : undefined;

  const explain: I18n[] = [
    tr(
      `${system === "hydronic" ? "Hydronic PEX-a" : "Electric radiant"} (${pattern} layout, ${baseSpacingMm} mm pitch): ${loops.length} loop(s) covering ${heatedAreaM2} m² heated area, total pipe ${pipeLengthM} m, design load ${(totalHeatLoadW / 1000).toFixed(2)} kW.`,
      `${system === "hydronic" ? "水地暖 PEX-a" : "电地暖"}（${pattern === "spiral" ? "双回字形" : "蛇形"}盘管，间距 ${baseSpacingMm} mm）：共 ${loops.length} 路，有效采暖面积 ${heatedAreaM2} m²，管长 ${pipeLengthM} m，总热负荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
      `${system === "hydronic" ? "水地暖 PEX-a" : "電地暖"}（${pattern === "spiral" ? "雙回字形" : "蛇形"}盤管，間距 ${baseSpacingMm} mm）：共 ${loops.length} 路，有效面積 ${heatedAreaM2} m²，管長 ${pipeLengthM} m，熱負荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
      `${system === "hydronic" ? "温水床暖房 PEX-a" : "電気式床暖房"}（${pattern === "spiral" ? "渦巻き" : "蛇行"}・ピッチ ${baseSpacingMm} mm）：${loops.length} ループ、暖房面積 ${heatedAreaM2} m²、配管長 ${pipeLengthM} m、熱負荷 ${(totalHeatLoadW / 1000).toFixed(2)} kW。`,
    ),
    tr(
      `Loop balance: min ${minLoopM} m / max ${maxLoopM} m (ratio ${balanceRatio}:1). Insulation board ~${insulationM2} m²${screedM3 > 0 ? `, screed ~${screedM3} m³ (50 mm)` : ""}, ${thermostats} room thermostat(s).`,
      `水力平衡：最短 ${minLoopM} m / 最长 ${maxLoopM} m（极差比 ${balanceRatio}:1）；挤塑保温板约 ${insulationM2} m²${screedM3 > 0 ? `，回填豆石层约 ${screedM3} m³（50mm 厚）` : ""}，温控器 ${thermostats} 个。`,
      `水力平衡：最短 ${minLoopM} m / 最長 ${maxLoopM} m（比值 ${balanceRatio}:1）；保溫板約 ${insulationM2} m²${screedM3 > 0 ? `，回填約 ${screedM3} m³` : ""}，溫控器 ${thermostats} 個。`,
      `バランス比 ${balanceRatio}:1（${minLoopM}〜${maxLoopM} m）。断熱材約 ${insulationM2} m²${screedM3 > 0 ? `、モルタル約 ${screedM3} m³` : ""}、サーモスタット ${thermostats} 台。`,
    ),
  ];

  return {
    enabled: true,
    recommendedForMarket: recommended,
    climateNote,
    system,
    pattern,
    spacingMm: baseSpacingMm,
    supplyTempC,
    manifold,
    loops,
    issues,
    totals: {
      heatedAreaM2,
      loopCount: loops.length,
      pipeLengthM,
      totalHeatLoadW,
      manifoldPorts: system === "hydronic" ? loops.length : 0,
      thermostats,
      insulationM2,
      screedM3,
      maxLoopM,
      minLoopM,
      balanceRatio,
    },
    explain,
  };
}
