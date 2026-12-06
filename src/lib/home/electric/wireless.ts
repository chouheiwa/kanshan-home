// 弱电 / 无线智能覆盖与强弱电间距校验（纯计算）：
// - 穿墙衰减模型：自由空间损耗 + 普通隔墙 8 dB + 疑似承重墙（wallClues）16 dB。
// - wireless 档位下用贪心覆盖为信号弱的干区房间推荐吸顶 AP 点位。
// - 强弱电平行间距检查：同墙竖向强弱电点位间距 < 300mm 时发出提醒。
import { roomInterior } from "../geometry";
import type { Floorplan, ImportedFloorplan, Pt, WallClue } from "../types";
import type { ElecPoint } from "./fixtures";
import { tr } from "./labels";
import type { P3 } from "./routing";
import { dist, type WallIndex } from "./walls";

export type RoomSignal = {
  roomId: string;
  dbm: number;
  quality: "good" | "fair" | "weak";
  wallsCrossed: number;
  heavyWallsCrossed: number;
};

export type WirelessCoverage = {
  txPowerDbm: number;
  rooms: RoomSignal[];
  aps: ElecPoint[];
};

const TX_DBM = -30; // 1m 参考信号强度（5GHz 室内 AP / 路由器示意值）
const GOOD_DBM = -65;
const FAIR_DBM = -75;

function segIntersects(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const opp = (x: number, y: number) => (x < -1e-6 && y > 1e-6) || (x > 1e-6 && y < -1e-6);
  return opp(side(a, b, c), side(a, b, d)) && opp(side(c, d, a), side(c, d, b));
}

function estimateSignal(src: Pt, dst: Pt, fp: Floorplan, idx: WallIndex, clues: WallClue[]): { dbm: number; walls: number; heavy: number } {
  const d = Math.max(1, dist(src, dst));
  const fspl = 20 * Math.log10(d); // 简化室内路径损耗
  // 统计穿过的共用隔墙（每段共用墙只算一次）
  let walls = 0;
  for (const sp of idx.shared) {
    if (segIntersects(src, dst, sp.a.a, sp.a.b)) walls++;
  }
  let heavy = 0;
  for (const c of clues) {
    if (segIntersects(src, dst, c.a, c.b)) heavy++;
  }
  // 如果穿承重墙线索与共用墙重合，按承重墙 16 dB 计（不重复扣）
  const normalWalls = Math.max(0, walls - heavy);
  const dbm = Math.round(TX_DBM - fspl - normalWalls * 8 - heavy * 16);
  return { dbm, walls: normalWalls + heavy, heavy };
}

