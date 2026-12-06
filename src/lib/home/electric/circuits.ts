// 分回路和回路参数：国标样板工地级分室独立出管（强电 8–14 路独立红管 + 照明 L1/L2 顶面黄管）；
// 专线类（冰箱常电/厨房/主客卫/阳台洗烘/分体空调/热水器/电磁炉/烤箱）各自独立回路；HK/SG 保留 13A 环形最终电路。
// 断路器、线径、漏电保护都查示意表；电压降用走线算出来的真实长度，超限就加粗一级。
import type { Floorplan, I18n, Room } from "../types";
import type { ElecPoint } from "./fixtures";
import { CLASS_LABEL, DEDICATED, tr, type CircuitClass } from "./labels";
import { BREAKERS, CABLES, CABLE_FOR_BREAKER, COPPER_RHO, DROP_LIMIT, MIN_BREAKER, SHARED_LIMITS } from "./settings";

export type CircuitDraft = {
  cls: CircuitClass;
  points: ElecPoint[];
  /** Engineering circuit sub-role (e.g. "lighting_public", "lighting_private", "general_room", "fridge", "kitchen_main", "bathroom_room", "ac_room") */
  role?: string;
  /** Human-readable localized circuit purpose label (e.g. "L1 客餐厅照明", "主卧普插", "冰箱常电专线") */
  label?: I18n;
  /** Optional GB standard minimum breaker override (e.g. C16 for bedroom/fridge, C25 for kitchen/bath/living AC) */
  minBreakerA?: number;
  /** Optional GB standard minimum cable cross-section override (mm²) */
  minCableMm2?: number;
};

const PUBLIC_LIGHT_KINDS = new Set<Room["kind"]>([
  "living",
  "dining",
  "genkan",
  "balcony",
  "terrace",
  "courtyard",
  "garage",
  "stairwell",
  "basement",
  "other",
]);

function roomLabel(room: Room | undefined, fallbackId: string): I18n {
  if (room?.name) return room.name;
  return tr(fallbackId, fallbackId, fallbackId, fallbackId);
}

function packChunks(
  cls: CircuitClass,
  chunks: Array<{ key: string; pts: ElecPoint[] }>,
  limit: { maxPoints: number; maxW: number },
  meta?: Omit<CircuitDraft, "cls" | "points">,
): CircuitDraft[] {
  const out: CircuitDraft[] = [];
  let cur: ElecPoint[] = [];
  const count = (list: ElecPoint[]) => list.filter((p) => p.loadW > 0).length;
  const load = (list: ElecPoint[]) => list.reduce((sum, p) => sum + p.loadW, 0);
  const fits = (list: ElecPoint[]) => count(list) <= limit.maxPoints && load(list) <= limit.maxW;
  const flush = () => {
    if (cur.length) out.push({ cls, points: cur, ...meta });
    cur = [];
  };
  for (const { pts } of chunks) {
    if (fits([...cur, ...pts])) {
      cur.push(...pts);
      continue;
    }
    flush();
    if (fits(pts)) {
      cur = [...pts];
      continue;
    }
    for (const p of pts) {
      if (!fits([...cur, p])) flush();
      cur.push(p);
    }
  }
  flush();
  return out;
}

