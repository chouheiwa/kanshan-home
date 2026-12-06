// MEP Code-Compliance Geometry Solver:
// 1. Auto-offset weak-current vertical wall chases to maintain >= 300mm horizontal separation from strong-power drops.
// 2. Detect every strong-vs-weak crossing (emitting `power_data_bridge` with 300mm aluminum-foil shield `过桥弯 + 锡箔纸屏蔽`)
//    and water-vs-power crossing (checking `电上水下` / `水走顶电走地` compliance).
// 3. Generate multi-level vertical inter-floor riser trunks spanning all storeys on Villas / Duplexes / Japanese Ikkodate.
import { tr } from "../electric/labels";
import type { ElecPoint } from "../electric/fixtures";
import type { P3 } from "../electric/routing";
import { along, doorsOf, wallAt, type WallIndex } from "../electric/walls";
import { MEP_WALL_BOX_SPECS, isBoxContainedInSolidSpan } from "./wallSpans";
import type { LowVoltageRoute } from "../electric/wireless";
import type { LevelsSettings } from "../levels/types";
import type { Floorplan, I18n } from "../types";
import type { ResolvedMepOrigins } from "./origins";

export type MepCrossingKind = "power_data_bridge" | "water_power_crossing";

export type MepCrossing = {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: MepCrossingKind;
  shieldLengthMm: number;
  circuitId?: string;
  otherId?: string;
  /** Unit XZ direction along the over-arching bridged conduit */
  dirX: number;
  dirZ: number;
  /** Bridge arch lift height in meters (e.g. 0.036m) */
  bridgeHeightM: number;
  codeCompliant: boolean;
  note: I18n;
};

export type MepRiserSystem = "power" | "data" | "cold" | "hot" | "drain";

export type MepVerticalRiser = {
  id: string;
  system: MepRiserSystem;
  label: I18n;
  x: number;
  z: number;
  fromY: number;
  toY: number;
  fromLevelIndex: number;
  toLevelIndex: number;
  radiusM: number;
  color: string;
  dnLabel: string;
};

export type WallClearanceAdjustment = {
  dataPointId: string;
  roomId: string;
  originalS: number;
  adjustedS: number;
  minGapMm: number;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Auto-offset wall-mounted weak-current (`cls === "data"`) vertical chases to maintain >= 300mm
 * horizontal clearance from all strong-power vertical chases on the same wall (avoiding doors & corners).
 * Mutates `points` in place and returns the list of applied adjustments.
 */
export function enforceStrongWeakWallClearance(
  fp: Floorplan,
  idx: WallIndex,
  points: ElecPoint[],
  minClearanceM = 0.3,
): WallClearanceAdjustment[] {
  const powerByWall = new Map<string, ElecPoint[]>();
  for (const p of points) {
    if (p.mount !== "wall" || p.cls === "data" || p.wall === undefined || p.s === undefined) continue;
    const key = `${p.roomId}#${p.wall}`;
    powerByWall.set(key, [...(powerByWall.get(key) ?? []), p]);
  }

  const adjustments: WallClearanceAdjustment[] = [];
  for (const d of points) {
    if (d.mount !== "wall" || d.cls !== "data" || d.wall === undefined || d.s === undefined) continue;
    const key = `${d.roomId}#${d.wall}`;
    const powers = powerByWall.get(key);
    if (!powers?.length) continue;

    const currentMinGap = Math.min(...powers.map((p) => Math.abs(p.s! - d.s!)));
    if (currentMinGap >= minClearanceM - 1e-4) continue;

    const wall = wallAt(idx, d.roomId, d.wall);
    if (!wall) continue;
    const doors = doorsOf(fp, idx, d.roomId).filter((dr) => dr.wall === wall);
    const lo = Math.min(0.22, wall.len * 0.2);
    const hi = Math.max(lo, wall.len - lo);

    let bestS: number | null = null;
    let bestDistFromOrig = Infinity;
    let bestGap = currentMinGap;

    for (let offset = 0.05; offset <= Math.max(1.2, wall.len); offset += 0.05) {
      for (const sign of [1, -1]) {
        const cand = d.s + sign * offset;
        if (cand < lo || cand > hi) continue;
        if (doors.some((dr) => Math.abs(dr.s - cand) < 0.55)) continue;
        if (!isBoxContainedInSolidSpan(fp, wall, cand, d.h, MEP_WALL_BOX_SPECS.plate86.widthM, MEP_WALL_BOX_SPECS.plate86.heightM, MEP_WALL_BOX_SPECS.plate86.minMarginM).valid) continue;
        const gap = Math.min(...powers.map((p) => Math.abs(p.s! - cand)));
        if (gap >= minClearanceM && offset < bestDistFromOrig) {
          bestS = cand;
          bestDistFromOrig = offset;
          bestGap = gap;
          break;
        }
      }
      if (bestS !== null) break;
    }

    if (bestS !== null) {
      const origS = d.s;
      const clamped = r3(bestS);
      const pos = along(wall, clamped);
      d.s = clamped;
      d.at = { x: r3(pos.x), z: r3(pos.z) };
      adjustments.push({
        dataPointId: d.id,
        roomId: d.roomId,
        originalS: origS,
        adjustedS: clamped,
        minGapMm: Math.round(bestGap * 1000),
      });
    }
  }
  return adjustments;
}

type Seg3 = { a: P3; b: P3 };
type TaggedSeg = Seg3 & { id: string };

function isHorizontal(s: Seg3): boolean {
  return Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) > 0.03 && Math.abs(s.b.y - s.a.y) < 0.15;
}

