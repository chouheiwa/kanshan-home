// Shared cross-border landed-cost & Mainland China domestic logistics math
// used by both budget.ts and cabinet/costing.ts so whole-home ledger buckets and
// landed/domestic breakdowns always agree to the cent.
import { isDomesticMarket } from "./markets";
import type { I18n, Market } from "./types";

// 国内段（海外出口）：工厂到广州 / 佛山集货仓的拖车费（按体积，有起步价）+ 出口报关和单证
export const ORIGIN = { perCbmCny: 80, minCny: 400, docsCny: 350 };
// 货运险（海外海运）：按（货值 + 运费）× 110% 投保，费率 0.4%，有最低保费
export const INSURANCE = { rate: 0.004, markup: 1.1, minCny: 100 };
// 整柜可装体积（家具实际装载，留出空隙）
export const CBM20 = 28;
export const CBM40 = 60;
// 标准海运柜型参考容积（Villa 整栋对比：20GP 28 CBM vs 40HQ 68 CBM）
export const CBM20_GP = 28;
export const CBM40_HQ = 68;

// 中国大陆国内物流参数：零担专线起步价 + 上楼入户搬运费；4.2m 厢式专车 (18 CBM) / 6.8m 专车 (38 CBM)
export const DOMESTIC_LTL = { minCny: 350, carryPerCbmCny: 45, carryMinCny: 120 };
export const CBM_TRUCK_42M = 18;
export const CBM_TRUCK_68M = 38;

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 中国大陆国内专线零担运费 + 上楼入户搬运费 */
export function domesticLtlCny(cbm: number, ratePerCbmCny: number): number {
  if (cbm <= 0) return 0;
  const linehaul = Math.max(DOMESTIC_LTL.minCny, cbm * ratePerCbmCny);
  const carry = Math.max(DOMESTIC_LTL.carryMinCny, cbm * DOMESTIC_LTL.carryPerCbmCny);
  return r2(linehaul + carry);
}

/** 中国大陆专车组合：4.2m 厢式专车 (18 CBM) 与 6.8m 专车 (38 CBM) 怎么搭最便宜 */
export function bestDomesticTrucks(cbm: number, truck42Cny: number, truck68Cny: number) {
  let best = {
    c20: Math.max(1, Math.ceil(cbm / CBM_TRUCK_42M)),
    c40: 0,
    cny: Math.max(1, Math.ceil(cbm / CBM_TRUCK_42M)) * truck42Cny,
  };
  for (let c68 = 1; c68 <= Math.ceil(cbm / CBM_TRUCK_68M); c68++) {
    const rest = Math.max(0, cbm - c68 * CBM_TRUCK_68M);
    const c42 = Math.ceil(rest / CBM_TRUCK_42M);
    const cny = c68 * truck68Cny + c42 * truck42Cny;
    if (cny < best.cny) best = { c20: c42, c40: c68, cny };
  }
  return best;
}

/** 整柜组合：20 尺 / 40 尺怎么搭最便宜 */
export function bestContainers(cbm: number, fcl20Cny: number, fcl40Cny: number) {
  let best = {
    c20: Math.max(1, Math.ceil(cbm / CBM20)),
    c40: 0,
    cny: Math.max(1, Math.ceil(cbm / CBM20)) * fcl20Cny,
  };
  for (let c40 = 1; c40 <= Math.ceil(cbm / CBM40); c40++) {
    const rest = Math.max(0, cbm - c40 * CBM40);
    const c20 = Math.ceil(rest / CBM20);
    const cny = c40 * fcl40Cny + c20 * fcl20Cny;
    if (cny < best.cny) best = { c20, c40, cny };
  }
  return best;
}

export type VillaContainerMode = "LCL" | "20GP" | "40HQ" | "MULTI_FCL";

export type VillaContainerRecommendation = {
  totalCbm: number;
  recommendedMode: VillaContainerMode;
  recommendedLabel: string;
  fcl20: number;
  fcl40: number;
  fillPct: number;
  lclCny: number;
  fcl20Cny: number;
  fcl40Cny: number;
  recommendedCny: number;
  savingVsLclCny: number;
  savingVsLclPct: number;
  options: {
    lcl: { shippingCny: number; shippingLocal: number };
    gp20: { count: number; capacityCbm: number; shippingCny: number; shippingLocal: number; fillPct: number };
    hq40: { count: number; capacityCbm: number; shippingCny: number; shippingLocal: number; fillPct: number };
  };
  summary: I18n;
};

/**
 * Automatic multi-story Villa container optimization:
 * compares LCL vs 20GP (28 CBM) vs 40HQ (68 CBM) (plus mixed FCL when > 68 CBM)
 * and surfaces the lowest-cost shipping mode and floor-loading summary.
 */
