// 同项目拼柜（海外）/ 同小区同城工厂团购拼车（中国大陆 CN）：
// 同一楼盘/同城的几户合订拼满整柜或 6.8m 专车，按体积分摊运费并叠加工厂批量团购折扣。
// 纯计算；邻居名单由接口从房屋数据里找（同项目名、同目的地）。
import {
  bestContainers,
  bestDomesticTrucks,
  CBM20,
  CBM40,
  CBM_TRUCK_42M,
  CBM_TRUCK_68M,
  domesticLtlCny,
} from "./budget";
import { findMarket, isDomesticMarket } from "./markets";
import type { I18n } from "./types";

export type PoolEstimate = {
  project: string;
  households: number; // 含自己
  hypothetical: boolean; // true = 还没有真实邻居，按 N 户同等体积估算
  cbm: number; // 合计体积
  mode: "LCL" | "FCL";
  fcl20: number;
  fcl40: number;
  fill: number;
  groupCny: number; // 整批运费
  myShareCny: number; // 按体积分摊给自己的部分
  mySoloCny: number; // 自己单独运的运费
  savingCny: number;
  /** 中国大陆国内团购拼车元信息（海外市场省略或为 false，保持完全兼容） */
  domestic?: boolean;
  batchDiscountPct?: number; // 国内多户工厂团购阶梯参考折扣（%）
  label?: I18n;
  vehicleLabel?: I18n;
  summary?: I18n;
};

export const projectKey = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** 一批货的运费：国内按专线零担 vs 4.2m/6.8m 专车取便宜，海外按拼箱 vs 20GP/40HQ 整柜取便宜 */
export function freightFor(cbm: number, marketCode: string) {
  const m = findMarket(marketCode)!;
  if (isDomesticMarket(marketCode)) {
    const lcl = domesticLtlCny(cbm, m.shipPerCbmCny);
    const truck = bestDomesticTrucks(cbm, m.fcl20Cny, m.fcl40Cny);
    return truck.cny < lcl
      ? {
          mode: "FCL" as const,
          cny: truck.cny,
          fcl20: truck.c20,
          fcl40: truck.c40,
          fill: Math.min(1, cbm / (truck.c20 * CBM_TRUCK_42M + truck.c40 * CBM_TRUCK_68M)),
        }
      : { mode: "LCL" as const, cny: lcl, fcl20: 0, fcl40: 0, fill: Math.min(1, cbm / CBM_TRUCK_42M) };
  }
  const lcl = cbm > 0 ? Math.max(1, cbm) * m.shipPerCbmCny : 0;
  const box = bestContainers(cbm, m.fcl20Cny, m.fcl40Cny);
  return box.cny < lcl
    ? { mode: "FCL" as const, cny: box.cny, fcl20: box.c20, fcl40: box.c40, fill: Math.min(1, cbm / (box.c20 * CBM20 + box.c40 * CBM40)) }
    : { mode: "LCL" as const, cny: lcl, fcl20: 0, fcl40: 0, fill: Math.min(1, cbm / CBM20) };
}

export function poolEstimate(project: string, marketCode: string, myCbm: number, neighbours: number[], assume = 3): PoolEstimate {
  const hypothetical = neighbours.length === 0;
  const others = hypothetical ? Array.from({ length: Math.max(1, assume - 1) }, () => myCbm) : neighbours;
  const households = others.length + 1;
  const cbm = r2(myCbm + others.reduce((s, x) => s + x, 0));
  const group = freightFor(cbm, marketCode);
  const solo = freightFor(myCbm, marketCode);
  const myShareCny = cbm > 0 ? (group.cny * myCbm) / cbm : 0;
  const savingCny = r2(solo.cny - myShareCny);
  const domestic = isDomesticMarket(marketCode);

  if (!domestic) {
    return {
      project,
      households,
      hypothetical,
      cbm,
      mode: group.mode,
      fcl20: group.fcl20,
      fcl40: group.fcl40,
      fill: r2(group.fill),
      groupCny: r2(group.cny),
      myShareCny: r2(myShareCny),
      mySoloCny: r2(solo.cny),
      savingCny,
    };
  }

  const batchDiscountPct = households >= 5 ? 8 : households >= 3 ? 5 : 3;
  const vehicleZh =
    group.mode === "LCL"
      ? "国内专线零担"
      : group.fcl40 > 0 && group.fcl20 === 0
        ? `${group.fcl40}×6.8m 干线专车`
        : group.fcl40 === 0
          ? `${group.fcl20}×4.2m 厢式专车`
          : `${group.fcl40}×6.8m 专车 + ${group.fcl20}×4.2m 厢式车`;
  const vehicleEn =
    group.mode === "LCL"
      ? "Domestic LTL Line"
      : group.fcl40 > 0 && group.fcl20 === 0
        ? `${group.fcl40}×6.8m Trunk Truck`
        : group.fcl40 === 0
          ? `${group.fcl20}×4.2m Box Truck`
          : `${group.fcl40}×6.8m + ${group.fcl20}×4.2m Trucks`;

  return {
    project,
    households,
    hypothetical,
    cbm,
    mode: group.mode,
    fcl20: group.fcl20,
    fcl40: group.fcl40,
    fill: r2(group.fill),
    groupCny: r2(group.cny),
    myShareCny: r2(myShareCny),
    mySoloCny: r2(solo.cny),
    savingCny,
    domestic: true,
    batchDiscountPct,
    label: {
      en: "Neighborhood / Same-City Factory Group-Buy Truck",
      "zh-Hans": "同小区/同城工厂团购拼车",
      "zh-Hant": "同屋苑/同城工廠團購拼車",
      ja: "同一マンション・同市 工場共同購入チャーター便",
    },
    vehicleLabel: {
      en: vehicleEn,
      "zh-Hans": vehicleZh,
      "zh-Hant": vehicleZh,
      ja: vehicleEn,
    },
    summary: {
      en: `Same-community group buy (${households} homes, ${cbm} m³): share ${vehicleEn} to save ¥${Math.round(Math.max(0, savingCny)).toLocaleString("en")} on domestic freight plus ~${batchDiscountPct}% illustrative factory batch discount.`,
      "zh-Hans": `同小区/同城工厂团购拼车（${households} 户共 ${cbm} m³）：合拼 ${vehicleZh}，单户运费省约 ¥${Math.round(Math.max(0, savingCny)).toLocaleString("en")}，并可向源头工厂争取约 ${batchDiscountPct}% 批量团购折扣。`,
      "zh-Hant": `同屋苑/同城工廠團購拼車（${households} 戶共 ${cbm} m³）：合拼 ${vehicleZh}，單戶運費慳約 ¥${Math.round(Math.max(0, savingCny)).toLocaleString("en")}，並可爭取約 ${batchDiscountPct}% 工廠批量團購折扣。`,
      ja: `同一物件共同購入（${households}戸・${cbm} m³）：${vehicleEn} シェアで送料約 ¥${Math.round(Math.max(0, savingCny)).toLocaleString("en")} 節約＋工場まとめ割 約${batchDiscountPct}%目安。`,
    },
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
