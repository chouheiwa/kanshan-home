// 目的地市场参数（示意）：汇率、电压插头、带电产品认证、关税、销售税、海运单价、清关天数、安装费、
// 本地零售加价倍数、气候和当地床垫尺寸。数字是公开资料量级的估算，用于演示计算流程；正式使用前须按海关、
// 认证机构、货代和本地零售商的最新数据核实。
import type { Market } from "./types";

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

export const MARKETS: Market[] = [
  { code: "SG", name: { en: "Singapore", "zh-Hans": "新加坡", "zh-Hant": "新加坡", ja: "シンガポール" }, currency: "SGD", perCny: 0.18, voltage: "230V", plug: "Type G (UK)", electricCert: "Safety Mark (CPS)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.09, shipPerCbmCny: 900, fcl20Cny: 9000, fcl40Cny: 16000, shipDays: "10-15", clearDays: 4, assemblyCny: 300, retail: [2.4, 3.6], humid: true, beds: BEDS_SG },
  { code: "CN", name: { en: "Mainland China", "zh-Hans": "中国大陆", "zh-Hant": "中國內地", ja: "中国本土" }, currency: "CNY", perCny: 1, voltage: "220V", plug: "GB 2099 (10A/16A)", electricCert: "CCC (3C)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0, shipPerCbmCny: 180, fcl20Cny: 2600, fcl40Cny: 4200, shipDays: "3-6", clearDays: 0, assemblyCny: 120, retail: [1.5, 2.2], humid: false, beds: BEDS_CN },
  { code: "HK", name: { en: "Hong Kong", "zh-Hans": "香港", "zh-Hant": "香港", ja: "香港" }, currency: "HKD", perCny: 1.08, voltage: "220V", plug: "Type G (UK)", electricCert: "Certificate of Safety Compliance (EMSD)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0, shipPerCbmCny: 450, fcl20Cny: 4500, fcl40Cny: 8000, shipDays: "3-5", clearDays: 2, assemblyCny: 300, retail: [2.2, 3.2], humid: true, beds: BEDS_HK },
  { code: "MO", name: { en: "Macau", "zh-Hans": "澳门", "zh-Hant": "澳門", ja: "マカオ" }, currency: "MOP", perCny: 1.11, voltage: "220V", plug: "Type G (BS 1363)", electricCert: "CEM / BS 1363 Safety", dutyFurniture: 0, dutyLighting: 0, salesTax: 0, shipPerCbmCny: 420, fcl20Cny: 4200, fcl40Cny: 7600, shipDays: "2-4", clearDays: 2, assemblyCny: 280, retail: [2.1, 3.1], humid: true, beds: BEDS_HK },
  { code: "JP", name: { en: "Japan", "zh-Hans": "日本", "zh-Hant": "日本", ja: "日本" }, currency: "JPY", perCny: 21, voltage: "100V", plug: "Type A", electricCert: "PSE", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 1100, fcl20Cny: 11000, fcl40Cny: 19000, shipDays: "7-12", clearDays: 5, assemblyCny: 400, retail: [2.2, 3.4], humid: false, beds: BEDS_JP },
  { code: "MY", name: { en: "Malaysia", "zh-Hans": "马来西亚", "zh-Hant": "馬來西亞", ja: "マレーシア" }, currency: "MYR", perCny: 0.62, voltage: "240V", plug: "Type G (UK)", electricCert: "SIRIM / ST-SIRIM COA", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 850, fcl20Cny: 8500, fcl40Cny: 15000, shipDays: "10-18", clearDays: 5, assemblyCny: 150, retail: [1.6, 2.4], humid: true, beds: BEDS_SG },
  { code: "AU", name: { en: "Australia", "zh-Hans": "澳洲", "zh-Hant": "澳洲", ja: "オーストラリア" }, currency: "AUD", perCny: 0.21, voltage: "230V", plug: "Type I", electricCert: "RCM (SAA)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 1300, fcl20Cny: 17000, fcl40Cny: 28000, shipDays: "18-28", clearDays: 7, assemblyCny: 450, retail: [2.8, 4.2], humid: false, beds: BEDS_AU },
  { code: "US", name: { en: "United States", "zh-Hans": "美国", "zh-Hant": "美國", ja: "アメリカ" }, currency: "USD", perCny: 0.14, voltage: "120V", plug: "Type A/B", electricCert: "UL / ETL listing", dutyFurniture: 0.25, dutyLighting: 0.25, salesTax: 0.07, shipPerCbmCny: 1600, fcl20Cny: 24000, fcl40Cny: 38000, shipDays: "20-35", clearDays: 7, assemblyCny: 500, retail: [2.6, 4.0], humid: false, beds: BEDS_US },
  { code: "AE", name: { en: "UAE", "zh-Hans": "阿联酋", "zh-Hant": "阿聯酋", ja: "UAE" }, currency: "AED", perCny: 0.51, voltage: "230V", plug: "Type G (UK)", electricCert: "ECAS / ESMA", dutyFurniture: 0.05, dutyLighting: 0.05, salesTax: 0.05, shipPerCbmCny: 1000, fcl20Cny: 12000, fcl40Cny: 20000, shipDays: "15-22", clearDays: 5, assemblyCny: 220, retail: [2.2, 3.4], humid: true, beds: BEDS_EU },
];

export const findMarket = (code: string) => MARKETS.find((m) => m.code === code.toUpperCase());

/** 判断是否为中国大陆国内市场（免出口报关/关税/海外消费税/海运险/换汇损与换插头） */
export function isDomesticMarket(code?: string | null): boolean {
  return String(code ?? "").trim().toUpperCase() === "CN";
}

/** 船期字符串 "10-15" 的上限天数 */
export const shipDaysMax = (m: { shipDays: string }) => Math.max(...m.shipDays.split("-").map(Number).filter(Number.isFinite));

/** 目的地的简体中文名（询价单、知乎检索用） */
export const CN_NAME: Record<string, string> = { SG: "新加坡", CN: "中国大陆", HK: "香港", MO: "澳门", JP: "日本", MY: "马来西亚", AU: "澳大利亚", US: "美国", AE: "阿联酋" };
