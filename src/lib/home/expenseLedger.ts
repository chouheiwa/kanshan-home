// Unified Whole-Home Landing Cost Ledger + Actual Expense Tracker (>10% Change-Order Alert) + Multi-Vendor Material Comparison.
// Browser-safe pure TypeScript. Integrates OpeningsBom, RenovationBom, indoor.ts calculators, and ThemeCostBreakdown.

import {
  calcBathroomRemodel,
  calcDrywallCeiling,
  calcElectricalFast,
  calcMarkupContingency,
  calcPaint,
  calcWaterproofing,
} from "./calculators/indoor";
import { resolveMarketRates } from "./calculators/pricing";
import { addDaysIso, diffDaysIso, type ConstructionGanttPlan } from "./constructionTracker";
import {
  EXPENSE_CATEGORIES,
  type ConstructionCommandState,
  type ExpenseCategory,
  type ExpenseEntry,
  type MaterialCategory,
  type MaterialCompareItem,
  type MaterialVendorOption,
  type PaymentKind,
  type ProcurementStatus,
} from "./constructionTypes";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import { findMarket, MARKETS } from "./markets";
import { buildOpeningsBom } from "./openings/calc";
import { buildRenovationBom } from "./renovation";
import { isSoftDecorCategory } from "./renovationStages";
import { computeThemeCostBreakdown } from "./themes/apply";
import { validDate } from "./timeline";
import type { Design, Floorplan, I18n, WallClue } from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, I18n> = {
  demolition: tr("Demolition & Masonry", "拆改砌墙", "拆改砌牆", "解体・間仕切り"),
  mep: tr("MEP (Elec/Plumb/HVAC)", "水电暖通", "水電暖通", "電気・給排水・空調"),
  tiling_waterproof: tr("Tiling & Waterproofing", "瓦工贴砖与防水", "瓦工貼磚與防水", "タイル・防水"),
  carpentry_paint: tr("Ceiling, Putty & Paint", "木工吊顶与油漆辅材", "木工假天花與油漆輔材", "木工天井・塗装"),
  windows_doors: tr("Windows & Doors", "封窗门窗", "封窗門窗", "サッシ・建具"),
  custom_cabinets: tr("Custom Cabinets", "全屋定制", "全屋定制", "造作収納"),
  sanitary_bath: tr("Sanitary & Kitchen Fixtures", "洁具卫浴", "潔具衛浴", "衛生機器・水栓"),
  lighting_switches: tr("Lighting & Switches", "灯具开关", "燈具開關", "照明・スイッチ"),
  soft_decor: tr("Soft Decor, Curtains & Art", "软装布艺与装饰", "軟裝布藝與裝飾", "ソフト装飾・カーテン"),
  appliances: tr("Whole-Home Appliances", "全屋家电", "全屋家電", "家電一式"),
  furniture: tr("Loose Furniture", "活动家具", "活動傢俬", "置き家具"),
  design_supervision: tr("Design, Mgmt & Contingency", "设计监理与管理", "設計監理與管理", "設計・管理・予備費"),
  misc: tr("Haulage & Misc", "杂费搬运", "雜費搬運", "諸雑費・搬入"),
};

export const PAYMENT_KIND_LABELS: Record<PaymentKind, I18n> = {
  deposit: tr("Deposit", "订金", "訂金", "手付金"),
  progress: tr("Progress", "进度款", "進度款", "中間金"),
  final: tr("Final", "尾款", "尾款", "残金"),
  change_order: tr("Change Order", "现场增项", "現場增項", "追加工事"),
};

