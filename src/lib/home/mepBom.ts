// Stage 2 + Item #133: Unified Priced MEP Engineering BOM (Electrical + Plumbing + HVAC + Smart + optional Underfloor Heating).
// Clean-room native TS inspired by MIT egmalt/house-planner pricing/estimate pipeline.
// Preserves 100% of existing ElectricalPlan & PlumbingPlan smart auto-design and feeds both renoQuote.ts and Whole-Home Budget.
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import { electricalPlan, type ElectricalPlan } from "./electric/plan";
import { heatingPlan } from "./heating";
import type { HeatingPlan } from "./heating/types";
import { computeHvacPlan, type HvacPlan } from "./hvac";
import { resolveMepStandard } from "./mep/standards";
import { plumbingPlan, type PlumbingPlan } from "./plumbing/plan";
import { fmtQtyUnit, localRange, moneyStr, resolveMarketRates } from "./calculators/pricing";
import { unitsOf } from "./units";
import type { Design, Floorplan, I18n, Lang, MepRegionCode, Units } from "./types";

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
  standardRegion: MepRegionCode;
  lines: MepBomLine[];
  subtotals: Record<MepTrade, [number, number]>;
  totalLow: number;
  totalHigh: number;
  explain: I18n[];
  csv: string;
};

export type MepBomResult = MepBom;

