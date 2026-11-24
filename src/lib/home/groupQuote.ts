// 同楼盘拼单阶梯报价（纯计算，前后端共用，不依赖 fs / db）。
// 工厂按合并数量与拼单户数档位提交阶梯优惠，程序确定性计算当前已解锁折扣与下一档促团省钱额，
// 实时反哺至业主同楼盘社群页与工作台拼单卡片，形成「工厂报阶梯价 → 业主拉邻居凑档」的双边闭环。
import type { GroupRfq } from "./groupOrder";

export type GroupTier = {
  minHouseholds: number; // 满几户解锁（≥2）
  discountPct: number; // 整单立减百分比（1–50，例如 5 表示 9.5 折、10 表示 9 折）
  freeCrating?: boolean; // 满档免打木架费
  freeDelivery?: boolean; // 满档免送集货仓短驳费
};

export type GroupQuoteLine = {
  itemId: string;
  baseUnitCny: number; // 单户基准出厂价（元）
};

export type GroupFactoryQuote = {
  groupId: string;
  factory: string;
  updatedAt: number;
  lines: GroupQuoteLine[];
  tiers: GroupTier[]; // 按 minHouseholds 升序，1–4 档
  leadDays?: number;
  deposit?: number; // 0–1
  perHouseholdPack: boolean; // 确认按户分开包装、外箱贴匿名户号唛头
  validDays?: number;
  notes?: string;
};

export type GroupQuoteLineEval = {
  itemId: string;
  nameCN: string;
  qty: number;
  baseUnitCny: number;
  currentUnitCny: number;
  nextUnitCny?: number;
};

