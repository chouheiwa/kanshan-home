// Stage 2: Unified Priced MEP Engineering BOM (Electrical + Plumbing + optional Underfloor Heating).
// Clean-room native TS inspired by MIT egmalt/house-planner pricing/estimate pipeline.
// Preserves 100% of existing ElectricalPlan & PlumbingPlan smart auto-design and directly feeds renoQuote.ts.
import { tr } from "./electric/labels";
import type { ElectricalPlan } from "./electric/plan";
import type { PlumbingPlan } from "./plumbing/plan";
import type { HeatingPlan } from "./heating/types";
import { fmtQtyUnit, localRange, moneyStr, resolveMarketRates } from "./calculators/pricing";
import { unitsOf } from "./units";
import type { I18n, Lang, Units } from "./types";

export type MepTrade = "electrical" | "plumbing" | "heating";

export type MepBomLine = {
  id: string;
  trade: MepTrade;
  code: string;
  label: I18n;
  qty: number;
  unit: string;
  displayQty: string;
  unitLow: number;
  unitHigh: number;
  totalLow: number;
  totalHigh: number;
  explain: I18n;
};

export type MepBom = {
  market: string;
  currency: string;
  units: Units;
  lines: MepBomLine[];
  subtotals: Record<MepTrade, [number, number]>;
  totalLow: number;
  totalHigh: number;
  explain: I18n[];
  csv: string;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

export function buildMepBom(opts: {
  electrical?: ElectricalPlan | null;
  plumbing?: PlumbingPlan | null;
  heating?: HeatingPlan | null;
  market: string;
  units?: Units;
}): MepBom {
  const rates = resolveMarketRates(opts.market);
  const units = opts.units ?? unitsOf({ market: rates.market });
  const lines: MepBomLine[] = [];

  const add = (
    trade: MepTrade,
    code: string,
    label: I18n,
    qty: number,
    unit: string,
    baseCny: [number, number],
    laborShare: number,
    explain: I18n,
  ) => {
    if (qty <= 0) return;
    const [unitLow, unitHigh] = localRange(rates, baseCny, laborShare);
    lines.push({
      id: `${trade}-${code}`,
      trade,
      code,
      label,
      qty: r1(qty),
      unit,
      displayQty: fmtQtyUnit(qty, unit, units),
      unitLow,
      unitHigh,
      totalLow: Math.round(qty * unitLow),
      totalHigh: Math.round(qty * unitHigh),
      explain,
    });
  };

  // 1. Electrical BOM from ElectricalPlan
  const el = opts.electrical;
  if (el) {
    const t = el.totals;
    if (t.circuits > 0) {
      add(
        "electrical",
        "EL-DB",
        tr(`Distribution board (${t.circuits} circuits, RCCB)`, `强电配电箱与断路器（${t.circuits} 回路，含漏保）`, `強電配電箱與斷路器（${t.circuits} 迴路）`, `分電盤・ブレーカー（${t.circuits} 回路）`),
        1,
        "lot",
        [1200 + t.circuits * 85, 2100 + t.circuits * 140],
        0.4,
        tr(`${t.circuits} circuits, estimated demand ${t.demandA} A at ${el.voltage} V.`, `${t.circuits} 个回路，估算需求 ${t.demandA} A（${el.voltage} V）。`, `${t.circuits} 個迴路，估算需求 ${t.demandA} A。`, `${t.circuits} 回路、推定需要 ${t.demandA} A。`),
      );
    }
    if (t.conduitM > 0) {
      add(
        "electrical",
        "EL-CONDUIT",
        tr("PVC electrical conduit & chasing/trunking", "PVC 穿线管与开槽/明槽安装", "PVC 穿線管與開坑/明槽安裝", "電線管・配線施工"),
        t.conduitM,
        "m",
        [24, 44],
        0.65,
        tr("One dedicated conduit per circuit.", "一管一回路走顶及竖管。", "一管一迴路走頂及豎管。", "1回路1配管で算出。"),
      );
    }
    const totalCableM = r1(Object.values(t.cableM).reduce((s, v) => s + v, 0));
    if (totalCableM > 0) {
      const breakdown = Object.entries(t.cableM).sort((a, b) => Number(a[0]) - Number(b[0])).map(([mm, m]) => `${mm}mm²:${m}m`).join(", ");
      add(
        "electrical",
        "EL-CABLE",
        tr("Flame-retardant copper wire (L/N/PE)", "阻燃铜芯电线（火/零/地三线）", "阻燃銅芯電線（火/零/地三線）", "難燃銅電線（L・N・PE）"),
        totalCableM,
        "m",
        [5.5, 11],
        0.25,
        tr(`Breakdown: ${breakdown}.`, `规格明细：${breakdown}。`, `規格明細：${breakdown}。`, `内訳：${breakdown}。`),
      );
    }
    if (t.boxes > 0) {
      add(
        "electrical",
        "EL-POINTS",
        tr(`Wall switch/socket boxes & faceplates (${t.neutralSwitches} smart-ready)`, `开关插座底盒与面板安装（含 ${t.neutralSwitches} 个零线深盒）`, `開關插座底盒與面板安裝（含 ${t.neutralSwitches} 個零線深盒）`, `スイッチ・コンセントボックス施工（中性線付 ${t.neutralSwitches}）`),
        t.boxes,
        "pts",
        [95, 180],
        0.55,
        tr(`${t.boxes} wall boxes + ${t.junctions} junction boxes.`, `${t.boxes} 个暗装底盒 + ${t.junctions} 个分支接线盒。`, `${t.boxes} 個底盒 + ${t.junctions} 個接線盒。`, `壁ボックス ${t.boxes} 個＋分岐ボックス ${t.junctions} 個。`),
      );
    }
    if (t.cat6M > 0 || t.dataPoints > 0) {
      add(
        "electrical",
        "EL-DATA",
        tr(`Cat6 network cabling & outlets${t.apCount ? ` + ${t.apCount} PoE AP drops` : ""}`, `六类弱电网线与网口${t.apCount ? `（含 ${t.apCount} 个吸顶 AP 点位）` : ""}`, `六類弱電網線與網口${t.apCount ? `（含 ${t.apCount} 個吸頂 AP）` : ""}`, `Cat6 LAN配線・アウトレット（AP ${t.apCount}）`),
        Math.max(t.dataPoints, 1),
        "pts",
        [240, 420],
        0.5,
        tr(`${t.cat6M} m Cat6 routed in independent low-voltage ceiling band.`, `${t.cat6M} m 六类线独立走顶带，与强电分层 ≥ 300mm。`, `${t.cat6M} m 六類線獨立走頂帶。`, `Cat6 ${t.cat6M} m を強電と分離配管。`),
      );
    }
    if (t.refrigerantM > 0) {
      add(
        "electrical",
        "EL-REF",
        tr("Insulated AC refrigerant copper piping", "空调保温冷媒铜管", "冷氣保溫雪種銅喉", "エアコン冷媒断熱銅管"),
        t.refrigerantM,
        "m",
        [140, 240],
        0.45,
        tr("Multi-split / ducted condenser-to-indoor refrigerant trunk.", "多联机/风管机外机至各室内机冷媒铜管。", "多聯機／風管機冷媒銅喉。", "マルチ・ダクト用冷媒配管延長。"),
      );
    }
  }

  // 2. Plumbing BOM from PlumbingPlan
  const pl = opts.plumbing;
  if (pl) {
    const t = pl.totals;
    if (t.coldPipeM > 0) {
      add(
        "plumbing",
        "PL-COLD",
        tr("Cold water PPR DN25 piping (ceiling-routed)", "冷水 PPR DN25 管路（水走顶）", "冷水 PPR DN25 管路（水走頂）", "給水管 PPR DN25（天井配管）"),
        t.coldPipeM,
        "m",
        [52, 88],
        0.55,
        tr("Main cold supply tree routed along ceiling band for easy leak inspection.", "冷水管走顶方便检修与防暗漏。", "冷水管走頂方便檢修。", "点検しやすい天井際給水配管。"),
      );
    }
    if (t.hotPipeM > 0) {
      add(
        "plumbing",
        "PL-HOT",
        tr("Hot water insulated PPR DN20 piping", "热水保温 PPR DN20 管路", "熱水保溫 PPR DN20 管路", "給湯断熱管 PPR DN20"),
        t.hotPipeM,
        "m",
        [58, 98],
        0.55,
        tr("Insulated hot-water branch from heater, ≥ 320 mm below power band.", "热水管加保温套，与强电错层 ≥ 320mm。", "熱水管加保溫套。", "保温材付き給湯配管。"),
      );
    }
    if (t.drain50M > 0) {
      add(
        "plumbing",
        "PL-DR50",
        tr("PVC DN50 branch drainage piping (2% slope)", "PVC DN50 排水支管（2% 坡度）", "PVC DN50 排水支喉（2% 坡度）", "PVC DN50 排水枝管（勾配2%）"),
        t.drain50M,
        "m",
        [55, 95],
        0.65,
        tr("Basin, shower, sink & washer gravity drain branches.", "台盆、淋浴、水槽及洗衣机排水支管。", "洗手盆、淋浴及洗衣機排水支喉。", "洗面・シャワー・シンク排水枝管。"),
      );
    }
    if (t.drain110M > 0) {
      add(
        "plumbing",
        "PL-DR110",
        tr("PVC DN110 soil trunk piping (1.5% slope)", "PVC DN110 主排污干管（1.5% 坡度）", "PVC DN110 主排污幹管（1.5% 坡度）", "PVC DN110 汚水幹線（勾配1.5%）"),
        t.drain110M,
        "m",
        [85, 145],
        0.65,
        tr("Toilet gravity soil pipe to nearest marked drain stack.", "马桶主排污管接入最近立管。", "坐廁排污管接入最近立管。", "トイレ汚水幹線。"),
      );
    }
    if (t.angleValves > 0 || t.floorDrains > 0) {
      add(
        "plumbing",
        "PL-FIT",
        tr(`Valves, floor drains & fittings (${t.angleValves} valves, ${t.floorDrains} drains)`, `角阀、防臭地漏与管件（${t.angleValves} 角阀、${t.floorDrains} 地漏）`, `角閥、防臭地漏與管件（${t.angleValves} 角閥、${t.floorDrains} 地漏）`, `止水栓・排水口・継手（止水栓 ${t.angleValves}・排水口 ${t.floorDrains}）`),
        t.angleValves + t.floorDrains,
        "pcs",
        [65, 120],
        0.35,
        tr(`Includes ${t.tees} tees and ${t.elbows} elbows + hydrostatic pressure test.`, `含 ${t.tees} 个三通、${t.elbows} 个弯头及水路打压测试。`, `含 ${t.tees} 個三通、${t.elbows} 個彎頭及試壓。`, `チーズ ${t.tees}・エルボ ${t.elbows}・水圧試験含む。`),
      );
    }
  }

  // 3. Optional Underfloor Heating BOM from HeatingPlan
  const ht = opts.heating;
  if (ht && ht.enabled && ht.loops.length > 0) {
    const t = ht.totals;
    if (ht.system === "hydronic") {
      add(
        "heating",
        "HT-PEX",
        tr(`PEX-a oxygen-barrier heating pipe (${ht.pattern}, ${ht.spacingMm} mm)`, `阻氧 PEX-a 地暖盘管（${ht.spacingMm} mm 间距）`, `阻氧 PEX-a 地暖盤管（${ht.spacingMm} mm 間距）`, `酸素バリア PEX-a 床暖房管（ピッチ ${ht.spacingMm} mm）`),
        t.pipeLengthM,
        "m",
        [18, 34],
        0.5,
        tr(`${t.loopCount} loop(s) covering ${t.heatedAreaM2} m², total load ${(t.totalHeatLoadW / 1000).toFixed(2)} kW.`, `共 ${t.loopCount} 路，覆盖 ${t.heatedAreaM2} m²，热负荷 ${(t.totalHeatLoadW / 1000).toFixed(2)} kW。`, `共 ${t.loopCount} 路，覆蓋 ${t.heatedAreaM2} m²。`, `${t.loopCount} ループ・${t.heatedAreaM2} m²・熱負荷 ${(t.totalHeatLoadW / 1000).toFixed(2)} kW。`),
      );
      add(
        "heating",
        "HT-MANIFOLD",
        tr(`Brass manifold with flow-meters (${t.manifoldPorts}-port)`, `带流量计分集水器（${t.manifoldPorts} 路）`, `帶流量計分集水器（${t.manifoldPorts} 路）`, `流量計付き床暖房ヘッダー（${t.manifoldPorts} 系統）`),
        1,
        "set",
        [850 + t.manifoldPorts * 140, 1450 + t.manifoldPorts * 220],
        0.35,
        tr(`Balances loop length ratio ${t.balanceRatio}:1.`, `用于调节各路流量平衡（极差比 ${t.balanceRatio}:1）。`, `用於調節各路流量平衡。`, `ループ長比 ${t.balanceRatio}:1 の流量調整用。`),
      );
      add(
        "heating",
        "HT-INSUL",
        tr("XPS insulation boards, reflective film & screed pour", "XPS 保温板、反射膜与豆石混凝土回填", "XPS 保溫板、反射膜與混凝土回填", "断熱ボード・反射シート・モルタル打設"),
        t.insulationM2,
        "m²",
        [68, 118],
        0.55,
        tr(`~${t.insulationM2} m² insulation + ~${t.screedM3} m³ screed (50 mm).`, `保温板约 ${t.insulationM2} m²，回填豆石层约 ${t.screedM3} m³。`, `保溫板約 ${t.insulationM2} m²，回填約 ${t.screedM3} m³。`, `断熱材 ${t.insulationM2} m²・モルタル ${t.screedM3} m³。`),
      );
    } else {
      add(
        "heating",
        "HT-MAT",
        tr("Electric radiant heating mats & sensors", "电地暖发热膜/电缆与温控探头", "電地暖發熱膜／電纜與探頭", "電気式床暖房マット・センサー"),
        t.heatedAreaM2,
        "m²",
        [220, 390],
        0.4,
        tr(`${t.loopCount} zone(s), ${(t.totalHeatLoadW / 1000).toFixed(2)} kW total load.`, `${t.loopCount} 个分区，总负荷 ${(t.totalHeatLoadW / 1000).toFixed(2)} kW。`, `${t.loopCount} 個分區，總負荷 ${(t.totalHeatLoadW / 1000).toFixed(2)} kW。`, `${t.loopCount} ゾーン、計 ${(t.totalHeatLoadW / 1000).toFixed(2)} kW。`),
      );
    }
    if (t.thermostats > 0) {
      add(
        "heating",
        "HT-THERMO",
        tr("Smart room thermostats & actuators", "分室温控器与电热执行器", "分室溫控器與執行器", "各室サーモスタット・アクチュエータ"),
        t.thermostats,
        "pcs",
        [220, 420],
        0.3,
        tr("One programmable thermostat per heated room.", "每个采暖房间独立温控。", "每個採暖房間獨立溫控。", "暖房室ごとに独立温度制御。"),
      );
    }
  }

  const sub = (trade: MepTrade): [number, number] => [
    Math.round(lines.filter((l) => l.trade === trade).reduce((s, l) => s + l.totalLow, 0)),
    Math.round(lines.filter((l) => l.trade === trade).reduce((s, l) => s + l.totalHigh, 0)),
  ];
  const subtotals: Record<MepTrade, [number, number]> = {
    electrical: sub("electrical"),
    plumbing: sub("plumbing"),
    heating: sub("heating"),
  };
  const totalLow = subtotals.electrical[0] + subtotals.plumbing[0] + subtotals.heating[0];
  const totalHigh = subtotals.electrical[1] + subtotals.plumbing[1] + subtotals.heating[1];

  const explain: I18n[] = [
    tr(
      `Unified MEP BOM (${rates.market}): Electrical ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}, Plumbing ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `, Heating ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}. Total: ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)} (sample ranges).`,
      `水电暖通综合清单（${rates.market}）：强弱电 ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}，水路 ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `，地暖 ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}；合计 ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)}（示意区间）。`,
      `水電暖通綜合清單（${rates.market}）：強弱電 ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}，水路 ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `，地暖 ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}；合計 ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)}。`,
      `設備積算BOM（${rates.market}）：電気 ${moneyStr(rates.currency, subtotals.electrical[0])}〜${moneyStr(rates.currency, subtotals.electrical[1])}、給排水 ${moneyStr(rates.currency, subtotals.plumbing[0])}〜${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `、床暖房 ${moneyStr(rates.currency, subtotals.heating[0])}〜${moneyStr(rates.currency, subtotals.heating[1])}` : ""}、計 ${moneyStr(rates.currency, totalLow)}〜${moneyStr(rates.currency, totalHigh)}（目安）。`,
    ),
  ];

  const bom: MepBom = {
    market: rates.market,
    currency: rates.currency,
    units,
    lines,
    subtotals,
    totalLow,
    totalHigh,
    explain,
    csv: "",
  };
  bom.csv = mepBomToCsv(bom, "en");
  return bom;
}

export function mepBomToCsv(bom: MepBom, lang: Lang = "en"): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const header = ["Trade", "Code", "Item", "Qty", "Unit", `Unit Low (${bom.currency})`, `Unit High (${bom.currency})`, `Total Low (${bom.currency})`, `Total High (${bom.currency})`, "Notes"];
  const rows = bom.lines.map((l) => [
    l.trade,
    l.code,
    esc(l.label[lang]),
    String(l.qty),
    esc(l.displayQty),
    String(l.unitLow),
    String(l.unitHigh),
    String(l.totalLow),
    String(l.totalHigh),
    esc(l.explain[lang]),
  ]);
  rows.push(["TOTAL", "", esc("All MEP Trades"), "", "", "", "", String(bom.totalLow), String(bom.totalHigh), esc(`Market: ${bom.market}`)]);
  return [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
}
