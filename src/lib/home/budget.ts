// 到岸预算与合规检查（确定性计算，不靠模型）。所有参数均为示意值，见 markets.ts。
import { findItem } from "./catalog";
import { buildCabinetBom } from "./cabinet"; // Stage 3
import { CABINET_KIND_LABEL } from "./cabinet/presets"; // Stage 3
import type { CabinetSettings } from "./cabinet/types"; // Stage 3
import { findMarket } from "./markets";
import { checkRules } from "./rules";
import { fmtDims, fmtLen, unitsOf } from "./units";
import { DEFAULT_ACCESS, type Access, type Budget, type ComplianceIssue, type FactoryQuote, type Household, type ImportedFloorplan, type Placement, type Units } from "./types";

// 国内段：工厂到广州 / 佛山集货仓的拖车费（按体积，有起步价）+ 出口报关和单证
export const ORIGIN = { perCbmCny: 80, minCny: 400, docsCny: 350 };
// 货运险：按（货值 + 运费）× 110% 投保，费率 0.4%，有最低保费
export const INSURANCE = { rate: 0.004, markup: 1.1, minCny: 100 };
// 整柜可装体积（家具实际装载，留出空隙）
export const CBM20 = 28;
export const CBM40 = 60;
// 需要上门组装的拆装件
export const KNOCK_DOWN = new Set(["bed", "wardrobe", "shelf", "desk", "table"]);
// 区间：工厂报价、运价、汇率的波动
const SPREAD = { goods: [-0.05, 0.1], freight: [-0.2, 0.3], fx: 0.03 };

/** 已采用的工厂报价：商品 → 报价单价（人民币） */
export function quotedPrices(quotes: FactoryQuote[] = []): Map<string, number> {
  const out = new Map<string, number>();
  for (const q of quotes.filter((x) => x.accepted).sort((a, b) => a.createdAt - b.createdAt))
    for (const l of q.lines) if (l.unitCny > 0) out.set(l.itemId, l.unitCny);
  return out;
}

/** 已采用的工厂报价里单独列出的附加费用（木架 / 非标改尺费计入货值，送仓短驳费计入国内段） */
export function quotedExtras(quotes: FactoryQuote[] = []): { goodsExtraCny: number; deliveryExtraCny: number } {
  let goodsExtraCny = 0;
  let deliveryExtraCny = 0;
  for (const q of quotes.filter((x) => x.accepted)) {
    goodsExtraCny += (q.extras?.cratingCny ?? 0) + (q.extras?.customCny ?? 0);
    deliveryExtraCny += q.extras?.deliveryCny ?? 0;
  }
  return { goodsExtraCny: r2(goodsExtraCny), deliveryExtraCny: r2(deliveryExtraCny) };
}

/** 整柜组合：20 尺 / 40 尺怎么搭最便宜 */
export function bestContainers(cbm: number, fcl20Cny: number, fcl40Cny: number) {
  let best = { c20: Math.max(1, Math.ceil(cbm / CBM20)), c40: 0, cny: Math.max(1, Math.ceil(cbm / CBM20)) * fcl20Cny };
  for (let c40 = 1; c40 <= Math.ceil(cbm / CBM40); c40++) {
    const rest = Math.max(0, cbm - c40 * CBM40);
    const c20 = Math.ceil(rest / CBM20);
    const cny = c40 * fcl40Cny + c20 * fcl20Cny;
    if (cny < best.cny) best = { c20, c40, cny };
  }
  return best;
}