export const PROCUREMENT_STATUS_LABELS: Record<ProcurementStatus, I18n> = {
  comparing: tr("Comparing", "比价中", "比價中", "比較中"),
  deposit_paid: tr("Deposit Paid", "已下定", "已下訂", "発注済"),
  awaiting_delivery: tr("Awaiting Delivery", "待送货", "待送貨", "納品待ち"),
  installed: tr("Installed", "已进场安装", "已進場安裝", "施工完了"),
};

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, I18n> = {
  tiles: tr("Tiles", "瓷砖", "瓷磚", "タイル"),
  windows: tr("Windows & Glazing", "封窗门窗", "封窗門窗", "サッシ窓"),
  cabinets: tr("Custom Cabinets", "全屋定制", "全屋定制", "造作収納"),
  paint_putty: tr("Paint & Putty", "乳胶漆腻子", "乳膠漆膩子", "塗装・パテ"),
  wooden_doors: tr("Interior Doors", "木门套线", "木門套線", "室内ドア"),
  sanitary: tr("Sanitary Ware", "卫浴洁具", "衛浴潔具", "衛生機器"),
  flooring: tr("Flooring", "木地板", "木地板", "フローリング"),
  soft_decor: tr("Curtains & Soft Decor", "窗帘软装", "窗簾軟裝", "カーテン・装飾"),
  appliances: tr("Appliances", "厨电家电", "廚電家電", "家電"),
  lighting: tr("Lighting & Switches", "灯具开关", "燈具開關", "照明器具"),
  other: tr("Other Materials", "其他主材", "其他主材", "その他建材"),
};

export type BudgetSlotSource =
  | "openings_bom"
  | "renovation_bom"
  | "indoor_calc"
  | "theme_ledger"
  | "allowance"
  | "user_override";

export type CategoryBudgetLine = {
  category: ExpenseCategory;
  label: I18n;
  budgetLocal: number;
  autoBudgetLocal: number;
  source: BudgetSlotSource;
  sourceNote: I18n;
  paidLocal: number;
  changeOrderLocal: number;
  remainingLocal: number;
  overBudget: boolean;
  overrunLocal: number;
  entryCount: number;
};

export type FullLandingBudgetSummary = {
  market: string;
  currency: string;
  areaM2: number;
  categories: CategoryBudgetLine[];
  totalBudgetLocal: number;
  totalPaidLocal: number;
  remainingLocal: number;
  paidPct: number;
  changeOrderLocal: number;
  /** Change orders as % of total paid amount (0-100) */
  changeOrderShareOfPaidPct: number;
  /** Change orders as % of total whole-home budget (0-100) */
  changeOrderShareOfBudgetPct: number;
  /** Red alert when change orders exceed 10% (Zhihu anti-pitfall benchmark) */
  changeOrderAlert: boolean;
  overBudgetCategories: ExpenseCategory[];
  /** Previously missing major buckets explicitly highlighted for transparency */
  newlyCompletedLocal: number;
  openingsBomLocal: number;
  renovationBomLocal: number;
  auxMaterialsCalcLocal: number;
  fixturesAndAppliancesLocal: number;
};

function midOf(range: { low: number; high: number }): number {
  return Math.round((range.low + range.high) / 2);
}

/**
 * Compute the complete, transparent whole-home landing budget (补齐全屋总账) + actual expense reconciliation.
 * Explicitly integrates OpeningsBom, RenovationBom, indoor.ts calculators, and kitchen/bath/appliance slots.
 */
