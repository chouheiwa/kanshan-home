// Stage 2: 14 clean-room pure-TS indoor renovation material calculators.
// Inspired by MIT estimatorsuite/construction-calculators, rebuilt natively in metric-first TS
// with automatic Floorplan dimension reading, metric/imperial display, 7-market pricing, and 4-language explain formulas.
import { tr } from "../electric/labels";
import { fmtArea, unitsOf } from "../units";
import { extractFloorplanMetrics } from "./metrics";
import { fmtQtyUnit, localRange, moneyStr, resolveMarketRates, type MarketRates } from "./pricing";
import type {
  CalculatorId,
  CalculatorInput,
  CalculatorResult,
  FastTilePattern,
  FloorplanMetrics,
  MaterialLine,
  RemodelTier,
} from "./types";
import type { I18n, Units } from "../types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

export const CALCULATOR_LABELS: Record<CalculatorId, I18n> = {
  paint: tr("Interior Paint & Primer", "室内乳胶漆与底漆", "室內乳膠漆與底漆", "室内塗装・シーラー"),
  wallpaper: tr("Wallpaper & Paste", "壁纸 / 墙布与胶粉", "牆紙 / 牆布與膠粉", "壁紙クロス・糊"),
  drywall_ceiling: tr("Drywall & Suspended Ceiling", "石膏板吊顶与轻钢龙骨", "石膏板假天花與輕鋼龍骨", "石膏ボード・吊り天井"),
  tile_fast: tr("Fast Tile Estimator", "瓷砖快算（含损耗与辅材）", "瓷磚快算（含損耗與輔材）", "タイル概算（ロス・副資材込み）"),
  laminate_flooring: tr("Laminate / Engineered Flooring", "复合 / 实木复合地板", "複合 / 實木複合地板", "複合フローリング"),
  hardwood_flooring: tr("Solid Hardwood Flooring", "实木地板铺装", "實木地板鋪裝", "無垢フローリング"),
  epoxy_flooring: tr("Epoxy / Microcement Floor Coating", "环氧地坪 / 微水泥涂装", "環氧地坪 / 微水泥塗裝", "エポキシ・塗床仕上げ"),
  carpet: tr("Carpet & Underlay", "满铺地毯与底垫", "滿鋪地氈與底墊", "カーペット・アンダーレイ"),
  waterproofing: tr("Wet-Zone Waterproofing", "厨卫防水（含 1.8m 淋浴墙）", "廚衛防水（含 1.8m 淋浴牆）", "水回り防水（浴室1.8m立上げ）"),
  electrical_fast: tr("Electrical Rough-In Estimate", "强弱电布线快算", "強弱電佈線快算", "電気配線概算"),
  plumbing_fast: tr("Plumbing & Repiping Estimate", "冷热排水管路快算", "冷熱排水管路快算", "給排水配管概算"),
  kitchen_remodel: tr("Kitchen Remodel Estimator", "厨房整体翻新估算", "廚房整體翻新估算", "キッチン改修概算"),
  bathroom_remodel: tr("Bathroom Remodel Estimator", "卫生间整体翻新估算", "浴室整體翻新估算", "浴室改修概算"),
  markup_contingency: tr("Markup, Tax & Contingency Summary", "管理费、税费与预备金汇总", "管理費、稅費與預備金匯總", "諸経費・税・予備費まとめ"),
};

function ctxOf(input: CalculatorInput) {
  const rates = resolveMarketRates(input.market ?? "SG");
  const units: Units = input.units ?? unitsOf({ market: rates.market });
  const metrics: FloorplanMetrics | null = input.fp
    ? extractFloorplanMetrics(input.fp, {
        ceilingH: input.ceilingH,
        roomIds: input.roomIds,
        showerWallH: input.showerWallH,
      })
    : null;
  return { rates, units, metrics };
}

function makeLine(
  rates: MarketRates,
  units: Units,
  code: string,
  label: I18n,
  qty: number,
  metricUnit: string,
  baseCny: [number, number],
  laborShare = 0.45,
): MaterialLine {
  const [unitLow, unitHigh] = localRange(rates, baseCny, laborShare);
  return {
    code,
    label,
    qty: r2(qty),
    unit: metricUnit,
    displayQty: fmtQtyUnit(qty, metricUnit, units),
    unitLow,
    unitHigh,
    totalLow: Math.round(qty * unitLow),
    totalHigh: Math.round(qty * unitHigh),
  };
}

function sumMaterials(materials: MaterialLine[], currency: string) {
  return {
    low: Math.round(materials.reduce((s, m) => s + m.totalLow, 0)),
    high: Math.round(materials.reduce((s, m) => s + m.totalHigh, 0)),
    currency,
  };
}

function breakdownFrom(metrics: FloorplanMetrics | null, units: Units, pick: (r: FloorplanMetrics["rooms"][number]) => number) {
  if (!metrics) return undefined;
  return metrics.rooms
    .map((r) => ({ roomId: r.roomId, name: r.roomName, areaM2: r2(pick(r)), areaDisplay: fmtArea(pick(r), units) }))
    .filter((r) => r.areaM2 > 0);
}