export type GroupQuoteEval = {
  groupId: string;
  factory: string;
  city: string;
  updatedAt: number;
  households: number;
  totalQty: number;
  tiers: GroupTier[];
  activeTier: GroupTier | null;
  nextTier: (GroupTier & { householdsNeeded: number }) | null;
  baseTotalCny: number;
  currentTotalCny: number;
  currentSavingCny: number;
  savingPerHouseholdCny: number;
  nextTotalCny?: number;
  extraSavingPerHouseholdAtNextCny?: number;
  lines: GroupQuoteLineEval[];
  leadDays?: number;
  deposit?: number;
  perHouseholdPack: boolean;
  validDays?: number;
  notes?: string;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown, min: number, max: number) => {
  const n = typeof v === "string" ? Number(v.replace(/[,，\s¥￥%]/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= min && n <= max ? r2(n) : undefined;
};
const cleanText = (v: unknown, max = 400) => (typeof v === "string" && v.trim() ? v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, max) : undefined);

/** 把立减百分比格式化为中文折扣写法（5 → "9.5 折"，10 → "9 折"） */
export function discountLabelCN(discountPct: number): string {
  const zhe = Math.round((100 - discountPct) * 10) / 100;
  return `${Number.isInteger(zhe) ? zhe : zhe.toFixed(1)} 折`;
}

/** 校验并规范化工厂提交的拼单阶梯报价 */
export function validateGroupQuote(raw: Record<string, unknown>, rfq: GroupRfq, groupId: string, factory: string): GroupFactoryQuote {
  const allowed = new Set(rfq.lines.map((l) => l.itemId));
  const linesRaw = Array.isArray(raw.lines) ? raw.lines : [];
  const lineMap = new Map<string, GroupQuoteLine>();
  for (const item of linesRaw) {
    const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const itemId = typeof o.itemId === "string" ? o.itemId : "";
    const baseUnitCny = num(o.baseUnitCny, 1, 1_000_000);
    if (!allowed.has(itemId) || !baseUnitCny) continue;
    lineMap.set(itemId, { itemId, baseUnitCny });
  }
  const lines = [...lineMap.values()];
  if (!lines.length) throw new Error("请至少填写一款商品的单户基准出厂价。");

  const tiersRaw = Array.isArray(raw.tiers) ? raw.tiers : [];
  const tierMap = new Map<number, GroupTier>();
  for (const item of tiersRaw) {
    const o = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const minHouseholds = num(o.minHouseholds, 2, 100);
    const discountPct = num(o.discountPct, 1, 50);
    if (!minHouseholds || !discountPct) continue;
    const mh = Math.round(minHouseholds);
    tierMap.set(mh, {
      minHouseholds: mh,
      discountPct,
      ...(o.freeCrating ? { freeCrating: true } : {}),
      ...(o.freeDelivery ? { freeDelivery: true } : {}),
    });
  }
  const tiers = [...tierMap.values()].sort((a, b) => a.minHouseholds - b.minHouseholds).slice(0, 4);
  if (!tiers.length) throw new Error("请至少设置一档满户阶梯优惠（满 2 户及以上，优惠 1%–50%）。");
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i].discountPct < tiers[i - 1].discountPct) {
      throw new Error("更高户数档位的折扣优惠不能低于前一档。");
    }
  }

  const depositRaw = num(raw.deposit, 0, 100);
  const deposit = depositRaw !== undefined ? (depositRaw > 1 ? r2(depositRaw / 100) : depositRaw) : undefined;
  const leadDays = num(raw.leadDays, 1, 365);
  const validDays = num(raw.validDays, 1, 365);
  const notes = cleanText(raw.notes, 400);

  return {
    groupId,
    factory,
    updatedAt: Date.now(),
    lines,
    tiers,
    ...(leadDays ? { leadDays: Math.round(leadDays) } : {}),
    ...(deposit !== undefined ? { deposit } : {}),
    perHouseholdPack: raw.perHouseholdPack !== false,
    ...(validDays ? { validDays: Math.round(validDays) } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** 按当前拼单户数与合并数量计算各档位单价、总价与促团省钱额 */
export function evaluateGroupQuote(quote: GroupFactoryQuote, rfq: GroupRfq, households: number): GroupQuoteEval {
  const tiers = [...quote.tiers].sort((a, b) => a.minHouseholds - b.minHouseholds);
  const activeTier = [...tiers].reverse().find((t) => households >= t.minHouseholds) ?? null;
  const rawNext = tiers.find((t) => t.minHouseholds > households) ?? null;
  const nextTier = rawNext ? { ...rawNext, householdsNeeded: rawNext.minHouseholds - households } : null;

  const activeFactor = activeTier ? 1 - activeTier.discountPct / 100 : 1;
  const nextFactor = nextTier ? 1 - nextTier.discountPct / 100 : undefined;
  const priceById = new Map(quote.lines.map((l) => [l.itemId, l.baseUnitCny]));

  const lines: GroupQuoteLineEval[] = rfq.lines.flatMap((l) => {
    const base = priceById.get(l.itemId);
    if (!base) return [];
    const currentUnitCny = Math.round(base * activeFactor);
    const nextUnitCny = nextFactor !== undefined ? Math.round(base * nextFactor) : undefined;
    return [{ itemId: l.itemId, nameCN: l.nameCN, qty: l.total, baseUnitCny: base, currentUnitCny, ...(nextUnitCny !== undefined ? { nextUnitCny } : {}) }];
  });

  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const baseTotalCny = Math.round(lines.reduce((s, l) => s + l.baseUnitCny * l.qty, 0));
  const currentTotalCny = Math.round(lines.reduce((s, l) => s + l.currentUnitCny * l.qty, 0));
  const currentSavingCny = Math.max(0, baseTotalCny - currentTotalCny);
  const div = Math.max(1, households);
  const savingPerHouseholdCny = Math.round(currentSavingCny / div);

  let nextTotalCny: number | undefined;
  let extraSavingPerHouseholdAtNextCny: number | undefined;
  if (nextTier && nextFactor !== undefined) {
    nextTotalCny = Math.round(lines.reduce((s, l) => s + (l.nextUnitCny ?? l.currentUnitCny) * l.qty, 0));
    const extraTotal = Math.max(0, currentTotalCny - nextTotalCny);
    extraSavingPerHouseholdAtNextCny = Math.round(extraTotal / div);
  }

  return {
    groupId: quote.groupId,
    factory: quote.factory,
    city: rfq.city,
    updatedAt: quote.updatedAt,
    households,
    totalQty,
    tiers,
    activeTier,
    nextTier,
    baseTotalCny,
    currentTotalCny,
    currentSavingCny,
    savingPerHouseholdCny,
    ...(nextTotalCny !== undefined ? { nextTotalCny } : {}),
    ...(extraSavingPerHouseholdAtNextCny !== undefined ? { extraSavingPerHouseholdAtNextCny } : {}),
    lines,
    leadDays: quote.leadDays,
    deposit: quote.deposit,
    perHouseholdPack: quote.perHouseholdPack,
    validDays: quote.validDays,
    notes: quote.notes,
  };
}
