// Stage 5: Deterministic carpentry, drywall, lighting & feature-wall BOM with 7-market pricing.
import { tr } from "../electric/labels";
import { MARKETS, findMarket } from "../markets";
import type { I18n } from "../types";
import type {
  CeilingWallBom,
  CeilingWallBomLine,
  FeatureWallGeometry,
  RoomCeilingGeometry,
} from "./types";

const GYPSUM_SHEET_AREA_M2 = 2.88; // Standard 1200 × 2400 mm board
const GYPSUM_WASTE = 1.1;
const SLAT_WASTE = 1.1;
const PANEL_WASTE = 1.08;
const MOLDING_WASTE = 1.1;
const LED_M_PER_DRIVER = 10;

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Local site-labour & material cost multiplier derived deterministically from markets.ts retail/assembly tier. */
function marketWorkMultiplier(marketCode: string): number {
  const code = marketCode.toUpperCase();
  const table: Record<string, number> = {
    SG: 1.65,
    MY: 1.05,
    AU: 2.15,
    JP: 1.95,
    HK: 1.8,
    US: 2.3,
    AE: 1.45,
  };
  if (table[code]) return table[code];
  const m = findMarket(code);
  return m ? r2((m.retail[0] + m.retail[1]) / 3.4) : 1.5;
}

/**
 * Compute deterministic drywall, light-steel keel, curtain-box, LED cove, downlight,
 * wood-slat, accent-panel, molding, and floating-console BOM + 7-market cost range.
 */