// 1. Paint (primer + coats + skim coat/putty)
export function calcPaint(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const coats = Math.max(1, Math.min(4, Math.round(input.coats ?? 2)));
  const includePrimer = input.includePrimer !== false;
  const includeCeiling = input.includeCeiling !== false;
  const dryRooms = metrics ? metrics.rooms.filter((r) => r.kind !== "bathroom" && r.kind !== "balcony") : [];
  const wallM2 = input.wallAreaM2 ?? (metrics ? r2(dryRooms.reduce((s, r) => s + r.netWallAreaM2, 0)) : r2((input.areaM2 ?? 50) * 2.5));
  const ceilM2 = includeCeiling ? (metrics ? r2(dryRooms.reduce((s, r) => s + r.ceilingAreaM2, 0)) : r2(input.areaM2 ?? 0)) : 0;
  const paintAreaM2 = r2(Math.max(0, wallM2 + ceilM2));
  // Standard latex coverage: ~10 m²/L per coat; primer ~11 m²/L; +10% waste
  const primerL = includePrimer ? r1((paintAreaM2 / 11) * 1.1) : 0;
  const topcoatL = r1(((paintAreaM2 * coats) / 10) * 1.1);
  const primerBuckets5L = includePrimer ? Math.ceil(primerL / 5) : 0;
  const topcoatBuckets5L = Math.ceil(topcoatL / 5);
  const puttyBags20kg = Math.ceil((paintAreaM2 * 1.8) / 20); // ~1.8 kg/m² for 2 skim coats

  const materials: MaterialLine[] = [
    ...(includePrimer
      ? [makeLine(rates, units, "PAINT-PRIMER", tr("Alkali-resistant primer (5 L buckets)", "抗碱底漆（5L 桶）", "抗鹼底漆（5L 桶）", "シーラー下塗り（5L缶）"), primerBuckets5L, "buckets", [260, 420], 0.3)]
      : []),
    makeLine(rates, units, "PAINT-TOP", tr(`Interior topcoat ×${coats} coats (5 L buckets)`, `面漆 ×${coats} 遍（5L 桶）`, `面漆 ×${coats} 遍（5L 桶）`, `仕上塗料 ×${coats}回塗り（5L缶）`), topcoatBuckets5L, "buckets", [380, 680], 0.3),
    makeLine(rates, units, "PAINT-PUTTY", tr("Wall putty / skim coat (20 kg bags)", "耐水腻子粉（20kg 袋）", "耐水膩子粉（20kg 袋）", "下地パテ（20kg袋）"), puttyBags20kg, "bags", [45, 75], 0.2),
    makeLine(rates, units, "PAINT-LABOR", tr("Skim-coat sanding & painting labor", "批腻子打磨与滚涂人工", "批灰打磨與滾塗人工", "パテ処理・塗装施工費"), paintAreaM2, "m²", [28, 52], 0.85),
  ];

  const costRange = sumMaterials(materials, rates.currency);
  const explain: I18n[] = [
    tr(
      `Paintable area = ${fmtArea(wallM2, units)} net walls (doors & windows deducted)${includeCeiling ? ` + ${fmtArea(ceilM2, units)} ceilings` : ""} = ${fmtArea(paintAreaM2, units)}.`,
      `涂刷面积 = 扣门窗净墙面 ${fmtArea(wallM2, units)}${includeCeiling ? ` + 顶面 ${fmtArea(ceilM2, units)}` : ""} = ${fmtArea(paintAreaM2, units)}。`,
      `塗刷面積 = 扣門窗淨牆面 ${fmtArea(wallM2, units)}${includeCeiling ? ` + 天花 ${fmtArea(ceilM2, units)}` : ""} = ${fmtArea(paintAreaM2, units)}。`,
      `塗装面積 = 開口控除後壁面 ${fmtArea(wallM2, units)}${includeCeiling ? ` + 天井 ${fmtArea(ceilM2, units)}` : ""} = ${fmtArea(paintAreaM2, units)}。`,
    ),
    tr(
      `Topcoat (${coats} coats @ 10 m²/L + 10% waste): ${fmtQtyUnit(topcoatL, "L", units)} → ${topcoatBuckets5L} × 5L buckets; primer: ${primerBuckets5L} × 5L buckets; putty: ${puttyBags20kg} bags.`,
      `面漆（${coats} 遍，按 10 m²/L + 10% 损耗）：约 ${fmtQtyUnit(topcoatL, "L", units)} → ${topcoatBuckets5L} 桶（5L）；底漆 ${primerBuckets5L} 桶；腻子 ${puttyBags20kg} 袋。`,
      `面漆（${coats} 遍，按 10 m²/L + 10% 損耗）：約 ${fmtQtyUnit(topcoatL, "L", units)} → ${topcoatBuckets5L} 桶（5L）；底漆 ${primerBuckets5L} 桶；膩子 ${puttyBags20kg} 袋。`,
      `上塗り（${coats}回・10m²/L・ロス10%）：${fmtQtyUnit(topcoatL, "L", units)} → 5L缶 ${topcoatBuckets5L}本、下塗り ${primerBuckets5L}本、パテ ${puttyBags20kg}袋。`,
    ),
  ];

  return {
    id: "paint",
    label: CALCULATOR_LABELS.paint,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: paintAreaM2,
    basisAreaDisplay: fmtArea(paintAreaM2, units),
    quantities: { wallM2, ceilM2, paintAreaM2, primerL, topcoatL, primerBuckets5L, topcoatBuckets5L, puttyBags20kg, coats },
    materials,
    costRange,
    explain,
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind !== "bathroom" && r.kind !== "balcony" ? r.netWallAreaM2 + (includeCeiling ? r.ceilingAreaM2 : 0) : 0)),
  };
}

