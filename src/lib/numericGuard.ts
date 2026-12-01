// 确定性数值一致性护栏（P0-6："AI 只能决策，不能算账"）
// 纯 TypeScript 零外部依赖：从 LLM 生成的自然语言回复中提取金额、百分比、板数/件数/房间数、体积与工期天数，
// 与确定性引擎（预算、报价、套料、水电、工厂算料）的权威结果逐项比对；
// 发现超出容差的冲突时自动纠偏或回退到确定性模板，并输出可审计的核验元数据。

import type { FactoryAiToolResult } from "./factoryAi";
import { findMarket } from "./home/markets";

export type MetricKind = "money" | "percent" | "count" | "volume" | "days";

export type AuthoritativeMetric = {
  /** 指标展示名，如「到岸总价」「单户建议价」「大板张数」「板材利用率」 */
  label: string;
  /** 确定性引擎算出的权威数值 */
  value: number;
  kind: MetricKind;
  /** 金额币种：SGD / CNY / USD / MYR / AUD / JPY / HKD / AED 等 */
  currency?: string;
  /** 计数单位分类：boards / items / rooms / cabinets / boxes / circuits 等 */
  unit?: string;
  /** 在自然语言上下文中触发绑定该指标的关键词 */
  aliases?: string[];
  /** 可选允许区间（如价格区间、零售区间） */
  range?: [number, number];
  /** 相对容差（金额/百分比/体积默认 0.01 = 1%） */
  tolerancePct?: number;
  /** 绝对容差（计数/天数默认 1；法定税率默认 0.1） */
  toleranceAbs?: number;
  /** 是否为该币种的主总价指标（用于捕获未写明具体明细但标称总价/合计的幻觉） */
  isPrimaryTotal?: boolean;
  /** 是否为法定税率指标（如 9% GST），采用严格 <= 0.1 绝对容差 */
  isStatutoryTaxRate?: boolean;
};

export type NumericMismatch = {
  label: string;
  found: string;
  expected: string;
};

export type VerifiedNumericItem = {
  text: string;
  label: string;
  kind?: MetricKind;
};

export type NumericGuardResult = {
  text: string;
  checkedCount: number;
  matchedCount: number;
  correctedCount: number;
  passed: boolean;
  mismatches: NumericMismatch[];
  verifiedItems: VerifiedNumericItem[];
};

export type NumericGuardSummary = {
  checkedCount: number;
  matchedCount: number;
  correctedCount: number;
  passed: boolean;
  mismatches?: NumericMismatch[];
  verifiedItems?: VerifiedNumericItem[];
};

export const NUMERIC_GUARD_TRACE_NAME = "numeric_guard";

export function encodeNumericGuardTrace(res: NumericGuardSummary): string {
  return JSON.stringify({
    checkedCount: res.checkedCount,
    matchedCount: res.matchedCount,
    correctedCount: res.correctedCount,
    passed: res.passed,
    ...(res.mismatches?.length ? { mismatches: res.mismatches.slice(0, 8) } : {}),
    ...(res.verifiedItems?.length ? { verifiedItems: res.verifiedItems.slice(0, 12) } : {}),
  });
}

export function decodeNumericGuardTrace(summary: string): NumericGuardSummary | null {
  try {
    const parsed = JSON.parse(summary) as Partial<NumericGuardSummary>;
    if (
      typeof parsed.checkedCount === "number" &&
      typeof parsed.matchedCount === "number" &&
      typeof parsed.correctedCount === "number" &&
      typeof parsed.passed === "boolean"
    ) {
      return {
        checkedCount: parsed.checkedCount,
        matchedCount: parsed.matchedCount,
        correctedCount: parsed.correctedCount,
        passed: parsed.passed,
        ...(Array.isArray(parsed.mismatches) ? { mismatches: parsed.mismatches } : {}),
        ...(Array.isArray(parsed.verifiedItems) ? { verifiedItems: parsed.verifiedItems } : {}),
      };
    }
  } catch {
    // ignore malformed trace summaries
  }
  return null;
}

type Mention = {
  raw: string;
  start: number;
  end: number;
  value: number;
  kind: MetricKind;
  currency?: string;
  unit?: string;
};

const CURRENCY_ALIASES: Record<string, string> = {
  "S$": "SGD",
  SG$: "SGD",
  SGD: "SGD",
  新币: "SGD",
  新加坡元: "SGD",
  坡币: "SGD",
  "¥": "CNY",
  "￥": "CNY",
  RMB: "CNY",
  CNY: "CNY",
  元: "CNY",
  块: "CNY",
  人民币: "CNY",
  US$: "USD",
  USD: "USD",
  美元: "USD",
  MYR: "MYR",
  RM: "MYR",
  马币: "MYR",
  AUD: "AUD",
  A$: "AUD",
  澳元: "AUD",
  JPY: "JPY",
  日元: "JPY",
  HKD: "HKD",
  HK$: "HKD",
  港元: "HKD",
  港币: "HKD",
  AED: "AED",
  CAD: "CAD",
  GBP: "GBP",
};

/**
 * 1-to-1 length-preserving NFKC view for full-width ASCII (\uFF01-\uFF5E) and ideographic space (\u3000),
 * so UTF-16 character offsets stay 100% identical to original `prose` even when `㎡` or `…` appear.
 */
function buildIndexSafeAsciiView(prose: string): string {
  return prose.replace(/[\uFF01-\uFF5E\u3000]/g, (ch, offset, str) => {
    if (ch === "\u3000") return " ";
    if (ch === "\uFF0C") {
      // Only treat full-width comma as numeric separator when sandwiched between digits (e.g. １８，６００)
      const prev = offset > 0 ? str[offset - 1] : "";
      const next = offset + 1 < str.length ? str[offset + 1] : "";
      return /[0-9\uFF10-\uFF19]/.test(prev) && /[0-9\uFF10-\uFF19]/.test(next) ? "," : ch;
    }
    return ch.normalize("NFKC");
  });
}

function parseNum(raw: string): number {
  return Number(raw.normalize("NFKC").replace(/,/g, ""));
}

function normalizeCurrency(token: string, defaultDollarCurrency?: string): string {
  const norm = token.normalize("NFKC").trim();
  const upper = norm.toUpperCase();
  if (CURRENCY_ALIASES[norm]) return CURRENCY_ALIASES[norm];
  if (CURRENCY_ALIASES[upper]) return CURRENCY_ALIASES[upper];
  if (norm === "$") return defaultDollarCurrency ?? "USD";
  return upper;
}

