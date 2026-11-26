// 到岸/国内直采预算每一项的算法说明（四语）。数字全部来自 computeBudget 的结果和市场参数，界面上可展开查看。
import { CBM20, CBM40, CBM_TRUCK_42M, CBM_TRUCK_68M, DOMESTIC_LTL, INSURANCE, ORIGIN } from "./budget";
import { isDomesticMarket } from "./markets";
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
  const fill = Math.round(b.fill * 100);
  const isLcl = b.freightMode === "LCL";
  const quoted = b.quotedItems;

  if (isDomesticMarket(m.code)) {
    const ltlFormula = `max(${cny(DOMESTIC_LTL.minCny)}, ${b.cbm} m³ × ${cny(m.shipPerCbmCny)}/m³) + 上楼入户搬运 = ${cny(b.lclCny)}`;
    const trucks = [
      b.fcl40 ? `${b.fcl40} × 6.8m 专车（${cny(m.fcl40Cny)}，约 ${CBM_TRUCK_68M} m³）` : "",
      b.fcl20 ? `${b.fcl20} × 4.2m 厢式专车（${cny(m.fcl20Cny)}，约 ${CBM_TRUCK_42M} m³）` : "",
    ]
      .filter(Boolean)
      .join(" + ");
    const trucksEn = [
      b.fcl40 ? `${b.fcl40} × 6.8m truck (${cny(m.fcl40Cny)}, ~${CBM_TRUCK_68M} m³)` : "",
      b.fcl20 ? `${b.fcl20} × 4.2m box truck (${cny(m.fcl20Cny)}, ~${CBM_TRUCK_42M} m³)` : "",
    ]
      .filter(Boolean)
      .join(" + ");

    const TD: Record<Lang, Record<BudgetKey, string>> = {
      en: {
        goods: `Factory ex-works price: ${n} items = ${cny(b.goodsCny)}${quoted ? ` (${quoted} at factory quotes, the rest at sample factory prices)` : " (illustrative Foshan/GBA factory-direct prices)"}; settled directly in CNY with 0% FX spread.`,
        inland: `0 export customs & consolidation fees: domestic Mainland China factory-direct delivery requires no export customs or port handling (¥0).`,
        freight: `Domestic dedicated-line logistics & in-home delivery: LTL ${cny(b.lclCny)} (min ${cny(DOMESTIC_LTL.minCny)} + in-home carry) vs dedicated truck (${trucksEn}) = ${cny(b.fclCny)}. Using the cheaper: ${isLcl ? "domestic LTL" : "dedicated truck"}. ${isLcl ? `Fills ~${fill}% of a 4.2m box truck; above ~${b.breakEvenCbm} m³ a dedicated truck is cheaper.` : `Truck fill: ${fill}%.`}`,
        insurance: `Domestic transit coverage included in dedicated-line freight; 0 cross-border marine insurance (¥0).`,
        duty: `0 export customs, import duty & foreign GST/VAT: domestic CNY settlement directly from factory (¥0).`,
        tax: `0 foreign GST/VAT (domestic China order, ¥0).`,
        assembly: `On-site measure & installation: ${b.assemblyItems} custom/flat-pack items × ${cny(m.assemblyCny)}/item.`,
        lead: `Factory production (up to ${b.leadDays} days) + domestic logistics & delivery (${b.shipDays} days), 0 customs clearance delay.`,
      },
      "zh-Hans": {
        goods: `工厂出厂价：${n} 件合计 ${cny(b.goodsCny)}${quoted ? `（其中 ${quoted} 件按工厂正式报价，其余按示意出厂价）` : "（佛山等源头工厂示意出厂价）"}，人民币直接结算，0% 汇损。`,
        inland: `0 出口报关与集货费：中国大陆境内直发，免出口报关、港口杂费与集货仓操作费（¥0）。`,
        freight: `国内专线物流与入户：专线零担（${ltlFormula}）；专车直发（${trucks}）= ${cny(b.fclCny)}。自动取较便宜方案：${isLcl ? "国内专线零担" : "工厂专车直发"}。${isLcl ? `约占 4.2m 厢式专车容积的 ${fill}%，超过约 ${b.breakEvenCbm} m³ 切专车更划算。` : `专车装载率 ${fill}%。`}`,
        insurance: `0 跨境货运险：国内专线已含常规物流保价，无海外货运险（¥0）。`,
        duty: `0 出口报关与关税：中国大陆境内工厂直发，免出口报关、跨境货运险、进口关税与海外消费税（¥0）。`,
        tax: `0 海外消费税/GST：国内直采无海外进口税（¥0）。`,
        assembly: `上门安装调试：${b.assemblyItems} 件定制/拆装件 × 每件 ${cny(m.assemblyCny)}，含师傅上门复尺安装调平。`,
        lead: `工厂排产（最长 ${b.leadDays} 天）+ 国内专线物流发运入户（${b.shipDays} 天），境内直发无需跨境等待。`,
      },
      "zh-Hant": {
        goods: `工廠出廠價：${n} 件合計 ${cny(b.goodsCny)}${quoted ? `（其中 ${quoted} 件按工廠報價，其餘按示意出廠價）` : "（源頭工廠示意出廠價）"}，人民幣直接結算，0% 匯損。`,
        inland: `0 出口報關與集貨費：中國內地直發免出口報關及港口費（¥0）。`,
        freight: `國內專線物流與入戶：專線零擔 ${cny(b.lclCny)}，專車直發（${trucks}）= ${cny(b.fclCny)}，採用較平方案：${isLcl ? "國內專線零擔" : "專車直發"}。`,
        insurance: `0 跨境海運險（¥0）。`,
        duty: `0 出口報關與關稅：中國內地直發免出口報關、海運險、進口關稅與海外消費稅（¥0）。`,
        tax: `0 海外消費稅/GST（¥0）。`,
        assembly: `上門安裝調試：${b.assemblyItems} 件拆裝/訂造件 × 每件 ${cny(m.assemblyCny)}。`,
        lead: `工廠排產（最長 ${b.leadDays} 日）+ 國內專線發運入戶（${b.shipDays} 日），0 清關等待。`,
      },
      ja: {
        goods: `工場出荷価格：${n} 点 合計 ${cny(b.goodsCny)}（人民元直接決済・為替スプレッド 0%）。`,
        inland: `輸出通関・混載倉庫費ゼロ（¥0）。`,
        freight: `中国国内専用便・搬入：混載便 ${cny(b.lclCny)} 対 チャーター便 ${cny(b.fclCny)} → ${isLcl ? "国内混載便" : "チャーター便"}を採用。`,
        insurance: `国際海上保険不要（¥0）。`,
        duty: `輸出通関・輸入関税・海外消費税ゼロ（¥0）。`,
        tax: `海外GST/VAT不要（¥0）。`,
        assembly: `現地採寸・組立設置：${b.assemblyItems} 点 × ${cny(m.assemblyCny)}。`,
        lead: `工場生産（最大 ${b.leadDays} 日）＋国内配送（${b.shipDays} 日）、通関待ちなし。`,
      },
    };
    const td = TD[lang];
    const rows: BudgetRow[] = [
      { key: "goods", cny: b.goodsCny, how: td.goods },
      { key: "freight", cny: b.shippingCny, how: td.freight },
      { key: "assembly", cny: b.assemblyCny, how: td.assembly },
      { key: "duty", cny: 0, how: td.duty },
      { key: "lead", how: td.lead },
    ];
    return rows.filter((r) => r.key === "lead" || r.key === "goods" || r.key === "duty" || (r.cny ?? 0) > 0);
  }

  const lcl = `max(1, ${b.cbm}) m³ × ${cny(m.shipPerCbmCny)}/m³ = ${cny(b.lclCny)}`;
  const boxes = [b.fcl40 ? `${b.fcl40} × 40HQ (${cny(m.fcl40Cny)}, ~${CBM40} m³)` : "", b.fcl20 ? `${b.fcl20} × 20GP (${cny(m.fcl20Cny)}, ~${CBM20} m³)` : ""].filter(Boolean).join(" + ");
  const fcl = `${boxes} = ${cny(b.fclCny)}`;
  const origin = `max(${cny(ORIGIN.minCny)}, ${b.cbm} m³ × ${cny(ORIGIN.perCbmCny)}) + ${cny(ORIGIN.docsCny)}`;
  const ins = `max(${cny(INSURANCE.minCny)}, (goods + freight) × ${INSURANCE.markup} × ${pct(INSURANCE.rate)})`;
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
  if (isDomesticMarket(m.code)) {
    const RD: Record<Lang, { range: string; retail: string }> = {
      en: {
        range: `${f(b.lowLocal)}–${f(b.highLocal)}: ex-factory price −5%/+10% (${["sample prices", "partly quoted", "all quoted, no price spread"][conf]}), domestic freight −20%/+30%, 0% FX spread (direct CNY).`,
        retail: `Similar pieces from domestic showrooms / brick-and-mortar malls: about ${f(b.retailLowLocal)}–${f(b.retailHighLocal)} (illustrative ×${m.retail[0]}–${m.retail[1]} on ex-factory price).`,
      },
      "zh-Hans": {
        range: `${f(b.lowLocal)}–${f(b.highLocal)}：工厂出厂价 −5%/+10%（${["示意价", "部分已报价", "全部已报价，不再浮动"][conf]}），国内专线运价 −20%/+30%，人民币直结 0% 汇损。`,
        retail: `国内线下品牌展厅同类参考约 ${f(b.retailLowLocal)}–${f(b.retailHighLocal)}（示意：出厂价 × ${m.retail[0]}–${m.retail[1]} 倍）。`,
      },
      "zh-Hant": {
        range: `${f(b.lowLocal)}–${f(b.highLocal)}：工廠出廠價 −5%/+10%（${["示意價", "部分已報價", "全部已報價，唔再浮動"][conf]}），國內專線運費 −20%/+30%，人民幣直結 0% 匯損。`,
        retail: `國內線下展廳同類參考約 ${f(b.retailLowLocal)}–${f(b.retailHighLocal)}（示意：出廠價 × ${m.retail[0]}–${m.retail[1]} 倍）。`,
      },
      ja: {
        range: `${f(b.lowLocal)}〜${f(b.highLocal)}：工場価格 −5%/+10%（${["サンプル価格", "一部見積済み", "すべて見積済み"][conf]}）、国内送料 −20%/+30%、為替変動 0%。`,
        retail: `中国国内ショールーム同等品の参考価格：約 ${f(b.retailLowLocal)}〜${f(b.retailHighLocal)}（工場価格 × ${m.retail[0]}〜${m.retail[1]} 倍）。`,
      },
    };
    return RD[lang];
  }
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