// 2. Wallpaper (pattern-repeat waste)
export function calcWallpaper(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const rollW = Math.max(0.4, Math.min(1.5, input.rollWidthM ?? 0.53));
  const rollL = Math.max(5, Math.min(25, input.rollLengthM ?? 10));
  const repeatM = Math.max(0, Math.min(1.2, (input.patternRepeatCm ?? 32) / 100));
  const ceilingH = input.ceilingH ?? metrics?.ceilingH ?? 2.6;
  const dryRooms = metrics ? metrics.rooms.filter((r) => r.kind === "bedroom" || r.kind === "living") : [];
  const wallM2 = input.wallAreaM2 ?? (metrics ? r2(dryRooms.reduce((s, r) => s + r.netWallAreaM2, 0)) : r2(input.areaM2 ?? 35));
  const stripLen = ceilingH + repeatM + 0.1; // top/bottom trim + pattern match drop
  const stripsPerRoll = Math.max(1, Math.floor(rollL / stripLen));
  const usableM2PerRoll = r2(stripsPerRoll * rollW * ceilingH);
  const rolls = wallM2 > 0 ? Math.ceil((wallM2 / Math.max(1, usableM2PerRoll)) * 1.1) : 0;
  const pastePacks = Math.ceil(rolls / 5);
  const patternWastePct = r1(Math.max(0, (1 - usableM2PerRoll / (rollW * rollL)) * 100));

  const materials: MaterialLine[] = [
    makeLine(rates, units, "WP-ROLL", tr(`Wallpaper rolls (${rollW}m × ${rollL}m)`, `壁纸卷数（${rollW}m × ${rollL}m）`, `牆紙卷數（${rollW}m × ${rollL}m）`, `壁紙ロール（${rollW}m × ${rollL}m）`), rolls, "rolls", [120, 320], 0.2),
    makeLine(rates, units, "WP-PASTE", tr("Glutinous rice adhesive / paste packs", "糯米胶与基膜套装", "糯米膠與基膜套裝", "壁紙用糊・シーラー"), pastePacks, "sets", [45, 85], 0.15),
    makeLine(rates, units, "WP-LABOR", tr("Wallpaper hanging labor", "壁纸铺贴人工", "牆紙鋪貼人工", "クロス施工費"), wallM2, "m²", [25, 55], 0.85),
  ];

  const costRange = sumMaterials(materials, rates.currency);
  return {
    id: "wallpaper",
    label: CALCULATOR_LABELS.wallpaper,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: wallM2,
    basisAreaDisplay: fmtArea(wallM2, units),
    quantities: { wallM2, rolls, stripsPerRoll, usableM2PerRoll, pastePacks, patternWastePct },
    materials,
    costRange,
    explain: [
      tr(
        `Net dry-room wall area ${fmtArea(wallM2, units)} at height ${r2(ceilingH)} m with ${Math.round(repeatM * 100)} cm pattern repeat → ${stripsPerRoll} strips/roll (${usableM2PerRoll} m² usable, ~${patternWastePct}% repeat waste) → ${rolls} rolls (+10% margin).`,
        `干区净墙面积 ${fmtArea(wallM2, units)}，层高 ${r2(ceilingH)} m、对花间距 ${Math.round(repeatM * 100)} cm → 每卷裁 ${stripsPerRoll} 幅（有效 ${usableM2PerRoll} m²，对花损耗约 ${patternWastePct}%）→ 共需 ${rolls} 卷（含 10% 余量）。`,
        `乾區淨牆面積 ${fmtArea(wallM2, units)}，樓底 ${r2(ceilingH)} m、對花間距 ${Math.round(repeatM * 100)} cm → 每卷裁 ${stripsPerRoll} 幅（有效 ${usableM2PerRoll} m²，對花損耗約 ${patternWastePct}%）→ 共需 ${rolls} 卷（含 10% 餘量）。`,
        `居室壁面 ${fmtArea(wallM2, units)}（高さ ${r2(ceilingH)} m、柄リピート ${Math.round(repeatM * 100)} cm）→ 1巻あたり ${stripsPerRoll} 幅（有効 ${usableM2PerRoll} m²、ロス約 ${patternWastePct}%）→ ${rolls} 巻。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "bedroom" || r.kind === "living" ? r.netWallAreaM2 : 0)),
  };
}

// 3. Drywall & Suspended Ceiling
export function calcDrywallCeiling(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const areaM2 = input.areaM2 ?? (metrics ? metrics.totalCeilingAreaM2 : 45);
  const waste = (input.wastePct ?? 10) / 100;
  const sheetArea = 1.2 * 2.4; // 2.88 m² standard gypsum board
  const sheets = areaM2 > 0 ? Math.ceil((areaM2 * (1 + waste)) / sheetArea) : 0;
  const furringM = r1(areaM2 * 2.8); // main + cross light-steel channels
  const jointTapeM = r1(sheets * 3.6);
  const compoundKg = r1(areaM2 * 0.7);
  const screws = Math.ceil(sheets * 45);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "DW-BOARD", tr("Moisture-resistant gypsum boards (1.2×2.4 m)", "耐潮纸面石膏板（1.2×2.4 m）", "耐潮紙面石膏板（1.2×2.4 m）", "石膏ボード（1.2×2.4 m）"), sheets, "sheets", [42, 75], 0.25),
    makeLine(rates, units, "DW-FRAME", tr("Light-steel ceiling furring & hangers", "轻钢龙骨主副骨与吊杆", "輕鋼龍骨主副骨與吊桿", "軽鉄下地材・吊りボルト"), furringM, "m", [14, 24], 0.35),
    makeLine(rates, units, "DW-JOINT", tr("Joint compound & anti-crack tape", "嵌缝石膏与防裂绷带", "嵌縫石膏與防裂繃帶", "ジョイントパテ・メッシュテープ"), Math.max(1, Math.ceil(compoundKg / 10)), "bags", [35, 65], 0.2),
    makeLine(rates, units, "DW-LABOR", tr("Ceiling framing & boarding labor", "吊顶龙骨与封板人工（含 L 型转角）", "假天花龍骨與封板人工（含 L 型轉角）", "天井下地・ボード施工費"), areaM2, "m²", [95, 165], 0.8),
  ];

  const costRange = sumMaterials(materials, rates.currency);
  return {
    id: "drywall_ceiling",
    label: CALCULATOR_LABELS.drywall_ceiling,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), sheets, furringM, jointTapeM, compoundKg, screws },
    materials,
    costRange,
    explain: [
      tr(
        `Ceiling area ${fmtArea(areaM2, units)} + ${Math.round(waste * 100)}% cut waste ÷ 2.88 m²/board = ${sheets} boards, ${fmtQtyUnit(furringM, "m", units)} steel channels, ${screws} drywall screws.`,
        `吊顶面积 ${fmtArea(areaM2, units)}，含 ${Math.round(waste * 100)}% 损耗 ÷ 2.88 m²/张 = ${sheets} 张石膏板，轻钢龙骨 ${fmtQtyUnit(furringM, "m", units)}，自攻螺丝约 ${screws} 颗。`,
        `假天花面積 ${fmtArea(areaM2, units)}，含 ${Math.round(waste * 100)}% 損耗 ÷ 2.88 m²/張 = ${sheets} 張石膏板，輕鋼龍骨 ${fmtQtyUnit(furringM, "m", units)}，螺絲約 ${screws} 粒。`,
        `天井面積 ${fmtArea(areaM2, units)}（ロス ${Math.round(waste * 100)}%）÷ 2.88 m²/枚 = ${sheets} 枚、軽鉄下地 ${fmtQtyUnit(furringM, "m", units)}、ビス ${screws} 本。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => r.ceilingAreaM2),
  };
}

// 4. Fast Tile Estimator
export function calcTileFast(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const pattern: FastTilePattern = input.tilePattern ?? "straight";
  const defaultWaste = pattern === "herringbone" ? 18 : pattern === "diagonal" ? 15 : 10;
  const wastePct = input.wastePct ?? defaultWaste;
  const areaM2 = input.areaM2 ?? (metrics ? metrics.totalFloorAreaM2 : 40);
  const buyAreaM2 = r2(areaM2 * (1 + wastePct / 100));
  const boxArea = 1.44; // 4× 600×600mm tiles
  const boxes = buyAreaM2 > 0 ? Math.ceil(buyAreaM2 / boxArea) : 0;
  const adhesiveBags = Math.ceil(buyAreaM2 / 4.5); // 20kg bag covers ~4.5 m²
  const groutKg = r1(buyAreaM2 * 0.35);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "TILE-BOX", tr(`Porcelain tiles (${pattern}, incl. ${wastePct}% waste)`, `瓷砖主材（${pattern === "straight" ? "正铺" : pattern === "diagonal" ? "斜铺" : "人字拼"}，含 ${wastePct}% 损耗）`, `瓷磚主材（含 ${wastePct}% 損耗）`, `タイル材（ロス ${wastePct}% 込み）`), buyAreaM2, "m²", [95, 220], 0.15),
    makeLine(rates, units, "TILE-ADH", tr("C2 thinset tile adhesive (20 kg bags)", "C2 瓷砖胶（20kg 袋）", "C2 瓷磚膠（20kg 袋）", "タイル接着剤（20kg袋）"), adhesiveBags, "bags", [48, 88], 0.15),
    makeLine(rates, units, "TILE-GROUT", tr("Epoxy grout / joint filler", "环氧美缝 / 勾缝辅材", "環氧美縫 / 掃口輔材", "目地材・シーリング"), Math.max(1, Math.ceil(groutKg / 2)), "packs", [55, 110], 0.25),
    makeLine(rates, units, "TILE-LABOR", tr("Tiling & leveling installation labor", "瓦工铺贴与找平人工", "瓦工鋪貼與找平人工", "タイル施工・下地調整費"), areaM2, "m²", [85, 150], 0.85),
  ];

  return {
    id: "tile_fast",
    label: CALCULATOR_LABELS.tile_fast,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), buyAreaM2, boxes, adhesiveBags, groutKg, wastePct },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Net area ${fmtArea(areaM2, units)} × (1 + ${wastePct}% ${pattern} waste) = ${fmtArea(buyAreaM2, units)} → ${boxes} boxes (~1.44 m²/box), ${adhesiveBags} × 20kg adhesive bags, ${fmtQtyUnit(groutKg, "kg", units)} grout.`,
        `净面积 ${fmtArea(areaM2, units)} × (1 + ${wastePct}% 损耗) = 采购面积 ${fmtArea(buyAreaM2, units)} → 约 ${boxes} 箱（1.44 m²/箱）、瓷砖胶 ${adhesiveBags} 袋、美缝/勾缝料约 ${fmtQtyUnit(groutKg, "kg", units)}。`,
        `淨面積 ${fmtArea(areaM2, units)} × (1 + ${wastePct}% 損耗) = 採購面積 ${fmtArea(buyAreaM2, units)} → 約 ${boxes} 箱、瓷磚膠 ${adhesiveBags} 袋、美縫料約 ${fmtQtyUnit(groutKg, "kg", units)}。`,
        `正味面積 ${fmtArea(areaM2, units)} × (1 + ${wastePct}%) = ${fmtArea(buyAreaM2, units)} → ${boxes} 箱、接着剤 ${adhesiveBags} 袋、目地材 ${fmtQtyUnit(groutKg, "kg", units)}。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => r.floorAreaM2),
  };
}

