// 到岸预算与合规检查（确定性计算，不靠模型）。所有参数均为示意值，见 markets.ts。
import { findItem } from "./catalog";
import { findMarket } from "./markets";
import { DEFAULT_ACCESS, type Access, type Budget, type ComplianceIssue, type Placement } from "./types";

export function computeBudget(placements: Placement[], marketCode: string): Budget {
  const m = findMarket(marketCode);
  if (!m) throw new Error(`unknown market ${marketCode}`);
  const lines = placements.flatMap((p) => {
    const it = findItem(p.itemId);
    return it ? [{ uid: p.uid, itemId: it.id, name: it.name.en, cny: it.priceCny, cbm: it.cbm, electric: !!it.electric }] : [];
  });
  const goodsCny = sum(lines.map((l) => l.cny));
  const cbm = Math.round(sum(lines.map((l) => l.cbm)) * 100) / 100;
  // 拼箱（LCL）最少按 1 立方米计费；整柜（20GP）约装 28m³。两种都算，取便宜的
  const lclCny = lines.length ? Math.max(1, cbm) * m.shipPerCbmCny : 0;
  const containers = Math.max(1, Math.ceil(cbm / 28));
  const fclCny = lines.length ? containers * m.fcl20Cny : 0;
  const freightMode: Budget["freightMode"] = lines.length && fclCny < lclCny ? "FCL20" : "LCL";
  const shippingCny = freightMode === "FCL20" ? fclCny : lclCny;
  // 关税按到岸价（货值 + 运费，按货值比例分摊运费）计
  const dutyCny = sum(
    lines.map((l) => {
      const freightShare = goodsCny ? (l.cny / goodsCny) * shippingCny : 0;
      return (l.cny + freightShare) * (l.electric ? m.dutyLighting : m.dutyFurniture);
    }),
  );
  const taxCny = (goodsCny + shippingCny + dutyCny) * m.salesTax;
  const totalCny = goodsCny + shippingCny + dutyCny + taxCny;
  const lead = Math.max(0, ...placements.map((p) => findItem(p.itemId)?.leadDays ?? 0));
  return {
    market: m.code,
    currency: m.currency,
    lines,
    goodsCny: r2(goodsCny),
    shippingCny: r2(shippingCny),
    freightMode,
    lclCny: r2(lclCny),
    fclCny: r2(fclCny),
    containers,
    dutyCny: r2(dutyCny),
    taxCny: r2(taxCny),
    totalCny: r2(totalCny),
    totalLocal: r2(totalCny * m.perCny),
    cbm,
    leadDays: lead,
    shipDays: m.shipDays,
  };
}

/** 带电产品：电压是否兼容、插头是否要换、目的地认证是否具备 */
export function checkCompliance(placements: Placement[], marketCode: string): ComplianceIssue[] {
  const m = findMarket(marketCode);
  if (!m) return [];
  const needCert: Record<string, string[]> = {
    JP: ["PSE"],
    US: ["UL", "ETL"],
    AU: ["SAA", "RCM"],
    SG: ["Safety Mark"],
    MY: ["SIRIM"],
    HK: ["EMSD"],
    AE: ["ECAS", "ESMA"],
  };
  const volt = parseInt(m.voltage, 10);
  const out: ComplianceIssue[] = [];
  for (const p of placements) {
    const it = findItem(p.itemId);
    if (!it?.electric) continue;
    const ranges = it.electric.voltages.map((v) => v.match(/(\d+)-(\d+)/)).filter(Boolean) as RegExpMatchArray[];
    const okVolt = ranges.some((r) => volt >= +r[1] - 10 && volt <= +r[2] + 10);
    if (!okVolt) {
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "risk",
        kind: "electric",
        message: {
          en: `${it.name.en}: rated ${it.electric.voltages.join("/")}, but ${m.name.en} uses ${m.voltage}. Order the ${m.voltage} version or a wide-voltage driver.`,
          "zh-Hant": `${it.name["zh-Hant"]}：額定 ${it.electric.voltages.join("/")}，${m.name["zh-Hant"]}係 ${m.voltage}，要訂 ${m.voltage} 版本或寬電壓驅動。`,
          ja: `${it.name.ja}：定格 ${it.electric.voltages.join("/")}、${m.name.ja}は ${m.voltage}。${m.voltage} 仕様か広電圧ドライバーを指定してください。`,
        },
      });
    }
    const certs = needCert[m.code] ?? [];
    if (certs.length && !it.electric.certs.some((c) => certs.includes(c))) {
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "warn",
        kind: "electric",
        message: {
          en: `${it.name.en}: no ${m.electricCert} certification listed — ask the factory before ordering.`,
          "zh-Hant": `${it.name["zh-Hant"]}：未列出 ${m.electricCert} 認證，落單前要問工廠。`,
          ja: `${it.name.ja}：${m.electricCert} 認証の記載なし。発注前に工場へ確認してください。`,
        },
      });
    }
    if (it.electric.plugSwap) {
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "warn",
        kind: "electric",
        message: {
          en: `${it.name.en}: ships with a CN plug by default — request ${m.plug}.`,
          "zh-Hant": `${it.name["zh-Hant"]}：預設係國標插頭，要求工廠換 ${m.plug}。`,
          ja: `${it.name.ja}：標準は中国プラグ。${m.plug} への変更を依頼してください。`,
        },
      });
    }
  }
  return out;
}