function isVertical(s: Seg3): boolean {
  return Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) <= 0.04 && Math.abs(s.b.y - s.a.y) > 0.08;
}

/** 2D XZ intersection for two horizontal segments (non-collinear crossing strictly inside or T-crossing). */
function intersectXZ(
  s1: Seg3,
  s2: Seg3,
): { x: number; z: number; t: number; u: number } | null {
  const dx1 = s1.b.x - s1.a.x;
  const dz1 = s1.b.z - s1.a.z;
  const dx2 = s2.b.x - s2.a.x;
  const dz2 = s2.b.z - s2.a.z;
  const denom = dx1 * dz2 - dz1 * dx2;
  if (Math.abs(denom) < 1e-6) return null; // parallel / collinear
  const rx = s2.a.x - s1.a.x;
  const rz = s2.a.z - s1.a.z;
  const t = (rx * dz2 - rz * dx2) / denom;
  const u = (rx * dz1 - rz * dx1) / denom;
  if (t >= 0.01 && t <= 0.99 && u >= 0.01 && u <= 0.99) {
    return { x: s1.a.x + dx1 * t, z: s1.a.z + dz1 * t, t, u };
  }
  return null;
}

/** Point-to-segment distance in XZ plane, returning projection parameter t in [0, 1]. */
function pointToSegXZ(px: number, pz: number, s: Seg3): { dist: number; t: number; x: number; z: number } {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - s.a.x) * dx + (pz - s.a.z) * dz) / len2)) : 0;
  const x = s.a.x + dx * t;
  const z = s.a.z + dz * t;
  return { dist: Math.hypot(px - x, pz - z), t, x, z };
}

function unitDirXZ(s: Seg3): { dx: number; dz: number } {
  const dx = s.b.x - s.a.x;
  const dz = s.b.z - s.a.z;
  const len = Math.hypot(dx, dz) || 1;
  return { dx: dx / len, dz: dz / len };
}

/**
 * Detect geometric strong-vs-weak crossings (`power_data_bridge`, 300mm aluminum-foil shield)
 * and water-vs-power crossings (`water_power_crossing`, checking `电上水下` / `水走顶电走地` compliance).
 */