function isInsideUrlOrDate(view: string, start: number, end: number): boolean {
  const before = view.slice(Math.max(0, start - 32), start);
  if (/https?:\/\/\S*$/i.test(before)) return true;
  const around = view.slice(Math.max(0, start - 6), Math.min(view.length, end + 6));
  if (/\d{4}-\d{1,2}-\d{1,2}/.test(around)) return true;
  // Dimensions like 1220×2440 or 152x190
  if (/\d\s*[×xX*]\s*\d/.test(around)) return true;
  return false;
}

function isScientificNotationTail(view: string, start: number): boolean {
  if (start <= 0) return false;
  const before = view.slice(Math.max(0, start - 16), start);
  return /\d(?:\.\d+)?[eE][+-]?$/.test(before);
}

const BUDGET_BARE_CONTEXT_RE =
  /总价|预算|合计|总计|费用|花费|落地价|报价|到岸价|到岸总价|直采总价|总费用|共需|单户建议价|grand\s*total|landed\s*(?:cost|total)|total\s*(?:cost|budget|price)/i;

function inferNearbyCurrency(before: string): string | undefined {
  const tail = before.slice(-18);
  if (/人民币|RMB|CNY|¥|￥/i.test(tail)) return "CNY";
  if (/新币|新加坡元|坡币|SGD|S\$/i.test(tail)) return "SGD";
  if (/美元|USD|US\$/i.test(tail)) return "USD";
  if (/澳元|AUD|A\$/i.test(tail)) return "AUD";
  if (/港元|港币|HKD|HK\$/i.test(tail)) return "HKD";
  if (/日元|JPY/i.test(tail)) return "JPY";
  if (/马币|MYR/i.test(tail)) return "MYR";
  return undefined;
}

function sameLineBefore(view: string, start: number, maxChars = 24): string {
  const lineStart = Math.max(0, view.lastIndexOf("\n", start - 1) + 1);
  return view.slice(Math.max(lineStart, start - maxChars), start);
}