// 5. Laminate / Engineered Flooring
export function calcLaminateFlooring(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const dryRooms = metrics ? metrics.rooms.filter((r) => r.kind === "bedroom" || r.kind === "living" || r.kind === "other") : [];
  const areaM2 = input.areaM2 ?? (metrics ? r2(dryRooms.reduce((s, r) => s + r.floorAreaM2, 0)) : 45);
  const perimM = input.perimeterM ?? (metrics ? r2(dryRooms.reduce((s, r) => s + r.usableWallLengthM, 0)) : r1(Math.sqrt(areaM2) * 4));
  const wastePct = input.wastePct ?? 8;
  const buyAreaM2 = r2(areaM2 * (1 + wastePct / 100));
  const boxes = buyAreaM2 > 0 ? Math.ceil(buyAreaM2 / 2.1) : 0;
  const underlayRolls = buyAreaM2 > 0 ? Math.ceil(buyAreaM2 / 15) : 0;

  const materials: MaterialLine[] = [
    makeLine(rates, units, "LAM-PLANK", tr(`Laminate / engineered planks (incl. ${wastePct}% waste)`, `复合地板（含 ${wastePct}% 损耗）`, `複合地板（含 ${wastePct}% 損耗）`, `複合フローリング材（ロス ${wastePct}% 込み）`), buyAreaM2, "m²", [110, 240], 0.15),
    makeLine(rates, units, "LAM-PAD", tr("Acoustic & moisture underlay rolls (15 m²)", "防潮静音地垫（15 m²/卷）", "防潮靜音地墊（15 m²/卷）", "防湿・遮音アンダーレイ"), underlayRolls, "rolls", [75, 130], 0.1),
    makeLine(rates, units, "LAM-SKIRT", tr("Matching baseboard / skirting", "配套踢脚线", "配套腳線", "巾木"), perimM, "m", [25, 48], 0.35),
    makeLine(rates, units, "LAM-LABOR", tr("Floating floor installation labor", "地板铺装人工", "地板鋪裝人工", "フローリング施工費"), areaM2, "m²", [32, 62], 0.85),
  ];

  return {
    id: "laminate_flooring",
    label: CALCULATOR_LABELS.laminate_flooring,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), buyAreaM2, boxes, underlayRolls, skirtingM: perimM, wastePct },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Dry-room floor ${fmtArea(areaM2, units)} + ${wastePct}% waste = ${fmtArea(buyAreaM2, units)} (${boxes} boxes @ 2.1 m²/box), ${underlayRolls} underlay rolls, ${fmtQtyUnit(perimM, "m", units)} skirting.`,
        `干区地面 ${fmtArea(areaM2, units)} + ${wastePct}% 损耗 = ${fmtArea(buyAreaM2, units)}（约 ${boxes} 箱），防潮地垫 ${underlayRolls} 卷，踢脚线 ${fmtQtyUnit(perimM, "m", units)}。`,
        `乾區地面 ${fmtArea(areaM2, units)} + ${wastePct}% 損耗 = ${fmtArea(buyAreaM2, units)}（約 ${boxes} 箱），防潮地墊 ${underlayRolls} 卷，腳線 ${fmtQtyUnit(perimM, "m", units)}。`,
        `居室床 ${fmtArea(areaM2, units)} + ${wastePct}% = ${fmtArea(buyAreaM2, units)}（${boxes} 箱）、下地シート ${underlayRolls} 巻、巾木 ${fmtQtyUnit(perimM, "m", units)}。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "bedroom" || r.kind === "living" || r.kind === "other" ? r.floorAreaM2 : 0)),
  };
}

// 6. Solid Hardwood Flooring
export function calcHardwoodFlooring(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const dryRooms = metrics ? metrics.rooms.filter((r) => r.kind === "bedroom" || r.kind === "living") : [];
  const areaM2 = input.areaM2 ?? (metrics ? r2(dryRooms.reduce((s, r) => s + r.floorAreaM2, 0)) : 40);
  const wastePct = input.wastePct ?? 10;
  const buyAreaM2 = r2(areaM2 * (1 + wastePct / 100));
  const boxes = buyAreaM2 > 0 ? Math.ceil(buyAreaM2 / 1.8) : 0;
  const gluePails = Math.ceil(buyAreaM2 / 12);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "HW-WOOD", tr(`Solid hardwood planks (incl. ${wastePct}% waste)`, `实木地板主材（含 ${wastePct}% 损耗）`, `實木地板主材（含 ${wastePct}% 損耗）`, `無垢フローリング材（ロス ${wastePct}% 込み）`), buyAreaM2, "m²", [280, 560], 0.15),
    makeLine(rates, units, "HW-GLUE", tr("Moisture-cure timber adhesive / batten kit", "弹性环保地板胶 / 龙骨辅材", "彈性環保地板膠 / 龍骨輔材", "木質床用接着剤・下地材"), gluePails, "pails", [240, 380], 0.2),
    makeLine(rates, units, "HW-LABOR", tr("Hardwood laying & expansion-gap finishing", "实木铺装与伸缩缝收口人工", "實木鋪裝與伸縮縫收口人工", "無垢床施工・見切り仕上"), areaM2, "m²", [65, 120], 0.85),
  ];

  return {
    id: "hardwood_flooring",
    label: CALCULATOR_LABELS.hardwood_flooring,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), buyAreaM2, boxes, gluePails, wastePct },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Hardwood area ${fmtArea(areaM2, units)} + ${wastePct}% waste = ${fmtArea(buyAreaM2, units)} (${boxes} boxes @ 1.8 m²/box) and ${gluePails} adhesive pails. Leave 8–12 mm perimeter expansion gaps.`,
        `实木面积 ${fmtArea(areaM2, units)} + ${wastePct}% 损耗 = ${fmtArea(buyAreaM2, units)}（约 ${boxes} 箱）与地板胶 ${gluePails} 桶；墙边须留 8–12 mm 伸缩缝。`,
        `實木面積 ${fmtArea(areaM2, units)} + ${wastePct}% 損耗 = ${fmtArea(buyAreaM2, units)}（約 ${boxes} 箱）與地板膠 ${gluePails} 桶；牆邊須留 8–12 mm 伸縮縫。`,
        `無垢床 ${fmtArea(areaM2, units)} + ${wastePct}% = ${fmtArea(buyAreaM2, units)}（${boxes} 箱）、接着剤 ${gluePails} 缶。壁際に 8〜12mm の伸縮目地を確保してください。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "bedroom" || r.kind === "living" ? r.floorAreaM2 : 0)),
  };
}

