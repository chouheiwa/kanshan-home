// 目的地市场参数（示意）：汇率、电压插头、带电产品认证、关税、销售税、海运单价、清关天数、安装费、
// 本地零售加价倍数、气候和当地床垫尺寸。数字是公开资料量级的估算，用于演示计算流程；正式使用前须按海关、
// 认证机构、货代和本地零售商的最新数据核实。
import type { I18n, Market } from "./types";

export type MarketBenchmarkMeta = {
  /** Transparent customs / tariff / tax source & volatility disclosure */
  tariffNote: I18n;
  /** Transparent local-retail comparison & savings range disclosure */
  benchmarkNote: I18n;
};

export type MarketWithNotes = Market & MarketBenchmarkMeta;

// 当地常见床垫尺寸（厘米）
const BEDS_SG = [
  { name: "Single", w: 91, l: 190 },
  { name: "Super Single", w: 107, l: 190 },
  { name: "Queen", w: 152, l: 190 },
  { name: "King", w: 183, l: 190 },
];
const BEDS_AU = [
  { name: "Single", w: 92, l: 188 },
  { name: "King Single", w: 107, l: 203 },
  { name: "Double", w: 137, l: 188 },
  { name: "Queen", w: 153, l: 203 },
  { name: "King", w: 183, l: 203 },
];
const BEDS_JP = [
  { name: "シングル", w: 97, l: 195 },
  { name: "セミダブル", w: 120, l: 195 },
  { name: "ダブル", w: 140, l: 195 },
  { name: "クイーン", w: 160, l: 195 },
  { name: "キング", w: 180, l: 195 },
];
const BEDS_HK = [
  { name: "3呎", w: 91, l: 190 },
  { name: "4呎", w: 122, l: 190 },
  { name: "4呎半", w: 137, l: 190 },
  { name: "5呎", w: 152, l: 190 },
  { name: "6呎", w: 183, l: 190 },
];
const BEDS_CN = [
  { name: "1.2米单人", w: 120, l: 200 },
  { name: "1.5米标准", w: 150, l: 200 },
  { name: "1.8米大床", w: 180, l: 200 },
  { name: "2.0米特大", w: 200, l: 200 },
];
const BEDS_US = [
  { name: "Twin", w: 97, l: 191 },
  { name: "Full", w: 137, l: 191 },
  { name: "Queen", w: 152, l: 203 },
  { name: "King", w: 193, l: 203 },
];
const BEDS_EU = [
  { name: "90×200", w: 90, l: 200 },
  { name: "140×200", w: 140, l: 200 },
  { name: "160×200", w: 160, l: 200 },
  { name: "180×200", w: 180, l: 200 },
  { name: "Queen (US)", w: 152, l: 203 },
];

