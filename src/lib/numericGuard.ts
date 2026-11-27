// 确定性数值一致性护栏（P0-6："AI 只能决策，不能算账"）
// 纯 TypeScript 零外部依赖：从 LLM 生成的自然语言回复中提取金额、百分比、板数/件数/房间数、体积与工期天数，
// 与确定性引擎（预算、报价、套料、水电、工厂算料）的权威结果逐项比对；
// 发现超出容差的冲突时自动纠偏或回退到确定性模板，并输出可审计的核验元数据。

import type { FactoryAiToolResult } from "./factoryAi";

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
  /** 绝对容差（计数/天数默认 1） */
  toleranceAbs?: number;
  /** 是否为该币种的主总价指标（用于捕获未写明具体明细但标称总价/合计的幻觉） */
  isPrimaryTotal?: boolean;
};

export type NumericMismatch = {
  label: string;
  found: string;
  expected: string;
};

export type NumericGuardResult = {
  text: string;
  checkedCount: number;
  matchedCount: number;
  correctedCount: number;
  passed: boolean;
  mismatches: NumericMismatch[];
};

export type NumericGuardSummary = {
  checkedCount: number;
  matchedCount: number;
  correctedCount: number;
  passed: boolean;
  mismatches?: NumericMismatch[];
};

export const NUMERIC_GUARD_TRACE_NAME = "numeric_guard";

export function encodeNumericGuardTrace(res: NumericGuardSummary): string {
  return JSON.stringify({
    checkedCount: res.checkedCount,
    matchedCount: res.matchedCount,
    correctedCount: res.correctedCount,
    passed: res.passed,
    ...(res.mismatches?.length ? { mismatches: res.mismatches.slice(0, 5) } : {}),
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

function parseNum(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

function normalizeCurrency(token: string, defaultDollarCurrency?: string): string {
  const upper = token.trim().toUpperCase();
  if (CURRENCY_ALIASES[token.trim()]) return CURRENCY_ALIASES[token.trim()];
  if (CURRENCY_ALIASES[upper]) return CURRENCY_ALIASES[upper];
  if (token.trim() === "$") return defaultDollarCurrency ?? "USD";
  return upper;
}

function isInsideUrlOrDate(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 32), start);
  if (/https?:\/\/\S*$/i.test(before)) return true;
  const around = text.slice(Math.max(0, start - 6), Math.min(text.length, end + 6));
  if (/\d{4}-\d{1,2}-\d{1,2}/.test(around)) return true;
  // Dimensions like 1220×2440 or 152x190
  if (/\d\s*[×xX*]\s*\d/.test(around)) return true;
  return false;
}

function extractMentions(prose: string, defaultDollarCurrency?: string): Mention[] {
  const mentions: Mention[] = [];
  const occupied: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => occupied.some(([a, b]) => s < b && e > a);

  const push = (m: Mention) => {
    if (!Number.isFinite(m.value)) return;
    if (isInsideUrlOrDate(prose, m.start, m.end)) return;
    if (overlaps(m.start, m.end)) return;
    occupied.push([m.start, m.end]);
    mentions.push(m);
  };

  // 1) Prefix-currency money: S$12,340 / SGD 12,340 / ¥31,800 / RMB 28,500 / $8,900 / 约 ¥3.18万
  const moneyPrefixRe =
    /(S\$|SG\$|US\$|HK\$|A\$|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED|CAD|GBP|RM|¥|￥|\$)\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(万)?/gi;
  for (const match of prose.matchAll(moneyPrefixRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    // Avoid matching "$ref" or currency code attached inside another word
    if (start > 0 && /[A-Za-z]/.test(prose[start - 1]) && /^[A-Za-z]/.test(raw)) continue;
    const base = parseNum(match[2]);
    const value = match[3] === "万" ? base * 10_000 : base;
    const currency = normalizeCurrency(match[1], defaultDollarCurrency);
    push({ raw, start, end: start + raw.length, value, kind: "money", currency });
  }

  // 2) Suffix-currency money: 3.18万元 / 31,800元 / 8,900新币 / 12,500 SGD
  const moneySuffixRe =
    /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(万)?\s*(元|人民币|新币|新加坡元|坡币|港元|港币|日元|美元|马币|澳元|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED)(?![A-Za-z])/gi;
  for (const match of prose.matchAll(moneySuffixRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    const base = parseNum(match[1]);
    const value = match[2] === "万" ? base * 10_000 : base;
    const currency = normalizeCurrency(match[3], defaultDollarCurrency);
    push({ raw, start, end: start + raw.length, value, kind: "money", currency });
  }

  // 3) Percentages: 89.4% / 25% / 9%
  const pctRe = /(\d+(?:\.\d+)?)\s*%/g;
  for (const match of prose.matchAll(pctRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "percent", unit: "%" });
  }

  // 4) Volume (CBM / m³)
  const volRe = /(\d+(?:\.\d+)?)\s*(CBM|m³|m3|立方米)(?![A-Za-z])/gi;
  for (const match of prose.matchAll(volRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "volume", unit: "cbm" });
  }

  // 5) Board / sheet counts
  const boardRe = /(\d+)\s*(张(?:大板|标准板|ENF\s*大板|板材|板)?|\s*(?:sheets?|boards?))(?![A-Za-z])/gi;
  for (const match of prose.matchAll(boardRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "count", unit: "boards" });
  }

  // 6) Furniture item counts
  const itemRe = /(\d+)\s*(件(?:家具|单品|定制)?|\s*(?:items?|pieces?))(?![A-Za-z])/gi;
  for (const match of prose.matchAll(itemRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "count", unit: "items" });
  }

  // 7) Room counts
  const roomRe = /(\d+)\s*(个?房间|间房|\s*rooms?)(?![A-Za-z])/gi;
  for (const match of prose.matchAll(roomRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "count", unit: "rooms" });
  }

  // 8) Days (lead time)
  const daysRe = /(\d+)\s*(天|个?工作日|\s*days?)(?![A-Za-z])/gi;
  for (const match of prose.matchAll(daysRe)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (start > 0 && /[\d.]/.test(prose[start - 1])) continue;
    push({ raw, start, end: start + raw.length, value: parseNum(match[1]), kind: "days", unit: "days" });
  }

  return mentions.sort((a, b) => a.start - b.start);
}