export type MepBudgetLocalResult = {
  mepLocal: number;
  mepLowLocal: number;
  mepHighLocal: number;
  bom: MepBomResult;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Regional base CNY unit ranges for wall switches/sockets (material + faceplate + install). */
function regionalPointRateCny(region: MepRegionCode): { range: [number, number]; specLabel: I18n } {
  switch (region) {
    case "HK":
      return {
        range: [135, 240],
        specLabel: tr("BS 1363 13A switched/fused boxes & faceplates", "英式 BS 1363 13A 带开关防溅底盒面板", "英式 BS 1363 13A 帶掣底盒面板", "BS 1363 13A スイッチ付コンセント施工"),
      };
    case "SG":
      return {
        range: [125, 220],
        specLabel: tr("BS 1363 13A HDB pattress boxes & faceplates", "新加坡 BS 1363 13A 明/暗装底盒面板", "新加坡 BS 1363 13A 底盒面板", "シンガポール BS 1363 13A ボックス施工"),
      };
    case "MO":
      return {
        range: [120, 210],
        specLabel: tr("CEM BS 1363 13A boxes & faceplates", "澳门 CEM 英标 13A 开关插座面板", "澳門 CEM 英標 13A 開關插座面板", "マカオ CEM 13A スイッチ・コンセント施工"),
      };
    case "JP":
      return {
        range: [115, 205],
        specLabel: tr("JIS C 0303 switches/outlets & ceiling rosettes", "日式 JIS C 0303 面板与引挂吸顶底座", "日式 JIS C 0303 面板與引掛吸頂底座", "JIS C 0303 スイッチ・コンセント・引掛シーリング"),
      };
    case "US":
    case "AU":
      return {
        range: [125, 220],
        specLabel: tr("Regional code-compliant boxes & faceplates", "当地规范开关插座底盒与面板", "當地規範開關插座底盒與面板", "現地規格スイッチ・コンセント施工"),
      };
    default:
      return {
        range: [95, 180],
        specLabel: tr("GB 2099 86-type switch/socket boxes & faceplates", "国标 86 型开关插座底盒与面板", "國標 86 型開關插座底盒與面板", "中国国標 86型スイッチ・コンセント施工"),
      };
  }
}

/** Regional electrical licensing / commissioning & testing allowance (base CNY). */
function regionalCertSpec(region: MepRegionCode): { range: [number, number]; label: I18n; explain: I18n } {
  switch (region) {
    case "HK":
      return {
        range: [1800, 3000],
        label: tr("EMSD WR1 certification & WSD copper pressure test", "香港机电署 WR1 完工证明与水务署铜喉试压", "香港機電署 WR1 完工證明與水務署銅喉試壓", "香港 EMSD WR1 証明・WSD 銅管耐圧試験"),
        explain: tr("Registered Electrical Worker (REW) WR1 test & WSD GA 2.0 commissioning.", "含注册电业工程人员 WR1 检测验收及无铅铜喉试压。", "含註冊電業工程人員 WR1 檢測及無鉛銅喉試壓。", "登録電気技術者 WR1 検査および無鉛銅管耐圧試験。"),
      };
    case "SG":
      return {
        range: [1500, 2500],
        label: tr("EMA LEW endorsement & PUB SS 636 inspection", "新加坡 EMA 持牌电工 (LEW) 签署与 PUB 验收", "新加坡 EMA 持牌電工 (LEW) 簽署與 PUB 驗收", "シンガポール EMA LEW 承認・PUB 検査"),
        explain: tr("Licensed Electrical Worker testing, HDB surface trunking check & PUB compliance.", "含 EMA LEW 电气检测签署、HDB 免开槽合规核验及 PUB 给水检验。", "含 EMA LEW 電氣檢測簽署及 PUB 給水檢驗。", "EMA公認電気技術者検査およびPUB給水適合確認。"),
      };
    case "JP":
      return {
        range: [1200, 2100],
        label: tr("Licensed electrician (JIS/JEAC) test & header pressure check", "日本二种电工绝缘接地测试与分水器试压", "日本二種電工絕緣接地測試與分水器試壓", "第二種電気工事士 絶縁接地試験・ヘッダー耐圧検査"),
        explain: tr("JEAC 8001 insulation/grounding test and header manifold leak verification.", "按日本内线规程进行绝缘电阻测试与双层鞘管分水器试压。", "按日本內線規程進行絕緣測試與分水器試壓。", "JEAC 8001 絶縁・接地測定およびヘッダー配管耐圧確認。"),
      };
    case "MO":
      return {
        range: [1300, 2200],
        label: tr("CEM electrical inspection & DSSCU plumbing acceptance", "澳门澳电 (CEM) 检测与 DSSCU 给排水验收", "澳門澳電 (CEM) 檢測與 DSSCU 給排水驗收", "マカオ CEM 電気検査・DSSCU 給排水検査"),
        explain: tr("CEM circuit commissioning and DSSCU drainage/pressure compliance check.", "含澳电回路检测及工务局供排水试压闭水验收。", "含澳電迴路檢測及工務局供排水驗收。", "CEM回路検査およびDSSCU給排水適合確認。"),
      };
    case "US":
    case "AU":
      return {
        range: [1600, 2800],
        label: tr("Licensed MEP permit inspection & commissioning", "当地持牌水电验收与合规检测", "當地持牌水電驗收與合規檢測", "現地有資格者 設備検査・試運転"),
        explain: tr("Code-compliant RCD/GFCI trip testing, grounding & pressure test sign-off.", "含漏保跳闸测试、接地电阻与水路打压签认。", "含漏保跳閘測試與水路打壓簽認。", "漏電遮断・接地・水圧試験の最終確認。"),
      };
    default:
      return {
        range: [450, 800],
        label: tr("GB 50303 electrical test & 0.8 MPa PPR hydro-test", "国标 GB 50303 绝缘检测与 PPR 0.8MPa 打压验收", "國標 GB 50303 絕緣檢測與 PPR 0.8MPa 試壓驗收", "GB 50303 電気絶縁試験・0.8MPa 耐圧試験"),
        explain: tr("Insulation resistance check, RCD trip verification & 30-min 0.8 MPa PPR test.", "含强弱电摇测绝缘、漏保测试与 PPR 30 分钟 0.8MPa 试压留档。", "含絕緣搖測、漏保測試與 0.8MPa 試壓留檔。", "絶縁抵抗測定・漏電テスト・0.8MPa水圧試験。"),
      };
  }
}

/** Regional plumbing cold/hot pipe unit rates (base CNY/m) and labels. */
function regionalPlumbingPipeSpec(region: MepRegionCode): {
  coldRange: [number, number];
  hotRange: [number, number];
  coldLabel: I18n;
  hotLabel: I18n;
  coldExplain: I18n;
  hotExplain: I18n;
} {
  switch (region) {
    case "HK":
      return {
        coldRange: [88, 148],
        hotRange: [98, 165],
        coldLabel: tr("WSD GA 2.0 lead-free copper cold water piping", "香港 WSD GA 2.0 无铅冷水铜喉", "香港 WSD GA 2.0 無鉛冷水銅喉", "香港 WSD GA 2.0 無鉛銅給水管"),
        hotLabel: tr("WSD GA 2.0 insulated lead-free copper hot piping", "香港 WSD GA 2.0 保温无铅热水铜喉", "香港 WSD GA 2.0 保溫無鉛熱水銅喉", "香港 WSD GA 2.0 断熱無鉛銅給湯管"),
        coldExplain: tr("BS EN 1057 lead-free copper supply complying with WSD GA 2.0.", "符合香港水务署 GA 2.0 规范的无铅铜喉及铜配件。", "符合香港水務署 GA 2.0 規範嘅無鉛銅喉。", "香港WSD GA 2.0適合の無鉛銅管施工。"),
        hotExplain: tr("Insulated copper hot branch routed above cold line.", "热水铜喉加装闭孔保温棉，热上冷下防结露。", "熱水銅喉加裝保溫棉，熱上冷下防結露。", "断熱材巻きの無鉛銅給湯配管。"),
      };
    case "SG":
      return {
        coldRange: [58, 96],
        hotRange: [64, 106],
        coldLabel: tr("PUB SS 636 copper/stainless cold water piping", "新加坡 PUB SS 636 合规冷水管路（明装/包管）", "新加坡 PUB SS 636 合規冷水管路", "シンガポール PUB SS 636 給水配管"),
        hotLabel: tr("PUB SS 636 insulated hot water piping", "新加坡 PUB SS 636 保温热水管路", "新加坡 PUB SS 636 保溫熱水管路", "シンガポール PUB SS 636 断熱給湯配管"),
        coldExplain: tr("PUB-approved exposed/boxed-up cold supply with inspection access.", "符合 PUB SS 636 规范，免暗埋开槽并预留检修口。", "符合 PUB SS 636 規範，預留檢修口。", "PUB SS 636準拠の露出・ボックス点検対応配管。"),
        hotExplain: tr("Insulated hot-water branch from storage/instant heater.", "热水保温支管，与强电错层敷设。", "熱水保溫支管，與強電錯層敷設。", "断熱材付き給湯分岐配管。"),
      };
    case "JP":
      return {
        coldRange: [62, 104],
        hotRange: [68, 114],
        coldLabel: tr("JP Header-Star blue-sheath PEX-13A cold piping", "日本双层鞘管 PEX-13A 蓝管星型冷水直达", "日本雙層鞘管 PEX-13A 藍管星型冷水直達", "さや管ヘッダー工法 青鞘 PEX-13A 給水管"),
        hotLabel: tr("JP Header-Star pink-sheath PEX-13A hot piping", "日本双层鞘管 PEX-13A 红管星型热水直达", "日本雙層鞘管 PEX-13A 紅管星型熱水直達", "さや管ヘッダー工法 桃鞘 PEX-13A 給湯管"),
        coldExplain: tr("Joint-free pullable PEX-13A inside corrugated sheath from central header.", "分水器至终端全程无中间接头，后期可抽换维修。", "分水器至終端全程無中間接頭，日後可抽換。", "ヘッダーから各器具まで中間継手なしの架橋ポリエチレン管。"),
        hotExplain: tr("Dedicated insulated pink-sheath hot-water PEX-13A branch per fixture.", "各热用水点独立一根红鞘保温支管直达。", "各熱用水點獨立一根紅鞘支管直達。", "各給湯箇所へ独立直結の桃鞘架橋ポリエチレン管。"),
      };
    case "MO":
      return {
        coldRange: [72, 122],
        hotRange: [80, 134],
        coldLabel: tr("DSSCU copper/PPR cold water supply piping", "澳门 DSSCU 规范铜/PPR 冷水管路", "澳門 DSSCU 規範銅/PPR 冷水管路", "マカオ DSSCU 規格 給水管"),
        hotLabel: tr("DSSCU insulated hot water supply piping", "澳门 DSSCU 保温热水管路", "澳門 DSSCU 保溫熱水管路", "マカオ DSSCU 断熱給湯管"),
        coldExplain: tr("Compliant with Macau DSSCU water supply technical regulation.", "符合澳门供排水技术规章要求。", "符合澳門供排水技術規章要求。", "マカオDSSCU給排水技術規程準拠。"),
        hotExplain: tr("Insulated hot supply routed above cold water line.", "保温热水支管，热上冷下分层敷设。", "保溫熱水支管，熱上冷下分層敷設。", "断熱給湯分岐配管。"),
      };
    default:
      return {
        coldRange: [52, 88],
        hotRange: [58, 98],
        coldLabel: tr("Cold water PPR DN25 piping (ceiling-routed)", "冷水 PPR DN25 管路（水走顶）", "冷水 PPR DN25 管路（水走頂）", "給水管 PPR DN25（天井配管）"),
        hotLabel: tr("Hot water insulated PPR DN20 piping", "热水保温 PPR DN20 管路", "熱水保溫 PPR DN20 管路", "給湯断熱管 PPR DN20"),
        coldExplain: tr("Main cold supply tree routed along ceiling band for easy leak inspection.", "冷水管走顶方便检修与防暗漏。", "冷水管走頂方便檢修。", "点検しやすい天井際給水配管。"),
        hotExplain: tr("Insulated hot-water branch from heater, ≥ 320 mm below power band.", "热水管加保温套，与强电错层 ≥ 320mm。", "熱水管加保溫套。", "保温材付き給湯配管。"),
      };
  }
}

export function buildMepBom(opts: {
  electrical?: ElectricalPlan | null;
  plumbing?: PlumbingPlan | null;
  heating?: HeatingPlan | null;
  hvac?: HvacPlan | null;
  market: string;
  units?: Units;
}): MepBom {
  const rates = resolveMarketRates(opts.market);
  const units = opts.units ?? unitsOf({ market: rates.market });
  const region: MepRegionCode =
    opts.electrical?.standardRegion ??
    opts.plumbing?.standardRegion ??
    resolveMepStandard(opts.market).region;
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

  // 1. Electrical, HVAC & Smart BOM from ElectricalPlan
  const el = opts.electrical;
  if (el) {
    const t = el.totals;
    const install = el.settings.install ?? "concealed";
    const acType = el.settings.acType ?? "split";
    const smartLevel = el.settings.smartLevel ?? "ready";

    if (t.circuits > 0) {
      const ringBonus = el.circuits.some((c) => c.topology === "ring_final") ? 350 : 0;
      add(
        "electrical",
        "EL-DB",
        tr(`Distribution board (${t.circuits} circuits, RCCB)`, `强电配电箱与断路器（${t.circuits} 回路，含漏保）`, `強電配電箱與斷路器（${t.circuits} 迴路）`, `分電盤・ブレーカー（${t.circuits} 回路）`),
        1,
        "lot",
        [1200 + t.circuits * 85 + ringBonus, 2100 + t.circuits * 140 + ringBonus * 1.4],
        0.4,
        tr(`${t.circuits} circuits, estimated demand ${t.demandA} A at ${el.voltage} V (${region}).`, `${t.circuits} 个回路，估算需求 ${t.demandA} A（${el.voltage} V · ${region} 规范）。`, `${t.circuits} 個迴路，估算需求 ${t.demandA} A（${region}）。`, `${t.circuits} 回路、推定需要 ${t.demandA} A（${region}）。`),
      );
    }

    if (t.conduitM > 0) {
      // Differentiate install craft: surface PVC trunking (no chasing) < ceilingVoid < concealed wall chasing
      const conduitSpec =
        install === "trunking"
          ? {
              label: tr("Surface PVC trunking & clip-mount routing (no wall chasing)", "明装 PVC 线槽与卡扣敷设（免墙面开槽）", "明裝 PVC 線槽與卡扣敷設（免牆面開坑）", "露出 PVC モール配線施工（壁溝彫りなし）"),
              range: [18, 32] as [number, number],
              labor: 0.5,
              explain: tr("Surface-mounted PVC trunking saves wall chasing labor & protects structural RC walls.", "明线槽敷设省去墙面开槽与粉刷修复人工，符合剪力墙/HDB 规范。", "明線槽敷設省去開坑與修復人工，符合剪力牆規範。", "露出モール施工によりコンクリート壁の溝彫り工数を削減。"),
            }
          : install === "ceilingVoid"
            ? {
                label: tr("Ceiling-void conduit & cavity wiring", "吊顶空腔穿管与隔墙空腔敷设", "假天花空腔穿管與隔牆空腔敷設", "天井懐・中空壁 配線配管施工"),
                range: [22, 39] as [number, number],
                labor: 0.55,
                explain: tr("Routed through ceiling plenum and hollow partition cavities with minimal chasing.", "利用吊顶与轻质隔墙空腔穿管走线，减少结构开槽。", "利用假天花與輕質隔牆空腔穿管。", "天井裏・中空壁空間を活用した配線施工。"),
              }
            : {
                label: tr("Concealed PVC conduit & wall chasing", "暗埋 PVC 穿线管与墙面开槽封槽", "暗埋 PVC 穿線管與牆面開坑封槽", "埋設電線管・壁溝彫り配線施工"),
                range: [28, 52] as [number, number],
                labor: 0.7,
                explain: tr(`Concealed routing (${t.chaseM} m vertical wall chasing) with dedicated conduit per circuit.`, `暗埋走管（含 ${t.chaseM} m 墙面竖向开槽与挂网封槽），一管一回路。`, `暗埋走管（含 ${t.chaseM} m 開坑封槽），一管一迴路。`, `埋設配管（壁縦溝 ${t.chaseM} m 含む）・1回路1配管。`),
              };
      add("electrical", "EL-CONDUIT", conduitSpec.label, t.conduitM, "m", conduitSpec.range, conduitSpec.labor, conduitSpec.explain);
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
      const ptSpec = regionalPointRateCny(region);
      add(
        "electrical",
        "EL-POINTS",
        tr(
          `${ptSpec.specLabel.en} (${t.neutralSwitches} smart-ready)`,
          `${ptSpec.specLabel["zh-Hans"]}（含 ${t.neutralSwitches} 零线深盒）`,
          `${ptSpec.specLabel["zh-Hant"]}（含 ${t.neutralSwitches} 零線深盒）`,
          `${ptSpec.specLabel.ja}（中性線付 ${t.neutralSwitches}）`,
        ),
        t.boxes,
        "pts",
        ptSpec.range,
        0.55,
        tr(`${t.boxes} wall boxes + ${t.junctions} junction boxes (${region} faceplate spec).`, `${t.boxes} 个底盒 + ${t.junctions} 个分支接线盒（${region} 区域面板规格）。`, `${t.boxes} 個底盒 + ${t.junctions} 個接線盒（${region}）。`, `壁ボックス ${t.boxes} 個＋分岐 ${t.junctions} 個（${region}仕様）。`),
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

    // Whole-home 5GHz networking hardware & backhaul cabling allowance (EL-WIFI)
    const wifiTopo = el.wifi?.topology ?? el.settings.wifiTopology ?? "wired_mesh";
    const wifiNodes = el.wifi?.nodes.length ?? (wifiTopo === "single_router" ? 1 : wifiTopo === "wired_mesh" ? 3 : 4);
    const wifiBackhaulM = el.wifi?.totalBackhaulM ?? 0;
    const wifiLevels = Math.max(1, el.wifi?.totalLevels ?? 1);
    const scaledNodes = wifiTopo === "single_router" ? 1 : Math.max(wifiNodes, wifiNodes * wifiLevels);
    if (wifiTopo === "single_router") {
      add(
        "electrical",
        "EL-WIFI",
        tr("Whole-home networking: Single Wi-Fi 6/7 router baseline (1 node)", "全屋组网：单主路由基础方案（1 台 Wi-Fi 6/7 主路由）", "全屋組網：單主路由基礎方案（1 台主路由）", "全館ネットワーク：単体Wi-Fi 6/7ルーター（1台）"),
        1,
        "lot",
        [450, 850],
        0.15,
        tr("1 main router at weak-current / TV hub (baseline comparison; far bedrooms may experience 5GHz attenuation).", "弱电箱/客厅单主路由基准方案，穿承重墙后远端房间可能出现 5GHz 信号衰减。", "客廳單主路由基準方案。", "単体ルーター基準構成。"),
      );
    } else if (wifiTopo === "wired_mesh") {
      const sats = Math.max(1, scaledNodes - 1);
      add(
        "electrical",
        "EL-WIFI",
        tr(`Whole-home networking: Wired Cat6A Mesh kit (${scaledNodes} nodes, ${wifiBackhaulM} m backhaul)`, `全屋组网：有线回程 Mesh 套装（${scaledNodes} 节点 · 含 ${wifiBackhaulM} m Cat6A 回程）`, `全屋組網：有線回程 Mesh 套裝（${scaledNodes} 節點）`, `全館ネットワーク：有線バックホールMesh（${scaledNodes}台・Cat6A ${wifiBackhaulM}m）`),
        1,
        "lot",
        [1350 + sats * 680 + Math.round(wifiBackhaulM * 14), 2200 + sats * 1050 + Math.round(wifiBackhaulM * 22)],
        0.3,
        tr(`Main router + ${sats} wired Cat6A backhaul Mesh satellite(s) + 400×300mm weak-current box reserve.`, `含主路由 + ${sats} 台 Cat6A 有线回程子节点、超六类回程布线及弱电箱散热供电预留。`, `含主路由 + ${sats} 台有線回程子節點及超六類布線。`, `親機＋有線バックホール子機${sats}台・Cat6A配線一式。`),
      );
    } else if (wifiTopo === "ac_poe_ap") {
      add(
        "electrical",
        "EL-WIFI",
        tr(`Whole-home networking: AC + PoE Ceiling/86 Wall APs (${scaledNodes} APs, 802.11k/v/r)`, `全屋组网：AC 路由 + PoE 吸顶/86 面板 AP 隐形旗舰（${scaledNodes} 台 AP · ${wifiBackhaulM} m Cat6A）`, `全屋組網：AC + PoE 吸頂/86 面板 AP（${scaledNodes} 台 AP）`, `全館ネットワーク：AC＋PoE天井/86壁面AP（${scaledNodes}台・802.11k/v/r）`),
        1,
        "lot",
        [2400 + scaledNodes * 720 + Math.round(wifiBackhaulM * 18), 3800 + scaledNodes * 1150 + Math.round(wifiBackhaulM * 28)],
        0.35,
        tr(`Concealed PoE AC router in weak-current box + ${scaledNodes} ceiling/wall-plate PoE APs + Cat6A star cabling for seamless roaming.`, `含弱电箱内藏 PoE AC 主机、${scaledNodes} 台吸顶/86 面板 PoE AP、Cat6A 屏蔽星型布线与无缝漫游调试。`, `含 PoE AC 主機、${scaledNodes} 台吸頂/面板 AP 與 Cat6A 星型布線。`, `弱電盤PoE AC＋${scaledNodes}台AP＋Cat6Aスター配線一式。`),
      );
    } else {
      add(
        "electrical",
        "EL-WIFI",
        tr(`Whole-home networking: FTTR All-Optical Fiber-to-the-Room (${scaledNodes} optical APs)`, `全屋组网：FTTR 全光千兆光纤到房（1 主光猫 + ${scaledNodes} 台从光猫 · ${wifiBackhaulM} m 隐形光纤）`, `全屋組網：FTTR 全光光纖到房（${scaledNodes} 台從光貓）`, `全館ネットワーク：FTTR全光ファイバー各室配線（子機${scaledNodes}台）`),
        1,
        "lot",
        [3600 + scaledNodes * 950 + Math.round(wifiBackhaulM * 24), 5600 + scaledNodes * 1450 + Math.round(wifiBackhaulM * 36)],
        0.4,
        tr(`Main optical gateway + 1:4/1:8 splitter + ${scaledNodes} optical sub-APs via invisible G.657B3 fiber (zero concrete/slab bottleneck).`, `含 FTTR 主光猫、分光器、${scaledNodes} 台面板/吸顶从光猫及隐形光纤熔接调试，跨承重墙/多层零损耗。`, `含 FTTR 主光貓、分光器及 ${scaledNodes} 台從光貓隱形光纖施工。`, `FTTR主光ゲートウェイ・分岐器・子機${scaledNodes}台・透明光ファイバー施工一式。`),
      );
    }

    // Smart-home hardware & control bus tier delta
    if (smartLevel === "ready") {
      const qty = Math.max(t.neutralSwitches, 4);
      add(
        "electrical",
        "EL-SMART",
        tr("Smart-ready neutral-wire deep boxes & conduit reserve", "智能预留（开关零线深底盒与网关点位）", "智能預留（開關零線深底盒與網關點位）", "スマート対応準備（中性線深ボックス・配線予備）"),
        qty,
        "pts",
        [45, 85],
        0.45,
        tr("Pre-wires neutral wire to every switch box for future Matter/Zigbee smart switches.", "全屋开关盒预留零线与 50mm 深盒，后期可直接换装智能开关。", "開關盒預留零線與深底盒，日後可直裝智能開關。", "全スイッチへ中性線と深型ボックスを先行配線。"),
      );
    } else if (smartLevel === "wireless") {
      const qty = Math.max(t.neutralSwitches + t.apCount, 4);
      add(
        "electrical",
        "EL-SMART",
        tr("Wireless smart switches, Zigbee/Matter hub & PoE APs", "无线全屋智能（智能开关、中枢网关与吸顶 AP 硬件）", "無線全屋智能（智能開關、中樞網關與吸頂 AP）", "無線スマートホーム（スマートスイッチ・ハブ・PoE AP）"),
        qty,
        "pts",
        [240, 420],
        0.3,
        tr(`Covers ${t.neutralSwitches} smart switch gangs + ${t.apCount} ceiling PoE AP hardware allowance.`, `含 ${t.neutralSwitches} 路智能开关面板、中控网关及 ${t.apCount} 台 PoE 吸顶 AP 设备预算。`, `含 ${t.neutralSwitches} 路智能開關、網關及 ${t.apCount} 台 AP。`, `スマートスイッチ ${t.neutralSwitches} 箇所・AP ${t.apCount} 台・ハブ含む。`),
      );
    } else if (smartLevel === "wired") {
      const ch = Math.max(el.circuits.length, 6);
      add(
        "electrical",
        "EL-SMART",
        tr("Wired KNX/DALI bus cabling, DIN actuators & touch panels", "有线全屋智能（KNX/DALI 总线、强电箱驱动模块与中控屏）", "有線全屋智能（KNX/DALI 總線、驅動模組與中控屏）", "有線スマートホーム（KNX/DALI バス・調光アクチュエータ）"),
        ch,
        "ch",
        [950, 1650],
        0.4,
        tr("Industrial-grade KNX/DALI bus wiring, DIN-rail dimming/relay actuators & programming.", "含 KNX/DALI 控制总线敷设、配电箱导轨式调光/开关执行器及系统调试。", "含 KNX/DALI 總線、導軌式執行器及系統調試。", "KNX/DALIバス配線・DINレール調光リレー・設定調整一式。"),
      );
    }

    // Air conditioning equipment + installation allowance by acType (split vs multi vs ducted)
    const acUnits = Math.max(el.settings.acRooms.length, el.points.filter((p) => p.device === "ac").length);
    if (acUnits > 0) {
      if (acType === "ducted") {
        add(
          "electrical",
          "EL-AC-EQ",
          tr(`Ducted central AC fan-coil units, plenums & linear grilles (${acUnits} zones)`, `中央风管机/多联内机、静压箱与加长线性风口（${acUnits} 空间）`, `中央風管機內機、靜壓箱與線性風口（${acUnits} 空間）`, `ダクト式空調 室内機・チャンバー・ライン吹出口（${acUnits} 室）`),
          acUnits,
          "set",
          [7200, 11500],
          0.38,
          tr("Includes concealed ducted fan-coil indoor units, insulated plenums, linear supply/return grilles & thermostats.", "含隐藏式风管内机、保温静压箱、双层百叶/极简线性出回风口、检修口与墙面温控器。", "含隱藏式風管內機、靜壓箱、線性出回風口與牆面溫控器。", "天井埋込ダクト内機・チャンバー・ライングリル・壁リモコン一式。"),
        );
      } else if (acType === "multi") {
        add(
          "electrical",
          "EL-AC-EQ",
          tr(`Multi-split VRF condenser share & indoor units (${acUnits} zones)`, `一拖多变频多联机（主机分摊与室内机安装，${acUnits} 空间）`, `一拖多變頻多聯機（主機與室內機安裝，${acUnits} 空間）`, `マルチエアコン 室外機按分・室内機一式（${acUnits} 室）`),
          acUnits,
          "set",
          [4600, 7400],
          0.32,
          tr("Shared multi-split outdoor condenser, branch distributors & wall/compact indoor units.", "含多联室外主机、分歧管及各房间变频室内机安装调试。", "含多聯室外主機、分歧管及各房室內機安裝。", "マルチ室外機・分岐管・各室室内機設置試運転。"),
        );
      } else {
        add(
          "electrical",
          "EL-AC-EQ",
          tr(`Inverter split AC indoor/outdoor units & brackets (${acUnits} rooms)`, `分体变频挂机空调设备与支架安装（${acUnits} 间）`, `分體變頻冷氣機設備與支架安裝（${acUnits} 間）`, `壁掛けインバーターエアコン機器・設置（${acUnits} 室）`),
          acUnits,
          "set",
          [2600, 4200],
          0.25,
          tr("Wall-mounted split AC allowance with stainless outdoor brackets & condensate drains.", "含各空间变频分体空调参考设备费、不锈钢外机支架及冷凝水管。", "含各空間分體冷氣設備參考價、支架及去水喉。", "各室壁掛けエアコン機器・架台・ドレン施工目安。"),
        );
      }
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

    // Water heater equipment & dedicated hookup allowance (storage vs instant vs gas vs none)
    const heaterKind = el.settings.waterHeater ?? "storage";
    if (heaterKind !== "none") {
      const heaterPoints = el.points.filter((p) => p.device === "water_heater").length;
      if (heaterKind === "gas") {
        add(
          "plumbing",
          "PL-GAS-HEATER",
          tr(
            `Gas water heater (GB 55009 forced-exhaust flue${el.settings.zeroColdWater ? " + zero-cold-water pump" : ""})`,
            `燃气热水器与强排烟管（GB 55009${el.settings.zeroColdWater ? " · 含零冷水循环泵" : ""}）`,
            `燃氣熱水爐與強排煙管（GB 55009${el.settings.zeroColdWater ? " · 含零冷水" : ""}）`,
            `ガス給湯器・強制排気筒（${el.settings.zeroColdWater ? "即湯循環ポンプ付" : "標準"}）`,
          ),
          1,
          "set",
          el.settings.zeroColdWater ? [3600, 5800] : [2200, 3800],
          0.25,
          tr("16L constant-temp gas water heater, exterior stainless flue & gas shutoff valve.", "含 16L 恒温燃气热水器、穿墙强排烟道及燃气总球阀安装。", "含 16L 恆溫燃氣熱水爐、強排煙道及球閥。", "16Lガス給湯器・屋外排気筒・ガス栓施工。"),
        );
      } else if (heaterKind === "storage") {
        const unitsCnt = Math.max(1, Math.ceil(heaterPoints / 2));
        add(
          "electrical",
          "EL-HEATER",
          tr(`Storage water heater & DP switch mount (${unitsCnt} unit)`, `储水式热水器设备与专线安全阀安装（${unitsCnt} 台）`, `儲水式熱水爐與專線安全閥安裝（${unitsCnt} 部）`, `貯湯式給湯器本体・専用設置工事（${unitsCnt} 台）`),
          unitsCnt,
          "set",
          [1850, 2950],
          0.3,
          tr("Includes storage tank water heater, relief valve, DP isolator & wall brackets.", "含储水式热水器参考设备费、泄压安全阀、20A 双极开关与支架安装。", "含儲水式熱水爐參考價、安全閥與雙極掣安裝。", "貯湯式給湯器本体・逃し弁・専用開閉器設置一式。"),
        );
      } else {
        const unitsCnt = Math.max(1, heaterPoints);
        add(
          "electrical",
          "EL-HEATER",
          tr(`Instant water heater & 32A DP isolator (${unitsCnt} unit)`, `即热式热水器设备与专线双极开关安装（${unitsCnt} 台）`, `即熱式熱水爐與專線雙極掣安裝（${unitsCnt} 部）`, `瞬間式給湯器本体・専用開閉器工事（${unitsCnt} 台）`),
          unitsCnt,
          "set",
          [1150, 1900],
          0.3,
          tr("High-power instant heater unit, flow sensor & dedicated 32A double-pole isolator hookup.", "含即热式热水器参考设备费、泄压接头及专用大电流双极开关接线。", "含即熱式熱水爐參考價及專線接駁。", "瞬間式給湯器本体・専用大電流開閉器接続一式。"),
        );
      }
    }

    // Regional mandatory licensing / testing / certification
    const cert = regionalCertSpec(region);
    add("electrical", "EL-CERT", cert.label, 1, "lot", cert.range, 0.7, cert.explain);
  }

  // 2. Plumbing BOM from PlumbingPlan
  const pl = opts.plumbing;
  if (pl) {
    const t = pl.totals;
    const pipeSpec = regionalPlumbingPipeSpec(region);
    if (t.coldPipeM > 0) {
      add("plumbing", "PL-COLD", pipeSpec.coldLabel, t.coldPipeM, "m", pipeSpec.coldRange, 0.55, pipeSpec.coldExplain);
    }
    if (t.hotPipeM > 0) {
      add("plumbing", "PL-HOT", pipeSpec.hotLabel, t.hotPipeM, "m", pipeSpec.hotRange, 0.55, pipeSpec.hotExplain);
    }
    if (t.recircPipeM > 0) {
      add(
        "plumbing",
        "PL-RECIRC",
        tr("Zero-cold-water insulated PPR20 recirculation pipe & check valve", "零冷水保温回水管（PPR DN20 + 单向止回阀）", "零冷水保溫回水管（PPR DN20 + 止回閥）", "即湯循環断熱配管（逆止弁付）"),
        t.recircPipeM,
        "m",
        [62, 108],
        0.55,
        tr("Dedicated return loop from farthest hot outlet back to gas water heater.", "由最远端热水点拉回燃气热水器的独立保温回水支路。", "由最遠端熱水點拉返燃氣熱水爐。", "最遠給湯箇所からガス給湯器へのリターン循環管。"),
      );
    }
    if (t.gasPipeM > 0) {
      add(
        "plumbing",
        "PL-GAS",
        tr("Exposed DN15 stainless corrugated gas pipe & shutoff valve", "DN15 明装不锈钢燃气波纹管与总阀（GB 55009）", "DN15 明裝燃氣波紋管與球閥", "DN15 露出ガス配管・ガス栓"),
        t.gasPipeM,
        "m",
        [95, 165],
        0.5,
        tr("GB 55009 compliant exposed gas branch piping (never chased inside walls).", "严格明装或橱柜可检修敷设，严禁暗埋开槽。", "嚴禁暗埋開坑，保持可檢修。", "壁内埋設禁止の露出ガス配管。"),
      );
    }
    if (region === "JP" || pl.headerBox) {
      add(
        "plumbing",
        "PL-HEADER",
        tr("JP central water header manifold box (さや管ヘッダー)", "日本分集水器总箱（さや管ヘッダー工法）", "日本分集水器總箱（さや管ヘッダー工法）", "中央給水・給湯ヘッダーボックス（さや管ヘッダー）"),
        1,
        "set",
        [1400, 2300],
        0.4,
        tr("Central cold/hot star-distribution manifold with individual shut-off valves & inspection hatch.", "冷热水星型中央分水器总成，带各支路独立检修球阀与检修口。", "冷熱水星型中央分水器總成，帶獨立檢修球閥。", "各系統独立止水栓・点検口付き中央ヘッダー一式。"),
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

  // 4. Item #160: Whole-Home Fresh Air ERV & Central AC Condensate BOM
  const hv = opts.hvac;
  if (hv) {
    if (hv.totals.condensatePipeM > 0) {
      add(
        "electrical",
        "EL-AC-COND",
        tr("Insulated PVC condensate drainage piping (1.5% slope)", "中央空调保温冷凝水排水管（1.5% 坡度）", "中央冷氣保溫去水喉（1.5% 坡度）", "空調断熱ドレン配管（勾配1.5%）"),
        hv.totals.condensatePipeM,
        "m",
        [36, 64],
        0.6,
        tr("Sloped condensate drain with anti-condensation foam insulation to nearest wet-zone stack.", "空调内机接水盘按坡度排入卫生间/阳台立管，全程套防结露保温棉。", "按坡度接入立管並套防結露保溫棉。", "結露防止断熱付きドレン配管。"),
      );
    }
    if (hv.erv.enabled) {
      const flow = hv.erv.airflowM3h || hv.erv.recommendedAirflowM3h;
      const isWall = hv.erv.mode === "wall_mounted";
      const hostRange: [number, number] = isWall
        ? [2800, 4800]
        : flow >= 500
          ? [10500, 16800]
          : flow >= 350
            ? [8200, 13200]
            : [6500, 10500];
      add(
        "heating",
        "ERV-HOST",
        tr(
          `Whole-home ERV heat-recovery unit (${flow} m³/h · ${isWall ? "wall-mounted" : hv.erv.mode === "floor_supply_ceiling_return" ? "floor-supply" : "ceiling-ducted"})`,
          `全屋全热交换新风主机（${flow} m³/h · ${isWall ? "壁挂式" : hv.erv.mode === "floor_supply_ceiling_return" ? "地送顶回" : "顶送顶回"}）`,
          `全屋全熱交換新風主機（${flow} m³/h）`,
          `全熱交換型24時間換気 ERV本体（${flow} m³/h）`,
        ),
        1,
        "set",
        hostRange,
        0.28,
        tr("Includes DC brushless ERV host, HEPA H13 + enthalpy core, silencer & outdoor intake/exhaust hoods.", "含直流变频全热交换主机、HEPA 滤网、消音箱、室外防雨进排风帽与减震吊装。", "含全熱交換主機、濾網、消音箱及防雨風帽。", "全熱交換換気本体・フィルター・屋外フード・吊り施工一式。"),
      );
      if (hv.erv.totals.totalDuctM > 0) {
        const isFlat = hv.erv.mode === "floor_supply_ceiling_return";
        add(
          "heating",
          "ERV-DUCT",
          tr(
            `ERV food-grade HDPE ${isFlat ? "flat + ceiling" : "insulated"} supply & return ducts`,
            `新风食品级 HDPE ${isFlat ? "地送扁管 + 顶回风管" : "送排风主管与支管"}`,
            `新風 HDPE 送排風管路`,
            `換気システム HDPE 給気・排気ダクト`,
          ),
          hv.erv.totals.totalDuctM,
          "m",
          isFlat ? [85, 145] : [68, 118],
          0.5,
          tr(`Supply ${hv.erv.totals.supplyDuctM} m + Return ${hv.erv.totals.returnDuctM} m with airtight distribution manifold.`, `送风管 ${hv.erv.totals.supplyDuctM}m + 回风管 ${hv.erv.totals.returnDuctM}m，含分配箱与密封卡箍。`, `送風 ${hv.erv.totals.supplyDuctM}m + 回風 ${hv.erv.totals.returnDuctM}m。`, `給気 ${hv.erv.totals.supplyDuctM}m ＋ 排気 ${hv.erv.totals.returnDuctM}m。`),
        );
      }
      if (hv.totals.ervGrilles > 0) {
        add(
          "heating",
          "ERV-GRILLE",
          tr(`ERV air diffusers & dampers (${hv.erv.totals.supplyGrilles} supply, ${hv.erv.totals.returnGrilles} return)`, `新风送回风口与风量调节阀（${hv.erv.totals.supplyGrilles} 送 / ${hv.erv.totals.returnGrilles} 回）`, `新風送回風口與調節閥（共 ${hv.totals.ervGrilles} 個）`, `給気・排気グリルおよび風量調整ダンパー（${hv.totals.ervGrilles} 個）`),
          hv.totals.ervGrilles,
          "pcs",
          [110, 195],
          0.35,
          tr("Low-noise ABS/aluminum adjustable diffusers matched to each room.", "低噪防结露风口与可调风阀，均衡各房间新风量。", "低噪防結露風口與可調風閥。", "各室向け低騒音給排気グリル。"),
        );
      }
      if (hv.erv.totals.beamAdapters > 0) {
        add(
          "heating",
          "ERV-BEAM",
          tr(`Over-beam flat adapters / beam core-drilling sleeves (${hv.erv.totals.beamAdapters} nodes)`, `新风过梁器 / 穿梁打孔套管（${hv.erv.totals.beamAdapters} 处跨梁节点）`, `新風過樑器 / 穿樑套管（${hv.erv.totals.beamAdapters} 處）`, `過梁フラットアダプター・梁貫通スリーブ（${hv.erv.totals.beamAdapters} 箇所）`),
          hv.erv.totals.beamAdapters,
          "set",
          [260, 460],
          0.55,
          tr("Flat over-beam duct transitions or structural-verified core sleeves to avoid cutting main rebar.", "用于新风管跨梁位置，优先过梁器绕梁或经物业核验套管开孔，严禁切主筋。", "跨樑位置過樑器或套管開孔。", "梁横断部のフラット変換部材または貫通スリーブ施工。"),
        );
      }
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
      `Unified MEP BOM (${rates.market} · ${region} standard): Electrical & HVAC ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}, Plumbing ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `, Heating ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}. Total: ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)} (sample ranges).`,
      `水电暖通综合清单（${rates.market} · ${region} 规范）：强弱电与空调 ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}，水路 ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `，地暖 ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}；合计 ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)}（示意区间）。`,
      `水電暖通綜合清單（${rates.market} · ${region} 規範）：強弱電與冷氣 ${moneyStr(rates.currency, subtotals.electrical[0])}–${moneyStr(rates.currency, subtotals.electrical[1])}，水路 ${moneyStr(rates.currency, subtotals.plumbing[0])}–${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `，地暖 ${moneyStr(rates.currency, subtotals.heating[0])}–${moneyStr(rates.currency, subtotals.heating[1])}` : ""}；合計 ${moneyStr(rates.currency, totalLow)}–${moneyStr(rates.currency, totalHigh)}。`,
      `設備積算BOM（${rates.market}・${region}基準）：電気・空調 ${moneyStr(rates.currency, subtotals.electrical[0])}〜${moneyStr(rates.currency, subtotals.electrical[1])}、給排水 ${moneyStr(rates.currency, subtotals.plumbing[0])}〜${moneyStr(rates.currency, subtotals.plumbing[1])}${ht?.enabled ? `、床暖房 ${moneyStr(rates.currency, subtotals.heating[0])}〜${moneyStr(rates.currency, subtotals.heating[1])}` : ""}、計 ${moneyStr(rates.currency, totalLow)}〜${moneyStr(rates.currency, totalHigh)}（目安）。`,
    ),
  ];

  const bom: MepBom = {
    market: rates.market,
    currency: rates.currency,
    units,
    standardRegion: region,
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

/**
 * Deterministic whole-home MEP budget helper in the home's local currency.
 * Evaluates electrical (circuits, AC equipment, smart level, regional standard/install),
 * plumbing (regional pipe spec, water heater), and optional underfloor heating.
 */
export function computeMepBudgetLocal(
  design: Design,
  fp: Floorplan,
  market?: string,
  homeName?: string,
): MepBudgetLocalResult {
  const code = (market ?? design.market ?? "SG").toUpperCase();
  const units = unitsOf({ market: code, units: design.units });
  const mepRegion = design.electric?.mepStandard;
  const electrical = electricalPlan({
    fp,
    placements: design.placements,
    utilityPoints: design.utilityPoints,
    settings: design.electric,
    market: code,
    mepRegion,
    homeName,
    lookup: findItem,
    levels: design.levels,
    petHome: design.petHome,
  });
  const plumbing = plumbingPlan({
    fp,
    utilityPoints: design.utilityPoints,
    settings: design.electric,
    market: code,
    mepRegion,
    homeName,
    levels: design.levels,
  });
  const heating = design.electric?.heating?.enabled
    ? heatingPlan({
        fp,
        market: code,
        settings: design.electric.heating,
        utilityPoints: design.utilityPoints,
        shelterRoomId: design.electric.shelterRoomId,
        placements: design.placements,
        cabinets: design.cabinets,
        lookup: findItem,
      })
    : null;
  const hvac =
    design.electric?.acType === "multi" ||
    design.electric?.acType === "ducted" ||
    (design.electric?.hvac?.ervMode && design.electric.hvac.ervMode !== "none")
      ? computeHvacPlan({
          fp,
          market: code,
          settings: design.electric,
          placements: design.placements,
          cabinets: design.cabinets,
          ceilingWall: design.ceilingWall,
          household: design.household,
          lookup: findItem,
        })
      : null;
  const bom = buildMepBom({
    electrical,
    plumbing,
    heating,
    hvac,
    market: code,
    units,
  });
  const mepLowLocal = r2(bom.totalLow);
  const mepHighLocal = r2(bom.totalHigh);
  const mepLocal = r2((mepLowLocal + mepHighLocal) / 2);
  return {
    mepLocal,
    mepLowLocal,
    mepHighLocal,
    bom,
  };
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
  rows.push(["TOTAL", "", esc("All MEP Trades"), "", "", "", "", String(bom.totalLow), String(bom.totalHigh), esc(`Market: ${bom.market} (${bom.standardRegion})`)]);
  return [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
}