export function detectMepCrossings(opts: {
  circuits: Array<{ id: string; segments: Seg3[] }>;
  dataRoute?: Pick<LowVoltageRoute, "segments"> | null;
  plumbingRuns?: Array<{ id: string; system: "cold" | "hot" | "drain" | "recirc" | "gas"; segments: Seg3[] }> | null;
}): MepCrossing[] {
  const crossings: MepCrossing[] = [];
  const powerSegs: TaggedSeg[] = opts.circuits.flatMap((c) => c.segments.map((s) => ({ ...s, id: c.id })));
  const dataSegs: TaggedSeg[] = (opts.dataRoute?.segments ?? []).map((s) => ({ ...s, id: "DATA" }));
  const waterSegs: Array<TaggedSeg & { system: "cold" | "hot" }> = (opts.plumbingRuns ?? [])
    .filter((r): r is { id: string; system: "cold" | "hot"; segments: Seg3[] } => r.system === "cold" || r.system === "hot")
    .flatMap((r) => r.segments.map((s) => ({ ...s, id: r.id, system: r.system })));

  const isDup = (kind: MepCrossingKind, x: number, y: number, z: number, minDist = 0.14) =>
    crossings.some((c) => c.kind === kind && Math.hypot(c.x - x, c.z - z) < minDist && Math.abs(c.y - y) < 0.35);

  // 1. Strong power vs Weak power (power_data_bridge + 300mm foil sleeve)
  for (const ps of powerSegs) {
    const pHoriz = isHorizontal(ps);
    const pVert = isVertical(ps);
    for (const ds of dataSegs) {
      const dHoriz = isHorizontal(ds);
      const dVert = isVertical(ds);

      if (pHoriz && dHoriz) {
        const hit = intersectXZ(ps, ds);
        if (!hit) continue;
        const pY = ps.a.y + (ps.b.y - ps.a.y) * hit.t;
        const dY = ds.a.y + (ds.b.y - ds.a.y) * hit.u;
        const y = Math.max(pY, dY);
        if (isDup("power_data_bridge", hit.x, y, hit.z)) continue;
        const dir = unitDirXZ(pY >= dY ? ps : ds);
        crossings.push({
          id: `X-PD-${crossings.length + 1}`,
          x: r3(hit.x),
          y: r3(y),
          z: r3(hit.z),
          kind: "power_data_bridge",
          shieldLengthMm: 300,
          circuitId: ps.id,
          otherId: "DATA",
          dirX: r3(dir.dx),
          dirZ: r3(dir.dz),
          bridgeHeightM: 0.036,
          codeCompliant: true,
          note: tr(
            `Power (${ps.id}) × Weak-current crossing: install bridge bend + 300 mm aluminum-foil EMI shield.`,
            `强电（${ps.id}）与弱电网线交叉：设过桥弯 + 包裹 300mm 锡箔纸屏蔽防干扰。`,
            `強電（${ps.id}）同弱電網線交叉：設過橋彎 + 包裹 300mm 錫箔紙屏蔽防干擾。`,
            `強電（${ps.id}）と弱電の交差部：ブリッジ曲げ＋300mmアルミ箔シールド施工。`,
          ),
        });
      } else if ((pHoriz && dVert) || (dHoriz && pVert)) {
        const hSeg = pHoriz ? ps : ds;
        const vSeg = pVert ? ps : ds;
        const vx = (vSeg.a.x + vSeg.b.x) / 2;
        const vz = (vSeg.a.z + vSeg.b.z) / 2;
        const proj = pointToSegXZ(vx, vz, hSeg);
        if (proj.dist > 0.14 || proj.t < 0.02 || proj.t > 0.98) continue;
        const hy = hSeg.a.y + (hSeg.b.y - hSeg.a.y) * proj.t;
        const vMinY = Math.min(vSeg.a.y, vSeg.b.y);
        const vMaxY = Math.max(vSeg.a.y, vSeg.b.y);
        if (hy < vMinY - 0.08 || hy > vMaxY + 0.08) continue;
        if (isDup("power_data_bridge", proj.x, hy, proj.z)) continue;
        const dir = unitDirXZ(hSeg);
        crossings.push({
          id: `X-PD-${crossings.length + 1}`,
          x: r3(proj.x),
          y: r3(hy),
          z: r3(proj.z),
          kind: "power_data_bridge",
          shieldLengthMm: 300,
          circuitId: ps.id,
          otherId: "DATA",
          dirX: r3(dir.dx),
          dirZ: r3(dir.dz),
          bridgeHeightM: 0.036,
          codeCompliant: true,
          note: tr(
            `Wall/ceiling crossing (${ps.id} × Cat6): wrap 300 mm aluminum-foil shielding sleeve at intersection.`,
            `强弱电立面交叉（${ps.id} × 弱电）：交叉处设过桥弯并缠绕 300mm 锡箔纸屏蔽。`,
            `強弱電立面交叉（${ps.id} × 弱電）：交叉處設過橋彎並纏繞 300mm 錫箔紙屏蔽。`,
            `強弱電の立面交差（${ps.id} × LAN）：交差部に300mmアルミ箔シールドを巻付。`,
          ),
        });
      }
    }
  }

  // 2. Water (cold/hot) vs Strong power (`电上水下` / `水走顶电走地` code check)
  for (const ps of powerSegs) {
    if (!isHorizontal(ps)) continue;
    for (const ws of waterSegs) {
      if (!isHorizontal(ws)) continue;
      const hit = intersectXZ(ps, ws);
      if (!hit) continue;
      const pY = ps.a.y + (ps.b.y - ps.a.y) * hit.t;
      const wY = ws.a.y + (ws.b.y - ws.a.y) * hit.u;
      const y = Math.max(pY, wY);
      if (isDup("water_power_crossing", hit.x, y, hit.z, 0.22)) continue;
      // Code compliant if power is above water overhead (电上水下) OR clean floor-power / ceiling-water separation (水走顶电走地)
      const overheadElecAboveWater = pY >= wY - 0.01;
      const waterTopElecFloor = pY <= 0.15 && wY >= 1.8;
      const codeCompliant = overheadElecAboveWater || waterTopElecFloor;
      const dir = unitDirXZ(ps);
      crossings.push({
        id: `X-WP-${crossings.length + 1}`,
        x: r3(hit.x),
        y: r3(pY),
        z: r3(hit.z),
        kind: "water_power_crossing",
        shieldLengthMm: 0,
        circuitId: ps.id,
        otherId: ws.id,
        dirX: r3(dir.dx),
        dirZ: r3(dir.dz),
        bridgeHeightM: 0.025,
        codeCompliant,
        note: codeCompliant
          ? overheadElecAboveWater
            ? tr(
                `Water × Power crossing (${ps.id} / ${ws.id}): power conduit stays above water pipe (compliant).`,
                `水电交叉（${ps.id} / ${ws.id}）：满足「电上水下」防滴水安全规范。`,
                `水電交叉（${ps.id} / ${ws.id}）：符合「電上水下」防滴水安全規範。`,
                `水電交差（${ps.id} / ${ws.id}）：電線管が給水管より上（基準適合）。`,
              )
            : tr(
                `Water × Power separation (${ps.id} floor / ${ws.id} ceiling): full vertical separation (水走顶电走地).`,
                `水电分层（${ps.id} 走地 / ${ws.id} 走顶）：完全错层隔离，符合「水走顶电走地」规范。`,
                `水電分層（${ps.id} 走地 / ${ws.id} 走頂）：完全錯層隔離，符合規範。`,
                `上下分離（${ps.id} 床配線 / ${ws.id} 天井配管）：完全離隔で基準適合。`,
              )
          : tr(
              `Water × Power warning (${ps.id} below ${ws.id}): keep power conduit above water pipe.`,
              `水电交叉提醒（${ps.id} 位于 ${ws.id} 下方）：建议调整为「电上水下」并加绝缘防护。`,
              `水電交叉提醒（${ps.id} 位於 ${ws.id} 下方）：建議調整為「電上水下」。`,
              `水電交差注意（${ps.id} が ${ws.id} の下）：電線管を上側へ変更してください。`,
            ),
      });
    }
  }

  return crossings;
}

