// 同项目拼柜：同一个楼盘 / BTO 项目、同一目的地的几户把货拼进同一批整柜，按体积分摊运费。
// 纯计算；邻居名单由接口从房屋数据里找（同项目名、同目的地）。
import { bestContainers, CBM20, CBM40 } from "./budget";
import { findMarket } from "./markets";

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
};

export const projectKey = (s?: string) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** 一批货的海运费：拼箱和整柜组合取便宜的 */
export function freightFor(cbm: number, marketCode: string) {
  const m = findMarket(marketCode)!;
  const lcl = cbm > 0 ? Math.max(1, cbm) * m.shipPerCbmCny : 0;
  const box = bestContainers(cbm, m.fcl20Cny, m.fcl40Cny);
  return box.cny < lcl
    ? { mode: "FCL" as const, cny: box.cny, fcl20: box.c20, fcl40: box.c40, fill: Math.min(1, cbm / (box.c20 * CBM20 + box.c40 * CBM40)) }
    : { mode: "LCL" as const, cny: lcl, fcl20: 0, fcl40: 0, fill: Math.min(1, cbm / CBM20) };
}

export function poolEstimate(project: string, marketCode: string, myCbm: number, neighbours: number[], assume = 3): PoolEstimate {
  const hypothetical = neighbours.length === 0;
  const others = hypothetical ? Array.from({ length: Math.max(1, assume - 1) }, () => myCbm) : neighbours;
  const cbm = r2(myCbm + others.reduce((s, x) => s + x, 0));
  const group = freightFor(cbm, marketCode);
  const solo = freightFor(myCbm, marketCode);
  const myShareCny = cbm > 0 ? (group.cny * myCbm) / cbm : 0;
  return {
    project,
    households: others.length + 1,
    hypothetical,
    cbm,
    mode: group.mode,
    fcl20: group.fcl20,
    fcl40: group.fcl40,
    fill: r2(group.fill),
    groupCny: r2(group.cny),
    myShareCny: r2(myShareCny),
    mySoloCny: r2(solo.cny),
    savingCny: r2(solo.cny - myShareCny),
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