function withinTolerance(found: number, metric: AuthoritativeMetric): boolean {
  if (metric.range) {
    const [lo, hi] = metric.range;
    const tolLo = Math.max(1, Math.abs(lo) * (metric.tolerancePct ?? 0.01));
    const tolHi = Math.max(1, Math.abs(hi) * (metric.tolerancePct ?? 0.01));
    if (found >= lo - tolLo && found <= hi + tolHi) return true;
  }
  const diff = Math.abs(found - metric.value);
  if (metric.kind === "count" || metric.kind === "days") {
    const absTol = metric.toleranceAbs ?? 1;
    return diff <= absTol;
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

const TOTAL_CONTEXT_RE = /总价|合计|总计|共需|总预算|到岸价|到岸总价|直采总价|总费用|单户建议价|grand\s*total|landed\s*(?:cost|total)|total\s*(?:cost|budget|price)/i;
const SUB_ITEM_CONTEXT_RE = /单价|每件|每户|定金|押金|运费|海运|清关|税|GST|安装费|木架|打包|省下|节省|差价|零售|原价|成本|毛利|利润|save|saving|retail|freight|tax|duty|deposit|cost|profit/i;

/**
 * 确定性数值一致性核验与护栏：
 * 将 LLM 回复文本与确定性工具返回的权威指标交叉核对。
 * - 若所有可绑定指标均在容差内（金额/百分比 ≤1%，计数/天数 ≤1），直接放行；
 * - 若发现明显幻觉或篡改（例如总价、毛利率、大板张数、利用率与引擎不符），记录偏差并自动纠偏（或回退到 fallbackText）。
 */
export function verifyAndGuardProseNumbers(
  prose: string,
  authoritativeMetrics: readonly AuthoritativeMetric[],
  opts?: { fallbackText?: string; appendSummaryOnCorrection?: boolean },
): NumericGuardResult {
  if (!prose || !authoritativeMetrics.length) {
    return { text: prose, checkedCount: 0, matchedCount: 0, correctedCount: 0, passed: true, mismatches: [] };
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
    } else {
      correctedCount += 1;
      const expected = formatMetricValue(bound);
      mismatches.push({ label: bound.label, found: mention.raw, expected });
      replacements.push({ start: mention.start, end: mention.end, replacement: expected });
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
    const cur = currency ?? "SGD";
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
        aliases: ["总价", "到岸价", "到岸总价", "直采总价", "合计", "总计", "预算", "landed", "total"],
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
    const m = result.bossNoteSanitized.match(/(\d+)\s*天/);
    if (m) {
      out.push({
        label: "说明工期天数",
        value: Number(m[1]),
        kind: "days",
        unit: "days",
        aliases: ["天", "工期", "交期", "days"],
      });
    }
  }

  return out;
}