// 拆装发货（到家组装）的品类不用整件过门；其余按包装尺寸（每边 +4cm）检查
const KNOCK_DOWN = new Set(["bed", "wardrobe", "shelf", "desk", "table"]);

/** 大件能否进门、进电梯：包装件最薄的一边要能过门宽，第二长边要能过门高；电梯要能斜放进轿厢 */
export function checkAccess(placements: Placement[], access: Access = DEFAULT_ACCESS): ComplianceIssue[] {
  const out: ComplianceIssue[] = [];
  const seen = new Set<string>();
  for (const p of placements) {
    const it = findItem(p.itemId);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    if (it.shape === "rug") continue; // 地毯卷起来运
    if (KNOCK_DOWN.has(it.shape)) continue;
    const box = [it.w, it.d, it.h].map((x) => x + 0.04).sort((a, b) => a - b);
    const cm = (x: number) => Math.round(x * 100);
    const size = `${cm(box[2])}×${cm(box[1])}×${cm(box[0])} cm`;
    const door = box[0] <= access.doorW && box[1] <= access.doorH;
    const diag = Math.hypot(access.liftDepth, access.liftH);
    const lift = box[0] <= access.liftDoorW && box[2] <= diag && box[1] <= Math.max(access.liftDepth, access.liftH);
    if (!door)
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "risk",
        kind: "access",
        message: {
          en: `${it.name.en}: carton ~${size} may not fit through a ${cm(access.doorW)} cm door. Ask the factory for a knock-down / modular version.`,
          "zh-Hant": `${it.name["zh-Hant"]}：包裝約 ${size}，${cm(access.doorW)}cm 闊嘅大門未必入得，問工廠有冇拆裝／模組版本。`,
          ja: `${it.name.ja}：梱包 約${size}。幅${cm(access.doorW)}cmの玄関を通らない可能性。分解・モジュール仕様を工場に確認してください。`,
        },
      });
    else if (!lift)
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "warn",
        kind: "access",
        message: {
          en: `${it.name.en}: carton ~${size} is tight for the lift (door ${cm(access.liftDoorW)} cm, car ${cm(access.liftDepth)} cm deep). Confirm before ordering.`,
          "zh-Hant": `${it.name["zh-Hant"]}：包裝約 ${size}，入𨋢（門闊 ${cm(access.liftDoorW)}cm、深 ${cm(access.liftDepth)}cm）會好緊，落單前度清楚。`,
          ja: `${it.name.ja}：梱包 約${size}。エレベーター（扉幅${cm(access.liftDoorW)}cm・奥行${cm(access.liftDepth)}cm）にはぎりぎり。発注前に確認を。`,
        },
      });
  }
  return out;
}

/** 接口统一返回：预算 + 电器合规 + 进门检查 */
export function report(d: { placements: Placement[]; market: string; access?: Access }) {
  return { budget: computeBudget(d.placements, d.market), compliance: [...checkCompliance(d.placements, d.market), ...checkAccess(d.placements, d.access)] };
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
