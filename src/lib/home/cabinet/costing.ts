// Stage 3: Transparent C-end anti-pitfall cabinet costing engine.
// Compares showroom projection-area (投影面积) vs expanded-area (展开面积) vs GBA/Foshan factory-direct cutlist cost,
// plus flat-pack shipping CBM/weight & landed cost for target market (markets.ts).
import { tr } from "../electric/labels";
import { computeCabinetLandedCost } from "../landedMath";
import { findMarket, isDomesticMarket, MARKETS } from "../markets";
import type { I18n } from "../types";
import type {
  BoardMaterial,
  CabinetCostBreakdown,
  CabinetDecomposition,
  CutSheetLayout,
  DoorStyle,
  HardwareTier,
} from "./types";

// Sample GBA/Foshan factory sheet pricing (CNY per standard 1220×2440×18mm sheet)
export const SHEET_PRICE_CNY: Record<BoardMaterial, number> = {
  enf_particle: 260,
  plywood_multi: 340,
  osb_enf: 310,
  mdf_lacquer: 420,
  solid_oak: 780,
};

// Board density (kg/m³) for flat-pack shipping weight estimation
export const BOARD_DENSITY_KG_M3: Record<BoardMaterial, number> = {
  enf_particle: 680,
  plywood_multi: 620,
  osb_enf: 660,
  mdf_lacquer: 740,
  solid_oak: 720,
};

// Door surface finish adder per door sheet (CNY)
const DOOR_STYLE_SHEET_ADDER_CNY: Record<DoorStyle, number> = {
  flat_matte: 40,
  pet_skin: 160,
  shaker: 240,
  louver: 280,
  glass_alu: 380,
  sliding: 210,
  open: 0,
  // Stage 11
  flat: 40,
  fluted_glass: 410,
  handleless_tall: 220,
};

// Typical C-end showroom / interior-designer benchmark rates (CNY / m²)
const SHOWROOM_PROJECTION_CNY_M2: Record<BoardMaterial, number> = {
  enf_particle: 1180,
  plywood_multi: 1480,
  osb_enf: 1380,
  mdf_lacquer: 1680,
  solid_oak: 2680,
};

const SHOWROOM_EXPANDED_CNY_M2: Record<BoardMaterial, number> = {
  enf_particle: 360,
  plywood_multi: 450,
  osb_enf: 420,
  mdf_lacquer: 520,
  solid_oak: 820,
};

const TIER_PROJECTION_MULT: Record<HardwareTier, number> = {
  domestic_dtc: 1.0,
  mid_hettich: 1.12,
  premium_blum: 1.26,
};

const PUR_EDGE_1MM_CNY_M = 8;
const PUR_EDGE_2MM_CNY_M = 12;
const CNC_PROCESSING_PER_SHEET_CNY = 85;
const FLAT_PACK_VOLUME_FACTOR = 1.38; // corrugated cartons + EPE foam + corner guards + hardware box

const r2 = (n: number) => Math.round(n * 100) / 100;

export function sheetFormatMultiplier(widthMm: number, lengthMm: number): number {
  const stdArea = 1220 * 2440;
  const ratio = (widthMm * lengthMm) / stdArea;
  return Math.max(0.8, Math.round(ratio * 105) / 100);
}

/**
 * Compute transparent 3-way cost comparison (Projection vs Expanded vs Foshan Factory Direct)
 * and flat-pack export shipping CBM / weight / landed cost.
 */