function extractMentions(prose: string, defaultDollarCurrency?: string): Mention[] {
  const view = buildIndexSafeAsciiView(prose);
  const mentions: Mention[] = [];
  const occupied: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => occupied.some(([a, b]) => s < b && e > a);

  const push = (m: Mention) => {
    if (!Number.isFinite(m.value)) return;
    if (isInsideUrlOrDate(view, m.start, m.end)) return;
    if (overlaps(m.start, m.end)) return;
    occupied.push([m.start, m.end]);
    mentions.push(m);
  };

  // 1) Prefix-currency compound Chinese money: ¥3万8千 / SGD 3万8千5百 / ¥3万8000
  const moneyPrefixCompoundRe =
    /(S\$|SG\$|US\$|HK\$|A\$|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED|CAD|GBP|RM|¥|￥|\$)\s*(\d+)\s*万\s*(?:(\d)\s*千(?:\s*(\d)\s*百)?|(\d{4}))(?!\d)/gi;
  for (const match of view.matchAll(moneyPrefixCompoundRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const raw = prose.slice(start, end);
    if (start > 0 && /[A-Za-z]/.test(view[start - 1]) && /^[A-Za-z]/.test(match[0])) continue;
    const wan = parseNum(match[2]);
    const qian = match[3] ? parseNum(match[3]) * 1_000 : 0;
    const bai = match[4] ? parseNum(match[4]) * 100 : 0;
    const rem = match[5] ? parseNum(match[5]) : 0;
    const value = wan * 10_000 + qian + bai + rem;
    const currency = normalizeCurrency(match[1], defaultDollarCurrency);
    push({ raw, start, end, value, kind: "money", currency });
  }

  // 2) Suffix-currency compound Chinese money: 3万8千元 / 3万8千5百元 / 3万8千新币 / 3万8000元
  const moneySuffixCompoundRe =
    /(\d+)\s*万\s*(?:(\d)\s*千(?:\s*(\d)\s*百)?|(\d{4}))\s*(元|块|人民币|新币|新加坡元|坡币|港元|港币|日元|美元|马币|澳元|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED)(?![A-Za-z])/gi;
  for (const match of view.matchAll(moneySuffixCompoundRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const raw = prose.slice(start, end);
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const wan = parseNum(match[1]);
    const qian = match[2] ? parseNum(match[2]) * 1_000 : 0;
    const bai = match[3] ? parseNum(match[3]) * 100 : 0;
    const rem = match[4] ? parseNum(match[4]) : 0;
    const value = wan * 10_000 + qian + bai + rem;
    const currency = normalizeCurrency(match[5], defaultDollarCurrency);
    push({ raw, start, end, value, kind: "money", currency });
  }

  // 3) Prefix-currency standard money: S$12,340 / SGD 12,340 / ¥31,800 / RMB 28,500 / $8,900 / 约 ¥3.8万 / ¥8千
  const moneyPrefixRe =
    /(S\$|SG\$|US\$|HK\$|A\$|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED|CAD|GBP|RM|¥|￥|\$)\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(万|千)?/gi;
  for (const match of view.matchAll(moneyPrefixRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const raw = prose.slice(start, end);
    if (start > 0 && /[A-Za-z]/.test(view[start - 1]) && /^[A-Za-z]/.test(match[0])) continue;
    const base = parseNum(match[2]);
    const mult = match[3] === "万" ? 10_000 : match[3] === "千" ? 1_000 : 1;
    const value = base * mult;
    const currency = normalizeCurrency(match[1], defaultDollarCurrency);
    push({ raw, start, end, value, kind: "money", currency });
  }

  // 4) Suffix-currency standard money: 3.8万元 / 31,800元 / １８６００元 / 8千元 / 8,900新币 / 12,500 SGD
  const moneySuffixRe =
    /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(万|千)?\s*(元|块|人民币|新币|新加坡元|坡币|港元|港币|日元|美元|马币|澳元|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED)(?![A-Za-z])/gi;
  for (const match of view.matchAll(moneySuffixRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const raw = prose.slice(start, end);
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const base = parseNum(match[1]);
    const mult = match[2] === "万" ? 10_000 : match[2] === "千" ? 1_000 : 1;
    const value = base * mult;
    const currency = normalizeCurrency(match[3], defaultDollarCurrency);
    push({ raw, start, end, value, kind: "money", currency });
  }

  // 5a) Bare Chinese compound `3万8千` / `3万8千5百` in budget/total context
  const bareCompoundWanRe = /(\d+)\s*万\s*(\d)\s*千(?:\s*(\d)\s*百)?/g;
  for (const match of view.matchAll(bareCompoundWanRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const before = sameLineBefore(view, start, 24);
    if (!BUDGET_BARE_CONTEXT_RE.test(before)) continue;
    const raw = prose.slice(start, end);
    const wan = parseNum(match[1]);
    const qian = parseNum(match[2]) * 1_000;
    const bai = match[3] ? parseNum(match[3]) * 100 : 0;
    push({
      raw,
      start,
      end,
      value: wan * 10_000 + qian + bai,
      kind: "money",
      currency: inferNearbyCurrency(before),
    });
  }

  // 5b) Bare `3.8 万` / `3.8万` in budget/total context (e.g. "总价约 3.8 万", "预算 3.8 万")
  const bareWanRe =
    /(\d+(?:\.\d+)?)\s*万(?!(?:\s*(?:次|人|名|位|条|篇|个|赞|粉丝|平|平米|平方米|㎡|米|公里|千米|吨|克|小时|年|天|张|件|户|家)))/g;
  for (const match of view.matchAll(bareWanRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const before = sameLineBefore(view, start, 24);
    if (!BUDGET_BARE_CONTEXT_RE.test(before)) continue;
    const raw = prose.slice(start, end);
    push({
      raw,
      start,
      end,
      value: parseNum(match[1]) * 10_000,
      kind: "money",
      currency: inferNearbyCurrency(before),
    });
  }

  // 6) Bare thousand-separated / large numbers in explicit budget/total context (e.g. "总价约 18600", "合计 18,600")
  const bareBudgetNumRe = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,8}(?:\.\d+)?)/g;
  for (const match of view.matchAll(bareBudgetNumRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[A-Za-z0-9./-]/.test(view[start - 1])) continue;
    if (end < view.length && (/[A-Za-z0-9./]/.test(view[end]) || (view[end] === "," && /\d/.test(view[end + 1] ?? "")))) continue;
    if (isScientificNotationTail(view, start)) continue;
    // Skip standard codes (GB/T 39600, ASTM F2057, ISO 9001) and non-money units (年, mm, cm, ㎡, %, 天, 张, 件, CBM)
    const before = sameLineBefore(view, start, 20);
    if (/(?:GB(?:\/T)?|ASTM|ISO|IEC|EN|CPSC|HDB)\s*[A-Z]?\s*$/i.test(before)) continue;
    const after = view.slice(end, Math.min(view.length, end + 12));
    if (
      /^\s*(?:年|月|日|号|mm|cm|m(?![a-z])|㎡|m²|平方米|平米|kg|g(?![a-z])|W(?![a-z])|V(?![a-z])|A(?![a-z])|Hz|K(?![a-z])|Lux|°|度|%|张|件|个|间|户|套|天|周|小时|分钟|秒|CBM|m³|m3|万|千)/i.test(
        after,
      )
    ) {
      continue;
    }
    if (!BUDGET_BARE_CONTEXT_RE.test(before)) continue;
    const raw = prose.slice(start, end);
    push({
      raw,
      start,
      end,
      value: parseNum(match[1]),
      kind: "money",
      currency: inferNearbyCurrency(before),
    });
  }

  // 7) Percentages: 89.4% / 25% / 9% / １０％
  const pctRe = /(\d+(?:\.\d+)?)\s*%/g;
  for (const match of view.matchAll(pctRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "percent", unit: "%" });
  }

  // 8) Volume (CBM / m³)
  const volRe = /(\d+(?:\.\d+)?)\s*(CBM|m³|m3|立方米)(?![A-Za-z])/gi;
  for (const match of view.matchAll(volRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "volume", unit: "cbm" });
  }

  // 9) Board / sheet counts
  const boardRe = /(\d+)\s*(张(?:大板|标准板|ENF\s*大板|板材|板)?|\s*(?:sheets?|boards?))(?![A-Za-z])/gi;
  for (const match of view.matchAll(boardRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "count", unit: "boards" });
  }

  // 10) Furniture item counts
  const itemRe = /(\d+)\s*(件(?:家具|单品|定制)?|\s*(?:items?|pieces?))(?![A-Za-z])/gi;
  for (const match of view.matchAll(itemRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "count", unit: "items" });
  }

  // 11) Room counts
  const roomRe = /(\d+)\s*(个?房间|间房|\s*rooms?)(?![A-Za-z])/gi;
  for (const match of view.matchAll(roomRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "count", unit: "rooms" });
  }

  // 12) Days (lead time)
  const daysRe = /(\d+)\s*(天|个?工作日|\s*days?)(?![A-Za-z])/gi;
  for (const match of view.matchAll(daysRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (start > 0 && /[\d.]/.test(view[start - 1])) continue;
    if (isScientificNotationTail(view, start)) continue;
    const raw = prose.slice(start, end);
    push({ raw, start, end, value: parseNum(match[1]), kind: "days", unit: "days" });
  }

  return mentions.sort((a, b) => a.start - b.start);
}

/** 检测自然语言回复是否包含金额、预算数字或 GST/税率百分比（供零工具回合回退护栏触发） */
export function hasProseMonetaryOrTaxMention(prose: string): boolean {
  if (!prose) return false;
  const mentions = extractMentions(prose);
  if (mentions.some((m) => m.kind === "money")) return true;
  if (
    mentions.some((m) => m.kind === "percent") &&
    /gst|消费税|税率|vat|tax/i.test(prose)
  ) {
    return true;
  }
  return false;
}

function isStatutoryTaxMetric(metric: AuthoritativeMetric): boolean {
  if (metric.kind !== "percent") return false;
  if (metric.isStatutoryTaxRate) return true;
  return /gst|消费税率|法定税率|tax\s*rate|gst\s*rate|vat\s*rate|税率/i.test(
    `${metric.label} ${(metric.aliases ?? []).join(" ")}`,
  );
}