export function summarizeExpenseLedger(
  design: Design,
  fp: (Floorplan & { wallClues?: WallClue[] }) | null | undefined,
  opts: { stateOverride?: ConstructionCommandState; homeName?: string } = {},
): FullLandingBudgetSummary {
  const code = (design.market || "CN").toUpperCase();
  const market = findMarket(code) ?? MARKETS[0];
  const rates = resolveMarketRates(market.code);
  const state = opts.stateOverride ?? design.construction;
  const overrides = state?.ledger?.budgetOverrides ?? {};
  const expenses: ExpenseEntry[] = state?.ledger?.expenses ?? [];

  const areaM2 = fp?.rooms?.length
    ? Math.max(20, r2(fp.rooms.reduce((s, r) => s + r.area, 0)))
    : 90;
  const bathCount = Math.max(1, fp?.rooms?.filter((r) => r.kind === "bathroom").length ?? 1);
  const roomCount = Math.max(3, fp?.rooms?.length ?? 5);

  // 1. Existing theme ledger (MEP, Tiling, Custom Cabinets, Loose Furniture)
  const theme = computeThemeCostBreakdown(design, market.code, undefined, fp ?? undefined, opts.homeName);

  // 2. Openings BOM (Windows / Balcony enclosure)
  const openingsBom = buildOpeningsBom(design.openings, market.code);
  const hasConfiguredOpenings = (design.openings?.items?.length ?? 0) > 0 && openingsBom.totalLocal > 0;
  const fallbackOpeningsLocal = Math.round(
    (Math.max(10, areaM2 * 0.16) * 780) * market.perCny,
  );
  const openingsLocal = hasConfiguredOpenings ? Math.round(openingsBom.totalLocal) : fallbackOpeningsLocal;

  // 3. Renovation BOM (Demolition, new masonry, structural arches/niches/tracks)
  const hasConfiguredReno = Boolean(
    design.renovation &&
      (design.renovation.walls.length > 0 ||
        design.renovation.structural.length > 0 ||
        design.renovation.floorBorders.length > 0 ||
        design.renovation.magneticTracks.length > 0),
  );
  const renoBom = hasConfiguredReno && design.renovation
    ? buildRenovationBom(design.renovation, fp ?? undefined, market.code)
    : null;
  const fallbackDemoLocal = Math.round(
    (design.renovationStatus === "resale" ? areaM2 * 130 : areaM2 * 65) * market.perCny,
  );
  const demolitionLocal =
    renoBom && renoBom.totalHighLocal > 0
      ? Math.round((renoBom.totalLowLocal + renoBom.totalHighLocal) / 2)
      : fallbackDemoLocal;

  // 4. Indoor calculators for paint/putty, drywall ceiling, waterproofing, sanitary, electrical fixtures
  const calcInput = { fp: fp ?? undefined, market: market.code, ceilingH: design.electric?.ceilingH };
  const paintRes = calcPaint(calcInput);
  const drywallRes = calcDrywallCeiling(calcInput);
  const wpRes = calcWaterproofing(calcInput);
  const bathRes = calcBathroomRemodel(calcInput);
  const elecFastRes = calcElectricalFast(calcInput);

  const paintAndDrywallLocal = Math.round(midOf(paintRes.costRange) + midOf(drywallRes.costRange) * 0.6);
  const wpLocal = midOf(wpRes.costRange);
  const tilingAndWpLocal = Math.round(theme.tilingLocal + wpLocal);

  // Extract sanitary ware slot from bathroom_remodel calculator ("BATH-SAN" line) + kitchen sink allowance
  const sanLine = bathRes.materials.find((m) => m.code === "BATH-SAN");
  const sanitaryLocal = sanLine
    ? Math.round((sanLine.totalLow + sanLine.totalHigh) / 2 + 2200 * market.perCny)
    : Math.round((bathCount * 7500 + 2200) * market.perCny);

  // Lighting & switches slot from electrical_fast socket/fixture material scale
  const lightingSwitchesLocal = Math.round(
    Math.max(roomCount * 950, (elecFastRes.quantities.lights ?? 12) * 320 + (elecFastRes.quantities.sockets ?? 35) * 45) *
      market.perCny,
  );

  // Soft decor budget slot (curtains/drapery baseline + any placed rugs/lamps/plants/mirrors)
  const placedSoftDecorCny = (design.placements ?? []).reduce((sum, pl) => {
    const it = findItem(pl.itemId);
    return it && isSoftDecorCategory(it.category) ? sum + it.priceCny : sum;
  }, 0);
  const curtainsBaselineCny = 3600 + areaM2 * 48;
  const softDecorLocal = Math.round((curtainsBaselineCny + placedSoftDecorCny) * market.perCny);

  // Whole-home appliances budget slot (fridge, washer/dryer, kitchen hood/hob/dishwasher, TV/AC allowance)
  const appliancesLocal = Math.round((24000 + Math.max(0, areaM2 - 70) * 160) * market.perCny);

  // Misc (rubbish haulage, floor protection, deep cleaning, moving)
  const miscLocal = Math.round((3200 + areaM2 * 28) * market.perCny);

  // Design, supervision & contingency via calcMarkupContingency (8% overhead + 5% contingency baseline)
  const directBase =
    demolitionLocal +
    theme.mepLocal +
    tilingAndWpLocal +
    paintAndDrywallLocal +
    openingsLocal +
    theme.cabinetsLocal +
    sanitaryLocal +
    lightingSwitchesLocal;
  const markupRes = calcMarkupContingency({
    market: market.code,
    baseCostLocal: directBase,
    overheadPct: 6,
    profitPct: 2,
    contingencyPct: 5,
    includeTax: false,
  });
  const designSupervisionLocal = Math.round(midOf(markupRes.costRange) * 0.55);

  const autoSpecs: Record<ExpenseCategory, { amount: number; source: BudgetSlotSource; note: I18n }> = {
    demolition: {
      amount: demolitionLocal,
      source: renoBom ? "renovation_bom" : "allowance",
      note: renoBom
        ? tr("From Renovation BOM", "来自拆改与造型 BOM", "來自拆改與造型 BOM", "解体・造作BOMより")
        : tr("Estimated by area & home status", "按面积与房况估算", "按面積與房況估算", "面積・築年数より概算"),
    },
    mep: {
      amount: Math.round(theme.mepLocal),
      source: "theme_ledger",
      note: tr("From MEP electrical/plumbing/HVAC BOM", "来自水电暖通 MEP 算量", "來自水電暖通 MEP 算量", "設備MEP積算より"),
    },
    tiling_waterproof: {
      amount: tilingAndWpLocal,
      source: "indoor_calc",
      note: tr("Tiling BOM + Waterproofing calculator", "铺贴 BOM + 厨卫防水算量器", "鋪貼 BOM + 廚衛防水算量器", "タイルBOM＋防水計算"),
    },
    carpentry_paint: {
      amount: paintAndDrywallLocal,
      source: "indoor_calc",
      note: tr("Paint/putty + Drywall ceiling calculators", "乳胶漆腻子 + 吊顶算量器", "乳膠漆膩子 + 吊頂算量器", "塗装パテ＋天井計算"),
    },
    windows_doors: {
      amount: openingsLocal,
      source: hasConfiguredOpenings ? "openings_bom" : "allowance",
      note: hasConfiguredOpenings
        ? tr("From Openings BOM (incl. sashes/glass)", "来自封窗门窗 BOM（含开启扇/玻璃）", "來自封窗門窗 BOM", "開口部BOMより")
        : tr("Estimated window & interior door slot", "封窗与室内木门预算槽位", "封窗與室內木門預算槽位", "サッシ・室内建具概算"),
    },
    custom_cabinets: {
      amount: Math.round(theme.cabinetsLocal),
      source: "theme_ledger",
      note: tr("From Custom Cabinet BOM", "来自全屋定制柜 BOM", "來自全屋定制櫃 BOM", "造作収納BOMより"),
    },
    sanitary_bath: {
      amount: sanitaryLocal,
      source: "indoor_calc",
      note: tr("Sanitary ware & kitchen sink slot", "厨卫洁具预算槽位（可调）", "廚衛潔具預算槽位（可調）", "衛生機器予算枠（調整可）"),
    },
    lighting_switches: {
      amount: lightingSwitchesLocal,
      source: "indoor_calc",
      note: tr("Switches, sockets & lighting fixtures", "开关面板与灯具预算槽位", "開關面板與燈具預算槽位", "スイッチ・照明予算枠"),
    },
    soft_decor: {
      amount: softDecorLocal,
      source: placedSoftDecorCny > 0 ? "theme_ledger" : "allowance",
      note: placedSoftDecorCny > 0
        ? tr("Curtains + 3D rugs, lamps & plants", "窗帘布艺 + 3D 软装摆件清单", "窗簾布藝 + 3D 軟裝擺件清單", "カーテン＋3D装飾品より")
        : tr("Curtains, wall art, rugs & greenery slot", "窗帘布艺、挂画地毯与绿植预算槽位", "窗簾布藝、掛畫地氈與綠植槽位", "カーテン・ラグ・装飾予算枠"),
    },
    appliances: {
      amount: appliancesLocal,
      source: "allowance",
      note: tr("Fridge, washer/dryer, kitchen & AC slot", "全屋家电预算槽位（烟灶冰洗空）", "全屋家電預算槽位", "家電一式予算枠"),
    },
    furniture: {
      amount: Math.round(theme.furnitureLocal),
      source: "theme_ledger",
      note: tr("From 3D furniture landed budget", "来自 3D 活动家具清单", "來自 3D 活動傢俬清單", "3D配置家具予算より"),
    },
    design_supervision: {
      amount: designSupervisionLocal,
      source: "indoor_calc",
      note: tr("Management, supervision & contingency", "管理费、监理与预备金", "管理費、監理與預備金", "管理・監理・予備費"),
    },
    misc: {
      amount: miscLocal,
      source: "allowance",
      note: tr("Debris haulage, protection & deep clean", "清运、保护膜与拓荒保洁", "清運、保護膜與開荒保潔", "搬入・廃材・美装費"),
    },
  };

  // Group expenses by category
  const paidByCat = new Map<ExpenseCategory, { paid: number; changeOrder: number; count: number }>();
  for (const cat of EXPENSE_CATEGORIES) {
    paidByCat.set(cat, { paid: 0, changeOrder: 0, count: 0 });
  }
  for (const e of expenses) {
    const slot = paidByCat.get(e.category);
    if (!slot) continue;
    slot.paid = r2(slot.paid + e.amountLocal);
    if (e.paymentKind === "change_order") {
      slot.changeOrder = r2(slot.changeOrder + e.amountLocal);
    }
    slot.count += 1;
  }

  const categories: CategoryBudgetLine[] = EXPENSE_CATEGORIES.map((cat) => {
    const spec = autoSpecs[cat];
    const hasOverride = typeof overrides[cat] === "number" && Number.isFinite(overrides[cat]);
    const budgetLocal = hasOverride ? Math.max(0, Math.round(overrides[cat]!)) : spec.amount;
    const paidInfo = paidByCat.get(cat)!;
    const remainingLocal = r2(budgetLocal - paidInfo.paid);
    const overBudget = budgetLocal > 0 ? paidInfo.paid > budgetLocal : paidInfo.paid > 0;
    const overrunLocal = overBudget ? r2(paidInfo.paid - budgetLocal) : 0;

    return {
      category: cat,
      label: EXPENSE_CATEGORY_LABELS[cat],
      budgetLocal,
      autoBudgetLocal: spec.amount,
      source: hasOverride ? "user_override" : spec.source,
      sourceNote: hasOverride
        ? tr("Custom budget override", "已手动调整分项预算", "已手動調整分項預算", "手動設定予算")
        : spec.note,
      paidLocal: paidInfo.paid,
      changeOrderLocal: paidInfo.changeOrder,
      remainingLocal,
      overBudget,
      overrunLocal,
      entryCount: paidInfo.count,
    };
  });

  const totalBudgetLocal = Math.round(categories.reduce((s, c) => s + c.budgetLocal, 0));
  const totalPaidLocal = r2(categories.reduce((s, c) => s + c.paidLocal, 0));
  const remainingLocal = r2(totalBudgetLocal - totalPaidLocal);
  const paidPct = totalBudgetLocal > 0 ? Math.round((totalPaidLocal / totalBudgetLocal) * 1000) / 10 : 0;

  const changeOrderLocal = r2(categories.reduce((s, c) => s + c.changeOrderLocal, 0));
  const changeOrderShareOfPaidPct =
    totalPaidLocal > 0 ? Math.round((changeOrderLocal / totalPaidLocal) * 1000) / 10 : 0;
  const changeOrderShareOfBudgetPct =
    totalBudgetLocal > 0 ? Math.round((changeOrderLocal / totalBudgetLocal) * 1000) / 10 : 0;
  const changeOrderAlert = changeOrderShareOfPaidPct > 10 || changeOrderShareOfBudgetPct > 10;

  const overBudgetCategories = categories.filter((c) => c.overBudget).map((c) => c.category);

  const openingsBomLocal = categories.find((c) => c.category === "windows_doors")?.budgetLocal ?? 0;
  const renovationBomLocal = categories.find((c) => c.category === "demolition")?.budgetLocal ?? 0;
  const auxMaterialsCalcLocal = paintAndDrywallLocal + wpLocal;
  const fixturesAndAppliancesLocal =
    (categories.find((c) => c.category === "sanitary_bath")?.budgetLocal ?? 0) +
    (categories.find((c) => c.category === "lighting_switches")?.budgetLocal ?? 0) +
    (categories.find((c) => c.category === "appliances")?.budgetLocal ?? 0);
  const newlyCompletedLocal = openingsBomLocal + renovationBomLocal + fixturesAndAppliancesLocal;

  return {
    market: rates.market,
    currency: rates.currency,
    areaM2,
    categories,
    totalBudgetLocal,
    totalPaidLocal,
    remainingLocal,
    paidPct,
    changeOrderLocal,
    changeOrderShareOfPaidPct,
    changeOrderShareOfBudgetPct,
    changeOrderAlert,
    overBudgetCategories,
    newlyCompletedLocal,
    openingsBomLocal,
    renovationBomLocal,
    auxMaterialsCalcLocal,
    fixturesAndAppliancesLocal,
  };
}

