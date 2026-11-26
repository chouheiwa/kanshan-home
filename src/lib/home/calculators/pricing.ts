// Stage 2: 7-market (+ CN) indoor renovation material & labor sample rate tables and unit formatters.
// Rates are sample local-market ranges (material + standard install) for homeowner budgeting clarity.
import { findMarket } from "../markets";
import { FT2_PER_M2, FT_PER_M_EXACT } from "./unitHelpers";
import type { Units } from "../types";

export type MarketRates = {
  market: string;
  currency: string;
  salesTax: number;
  /** Cost index multiplier relative to base CNY rates converted via perCny */
  laborFactor: number;
  perCny: number;
};

/**
 * Sample regional labor/installation multipliers relative to mainland China (CN = 1.0)
 * so material+labor ranges reflect realistic local market levels in each of the 7 markets + CN.
 */
const LABOR_FACTOR: Record<string, number> = {
  CN: 1.0,
  MY: 1.15,
  SG: 2.35,
  HK: 2.55,
  MO: 2.35,
  JP: 2.6,
  AE: 1.9,
  AU: 3.1,
  US: 3.3,
};

export function resolveMarketRates(marketCode = "SG"): MarketRates {
  const code = marketCode.toUpperCase();
  if (code === "CN") {
    return { market: "CN", currency: "CNY", salesTax: 0, laborFactor: 1.0, perCny: 1 };
  }
  const m = findMarket(code) ?? findMarket("SG")!;
  return {
    market: m.code,
    currency: m.currency,
    salesTax: m.salesTax,
    laborFactor: LABOR_FACTOR[m.code] ?? 2.0,
    perCny: m.perCny,
  };
}

/** Convert a base CNY unit range [lowCny, highCny] (split material% + labor%) into local currency. */
export function localRange(
  rates: MarketRates,
  baseCny: [number, number],
  laborShare = 0.45,
): [number, number] {
  const matShare = 1 - laborShare;
  const mult = rates.perCny * (matShare * (1 + (rates.laborFactor - 1) * 0.25) + laborShare * rates.laborFactor);
  const round = (v: number) => {
    const x = v * mult;
    if (x >= 100) return Math.round(x);
    if (x >= 10) return Math.round(x * 2) / 2;
    return Math.round(x * 10) / 10;
  };
  return [round(baseCny[0]), round(baseCny[1])];
}

export const GAL_PER_L = 0.264172;

export function fmtQtyUnit(qty: number, metricUnit: string, units: Units): string {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  if (units === "metric") return `${r1(qty)} ${metricUnit}`;
  switch (metricUnit) {
    case "m²":
      return `${Math.round(qty * FT2_PER_M2).toLocaleString("en")} sq ft`;
    case "m":
      return `${r1(qty * FT_PER_M_EXACT)} ft`;
    case "L":
      return `${r1(qty * GAL_PER_L)} gal`;
    case "kg":
      return `${r1(qty * 2.20462)} lb`;
    case "m³":
      return `${r1(qty * 35.3147)} ft³`;
    default:
      return `${r1(qty)} ${metricUnit}`;
  }
}

export function moneyStr(currency: string, v: number): string {
  return `${currency} ${Math.round(v).toLocaleString("en")}`;
}
