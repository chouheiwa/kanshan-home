// Stage 2: Unified entrypoint for all 14 indoor material calculators + whole-home auto estimator.
import { tr } from "../electric/labels";
import { fmtArea, unitsOf } from "../units";
import { extractFloorplanMetrics } from "./metrics";
import {
  CALCULATOR_LABELS,
  calcBathroomRemodel,
  calcCarpet,
  calcDrywallCeiling,
  calcElectricalFast,
  calcEpoxyFlooring,
  calcHardwoodFlooring,
  calcKitchenRemodel,
  calcLaminateFlooring,
  calcMarkupContingency,
  calcPaint,
  calcPlumbingFast,
  calcTileFast,
  calcWallpaper,
  calcWaterproofing,
} from "./indoor";
import { moneyStr, resolveMarketRates } from "./pricing";
import {
  CALCULATOR_IDS,
  type CalculatorId,
  type CalculatorInput,
  type CalculatorResult,
  type WholeHomeEstimate,
} from "./types";
import type { Floorplan, Units } from "../types";

export * from "./types";
export * from "./metrics";
export * from "./pricing";
export * from "./indoor";

const RUNNERS: Record<CalculatorId, (input: CalculatorInput) => CalculatorResult> = {
  paint: calcPaint,
  wallpaper: calcWallpaper,
  drywall_ceiling: calcDrywallCeiling,
  tile_fast: calcTileFast,
  laminate_flooring: calcLaminateFlooring,
  hardwood_flooring: calcHardwoodFlooring,
  epoxy_flooring: calcEpoxyFlooring,
  carpet: calcCarpet,
  waterproofing: calcWaterproofing,
  electrical_fast: calcElectricalFast,
  plumbing_fast: calcPlumbingFast,
  kitchen_remodel: calcKitchenRemodel,
  bathroom_remodel: calcBathroomRemodel,
  markup_contingency: calcMarkupContingency,
};

export function runCalculator(id: CalculatorId, input: CalculatorInput): CalculatorResult {
  return RUNNERS[id](input);
}

/**
 * Default whole-home non-overlapping indoor hard-finish bundle (auto-reads Floorplan):
 * paint + drywall_ceiling + tile_fast (wet/living) + laminate_flooring (bedrooms) +
 * waterproofing + electrical_fast + plumbing_fast + markup_contingency.
 * Pass `calculators` to run any specific subset of the 14 calculators.
 */
export function estimateWholeHomeMaterials(opts: {
  fp: Floorplan;
  market?: string;
  units?: Units;
  ceilingH?: number;
  roomIds?: string[];
  calculators?: CalculatorId[];
  tier?: CalculatorInput["tier"];
  coats?: number;
  tilePattern?: CalculatorInput["tilePattern"];
}): WholeHomeEstimate {
  const rates = resolveMarketRates(opts.market ?? "SG");
  const units = opts.units ?? unitsOf({ market: rates.market });
  const metrics = extractFloorplanMetrics(opts.fp, { ceilingH: opts.ceilingH, roomIds: opts.roomIds });

  const requested: CalculatorId[] = opts.calculators?.length
    ? opts.calculators.filter((id) => id !== "markup_contingency" && CALCULATOR_IDS.includes(id))
    : ["paint", "drywall_ceiling", "tile_fast", "waterproofing", "electrical_fast", "plumbing_fast"];

  const baseInput: CalculatorInput = {
    fp: opts.fp,
    roomIds: opts.roomIds,
    market: rates.market,
    units,
    ceilingH: metrics.ceilingH,
    tier: opts.tier,
    coats: opts.coats,
    tilePattern: opts.tilePattern,
  };

  const results = requested.map((id) => runCalculator(id, baseInput));
  const subtotalLow = Math.round(results.reduce((s, r) => s + r.costRange.low, 0));
  const subtotalHigh = Math.round(results.reduce((s, r) => s + r.costRange.high, 0));
  const midBase = Math.round((subtotalLow + subtotalHigh) / 2);
  const markup = calcMarkupContingency({ ...baseInput, baseCostLocal: midBase });
  const grandTotalLow = subtotalLow + markup.costRange.low;
  const grandTotalHigh = subtotalHigh + markup.costRange.high;

  return {
    market: rates.market,
    currency: rates.currency,
    units,
    metrics,
    calculators: results,
    subtotalLow,
    subtotalHigh,
    markup,
    grandTotalLow,
    grandTotalHigh,
    explain: [
      tr(
        `Auto-read ${metrics.rooms.length} room(s) (${fmtArea(metrics.totalFloorAreaM2, units)} floor, ${fmtArea(metrics.totalNetWallAreaM2, units)} net walls after deducting ${fmtArea(metrics.totalOpeningAreaM2, units)} doors/windows).`,
        `已自动读取 ${metrics.rooms.length} 个房间（地面 ${fmtArea(metrics.totalFloorAreaM2, units)}，扣除 ${fmtArea(metrics.totalOpeningAreaM2, units)} 门窗洞后净墙面 ${fmtArea(metrics.totalNetWallAreaM2, units)}）。`,
        `已自動讀取 ${metrics.rooms.length} 個房間（地面 ${fmtArea(metrics.totalFloorAreaM2, units)}，扣除 ${fmtArea(metrics.totalOpeningAreaM2, units)} 門窗洞後淨牆面 ${fmtArea(metrics.totalNetWallAreaM2, units)}）。`,
        `${metrics.rooms.length} 室を自動読取（床 ${fmtArea(metrics.totalFloorAreaM2, units)}、開口 ${fmtArea(metrics.totalOpeningAreaM2, units)} 控除後の正味壁面 ${fmtArea(metrics.totalNetWallAreaM2, units)}）。`,
      ),
      tr(
        `Direct hard-finish subtotal (${results.map((r) => CALCULATOR_LABELS[r.id].en).join(", ")}): ${moneyStr(rates.currency, subtotalLow)}–${moneyStr(rates.currency, subtotalHigh)}; incl. overhead/contingency/tax: ${moneyStr(rates.currency, grandTotalLow)}–${moneyStr(rates.currency, grandTotalHigh)} (sample ranges).`,
        `直接硬装材料与施工小计：${moneyStr(rates.currency, subtotalLow)}–${moneyStr(rates.currency, subtotalHigh)}；含管理费/预备金/税费合计：${moneyStr(rates.currency, grandTotalLow)}–${moneyStr(rates.currency, grandTotalHigh)}（示意区间）。`,
        `直接硬裝材料與施工小計：${moneyStr(rates.currency, subtotalLow)}–${moneyStr(rates.currency, subtotalHigh)}；含管理費/預備金/稅費合計：${moneyStr(rates.currency, grandTotalLow)}–${moneyStr(rates.currency, grandTotalHigh)}（示意區間）。`,
        `直接工事小計：${moneyStr(rates.currency, subtotalLow)}〜${moneyStr(rates.currency, subtotalHigh)}、諸経費・予備費・税込み合計：${moneyStr(rates.currency, grandTotalLow)}〜${moneyStr(rates.currency, grandTotalHigh)}（目安）。`,
      ),
    ],
  };
}