// 7. Epoxy / Microcement Flooring
export function calcEpoxyFlooring(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const areaM2 = input.areaM2 ?? (metrics ? r2(metrics.rooms.filter((r) => r.kind === "living" || r.kind === "balcony" || r.kind === "other").reduce((s, r) => s + r.floorAreaM2, 0) || metrics.totalFloorAreaM2) : 25);
  const primerKg = r1(areaM2 * 0.2);
  const baseCoatKg = r1(areaM2 * 0.65);
  const topCoatKg = r1(areaM2 * 0.25);
  const totalResinKg = r1(primerKg + baseCoatKg + topCoatKg);
  const kits = Math.max(1, Math.ceil(totalResinKg / 10));

  const materials: MaterialLine[] = [
    makeLine(rates, units, "EPX-KIT", tr("Epoxy / microcement 3-layer resin kits (10 kg)", "环氧/微水泥底中面三层套装（10kg/组）", "環氧/微水泥底中面三層套裝（10kg/組）", "エポキシ塗床3層キット（10kg）"), kits, "kits", [320, 580], 0.2),
    makeLine(rates, units, "EPX-LABOR", tr("Grinding, self-leveling & coating labor", "打磨、自流平找平与刮涂人工", "打磨、自流平找平與刮塗人工", "下地研磨・セルフレベリング・塗布施工"), areaM2, "m²", [90, 180], 0.8),
  ];

  return {
    id: "epoxy_flooring",
    label: CALCULATOR_LABELS.epoxy_flooring,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), primerKg, baseCoatKg, topCoatKg, totalResinKg, kits },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `${fmtArea(areaM2, units)} epoxy system: primer ${fmtQtyUnit(primerKg, "kg", units)} + base ${fmtQtyUnit(baseCoatKg, "kg", units)} + sealer ${fmtQtyUnit(topCoatKg, "kg", units)} = ${fmtQtyUnit(totalResinKg, "kg", units)} (${kits} × 10 kg kits).`,
        `${fmtArea(areaM2, units)} 环氧/微水泥：底涂 ${fmtQtyUnit(primerKg, "kg", units)} + 中涂 ${fmtQtyUnit(baseCoatKg, "kg", units)} + 罩面 ${fmtQtyUnit(topCoatKg, "kg", units)} = ${fmtQtyUnit(totalResinKg, "kg", units)}（${kits} 组）。`,
        `${fmtArea(areaM2, units)} 環氧/微水泥：底塗 ${fmtQtyUnit(primerKg, "kg", units)} + 中塗 ${fmtQtyUnit(baseCoatKg, "kg", units)} + 罩面 ${fmtQtyUnit(topCoatKg, "kg", units)} = ${fmtQtyUnit(totalResinKg, "kg", units)}（${kits} 組）。`,
        `${fmtArea(areaM2, units)} 塗床：プライマー ${fmtQtyUnit(primerKg, "kg", units)} + 主材 ${fmtQtyUnit(baseCoatKg, "kg", units)} + トップ ${fmtQtyUnit(topCoatKg, "kg", units)} = 計 ${fmtQtyUnit(totalResinKg, "kg", units)}（${kits} セット）。`,
      ),
    ],
  };
}

// 8. Carpet & Underlay
export function calcCarpet(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const bedrooms = metrics ? metrics.rooms.filter((r) => r.kind === "bedroom") : [];
  const areaM2 = input.areaM2 ?? (metrics ? r2(bedrooms.reduce((s, r) => s + r.floorAreaM2, 0) || metrics.totalFloorAreaM2) : 28);
  const perimM = input.perimeterM ?? (metrics ? r2(bedrooms.reduce((s, r) => s + r.perimeterM, 0) || metrics.totalPerimeterM) : r1(Math.sqrt(areaM2) * 4));
  const rollWidthM = input.rollWidthCarpetM ?? 3.66;
  const wastePct = input.wastePct ?? 12;
  const buyAreaM2 = r2(areaM2 * (1 + wastePct / 100));
  const rollLinearM = r1(buyAreaM2 / rollWidthM);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "CRP-MAIN", tr(`Broadloom carpet (${rollWidthM} m roll, +${wastePct}% seam waste)`, `满铺地毯（门幅 ${rollWidthM}m，含 ${wastePct}% 拼缝损耗）`, `滿鋪地氈（門幅 ${rollWidthM}m，含 ${wastePct}% 損耗）`, `カーペット本体（幅 ${rollWidthM}m、ロス ${wastePct}% 込み）`), buyAreaM2, "m²", [120, 280], 0.2),
    makeLine(rates, units, "CRP-PAD", tr("High-density acoustic underlay pad", "高密度静音底垫", "高密度靜音底墊", "アンダーレイクッション"), buyAreaM2, "m²", [30, 58], 0.15),
    makeLine(rates, units, "CRP-GRIP", tr("Perimeter tackless gripper strips", "周边倒刺收边条", "周邊倒刺收邊條", "グリッパー材"), perimM, "m", [10, 18], 0.3),
    makeLine(rates, units, "CRP-LABOR", tr("Stretching & seaming installation", "拉紧铺装与拼缝人工", "拉緊鋪裝與拼縫人工", "カーペット張り施工費"), areaM2, "m²", [35, 65], 0.85),
  ];

  return {
    id: "carpet",
    label: CALCULATOR_LABELS.carpet,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), buyAreaM2, rollWidthM, rollLinearM, gripperM: perimM, wastePct },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Bedroom/carpet area ${fmtArea(areaM2, units)} + ${wastePct}% roll-matching waste = ${fmtArea(buyAreaM2, units)} (~${fmtQtyUnit(rollLinearM, "m", units)} off a ${rollWidthM} m roll) + ${fmtQtyUnit(perimM, "m", units)} perimeter gripper.`,
        `地毯面积 ${fmtArea(areaM2, units)} + ${wastePct}% 拼幅损耗 = ${fmtArea(buyAreaM2, units)}（${rollWidthM}m 门幅约 ${fmtQtyUnit(rollLinearM, "m", units)}），周边倒刺条 ${fmtQtyUnit(perimM, "m", units)}。`,
        `地氈面積 ${fmtArea(areaM2, units)} + ${wastePct}% 拼幅損耗 = ${fmtArea(buyAreaM2, units)}（${rollWidthM}m 門幅約 ${fmtQtyUnit(rollLinearM, "m", units)}），周邊收邊條 ${fmtQtyUnit(perimM, "m", units)}。`,
        `カーペット面積 ${fmtArea(areaM2, units)} + ${wastePct}% = ${fmtArea(buyAreaM2, units)}（幅 ${rollWidthM}m で ${fmtQtyUnit(rollLinearM, "m", units)}）、グリッパー ${fmtQtyUnit(perimM, "m", units)}。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "bedroom" ? r.floorAreaM2 : 0)),
  };
}

