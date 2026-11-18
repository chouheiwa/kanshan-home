// 到岸预算每一项的算法说明（三语）。数字全部来自 computeBudget 的结果和市场参数，界面上可展开查看。
import type { Budget, Lang, Market } from "./types";

export type BudgetRow = { key: "goods" | "freight" | "duty" | "tax" | "lead"; cny?: number; how: string };

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const cny = (x: number) => `¥${Math.round(x).toLocaleString("en")}`;

export function explainBudget(b: Budget, m: Market, lang: Lang): BudgetRow[] {
  const n = b.lines.length;
  const elec = b.lines.filter((l) => l.electric).length;
  const local = (x: number) => `${m.currency} ${Math.round(x * m.perCny).toLocaleString("en")}`;
  const rate = `1 CNY = ${m.perCny} ${m.currency}`;
  const lcl = `max(1, ${b.cbm}) m³ × ${cny(m.shipPerCbmCny)}/m³ = ${cny(b.lclCny)}`;
  const fcl = `${b.containers} × ${cny(m.fcl20Cny)} = ${cny(b.fclCny)}`;
  const chosenLcl = b.freightMode === "LCL";
  const T = {
    en: {
      goods: `${n} items, sum of ex-factory prices = ${cny(b.goodsCny)}; converted at ${rate}.`,
      freight: `Shared container (LCL): ${lcl}. Own 20ft container: ${fcl}. Using the cheaper one: ${chosenLcl ? "LCL" : "20ft"}.`,
      duty: `(goods + freight) × duty rate. Furniture ${pct(m.dutyFurniture)}${elec ? `, lighting ${pct(m.dutyLighting)} (${elec} items)` : ""}; freight is shared by item value.`,
      tax: `(goods + freight + duty) × ${pct(m.salesTax)} sales tax = ${cny(b.taxCny)} (${local(b.taxCny)}).`,
      lead: `Slowest item's production time (${b.leadDays} days) + sea freight and delivery (${b.shipDays} days).`,
    },
    "zh-Hant": {
      goods: `${n} 件，出廠價合計 ${cny(b.goodsCny)}；按 ${rate} 換算。`,
      freight: `拼箱：${lcl}。20 尺整櫃：${fcl}。取較便宜嘅：${chosenLcl ? "拼箱" : "整櫃"}。`,
      duty: `（貨值 + 運費）× 關稅率。傢俬 ${pct(m.dutyFurniture)}${elec ? `，燈具 ${pct(m.dutyLighting)}（${elec} 件）` : ""}；運費按貨值比例分攤。`,
      tax: `（貨值 + 運費 + 關稅）× 銷售稅 ${pct(m.salesTax)} = ${cny(b.taxCny)}（${local(b.taxCny)}）。`,
      lead: `最慢嗰件嘅生產期（${b.leadDays} 日）+ 海運同派送（${b.shipDays} 日）。`,
    },
    ja: {
      goods: `${n} 点の工場出荷価格の合計 ${cny(b.goodsCny)}。${rate} で換算。`,
      freight: `混載（LCL）：${lcl}。20ftコンテナ：${fcl}。安い方を採用：${chosenLcl ? "混載" : "20ft"}。`,
      duty: `（商品＋送料）× 関税率。家具 ${pct(m.dutyFurniture)}${elec ? `、照明 ${pct(m.dutyLighting)}（${elec} 点）` : ""}。送料は商品価格で按分。`,
      tax: `（商品＋送料＋関税）× 消費税等 ${pct(m.salesTax)} = ${cny(b.taxCny)}（${local(b.taxCny)}）。`,
      lead: `最も時間のかかる商品の生産期間（${b.leadDays} 日）＋海上輸送・配送（${b.shipDays} 日）。`,
    },
  }[lang];
  return [
    { key: "goods", cny: b.goodsCny, how: T.goods },
    { key: "freight", cny: b.shippingCny, how: T.freight },
    { key: "duty", cny: b.dutyCny, how: T.duty },
    { key: "tax", cny: b.taxCny, how: T.tax },
    { key: "lead", how: T.lead },
  ];
}