function withinTolerance(found: number, metric: AuthoritativeMetric): boolean {
  if (metric.range) {
    const [lo, hi] = metric.range;
    const floor = metric.kind === "percent" || metric.kind === "volume" ? 0.15 : 1;
    const tolLo = Math.max(floor, Math.abs(lo) * (metric.tolerancePct ?? 0.01));
    const tolHi = Math.max(floor, Math.abs(hi) * (metric.tolerancePct ?? 0.01));
    if (found >= lo - tolLo && found <= hi + tolHi) return true;
  }
  const diff = Math.abs(found - metric.value);
  if (metric.kind === "count" || metric.kind === "days") {
    const absTol = metric.toleranceAbs ?? 1;
    return diff <= absTol;
  }
  if (metric.kind === "percent") {
    if (isStatutoryTaxMetric(metric)) {
      const absTol = metric.toleranceAbs ?? 0.1;
      return diff <= absTol;
    }
    const pctTol = metric.tolerancePct ?? 0.01;
    const absFloor = metric.toleranceAbs ?? 0.15;
    const threshold = Math.max(absFloor, Math.abs(metric.value) * pctTol);
    return diff <= threshold;
  }
  const pctTol = metric.tolerancePct ?? 0.01;
  const threshold = Math.max(metric.kind === "volume" ? 0.15 : 1, Math.abs(metric.value) * pctTol);
  return diff <= threshold;
}

export function formatMetricValue(metric: AuthoritativeMetric): string {
  if (metric.kind === "money") {
    const rounded = Math.round(metric.value).toLocaleString("en");
    if (metric.currency === "CNY") return `¥${rounded}`;
    if (metric.currency === "SGD") return `SGD ${rounded}`;
    return `${metric.currency ?? ""} ${rounded}`.trim();
  }
  if (metric.kind === "percent") {
    const v = Number.isInteger(metric.value) ? String(metric.value) : String(Math.round(metric.value * 10) / 10);
    return `${v}%`;
  }
  if (metric.kind === "volume") {
    return `${Math.round(metric.value * 10) / 10} CBM`;
  }
  if (metric.kind === "days") {
    return `${Math.round(metric.value)} 天`;
  }
  if (metric.unit === "boards") return `${Math.round(metric.value)} 张`;
  if (metric.unit === "items") return `${Math.round(metric.value)} 件`;
  if (metric.unit === "rooms") return `${Math.round(metric.value)} 间`;
  return String(Math.round(metric.value));
}

function currencyCompatible(mentionCur: string | undefined, metricCur: string | undefined): boolean {
  if (!mentionCur || !metricCur) return true;
  return mentionCur.toUpperCase() === metricCur.toUpperCase();
}

function unitCompatible(mentionUnit: string | undefined, metricUnit: string | undefined): boolean {
  if (!mentionUnit || !metricUnit) return true;
  return mentionUnit.toLowerCase() === metricUnit.toLowerCase();
}

function contextWindow(prose: string, start: number, end: number): { before: string; after: string; full: string } {
  // Bound context to current line / clause so numbers from another bullet don't cross-contaminate
  const lineStart = Math.max(0, prose.lastIndexOf("\n", start - 1) + 1);
  const lineEndRaw = prose.indexOf("\n", end);
  const lineEnd = lineEndRaw === -1 ? prose.length : lineEndRaw;
  const before = prose.slice(Math.max(lineStart, start - 34), start);
  const after = prose.slice(end, Math.min(lineEnd, end + 20));
  return { before, after, full: `${before} ${after}`.toLowerCase() };
}

function aliasScore(
  ctx: { before: string; after: string; raw: string; full: string },
  metric: AuthoritativeMetric,
): number {
  const beforeLower = ctx.before.toLowerCase();
  const afterLower = ctx.after.toLowerCase();
  const rawLower = ctx.raw.toLowerCase();
  const keys = [metric.label, ...(metric.aliases ?? [])]
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 2);
  let best = 0;
  for (const key of keys) {
    if (rawLower.includes(key)) {
      const score = 115 + key.length * 4;
      if (score > best) best = score;
    } else {
      const idxBefore = beforeLower.lastIndexOf(key);
      if (idxBefore !== -1) {
        // Closer keyword before the number scores higher
        const dist = beforeLower.length - (idxBefore + key.length);
        const score = 100 + key.length * 4 - dist * 2;
        if (score > best) best = score;
      } else if (afterLower.includes(key)) {
        const idxAfter = afterLower.indexOf(key);
        const score = 60 + key.length * 3 - idxAfter * 2;
        if (score > best) best = score;
      }
    }
  }
  return best;
}

const TOTAL_CONTEXT_RE =
  /总价|合计|总计|共需|总预算|预算|费用|花费|落地价|报价|到岸价|到岸总价|直采总价|总费用|单户建议价|grand\s*total|landed\s*(?:cost|total)|total\s*(?:cost|budget|price)/i;
const SUB_ITEM_CONTEXT_RE =
  /单价|每件|每户|定金|押金|运费|海运|清关|税|GST|安装费|木架|打包|省下|节省|差价|零售|原价|成本|毛利|利润|save|saving|retail|freight|tax|duty|deposit|cost|profit/i;

/**
 * 确定性数值一致性核验与护栏：
 * 将 LLM 回复文本与确定性工具返回的权威指标交叉核对。
 * - 若所有可绑定指标均在容差内（金额 ≤1%，百分比 ≤max(0.15, 1%)，法定税率 ≤0.1，计数/天数 ≤1），直接放行；
 * - 若发现明显幻觉或篡改（例如总价、税率、GST 税额、毛利率、大板张数、利用率与引擎不符），记录偏差并自动纠偏（或回退到 fallbackText）。
 */