/**
 * Generate vertical inter-floor riser conduits & pipes spanning from lowest level elevation
 * to top level ceiling when `levels.enabled && levels.levels.length > 1` (Villas / Townhouses / Ikkodate).
 */
export function buildMultiLevelRisers(
  _fp: Floorplan,
  origins: ResolvedMepOrigins,
  levels?: LevelsSettings | null,
): MepVerticalRiser[] {
  if (!levels?.enabled || levels.levels.length <= 1) return [];
  const sorted = [...levels.levels].sort((a, b) => a.levelIndex - b.levelIndex);
  const lowest = sorted[0];
  const highest = sorted[sorted.length - 1];
  const fromY = r3(lowest.elevationM);
  const toY = r3(highest.elevationM + highest.ceilingHeightM);
  const fromLevelIndex = lowest.levelIndex;
  const toLevelIndex = highest.levelIndex;

  const risers: MepVerticalRiser[] = [];

  if (origins.panel) {
    risers.push({
      id: "R-POWER-MAIN",
      system: "power",
      label: tr("Main electrical feeder riser", "强电层间主干立管", "強電層間主幹立管", "強電幹線立管"),
      x: origins.panel.x,
      z: origins.panel.z,
      fromY,
      toY,
      fromLevelIndex,
      toLevelIndex,
      radiusM: 0.022,
      color: "#F59E0B",
      dnLabel: "BV 10mm²",
    });
  }

  if (origins.network) {
    risers.push({
      id: "R-DATA-MAIN",
      system: "data",
      label: tr("Weak-current fiber/LAN riser", "弱电层间光纤/网线立管", "弱電層間光纖／網線立管", "弱電光・LAN立管"),
      x: origins.network.x,
      z: origins.network.z,
      fromY,
      toY,
      fromLevelIndex,
      toLevelIndex,
      radiusM: 0.017,
      color: "#7C3AED",
      dnLabel: "Cat6A",
    });
  }

  if (origins.supply) {
    risers.push({
      id: "R-COLD-MAIN",
      system: "cold",
      label: tr("Cold water main riser", "冷水层间主立管", "冷水層間主立管", "給水主立管"),
      x: origins.supply.x,
      z: origins.supply.z,
      fromY,
      toY,
      fromLevelIndex,
      toLevelIndex,
      radiusM: 0.02,
      color: "#2563EB",
      dnLabel: "PPR DN25",
    });
    // Parallel hot-water circulation riser offset 110mm beside cold riser
    risers.push({
      id: "R-HOT-MAIN",
      system: "hot",
      label: tr("Hot water recirculation riser", "热水循环层间立管", "熱水循環層間立管", "給湯循環立管"),
      x: r3(origins.supply.x + 0.11),
      z: origins.supply.z,
      fromY,
      toY,
      fromLevelIndex,
      toLevelIndex,
      radiusM: 0.018,
      color: "#EF4444",
      dnLabel: "PPR DN20",
    });
  }

  origins.stacks.forEach((st, idx) => {
    risers.push({
      id: `R-DRAIN-${idx + 1}`,
      system: "drain",
      label: tr(`DN110 soil stack #${idx + 1}`, `DN110 主排污立管 #${idx + 1}`, `DN110 主排污立管 #${idx + 1}`, `DN110 汚水立管 #${idx + 1}`),
      x: st.x,
      z: st.z,
      fromY,
      toY,
      fromLevelIndex,
      toLevelIndex,
      radiusM: 0.055,
      color: "#64748B",
      dnLabel: "PVC DN110",
    });
  });

  return risers;
}
