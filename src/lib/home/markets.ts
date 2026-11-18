// 目的地市场参数（示意）：汇率、电压插头、带电产品认证、关税、销售税、拼箱海运单价。
// 数字是公开资料量级的估算，用于演示计算流程；正式使用前须按海关和认证机构最新规定核实。
import type { Market } from "./types";

export const MARKETS: Market[] = [
  { code: "SG", name: { en: "Singapore", "zh-Hant": "新加坡", ja: "シンガポール" }, currency: "SGD", perCny: 0.18, voltage: "230V", plug: "Type G (UK)", electricCert: "Safety Mark (CPS)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.09, shipPerCbmCny: 900, fcl20Cny: 9000, shipDays: "10-15" },
  { code: "MY", name: { en: "Malaysia", "zh-Hant": "馬來西亞", ja: "マレーシア" }, currency: "MYR", perCny: 0.62, voltage: "240V", plug: "Type G (UK)", electricCert: "SIRIM / ST-SIRIM COA", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 850, fcl20Cny: 8500, shipDays: "10-18" },
  { code: "AU", name: { en: "Australia", "zh-Hant": "澳洲", ja: "オーストラリア" }, currency: "AUD", perCny: 0.21, voltage: "230V", plug: "Type I", electricCert: "RCM (SAA)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 1300, fcl20Cny: 17000, shipDays: "18-28" },
  { code: "JP", name: { en: "Japan", "zh-Hant": "日本", ja: "日本" }, currency: "JPY", perCny: 21, voltage: "100V", plug: "Type A", electricCert: "PSE", dutyFurniture: 0, dutyLighting: 0, salesTax: 0.1, shipPerCbmCny: 1100, fcl20Cny: 11000, shipDays: "7-12" },
  { code: "HK", name: { en: "Hong Kong", "zh-Hant": "香港", ja: "香港" }, currency: "HKD", perCny: 1.08, voltage: "220V", plug: "Type G (UK)", electricCert: "Certificate of Safety Compliance (EMSD)", dutyFurniture: 0, dutyLighting: 0, salesTax: 0, shipPerCbmCny: 450, fcl20Cny: 4500, shipDays: "3-5" },
  { code: "US", name: { en: "United States", "zh-Hant": "美國", ja: "アメリカ" }, currency: "USD", perCny: 0.14, voltage: "120V", plug: "Type A/B", electricCert: "UL / ETL listing", dutyFurniture: 0.25, dutyLighting: 0.25, salesTax: 0.07, shipPerCbmCny: 1600, fcl20Cny: 24000, shipDays: "20-35" },
  { code: "AE", name: { en: "UAE", "zh-Hant": "阿聯酋", ja: "UAE" }, currency: "AED", perCny: 0.51, voltage: "230V", plug: "Type G (UK)", electricCert: "ECAS / ESMA", dutyFurniture: 0.05, dutyLighting: 0.05, salesTax: 0.05, shipPerCbmCny: 1000, fcl20Cny: 12000, shipDays: "15-22" },
];

export const findMarket = (code: string) => MARKETS.find((m) => m.code === code.toUpperCase());