export function verifyAndGuardProseNumbers(
  prose: string,
  authoritativeMetrics: readonly AuthoritativeMetric[],
  opts?: { fallbackText?: string; appendSummaryOnCorrection?: boolean },
): NumericGuardResult {
  if (!prose || !authoritativeMetrics.length) {
    return {
      text: prose,
      checkedCount: 0,
      matchedCount: 0,
      correctedCount: 0,
      passed: true,
      mismatches: [],
      verifiedItems: [],
    };
  }

  // Deduplicate metrics by label+kind+currency keeping latest authoritative entry
  const metricMap = new Map<string, AuthoritativeMetric>();
  for (const m of authoritativeMetrics) {
    if (!Number.isFinite(m.value)) continue;
    const key = `${m.kind}|${m.currency ?? ""}|${m.unit ?? ""}|${m.label}`;
    metricMap.set(key, m);
  }
  const metrics = [...metricMap.values()];

  const moneyCurrencies = [...new Set(metrics.filter((m) => m.kind === "money" && m.currency).map((m) => m.currency!))];
  const defaultDollarCurrency = moneyCurrencies.length === 1 ? moneyCurrencies[0] : moneyCurrencies.includes("SGD") ? "SGD" : "USD";
  const mentions = extractMentions(prose, defaultDollarCurrency);

  let checkedCount = 0;
  let matchedCount = 0;
  let correctedCount = 0;
  const mismatches: NumericMismatch[] = [];
  const verifiedMap = new Map<string, VerifiedNumericItem>();
  const replacements: Array<{ start: number; end: number; replacement: string }> = [];

  for (const mention of mentions) {
    const compatible = metrics.filter(
      (m) =>
        m.kind === mention.kind &&
        (m.kind !== "money" || currencyCompatible(mention.currency, m.currency)) &&
        (m.kind !== "count" || unitCompatible(mention.unit, m.unit)),
    );
    if (!compatible.length) continue;

    const ctx = { ...contextWindow(prose, mention.start, mention.end), raw: mention.raw };

    // 1. Score contextual alias binding
    const scored = compatible
      .map((m) => ({ m, score: aliasScore(ctx, m) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    let bound: AuthoritativeMetric | undefined;

    if (scored.length > 0) {
      // If any top-scoring alias-matched metric matches the value within tolerance, prefer it (avoids false positives on similar labels)
      const topScore = scored[0].score;
      const nearTop = scored.filter((x) => x.score >= topScore - 18);
      const exactNearTop = nearTop.find((x) => withinTolerance(mention.value, x.m));
      if (exactNearTop) {
        bound = exactNearTop.m;
      } else {
        // Also check if this number cleanly matches ANOTHER compatible metric (e.g. a range endpoint or breakdown figure)
        const anyExact = compatible.find((m) => withinTolerance(mention.value, m));
        // Only treat as exact match if the alias score wasn't strongly binding a completely different metric
        if (anyExact && topScore < 95) {
          bound = anyExact;
        } else if (mention.kind === "money" && !mention.currency) {
          // For bare budget numbers (no currency symbol), prefer primary total among near-top scored metrics
          bound = nearTop.find((x) => x.m.isPrimaryTotal)?.m ?? scored[0].m;
        } else {
          bound = scored[0].m;
        }
      }
    } else {
      // 2. No explicit alias: check exact match against any compatible authoritative metric
      const exact = compatible.find((m) => withinTolerance(mention.value, m));
      if (exact) {
        bound = exact;
      } else if (
        mention.kind === "money" &&
        TOTAL_CONTEXT_RE.test(ctx.before) &&
        !SUB_ITEM_CONTEXT_RE.test(ctx.before.slice(-14))
      ) {
        // 3. Primary total safety net: prose explicitly claims a total in this currency that matches NO authoritative metric
        bound = compatible.find((m) => m.isPrimaryTotal);
      }
    }

    if (!bound) continue;

    checkedCount += 1;
    if (withinTolerance(mention.value, bound)) {
      matchedCount += 1;
      if (mention.kind === "money" || mention.kind === "percent") {
        verifiedMap.set(mention.raw, { text: mention.raw, label: bound.label, kind: mention.kind });
      }
    } else {
      correctedCount += 1;
      const expected = formatMetricValue(bound);
      mismatches.push({ label: bound.label, found: mention.raw, expected });
      replacements.push({ start: mention.start, end: mention.end, replacement: expected });
      if (mention.kind === "money" || mention.kind === "percent") {
        verifiedMap.set(expected, { text: expected, label: bound.label, kind: mention.kind });
      }
    }
  }

  let outText = prose;
  if (correctedCount > 0) {
    if (opts?.fallbackText) {
      outText = opts.fallbackText;
    } else {
      // Apply in-place replacements from right to left so offsets stay valid
      for (const rep of [...replacements].sort((a, b) => b.start - a.start)) {
        outText = `${outText.slice(0, rep.start)}${rep.replacement}${outText.slice(rep.end)}`;
      }
      if (opts?.appendSummaryOnCorrection !== false) {
        const uniqNotes = [...new Map(mismatches.map((mm) => [mm.label, `${mm.label}以引擎核定值 ${mm.expected} 为准`])).values()];
        outText = `${outText}\n\n> **引擎数值一致性校验已自动纠偏**：${uniqNotes.join("；")}。`;
      }
    }
  }

  return {
    text: outText,
    checkedCount,
    matchedCount,
    correctedCount,
    passed: correctedCount === 0,
    mismatches,
    verifiedItems: [...verifiedMap.values()].slice(0, 12),
  };
}

function asNum(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function asStr(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** 从家装 Agent 的确定性工具返回值中提取权威数值指标 */
export function extractMetricsFromAgentTool(toolName: string, data: unknown): AuthoritativeMetric[] {
  if (!data || typeof data !== "object") return [];
  const d = data as Record<string, unknown>;
  const out: AuthoritativeMetric[] = [];
  const currency = asStr(d.currency);

  if (toolName === "get_budget") {
    const marketCode = asStr(d.market);
    const marketObj = marketCode ? findMarket(marketCode) : undefined;
    const cur = currency ?? marketObj?.currency ?? "SGD";
    const totalLocal = asNum(d.totalLocal);
    const lowLocal = asNum(d.lowLocal);
    const highLocal = asNum(d.highLocal);
    const range: [number, number] | undefined =
      lowLocal !== undefined && highLocal !== undefined ? [lowLocal, highLocal] : undefined;
    if (totalLocal !== undefined) {
      out.push({
        label: cur === "CNY" ? "国内工厂直采总价" : "到岸总价",
        value: totalLocal,
        kind: "money",
        currency: cur,
        range,
        isPrimaryTotal: true,
        aliases: ["总价", "到岸价", "到岸总价", "直采总价", "合计", "总计", "预算", "落地价", "总费用", "landed", "total"],
      });
    }
    const totalCny = asNum(d.totalCny);
    if (totalCny !== undefined && cur !== "CNY") {
      out.push({
        label: "总价(人民币)",
        value: totalCny,
        kind: "money",
        currency: "CNY",
        aliases: ["人民币总价", "折合人民币", "总计"],
      });
    }
    const goodsCny = asNum(d.goodsCny);
    if (goodsCny !== undefined) {
      out.push({
        label: "家具出厂价",
        value: goodsCny,
        kind: "money",
        currency: "CNY",
        aliases: ["出厂价", "货值", "ex-factory", "goods"],
      });
    }
    const shippingCny = asNum(d.shippingCny);
    if (shippingCny !== undefined) {
      out.push({
        label: "运费",
        value: shippingCny,
        kind: "money",
        currency: "CNY",
        aliases: ["运费", "海运", "物流", "shipping", "freight"],
      });
    }
    // Extract statutory tax amount (GST / sales tax) in local currency and CNY
    const perCny =
      marketObj?.perCny ??
      (totalLocal !== undefined && totalCny !== undefined && totalCny > 0 ? totalLocal / totalCny : undefined);
    const taxCny = asNum(d.taxCny);
    const explicitTaxLocal =
      asNum(d.taxAmount) ?? asNum(d.gstAmount) ?? asNum(d.taxLocal) ?? asNum(d.gstLocal);
    const taxAmountLocal =
      explicitTaxLocal !== undefined
        ? explicitTaxLocal
        : taxCny !== undefined && taxCny > 0
        ? cur === "CNY"
          ? taxCny
          : perCny !== undefined
          ? Math.round(taxCny * perCny * 100) / 100
          : undefined
        : undefined;
    if (taxAmountLocal !== undefined && taxAmountLocal > 0) {
      out.push({
        label: cur === "SGD" ? "GST 税额" : "消费税额",
        value: taxAmountLocal,
        kind: "money",
        currency: cur,
        aliases: ["gst", "消费税", "税额", "税费", "税金", "tax", "sales tax", "vat"],
      });
    }
    if (taxCny !== undefined && taxCny > 0 && cur !== "CNY") {
      out.push({
        label: "消费税额(人民币)",
        value: taxCny,
        kind: "money",
        currency: "CNY",
        aliases: ["gst", "消费税", "税额", "税费", "tax"],
      });
    }
    // Extract statutory tax rate (e.g. Singapore 9% GST) with strict <= 0.1 tolerance
    const explicitRate =
      asNum(d.gstRatePct) ?? asNum(d.taxRatePct) ?? asNum(d.gstRate) ?? asNum(d.taxRate);
    const statutoryTaxRatePct =
      explicitRate !== undefined
        ? explicitRate > 0 && explicitRate < 1
          ? Math.round(explicitRate * 1000) / 10
          : explicitRate
        : marketObj && marketObj.salesTax > 0
        ? Math.round(marketObj.salesTax * 1000) / 10
        : undefined;
    if (statutoryTaxRatePct !== undefined && statutoryTaxRatePct > 0) {
      out.push({
        label: cur === "SGD" ? "GST 税率" : "消费税率",
        value: statutoryTaxRatePct,
        kind: "percent",
        isStatutoryTaxRate: true,
        toleranceAbs: 0.1,
        aliases: ["gst", "消费税", "税率", "法定税率", "tax", "vat", "sales tax"],
      });
    }
    const retailLow = asNum(d.retailLowLocal);
    const retailHigh = asNum(d.retailHighLocal);
    if (retailLow !== undefined && retailHigh !== undefined) {
      out.push({
        label: "本地零售参考",
        value: Math.round((retailLow + retailHigh) / 2),
        range: [retailLow, retailHigh],
        kind: "money",
        currency: cur,
        aliases: ["本地零售", "卖场", "零售", "retail"],
      });
    }
    const savingLocal = asNum(d.savingLocal);
    if (savingLocal !== undefined && savingLocal > 0) {
      out.push({
        label: "预计节省金额",
        value: savingLocal,
        kind: "money",
        currency: cur,
        aliases: ["节省", "省下", "省约", "save", "saving"],
      });
    }
    const savingPct = asNum(d.savingPct);
    if (savingPct !== undefined && savingPct > 0) {
      out.push({
        label: "节省比例",
        value: savingPct,
        kind: "percent",
        aliases: ["省", "节省", "便宜", "save", "saving", "less"],
      });
    }
    const items = asNum(d.items);
    if (items !== undefined && items > 0) {
      out.push({
        label: "家具件数",
        value: items,
        kind: "count",
        unit: "items",
        aliases: ["家具", "共", "件", "items", "pieces"],
      });
    }
    const cbm = asNum(d.cbm);
    if (cbm !== undefined && cbm > 0) {
      out.push({
        label: "海运体积",
        value: cbm,
        kind: "volume",
        unit: "cbm",
        aliases: ["体积", "拼箱", "整柜", "volume", "cbm"],
      });
    }
    const leadDays = asNum(d.leadDays);
    if (leadDays !== undefined && leadDays > 0) {
      out.push({
        label: "生产周期",
        value: leadDays,
        kind: "days",
        unit: "days",
        aliases: ["生产", "交期", "工期", "lead"],
      });
    }
  } else if (toolName === "add_cabinet" || toolName === "auto_cabinets" || toolName === "get_cabinet_bom") {
    const sheets = asNum(d.total_sheets);
    if (sheets !== undefined) {
      out.push({
        label: "大板张数",
        value: sheets,
        kind: "count",
        unit: "boards",
        aliases: ["大板", "标准板", "板材", "用板", "张", "sheet", "board"],
      });
    }
    const util = asNum(d.utilization_pct);
    if (util !== undefined) {
      out.push({
        label: "套料利用率",
        value: util,
        kind: "percent",
        aliases: ["利用率", "套料", "出材率", "utilization", "yield"],
      });
    }
    const factoryCny = asNum(d.factory_direct_cny);
    if (factoryCny !== undefined) {
      out.push({
        label: "定制柜工厂直采价",
        value: factoryCny,
        kind: "money",
        currency: "CNY",
        isPrimaryTotal: currency === "CNY",
        aliases: ["工厂直采", "出厂价", "定制柜", "factory"],
      });
    }
    const landedLocal = asNum(d.factory_landed_local);
    if (landedLocal !== undefined && currency) {
      out.push({
        label: "定制柜到岸价",
        value: landedLocal,
        kind: "money",
        currency,
        isPrimaryTotal: true,
        aliases: ["定制柜", "到岸", "总价", "landed"],
      });
    }
    const cbm = asNum(d.flat_pack_cbm);
    if (cbm !== undefined) {
      out.push({
        label: "平板包装体积",
        value: cbm,
        kind: "volume",
        unit: "cbm",
        aliases: ["体积", "包装", "cbm"],
      });
    }
  } else if (toolName === "compare_plans") {
    const curTotal = asNum(d.current_total_local);
    const variants = Array.isArray(d.variants) ? (d.variants as Array<Record<string, unknown>>) : [];
    const cur = asStr(variants[0]?.currency) ?? currency ?? "SGD";
    if (curTotal !== undefined) {
      out.push({
        label: "当前方案总价",
        value: curTotal,
        kind: "money",
        currency: cur,
        isPrimaryTotal: true,
        aliases: ["当前方案", "原方案", "current"],
      });
    }
    for (const v of variants) {
      const mode = asStr(v.mode);
      const vTotal = asNum(v.total_local);
      if (mode && vTotal !== undefined) {
        out.push({
          label: mode === "save" ? "省钱版总价" : "升级版总价",
          value: vTotal,
          kind: "money",
          currency: asStr(v.currency) ?? cur,
          aliases: mode === "save" ? ["省钱", "经济", "低配", "budget", "save"] : ["升级", "高配", "品质", "premium"],
        });
      }
    }
  } else if (toolName === "pool_estimate") {
    const cur = currency ?? "SGD";
    const share = asNum(d.my_share_local);
    const solo = asNum(d.solo_local);
    const saving = asNum(d.saving_local);
    if (share !== undefined) {
      out.push({ label: "拼柜分摊运费", value: share, kind: "money", currency: cur, aliases: ["分摊", "拼柜", "团购", "share"] });
    }
    if (solo !== undefined) {
      out.push({ label: "单独发货运费", value: solo, kind: "money", currency: cur, aliases: ["单独", "单户", "solo"] });
    }
    if (saving !== undefined) {
      out.push({ label: "拼柜节省", value: saving, kind: "money", currency: cur, aliases: ["节省", "省下", "saving"] });
    }
  } else if (toolName === "review_reno_quote" || toolName === "review_freight_quote") {
    const cur = currency ?? "SGD";
    const sum = asNum(d.lines_sum);
    const stated = asNum(d.stated_total);
    if (sum !== undefined) {
      out.push({ label: "明细核算合计", value: sum, kind: "money", currency: cur, isPrimaryTotal: true, aliases: ["核算", "明细合计", "实际合计", "sum"] });
    }
    if (stated !== undefined) {
      out.push({ label: "报价单标称总价", value: stated, kind: "money", currency: cur, aliases: ["报价总价", "标称总价", "stated"] });
    }
    const planCbm = asNum(d.plan_cbm);
    const quotedCbm = asNum(d.quoted_cbm);
    if (planCbm !== undefined) {
      out.push({ label: "方案预估体积", value: planCbm, kind: "volume", unit: "cbm", aliases: ["方案体积", "预估体积", "plan"] });
    }
    if (quotedCbm !== undefined) {
      out.push({ label: "货代计费体积", value: quotedCbm, kind: "volume", unit: "cbm", aliases: ["计费体积", "报价体积", "quoted"] });
    }
  } else if (toolName === "match_set") {
    const cur = currency ?? "SGD";
    const localTotal = asNum(d.local_total);
    const landed = asNum(d.landed_total) ?? asNum(d.domestic_total_cny);
    const saving = asNum(d.saving_local);
    const savingPct = asNum(d.saving_pct);
    if (localTotal !== undefined) {
      out.push({ label: "本地总价", value: localTotal, kind: "money", currency: cur, aliases: ["本地总价", "卖场", "local"] });
    }
    if (landed !== undefined) {
      out.push({ label: "工厂直采总价", value: landed, kind: "money", currency: cur, isPrimaryTotal: true, aliases: ["直采", "到岸", "总价", "landed"] });
    }
    if (saving !== undefined) {
      out.push({ label: "整套节省", value: saving, kind: "money", currency: cur, aliases: ["节省", "省下", "saving"] });
    }
    if (savingPct !== undefined) {
      out.push({ label: "节省比例", value: savingPct, kind: "percent", aliases: ["省", "节省", "saving"] });
    }
  } else if (toolName === "estimate_materials") {
    const cur = currency ?? "SGD";
    const grand = Array.isArray(d.grand_total_range) ? d.grand_total_range : null;
    if (grand && typeof grand[0] === "number" && typeof grand[1] === "number") {
      out.push({
        label: "主材总估算",
        value: Math.round((grand[0] + grand[1]) / 2),
        range: [grand[0], grand[1]],
        kind: "money",
        currency: cur,
        isPrimaryTotal: true,
        aliases: ["总计", "总估算", "合计", "grand total"],
      });
    }
  }

  return out;
}

/** 从佛山工厂 AI 副驾的确定性工具结果中提取权威指标 */
export function extractMetricsFromFactoryResult(result: FactoryAiToolResult): AuthoritativeMetric[] {
  const out: AuthoritativeMetric[] = [];

  if (result.tool === "calculate_tiered_quote") {
    const c = result.costBreakdown;
    out.push(
      {
        label: "目标毛利率",
        value: result.targetMarginPct,
        kind: "percent",
        aliases: ["目标毛利", "毛利率", "target margin", "margin"],
      },
      {
        label: "预估大板张数",
        value: result.estimatedSheets,
        kind: "count",
        unit: "boards",
        aliases: ["大板", "板材", "张", "sheet", "board"],
      },
      {
        label: "产品件数",
        value: result.itemCount,
        kind: "count",
        unit: "items",
        aliases: ["件", "数量", "item"],
      },
      {
        label: "单户直接成本",
        value: c.totalDirectCostCny,
        kind: "money",
        currency: "CNY",
        aliases: ["直接成本", "单户成本", "成本合计", "direct cost"],
      },
      {
        label: "板材成本",
        value: c.boardCostCny,
        kind: "money",
        currency: "CNY",
        aliases: ["板材"],
      },
      {
        label: "五金成本",
        value: c.hardwareCostCny,
        kind: "money",
        currency: "CNY",
        aliases: ["五金"],
      },
      {
        label: "封边成本",
        value: c.edgeBandingCny,
        kind: "money",
        currency: "CNY",
        aliases: ["封边"],
      },
      {
        label: "CNC 人工",
        value: c.cncLaborCny,
        kind: "money",
        currency: "CNY",
        aliases: ["人工", "cnc"],
      },
    );
    if (c.exportCrateCny > 0) {
      out.push({ label: "出口木架费", value: c.exportCrateCny, kind: "money", currency: "CNY", aliases: ["木架", "打架"] });
    }
    if (c.domesticPackAndLogisticsCny && c.domesticPackAndLogisticsCny > 0) {
      out.push({
        label: "国内打包与专线物流费",
        value: c.domesticPackAndLogisticsCny,
        kind: "money",
        currency: "CNY",
        aliases: ["打包", "专线物流", "物流"],
      });
    }
    if (c.domesticInstallCny && c.domesticInstallCny > 0) {
      out.push({
        label: "上门复尺安装费",
        value: c.domesticInstallCny,
        kind: "money",
        currency: "CNY",
        aliases: ["安装", "复尺"],
      });
    }

    for (const tier of result.tiers) {
      const hTag = tier.minHouseholds === 1 ? ["1 户", "单户", "1户"] : [`${tier.minHouseholds} 户`, `${tier.minHouseholds}户`];
      out.push(
        {
          label: `${tier.tierLabel}单户价`,
          value: tier.unitBatchCny,
          kind: "money",
          currency: "CNY",
          isPrimaryTotal: tier.minHouseholds === 1,
          aliases: [...hTag, "单户建议价", "单户价", "直采价", "底价"],
        },
        {
          label: `${tier.tierLabel}批次合计`,
          value: tier.totalBatchCny,
          kind: "money",
          currency: "CNY",
          aliases: ["合计", "总计", "总价", ...hTag],
        },
        {
          label: `${tier.tierLabel}预估毛利`,
          value: tier.estimatedGrossProfitPerHomeCny,
          kind: "money",
          currency: "CNY",
          aliases: ["毛利", "利润", ...hTag],
        },
        {
          label: `${tier.tierLabel}毛利率`,
          value: tier.estimatedMarginPct,
          kind: "percent",
          aliases: ["毛利率", "利润率", ...hTag],
        },
      );
    }
  } else if (result.tool === "optimize_batch_nesting") {
    out.push(
      {
        label: "合并前大板数",
        value: result.totalSeparateBoards,
        kind: "count",
        unit: "boards",
        aliases: ["原需", "分开", "合并前", "由"],
      },
      {
        label: "合并后大板数",
        value: result.totalCombinedBoards,
        kind: "count",
        unit: "boards",
        aliases: ["合并后", "降至", "套料后"],
      },
      {
        label: "节省大板张数",
        value: result.totalSavedBoards,
        kind: "count",
        unit: "boards",
        aliases: ["省", "节省", "少用"],
      },
      {
        label: "合单前利用率",
        value: result.avgBeforeUtilPct,
        kind: "percent",
        aliases: ["合单前", "优化前", "原利用率"],
      },
      {
        label: "合单后利用率",
        value: result.avgAfterUtilPct,
        kind: "percent",
        aliases: ["合单后", "优化后", "利用率", "提升至"],
      },
      {
        label: "预计省料金额",
        value: result.estimatedMaterialSavingCny,
        kind: "money",
        currency: "CNY",
        isPrimaryTotal: true,
        aliases: ["省料", "节省", "降本", "saving"],
      },
      {
        label: "合并预估体积",
        value: result.containerPlan.totalVolumeCbm,
        kind: "volume",
        unit: "cbm",
        aliases: ["体积", "合单体积", "cbm"],
      },
    );
    if (result.containerPlan.mode === "domestic_cn") {
      if (result.containerPlan.fill42mTruckPct !== undefined) {
        out.push({ label: "4.2m 厢货装载率", value: result.containerPlan.fill42mTruckPct, kind: "percent", aliases: ["4.2m", "厢货"] });
      }
      if (result.containerPlan.fill68mTruckPct !== undefined) {
        out.push({ label: "6.8m 专车装载率", value: result.containerPlan.fill68mTruckPct, kind: "percent", aliases: ["6.8m", "专车"] });
      }
    } else {
      out.push(
        { label: "20GP 装载率", value: result.containerPlan.fill20GpPct, kind: "percent", aliases: ["20gp", "小柜"] },
        { label: "40HQ 装载率", value: result.containerPlan.fill40HqPct, kind: "percent", aliases: ["40hq", "高柜"] },
      );
    }
    for (const g of result.groups) {
      out.push(
        { label: `${g.materialKey}省板`, value: g.savedBoards, kind: "count", unit: "boards", aliases: ["省", g.materialKey] },
        { label: `${g.materialKey}省料`, value: g.materialSavingCny, kind: "money", currency: "CNY", aliases: ["省料", g.materialKey] },
        { label: `${g.materialKey}利用率`, value: g.afterUtilPct, kind: "percent", aliases: ["利用率", g.materialKey] },
      );
    }
  } else if (result.tool === "audit_overseas_order") {
    out.push({
      label: "建议车间交期",
      value: result.recommendedLeadDays,
      kind: "days",
      unit: "days",
      aliases: ["交期", "工期", "排产", "lead"],
    });
  } else if (result.tool === "draft_bilingual_reply") {
    const days = extractLeadTimeDays(result.bossNoteSanitized);
    if (days !== null) {
      out.push({
        label: "说明工期天数",
        value: days,
        kind: "days",
        unit: "days",
        aliases: ["工期", "交期", "生产周期", "预计", "排产", "days"],
      });
    }
  }

  return out;
}

/**
 * 仅从紧邻「工期 / 交期 / 生产周期 / 预计」语境中提取天数，
 * 避免抓取备忘录里无关的「N天」（例如「前 7 天签单」「连续下雨 2 天」）。
 */
export function extractLeadTimeDays(text: string): number | null {
  const s = (text ?? "").normalize("NFKC");
  const beforeRe = /(?:工期|交期|生产周期|预计)[^，。；;\n]{0,8}?(\d{1,3})\s*(?:个?工作日|天)/;
  const mBefore = s.match(beforeRe);
  if (mBefore) return Number(mBefore[1]);
  const afterRe = /(\d{1,3})\s*(?:个?工作日|天)(?:的)?\s*(?:工期|交期|生产周期)/;
  const mAfter = s.match(afterRe);
  if (mAfter) return Number(mAfter[1]);
  return null;
}