export function computeCabinetCost(
  decompositions: CabinetDecomposition[],
  layout: CutSheetLayout,
  marketCode = "SG",
): CabinetCostBreakdown {
  const market = findMarket(marketCode) ?? MARKETS[0];

  const projectionAreaM2 = r2(decompositions.reduce((s, d) => s + d.projectionAreaM2, 0));
  const expandedAreaM2 = r2(decompositions.reduce((s, d) => s + d.expandedPanelAreaM2, 0));
  const expandedRatio = projectionAreaM2 > 0 ? r2(expandedAreaM2 / projectionAreaM2) : 0;

  // 1. GBA/Foshan Factory-Direct Cutlist Cost
  const fmtMult = sheetFormatMultiplier(layout.boardFormat.widthMm, layout.boardFormat.lengthMm);
  const dominantDoorStyle: DoorStyle = decompositions[0]?.spec.doorStyle ?? "flat_matte";

  let boardSheetsCostCny = 0;
  for (const sheet of layout.sheets) {
    const base = SHEET_PRICE_CNY[sheet.material] * fmtMult;
    if (sheet.materialGroup === "back") {
      boardSheetsCostCny += base * (sheet.thicknessMm <= 9 ? 0.55 : 0.85);
    } else if (sheet.materialGroup === "door") {
      boardSheetsCostCny += base + DOOR_STYLE_SHEET_ADDER_CNY[dominantDoorStyle];
    } else {
      boardSheetsCostCny += base;
    }
  }
  boardSheetsCostCny = r2(boardSheetsCostCny);

  let edge1m = 0;
  let edge2m = 0;
  let solidVolumeM3 = 0;
  let boardWeightKg = 0;
  let hardwareCostCny = 0;
  let hardwareWeightKg = 0;
  let totalDrawers = 0;

  for (const dec of decompositions) {
    const density = BOARD_DENSITY_KG_M3[dec.spec.material];
    for (const p of dec.panels) {
      const m = (p.edgeBandMm * p.qty) / 1000;
      if (p.edgeBandThicknessMm === 2) edge2m += m;
      else edge1m += m;
      const vol = (p.areaM2 * p.qty * p.thicknessMm) / 1000;
      solidVolumeM3 += vol;
      boardWeightKg += vol * density;
    }
    for (const hw of dec.hardware) {
      hardwareCostCny += hw.totalCny;
      if (hw.kind === "drawer_slide_pair") {
        totalDrawers += hw.qty;
        hardwareWeightKg += hw.qty * 1.3;
      } else if (hw.kind === "hinge_soft_close") {
        hardwareWeightKg += hw.qty * 0.14;
      } else if (hw.kind === "hanging_rod") {
        hardwareWeightKg += hw.qty * 0.85;
      } else if (hw.kind === "sliding_track_set") {
        hardwareWeightKg += hw.qty * 4.5;
      } else if (hw.kind === "door_straightener") { // Stage 11
        hardwareWeightKg += hw.qty * 1.1;
      } else if (hw.kind === "corner_carousel") { // Stage 11
        hardwareWeightKg += hw.qty * 8.5;
      } else if (hw.kind === "sensor_led_strip") { // Stage 11
        hardwareWeightKg += hw.qty * 0.45;
      } else if (hw.kind === "trouser_rack") {
        hardwareWeightKg += hw.qty * 3.6;
      } else if (hw.kind === "gola_profile_m") {
        hardwareWeightKg += hw.qty * 0.65;
      } else if (hw.kind === "alu_glass_m2") {
        hardwareWeightKg += hw.qty * 9.5;
      } else if (hw.kind === "led_driver") {
        hardwareWeightKg += hw.qty * 0.35;
      } else {
        hardwareWeightKg += hw.qty * 0.05;
      }
    }
  }

  const edgeBandingCostCny = r2(edge1m * PUR_EDGE_1MM_CNY_M + edge2m * PUR_EDGE_2MM_CNY_M);
  hardwareCostCny = r2(hardwareCostCny);
  const bevelDoorLeaves = decompositions.reduce(
    (s, dec) =>
      s +
      (dec.spec.handleCraft === "bevel_45"
        ? dec.panels.filter((p) => p.role === "door" || p.role === "drawer_front").reduce((a, p) => a + p.qty, 0)
        : 0),
    0,
  );
  const cncProcessingCny = r2(layout.totalSheets * CNC_PROCESSING_PER_SHEET_CNY + bevelDoorLeaves * 35);
  const factoryDirectCny = r2(boardSheetsCostCny + edgeBandingCostCny + hardwareCostCny + cncProcessingCny);

  // 2. Showroom Projection-Area & Expanded-Area Benchmark Quotes (anti-pitfall transparency)
  let projectionQuoteCny = 0;
  let expandedQuoteCny = 0;
  for (const dec of decompositions) {
    const tierMult = TIER_PROJECTION_MULT[dec.spec.hardwareTier];
    const doorMult =
      dec.spec.doorStyle === "glass_alu" || dec.spec.doorStyle === "fluted_glass"
        ? 1.24
        : dec.spec.doorStyle === "shaker" || dec.spec.doorStyle === "louver" || dec.spec.doorStyle === "handleless_tall"
        ? 1.15
        : dec.spec.doorStyle === "pet_skin"
        ? 1.08
        : dec.spec.doorStyle === "open"
        ? 0.82
        : 1.0;
    projectionQuoteCny +=
      dec.projectionAreaM2 * SHOWROOM_PROJECTION_CNY_M2[dec.spec.material] * tierMult * doorMult;

    // Showrooms quoting expanded area typically bill 18mm + back panels + extra per-drawer surcharge (¥280/drawer)
    const bayDrawers = dec.hardware.find((h) => h.kind === "drawer_slide_pair")?.qty ?? 0;
    expandedQuoteCny +=
      dec.expandedPanelAreaM2 * SHOWROOM_EXPANDED_CNY_M2[dec.spec.material] +
      bayDrawers * 280 +
      dec.hardware.reduce((s, h) => s + h.totalCny, 0) * 0.5;
  }
  projectionQuoteCny = r2(projectionQuoteCny);
  expandedQuoteCny = r2(expandedQuoteCny);
  const projectionQuoteLocal = r2(projectionQuoteCny * market.perCny);
  const expandedQuoteLocal = r2(expandedQuoteCny * market.perCny);

  // 3. Flat-pack export shipping CBM, weight, and landed cost (unified with budget.ts via landedMath.ts)
  const flatPackCbm = decompositions.length ? r2(Math.max(0.15, solidVolumeM3 * FLAT_PACK_VOLUME_FACTOR)) : 0;
  const flatPackWeightKg = decompositions.length ? Math.round((boardWeightKg + hardwareWeightKg) * 1.08) : 0;

  const landed = computeCabinetLandedCost({
    goodsCny: factoryDirectCny,
    cbm: flatPackCbm,
    itemCount: decompositions.length,
    market,
  });
  const factoryLandedCny = landed.totalCny;
  const factoryLandedLocal = landed.totalLocal;

  const localRetailLowLocal = r2(factoryDirectCny * market.retail[0] * market.perCny);
  const localRetailHighLocal = r2(factoryDirectCny * market.retail[1] * market.perCny);

  // 4. Transparent C-end Anti-Pitfall Alerts
  const pitfallAlerts: I18n[] = [];

  if (expandedRatio >= 3.2) {
    pitfallAlerts.push(
      tr(
        `Expanded-to-projection ratio is ${expandedRatio}× (${expandedAreaM2} m² boards vs ${projectionAreaM2} m² front face). Watch out for low "¥299/m² expanded" ads — adding shelves & drawers multiplies the final bill.`,
        `当前展开/投影比达 ${expandedRatio} 倍（展开板材 ${expandedAreaM2} m² vs 正面投影 ${projectionAreaM2} m²）。警惕展厅「¥299/m² 展开面积」低价引流——隔板和抽屉一加，总价往往反超投影套餐。`,
        `目前展開/投影比達 ${expandedRatio} 倍（展開板材 ${expandedAreaM2} m² vs 正面投影 ${projectionAreaM2} m²）。警惕展廳「¥299/m² 展開面積」低價引流——層板同抽屜一加，總價往往反超投影套餐。`,
        `展開面積は正面投影面積の ${expandedRatio} 倍（板材 ${expandedAreaM2} m² 対 正面 ${projectionAreaM2} m²）です。展開単価の安さだけで契約すると棚板・引出し追加で割高になる点にご注意ください。`,
      ),
    );
  }

  if (decompositions.some((d) => d.spec.backThicknessMm < 9)) {
    pitfallAlerts.push(
      tr(
        "Thin (<9mm) back panel detected: upgrade to 9mm dado-inserted back panels to prevent bowing and moisture sagging.",
        "检测到背板厚度小于 9mm：部分商家会减配为 5mm 薄背板以省成本，潮湿环境易变形发霉，建议统一使用 9mm 插槽背板。",
        "檢測到背板厚度細過 9mm：部分商家會減配做 5mm 薄背板慳成本，潮濕環境易變形發霉，建議統一用 9mm 插槽背板。",
        "9mm未満の薄い背板が含まれています。湿気による反りやたわみを防ぐため、9mm溝入れ背板を推奨します。",
      ),
    );
  }

  if (totalDrawers > 0) {
    pitfallAlerts.push(
      tr(
        `All ${totalDrawers} drawers (boxes + fronts + soft-close slides) are already itemized here — showrooms frequently bill ¥250–¥450 extra per drawer.`,
        `方案含 ${totalDrawers} 个抽屉，已把抽屉板材与缓冲滑轨全部算清——门店套餐常以 ¥250–¥450/个 另收抽屉增项费。`,
        `方案含 ${totalDrawers} 個抽屜，已將抽屜板材同緩衝路軌全部計清——門市套餐常以 ¥250–¥450/個 另收抽屜增項費。`,
        `引出し ${totalDrawers} 杯分（箱部材＋前板＋ソフトクローズレール）をすべて明細計上済みです。追加オプション請求の落とし穴を防ぎます。`,
      ),
    );
  }

  if (
    market.humid &&
    decompositions.some(
      (d) =>
        (d.spec.kind === "kitchen_base" ||
          d.spec.kind === "kitchen_tall" ||
          d.spec.kind === "balcony_laundry" ||
          d.spec.kind === "bath_vanity") &&
        (d.spec.material === "mdf_lacquer" || d.spec.material === "enf_particle"),
    )
  ) {
    pitfallAlerts.push(
      tr(
        `Humid climate (${market.name.en}): switch kitchen base/tall carcasses to moisture-resistant multi-layer plywood.`,
        `湿热气候提醒（${market.name["zh-Hans"]}）：厨房地柜/高柜靠近水槽区，建议柜体换用「多层实木板」防潮抗泡水。`,
        `濕熱氣候提醒（${market.name["zh-Hant"]}）：廚房地櫃/高櫃近洗碗盆位，建議櫃體轉用「多層實木板」防潮抗水。`,
        `多湿地域（${market.name.ja}）では、キッチン下台・高台のキャビネット本体に耐湿性の高い多層合板を推奨します。`,
      ),
    );
  }

  if (layout.unplacedPartIds.length > 0) {
    pitfallAlerts.push(
      tr(
        `${layout.unplacedPartIds.length} oversized panel(s) exceeded the ${layout.boardFormat.widthMm}×${layout.boardFormat.lengthMm}mm sheet — switch to the 1220×2750mm tall sheet or reduce cabinet height.`,
        `有 ${layout.unplacedPartIds.length} 块超高板件超出 ${layout.boardFormat.widthMm}×${layout.boardFormat.lengthMm}mm 原板尺寸——请切换 1220×2750mm 一门到顶加长板或适当降低柜高。`,
        `有 ${layout.unplacedPartIds.length} 塊超高板件超出 ${layout.boardFormat.widthMm}×${layout.boardFormat.lengthMm}mm 原板尺寸——請切換 1220×2750mm 一門到頂加長板或調低櫃高。`,
        `${layout.unplacedPartIds.length} 枚の部材が ${layout.boardFormat.widthMm}×${layout.boardFormat.lengthMm}mm 定尺板を超過しています。1220×2750mm トール板へ切替えるか高さを調整してください。`,
      ),
    );
  }

  const explain: I18n[] = [
    tr(
      `Boards: ${layout.totalSheets} sheets (${layout.overallUtilizationPct}% utilization) = ¥${Math.round(boardSheetsCostCny).toLocaleString("en")}.`,
      `板材原板：共 ${layout.totalSheets} 张（排料利用率 ${layout.overallUtilizationPct}%）= ¥${Math.round(boardSheetsCostCny).toLocaleString("en")}。`,
      `板材原板：共 ${layout.totalSheets} 張（排料利用率 ${layout.overallUtilizationPct}%）= ¥${Math.round(boardSheetsCostCny).toLocaleString("en")}。`,
      `板材：定尺 ${layout.totalSheets} 枚（歩留まり ${layout.overallUtilizationPct}%）= ¥${Math.round(boardSheetsCostCny).toLocaleString("en")}。`,
    ),
    tr(
      `PUR edge banding (${r2(edge1m + edge2m)} m) + CNC nesting/drilling = ¥${Math.round(edgeBandingCostCny + cncProcessingCny).toLocaleString("en")}; hardware = ¥${Math.round(hardwareCostCny).toLocaleString("en")}.`,
      `PUR 封边（${r2(edge1m + edge2m)} 米）+ CNC 精密开料打孔 = ¥${Math.round(edgeBandingCostCny + cncProcessingCny).toLocaleString("en")}；五金配件 = ¥${Math.round(hardwareCostCny).toLocaleString("en")}。`,
      `PUR 封邊（${r2(edge1m + edge2m)} 米）+ CNC 精密開料打孔 = ¥${Math.round(edgeBandingCostCny + cncProcessingCny).toLocaleString("en")}；五金配件 = ¥${Math.round(hardwareCostCny).toLocaleString("en")}。`,
      `PURエッジバンディング（${r2(edge1m + edge2m)} m）＋CNC加工 = ¥${Math.round(edgeBandingCostCny + cncProcessingCny).toLocaleString("en")}、金物一式 = ¥${Math.round(hardwareCostCny).toLocaleString("en")}。`,
    ),
    isDomesticMarket(market.code)
      ? tr(
          `Domestic factory-direct flat-pack delivery (${market.name.en}): ${flatPackCbm} m³ / ${flatPackWeightKg} kg → ~¥${Math.round(factoryLandedLocal).toLocaleString("en")} incl. domestic logistics & on-site install (0 export customs/duty; showroom retail ref ¥${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}).`,
          `国内工厂平板直发（${market.name["zh-Hans"]}）：约 ${flatPackCbm} m³ / ${flatPackWeightKg} kg，含国内专线物流与上门安装预估 ¥${Math.round(factoryLandedLocal).toLocaleString("en")}（0 出口报关与关税；国内线下展厅参考 ¥${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}）。`,
          `國內工廠平板直發（${market.name["zh-Hant"]}）：約 ${flatPackCbm} m³ / ${flatPackWeightKg} kg，含國內專線物流與上門安裝預估 ¥${Math.round(factoryLandedLocal).toLocaleString("en")}（0 出口報關與關稅；本地展廳訂造參考 ¥${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}）。`,
          `中国国内工場直送（${market.name.ja}）：約 ${flatPackCbm} m³ / ${flatPackWeightKg} kg、国内配送・施工込 約¥${Math.round(factoryLandedLocal).toLocaleString("en")}（輸出通関・関税ゼロ）。`,
        )
      : tr(
          `Flat-pack export estimate to ${market.name.en}: ${flatPackCbm} m³ / ${flatPackWeightKg} kg → landed ~${market.currency} ${Math.round(factoryLandedLocal).toLocaleString("en")} vs local retail ${market.currency} ${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}.`,
          `平板拆装发往${market.name["zh-Hans"]}：约 ${flatPackCbm} m³ / ${flatPackWeightKg} kg，含运税及安装预估到岸 ${market.currency} ${Math.round(factoryLandedLocal).toLocaleString("en")}（当地定制零售参考 ${market.currency} ${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}）。`,
          `平板拆裝發往${market.name["zh-Hant"]}：約 ${flatPackCbm} m³ / ${flatPackWeightKg} kg，連運稅及安裝預估到岸 ${market.currency} ${Math.round(factoryLandedLocal).toLocaleString("en")}（當地訂造零售參考 ${market.currency} ${Math.round(localRetailLowLocal).toLocaleString("en")}–${Math.round(localRetailHighLocal).toLocaleString("en")}）。`,
          `${market.name.ja}向けフラットパック輸送：約 ${flatPackCbm} m³ / ${flatPackWeightKg} kg、輸送・関税・組立込で約 ${market.currency} ${Math.round(factoryLandedLocal).toLocaleString("en")}（現地参考価格 ${market.currency} ${Math.round(localRetailLowLocal).toLocaleString("en")}〜${Math.round(localRetailHighLocal).toLocaleString("en")}）。`,
        ),
  ];

  return {
    market: market.code,
    currency: market.currency,
    perCny: market.perCny,
    projectionAreaM2,
    expandedAreaM2,
    expandedRatio,
    projectionQuoteCny,
    projectionQuoteLocal,
    expandedQuoteCny,
    expandedQuoteLocal,
    factoryDirectCny,
    boardSheetsCostCny,
    edgeBandingCostCny,
    hardwareCostCny,
    cncProcessingCny,
    factoryLandedCny,
    factoryLandedLocal,
    localRetailLowLocal,
    localRetailHighLocal,
    flatPackCbm,
    flatPackWeightKg,
    pitfallAlerts,
    explain,
  };
}