// 9. Waterproofing (wet zones + 1.8m shower walls)
export function calcWaterproofing(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const showerWallH = input.showerWallH ?? 1.8;
  const areaM2 = input.areaM2 ?? (metrics ? metrics.totalWaterproofAreaM2 : 24);
  const wetRooms = metrics ? metrics.rooms.filter((r) => r.isWetZone) : [];
  const floorM2 = metrics ? r2(wetRooms.reduce((s, r) => s + r.waterproofFloorM2, 0)) : r2(areaM2 * 0.4);
  const wallM2 = metrics ? r2(wetRooms.reduce((s, r) => s + r.waterproofWallM2, 0)) : r2(areaM2 * 0.6);
  // 2 cross-coats polymer-cement slurry @ ~1.8 kg/m² total
  const slurryKg = r1(areaM2 * 1.8 * 1.1);
  const pails20kg = areaM2 > 0 ? Math.ceil(slurryKg / 20) : 0;
  const cornerTapeM = r1(wetRooms.reduce((s, r) => s + r.perimeterM, 0) || Math.sqrt(Math.max(1, areaM2)) * 4);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "WP-SLURRY", tr("Flexible/rigid polymer waterproofing (20 kg kits)", "厨卫通用/柔韧型防水涂料（20kg 桶）", "廚衛通用/柔韌型防水塗料（20kg 桶）", "塗膜防水材（20kgセット）"), pails20kg, "kits", [260, 420], 0.2),
    makeLine(rates, units, "WP-TAPE", tr("Corner & pipe-collar reinforcing mesh tape", "阴角与管根加强网格布/堵漏王", "陰角與管根加強網格布/堵漏王", "入隅・配管貫通部補強テープ"), Math.max(1, Math.ceil(cornerTapeM / 25)), "rolls", [38, 65], 0.15),
    makeLine(rates, units, "WP-LABOR", tr("2-coat cross-brushing & 24–48h flood test", "两遍十字交叉涂刷与 24–48h 闭水试验", "兩遍十字交叉塗刷與 24–48h 試水", "2回塗り施工・24〜48時間湛水試験"), areaM2, "m²", [45, 85], 0.8),
  ];

  return {
    id: "waterproofing",
    label: CALCULATOR_LABELS.waterproofing,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), floorM2, wallM2, showerWallH, slurryKg, pails20kg, cornerTapeM },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Wet zones (${wetRooms.length || 1} room(s)): floor ${fmtArea(floorM2, units)} + walls ${fmtArea(wallM2, units)} (shower zone up to ${showerWallH} m, dry wet-room edges 0.3 m) = ${fmtArea(areaM2, units)} → ${pails20kg} × 20 kg kits (2 cross-coats @ 1.8 kg/m²). Always run a 24–48h flood test before tiling.`,
        `湿区防水（${wetRooms.length || 1} 个空间）：地面 ${fmtArea(floorM2, units)} + 墙面 ${fmtArea(wallM2, units)}（淋浴区刷至 ${showerWallH} m，非淋浴区/厨阳台上翻 0.3 m）= ${fmtArea(areaM2, units)} → 需防水涂料 ${pails20kg} 组（十字两遍，约 1.8 kg/m²）。贴砖前须做 24–48 小时闭水试验。`,
        `濕區防水（${wetRooms.length || 1} 個空間）：地面 ${fmtArea(floorM2, units)} + 牆面 ${fmtArea(wallM2, units)}（淋浴區刷至 ${showerWallH} m，其餘上翻 0.3 m）= ${fmtArea(areaM2, units)} → 需防水塗料 ${pails20kg} 組。貼磚前須做 24–48 小時試水。`,
        `水回り防水（${wetRooms.length || 1}室）：床 ${fmtArea(floorM2, units)} + 壁 ${fmtArea(wallM2, units)}（浴室 ${showerWallH} m 立上げ・他 0.3 m）= 計 ${fmtArea(areaM2, units)} → ${pails20kg} セット。タイル張り前に24〜48時間の湛水試験を実施してください。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => r.waterproofTotalM2),
  };
}