/** roomOrder：房间按离配电箱从近到远排好。multi/ducted 空调合并为 1 路室外机专线；国标径向拓扑按房间独立分路出管。 */
export function groupCircuits(
  points: ElecPoint[],
  roomOrder: string[],
  opts?: {
    acType?: "split" | "multi" | "ducted";
    rooms?: Floorplan["rooms"];
    socketTopology?: "radial" | "ring_final";
  },
): CircuitDraft[] {
  const rank = (id: string) => {
    const i = roomOrder.indexOf(id);
    return i < 0 ? roomOrder.length : i;
  };
  const roomById = new Map((opts?.rooms ?? []).map((r) => [r.id, r]));
  const isRingFinal = opts?.socketTopology === "ring_final";
  const out: CircuitDraft[] = [];

  // 1. 照明回路（顶面工程黄管）：按公区（L1 客餐厅主灯与灯槽）与私区/厨卫（L2 卧室与厨卫照明）分路，开关始终随所控房间同路
  {
    const limit = SHARED_LIMITS.lighting;
    const chunks = new Map<string, ElecPoint[]>();
    for (const p of points.filter((x) => x.cls === "lighting")) {
      const key = p.serves ?? p.roomId;
      chunks.set(key, [...(chunks.get(key) ?? []), p]);
    }
    const sortedKeys = [...chunks.keys()].sort((a, b) => rank(a) - rank(b));
    const publicChunks: Array<{ key: string; pts: ElecPoint[] }> = [];
    const privateChunks: Array<{ key: string; pts: ElecPoint[] }> = [];
    for (const key of sortedKeys) {
      const r = roomById.get(key);
      const pts = chunks.get(key)!;
      if (r && PUBLIC_LIGHT_KINDS.has(r.kind)) publicChunks.push({ key, pts });
      else privateChunks.push({ key, pts });
    }
    if (publicChunks.length && privateChunks.length) {
      out.push(
        ...packChunks("lighting", publicChunks, limit, {
          role: "lighting_public",
          label: tr("L1 Living & Dining Lighting", "L1 客餐厅主灯与灯槽", "L1 客飯廳主燈與燈槽", "L1 リビング・ダイニング照明"),
        }),
      );
      out.push(
        ...packChunks("lighting", privateChunks, limit, {
          role: "lighting_private",
          label: tr("L2 Bedrooms & Wet-Zone Lighting", "L2 卧室与厨卫照明", "L2 睡房與廚衛照明", "L2 寝室・水回り照明"),
        }),
      );
    } else {
      const allChunks = sortedKeys.map((key) => ({ key, pts: chunks.get(key)! }));
      out.push(
        ...packChunks("lighting", allChunks, limit, {
          role: "lighting_all",
          label: tr("L1 Whole-Home Lighting", "L1 全屋顶面照明", "L1 全屋天花照明", "L1 全室天井照明"),
        }),
      );
    }
  }

  // 2. 普通插座（国标径向：客餐厅普插 + 每个卧室/书房独立普插红管；HK/SG 保持 13A 环形最终电路）
  {
    const limit = SHARED_LIMITS.general;
    const chunks = new Map<string, ElecPoint[]>();
    for (const p of points.filter((x) => x.cls === "general")) {
      const key = p.serves ?? p.roomId;
      chunks.set(key, [...(chunks.get(key) ?? []), p]);
    }
    const sortedKeys = [...chunks.keys()].sort((a, b) => rank(a) - rank(b));
    if (isRingFinal || !opts?.rooms?.length) {
      const allChunks = sortedKeys.map((key) => ({ key, pts: chunks.get(key)! }));
      out.push(...packChunks("general", allChunks, limit, { role: isRingFinal ? "ring_final" : "general_shared" }));
    } else {
      const publicKeys: string[] = [];
      const privateKeys: string[] = [];
      for (const key of sortedKeys) {
        const r = roomById.get(key);
        if (r && (r.kind === "bedroom" || r.kind === "study" || r.kind === "washitsu")) privateKeys.push(key);
        else publicKeys.push(key);
      }
      if (publicKeys.length) {
        out.push(
          ...packChunks(
            "general",
            publicKeys.map((key) => ({ key, pts: chunks.get(key)! })),
            limit,
            {
              role: "general_living",
              label: tr("Living & Dining Sockets", "客厅普插", "客廳普通插座", "リビング一般コンセント"),
              minBreakerA: 20,
              minCableMm2: 2.5,
            },
          ),
        );
      }
      for (const key of privateKeys) {
        const r = roomById.get(key);
        const rn = roomLabel(r, key);
        out.push(
          ...packChunks("general", [{ key, pts: chunks.get(key)! }], limit, {
            role: `general_${key}`,
            label: tr(`${rn.en} Sockets`, `${rn["zh-Hans"]}普插`, `${rn["zh-Hant"]}普通插座`, `${rn.ja}一般コンセント`),
            minBreakerA: 16,
            minCableMm2: 2.5,
          }),
        );
      }
    }
  }

  // 3. 厨房专线 + 冰箱常电专线（冰箱严格独立出管，离家断总闸不停电）
  {
    const limit = SHARED_LIMITS.kitchen;
    const kitchenPts = points.filter((x) => x.cls === "kitchen");
    const fridgePts = kitchenPts.filter((p) => p.device === "fridge");
    const mainKitchenPts = kitchenPts.filter((p) => p.device !== "fridge");
    if (mainKitchenPts.length) {
      const chunks = new Map<string, ElecPoint[]>();
      for (const p of mainKitchenPts) {
        const key = p.serves ?? p.roomId;
        chunks.set(key, [...(chunks.get(key) ?? []), p]);
      }
      const sorted = [...chunks.keys()].sort((a, b) => rank(a) - rank(b)).map((key) => ({ key, pts: chunks.get(key)! }));
      out.push(
        ...packChunks("kitchen", sorted, limit, {
          role: "kitchen_main",
          label: tr("Kitchen Dedicated", "厨房专线", "廚房專線", "キッチン専用"),
          minBreakerA: 25,
          minCableMm2: 4,
        }),
      );
    }
    for (const fp of fridgePts) {
      out.push({
        cls: "kitchen",
        points: [fp],
        role: "fridge",
        label: tr("Fridge 24h Dedicated", "冰箱常电专线", "雪櫃常電專線", "冷蔵庫常時専用"),
        minBreakerA: 16,
        minCableMm2: 2.5,
      });
    }
  }

  // 4. 卫生间专线（主卫/客卫每间独立出管 BV-3×4 C25）
  {
    const limit = SHARED_LIMITS.bathroom;
    const chunks = new Map<string, ElecPoint[]>();
    for (const p of points.filter((x) => x.cls === "bathroom")) {
      const key = p.serves ?? p.roomId;
      chunks.set(key, [...(chunks.get(key) ?? []), p]);
    }
    const sortedKeys = [...chunks.keys()].sort((a, b) => rank(a) - rank(b));
    sortedKeys.forEach((key, bi) => {
      const r = roomById.get(key);
      const rn = roomLabel(r, key);
      const zhName = sortedKeys.length > 1
        ? (bi === 0 ? "主卫专线" : bi === 1 ? "客卫专线" : `${rn["zh-Hans"]}专线`)
        : `${rn["zh-Hans"]}专线`;
      out.push(
        ...packChunks("bathroom", [{ key, pts: chunks.get(key)! }], limit, {
          role: `bathroom_${key}`,
          label: tr(`${rn.en} Dedicated`, zhName, `${rn["zh-Hant"]}專線`, `${rn.ja}専用`),
          minBreakerA: 25,
          minCableMm2: 4,
        }),
      );
    });
  }

  // 5. 阳台洗烘/宠物设备专线
  {
    const limit = SHARED_LIMITS.laundry;
    const chunks = new Map<string, ElecPoint[]>();
    for (const p of points.filter((x) => x.cls === "laundry")) {
      const key = p.serves ?? p.roomId;
      chunks.set(key, [...(chunks.get(key) ?? []), p]);
    }
    const sorted = [...chunks.keys()].sort((a, b) => rank(a) - rank(b)).map((key) => ({ key, pts: chunks.get(key)! }));
    if (sorted.length) {
      out.push(
        ...packChunks("laundry", sorted, limit, {
          role: "laundry_balcony",
          label: tr("Balcony Laundry & Pet", "阳台洗烘专线", "露台洗烘專線", "ランドリー・バルコニー専用"),
          minBreakerA: 20,
          minCableMm2: 2.5,
        }),
      );
    }
  }

  // 6. 专线类：空调（每房间独立专线，多联机/风管机合并 1 路）、热水器、电磁炉、烤箱
  for (const cls of DEDICATED) {
    const list = points.filter((p) => p.cls === cls).sort((a, b) => rank(a.roomId) - rank(b.roomId));
    if (cls === "ac" && (opts?.acType === "multi" || opts?.acType === "ducted") && list.length > 0) {
      out.push({
        cls,
        points: list,
        role: "ac_central",
        label: tr("Central AC Dedicated", "中央空调专线", "中央冷氣專線", "マルチエアコン専用"),
        minBreakerA: 25,
        minCableMm2: 4,
      });
    } else {
      for (const p of list) {
        const r = roomById.get(p.roomId);
        const rn = roomLabel(r, p.roomId);
        const isLivingAc = cls === "ac" && (r?.kind === "living" || p.loadW >= 1400);
        const label =
          cls === "ac"
            ? tr(`${rn.en} AC Dedicated`, `${rn["zh-Hans"]}空调专线`, `${rn["zh-Hant"]}冷氣專線`, `${rn.ja}エアコン専用`)
            : CLASS_LABEL[cls];
        out.push({
          cls,
          points: [p],
          role: `${cls}_${p.roomId}`,
          label,
          ...(isLivingAc ? { minBreakerA: 25, minCableMm2: 4 } : {}),
        });
      }
    }
  }
  return out;
}