export function computeBudget(placements: Placement[], marketCode: string, quotes?: FactoryQuote[], cabinets?: CabinetSettings): Budget {
  const m = findMarket(marketCode);
  if (!m) throw new Error(`unknown market ${marketCode}`);
  const quoted = quotedPrices(quotes);
  const samplePriceById = new Map<string, number>();
  const lines = placements.flatMap((p) => {
    const it = findItem(p.itemId);
    if (!it) return [];
    const q = quoted.get(it.id);
    samplePriceById.set(it.id, it.priceCny);
    return [{ uid: p.uid, itemId: it.id, name: it.name.en, cny: q ?? it.priceCny, cbm: it.cbm, electric: !!it.electric, quoted: q !== undefined }];
  });
  // Stage 3: append custom cabinet factory lines when cabinets are configured
  let cabinetLeadDays = 0;
  if (cabinets?.items?.length) {
    const bom = buildCabinetBom(cabinets, marketCode);
    const totalExp = bom.decompositions.reduce((s, dec) => s + dec.expandedPanelAreaM2, 0) || 1;
    cabinetLeadDays = 25;
    for (const dec of bom.decompositions) {
      const share = dec.expandedPanelAreaM2 / totalExp;
      const itemId = `CAB-CUSTOM-${dec.spec.id.toUpperCase()}`;
      const sampleCny = Math.max(200, Math.round((bom.cost.factoryDirectCny * share) / 10) * 10);
      const cbm = Math.max(0.05, r2(bom.flatPackCbm * share));
      const q = quoted.get(itemId);
      samplePriceById.set(itemId, sampleCny);
      lines.push({
        uid: `cab-${dec.spec.id}`,
        itemId,
        name: dec.spec.name || `${CABINET_KIND_LABEL[dec.spec.kind].en} (${Math.round(dec.spec.widthMm / 10)}cm)`,
        cny: q ?? sampleCny,
        cbm,
        electric: false,
        quoted: q !== undefined,
      });
    }
  }
  const any = lines.length > 0;
  const qx = any ? quotedExtras(quotes) : { goodsExtraCny: 0, deliveryExtraCny: 0 };
  const goodsCny = sum(lines.map((l) => l.cny)) + qx.goodsExtraCny;
  const cbm = r2(sum(lines.map((l) => l.cbm)));
  const originCny = any ? Math.max(ORIGIN.minCny, cbm * ORIGIN.perCbmCny) + ORIGIN.docsCny + qx.deliveryExtraCny : 0;
  // 拼箱（LCL）最少按 1 立方米计费；整柜在 20 尺 / 40 尺之间取最便宜的组合。两种都算，取便宜的
  const lclCny = any ? Math.max(1, cbm) * m.shipPerCbmCny : 0;
  const box = bestContainers(cbm, m.fcl20Cny, m.fcl40Cny);
  const fclCny = any ? box.cny : 0;
  const freightMode: Budget["freightMode"] = any && fclCny < lclCny ? "FCL" : "LCL";
  const shippingCny = freightMode === "FCL" ? fclCny : lclCny;
  const capacity = freightMode === "FCL" ? box.c20 * CBM20 + box.c40 * CBM40 : CBM20;
  const insuranceCny = any ? Math.max(INSURANCE.minCny, (goodsCny + shippingCny) * INSURANCE.markup * INSURANCE.rate) : 0;
  // 关税按到岸价（货值 + 国内段 + 运费 + 保险，按货值比例分摊）计
  const extras = originCny + shippingCny + insuranceCny;
  const lineGoods = sum(lines.map((l) => l.cny));
  const dutyCny =
    sum(lines.map((l) => (l.cny + (lineGoods ? (l.cny / lineGoods) * extras : 0)) * (l.electric ? m.dutyLighting : m.dutyFurniture))) +
    qx.goodsExtraCny * m.dutyFurniture;
  const taxCny = (goodsCny + extras + dutyCny) * m.salesTax;
  const assemblyItems = lines.filter((l) => l.itemId.startsWith("CAB-CUSTOM-") || KNOCK_DOWN.has(findItem(l.itemId)?.shape ?? "")).length;
  const assemblyCny = assemblyItems * m.assemblyCny;
  const totalCny = goodsCny + extras + dutyCny + taxCny + assemblyCny;

  // 区间：已报价的商品不再按示意价浮动
  const sampleGoods = sum(lines.filter((l) => !l.quoted).map((l) => l.cny));
  const taxFactor = (1 + m.salesTax) * (1 + Math.max(m.dutyFurniture, m.dutyLighting) / 2);
  const lowCny = totalCny + (sampleGoods * SPREAD.goods[0] + shippingCny * SPREAD.freight[0]) * taxFactor;
  const highCny = totalCny + (sampleGoods * SPREAD.goods[1] + shippingCny * SPREAD.freight[1]) * taxFactor;
  const quotedItems = lines.filter((l) => l.quoted).length;

  // 本地同类零售参考：按示意出厂价 × 当地中端品牌常见加价倍数（含当地税）
  const catalogGoods = sum(lines.map((l) => samplePriceById.get(l.itemId) ?? findItem(l.itemId)?.priceCny ?? l.cny));
  const retailLowLocal = catalogGoods * m.retail[0] * m.perCny;
  const retailHighLocal = catalogGoods * m.retail[1] * m.perCny;
  const totalLocal = totalCny * m.perCny;
  const retailMid = (retailLowLocal + retailHighLocal) / 2;
  const lead = Math.max(cabinetLeadDays, ...placements.map((p) => findItem(p.itemId)?.leadDays ?? 0));
  return {
    market: m.code,
    currency: m.currency,
    lines,
    goodsCny: r2(goodsCny),
    originCny: r2(originCny),
    shippingCny: r2(shippingCny),
    freightMode,
    lclCny: r2(lclCny),
    fclCny: r2(fclCny),
    containers: box.c20 + box.c40,
    fcl20: box.c20,
    fcl40: box.c40,
    fill: any ? r2(Math.min(1, cbm / capacity)) : 0,
    breakEvenCbm: r2(m.fcl20Cny / m.shipPerCbmCny),
    insuranceCny: r2(insuranceCny),
    dutyCny: r2(dutyCny),
    taxCny: r2(taxCny),
    assemblyCny: r2(assemblyCny),
    assemblyItems,
    totalCny: r2(totalCny),
    totalLocal: r2(totalLocal),
    lowLocal: r2(lowCny * m.perCny * (1 - SPREAD.fx)),
    highLocal: r2(highCny * m.perCny * (1 + SPREAD.fx)),
    confidence: !quotedItems ? "sample" : quotedItems === lines.length ? "quoted" : "partial",
    quotedItems,
    retailLowLocal: r2(retailLowLocal),
    retailHighLocal: r2(retailHighLocal),
    savingLocal: r2(any ? retailMid - totalLocal : 0),
    savingPct: any && retailMid > 0 ? Math.round(((retailMid - totalLocal) / retailMid) * 100) : 0,
    cbm,
    leadDays: lead,
    shipDays: m.shipDays,
  };
}

