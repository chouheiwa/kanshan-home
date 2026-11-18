// 方案对比：在当前摆放的基础上，同品类换成更省钱 / 更有品质的款，位置尽量不动（放不下就在同房间重新找位置）。
// 纯规则计算，不调用模型，所以结果稳定、可复现。
import { CATALOG, findItem } from "./catalog";
import { computeBudget } from "./budget";
import { loadFloorplan } from "./floorplan";
import { autoPlace, validate } from "./layout";
import type { Design, Placement } from "./types";

export type VariantMode = "save" | "premium";
export type Swap = { uid: string; from: string; to: string };
export type Variant = { mode: VariantMode; placements: Placement[]; swaps: Swap[]; totalLocal: number; currency: string };

export function makeVariant(d: Design, mode: VariantMode): Variant {
  const fp = loadFloorplan(d.floorplanId);
  let placements = [...d.placements];
  const swaps: Swap[] = [];
  // 同款的多件（4 把餐椅、2 个床头柜）统一换成同一款
  const chosen = new Map<string, string>();
  for (const p of d.placements) {
    const cur = findItem(p.itemId);
    if (!cur) continue;
    let target = chosen.get(cur.id);
    if (!target) {
      // 只在风格相同（至少共享一种风格）的同品类商品里换，整体风格不跑偏
      const pool = CATALOG.filter((x) => x.category === cur.category && x.id !== cur.id && x.styles.some((s) => cur.styles.includes(s)));
      pool.sort((a, b) => (mode === "save" ? a.priceCny - b.priceCny : b.priceCny - a.priceCny));
      const better = pool.filter((x) => (mode === "save" ? x.priceCny < cur.priceCny : x.priceCny > cur.priceCny));
      target = cur.id;
      for (const cand of better) {
        const others = placements.filter((q) => q.uid !== p.uid);
        const same: Placement = { ...p, itemId: cand.id };
        if (validate(fp, others, same).ok || autoPlace(fp, others, p.uid, cand.id, p.roomId)) {
          target = cand.id;
          break;
        }
      }
      chosen.set(cur.id, target);
    }
    if (target === cur.id) continue;
    const others = placements.filter((q) => q.uid !== p.uid);
    let np: Placement | null = { ...p, itemId: target };
    if (!validate(fp, others, np).ok) np = autoPlace(fp, others, p.uid, target, p.roomId);
    if (!np) continue;
    placements = [...others, np];
    swaps.push({ uid: p.uid, from: cur.id, to: target });
  }
  // 保持原来的顺序，界面上的清单不会乱跳
  const order = new Map(d.placements.map((p, i) => [p.uid, i]));
  placements.sort((a, b) => (order.get(a.uid) ?? 0) - (order.get(b.uid) ?? 0));
  const b = computeBudget(placements, d.market);
  return { mode, placements, swaps, totalLocal: b.totalLocal, currency: b.currency };
}
