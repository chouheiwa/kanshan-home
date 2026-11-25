// Shared cross-border landed-cost math used by both budget.ts and cabinet/costing.ts
// so whole-home ledger buckets and the cross-border landed breakdown always agree to the cent.
import type { Market } from "./types";

// 国内段：工厂到广州 / 佛山集货仓的拖车费（按体积，有起步价）+ 出口报关和单证
export const ORIGIN = { perCbmCny: 80, minCny: 400, docsCny: 350 };
// 货运险：按（货值 + 运费）× 110% 投保，费率 0.4%，有最低保费
export const INSURANCE = { rate: 0.004, markup: 1.1, minCny: 100 };
// 整柜可装体积（家具实际装载，留出空隙）
export const CBM20 = 28;
export const CBM40 = 60;

const r2 = (n: number) => Math.round(n * 100) / 100;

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