/** 各目的地带电产品认证的关键字 */
export const CERT_KEYS: Record<string, string[]> = {
  JP: ["PSE"],
  US: ["UL", "ETL"],
  AU: ["SAA", "RCM"],
  SG: ["Safety Mark"],
  MY: ["SIRIM"],
  HK: ["EMSD"],
  AE: ["ECAS", "ESMA"],
};

/** 带电产品：电压是否兼容、插头是否要换、目的地认证是否具备 */
export function checkCompliance(placements: Placement[], marketCode: string): ComplianceIssue[] {
  const m = findMarket(marketCode);
  if (!m) return [];
  const needCert = CERT_KEYS;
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
          "zh-Hans": `${it.name["zh-Hans"]}：额定 ${it.electric.voltages.join("/")}，${m.name["zh-Hans"]}是 ${m.voltage}，要订 ${m.voltage} 版本或宽电压驱动。`,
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
          "zh-Hans": `${it.name["zh-Hans"]}：没有列出 ${m.electricCert} 认证，下单前要问工厂。`,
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
          "zh-Hans": `${it.name["zh-Hans"]}：默认是国标插头，要求工厂换成 ${m.plug}。`,
          "zh-Hant": `${it.name["zh-Hant"]}：預設係國標插頭，要求工廠換 ${m.plug}。`,
          ja: `${it.name.ja}：標準は中国プラグ。${m.plug} への変更を依頼してください。`,
        },
      });
    }
  }
  return out;
}

/** 大件能否进门、进电梯：包装件最薄的一边要能过门宽，第二长边要能过门高；电梯要能斜放进轿厢。拆装件不用整件过门 */
export function checkAccess(placements: Placement[], access: Access = DEFAULT_ACCESS, units: Units = "metric"): ComplianceIssue[] {
  const out: ComplianceIssue[] = [];
  const seen = new Set<string>();
  for (const p of placements) {
    const it = findItem(p.itemId);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    if (it.shape === "rug") continue; // 地毯卷起来运
    if (KNOCK_DOWN.has(it.shape)) continue;
    const box = [it.w, it.d, it.h].map((x) => x + 0.04).sort((a, b) => a - b);
    const cm = (x: number) => fmtLen(x, units);
    const size = fmtDims([box[2], box[1], box[0]], units);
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
          en: `${it.name.en}: carton ~${size} may not fit through a ${cm(access.doorW)} door. Ask the factory for a knock-down / modular version.`,
          "zh-Hans": `${it.name["zh-Hans"]}：包装约 ${size}，${cm(access.doorW)} 宽的大门可能进不去，问工厂有没有拆装／模块版本。`,
          "zh-Hant": `${it.name["zh-Hant"]}：包裝約 ${size}，${cm(access.doorW)} 闊嘅大門未必入得，問工廠有冇拆裝／模組版本。`,
          ja: `${it.name.ja}：梱包 約${size}。幅${cm(access.doorW)}の玄関を通らない可能性。分解・モジュール仕様を工場に確認してください。`,
        },
      });
    else if (!lift)
      out.push({
        uid: p.uid,
        itemId: it.id,
        level: "warn",
        kind: "access",
        message: {
          en: `${it.name.en}: carton ~${size} is tight for the lift (door ${cm(access.liftDoorW)}, car ${cm(access.liftDepth)} deep). Confirm before ordering.`,
          "zh-Hans": `${it.name["zh-Hans"]}：包装约 ${size}，进电梯（门宽 ${cm(access.liftDoorW)}、深 ${cm(access.liftDepth)}）会很紧，下单前量清楚。`,
          "zh-Hant": `${it.name["zh-Hant"]}：包裝約 ${size}，入𨋢（門闊 ${cm(access.liftDoorW)}、深 ${cm(access.liftDepth)}）會好緊，落單前度清楚。`,
          ja: `${it.name.ja}：梱包 約${size}。エレベーター（扉幅${cm(access.liftDoorW)}・奥行${cm(access.liftDepth)}）にはぎりぎり。発注前に確認を。`,
        },
      });
  }
  return out;
}

/** 接口统一返回：预算 + 合规 / 送货 / 尺寸 / 气候 / 检疫等检查 */
export function report(d: { placements: Placement[]; market: string; access?: Access; floorplanId?: string; quotes?: FactoryQuote[]; importedFloorplan?: ImportedFloorplan; awaitingFloorplan?: true; units?: Units; household?: Household; electric?: { shelterRoomId?: string }; north?: number; cabinets?: CabinetSettings }) {
  return {
    budget: computeBudget(d.placements, d.market, d.quotes, d.cabinets),
    compliance: [...checkCompliance(d.placements, d.market), ...checkAccess(d.placements, d.access, unitsOf(d)), ...checkRules(d)],
  };
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
