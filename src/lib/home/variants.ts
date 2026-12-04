// 方案对比：在当前摆放的基础上，同品类换成更省钱 / 更有品质的款，位置尽量不动（放不下就在同房间重新找位置）。
// 按预算自动配：给一个目标到岸价，贪心地换款，先用最少的换款压到预算内，有余量再升级。
// 纯规则计算，不调用模型，所以结果稳定、可复现。
import { bedSleeps } from "./members";
import { CATALOG, findItem } from "./catalog";
import { CERT_KEYS, computeBudget } from "./budget";
import { designFloorplan } from "./floorplan";
import { autoPlace, validate } from "./layout";
import { withoutCustomSize } from "./furnitureSizing"; // 换款后尺码跟着新款走
import { findMarket } from "./markets";
import type { CabinetSettings } from "./cabinet/types";
import type { CatalogItem, Design, Floorplan, I18n, Placement } from "./types";

export type VariantMode = "save" | "premium" | "fit";
export type Swap = { uid: string; from: string; to: string };
export type Variant = { mode: VariantMode; placements: Placement[]; swaps: Swap[]; totalLocal: number; currency: string; target?: number; reached?: boolean };

// 同品类、至少共享一种风格的候选；座位数、鞋柜容量、床位不能比原来少，适合长者的坐高 / 床高和扶手不能丢（家庭画像靠它们）
const pool = (cur: CatalogItem) =>
  CATALOG.filter((x) => x.category === cur.category && x.id !== cur.id && x.styles.some((s) => cur.styles.includes(s))
    && (x.seatsMax ?? x.seats ?? 0) >= (cur.seats ?? 0) && (x.pairs ?? 0) >= (cur.pairs ?? 0)
    && (x.shape !== "bed" || bedSleeps(x) >= bedSleeps(cur))
    && ((cur.seatH ?? 0) < 0.45 || (x.seatH ?? 0) >= 0.45) && (!cur.arms || !!x.arms));

/** 限定房间时，只换这些房间里的家具；缺省 = 全屋 */
const scoped = (rooms?: string[]) => (p: Placement) => !rooms?.length || rooms.includes(p.roomId);

/** 把所有 itemId === from 的摆放换成 to；放不下的件保留原款。返回新摆放和实际换掉的件 */
function swapAll(
  fp: Floorplan,
  placements: Placement[],
  from: string,
  to: string,
  rooms?: string[],
  cabinets?: CabinetSettings,
): { placements: Placement[]; swaps: Swap[] } {
  let out = [...placements];
  const swaps: Swap[] = [];
  const valOpts = cabinets?.items?.length ? { cabinets } : undefined;
  for (const p of placements.filter((q) => q.itemId === from && scoped(rooms)(q))) {
    const others = out.filter((q) => q.uid !== p.uid);
    let np: Placement | null = withoutCustomSize({ ...p, itemId: to });
    if (!validate(fp, others, np, valOpts).ok) {
      np = autoPlace(fp, others, p.uid, to, p.roomId, undefined, undefined, valOpts);
    }
    if (!np) continue;
    out = [...others, np];
    swaps.push({ uid: p.uid, from, to });
  }
  return { placements: out, swaps };
}

function keepOrder(original: Placement[], next: Placement[]) {
  const order = new Map(original.map((p, i) => [p.uid, i]));
  return [...next].sort((a, b) => (order.get(a.uid) ?? 0) - (order.get(b.uid) ?? 0));
}

export function makeVariant(d: Design, mode: "save" | "premium", rooms?: string[]): Variant {
  const fp = designFloorplan(d);
  let placements = [...d.placements];
  const swaps: Swap[] = [];
  // 同款的多件（4 把餐椅、2 个床头柜）统一换成同一款
  for (const id of [...new Set(d.placements.filter(scoped(rooms)).map((p) => p.itemId))]) {
    const cur = findItem(id);
    if (!cur) continue;
    const better = pool(cur)
      .filter((x) => (mode === "save" ? x.priceCny < cur.priceCny : x.priceCny > cur.priceCny))
      .sort((a, b) => (mode === "save" ? a.priceCny - b.priceCny : b.priceCny - a.priceCny));
    for (const cand of better) {
      const r = swapAll(fp, placements, id, cand.id, rooms, d.cabinets);
      if (!r.swaps.length) continue;
      placements = r.placements;
      swaps.push(...r.swaps);
      break;
    }
  }
  placements = keepOrder(d.placements, placements);
  const b = computeBudget(placements, d.market, d.quotes);
  return { mode, placements, swaps, totalLocal: b.totalLocal, currency: b.currency };
}