export function recommendVillaContainer(
  totalCbm: number,
  market: Market,
  opts: { levelCount?: number } = {},
): VillaContainerRecommendation {
  const cbm = Math.max(0, r2(totalCbm));
  const cbmLabel = r1(cbm).toFixed(1);
  const toLocal = (cny: number) => r2(cny * market.perCny);
  const floorTagEn = opts.levelCount && opts.levelCount > 1 ? `${opts.levelCount}-floor villa ` : "Whole-home ";

  // Mainland China domestic logistics: 国内专线零担 vs 4.2m 厢式专车 (18 CBM) vs 6.8m 专车直发 (38 CBM)
  if (isDomesticMarket(market.code)) {
    const lclCny = domesticLtlCny(cbm, market.shipPerCbmCny);
    const t42Count = cbm > 0 ? Math.max(1, Math.ceil(cbm / CBM_TRUCK_42M)) : 1;
    const t42Cap = t42Count * CBM_TRUCK_42M;
    const t42Cny = cbm > 0 ? r2(t42Count * market.fcl20Cny) : 0;
    const t42FillPct = cbm > 0 ? Math.min(100, Math.round((cbm / t42Cap) * 100)) : 0;

    const t68Count = cbm > 0 ? Math.max(1, Math.ceil(cbm / CBM_TRUCK_68M)) : 1;
    const t68Cap = t68Count * CBM_TRUCK_68M;
    const t68Cny = cbm > 0 ? r2(t68Count * market.fcl40Cny) : 0;
    const t68FillPct = cbm > 0 ? Math.min(100, Math.round((cbm / t68Cap) * 100)) : 0;

    const bestTruck = cbm > 0 ? bestDomesticTrucks(cbm, market.fcl20Cny, market.fcl40Cny) : { c20: 1, c40: 0, cny: 0 };
    const bestCap = bestTruck.c40 * CBM_TRUCK_68M + bestTruck.c20 * CBM_TRUCK_42M;

    let recommendedMode: VillaContainerMode = "LCL";
    let recommendedLabel = "国内专线零担";
    let fcl20 = 0;
    let fcl40 = 0;
    let recommendedCny = lclCny;
    let fillPct = t42FillPct;

    if (cbm > 0 && bestTruck.cny < lclCny) {
      fcl20 = bestTruck.c20;
      fcl40 = bestTruck.c40;
      recommendedCny = r2(bestTruck.cny);
      fillPct = Math.min(100, Math.round((cbm / bestCap) * 100));
      if (fcl40 > 0 && fcl20 === 0) {
        recommendedMode = "40HQ";
        recommendedLabel = fcl40 === 1 ? "6.8m 专车直发" : `${fcl40}×6.8m 专车直发`;
      } else if (fcl40 === 0 && fcl20 > 0) {
        recommendedMode = "20GP";
        recommendedLabel = fcl20 === 1 ? "4.2m 厢式专车" : `${fcl20}×4.2m 厢式专车`;
      } else {
        recommendedMode = "MULTI_FCL";
        recommendedLabel = `${fcl40}×6.8m 专车 + ${fcl20}×4.2m 厢式专车`;
      }
    }

    const savingVsLclCny = Math.max(0, r2(lclCny - recommendedCny));
    const savingVsLclPct = lclCny > 0 ? Math.max(0, Math.round(((lclCny - recommendedCny) / lclCny) * 100)) : 0;

    const summary: I18n =
      recommendedMode === "LCL"
        ? {
            en: `${floorTagEn}${cbmLabel} CBM · Domestic LTL dedicated line recommended (${fillPct}% of a 4.2m box truck; add custom cabinets to reach dedicated-truck break-even).`,
            "zh-Hans": `整栋 ${cbmLabel} CBM · 推荐国内专线零担物流入户（约占 4.2m 厢式专车 ${fillPct}%，加配全屋定制柜凑满专车更划算）`,
            "zh-Hant": `整棟 ${cbmLabel} CBM · 推薦國內專線零擔物流入戶（約佔 4.2m 廂式專車 ${fillPct}%，加配全屋訂造櫃湊滿專車更抵）`,
            ja: `建物全体 ${cbmLabel} CBM・中国国内混載便を推奨（4.2mトラック充填率 ${fillPct}%）`,
          }
        : {
            en: `${floorTagEn}${cbmLabel} CBM · Recommend ${recommendedLabel} domestic factory-direct truck (${fillPct}% loaded, saves ~${savingVsLclPct}% vs LTL).`,
            "zh-Hans": `整栋 ${cbmLabel} CBM · 推荐 ${recommendedLabel} 工厂直发入户（装载率 ${fillPct}%），较专线零担省约 ${savingVsLclPct}%`,
            "zh-Hant": `整棟 ${cbmLabel} CBM · 推薦 ${recommendedLabel} 工廠直發入戶（裝載率 ${fillPct}%），較專線零擔省約 ${savingVsLclPct}%`,
            ja: `建物全体 ${cbmLabel} CBM・${recommendedLabel} 工場直送を推奨（混載比 約${savingVsLclPct}%節約）`,
          };

    return {
      totalCbm: cbm,
      recommendedMode,
      recommendedLabel,
      fcl20,
      fcl40,
      fillPct,
      lclCny,
      fcl20Cny: t42Cny,
      fcl40Cny: t68Cny,
      recommendedCny,
      savingVsLclCny,
      savingVsLclPct,
      options: {
        lcl: { shippingCny: lclCny, shippingLocal: toLocal(lclCny) },
        gp20: { count: t42Count, capacityCbm: t42Cap, shippingCny: t42Cny, shippingLocal: toLocal(t42Cny), fillPct: t42FillPct },
        hq40: { count: t68Count, capacityCbm: t68Cap, shippingCny: t68Cny, shippingLocal: toLocal(t68Cny), fillPct: t68FillPct },
      },
      summary,
    };
  }

  const lclCny = cbm > 0 ? r2(Math.max(1, cbm) * market.shipPerCbmCny) : 0;
  const gp20Count = cbm > 0 ? Math.max(1, Math.ceil(cbm / CBM20_GP)) : 1;
  const gp20Cap = gp20Count * CBM20_GP;
  const gp20Cny = cbm > 0 ? r2(gp20Count * market.fcl20Cny) : 0;
  const gp20FillPct = cbm > 0 ? Math.min(100, Math.round((cbm / gp20Cap) * 100)) : 0;

  const hq40Count = cbm > 0 ? Math.max(1, Math.ceil(cbm / CBM40_HQ)) : 1;
  const hq40Cap = hq40Count * CBM40_HQ;
  const hq40Cny = cbm > 0 ? r2(hq40Count * market.fcl40Cny) : 0;
  const hq40FillPct = cbm > 0 ? Math.min(100, Math.round((cbm / hq40Cap) * 100)) : 0;

  // Evaluate best FCL combination using standard 20GP (28 CBM) & 40HQ (68 CBM) capacities
  let bestFcl = { c20: gp20Count, c40: 0, cny: gp20Cny, cap: gp20Cap };
  if (cbm > 0) {
    const max40 = Math.max(1, Math.ceil(cbm / CBM40_HQ));
    for (let c40 = 1; c40 <= max40; c40++) {
      const rest = Math.max(0, cbm - c40 * CBM40_HQ);
      const c20 = Math.ceil(rest / CBM20_GP);
      const cny = r2(c40 * market.fcl40Cny + c20 * market.fcl20Cny);
      const cap = c40 * CBM40_HQ + c20 * CBM20_GP;
      if (cny < bestFcl.cny) {
        bestFcl = { c20, c40, cny, cap };
      }
    }
  }

  let recommendedMode: VillaContainerMode = "LCL";
  let recommendedLabel = "LCL";
  let fcl20 = 0;
  let fcl40 = 0;
  let recommendedCny = lclCny;
  let fillPct = gp20FillPct;

  if (cbm > 0 && bestFcl.cny < lclCny) {
    fcl20 = bestFcl.c20;
    fcl40 = bestFcl.c40;
    recommendedCny = bestFcl.cny;
    fillPct = Math.min(100, Math.round((cbm / bestFcl.cap) * 100));
    if (fcl40 > 0 && fcl20 === 0) {
      recommendedMode = "40HQ";
      recommendedLabel = `${fcl40}×40HQ`;
    } else if (fcl40 === 0 && fcl20 > 0) {
      recommendedMode = "20GP";
      recommendedLabel = `${fcl20}×20GP`;
    } else {
      recommendedMode = "MULTI_FCL";
      recommendedLabel = `${fcl40}×40HQ + ${fcl20}×20GP`;
    }
  }

  const savingVsLclCny = Math.max(0, r2(lclCny - recommendedCny));
  const savingVsLclPct = lclCny > 0 ? Math.max(0, Math.round(((lclCny - recommendedCny) / lclCny) * 100)) : 0;

  const summary: I18n =
    recommendedMode === "LCL"
      ? {
          en: `${floorTagEn}${cbmLabel} CBM · LCL consolidated shipping recommended (${fillPct}% of 20GP; add custom cabinets to reach FCL break-even).`,
          "zh-Hans": `整栋 ${cbmLabel} CBM · 推荐 LCL 佛山拼箱发运（约占 20GP 容积 ${fillPct}%，加配定制柜凑满整柜更划算）`,
          "zh-Hant": `整棟 ${cbmLabel} CBM · 推薦 LCL 佛山拼箱發運（約佔 20GP 容積 ${fillPct}%，加配訂造櫃湊滿整櫃更抵）`,
          ja: `建物全体 ${cbmLabel} CBM・LCL混載便を推奨（20GP充填率 ${fillPct}%、造作収納追加でFCL貸切が割安に）`,
        }
      : {
          en: `${floorTagEn}${cbmLabel} CBM · Recommend ${recommendedLabel} direct Foshan FCL (${fillPct}% loaded, saves ~${savingVsLclPct}% vs LCL).`,
          "zh-Hans": `整栋 ${cbmLabel} CBM · 推荐 ${recommendedLabel} 佛山整柜直发，较散货拼箱省约 ${savingVsLclPct}%`,
          "zh-Hant": `整棟 ${cbmLabel} CBM · 推薦 ${recommendedLabel} 佛山整櫃直發，較散貨拼箱省約 ${savingVsLclPct}%`,
          ja: `建物全体 ${cbmLabel} CBM・${recommendedLabel} 仏山フルコンテナ直送を推奨（LCL混載比 約${savingVsLclPct}%節約）`,
        };

  return {
    totalCbm: cbm,
    recommendedMode,
    recommendedLabel,
    fcl20,
    fcl40,
    fillPct,
    lclCny,
    fcl20Cny: gp20Cny,
    fcl40Cny: hq40Cny,
    recommendedCny,
    savingVsLclCny,
    savingVsLclPct,
    options: {
      lcl: { shippingCny: lclCny, shippingLocal: toLocal(lclCny) },
      gp20: { count: gp20Count, capacityCbm: gp20Cap, shippingCny: gp20Cny, shippingLocal: toLocal(gp20Cny), fillPct: gp20FillPct },
      hq40: { count: hq40Count, capacityCbm: hq40Cap, shippingCny: hq40Cny, shippingLocal: toLocal(hq40Cny), fillPct: hq40FillPct },
    },
    summary,
  };
}