/** 评估无线覆盖；若 placeAps = true，则用贪心法在未达标房间天花中心补吸顶 AP */
export function evaluateWireless(
  fp: Floorplan,
  idx: WallIndex,
  origin: Pt,
  opts: { ceilingH: number; shelterRoomId?: string; placeAps: boolean; protocol: string },
): WirelessCoverage {
  const clues = ((fp as Partial<ImportedFloorplan>).wallClues ?? []).filter((c) => c.reason === "label" || c.reason === "thick");
  const sources: Pt[] = [origin];
  const aps: ElecPoint[] = [];
  const evalAll = (): RoomSignal[] =>
    fp.rooms.map((r) => {
      const target = roomInterior(r.polygon);
      let best = estimateSignal(sources[0], target, fp, idx, clues);
      for (let i = 1; i < sources.length; i++) {
        const cand = estimateSignal(sources[i], target, fp, idx, clues);
        if (cand.dbm > best.dbm) best = cand;
      }
      const quality = best.dbm >= GOOD_DBM ? "good" : best.dbm >= FAIR_DBM ? "fair" : "weak";
      return { roomId: r.id, dbm: best.dbm, quality, wallsCrossed: best.walls, heavyWallsCrossed: best.heavy };
    });

  if (opts.placeAps) {
    const eligible = fp.rooms.filter((r) => r.id !== opts.shelterRoomId && r.kind !== "bathroom" && r.kind !== "balcony");
    for (let iter = 0; iter < 4; iter++) {
      const cur = evalAll();
      const uncovered = eligible.filter((r) => {
        const sig = cur.find((s) => s.roomId === r.id);
        return sig && sig.dbm < GOOD_DBM;
      });
      if (!uncovered.length) break;
      // 选出能把最多未达标房间提升到 GOOD_DBM 的候选房间天花中心
      let bestRoom = uncovered[0];
      let bestScore = -1;
      for (const cand of uncovered) {
        const pt = roomInterior(cand.polygon);
        let gain = 0;
        for (const u of uncovered) {
          const s = estimateSignal(pt, roomInterior(u.polygon), fp, idx, clues);
          if (s.dbm >= GOOD_DBM) gain += 10;
          else if (s.dbm >= FAIR_DBM) gain += 3;
        }
        if (gain > bestScore) { bestScore = gain; bestRoom = cand; }
      }
      const at = roomInterior(bestRoom.polygon);
      sources.push(at);
      aps.push({
        id: `ap${aps.length + 1}`,
        device: "ap",
        cls: "data",
        roomId: bestRoom.id,
        at: { x: Math.round(at.x * 1000) / 1000, z: Math.round(at.z * 1000) / 1000 },
        h: opts.ceilingH,
        mount: "ceiling",
        loadW: 0,
        reason: tr(
          `Ceiling PoE AP recommended for full ${opts.protocol.toUpperCase()} / 5 GHz coverage`,
          `建议增设吸顶 PoE AP，消除信号穿墙衰减盲区（${opts.protocol.toUpperCase()} / 5GHz 全屋覆盖）`,
          `建議加裝吸頂 PoE AP，消除訊號穿牆盲區（${opts.protocol.toUpperCase()} / 5GHz 全屋覆蓋）`,
          `${opts.protocol.toUpperCase()}・5GHzの全室カバーのため天井PoE APの設置を推奨`,
        ),
      });
    }
  }

  return { txPowerDbm: TX_DBM, rooms: evalAll(), aps };
}

export type ClearanceWarning = {
  roomId: string;
  powerPointId: string;
  dataPointId: string;
  gapMm: number;
};

/** 检查同一面墙上强电竖管与弱电竖管的水平间距是否 < 300mm */
export function checkStrongWeakClearance(points: ElecPoint[]): ClearanceWarning[] {
  const power = points.filter((p) => p.mount === "wall" && p.cls !== "data" && p.wall !== undefined && p.s !== undefined);
  const data = points.filter((p) => p.mount === "wall" && p.cls === "data" && p.wall !== undefined && p.s !== undefined);
  const warns: ClearanceWarning[] = [];
  for (const d of data) {
    let closest: { p: ElecPoint; gap: number } | null = null;
    for (const p of power) {
      if (p.roomId !== d.roomId || p.wall !== d.wall) continue;
      const gap = Math.abs(p.s! - d.s!);
      if (gap < 0.3 && (!closest || gap < closest.gap)) closest = { p, gap };
    }
    if (closest) {
      warns.push({ roomId: d.roomId, powerPointId: closest.p.id, dataPointId: d.id, gapMm: Math.round(closest.gap * 1000) });
    }
  }
  return warns;
}

import type { DeviceKind } from "./labels";

export type LowVoltageBranch = {
  id: string;
  pointId: string;
  roomId: string;
  device: DeviceKind;
  laneIndex: number;
  lengthM: number;
  bends: number;
  segments: { a: P3; b: P3 }[];
};

export type LowVoltageRoute = {
  originId: string;
  /** Item #171: Strict GB star topology ("star") — every room data/AP point gets its own dedicated blue conduit back to NET box. */
  topology?: "star" | "tree";
  points: string[];
  branches?: LowVoltageBranch[];
  lengthM: number;
  bends: number;
  unreached: string[];
  segments: { a: P3; b: P3 }[];
};