export const MARKETS: MarketWithNotes[] = [
  {
    code: "SG",
    name: { en: "Singapore", "zh-Hans": "新加坡", "zh-Hant": "新加坡", ja: "シンガポール" },
    currency: "SGD",
    perCny: 0.18,
    voltage: "230V",
    plug: "Type G (UK)",
    electricCert: "Safety Mark (CPS)",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0.09,
    shipPerCbmCny: 900,
    fcl20Cny: 9000,
    fcl40Cny: 16000,
    shipDays: "10-15",
    clearDays: 4,
    assemblyCny: 300,
    retail: [2.4, 3.6],
    humid: true,
    beds: BEDS_SG,
    tariffNote: {
      en: "Estimate: 0% furniture duty + 9% IRAS GST on CIF landed value; confirm final clearance bill with your forwarder.",
      "zh-Hans": "按新加坡 IRAS 现行 9% GST 消费税估算（家具 0% 进口关税），实际清关以货代账单为准",
      "zh-Hant": "按新加坡 IRAS 現行 9% GST 消費稅估算（傢俬 0% 進口關稅），實際清關以貨代賬單為準",
      ja: "試算目安：家具関税0%＋IRAS 9% GST（CIF基準）。最終通関額はフォワーダー請求書に準拠",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.4×–3.6× factory price vs. SG local retail; ~35%–48% savings is an estimate).",
      "zh-Hans": "行业估算示意区间（对比新加坡本地零售常见 2.4×–3.6× 加价，约省 35%–48% 为示意估算）",
      "zh-Hant": "行業估算示意區間（對比新加坡本地零售常見 2.4×–3.6× 加價，約慳 35%–48% 為示意估算）",
      ja: "業界推定レンジ（現地小売2.4〜3.6倍との比較・約35〜48%節約は試算目安）",
    },
  },
  {
    code: "CN",
    name: { en: "Mainland China", "zh-Hans": "中国大陆", "zh-Hant": "中國內地", ja: "中国本土" },
    currency: "CNY",
    perCny: 1,
    voltage: "220V",
    plug: "GB 2099 (10A/16A)",
    electricCert: "CCC (3C)",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0,
    shipPerCbmCny: 180,
    fcl20Cny: 2600,
    fcl40Cny: 4200,
    shipDays: "3-6",
    clearDays: 0,
    assemblyCny: 120,
    retail: [1.5, 2.2],
    humid: false,
    beds: BEDS_CN,
    tariffNote: {
      en: "Domestic Mainland China delivery: 0% export duty & 0% overseas GST (settled directly in CNY).",
      "zh-Hans": "中国大陆国内直发 · 0% 出口关税与海外消费税（人民币直结，含税发票以工厂约定为准）",
      "zh-Hant": "中國內地國內直發 · 0% 出口關稅與海外消費稅（人民幣直結）",
      ja: "中国本土国内直送：輸出関税・海外GST 0%（人民元直接決済）",
    },
    benchmarkNote: {
      en: "Illustrative industry range (1.5×–2.2× vs. domestic showroom/bundled packages; subject to factory quotes).",
      "zh-Hans": "行业估算示意区间（对比国内线下卖场/整装渠道常见 1.5×–2.2× 加价，以工厂实际回价为准）",
      "zh-Hant": "行業估算示意區間（對比線下賣場 1.5×–2.2× 加價，以工廠實際回價為準）",
      ja: "業界推定レンジ（国内店舗1.5〜2.2倍との比較目安・実際の工場見積に準拠）",
    },
  },
  {
    code: "HK",
    name: { en: "Hong Kong", "zh-Hans": "香港", "zh-Hant": "香港", ja: "香港" },
    currency: "HKD",
    perCny: 1.08,
    voltage: "220V",
    plug: "Type G (UK)",
    electricCert: "Certificate of Safety Compliance (EMSD)",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0,
    shipPerCbmCny: 450,
    fcl20Cny: 4500,
    fcl40Cny: 8000,
    shipDays: "3-5",
    clearDays: 2,
    assemblyCny: 300,
    retail: [2.2, 3.2],
    humid: true,
    beds: BEDS_HK,
    tariffNote: {
      en: "Estimate: Hong Kong free-port policy (0% furniture duty & 0% sales tax); confirm cross-border trucking fees.",
      "zh-Hans": "估算示意 · 香港自由港 0% 家具关税与 0% 销售税，跨境中港车与上楼费以货代实报为准",
      "zh-Hant": "估算示意 · 香港自由港 0% 傢俬關稅與 0% 銷售稅，中港車及上樓費以貨代實報為準",
      ja: "試算目安：香港自由港（家具関税・消費税0%）。陸送・搬入費は実費確認",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.2×–3.2× factory price vs. HK retail).",
      "zh-Hans": "行业估算示意区间（对比香港本地零售常见 2.2×–3.2× 加价）",
      "zh-Hant": "行業估算示意區間（對比香港本地零售常見 2.2×–3.2× 加價）",
      ja: "業界推定レンジ（香港小売2.2〜3.2倍との比較目安）",
    },
  },
  {
    code: "MO",
    name: { en: "Macau", "zh-Hans": "澳门", "zh-Hant": "澳門", ja: "マカオ" },
    currency: "MOP",
    perCny: 1.11,
    voltage: "220V",
    plug: "Type G (BS 1363)",
    electricCert: "CEM / BS 1363 Safety",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0,
    shipPerCbmCny: 420,
    fcl20Cny: 4200,
    fcl40Cny: 7600,
    shipDays: "2-4",
    clearDays: 2,
    assemblyCny: 280,
    retail: [2.1, 3.1],
    humid: true,
    beds: BEDS_HK,
    tariffNote: {
      en: "Estimate: Macau free-port policy (0% furniture duty & 0% sales tax); confirm Zhuhai–Macau delivery fees.",
      "zh-Hans": "估算示意 · 澳门自由港 0% 家具关税与 0% 销售税，珠澳跨境派送以上门报价为准",
      "zh-Hant": "估算示意 · 澳門自由港 0% 傢俬關稅與 0% 銷售稅，珠澳跨境派送以上門報價為準",
      ja: "試算目安：マカオ自由港（家具関税・消費税0%）。配送費は実費確認",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.1×–3.1× factory price vs. Macau retail).",
      "zh-Hans": "行业估算示意区间（对比澳门本地零售常见 2.1×–3.1× 加价）",
      "zh-Hant": "行業估算示意區間（對比澳門本地零售常見 2.1×–3.1× 加價）",
      ja: "業界推定レンジ（マカオ小売2.1〜3.1倍との比較目安）",
    },
  },
  {
    code: "JP",
    name: { en: "Japan", "zh-Hans": "日本", "zh-Hant": "日本", ja: "日本" },
    currency: "JPY",
    perCny: 21,
    voltage: "100V",
    plug: "Type A",
    electricCert: "PSE",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0.1,
    shipPerCbmCny: 1100,
    fcl20Cny: 11000,
    fcl40Cny: 19000,
    shipDays: "7-12",
    clearDays: 5,
    assemblyCny: 400,
    retail: [2.2, 3.4],
    humid: false,
    beds: BEDS_JP,
    tariffNote: {
      en: "Estimate: 0% general furniture duty + 10% Japan consumption tax; actual HS code & customs rules apply.",
      "zh-Hans": "估算示意 · 日本常规家具 0% 关税 + 10% 消费税，实际以 HS 编码与日本海关核定为准",
      "zh-Hant": "估算示意 · 日本常規傢俬 0% 關稅 + 10% 消費稅，實際以海關核定為準",
      ja: "試算目安：一般家具関税0%＋消費税10%。実際のHSコード・税関査定に準拠",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.2×–3.4× factory price vs. Japan retail).",
      "zh-Hans": "行业估算示意区间（对比日本本地零售常见 2.2×–3.4× 加价）",
      "zh-Hant": "行業估算示意區間（對比日本本地零售常見 2.2×–3.4× 加價）",
      ja: "業界推定レンジ（日本国内小売2.2〜3.4倍との比較目安）",
    },
  },
  {
    code: "MY",
    name: { en: "Malaysia", "zh-Hans": "马来西亚", "zh-Hant": "馬來西亞", ja: "マレーシア" },
    currency: "MYR",
    perCny: 0.62,
    voltage: "240V",
    plug: "Type G (UK)",
    electricCert: "SIRIM / ST-SIRIM COA",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0.1,
    shipPerCbmCny: 850,
    fcl20Cny: 8500,
    fcl40Cny: 15000,
    shipDays: "10-18",
    clearDays: 5,
    assemblyCny: 150,
    retail: [1.6, 2.4],
    humid: true,
    beds: BEDS_SG,
    tariffNote: {
      en: "Estimate: ASEAN–China FTA 0% preferential duty (Form E) + 10% SST; confirm current port clearance rates.",
      "zh-Hans": "估算示意 · 东盟自贸区 Form E 0% 优惠关税 + 10% 销售税（SST），以实际清关口岸为准",
      "zh-Hant": "估算示意 · 東盟自貿區 Form E 0% 優惠關稅 + 10% SST，以實際清關口岸為準",
      ja: "試算目安：ASEAN自由貿易協定0%＋SST 10%。実際の通関条件に準拠",
    },
    benchmarkNote: {
      en: "Illustrative industry range (1.6×–2.4× factory price vs. Malaysia retail).",
      "zh-Hans": "行业估算示意区间（对比马来西亚本地零售常见 1.6×–2.4× 加价）",
      "zh-Hant": "行業估算示意區間（對比馬來西亞本地零售常見 1.6×–2.4× 加價）",
      ja: "業界推定レンジ（マレーシア小売1.6〜2.4倍との比較目安）",
    },
  },
  {
    code: "AU",
    name: { en: "Australia", "zh-Hans": "澳洲", "zh-Hant": "澳洲", ja: "オーストラリア" },
    currency: "AUD",
    perCny: 0.21,
    voltage: "230V",
    plug: "Type I",
    electricCert: "RCM (SAA)",
    dutyFurniture: 0,
    dutyLighting: 0,
    salesTax: 0.1,
    shipPerCbmCny: 1300,
    fcl20Cny: 17000,
    fcl40Cny: 28000,
    shipDays: "18-28",
    clearDays: 7,
    assemblyCny: 450,
    retail: [2.8, 4.2],
    humid: false,
    beds: BEDS_AU,
    tariffNote: {
      en: "Estimate: ChAFTA 0% duty + 10% AU GST; timber/rattan biosecurity (DAFF) inspection fees vary by port.",
      "zh-Hans": "估算示意 · 中澳自贸 0% 关税 + 10% 澳洲 GST，木质/藤编检疫（DAFF）费用以清关口岸为准",
      "zh-Hant": "估算示意 · 中澳自貿 0% 關稅 + 10% 澳洲 GST，木質/藤編檢疫費用以清關口岸為準",
      ja: "試算目安：ChAFTA関税0%＋GST 10%。木材検疫費（DAFF）は港により変動",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.8×–4.2× factory price vs. Australia retail).",
      "zh-Hans": "行业估算示意区间（对比澳洲本地零售常见 2.8×–4.2× 加价）",
      "zh-Hant": "行業估算示意區間（對比澳洲本地零售常見 2.8×–4.2× 加價）",
      ja: "業界推定レンジ（豪州小売2.8〜4.2倍との比較目安）",
    },
  },
  {
    code: "US",
    name: { en: "United States", "zh-Hans": "美国", "zh-Hant": "美國", ja: "アメリカ" },
    currency: "USD",
    perCny: 0.14,
    voltage: "120V",
    plug: "Type A/B",
    electricCert: "UL / ETL listing",
    dutyFurniture: 0.25,
    dutyLighting: 0.25,
    salesTax: 0.07,
    shipPerCbmCny: 1600,
    fcl20Cny: 24000,
    fcl40Cny: 38000,
    shipDays: "20-35",
    clearDays: 7,
    assemblyCny: 500,
    retail: [2.6, 4.0],
    humid: false,
    beds: BEDS_US,
    tariffNote: {
      en: "Illustrative estimate (25% baseline duty + 7% est. state tax) · 2026 actual US tariffs (incl. Section 301 / reciprocal tariffs) vary significantly by HTS code & port of entry.",
      "zh-Hans": "估算示意 · 2026 实际税率以清关口岸为准（含 301/对等关税变动，当前模型按 25% 关税 + 7% 州税示意）",
      "zh-Hant": "估算示意 · 2026 實際稅率以清關口岸為準（含 301/對等關稅變動，當前按 25% 關稅 + 7% 州稅示意）",
      ja: "試算目安（関税25%＋州税7%想定）· 2026年の米国実効関税率はHTSコードと通関港により変動します",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.6×–4.0× factory price vs. US retail; subject to local store pricing).",
      "zh-Hans": "行业估算示意区间（对比美国本地零售常见 2.6×–4.0× 加价，实际以当地门店报价为准）",
      "zh-Hant": "行業估算示意區間（對比美國本地零售常見 2.6×–4.0× 加價，以當地門店報價為準）",
      ja: "業界推定レンジ（米国小売2.6〜4.0倍との比較目安）",
    },
  },
  {
    code: "AE",
    name: { en: "UAE", "zh-Hans": "阿联酋", "zh-Hant": "阿聯酋", ja: "UAE" },
    currency: "AED",
    perCny: 0.51,
    voltage: "230V",
    plug: "Type G (UK)",
    electricCert: "ECAS / ESMA",
    dutyFurniture: 0.05,
    dutyLighting: 0.05,
    salesTax: 0.05,
    shipPerCbmCny: 1000,
    fcl20Cny: 12000,
    fcl40Cny: 20000,
    shipDays: "15-22",
    clearDays: 5,
    assemblyCny: 220,
    retail: [2.2, 3.4],
    humid: true,
    beds: BEDS_EU,
    tariffNote: {
      en: "Estimate: 5% GCC customs duty + 5% UAE VAT; confirm final Jebel Ali / port clearance charges.",
      "zh-Hans": "估算示意 · 5% GCC 进口关税 + 5% 阿联酋 VAT，实际税费以目的港清关账单为准",
      "zh-Hant": "估算示意 · 5% GCC 進口關稅 + 5% 阿聯酋 VAT，以目的港清關賬單為準",
      ja: "試算目安：GCC関税5%＋UAE VAT 5%。最終通関費用に準拠",
    },
    benchmarkNote: {
      en: "Illustrative industry range (2.2×–3.4× factory price vs. UAE retail).",
      "zh-Hans": "行业估算示意区间（对比阿联酋本地零售常见 2.2×–3.4× 加价）",
      "zh-Hant": "行業估算示意區間（對比阿聯酋本地零售常見 2.2×–3.4× 加價）",
      ja: "業界推定レンジ（UAE小売2.2〜3.4倍との比較目安）",
    },
  },
];

export const findMarket = (code: string): MarketWithNotes | undefined =>
  MARKETS.find((m) => m.code === code.toUpperCase());

/** 获取指定市场的透明关税与本地零售对标来源说明 */
export function getMarketNotes(code: string): MarketBenchmarkMeta | undefined {
  const m = findMarket(code);
  return m ? { tariffNote: m.tariffNote, benchmarkNote: m.benchmarkNote } : undefined;
}

/** 判断是否为中国大陆国内市场（免出口报关/关税/海外消费税/海运险/换汇损与换插头） */
export function isDomesticMarket(code?: string | null): boolean {
  return String(code ?? "").trim().toUpperCase() === "CN";
}

/** 船期字符串 "10-15" 的上限天数 */
export const shipDaysMax = (m: { shipDays: string }) => Math.max(...m.shipDays.split("-").map(Number).filter(Number.isFinite));

/** 目的地的简体中文名（询价单、知乎检索用） */
export const CN_NAME: Record<string, string> = { SG: "新加坡", CN: "中国大陆", HK: "香港", MO: "澳门", JP: "日本", MY: "马来西亚", AU: "澳大利亚", US: "美国", AE: "阿联酋" };