export type Sizing = { loadW: number; diversity: number; designA: number; breakerA: number; baseCableMm2: number; cableMm2: number; rcd: boolean; dropV: number; dropPct: number };

/** 设计电流 = 负荷 × 同时使用系数 ÷ 电压；断路器取 ≥ 1.25 倍设计电流的标准规格；电压降 = 2 × 长度 × 电流 × ρ ÷ 截面积 */
export function sizeCircuit(
  cls: CircuitClass,
  loadW: number,
  voltage: number,
  farthestM: number,
  overrides?: { minBreakerA?: number; minCableMm2?: number },
): Sizing {
  const diversity = cls in SHARED_LIMITS ? SHARED_LIMITS[cls as keyof typeof SHARED_LIMITS].diversity : 1;
  const designA = (loadW * diversity) / voltage;
  const minB = overrides?.minBreakerA ?? MIN_BREAKER[cls] ?? 10;
  const breakerA = BREAKERS.find((b) => b >= Math.max(minB, designA * 1.25)) ?? BREAKERS[BREAKERS.length - 1];
  const tableCable = CABLE_FOR_BREAKER.find(([b]) => breakerA <= b)?.[1] ?? CABLES[CABLES.length - 1];
  const baseCableMm2 = Math.max(tableCable, overrides?.minCableMm2 ?? 0);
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
