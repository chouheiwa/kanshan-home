// 分回路和回路参数：专线类一台设备一路；共用类按离配电箱的远近把房间依次装进回路，到点数或负荷上限就开新回路。
// 断路器、线径、漏电保护都查示意表；电压降用走线算出来的真实长度，超限就加粗一级。
import type { ElecPoint } from "./fixtures";
import { DEDICATED, type CircuitClass } from "./labels";
import { BREAKERS, CABLES, CABLE_FOR_BREAKER, COPPER_RHO, DROP_LIMIT, MIN_BREAKER, SHARED_LIMITS } from "./settings";

export type CircuitDraft = { cls: CircuitClass; points: ElecPoint[] };
const SHARED_ORDER = ["lighting", "general", "kitchen", "bathroom", "laundry"] as const;

/** roomOrder：房间按离配电箱从近到远排好。multi/ducted 空调合并为 1 路室外机专线 */
export function groupCircuits(points: ElecPoint[], roomOrder: string[], opts?: { acType?: "split" | "multi" | "ducted" }): CircuitDraft[] {
  const rank = (id: string) => {
    const i = roomOrder.indexOf(id);
    return i < 0 ? roomOrder.length : i;
  };
  const out: CircuitDraft[] = [];
  for (const cls of SHARED_ORDER) {
    const limit = SHARED_LIMITS[cls];
    // 开关跟着它控制的房间走，保证和那盏灯在同一回路
    const chunks = new Map<string, ElecPoint[]>();
    for (const p of points.filter((x) => x.cls === cls)) {
      const key = p.serves ?? p.roomId;
      chunks.set(key, [...(chunks.get(key) ?? []), p]);
    }
    let cur: ElecPoint[] = [];
    const count = (list: ElecPoint[]) => list.filter((p) => p.loadW > 0).length;
    const load = (list: ElecPoint[]) => list.reduce((sum, p) => sum + p.loadW, 0);
    const fits = (list: ElecPoint[]) => count(list) <= limit.maxPoints && load(list) <= limit.maxW;
    const flush = () => {
      if (cur.length) out.push({ cls, points: cur });
      cur = [];
    };
    for (const key of [...chunks.keys()].sort((a, b) => rank(a) - rank(b))) {
      const chunk = chunks.get(key)!;
      if (fits([...cur, ...chunk])) {
        cur.push(...chunk);
        continue;
      }
      flush();
      if (fits(chunk)) {
        cur = [...chunk];
        continue;
      }
      // 一个房间自己就超限：逐点装
      for (const p of chunk) {
        if (!fits([...cur, p])) flush();
        cur.push(p);
      }
    }
    flush();
  }
  for (const cls of DEDICATED) {
    const list = points.filter((p) => p.cls === cls).sort((a, b) => rank(a.roomId) - rank(b.roomId));
    if (cls === "ac" && (opts?.acType === "multi" || opts?.acType === "ducted") && list.length > 0) {
      out.push({ cls, points: list });
    } else {
      for (const p of list) out.push({ cls, points: [p] });
    }
  }
  return out;
}

export type Sizing = { loadW: number; diversity: number; designA: number; breakerA: number; baseCableMm2: number; cableMm2: number; rcd: boolean; dropV: number; dropPct: number };

/** 设计电流 = 负荷 × 同时使用系数 ÷ 电压；断路器取 ≥ 1.25 倍设计电流的标准规格；电压降 = 2 × 长度 × 电流 × ρ ÷ 截面积 */
export function sizeCircuit(cls: CircuitClass, loadW: number, voltage: number, farthestM: number): Sizing {
  const diversity = cls in SHARED_LIMITS ? SHARED_LIMITS[cls as keyof typeof SHARED_LIMITS].diversity : 1;
  const designA = (loadW * diversity) / voltage;
  const breakerA = BREAKERS.find((b) => b >= Math.max(MIN_BREAKER[cls] ?? 10, designA * 1.25)) ?? BREAKERS[BREAKERS.length - 1];
  const baseCableMm2 = CABLE_FOR_BREAKER.find(([b]) => breakerA <= b)?.[1] ?? CABLES[CABLES.length - 1];
  const drop = (mm2: number) => (2 * farthestM * designA * COPPER_RHO) / mm2;
  let cableMm2 = baseCableMm2;
  while (drop(cableMm2) / voltage > DROP_LIMIT && CABLES.indexOf(cableMm2) < CABLES.length - 1) cableMm2 = CABLES[CABLES.indexOf(cableMm2) + 1];
  const dropV = drop(cableMm2);
  return {
    loadW, diversity, designA: round(designA, 2), breakerA, baseCableMm2, cableMm2,
    rcd: cls !== "lighting" && cls !== "ac", // 示意：照明和空调专线不带漏电保护，其余都带
    dropV: round(dropV, 2), dropPct: round((dropV / voltage) * 100, 2),
  };
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;