/** 按目标到岸价（当地货币）自动换款 */
export function fitBudget(d: Design, target: number, rooms?: string[]): Variant {
  const fp = designFloorplan(d);
  const total = (ps: Placement[]) => computeBudget(ps, d.market, d.quotes).totalLocal;
  let placements = [...d.placements];
  let current = total(placements);
  const step = (dir: "down" | "up") => {
    let best: { placements: Placement[]; total: number } | null = null;
    for (const id of new Set(placements.filter(scoped(rooms)).map((p) => p.itemId))) {
      const cur = findItem(id);
      if (!cur) continue;
      for (const cand of pool(cur).filter((x) => (dir === "down" ? x.priceCny < cur.priceCny : x.priceCny > cur.priceCny))) {
        const r = swapAll(fp, placements, id, cand.id, rooms, d.cabinets);
        if (!r.swaps.length) continue;
        const t = total(r.placements);
        // 往下：省得最多的一步（换得最少就能进预算）；往上：不超预算的前提下升级最多的一步
        if (dir === "down" ? !best || t < best.total : t <= target && (!best || t > best.total)) best = { placements: r.placements, total: t };
      }
    }
    return best;
  };
  for (let i = 0; i < 40 && current > target; i++) {
    const s = step("down");
    if (!s || s.total >= current) break;
    ({ placements } = s);
    current = s.total;
  }
  for (let i = 0; i < 40 && current < target * 0.97; i++) {
    const s = step("up");
    if (!s || s.total <= current) break;
    ({ placements } = s);
    current = s.total;
  }
  placements = keepOrder(d.placements, placements);
  const b = computeBudget(placements, d.market, d.quotes);
  // 同一件可能先降后升，只保留最终和原来不同的
  const finalSwaps = placements.flatMap((p) => {
    const orig = d.placements.find((q) => q.uid === p.uid);
    return orig && orig.itemId !== p.itemId ? [{ uid: p.uid, from: orig.itemId, to: p.itemId }] : [];
  });
  return { mode: "fit", placements, swaps: finalSwaps, totalLocal: b.totalLocal, currency: b.currency, target, reached: b.totalLocal <= target };
}

// ---------- 这件本地买更值吗 ----------
// 诚实建议：逐件比「加进方案的到岸价增量」和「本地零售中位价」。本地价接近或更低（容差 10%，
// 算上保修和现货的价值），或者带电件缺当地认证而本地价不太贵（容差 30%），就建议本地买。
export type LocalAdvice = { itemId: string; name: I18n; localMid: number; landed: number; verdict: "local" | "import"; reason: I18n };

const r2 = (n: number) => Math.round(n * 100) / 100;

export function localVsImport(d: Design): LocalAdvice[] {
  const m = findMarket(d.market);
  if (!m || !d.placements.length) return [];
  const base = computeBudget(d.placements, d.market, d.quotes).totalLocal;
  const mid = (m.retail[0] + m.retail[1]) / 2;
  const certs = CERT_KEYS[m.code] ?? [];
  const seen = new Set<string>();
  const out: LocalAdvice[] = [];
  for (const p of d.placements) {
    if (seen.has(p.itemId)) continue;
    seen.add(p.itemId);
    const it = findItem(p.itemId);
    if (!it) continue;
    const without = computeBudget(d.placements.filter((q) => q.uid !== p.uid), d.market, d.quotes).totalLocal;
    const landed = r2(base - without);
    const localMid = r2(it.priceCny * mid * m.perCny);
    const noCert = !!it.electric && !it.electric.certs.some((c) => certs.includes(c));
    const local = localMid <= landed * 1.1 || (noCert && localMid <= landed * 1.3);
    const pct = landed > 0 ? Math.round(((localMid - landed) / localMid) * 100) : 0;
    const reason: I18n = local
      ? {
          en: `Local retail ≈ ${m.currency} ${Math.round(localMid).toLocaleString("en")} vs landed ${m.currency} ${Math.round(landed).toLocaleString("en")}${noCert ? `; also lacks ${m.electricCert}` : ""}. Local comes with warranty, stock now and no shipping wait.`,
          "zh-Hans": `本地零售约 ${m.currency} ${Math.round(localMid).toLocaleString("en")}，到岸约 ${m.currency} ${Math.round(landed).toLocaleString("en")}${noCert ? `，且缺 ${m.electricCert} 认证` : ""}。本地买有保修、现货，不用等船期。`,
          "zh-Hant": `本地零售約 ${m.currency} ${Math.round(localMid).toLocaleString("en")}，到岸約 ${m.currency} ${Math.round(landed).toLocaleString("en")}${noCert ? `，而且欠 ${m.electricCert} 認證` : ""}。本地買有保養、現貨，唔使等船期。`,
          ja: `現地小売 約${m.currency} ${Math.round(localMid).toLocaleString("en")} vs 到着価格 ${m.currency} ${Math.round(landed).toLocaleString("en")}${noCert ? `。${m.electricCert} 認証も未対応` : ""}。現地購入は保証・即納・輸送待ちなしが利点です。`,
        }
      : {
          en: `Landed ${m.currency} ${Math.round(landed).toLocaleString("en")} vs local retail ≈ ${m.currency} ${Math.round(localMid).toLocaleString("en")} — importing saves about ${pct}%.`,
          "zh-Hans": `到岸约 ${m.currency} ${Math.round(landed).toLocaleString("en")}，本地同类约 ${m.currency} ${Math.round(localMid).toLocaleString("en")}，进口省约 ${pct}%。`,
          "zh-Hant": `到岸約 ${m.currency} ${Math.round(landed).toLocaleString("en")}，本地同類約 ${m.currency} ${Math.round(localMid).toLocaleString("en")}，進口慳約 ${pct}%。`,
          ja: `到着価格 ${m.currency} ${Math.round(landed).toLocaleString("en")} vs 現地小売 約${m.currency} ${Math.round(localMid).toLocaleString("en")}。輸入で約 ${pct}% 節約。`,
        };
    out.push({ itemId: it.id, name: it.name, localMid, landed, verdict: local ? "local" : "import", reason });
  }
  return out.sort((a, b) => (a.verdict === b.verdict ? b.localMid - b.landed - (a.localMid - a.landed) : a.verdict === "local" ? -1 : 1));
}