// 10. Electrical Fast Estimator
export function calcElectricalFast(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const areaM2 = input.areaM2 ?? (metrics ? metrics.totalFloorAreaM2 : 85);
  const rooms = metrics ? metrics.rooms.length : Math.max(3, Math.round(areaM2 / 18));
  const sockets = Math.max(10, Math.round(areaM2 * 0.42));
  const lights = Math.max(rooms, Math.round(areaM2 * 0.16));
  const dedicated = Math.max(3, (metrics?.bathroomCount ?? 1) + (metrics?.kitchenCount ?? 1) + Math.min(4, Math.max(1, rooms - 2)));
  const wireM = Math.round(areaM2 * 5.5);

  const materials: MaterialLine[] = [
    makeLine(rates, units, "EL-PTS", tr("Standard socket & lighting points", "普通插座与灯位点位", "普通插座與燈位點位", "一般コンセント・照明ポイント"), sockets + lights, "pts", [180, 320], 0.65),
    makeLine(rates, units, "EL-DED", tr("Dedicated appliance circuits (AC/heater/hob)", "大功率专线（空调/热水器/炉灶）", "大功率專線（冷氣/熱水爐/爐灶）", "専用回路（エアコン・給湯・IH）"), dedicated, "pts", [380, 680], 0.6),
    makeLine(rates, units, "EL-DB", tr("Consumer unit / DB box & RCCB breakers", "强电配电箱与漏保断路器", "強電配電箱與漏電斷路器", "分電盤・漏電ブレーカー"), 1, "lot", [1400, 2600], 0.4),
  ];

  return {
    id: "electrical_fast",
    label: CALCULATOR_LABELS.electrical_fast,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), sockets, lights, dedicated, wireM },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Fast estimate for ${fmtArea(areaM2, units)}: ~${sockets} sockets, ~${lights} lighting points, ~${dedicated} dedicated circuits, ~${fmtQtyUnit(wireM, "m", units)} cable. Run auto_electrical for exact furniture-based circuits.`,
        `${fmtArea(areaM2, units)} 电路快算：约 ${sockets} 个插座、${lights} 个灯位、${dedicated} 路专线、电线约 ${fmtQtyUnit(wireM, "m", units)}。如需精确回路与电压降请用电路自动设计。`,
        `${fmtArea(areaM2, units)} 電路快算：約 ${sockets} 個插座、${lights} 個燈位、${dedicated} 路專線、電線約 ${fmtQtyUnit(wireM, "m", units)}。`,
        `${fmtArea(areaM2, units)} 電気概算：コンセント約 ${sockets}、照明約 ${lights}、専用回路 ${dedicated}、電線約 ${fmtQtyUnit(wireM, "m", units)}。`,
      ),
    ],
  };
}

// 11. Plumbing Fast Estimator
export function calcPlumbingFast(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const areaM2 = input.areaM2 ?? (metrics ? metrics.totalFloorAreaM2 : 85);
  const wetCount = Math.max(1, metrics?.wetRoomCount ?? 2);
  const pprM = r1(wetCount * 18 + areaM2 * 0.25);
  const pvcM = r1(wetCount * 7);
  const valves = wetCount * 4 + 2;

  const materials: MaterialLine[] = [
    makeLine(rates, units, "PL-PPR", tr("Cold & hot PPR piping (supply + install)", "冷热水 PPR 管路（含热熔施工）", "冷熱水 PPR 管路（含熱熔施工）", "給水・給湯配管（材工共）"), pprM, "m", [55, 95], 0.6),
    makeLine(rates, units, "PL-PVC", tr("PVC drainage piping & traps", "PVC 排水管与存水弯", "PVC 排水喉與隔氣彎", "排水管・トラップ"), pvcM, "m", [65, 115], 0.65),
    makeLine(rates, units, "PL-VALVE", tr("Angle valves, floor drains & pressure test", "角阀、防臭地漏与打压测试", "角閥、防臭地漏與試壓", "止水栓・排水口・水圧試験"), valves, "pcs", [55, 105], 0.35),
  ];

  return {
    id: "plumbing_fast",
    label: CALCULATOR_LABELS.plumbing_fast,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), wetRooms: wetCount, pprM, pvcM, valves },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `${wetCount} wet zone(s): ~${fmtQtyUnit(pprM, "m", units)} cold/hot PPR pipe, ~${fmtQtyUnit(pvcM, "m", units)} PVC drain, ${valves} valves/drains. Run auto_plumbing for exact stack-to-fixture slope checks.`,
        `${wetCount} 个涉水空间快算：冷热 PPR 管约 ${fmtQtyUnit(pprM, "m", units)}、PVC 排水管约 ${fmtQtyUnit(pvcM, "m", units)}、角阀地漏约 ${valves} 件。`,
        `${wetCount} 個涉水空間快算：冷熱 PPR 喉約 ${fmtQtyUnit(pprM, "m", units)}、PVC 排水喉約 ${fmtQtyUnit(pvcM, "m", units)}、角閥地漏約 ${valves} 件。`,
        `水回り ${wetCount} 室概算：給水給湯管 ${fmtQtyUnit(pprM, "m", units)}、排水管 ${fmtQtyUnit(pvcM, "m", units)}、止水栓等 ${valves} 点。`,
      ),
    ],
  };
}

// 12. Kitchen Remodel Estimator
export function calcKitchenRemodel(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const tier: RemodelTier = input.tier ?? "mid";
  const tierMult = tier === "economy" ? 0.78 : tier === "premium" ? 1.45 : 1.0;
  const kitchens = metrics ? metrics.rooms.filter((r) => r.kind === "kitchen") : [];
  const areaM2 = input.areaM2 ?? (kitchens.length ? r2(kitchens.reduce((s, r) => s + r.floorAreaM2, 0)) : 8);
  const cabRunM = kitchens.length ? r1(Math.max(2.4, kitchens.reduce((s, r) => s + r.usableWallLengthM, 0) * 0.55)) : r1(Math.max(2.4, Math.sqrt(areaM2) * 1.4));
  const backsplashM2 = r1(cabRunM * 0.65);

  const scale = (rng: [number, number]): [number, number] => [Math.round(rng[0] * tierMult), Math.round(rng[1] * tierMult)];
  const materials: MaterialLine[] = [
    makeLine(rates, units, "KIT-CAB", tr("Kitchen cabinetry & quartz countertop (linear run)", "橱柜地吊柜与石英石台面（延米）", "廚櫃地吊櫃與石英石枱面（延米）", "システムキッチン・天板（間口m）"), cabRunM, "m", scale([2600, 4400]), 0.35),
    makeLine(rates, units, "KIT-TILE", tr("Kitchen floor & backsplash tiling + waterproofing", "厨房地墙砖与地面防水", "廚房地牆磚與地面防水", "キッチン床壁タイル・防水"), r1(areaM2 + backsplashM2), "m²", scale([220, 380]), 0.55),
    makeLine(rates, units, "KIT-MEP", tr("Kitchen sink, tap, hood/hob rough-in & MEP", "水槽龙头、烟灶水电改造与安装", "星盆龍頭、煙灶水電改造與安裝", "シンク・水栓・レンジフード設備工事"), Math.max(1, kitchens.length || 1), "lot", scale([4200, 7500]), 0.45),
  ];

  return {
    id: "kitchen_remodel",
    label: CALCULATOR_LABELS.kitchen_remodel,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), cabRunM, backsplashM2, kitchens: kitchens.length || 1 },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `Kitchen (${tier} tier, ${fmtArea(areaM2, units)}): ~${fmtQtyUnit(cabRunM, "m", units)} cabinet + quartz run, ${fmtArea(backsplashM2, units)} backsplash, waterproofing & appliance MEP allowance.`,
        `厨房翻新（${tier === "economy" ? "经济" : tier === "premium" ? "品质" : "标准"}档，${fmtArea(areaM2, units)}）：约 ${fmtQtyUnit(cabRunM, "m", units)} 橱柜与石英石台面、${fmtArea(backsplashM2, units)} 挡油墙砖及厨电水电预留。`,
        `廚房翻新（${fmtArea(areaM2, units)}）：約 ${fmtQtyUnit(cabRunM, "m", units)} 廚櫃與石英石枱面、${fmtArea(backsplashM2, units)} 牆磚及水電預留。`,
        `キッチン改修（${tier}・${fmtArea(areaM2, units)}）：キャビネット約 ${fmtQtyUnit(cabRunM, "m", units)}、壁タイル ${fmtArea(backsplashM2, units)}、給排水・電気工事一式。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "kitchen" ? r.floorAreaM2 : 0)),
  };
}