export function buildCeilingWallBom(opts: {
  rooms: RoomCeilingGeometry[];
  featureWalls: FeatureWallGeometry[];
  market: string;
}): CeilingWallBom {
  const m = findMarket(opts.market) ?? MARKETS[0];
  const mult = marketWorkMultiplier(m.code);

  let stdNetArea = 0;
  let moistureNetArea = 0;
  let curtainBoxM = 0;
  let coveLedM = 0;
  let downlightCount = 0;
  let acSoffitExtraM = 0;

  for (const r of opts.rooms) {
    if (r.config.moistureResistant) moistureNetArea += r.gypsumNetAreaM2;
    else stdNetArea += r.gypsumNetAreaM2;
    if (r.curtainBox) curtainBoxM += r.curtainBox.lengthM;
    coveLedM += r.covePerimeterM;
    downlightCount += r.downlights.length;
    if (r.config.acSoffitMm > r.config.dropMm) acSoffitExtraM += 2.2;
  }

  const gypsumNetTotal = stdNetArea + moistureNetArea;
  const gypsumAreaM2 = r2(gypsumNetTotal * GYPSUM_WASTE);
  const stdBoards = stdNetArea > 0 ? Math.ceil((stdNetArea * GYPSUM_WASTE) / GYPSUM_SHEET_AREA_M2) : 0;
  const moistureGypsumBoards =
    moistureNetArea > 0 ? Math.ceil((moistureNetArea * GYPSUM_WASTE) / GYPSUM_SHEET_AREA_M2) : 0;
  const gypsumBoards = stdBoards + moistureGypsumBoards;

  // Light-steel keel: ~2.6 m per m² of dropped ceiling + 1.8 m per m of curtain-box/AC soffit framing
  const lightSteelKeelM = r1(
    gypsumNetTotal * 2.6 + curtainBoxM * 1.8 + acSoffitExtraM * 1.8,
  );
  curtainBoxM = r2(curtainBoxM);

  // Feature wall quantities
  let woodSlatCount = 0;
  let woodSlatNetM = 0;
  let accentPanelNetM2 = 0;
  let moldingNetM = 0;
  let floatingConsoleCount = 0;
  let floatingConsoleLinearM = 0;
  let fwLedM = 0;

  for (const fw of opts.featureWalls) {
    woodSlatCount += fw.slatCount;
    woodSlatNetM += fw.slatLinearM;
    accentPanelNetM2 += fw.accentPanelAreaM2;
    moldingNetM += fw.moldingLinearM;
    fwLedM += fw.ledBacklightM;
    if (fw.floatingConsole) {
      floatingConsoleCount += 1;
      floatingConsoleLinearM += fw.floatingConsole.widthM;
    }
  }

  const woodSlatLinearM = r1(woodSlatNetM * SLAT_WASTE);
  const accentPanelAreaM2 = r2(accentPanelNetM2 * PANEL_WASTE);
  const moldingLinearM = r1(moldingNetM * MOLDING_WASTE);
  floatingConsoleLinearM = r2(floatingConsoleLinearM);

  const rawLedM = coveLedM + fwLedM;
  const ledStripM = rawLedM > 0 ? Math.ceil(rawLedM * 2) / 2 : 0;
  const ledDrivers = ledStripM > 0 ? Math.max(1, Math.ceil(ledStripM / LED_M_PER_DRIVER)) : 0;

  // Build itemized lines (base CNY supply+install reference rates scaled by destination market multiplier)
  const lines: CeilingWallBomLine[] = [];
  const pushLine = (
    key: string,
    category: CeilingWallBomLine["category"],
    label: I18n,
    qty: number,
    unit: I18n,
    unitCode: CeilingWallBomLine["unitCode"],
    rateLowCny: number,
    rateHighCny: number,
  ) => {
    if (qty <= 0) return;
    const cnyLow = Math.round(qty * rateLowCny * mult);
    const cnyHigh = Math.round(qty * rateHighCny * mult);
    lines.push({
      key,
      category,
      label,
      qty: r2(qty),
      unit,
      unitCode,
      cnyLow,
      cnyHigh,
      localLow: Math.round(cnyLow * m.perCny),
      localHigh: Math.round(cnyHigh * m.perCny),
    });
  };

  if (stdBoards > 0) {
    pushLine(
      "gypsum_std",
      "ceiling",
      tr("Gypsum boards (1200×2400 mm, 9.5/12 mm)", "纸面石膏板 (1200×2400mm)", "紙面石膏板 (1200×2400mm)", "石膏ボード (1200×2400mm)"),
      stdBoards,
      tr("sheets", "张", "張", "枚"),
      "sheet",
      155,
      235,
    );
  }
  if (moistureGypsumBoards > 0) {
    pushLine(
      "gypsum_moisture",
      "ceiling",
      tr("Moisture-resistant gypsum boards (wet zones)", "防潮绿石膏板（厨卫）", "防潮綠石膏板（廚衛）", "耐水石膏ボード（水回り）"),
      moistureGypsumBoards,
      tr("sheets", "张", "張", "枚"),
      "sheet",
      195,
      285,
    );
  }
  if (lightSteelKeelM > 0) {
    pushLine(
      "light_steel_keel",
      "ceiling",
      tr("Light-steel ceiling keel & hangers", "国标轻钢龙骨及吊杆辅材", "國標輕鋼龍骨及吊桿輔材", "軽量鉄骨（LGS）下地"),
      lightSteelKeelM,
      tr("m", "米", "米", "m"),
      "m",
      32,
      52,
    );
  }
  if (curtainBoxM > 0) {
    pushLine(
      "curtain_box",
      "ceiling",
      tr("Recessed curtain box & plywood backing", "隐藏窗帘盒（含欧松板加固）", "隱藏窗簾盒（含歐松板加固）", "カーテンボックス造作（下地補強込）"),
      curtainBoxM,
      tr("m", "米", "米", "m"),
      "m",
      130,
      210,
    );
  }
  if (ledStripM > 0) {
    pushLine(
      "led_strip",
      "lighting",
      tr("24V COB warm linear LED strip & aluminium profile", "24V COB 线性灯带 + 铝槽", "24V COB 線性燈帶 + 鋁槽", "24V COB間接照明LED＋アルミチャンネル"),
      ledStripM,
      tr("m", "米", "米", "m"),
      "m",
      65,
      115,
    );
  }
  if (ledDrivers > 0) {
    pushLine(
      "led_driver",
      "lighting",
      tr("Constant-voltage LED driver (1 per 10 m)", "线性灯带稳压变压器（每 10 米 1 台）", "線性燈帶穩壓火牛（每 10 米 1 部）", "LED電源ドライバ（10m毎1台）"),
      ledDrivers,
      tr("pcs", "台", "部", "台"),
      "pcs",
      120,
      220,
    );
  }
  if (downlightCount > 0) {
    pushLine(
      "downlights",
      "lighting",
      tr("Anti-glare recessed downlights (cut-out + install)", "深杯防眩嵌入式筒射灯（含开孔安装）", "深杯防眩嵌入式筒射燈（含開孔安裝）", "グレアレス埋込ダウンライト（開口施工込）"),
      downlightCount,
      tr("pcs", "盏", "盞", "灯"),
      "pcs",
      95,
      180,
    );
  }
  if (woodSlatLinearM > 0) {
    pushLine(
      "wood_slats",
      "feature_wall",
      tr("Decorative wood slats (incl. 10% cut waste)", "实木/木饰面格栅条（含 10% 损耗）", "實木/木飾面格柵條（含 10% 損耗）", "木製リブ・ルーバー材（ロス10%込）"),
      woodSlatLinearM,
      tr("m", "米", "米", "m"),
      "m",
      22,
      38,
    );
  }
  if (accentPanelAreaM2 > 0) {
    pushLine(
      "accent_panels",
      "feature_wall",
      tr("Feature-wall accent panels (sintered stone / veneer)", "背景墙岩板 / 护墙板饰面（含 8% 损耗）", "背景牆岩板 / 護牆板飾面（含 8% 損耗）", "アクセントパネル（セラミック・化粧板、ロス8%込）"),
      accentPanelAreaM2,
      tr("m²", "㎡", "㎡", "㎡"),
      "m2",
      320,
      580,
    );
  }
  if (moldingLinearM > 0) {
    pushLine(
      "french_molding",
      "feature_wall",
      tr("French PU / gypsum molding trim (incl. 10% mitre)", "法式 PU / 石膏线框（含 10% 拼角损耗）", "法式 PU / 石膏線框（含 10% 拼角損耗）", "フレンチモールディング材（留めロス10%込）"),
      moldingLinearM,
      tr("m", "米", "米", "m"),
      "m",
      38,
      72,
    );
  }
  if (floatingConsoleCount > 0) {
    pushLine(
      "floating_console",
      "feature_wall",
      tr("Cantilevered floating TV console (steel bracket)", "悬浮电视地台（含预埋钢架）", "懸浮電視地台（含預埋鋼架）", "フロートTVボード（補強金物込）"),
      floatingConsoleLinearM,
      tr("m", "米", "米", "m"),
      "m",
      950,
      1650,
    );
  }

  const sumBy = (pred: (l: CeilingWallBomLine) => boolean): [number, number] => [
    lines.filter(pred).reduce((s, l) => s + l.localLow, 0),
    lines.filter(pred).reduce((s, l) => s + l.localHigh, 0),
  ];

  const totalCnyRange: [number, number] = [
    lines.reduce((s, l) => s + l.cnyLow, 0),
    lines.reduce((s, l) => s + l.cnyHigh, 0),
  ];
  const totalLocalRange: [number, number] = [
    lines.reduce((s, l) => s + l.localLow, 0),
    lines.reduce((s, l) => s + l.localHigh, 0),
  ];
  const ceilingLocalRange = sumBy((l) => l.category === "ceiling" || l.category === "lighting");
  const featureWallLocalRange = sumBy((l) => l.category === "feature_wall");

  const explain: I18n[] = [
    tr(
      `Drywall ceiling: ${r2(gypsumNetTotal)} m² net × 1.10 wastage = ${gypsumAreaM2} m² → ${gypsumBoards} sheets (1200×2400 mm = 2.88 m²/sheet; ${moistureGypsumBoards} moisture-resistant) + ${lightSteelKeelM} m light-steel keel.`,
      `木工吊顶：净展开面积 ${r2(gypsumNetTotal)} ㎡ × 1.10 损耗 = ${gypsumAreaM2} ㎡ → 石膏板 ${gypsumBoards} 张（国标 1.2×2.4m = 2.88㎡/张，其中防潮板 ${moistureGypsumBoards} 张）+ 轻钢龙骨 ${lightSteelKeelM} 米。`,
      `木工吊頂：淨面積 ${r2(gypsumNetTotal)} ㎡ × 1.10 損耗 = ${gypsumAreaM2} ㎡ → 石膏板 ${gypsumBoards} 張（防潮板 ${moistureGypsumBoards} 張）+ 輕鋼龍骨 ${lightSteelKeelM} 米。`,
      `天井造作：正味面積 ${r2(gypsumNetTotal)} ㎡ × ロス1.10 = ${gypsumAreaM2} ㎡ → 石膏ボード ${gypsumBoards} 枚（耐水 ${moistureGypsumBoards} 枚）＋LGS下地 ${lightSteelKeelM} m。`,
    ),
    tr(
      `Lighting & curtains: ${curtainBoxM} m recessed curtain boxes, ${ledStripM} m linear LED strip (${ledDrivers} driver(s) @ 10 m max/driver), and ${downlightCount} recessed downlights.`,
      `窗帘盒与无主灯：隐藏窗帘盒 ${curtainBoxM} 米，线性灯带 ${ledStripM} 米（配 ${ledDrivers} 台变压器，按每 10 米 1 台），嵌入式筒射灯 ${downlightCount} 盏。`,
      `窗簾盒與無主燈：隱藏窗簾盒 ${curtainBoxM} 米，線性燈帶 ${ledStripM} 米（配 ${ledDrivers} 部火牛），嵌入式筒射燈 ${downlightCount} 盞。`,
      `カーテン・照明：カーテンボックス ${curtainBoxM} m、間接照明LED ${ledStripM} m（ドライバ ${ledDrivers} 台）、ダウンライト ${downlightCount} 灯。`,
    ),
    tr(
      `Feature walls (${opts.featureWalls.length}): ${woodSlatCount} wood slats (${woodSlatLinearM} m incl. waste), ${accentPanelAreaM2} m² accent panels, ${moldingLinearM} m molding trim, ${floatingConsoleCount} floating console(s).`,
      `背景墙造型（共 ${opts.featureWalls.length} 面）：木格栅 ${woodSlatCount} 根（含损耗 ${woodSlatLinearM} 米）、岩板/饰面板 ${accentPanelAreaM2} ㎡、法式线框 ${moldingLinearM} 米、悬浮地台 ${floatingConsoleCount} 组。`,
      `背景牆造型（共 ${opts.featureWalls.length} 幅）：木格柵 ${woodSlatCount} 條（含損耗 ${woodSlatLinearM} 米）、岩板/飾面板 ${accentPanelAreaM2} ㎡、法式線框 ${moldingLinearM} 米、懸浮地台 ${floatingConsoleCount} 組。`,
      `アクセントウォール（${opts.featureWalls.length} 面）：木ルーバー ${woodSlatCount} 本（計 ${woodSlatLinearM} m）、パネル ${accentPanelAreaM2} ㎡、モールディング ${moldingLinearM} m、フロートボード ${floatingConsoleCount} 台。`,
    ),
    tr(
      `Market estimate (${m.code} · ${m.currency}, local supply+install factor ×${mult}): ${m.currency} ${totalLocalRange[0].toLocaleString("en")}–${totalLocalRange[1].toLocaleString("en")} (sample range; verify site ceiling slab & beam depth before signing).`,
      `市场估算（${m.code} · ${m.currency}，含本地人工材料系数 ×${mult}）：约 ${m.currency} ${totalLocalRange[0].toLocaleString("en")}–${totalLocalRange[1].toLocaleString("en")}（示意区间，签约前请现场复核梁高与点位）。`,
      `市場估算（${m.code} · ${m.currency}，含本地人工材料系數 ×${mult}）：約 ${m.currency} ${totalLocalRange[0].toLocaleString("en")}–${totalLocalRange[1].toLocaleString("en")}（示意區間）。`,
      `市場目安（${m.code}・${m.currency}、施工係数 ×${mult}）：${m.currency} ${totalLocalRange[0].toLocaleString("en")}〜${totalLocalRange[1].toLocaleString("en")}（概算目安）。`,
    ),
  ];

  return {
    market: m.code,
    currency: m.currency,
    perCny: m.perCny,
    gypsumAreaM2,
    gypsumBoards,
    moistureGypsumBoards,
    lightSteelKeelM,
    curtainBoxM,
    ledStripM,
    ledDrivers,
    downlightCount,
    woodSlatCount,
    woodSlatLinearM,
    accentPanelAreaM2,
    moldingLinearM,
    floatingConsoleCount,
    floatingConsoleLinearM,
    lines,
    totalCnyRange,
    totalLocalRange,
    ceilingLocalRange,
    featureWallLocalRange,
    explain,
  };
}