export type CabinetLandedCost = {
  originCny: number;
  shippingCny: number;
  insuranceCny: number;
  dutyCny: number;
  taxCny: number;
  assemblyCny: number;
  totalCny: number;
  totalLocal: number;
};

/**
 * Canonical cross-border landed cost calculation for custom cabinets (identical to computeBudget
 * when placements is empty and no custom factory quotes override cabinet prices).
 */
export function computeCabinetLandedCost(params: {
  goodsCny: number;
  cbm: number;
  itemCount: number;
  market: Market;
}): CabinetLandedCost {
  const { goodsCny, cbm, itemCount, market } = params;
  if (itemCount <= 0 || goodsCny <= 0) {
    return {
      originCny: 0,
      shippingCny: 0,
      insuranceCny: 0,
      dutyCny: 0,
      taxCny: 0,
      assemblyCny: 0,
      totalCny: 0,
      totalLocal: 0,
    };
  }
  if (isDomesticMarket(market.code)) {
    const lclCny = domesticLtlCny(cbm, market.shipPerCbmCny);
    const truck = bestDomesticTrucks(cbm, market.fcl20Cny, market.fcl40Cny);
    const shippingCny = truck.cny < lclCny ? truck.cny : lclCny;
    const assemblyCny = itemCount * market.assemblyCny;
    const totalCny = goodsCny + shippingCny + assemblyCny;
    const totalLocal = totalCny * market.perCny;
    return {
      originCny: 0,
      shippingCny: r2(shippingCny),
      insuranceCny: 0,
      dutyCny: 0,
      taxCny: 0,
      assemblyCny: r2(assemblyCny),
      totalCny: r2(totalCny),
      totalLocal: r2(totalLocal),
    };
  }
  const originCny = Math.max(ORIGIN.minCny, cbm * ORIGIN.perCbmCny) + ORIGIN.docsCny;
  const lclCny = Math.max(1, cbm) * market.shipPerCbmCny;
  const box = bestContainers(cbm, market.fcl20Cny, market.fcl40Cny);
  const shippingCny = box.cny < lclCny ? box.cny : lclCny;
  const insuranceCny = Math.max(INSURANCE.minCny, (goodsCny + shippingCny) * INSURANCE.markup * INSURANCE.rate);
  const extras = originCny + shippingCny + insuranceCny;
  const dutyCny = (goodsCny + extras) * market.dutyFurniture;
  const taxCny = (goodsCny + extras + dutyCny) * market.salesTax;
  const assemblyCny = itemCount * market.assemblyCny;
  const totalCny = goodsCny + extras + dutyCny + taxCny + assemblyCny;
  const totalLocal = totalCny * market.perCny;

  return {
    originCny: r2(originCny),
    shippingCny: r2(shippingCny),
    insuranceCny: r2(insuranceCny),
    dutyCny: r2(dutyCny),
    taxCny: r2(taxCny),
    assemblyCny: r2(assemblyCny),
    totalCny: r2(totalCny),
    totalLocal: r2(totalLocal),
  };
}
