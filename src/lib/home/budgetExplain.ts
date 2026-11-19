// 到岸预算每一项的算法说明（四语）。数字全部来自 computeBudget 的结果和市场参数，界面上可展开查看。
import { CBM20, CBM40, INSURANCE, ORIGIN } from "./budget";
import type { Budget, Lang, Market } from "./types";

export type BudgetKey = "goods" | "inland" | "freight" | "insurance" | "duty" | "tax" | "assembly" | "lead";
export type BudgetRow = { key: BudgetKey; cny?: number; how: string };

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const cny = (x: number) => `¥${Math.round(x).toLocaleString("en")}`;

export function explainBudget(b: Budget, m: Market, lang: Lang): BudgetRow[] {
  const n = b.lines.length;
  const elec = b.lines.filter((l) => l.electric).length;
  const local = (x: number) => `${m.currency} ${Math.round(x * m.perCny).toLocaleString("en")}`;
  const rate = `1 CNY = ${m.perCny} ${m.currency}`;
  const lcl = `max(1, ${b.cbm}) m³ × ${cny(m.shipPerCbmCny)}/m³ = ${cny(b.lclCny)}`;
  const boxes = [b.fcl40 ? `${b.fcl40} × 40HQ (${cny(m.fcl40Cny)}, ~${CBM40} m³)` : "", b.fcl20 ? `${b.fcl20} × 20GP (${cny(m.fcl20Cny)}, ~${CBM20} m³)` : ""].filter(Boolean).join(" + ");
  const fcl = `${boxes} = ${cny(b.fclCny)}`;
  const fill = Math.round(b.fill * 100);
  const isLcl = b.freightMode === "LCL";
  const origin = `max(${cny(ORIGIN.minCny)}, ${b.cbm} m³ × ${cny(ORIGIN.perCbmCny)}) + ${cny(ORIGIN.docsCny)}`;
  const ins = `max(${cny(INSURANCE.minCny)}, (goods + freight) × ${INSURANCE.markup} × ${pct(INSURANCE.rate)})`;
  const quoted = b.quotedItems;
  const T: Record<Lang, Record<BudgetKey, string>> = {
    en: {
      goods: `${n} items = ${cny(b.goodsCny)}${quoted ? ` (${quoted} at the factory's quoted price, the rest at sample prices)` : " at sample ex-factory prices"}; converted at ${rate}.`,
      inland: `Trucking from the factories to the Guangzhou / Foshan consolidation warehouse plus export customs and documents: ${origin}.`,
      freight: `Shared container (LCL): ${lcl}. Own container: ${fcl}. Using the cheaper: ${isLcl ? "LCL" : "own container"}. ${isLcl ? `You fill ${fill}% of a 20ft container; above ~${b.breakEvenCbm} m³ an own container is cheaper.` : `Container fill: ${fill}%.`}`,
      insurance: `Cargo insurance ${ins} = ${cny(b.insuranceCny)}.`,
      duty: `(goods + shipping + insurance) × duty rate. Furniture ${pct(m.dutyFurniture)}${elec ? `, lighting ${pct(m.dutyLighting)} (${elec} items)` : ""}; costs are shared by item value.`,
      tax: `(goods + shipping + insurance + duty) × ${pct(m.salesTax)} sales tax = ${cny(b.taxCny)} (${local(b.taxCny)}).`,
      assembly: `${b.assemblyItems} flat-packed items × ${local(m.assemblyCny)} for assembly at home.`,
      lead: `Slowest item's production time (${b.leadDays} days) + sea freight and delivery (${b.shipDays} days) + customs (${m.clearDays} days).`,
    },
    "zh-Hans": {
      goods: `${n} 件，合计 ${cny(b.goodsCny)}${quoted ? `（其中 ${quoted} 件按工厂报价，其余按示意出厂价）` : "（示意出厂价）"}；按 ${rate} 换算。`,
      inland: `工厂送到广州 / 佛山集货仓的拖车费，加出口报关和单证：${origin}。`,
      freight: `拼箱：${lcl}。整柜：${fcl}。取较便宜的：${isLcl ? "拼箱" : "整柜"}。${isLcl ? `你的货约占一个 20 尺柜的 ${fill}%；超过约 ${b.breakEvenCbm} m³ 时整柜更划算。` : `整柜装载率 ${fill}%。`}`,
      insurance: `货运险 ${ins.replace("goods + freight", "货值 + 运费")} = ${cny(b.insuranceCny)}。`,
      duty: `（货值 + 运输 + 保险）× 关税率。家具 ${pct(m.dutyFurniture)}${elec ? `，灯具 ${pct(m.dutyLighting)}（${elec} 件）` : ""}；费用按货值比例分摊。`,
      tax: `（货值 + 运输 + 保险 + 关税）× 销售税 ${pct(m.salesTax)} = ${cny(b.taxCny)}（${local(b.taxCny)}）。`,
      assembly: `${b.assemblyItems} 件拆装家具 × 每件 ${local(m.assemblyCny)} 上门安装。`,
      lead: `最慢那件的生产期（${b.leadDays} 天）+ 海运和派送（${b.shipDays} 天）+ 清关（${m.clearDays} 天）。`,
    },
    "zh-Hant": {
      goods: `${n} 件，合計 ${cny(b.goodsCny)}${quoted ? `（其中 ${quoted} 件按工廠報價，其餘按示意出廠價）` : "（示意出廠價）"}；按 ${rate} 換算。`,
      inland: `工廠送去廣州 / 佛山集貨倉嘅拖車費，加出口報關同單證：${origin}。`,
      freight: `拼箱：${lcl}。整櫃：${fcl}。取較平嘅：${isLcl ? "拼箱" : "整櫃"}。${isLcl ? `你啲貨大約佔一個 20 尺櫃嘅 ${fill}%；超過約 ${b.breakEvenCbm} m³ 用整櫃會抵啲。` : `整櫃裝載率 ${fill}%。`}`,
      insurance: `貨運保險 ${ins.replace("goods + freight", "貨值 + 運費")} = ${cny(b.insuranceCny)}。`,
      duty: `（貨值 + 運輸 + 保險）× 關稅率。傢俬 ${pct(m.dutyFurniture)}${elec ? `，燈具 ${pct(m.dutyLighting)}（${elec} 件）` : ""}；費用按貨值比例分攤。`,
      tax: `（貨值 + 運輸 + 保險 + 關稅）× 銷售稅 ${pct(m.salesTax)} = ${cny(b.taxCny)}（${local(b.taxCny)}）。`,
      assembly: `${b.assemblyItems} 件拆裝傢俬 × 每件 ${local(m.assemblyCny)} 上門安裝。`,
      lead: `最慢嗰件嘅生產期（${b.leadDays} 日）+ 海運同派送（${b.shipDays} 日）+ 清關（${m.clearDays} 日）。`,
    },
    ja: {
      goods: `${n} 点、合計 ${cny(b.goodsCny)}${quoted ? `（うち ${quoted} 点は工場見積、残りはサンプル価格）` : "（サンプルの工場出荷価格）"}。${rate} で換算。`,
      inland: `工場から広州・仏山の混載倉庫までの陸送と輸出通関・書類：${origin}。`,
      freight: `混載（LCL）：${lcl}。貸切コンテナ：${fcl}。安い方を採用：${isLcl ? "混載" : "貸切"}。${isLcl ? `20ft コンテナの約 ${fill}% を使用。約 ${b.breakEvenCbm} m³ を超えると貸切の方が割安です。` : `積載率 ${fill}%。`}`,
      insurance: `貨物保険 ${ins.replace("goods + freight", "商品＋送料")} = ${cny(b.insuranceCny)}。`,
      duty: `（商品＋輸送＋保険）× 関税率。家具 ${pct(m.dutyFurniture)}${elec ? `、照明 ${pct(m.dutyLighting)}（${elec} 点）` : ""}。費用は商品価格で按分。`,
      tax: `（商品＋輸送＋保険＋関税）× 消費税等 ${pct(m.salesTax)} = ${cny(b.taxCny)}（${local(b.taxCny)}）。`,
      assembly: `分解梱包の家具 ${b.assemblyItems} 点 × ${local(m.assemblyCny)} の組立費。`,
      lead: `最も時間のかかる商品の生産期間（${b.leadDays} 日）＋海上輸送・配送（${b.shipDays} 日）＋通関（${m.clearDays} 日）。`,
    },
  };
  const t = T[lang];
  const rows: BudgetRow[] = [
    { key: "goods", cny: b.goodsCny, how: t.goods },
    { key: "inland", cny: b.originCny, how: t.inland },
    { key: "freight", cny: b.shippingCny, how: t.freight },
    { key: "insurance", cny: b.insuranceCny, how: t.insurance },
    { key: "duty", cny: b.dutyCny, how: t.duty },
    { key: "tax", cny: b.taxCny, how: t.tax },
    { key: "assembly", cny: b.assemblyCny, how: t.assembly },
    { key: "lead", how: t.lead },
  ];
  return rows.filter((r) => r.key === "lead" || r.key === "goods" || (r.cny ?? 0) > 0);
}

/** 区间、本地零售对比的说明 */
export function explainRange(b: Budget, m: Market, lang: Lang): { range: string; retail: string } {
  const f = (x: number) => `${m.currency} ${Math.round(x).toLocaleString("en")}`;
  const conf = { sample: 0, partial: 1, quoted: 2 }[b.confidence];
  const R: Record<Lang, { range: string; retail: string }> = {
    en: {
      range: `${f(b.lowLocal)}–${f(b.highLocal)}: factory prices −5%/+10% (${["sample prices", "partly quoted", "all quoted, no price spread"][conf]}), freight −20%/+30%, exchange rate ±3%.`,
      retail: `Similar pieces from local mid-range retailers: about ${f(b.retailLowLocal)}–${f(b.retailHighLocal)} (sample mark-up ×${m.retail[0]}–${m.retail[1]} on ex-factory price, tax included).`,
    },
    "zh-Hans": {
      range: `${f(b.lowLocal)}–${f(b.highLocal)}：出厂价 −5%/+10%（${["示意价", "部分已报价", "全部已报价，不再浮动"][conf]}），运价 −20%/+30%，汇率 ±3%。`,
      retail: `本地中端零售同类商品约 ${f(b.retailLowLocal)}–${f(b.retailHighLocal)}（示意：出厂价 × ${m.retail[0]}–${m.retail[1]} 倍，含税）。`,
    },
    "zh-Hant": {
      range: `${f(b.lowLocal)}–${f(b.highLocal)}：出廠價 −5%/+10%（${["示意價", "部分已報價", "全部已報價，唔再浮動"][conf]}），運費 −20%/+30%，匯率 ±3%。`,
      retail: `本地中價零售同類貨品約 ${f(b.retailLowLocal)}–${f(b.retailHighLocal)}（示意：出廠價 × ${m.retail[0]}–${m.retail[1]} 倍，連稅）。`,
    },
    ja: {
      range: `${f(b.lowLocal)}〜${f(b.highLocal)}：工場価格 −5%/+10%（${["サンプル価格", "一部見積済み", "すべて見積済みで変動なし"][conf]}）、運賃 −20%/+30%、為替 ±3%。`,
      retail: `現地の中価格帯で同等品を買うと約 ${f(b.retailLowLocal)}〜${f(b.retailHighLocal)}（サンプル：工場価格 × ${m.retail[0]}〜${m.retail[1]} 倍、税込）。`,
    },
  };
  return R[lang];
}