// ---------- Multi-Vendor Material Comparison & Gantt Delay Risk ----------

export type EvaluatedVendorOption = MaterialVendorOption & {
  totalLocal: number;
  isLowest: boolean;
  isSelected: boolean;
};

export type EvaluatedMaterialItem = Omit<MaterialCompareItem, "vendors"> & {
  vendors: EvaluatedVendorOption[];
  selectedVendor?: EvaluatedVendorOption;
  lowestTotalLocal: number;
  highestTotalLocal: number;
  savingsVsHighestLocal: number;
  linkedStageName?: I18n;
  linkedStageStartDate?: string;
  orderDeadlineDate?: string;
  daysUntilDeadline?: number;
  /** Urgent delay alert when still "comparing" close to or past the required lead-time deadline */
  delayRisk: "urgent" | "warn" | "ok";
  delayMessage?: I18n;
};

export type MaterialComparisonSummary = {
  items: EvaluatedMaterialItem[];
  urgentCount: number;
  selectedTotalLocal: number;
  totalSavingsLocal: number;
};

export function evaluateMaterialComparisons(
  items: MaterialCompareItem[],
  gantt?: ConstructionGanttPlan | null,
  asOfDate?: string,
): MaterialComparisonSummary {
  const today = asOfDate && validDate(asOfDate) ? asOfDate : new Date().toISOString().slice(0, 10);
  const stageMap = new Map(gantt?.stages.map((s) => [s.id, s]) ?? []);

  let urgentCount = 0;
  let selectedTotalLocal = 0;
  let totalSavingsLocal = 0;

  const evaluated: EvaluatedMaterialItem[] = items.map((item) => {
    const totals = item.vendors.map((v) => r2(v.unitPriceLocal * v.qty));
    const lowestTotalLocal = totals.length ? Math.min(...totals) : 0;
    const highestTotalLocal = totals.length ? Math.max(...totals) : 0;

    const vendors: EvaluatedVendorOption[] = item.vendors.map((v, i) => ({
      ...v,
      totalLocal: totals[i],
      isLowest: totals.length > 1 && totals[i] === lowestTotalLocal,
      isSelected: item.selectedVendorId === v.id,
    }));

    const selectedVendor = vendors.find((v) => v.isSelected);
    const savingsVsHighestLocal = selectedVendor
      ? Math.max(0, r2(highestTotalLocal - selectedVendor.totalLocal))
      : 0;
    if (selectedVendor) {
      selectedTotalLocal = r2(selectedTotalLocal + selectedVendor.totalLocal);
      totalSavingsLocal = r2(totalSavingsLocal + savingsVsHighestLocal);
    }

    const stage = stageMap.get(item.linkedStageId);
    const linkedStageStartDate = stage?.startDate;
    const orderDeadlineDate = linkedStageStartDate
      ? addDaysIso(linkedStageStartDate, -item.leadDaysBeforeStage)
      : undefined;
    const daysUntilDeadline = orderDeadlineDate ? diffDaysIso(today, orderDeadlineDate) : undefined;

    let delayRisk: "urgent" | "warn" | "ok" = "ok";
    let delayMessage: I18n | undefined;

    if (item.status === "comparing" && stage && !stage.skipped && stage.status !== "passed" && daysUntilDeadline !== undefined) {
      if (daysUntilDeadline <= 3) {
        delayRisk = "urgent";
        urgentCount += 1;
        delayMessage =
          daysUntilDeadline < 0
            ? tr(
                `Overdue by ${Math.abs(daysUntilDeadline)}d — order now to avoid delaying ${stage.shortName.en}!`,
                `已超下单截止日 ${Math.abs(daysUntilDeadline)} 天，即将误工未下单（关联：${stage.shortName["zh-Hans"]}）！`,
                `已超下單截止日 ${Math.abs(daysUntilDeadline)} 天，即將誤工未下單（關聯：${stage.shortName["zh-Hant"]}）！`,
                `発注期限を${Math.abs(daysUntilDeadline)}日超過・工期遅延リスク（${stage.shortName.ja}）`,
              )
            : tr(
                `Order within ${daysUntilDeadline}d before ${stage.shortName.en} starts!`,
                `距下单截止仅剩 ${daysUntilDeadline} 天，即将误工未下单（关联：${stage.shortName["zh-Hans"]}）！`,
                `距下單截止僅剩 ${daysUntilDeadline} 天，即將誤工未下單（關聯：${stage.shortName["zh-Hant"]}）！`,
                `発注期限まで残り${daysUntilDeadline}日・遅延注意（${stage.shortName.ja}）`,
              );
      } else if (daysUntilDeadline <= 10) {
        delayRisk = "warn";
        delayMessage = tr(
          `Order by ${orderDeadlineDate} (${daysUntilDeadline}d left) for ${stage.shortName.en}.`,
          `建议 ${orderDeadlineDate} 前下单（剩 ${daysUntilDeadline} 天，保障${stage.shortName["zh-Hans"]}进场）`,
          `建議 ${orderDeadlineDate} 前下單（剩 ${daysUntilDeadline} 天）`,
          `${orderDeadlineDate} までに発注推奨（残り${daysUntilDeadline}日）`,
        );
      }
    }

    return {
      ...item,
      vendors,
      selectedVendor,
      lowestTotalLocal,
      highestTotalLocal,
      savingsVsHighestLocal,
      linkedStageName: stage?.shortName,
      linkedStageStartDate,
      orderDeadlineDate,
      daysUntilDeadline,
      delayRisk,
      delayMessage,
    };
  });

  return {
    items: evaluated,
    urgentCount,
    selectedTotalLocal,
    totalSavingsLocal,
  };
}

/** One-click "选定此家" helper: picks vendor and automatically moves status from comparing -> deposit_paid. */
export function selectMaterialVendor(
  items: MaterialCompareItem[],
  itemId: string,
  vendorId: string,
): MaterialCompareItem[] {
  return items.map((it) => {
    if (it.id !== itemId) return it;
    if (!it.vendors.some((v) => v.id === vendorId)) return it;
    return {
      ...it,
      selectedVendorId: vendorId,
      status: it.status === "comparing" ? "deposit_paid" : it.status,
    };
  });
}