// 13. Bathroom Remodel Estimator
export function calcBathroomRemodel(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const tier: RemodelTier = input.tier ?? "mid";
  const tierMult = tier === "economy" ? 0.78 : tier === "premium" ? 1.5 : 1.0;
  const baths = metrics ? metrics.rooms.filter((r) => r.kind === "bathroom") : [];
  const bathCount = Math.max(1, baths.length || 1);
  const areaM2 = input.areaM2 ?? (baths.length ? r2(baths.reduce((s, r) => s + r.floorAreaM2, 0)) : 5);
  const wallFloorM2 = baths.length ? r2(baths.reduce((s, r) => s + r.floorAreaM2 + r.netWallAreaM2, 0)) : r2(areaM2 * 4.5);

  const scale = (rng: [number, number]): [number, number] => [Math.round(rng[0] * tierMult), Math.round(rng[1] * tierMult)];
  const materials: MaterialLine[] = [
    makeLine(rates, units, "BATH-WP", tr("Waterproofing (1.8 m shower wall) & anti-slip tiling", "卫生间防水（含 1.8m 淋浴墙）与防滑地墙砖", "浴室防水（含 1.8m 淋浴牆）與防滑地牆磚", "浴室防水（1.8m立上げ）・防滑タイル"), wallFloorM2, "m²", scale([240, 410]), 0.55),
    makeLine(rates, units, "BATH-SAN", tr("Sanitary ware set (WC, vanity, thermostatic shower, glass screen)", "洁具套装（马桶、浴室柜、花洒、淋浴隔断）", "潔具套裝（坐廁、浴室櫃、花灑、玻璃屏）", "衛生設備一式（便器・洗面台・シャワー・ガラス）"), bathCount, "sets", scale([5500, 11500]), 0.25),
    makeLine(rates, units, "BATH-CEIL", tr("Aluminium ceiling, exhaust heater & plumbing install", "铝扣板吊顶、风暖浴霸与水电安装", "鋁扣板假天花、浴室寶與水電安裝", "防湿天井・浴室換気暖房・設備設置"), bathCount, "lots", scale([2800, 5200]), 0.6),
  ];

  return {
    id: "bathroom_remodel",
    label: CALCULATOR_LABELS.bathroom_remodel,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { areaM2: r2(areaM2), wallFloorM2, bathCount },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `${bathCount} bathroom(s) (${tier} tier, ${fmtArea(areaM2, units)} floor / ${fmtArea(wallFloorM2, units)} wet surfaces): waterproofing, anti-slip tiling, sanitary ware, ceiling & exhaust.`,
        `${bathCount} 间卫生间翻新（${tier === "economy" ? "经济" : tier === "premium" ? "品质" : "标准"}档，地面 ${fmtArea(areaM2, units)} / 墙地合计 ${fmtArea(wallFloorM2, units)}）：含防水、防滑铺贴、洁具隔断及吊顶浴霸。`,
        `${bathCount} 間浴室翻新（地面 ${fmtArea(areaM2, units)} / 牆地合計 ${fmtArea(wallFloorM2, units)}）：含防水、防滑鋪貼、潔具隔斷及天花浴室寶。`,
        `浴室 ${bathCount} 室改修（${tier}・床 ${fmtArea(areaM2, units)} / 施工面 ${fmtArea(wallFloorM2, units)}）：防水・防滑タイル・衛生機器・換気天井込み。`,
      ),
    ],
    roomBreakdown: breakdownFrom(metrics, units, (r) => (r.kind === "bathroom" ? r.floorAreaM2 : 0)),
  };
}

// 14. Markup, Tax & Contingency Summary
export function calcMarkupContingency(input: CalculatorInput): CalculatorResult {
  const { rates, units, metrics } = ctxOf(input);
  const base = Math.max(0, input.baseCostLocal ?? 0);
  const overheadPct = Math.max(0, Math.min(25, input.overheadPct ?? 8));
  const profitPct = Math.max(0, Math.min(25, input.profitPct ?? 5));
  const contingencyPct = Math.max(5, Math.min(25, input.contingencyPct ?? 10));
  const includeTax = input.includeTax !== false;
  const taxPct = includeTax ? r1(rates.salesTax * 100) : 0;

  const mgmtLow = Math.round((base * overheadPct) / 100);
  const mgmtHigh = Math.round((base * (overheadPct + profitPct)) / 100);
  const contLow = Math.round((base * contingencyPct) / 100);
  const contHigh = Math.round((base * Math.min(20, contingencyPct + 5)) / 100);
  const taxLow = Math.round(((base + mgmtLow) * taxPct) / 100);
  const taxHigh = Math.round(((base + mgmtHigh) * taxPct) / 100);

  const line = (code: string, label: I18n, qty: number, unit: string, low: number, high: number): MaterialLine => ({
    code,
    label,
    qty,
    unit,
    displayQty: `${qty}${unit}`,
    unitLow: low,
    unitHigh: high,
    totalLow: low,
    totalHigh: high,
  });

  const materials: MaterialLine[] = [
    line("MK-MGMT", tr(`Contractor management & overhead (${overheadPct}–${overheadPct + profitPct}%)`, `装修管理费与统筹（${overheadPct}–${overheadPct + profitPct}%）`, `裝修管理費與統籌（${overheadPct}–${overheadPct + profitPct}%）`, `現場管理・諸経費（${overheadPct}〜${overheadPct + profitPct}%）`), overheadPct, "%", mgmtLow, mgmtHigh),
    line("MK-CONT", tr(`Recommended homeowner contingency (${contingencyPct}–${Math.min(20, contingencyPct + 5)}%)`, `建议预留增项预备金（${contingencyPct}–${Math.min(20, contingencyPct + 5)}%）`, `建議預留增項預備金（${contingencyPct}–${Math.min(20, contingencyPct + 5)}%）`, `推奨予備費（${contingencyPct}〜${Math.min(20, contingencyPct + 5)}%）`), contingencyPct, "%", contLow, contHigh),
    ...(taxPct > 0
      ? [line("MK-TAX", tr(`Local GST / VAT / sales tax (${taxPct}%)`, `当地消费税 / 增值税（${taxPct}%）`, `當地消費稅 / 增值稅（${taxPct}%）`, `現地消費税・付加価値税（${taxPct}%）`), taxPct, "%", taxLow, taxHigh)]
      : []),
  ];

  const areaM2 = metrics?.totalFloorAreaM2 ?? input.areaM2 ?? 0;
  return {
    id: "markup_contingency",
    label: CALCULATOR_LABELS.markup_contingency,
    market: rates.market,
    currency: rates.currency,
    units,
    basisAreaM2: r2(areaM2),
    basisAreaDisplay: fmtArea(areaM2, units),
    quantities: { baseCostLocal: Math.round(base), overheadPct, profitPct, contingencyPct, taxPct, mgmtLow, mgmtHigh, contLow, contHigh, taxLow, taxHigh },
    materials,
    costRange: sumMaterials(materials, rates.currency),
    explain: [
      tr(
        `On base cost ${moneyStr(rates.currency, base)}: management/overhead ${overheadPct}–${overheadPct + profitPct}% (${moneyStr(rates.currency, mgmtLow)}–${moneyStr(rates.currency, mgmtHigh)}), contingency ${contingencyPct}% (${moneyStr(rates.currency, contLow)}–${moneyStr(rates.currency, contHigh)})${taxPct > 0 ? `, tax ${taxPct}% (${moneyStr(rates.currency, taxLow)}–${moneyStr(rates.currency, taxHigh)})` : ""}.`,
        `基于直接工程费 ${moneyStr(rates.currency, base)}：管理统筹 ${overheadPct}–${overheadPct + profitPct}%（${moneyStr(rates.currency, mgmtLow)}–${moneyStr(rates.currency, mgmtHigh)}），建议预备金 ${contingencyPct}%（${moneyStr(rates.currency, contLow)}–${moneyStr(rates.currency, contHigh)}）${taxPct > 0 ? `，税费 ${taxPct}%（${moneyStr(rates.currency, taxLow)}–${moneyStr(rates.currency, taxHigh)}）` : ""}。`,
        `基於直接工程費 ${moneyStr(rates.currency, base)}：管理統籌 ${overheadPct}–${overheadPct + profitPct}%（${moneyStr(rates.currency, mgmtLow)}–${moneyStr(rates.currency, mgmtHigh)}），預備金 ${contingencyPct}%（${moneyStr(rates.currency, contLow)}–${moneyStr(rates.currency, contHigh)}）${taxPct > 0 ? `，稅費 ${taxPct}%` : ""}。`,
        `直接工事費 ${moneyStr(rates.currency, base)} に対し、諸経費 ${overheadPct}〜${overheadPct + profitPct}%、予備費 ${contingencyPct}%${taxPct > 0 ? `、税 ${taxPct}%` : ""}。`,
      ),
    ],
  };
}
