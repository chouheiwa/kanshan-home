// 5-Jurisdiction Adaptive MEP Standards Engine (Item #60):
// Citation-backed deterministic registry covering:
//   - CN (中国大陆): GB/T 50786-2012 + GB/T 50106-2010 + JGJ 242 + GB 50303
//   - HK (香港特别行政区): EMSD CoP (WR1) + WSD GA 2.0
//   - MO (澳门特别行政区): CEM 澳电指引 + DSSCU《供排水技术规章》（含第 8/2025 号行政法规）
//   - SG (新加坡): SS 638 + SS 636 + HDB + PUB + EMA
//   - JP (日本): JIS C 0303 + JEAC 8001 (内線規程) + さや管ヘッダー工法 (Header Plumbing)
// Plus clean fallbacks for US (NEC / IPC) and AU (AS/NZS 3000 / AS/NZS 3500).
import { tr } from "../electric/labels";
import type { I18n, MepRegionCode, RoutingMode } from "../types";

export const PRIMARY_MEP_REGIONS: readonly MepRegionCode[] = ["CN", "HK", "MO", "SG", "JP"] as const;

export type MepSocketTopology = "radial" | "ring_final";
export type MepPlumbingTopology = "branched_overhead" | "jp_header_star" | "sg_surface_boxup";
export type MepDefaultRoutingStyle = "water_top_elec_floor" | "all_top" | "jp_cavity_header";
export type MepInstallMethod = "concealed" | "trunking" | "ceilingVoid";

export type WireColorSwatch = {
  role: "L" | "N" | "PE";
  hex: string;
  stripeHex?: string;
  label: I18n;
};

export type MepComplianceCheck = {
  id: string;
  level: "info" | "warn" | "risk";
  citation: string;
  title: I18n;
  detail: I18n;
};

export type MepRegionalStandard = {
  region: MepRegionCode;
  label: I18n;
  shortName: I18n;
  code: string;
  pdfCode: string;
  voltage: string;
  nominalVoltageV: number;
  plugStandard: I18n;
  wireColors: I18n;
  wireColorsPdf: string;
  wireSwatches: WireColorSwatch[];
  socketTopology: MepSocketTopology;
  socketTopologyLabel: I18n;
  ringCircuitMaxAreaM2?: number;
  ringCircuitBreakerA?: number;
  wallChasingAllowed: boolean;
  wallChasingRule: I18n;
  wallChasingPdf: string;
  defaultRoutingStyle: MepDefaultRoutingStyle;
  defaultRoutingMode: RoutingMode;
  defaultInstall: MepInstallMethod;
  plumbingTopology: MepPlumbingTopology;
  ceilingLightConnector: I18n;
  ceilingLightHoverNote: I18n;
  plumbingSystem: I18n;
  plumbingSystemPdf: string;
  plumbingPipeSpec: {
    cold: string;
    hot: string;
    drain: string;
  };
  mandatoryLicensing: I18n;
  mandatoryLicensingPdf: string;
  redlineBadges: Array<{ tone: "risk" | "warn" | "info"; text: I18n }>;
  mandatoryComplianceChecks: MepComplianceCheck[];
};

export const MEP_REGIONAL_STANDARDS: Record<MepRegionCode, MepRegionalStandard> = {
  CN: {
    region: "CN",
    label: tr("Mainland China (CN)", "中国大陆 (CN)", "中國內地 (CN)", "中国本土 (CN)"),
    shortName: tr("China", "大陆", "內地", "中国"),
    code: "GB/T 50786-2012 · GB/T 50106-2010 · JGJ 242",
    pdfCode: "GB/T 50786-2012 | GB/T 50106-2010 | JGJ 242",
    voltage: "220V 50Hz",
    nominalVoltageV: 220,
    plugStandard: tr(
      "GB 2099 10A/16A (shuttered 2/3-pin)",
      "国标 10A/16A（GB 2099 带安全门）",
      "國標 10A/16A（GB 2099 帶安全門）",
      "中国国標 GB 2099 10A/16A（シャッター付）",
    ),
    wireColors: tr(
      "Yellow/Green/Red L · Light Blue N · Yellow-Green PE",
      "黄/绿/红 L · 浅蓝 N · 黄绿双色 PE",
      "黃/綠/紅 L · 淺藍 N · 黃綠雙色 PE",
      "黄/緑/赤 L・水色 N・黄緑 PE",
    ),
    wireColorsPdf: "Y/G/R L | Lt-Blue N | Y/G PE",
    wireSwatches: [
      { role: "L", hex: "#DC2626", label: tr("L (Red/Yel/Grn)", "火线 L (黄/绿/红)", "火線 L (黃/綠/紅)", "L (黄/緑/赤)") },
      { role: "N", hex: "#38BDF8", label: tr("N (Light Blue)", "零线 N (浅蓝)", "零線 N (淺藍)", "N (水色)") },
      { role: "PE", hex: "#16A34A", stripeHex: "#FACC15", label: tr("PE (Yel/Grn)", "地线 PE (黄绿)", "地線 PE (黃綠)", "PE (黄緑)") },
    ],
    socketTopology: "radial",
    socketTopologyLabel: tr(
      "Radial branch (2.5mm² 16A/20A · 4mm² kitchen/AC)",
      "放射式分路（普插 2.5mm² 16A/20A · 厨卫空调 4mm²）",
      "放射式分路（普插 2.5mm² · 廚衛冷氣 4mm²）",
      "放射状分岐（一般2.5mm²・厨房/空調4mm²）",
    ),
    wallChasingAllowed: true,
    wallChasingRule: tr(
      "Vertical chases in non-structural walls only; no horizontal chases > 300mm on load-bearing walls",
      "非承重墙竖向暗埋开槽 · 严禁承重墙开长横槽（≤300mm）与断钢筋",
      "非承重牆豎向開坑暗埋 · 嚴禁承重牆開長橫槽（≤300mm）",
      "非構造壁の縦溝埋設のみ（耐力壁の横溝は300mm以下）",
    ),
    wallChasingPdf: "Vertical non-structural chasing only (no >300mm load-bearing horizontal chase)",
    defaultRoutingStyle: "water_top_elec_floor",
    defaultRoutingMode: "water_top_elec_floor",
    defaultInstall: "concealed",
    plumbingTopology: "branched_overhead",
    ceilingLightConnector: tr(
      "Octagon Junction Box + Waxed Sleeve Drop",
      "八角接线盒 + 黄蜡管下引",
      "八角接線盒 + 黃蠟管下引",
      "八角ボックス＋絶縁チューブ引下",
    ),
    ceilingLightHoverNote: tr(
      "Octagon Box + Sleeve Drop · BV 1.5mm² · 220V (GB/T 50786)",
      "八角接线盒 + 黄蜡管下引 · BV 1.5mm² · 220V (GB/T 50786)",
      "八角接線盒 + 黃蠟管下引 · BV 1.5mm² · 220V (GB/T 50786)",
      "八角ボックス引下・BV 1.5mm²・220V (GB/T 50786)",
    ),
    plumbingSystem: tr(
      "Overhead PPR Fusion · Power-above-Water · Hot-above-Cold · Left-Hot/Right-Cold 150mm",
      "PPR 热熔走顶 · 电上水下 · 热上冷下 · 左热右冷 150mm",
      "PPR 熱熔走頂 · 電上水下 · 熱上冷下 · 左熱右冷 150mm",
      "PPR溶着天井配管・電上水下・湯上水下・左湯右水150mm",
    ),
    plumbingSystemPdf: "Overhead PPR (Power>Hot>Cold, 150mm L-Hot/R-Cold, 0.8MPa test)",
    plumbingPipeSpec: {
      cold: "PPR DN25",
      hot: "PPR DN20",
      drain: "PVC-U DN50/DN110",
    },
    mandatoryLicensing: tr(
      "GB 50303 electrical acceptance + 0.8 MPa PPR pressure test + 48h wet-zone flood test",
      "GB 50303 建筑电气验收 + PPR 0.8MPa 试压 + 厨卫 48h 闭水试验",
      "GB 50303 電氣驗收 + PPR 0.8MPa 試壓 + 48h 閉水試驗",
      "GB 50303電気検査＋PPR 0.8MPa耐圧試験＋48時間湛水試験",
    ),
    mandatoryLicensingPdf: "GB 50303 Acceptance + 0.8MPa Hydro Test + 48h Flood Test",
    redlineBadges: [
      {
        tone: "info",
        text: tr(
          "Water-Top / Elec-Floor · Power-above-Water · Hot-above-Cold · 150mm L-Hot/R-Cold",
          "水走顶电走地 · 电上水下 · 热上冷下 · 左热右冷 150mm",
          "水走頂電走地 · 電上水下 · 熱上冷下 · 左熱右冷 150mm",
          "水天井・電床・電上水下・湯上水下・左湯右水150mm",
        ),
      },
      {
        tone: "warn",
        text: tr(
          "Strong/Weak ≥300mm separation + 300mm foil bridge at crossings",
          "强弱电间距 ≥300mm · 交叉过桥弯包 300mm 锡箔纸屏蔽",
          "強弱電間距 ≥300mm · 交叉過橋彎包 300mm 錫箔紙屏蔽",
          "強弱電離隔300mm以上・交差部300mmアルミ箔シールド",
        ),
      },
    ],
    mandatoryComplianceChecks: [
      {
        id: "cn-gb50786-segregation",
        level: "info",
        citation: "GB/T 50786-2012 / JGJ 242",
        title: tr(
          "Power-above-Water & Strong/Weak Segregation",
          "电上水下与强弱电隔离（GB/T 50786）",
          "電上水下與強弱電隔離（GB/T 50786）",
          "電上水下・強弱電離隔（GB/T 50786）",
        ),
        detail: tr(
          "Keep strong-power conduits above overhead water pipes (Power > Hot > Cold), maintain ≥300 mm separation between power and Cat6 runs, and wrap crossings with 300 mm aluminum-foil shields.",
          "遵循「水走顶电走地」「电上水下」「热上冷下」，强弱电平行间距 ≥300mm，交叉处做过桥弯并缠绕 300mm 锡箔纸屏蔽，照明与插座分回路且插座带 30mA 漏保（JGJ 242）。",
          "遵循「水走頂電走地」「電上水下」「熱上冷下」，強弱電平行間距 ≥300mm，交叉處設過橋彎並包 300mm 錫箔紙屏蔽（JGJ 242）。",
          "電上水下・湯上水下を厳守し、強弱電は300mm以上離隔、交差部は300mmアルミ箔シールドを施してください（JGJ 242）。",
        ),
      },
      {
        id: "cn-gb50106-plumbing",
        level: "info",
        citation: "GB/T 50106-2010",
        title: tr(
          "PPR Left-Hot/Right-Cold 150mm & Pressure Test",
          "PPR 混水左热右冷 150mm 与打压验收（GB/T 50106）",
          "PPR 混水左熱右冷 150mm 與打壓驗收（GB/T 50106）",
          "PPR左湯右水150mm・耐圧試験（GB/T 50106）",
        ),
        detail: tr(
          "Space dual hot/cold mixer outlets at 150 mm (hot left, cold right), run hot pipe above cold pipe overhead, and pass a 0.8 MPa 30-min pressure test plus 48 h wet-zone flood test before closing walls.",
          "混水阀出水口严格按左热右冷 150mm 间距定位、顶面热上冷下防冷凝滴水；封槽前完成 0.8MPa 30分钟试压（压降 ≤0.05MPa）与厨卫 48h 闭水验收。",
          "混水閥嚴格左熱右冷 150mm 定位、頂面熱上冷下；封坑前完成 0.8MPa 試壓及 48h 閉水驗收。",
          "混合栓は左湯右水150mm・天井は湯上水下とし、壁閉じ前に0.8MPa耐圧試験と48時間湛水試験を実施してください。",
        ),
      },
      {
        id: "cn-gb50303-acceptance",
        level: "warn",
        citation: "GB 50303",
        title: tr(
          "No Horizontal Chasing on Load-Bearing Walls",
          "严禁承重墙长横槽与断筋（GB 50303）",
          "嚴禁承重牆長橫槽與斷筋（GB 50303）",
          "耐力壁の横溝掘削・鉄筋切断厳禁（GB 50303）",
        ),
        detail: tr(
          "Never cut horizontal chases >300 mm into structural shear walls or beams; verify insulation resistance (≥0.5 MΩ) and RCD trip test per GB 50303.",
          "严禁在混凝土剪力墙/梁柱开超长横槽或切断钢筋；隐蔽前按 GB 50303 摇测绝缘电阻（≥0.5MΩ）并留存全屋水电VR/全景底图。",
          "嚴禁在結構剪力牆或橫樑開長橫槽或切斷鋼筋；封槽前按 GB 50303 測試絕緣電阻並留存水電全景相。",
          "耐力壁・梁への長尺横溝掘削や鉄筋切断は厳禁。GB 50303に基づき絶縁抵抗測定を実施してください。",
        ),
      },
    ],
  },

  HK: {
    region: "HK",
    label: tr("Hong Kong SAR (HK)", "香港特别行政区 (HK)", "香港特別行政區 (HK)", "香港特別行政区 (HK)"),
    shortName: tr("Hong Kong", "香港", "香港", "香港"),
    code: "EMSD CoP (WR1) · WSD GA 2.0",
    pdfCode: "EMSD CoP (WR1) | WSD GA 2.0 (Lead-Free Copper)",
    voltage: "220V 50Hz",
    nominalVoltageV: 220,
    plugStandard: tr(
      "BS 1363 13A UK 3-pin (shuttered + fused)",
      "英式 BS 1363 13A（安全门+独立熔丝+带开关）",
      "英式 BS 1363 13A（安全門+獨立保險絲+帶掣）",
      "英国式 BS 1363 13A（シャッター・ヒューズ付）",
    ),
    wireColors: tr(
      "Brown L · Blue N · Green-Yellow PE (IEC 60446)",
      "棕 L · 蓝 N · 黄绿 PE（IEC 60446）",
      "啡 L · 藍 N · 黃綠 PE（IEC 60446）",
      "茶 L・青 N・黄緑 PE（IEC 60446）",
    ),
    wireColorsPdf: "Brown L | Blue N | Green-Yellow PE (IEC)",
    wireSwatches: [
      { role: "L", hex: "#92400E", label: tr("L (Brown)", "火线 L (棕/啡)", "火線 L (啡)", "L (茶)") },
      { role: "N", hex: "#2563EB", label: tr("N (Blue)", "零线 N (蓝)", "零線 N (藍)", "N (青)") },
      { role: "PE", hex: "#16A34A", stripeHex: "#FACC15", label: tr("PE (Grn/Yel)", "地线 PE (黄绿)", "地線 PE (黃綠)", "PE (黄緑)") },
    ],
    socketTopology: "ring_final",
    socketTopologyLabel: tr(
      "13A Ring Final Circuit (32A MCB · ≤100m² · 2.5mm² closed loop)",
      "13A 环形最终电路（32A MCB · ≤100㎡ · 2.5mm² 闭环回箱）",
      "13A 環形最終電路（32A MCB · ≤100㎡ · 2.5mm² 閉環回掣箱）",
      "13A リング最終回路（32A MCB・100m²以下・閉ループ）",
    ),
    ringCircuitMaxAreaM2: 100,
    ringCircuitBreakerA: 32,
    wallChasingAllowed: true,
    wallChasingRule: tr(
      "Concealed conduit in non-structural brick walls only; strict EMSD CoP segregation & structural column protection",
      "仅限非结构砖墙开槽暗敷胶喉/镀锌管 · 严禁凿切结构主力墙柱",
      "只限非結構磚牆開坑暗藏膠喉／燈喉 · 嚴禁鑿切結構主力牆柱",
      "非構造壁のみ埋込配管可・構造柱や耐力壁の削り込み厳禁",
    ),
    wallChasingPdf: "Non-structural brick chasing only (EMSD CoP conduit segregation)",
    defaultRoutingStyle: "all_top",
    defaultRoutingMode: "all_top",
    defaultInstall: "concealed",
    plumbingTopology: "branched_overhead",
    ceilingLightConnector: tr(
      "Ceiling Rose / Loop-in Overhead Drop",
      "Ceiling Rose / Loop-in 吊顶下引",
      "Ceiling Rose / Loop-in 假天花下引",
      "シーリングローズ／ループイン天井引下",
    ),
    ceilingLightHoverNote: tr(
      "Ceiling Rose / Loop-in · 1.5mm² Brown/Blue/PE · 220V (EMSD CoP)",
      "Ceiling Rose / Loop-in · 棕L/蓝N/黄绿PE · 220V (EMSD CoP)",
      "Ceiling Rose / Loop-in · 啡L/藍N/黃綠PE · 220V (EMSD CoP)",
      "シーリングローズ・1.5mm² 茶L/青N/黄緑PE・220V (EMSD CoP)",
    ),
    plumbingSystem: tr(
      "WSD GA 2.0 Lead-Free Copper / Press-fit · Anti-Corrosion Sleeving + Pressure & Water Quality Test",
      "WSD GA 2.0 无铅铜喉 / Press-fit · 暗喉防腐套管 + 试压 + 水质化验",
      "WSD GA 2.0 無鉛銅喉 / Press-fit · 暗喉防銹膠套 + 試壓 + 水質化驗",
      "WSD GA 2.0 無鉛銅管/プレスフィット・防食スリーブ＋耐圧・水質検査",
    ),
    plumbingSystemPdf: "WSD GA 2.0 Lead-Free Copper / Press-fit + Sleeving + Water Quality Test",
    plumbingPipeSpec: {
      cold: "WSD GA2.0 无铅铜喉 DN22",
      hot: "WSD GA2.0 包胶铜喉 DN15",
      drain: "uPVC DN50/DN100",
    },
    mandatoryLicensing: tr(
      "EMSD REW/REC must issue Form WR1 + WSD Licensed Plumber for potable water",
      "机电工程署 REW/REC 签发 WR1 完工证明书 + 水务署 WSD 持牌水喉匠",
      "機電工程署 REW/REC 簽發 WR1 完工證明書 + 水務署 WSD 持牌水喉匠",
      "EMSD登録電気工事者(REW/REC)によるWR1発行＋WSD免許配管工",
    ),
    mandatoryLicensingPdf: "EMSD REW/REC Form WR1 + WSD Licensed Plumber",
    redlineBadges: [
      {
        tone: "warn",
        text: tr(
          "13A Ring Final (32A MCB ≤100m²) · Mandatory EMSD Form WR1 by REW/REC",
          "13A 环形最终电路 (32A MCB ≤100㎡) · 须由 REW/REC 签发 WR1 完工证明书",
          "13A 環形最終電路 (32A MCB ≤100㎡) · 須由 REW/REC 簽發 WR1 完工證明書",
          "13Aリング最終回路(32A MCB・100m²以下)・WR1証明書必須",
        ),
      },
      {
        tone: "info",
        text: tr(
          "WSD GA 2.0 Lead-Free Copper / Press-fit + Concealed Anti-Corrosion Sleeve + Water Quality Test",
          "WSD GA 2.0 无铅铜喉 / Press-fit · 暗喉防腐套管 + 试压 + 水质化验",
          "WSD GA 2.0 無鉛銅喉 / Press-fit · 暗喉防銹套管 + 試壓 + 水質化驗",
          "WSD GA 2.0無鉛銅管/プレスフィット・防食スリーブ＋水質検査",
        ),
      },
    ],
    mandatoryComplianceChecks: [
      {
        id: "hk-emsd-wr1",
        level: "warn",
        citation: "EMSD CoP · Electricity (Wiring) Regulations",
        title: tr(
          "EMSD CoP 13A Ring Final & Mandatory WR1",
          "EMSD CoP 13A 环形回路与 WR1 完工证明书",
          "EMSD CoP 13A 環形迴路與 WR1 完工證明書",
          "EMSD CoP 13Aリング回路・WR1証明書",
        ),
        detail: tr(
          "General 13A BS 1363 socket outlets run as a closed 32A MCB Ring Final Circuit (≤100 m² floor area, 30 mA RCD) wired in IEC colors (Brown L / Blue N / Green-Yellow PE). Fixed electrical work must be certified with Form WR1 by an EMSD-registered REW/REC.",
          "全屋 13A 英式插座按 32A MCB 环形最终电路（≤100㎡、30mA 漏保、棕L/蓝N/黄绿PE）闭环回掣箱；全屋固定电力工程完工后必须由机电工程署注册电业工程人员/承办商（REW/REC）签发 WR1 完工证明书。",
          "全屋 13A 蘇底按 32A MCB 環形最終電路（≤100㎡、30mA 漏電斷路器、啡L/藍N/黃綠PE）閉環回掣箱；完工必須由註冊電業工程人員/承辦商（REW/REC）簽發 WR1 證明書。",
          "13Aコンセントは32A MCBリング最終回路（100m²以下・IEC線色）で閉ループ構成とし、施工後はEMSD登録REW/RECによるWR1証明書が必須です。",
        ),
      },
      {
        id: "hk-wsd-ga2",
        level: "warn",
        citation: "WSD GA 2.0 · Waterworks Ordinance",
        title: tr(
          "WSD GA 2.0 Lead-Free Copper & Water Quality Test",
          "WSD GA 2.0 无铅铜喉、防腐套管与水质化验",
          "WSD GA 2.0 無鉛銅喉、防銹套管與水質化驗",
          "WSD GA 2.0 無鉛銅管・防食スリーブ・水質検査",
        ),
        detail: tr(
          "Potable water piping must use WSD GA 2.0 accepted lead-free copper / press-fit fittings installed by a WSD Licensed Plumber, sleeved against alkaline cement corrosion when concealed, pressure-tested, and verified for heavy-metal water quality.",
          "饮用水喉须由水务署持牌水喉匠采用 WSD GA 2.0 认可无铅铜喉 / Press-fit 压接件施工，暗埋铜喉须套防腐塑胶套管防英泥腐蚀，并完成打压及重金属水质化验。",
          "食水喉須由水務署持牌水喉匠採用 WSD GA 2.0 認可無鉛銅喉／Press-fit 施工，暗喉須包防銹膠套防英泥侵蝕，並完成試壓及水質化驗。",
          "飲料水配管はWSD免許配管工がWSD GA 2.0適合の無鉛銅管/プレスフィットで施工し、埋設部は防食スリーブ・耐圧試験・水質検査を実施してください。",
        ),
      },
      {
        id: "hk-bathroom-zone",
        level: "info",
        citation: "EMSD CoP Code 26A",
        title: tr(
          "Bathroom 13A Socket Restriction & Pull-Cord/External Switch",
          "浴室禁设 13A 普插与门外灯掣（EMSD CoP 26A）",
          "浴室禁設 13A 蘇底與門外燈掣（EMSD CoP 26A）",
          "浴室内13Aコンセント禁止・屋外スイッチ（EMSD CoP 26A）",
        ),
        detail: tr(
          "Standard 13A sockets are prohibited inside Hong Kong bathrooms (except BS EN 61558-2-5 shaver units outside Zones 0–2); light switches and water-heater DP switches must be outside the bathroom door.",
          "香港浴室内部严禁安装普通 13A 插座（仅限安全区外专用剃须刀隔离插座），浴室灯掣及热水炉 20A 双极开关须设于浴室门外。",
          "香港浴室入面嚴禁裝普通 13A 蘇底（除安全區外鬚刨隔離蘇），燈掣及熱水爐 20A 雙極掣須設於浴室門外。",
          "香港の浴室内に一般13Aコンセントは設置不可（安全区外のシェーバー専用電源除く）。照明・給湯器両切スイッチは浴室外に配置します。",
        ),
      },
    ],
  },

  MO: {
    region: "MO",
    label: tr("Macau SAR (MO)", "澳门特别行政区 (MO)", "澳門特別行政區 (MO)", "マカオ特別行政区 (MO)"),
    shortName: tr("Macau", "澳门", "澳門", "マカオ"),
    code: "CEM 澳电指引 · DSSCU 供排水技术规章 (第8/2025号)",
    pdfCode: "CEM Guidelines | DSSCU Plumbing Reg (Admin Reg 8/2025)",
    voltage: "220V 50Hz",
    nominalVoltageV: 220,
    plugStandard: tr(
      "BS 1363 13A (CEM 220V 50Hz shuttered)",
      "英式 BS 1363 13A（CEM 澳电标准 · 安全门+熔丝）",
      "英式 BS 1363 13A（CEM 澳電標準 · 安全門+保險絲）",
      "英国式 BS 1363 13A（CEM規格・220V 50Hz）",
    ),
    wireColors: tr(
      "Brown L · Blue N · Green-Yellow PE (CEM / IEC)",
      "棕 L · 蓝 N · 黄绿 PE（CEM / IEC）",
      "啡 L · 藍 N · 黃綠 PE（CEM / IEC）",
      "茶 L・青 N・黄緑 PE（CEM / IEC）",
    ),
    wireColorsPdf: "Brown L | Blue N | Green-Yellow PE (CEM/IEC)",
    wireSwatches: [
      { role: "L", hex: "#92400E", label: tr("L (Brown)", "火线 L (棕/啡)", "火線 L (啡)", "L (茶)") },
      { role: "N", hex: "#2563EB", label: tr("N (Blue)", "零线 N (蓝)", "零線 N (藍)", "N (青)") },
      { role: "PE", hex: "#16A34A", stripeHex: "#FACC15", label: tr("PE (Grn/Yel)", "地线 PE (黄绿)", "地線 PE (黃綠)", "PE (黄緑)") },
    ],
    socketTopology: "radial",
    socketTopologyLabel: tr(
      "Radial / Sub-circuit (20A/16A MCB + 30mA RCCB per CEM)",
      "放射式独立分路（20A/16A MCB + 30mA 漏保 · CEM 澳电规范）",
      "放射式獨立分路（20A/16A MCB + 30mA 漏保 · CEM 澳電規範）",
      "放射状分岐回路（20A/16A MCB＋30mA漏電遮断・CEM基準）",
    ),
    wallChasingAllowed: true,
    wallChasingRule: tr(
      "Non-structural partition wall chasing only; prohibit cutting RC columns/beams; follow DSSCU civil-works notice rules",
      "仅限非结构隔墙开槽暗敷 · 严禁改动结构柱梁 · 涉外部/结构按 DSSCU 工程指引备案",
      "只限非結構隔牆開坑暗敷 · 嚴禁改動結構柱樑 · 按 DSSCU 工程指引申報",
      "非構造間仕切りのみ埋込可・構造柱梁の切削厳禁（DSSCU届出準拠）",
    ),
    wallChasingPdf: "Non-structural partition chasing only (DSSCU civil works compliance)",
    defaultRoutingStyle: "all_top",
    defaultRoutingMode: "all_top",
    defaultInstall: "concealed",
    plumbingTopology: "branched_overhead",
    ceilingLightConnector: tr(
      "Ceiling Rose / Loop-in Overhead Drop",
      "Ceiling Rose / Loop-in 吊顶下引",
      "Ceiling Rose / Loop-in 假天花下引",
      "シーリングローズ／ループイン天井引下",
    ),
    ceilingLightHoverNote: tr(
      "Ceiling Rose / Loop-in · Brown/Blue/PE · 220V (CEM Macau)",
      "Ceiling Rose / Loop-in · 棕L/蓝N/黄绿PE · 220V (CEM 澳电)",
      "Ceiling Rose / Loop-in · 啡L/藍N/黃綠PE · 220V (CEM 澳電)",
      "シーリングローズ・茶L/青N/黄緑PE・220V (CEMマカオ)",
    ),
    plumbingSystem: tr(
      "LECM/DSSCU Approved Corrosion-Resistant Pipe · Pre-Close Pressure/Flood Test · Balcony Anti-Backflow Slope",
      "LECM/DSSCU 认可抗腐管 · 封槽试压闭水 · 阳台废水防倒灌坡度",
      "LECM/DSSCU 認可抗腐喉 · 封坑試壓試水 · 露台廢水防倒灌斜水",
      "LECM/DSSCU認可耐食管・埋設前耐圧湛水試験・バルコニー逆流防止勾配",
    ),
    plumbingSystemPdf: "LECM/DSSCU Approved Pipe | Admin Reg 8/2025 | Balcony Anti-Backflow Slope",
    plumbingPipeSpec: {
      cold: "LECM/DSSCU 抗腐不锈钢/铜喉 DN20",
      hot: "LECM/DSSCU 保温热水管 DN20",
      drain: "uPVC DN50/DN110 (防倒灌坡度)",
    },
    mandatoryLicensing: tr(
      "Macau Registered Electrical Contractor (CEM) + DSSCU Water & Drainage Regs (Admin Reg 8/2025)",
      "澳门注册电业承办商（CEM 澳电指引）+ DSSCU 土地工务局工程规范（含第 8/2025 号行政法规）",
      "澳門註冊電業承辦商（CEM 澳電指引）+ DSSCU 土地工務局工程規範（含第 8/2025 號行政法規）",
      "マカオ登録電気工事業者(CEM)＋DSSCU給排水技術規章(第8/2025号行政法規)",
    ),
    mandatoryLicensingPdf: "Macau Registered Electrical Contractor (CEM) + DSSCU Admin Reg 8/2025",
    redlineBadges: [
      {
        tone: "warn",
        text: tr(
          "CEM 220V 50Hz BS 1363 · Registered Contractor · Brown L / Blue N / Yel-Grn PE",
          "CEM 澳电 220V BS 1363 · 注册电业承办商施工 · 棕L/蓝N/黄绿PE",
          "CEM 澳電 220V BS 1363 · 註冊電業承辦商施工 · 啡L/藍N/黃綠PE",
          "CEM 220V BS 1363・登録電気業者施工・茶L/青N/黄緑PE",
        ),
      },
      {
        tone: "info",
        text: tr(
          "DSSCU Reg 8/2025: LECM-Approved Anti-Corrosion Pipe · Pressure/Flood Test · Balcony Anti-Backflow Slope",
          "DSSCU 第 8/2025 号供排水规章 · LECM 抗腐管 · 封槽试压闭水 & 阳台废水防倒灌坡度",
          "DSSCU 第 8/2025 號供排水規章 · LECM 抗腐喉 · 封坑試壓試水 & 露台廢水防倒灌斜水",
          "DSSCU第8/2025号規章・LECM耐食管・耐圧湛水試験・バルコニー逆流防止勾配",
        ),
      },
    ],
    mandatoryComplianceChecks: [
      {
        id: "mo-cem-wiring",
        level: "warn",
        citation: "CEM Technical Guidelines (Macau)",
        title: tr(
          "CEM 220V BS 1363 Wiring & 30mA RCCB Protection",
          "CEM 澳电 220V 线路指引与 30mA 漏电保护",
          "CEM 澳電 220V 線路指引與 30mA 漏電保護",
          "CEM 220V BS 1363 配線・30mA漏電保護",
        ),
        detail: tr(
          "Follow CEM Macau electrical guidelines: 220V 50Hz BS 1363 13A outlets, IEC wire colors (Brown L / Blue N / Green-Yellow PE), 30 mA RCCB on socket & wet-zone circuits, executed by a Macau registered electrical contractor.",
          "遵循澳电（CEM）电力安装指引：220V 50Hz 英式 BS 1363 13A 插座、棕L/蓝N/黄绿PE 线色，插座及湿区回路加装 30mA 漏电保护，由澳门注册电业承办商施工校验。",
          "遵循澳電（CEM）電力安裝指引：220V 50Hz 英式 BS 1363 13A 蘇底、啡L/藍N/黃綠PE 線色，插座及濕區加裝 30mA 漏電保護，由澳門註冊電業承辦商施工。",
          "CEM（マカオ電力）指針に基づき220V 50Hz BS 1363・IEC線色・30mA漏電遮断器を適用し、登録電気工事業者が施工してください。",
        ),
      },
      {
        id: "mo-dsscu-8-2025",
        level: "warn",
        citation: "DSSCU 供排水技术规章 (第 8/2025 号行政法规)",
        title: tr(
          "DSSCU Plumbing Reg (Admin Reg 8/2025) & Balcony Anti-Backflow",
          "DSSCU《供排水技术规章》（第 8/2025 号行政法规）与阳台防倒灌",
          "DSSCU《供排水技術規章》（第 8/2025 號行政法規）與露台防倒灌",
          "DSSCU給排水規章（第8/2025号行政法規）・バルコニー逆流防止",
        ),
        detail: tr(
          "Under DSSCU Water Supply & Drainage Technical Regulations (including Admin Reg 8/2025), use LECM/DSSCU-recognized corrosion-resistant pipes, separate greywater/stormwater on balconies with ≥1.5%–2% anti-backflow slope, and pass pressure & flood testing before sealing chases.",
          "依土地工务局（DSSCU）《供排水技术规章》（含第 8/2025 号行政法规）：采用 LECM/DSSCU 认可抗腐给水管材，阳台雨水/洗衣废水按规范分流并保证防倒灌坡度与存水弯水封，封槽前须完成试压与闭水测试。",
          "依土地工務局（DSSCU）《供排水技術規章》（含第 8/2025 號行政法規）：採用 LECM/DSSCU 認可抗腐給水喉管，露台雨水/洗衣廢水分流並確保防倒灌斜水，封坑前完成試壓與試水。",
          "DSSCU給排水技術規章（第8/2025号行政法規含む）に基づきLECM認可耐食管を使用し、バルコニー排水の逆流防止勾配・トラップ封水と埋設前の耐圧・湛水試験を徹底してください。",
        ),
      },
      {
        id: "mo-coastal-humidity",
        level: "info",
        citation: "Macau Coastal Marine Climate / DSSCU",
        title: tr(
          "Coastal Salt-Air Anti-Corrosion & Wet-Zone Waterproofing",
          "滨海高盐湿气防腐与厨卫防水层高度",
          "濱海高鹽濕氣防腐與廚衛防水層高度",
          "沿岸塩害防食・水回り防水層高さ",
        ),
        detail: tr(
          "Macau's marine humidity accelerates oxidation on concealed joints: sleeve metal pipes against mortar contact, specify IPX4+ fittings on balconies, and apply ≥1.8 m shower waterproofing.",
          "澳门沿海高湿含盐空气易导致暗管接头腐蚀：暗埋金属管与接头须加防腐护套，露台插座配防溅盖，淋浴区防水涂刷高度 ≥1.8m 并留闭水记录。",
          "澳門沿海高濕易致暗喉接頭氧化：暗埋金屬喉須套防腐膠套，露台蘇底加防水蓋，淋浴區防水刷至 ≥1.8m 並留試水記錄。",
          "マカオの沿岸高湿環境では埋設金属管の防食保護とバルコニー防雨コンセント、浴室1.8m以上の防水層施工が重要です。",
        ),
      },
    ],
  },

  SG: {
    region: "SG",
    label: tr("Singapore (SG)", "新加坡 (SG)", "新加坡 (SG)", "シンガポール (SG)"),
    shortName: tr("Singapore", "新加坡", "新加坡", "シンガポール"),
    code: "SS 638 · SS 636 (HDB / PUB / EMA)",
    pdfCode: "SS 638 | SS 636 | HDB / PUB / EMA (No RC Chasing)",
    voltage: "230V 50Hz",
    nominalVoltageV: 230,
    plugStandard: tr(
      "Type G BS 1363 13A (CPS Safety Mark)",
      "英式 Type G BS 1363 13A（CPS Safety Mark 认证）",
      "英式 Type G BS 1363 13A（CPS Safety Mark 認證）",
      "Type G BS 1363 13A（CPS Safety Mark 認証）",
    ),
    wireColors: tr(
      "Brown L · Blue N · Green-Yellow PE (SS 638 / IEC)",
      "棕 L · 蓝 N · 黄绿 PE（SS 638 / IEC）",
      "啡 L · 藍 N · 黃綠 PE（SS 638 / IEC）",
      "茶 L・青 N・黄緑 PE（SS 638 / IEC）",
    ),
    wireColorsPdf: "Brown L | Blue N | Green-Yellow PE (SS 638)",
    wireSwatches: [
      { role: "L", hex: "#92400E", label: tr("L (Brown)", "火线 L (棕)", "火線 L (啡)", "L (茶)") },
      { role: "N", hex: "#2563EB", label: tr("N (Blue)", "零线 N (蓝)", "零線 N (藍)", "N (青)") },
      { role: "PE", hex: "#16A34A", stripeHex: "#FACC15", label: tr("PE (Grn/Yel)", "地线 PE (黄绿)", "地線 PE (黃綠)", "PE (黄緑)") },
    ],
    socketTopology: "ring_final",
    socketTopologyLabel: tr(
      "13A Ring Final / Radial (32A MCB Ring ≤100m² · SS 638)",
      "13A 环形最终电路 / 放射式（32A MCB 闭环 ≤100㎡ · SS 638）",
      "13A 環形最終電路 / 放射式（32A MCB 閉環 ≤100㎡ · SS 638）",
      "13A リング最終回路／放射回路（32A MCB・SS 638）",
    ),
    ringCircuitMaxAreaM2: 100,
    ringCircuitBreakerA: 32,
    wallChasingAllowed: false,
    wallChasingRule: tr(
      "HDB STRICTLY PROHIBITS chasing RC walls/slabs/plaster → MUST use surface PVC trunking, false ceiling void, or hide behind carpentry",
      "HDB 严禁 RC 墙/楼板/批荡层开槽埋电管 · 须明装线槽 / 吊顶内 / 柜背隐藏",
      "HDB 嚴禁 RC 牆/樓板/批盪層開坑埋電管 · 須明裝線槽 / 假天花 / 櫃背隱藏",
      "HDBはRC壁・スラブへの溝掘削厳禁・露出モール／天井裏／造作家具裏配線必須",
    ),
    wallChasingPdf: "PROHIBITED (HDB): NO RC wall chasing - Surface Trunking / False Ceiling / Behind Carpentry ONLY",
    defaultRoutingStyle: "all_top",
    defaultRoutingMode: "all_top",
    defaultInstall: "trunking",
    plumbingTopology: "sg_surface_boxup",
    ceilingLightConnector: tr(
      "Ceiling Rose / Loop-in Overhead Drop",
      "Ceiling Rose / Loop-in 吊顶下引",
      "Ceiling Rose / Loop-in 假天花下引",
      "シーリングローズ／ループイン天井引下",
    ),
    ceilingLightHoverNote: tr(
      "Ceiling Rose / Surface Trunking · 1.5mm² Brown/Blue/PE · 230V (SS 638)",
      "Ceiling Rose / 明装线槽 · 棕L/蓝N/黄绿PE · 230V (SS 638)",
      "Ceiling Rose / 明裝線槽 · 啡L/藍N/黃綠PE · 230V (SS 638)",
      "シーリングローズ／露出モール・茶L/青N/黄緑PE・230V (SS 638)",
    ),
    plumbingSystem: tr(
      "PUB SS 636 Exposed / Box-up False Wall (NO permanent RC wall burial; ≥600×600mm access hatch) + WELS",
      "PUB SS 636 明装/Box-up 假墙（严禁永久埋结构墙，须留 ≥600×600mm 检修口）+ WELS 节水认证",
      "PUB SS 636 明裝/Box-up 假牆（嚴禁永久埋結構牆，須留 ≥600×600mm 檢修口）+ WELS 節水認證",
      "PUB SS 636 露出／ボックスアップ仮壁（RC壁埋設禁止・600×600mm点検口必須）＋WELS",
    ),
    plumbingSystemPdf: "PUB SS 636 Surface/Box-up (NO RC burial, >=600x600mm Access Hatch) + WELS",
    plumbingPipeSpec: {
      cold: "PUB SS 636 明装不锈钢/铜管 DN22",
      hot: "PUB SS 636 保温铜管 DN15",
      drain: "uPVC DN50/DN100 (Box-up + 检修口)",
    },
    mandatoryLicensing: tr(
      "EMA Licensed Electrical Worker (LEW) + PUB Licensed Plumber (HDB Permit for concealed/wet works)",
      "EMA 持牌电工 (LEW) + PUB 持牌水管工（HDB 装修许可与防空房禁改）",
      "EMA 持牌電工 (LEW) + PUB 持牌水喉匠（HDB 裝修許可）",
      "EMA免許電気技術者(LEW)＋PUB免許配管工（HDB改修許可）",
    ),
    mandatoryLicensingPdf: "EMA Licensed Electrical Worker (LEW) + PUB Licensed Plumber",
    redlineBadges: [
      {
        tone: "risk",
        text: tr(
          "HDB: NO RC Wall Chasing — Surface Trunking / False Ceiling / Behind Carpentry ONLY",
          "HDB 严禁 RC 墙开槽埋电管 · 须明装线槽/吊顶/柜背隐藏",
          "HDB 嚴禁 RC 牆開坑埋電管 · 須明裝線槽/假天花/櫃背隱藏",
          "HDB厳禁：RC壁溝掘削不可・露出モール／天井裏／家具裏のみ",
        ),
      },
      {
        tone: "warn",
        text: tr(
          "PUB SS 636: Box-up Plumbing MUST Reserve ≥600×600mm Access Hatch + WELS",
          "PUB 假墙包管须留 600×600mm 检修口 · 严禁永久封埋结构墙",
          "PUB 假牆包喉須留 600×600mm 檢修口 · 嚴禁永久封埋結構牆",
          "PUB SS 636：仮壁配管は600×600mm以上の点検口必須＋WELS適合",
        ),
      },
    ],
    mandatoryComplianceChecks: [
      {
        id: "sg-hdb-no-wall-chasing",
        level: "risk",
        citation: "HDB Renovation Guidelines · SS 638",
        title: tr(
          "HDB Prohibits Chasing RC Walls for Electrical Conduits",
          "HDB 严禁 RC 结构墙开槽埋电管（SS 638）",
          "HDB 嚴禁 RC 結構牆開坑埋電管（SS 638）",
          "HDBはRC壁の電線管溝掘削厳禁（SS 638）",
        ),
        detail: tr(
          "HDB strictly forbids hacking or chasing reinforced-concrete walls, slabs, or plaster to conceal electrical conduits. Route wiring via surface PVC trunking, false ceiling voids, or behind carpentry, certified by an EMA Licensed Electrical Worker (LEW) with 30 mA RCCB.",
          "新加坡 HDB 组屋严禁在 RC 混凝土墙、楼板或批荡层开槽暗埋电管！必须采用明装 PVC 线槽、假天花吊顶内走线或藏于定制柜背板后，并由 EMA 持牌电工（LEW）按 SS 638 规范施工验收。",
          "新加坡 HDB 組屋嚴禁喺 RC 結構牆、樓板或批盪層開坑暗埋電管！必須採用明裝 PVC 線槽、假天花吊頂內走線或藏於櫃背，由 EMA 持牌電工（LEW）按 SS 638 施工。",
          "HDBではRC壁・スラブへの電線管溝掘削が厳禁です。露出モール・吊り天井内・造作家具裏で配線し、EMA免許LEWがSS 638に準拠し施工してください。",
        ),
      },
      {
        id: "sg-pub-ss636-hatch",
        level: "warn",
        citation: "PUB SS 636 · WELS Regulations",
        title: tr(
          "PUB SS 636 Surface/Box-Up Plumbing & 600×600mm Access Hatch",
          "PUB SS 636 明装/假墙包管须留 600×600mm 检修口",
          "PUB SS 636 明裝/假牆包喉須留 600×600mm 檢修口",
          "PUB SS 636 露出/仮壁配管・600×600mm点検口必須",
        ),
        detail: tr(
          "PUB SS 636 prohibits permanently embedding water pipes in structural RC walls. Run pipes surface-mounted or inside a boxed-up false wall with a ≥600×600 mm inspection hatch, installed by a PUB Licensed Plumber using WELS-rated fittings.",
          "依据 PUB SS 636 规范，冷热水管严禁永久封埋于结构墙体，须明装或做 Box-up 假墙包管并预留 ≥600×600mm 检修口；须由 PUB 持牌水管工施工并选用 WELS 认证节水洁具。",
          "依據 PUB SS 636 規範，冷熱水喉嚴禁永久埋入結構牆，須明裝或做 Box-up 假牆並預留 ≥600×600mm 檢修口，由 PUB 持牌水喉匠施工並選用 WELS 潔具。",
          "PUB SS 636により給水管のRC壁埋設は禁止。露出配管または600×600mm以上の点検口付ボックスアップ仮壁とし、PUB免許配管工とWELS適合器具を使用してください。",
        ),
      },
      {
        id: "sg-ss638-ring-32a",
        level: "info",
        citation: "SS 638 · EMA LEW",
        title: tr(
          "SS 638 230V 13A Ring Final (32A MCB) & IEC Wire Colors",
          "SS 638 230V 13A 环形电路（32A MCB）与线色规范",
          "SS 638 230V 13A 環形電路（32A MCB）與線色規範",
          "SS 638 230V 13Aリング回路（32A MCB）・IEC線色",
        ),
        detail: tr(
          "General 13A BS 1363 socket circuits use 32A MCB Ring Final (≤100 m²) or 20A Radial topology with IEC colors (Brown L / Blue N / Green-Yellow PE) and 30 mA RCCB; keep all routing completely out of the HDB Household Shelter.",
          "新加坡 230V 50Hz 通用 13A 插座采用 32A MCB 环形最终电路（≤100㎡）或 20A 放射回路，严格执行棕L/蓝N/黄绿PE 线色与 30mA RCCB 漏保，并避开组屋防空房（Household Shelter）。",
          "新加坡 230V 50Hz 13A 蘇底採用 32A MCB 環形最終電路（≤100㎡）或 20A 放射迴路，嚴格執行啡L/藍N/黃綠PE 與 30mA 漏保，並完全避開防空房。",
          "シンガポール230V 50Hzの13Aコンセントは32A MCBリング回路（100m²以下）または20A放射回路とし、IEC線色・30mA RCCB・シェルター回避を厳守してください。",
        ),
      },
    ],
  },

  JP: {
    region: "JP",
    label: tr("Japan (JP)", "日本 (JP)", "日本 (JP)", "日本 (JP)"),
    shortName: tr("Japan", "日本", "日本", "日本"),
    code: "JIS C 0303 · JEAC 8001 (内線規程) · さや管ヘッダー工法",
    pdfCode: "JIS C 0303 | JEAC 8001 | Header Star Plumbing (PEX)",
    voltage: "100V/200V (东50Hz/西60Hz)",
    nominalVoltageV: 100,
    plugStandard: tr(
      "JIS Type A/B 15A 100V (200V dedicated for AC/IH)",
      "JIS A/B型 15A 100V（空调/IH 炉具 200V 专用插座）",
      "JIS A/B型 15A 100V（冷氣／IH 爐具 200V 專用）",
      "JIS A/B型 15A 100V（エアコン・IH用200V専用コンセント）",
    ),
    wireColors: tr(
      "VVF Black L · White N · Green E (JEAC 8001)",
      "VVF 黑 L · 白 N · 绿 E（JEAC 8001 内线规程）",
      "VVF 黑 L · 白 N · 綠 E（JEAC 8001 內線規程）",
      "VVF 黒 L・白 N・緑 E（JEAC 8001 内線規程）",
    ),
    wireColorsPdf: "VVF Black L | White N | Green E (JEAC 8001)",
    wireSwatches: [
      { role: "L", hex: "#111827", label: tr("L (Black)", "非接地黑 L", "非接地黑 L", "黒 L (非接地)") },
      { role: "N", hex: "#F8FAFC", label: tr("N (White)", "接地侧白 N", "接地側白 N", "白 N (接地側)") },
      { role: "PE", hex: "#16A34A", label: tr("E (Green)", "保护地绿 E", "保護地綠 E", "緑 E (アース)") },
    ],
    socketTopology: "radial",
    socketTopologyLabel: tr(
      "Radial VVF 1.6mm/2.0mm (100V 15A/20A · 200V AC/IH dedicated)",
      "放射式 VVF 1.6mm/2.0mm（100V 15A/20A · 200V 空调/IH 专线）",
      "放射式 VVF 1.6mm/2.0mm（100V 15A/20A · 200V 冷氣/IH 專線）",
      "放射状 VVF 1.6mm/2.0mm（100V 15A/20A・200V専用回路）",
    ),
    wallChasingAllowed: true,
    wallChasingRule: tr(
      "Run VVF flat cable inside timber wall cavities / ceiling plenum (no masonry wall chasing needed)",
      "木造壁内空腔 / 吊顶内穿行 VVF 扁电缆（无需混凝土开槽）",
      "木造壁內空腔／假天花內穿行 VVF 扁電纜（無需石屎開坑）",
      "木造壁内中空・天井懐へVVFケーブルを転がし／隠蔽配線（コンクリート溝掘削不要）",
    ),
    wallChasingPdf: "Timber Wall Cavity / Ceiling Plenum VVF Routing (No Masonry Chasing)",
    defaultRoutingStyle: "jp_cavity_header",
    defaultRoutingMode: "all_top",
    defaultInstall: "ceilingVoid",
    plumbingTopology: "jp_header_star",
    ceilingLightConnector: tr(
      "Hikkake Ceiling Rosette (引掛シーリング)",
      "引掛シーリング (引挂式灯座 Rosette)",
      "引掛シーリング (引掛式燈座 Rosette)",
      "引掛シーリング（ローゼット）",
    ),
    ceilingLightHoverNote: tr(
      "引掛シーリング (Rosette) · VVF 1.6mm · 100V (JIS C 0303)",
      "引掛シーリング · VVF 1.6mm · 100V (JIS C 0303)",
      "引掛シーリング · VVF 1.6mm · 100V (JIS C 0303)",
      "引掛シーリング · VVF 1.6mm · 100V (JIS C 0303)",
    ),
    plumbingSystem: tr(
      "Header Plumbing (さや管ヘッダー工法: Central Manifold → Joint-Free Sleeved PEX Star Runs to Every Fixture)",
      "さや管ヘッダー工法（集中分水器 → 保护鞘管内无接头 PEX 星型直达各点位）",
      "さや管ヘッダー工法（集中分水器 → 保護鞘管內無接頭 PEX 星型直達各點位）",
      "さや管ヘッダー工法（集中ヘッダー → 保護さや管内・継手なし架橋ポリ管を各器具へ放射直結）",
    ),
    plumbingSystemPdf: "Header Plumbing (Saya-kan Header: Central Manifold -> Star Joint-Free PEX, 0 Tees)",
    plumbingPipeSpec: {
      cold: "青鞘管 PEX-13A (星型无接头)",
      hot: "粉鞘管 PEX-13A (星型无接头)",
      drain: "VU/VP DN50/DN100",
    },
    mandatoryLicensing: tr(
      "Class-2 Licensed Electrician (第二種電気工事士) required for all fixed VVF wiring & 引掛シーリング",
      "第二種電気工事士（日本国家持证电工施工固定 VVF 线路与引挂灯座）",
      "第二種電気工事士（日本國家持證電工施工固定 VVF 線路）",
      "第二種電気工事士（固定VVF配線・引掛シーリング取付に国家資格必須）",
    ),
    mandatoryLicensingPdf: "Class-2 Licensed Electrician (Dai-2-shu Denki Kojishi) Required",
    redlineBadges: [
      {
        tone: "info",
        text: tr(
          "さや管ヘッダー工法: Central Header Box → Dedicated Blue/Pink Sleeved PEX Star Runs (0 Mid-Wall Tees)",
          "さや管ヘッダー工法 · 冷热集中分水器 → 蓝/粉鞘管 PEX 星型直达（墙内零三通接头）",
          "さや管ヘッダー工法 · 冷熱集中分水器 → 藍/粉鞘管 PEX 星型直達（牆內零三通接頭）",
          "さや管ヘッダー工法・集中ヘッダーから青/桃さや管PEXを星型直結（壁内継手ゼロ）",
        ),
      },
      {
        tone: "warn",
        text: tr(
          "引掛シーリング (Rosette) · VVF Black L/White N/Green E · 100V/200V · 第二種電気工事士",
          "引掛シーリング 引挂灯座 · VVF 黑L/白N/绿E · 100V(东50Hz/西60Hz)/200V · 第二種電気工事士",
          "引掛シーリング 燈座 · VVF 黑L/白N/綠E · 100V/200V · 第二種電気工事士",
          "引掛シーリング・VVF黒L/白N/緑E・100V(東50Hz/西60Hz)/200V・第二種電気工事士必須",
        ),
      },
    ],
    mandatoryComplianceChecks: [
      {
        id: "jp-header-plumbing",
        level: "info",
        citation: "JIS K 6769 · さや管ヘッダー工法",
        title: tr(
          "Header Plumbing (さや管ヘッダー工法): Zero Mid-Wall Tee Joints",
          "さや管ヘッダー工法：分水器星型直达、墙内零三通",
          "さや管ヘッダー工法：分水器星型直達、牆內零三通",
          "さや管ヘッダー工法：集中ヘッダー星型配管・壁内継手ゼロ",
        ),
        detail: tr(
          "Route dedicated joint-free sleeved PEX lines (blue cold / pink hot) straight from a central Header Box to every fixture with zero concealed tee joints, allowing future pipe pull-and-replace without opening walls.",
          "采用日本主流「さや管ヘッダー工法」：冷热总分水器（ヘッダー）分别以蓝鞘/粉鞘护套包裹无接头 PEX 管星型直达每个用水点，墙体/地板内零三通接头，大幅降低漏水风险且支持免拆墙抽换水管。",
          "採用日本主流「さや管ヘッダー工法」：冷熱分水器以藍/粉鞘管包裹無接頭 PEX 星型直達各用水點，牆內零三通接頭，支持日後免拆牆抽換喉管。",
          "集中ヘッダーから各器具へ青（給水）・桃（給湯）さや管入り架橋ポリエチレン管を継手なしで放射配管し、漏水防止と将来の管更新性を確保します。",
        ),
      },
      {
        id: "jp-jeac8001-vvf",
        level: "warn",
        citation: "JIS C 0303 · JEAC 8001 (内線規程)",
        title: tr(
          "JEAC 8001 VVF Wiring, 100V/200V Dual Supply & 引掛シーリング",
          "JEAC 8001 VVF 线色、100V/200V 分压与引掛シーリング",
          "JEAC 8001 VVF 線色、100V/200V 分壓與引掛シーリング",
          "JEAC 8001 VVF線色・100V/200V・引掛シーリング",
        ),
        detail: tr(
          "Use VVF 1.6mm/2.0mm cable (Black L / White N / Green E), terminate ceiling lights with standard 引掛シーリング (Hikkake Ceiling Rosette) at 100V (50Hz East / 60Hz West), and provide dedicated 200V circuits for IH hob and large AC units.",
          "按 JIS C 0303 / JEAC 8001 内线规程：采用 VVF 1.6mm/2.0mm 扁线（黑L/白N/绿E），顶灯统一预装「引掛シーリング」引挂式灯座（100V 东50Hz/西60Hz），IH 灶与大匹数空调单拉 200V 专线。",
          "按 JIS C 0303 / JEAC 8001 內線規程：採用 VVF 1.6mm/2.0mm（黑L/白N/綠E），頂燈預裝「引掛シーリング」燈座（100V），IH 爐與大冷氣拉 200V 專線。",
          "JIS C 0303・内線規程JEAC 8001に従い、VVF（黒L/白N/緑E）と引掛シーリングを標準施工し、IH・大型エアコンは単相200V専用回路としてください。",
        ),
      },
      {
        id: "jp-denki-kojishi",
        level: "warn",
        citation: "電気工事士法 (Electrical Contractors Law)",
        title: tr(
          "Mandatory Class-2 Electrician License (第二種電気工事士)",
          "固定电气施工须由「第二種電気工事士」持证操作",
          "固定電氣施工須由「第二種電気工事士」持證操作",
          "第二種電気工事士（国家資格必須）",
        ),
        detail: tr(
          "Under Japan's Electrical Contractors Law, all fixed VVF wiring, breaker terminations, and installing 引掛シーリング ceiling bases must be performed by a licensed 第二種電気工事士 (DIY fixed wiring is illegal).",
          "依日本《電気工事士法》，所有固定 VVF 走线、插座接线与安装「引掛シーリング」底座必须由持证「第二種電気工事士」施工（仅灯具插入灯座步骤可由业主自助完成）。",
          "依日本《電気工事士法》，所有固定 VVF 配線與安裝「引掛シーリング」底座必須由持證「第二種電気工事士」施工。",
          "電気工事士法により、VVF固定配線・コンセント接続・引掛シーリング本体の取付は必ず「第二種電気工事士」が行う必要があります。",
        ),
      },
    ],
  },

  US: {
    region: "US",
    label: tr("United States (US)", "美国 (US)", "美國 (US)", "米国 (US)"),
    shortName: tr("US (NEC)", "美国", "美國", "米国"),
    code: "NEC (NFPA 70) · IPC",
    pdfCode: "NEC (NFPA 70) | IPC",
    voltage: "120V/240V 60Hz",
    nominalVoltageV: 120,
    plugStandard: tr("NEMA 5-15R / 5-20R (GFCI/AFCI)", "美标 NEMA 5-15R/20R (GFCI/AFCI)", "美標 NEMA 5-15R/20R", "米国 NEMA 5-15R/20R"),
    wireColors: tr("Black/Red L · White N · Green/Bare G (NEC)", "黑/红 L · 白 N · 绿/裸铜 G (NEC)", "黑/紅 L · 白 N · 綠/裸銅 G", "黒/赤 L・白 N・緑 G (NEC)"),
    wireColorsPdf: "Black/Red L | White N | Green/Bare G (NEC)",
    wireSwatches: [
      { role: "L", hex: "#111827", label: tr("Hot (Blk/Red)", "火线 (黑/红)", "火線 (黑/紅)", "L (黒/赤)") },
      { role: "N", hex: "#F8FAFC", label: tr("Neutral (White)", "零线 (白)", "零線 (白)", "N (白)") },
      { role: "PE", hex: "#16A34A", label: tr("Ground (Grn)", "地线 (绿)", "地線 (綠)", "G (緑)") },
    ],
    socketTopology: "radial",
    socketTopologyLabel: tr("Radial 15A/20A Branch (NM-B Romex · AFCI/GFCI)", "放射式 15A/20A 分支（NM-B · AFCI/GFCI）", "放射式 15A/20A 分支", "放射状 15A/20A 分岐回路"),
    wallChasingAllowed: true,
    wallChasingRule: tr("Stud-cavity routing (NM-B / EMT conduit with nail plates per NEC 300.4)", "木龙骨空腔走线（加护钉钢片 · NEC 300.4）", "木龍骨空腔走線（NEC 300.4）", "スタッド壁内配線（NEC 300.4）"),
    wallChasingPdf: "Stud-cavity NM-B/EMT routing with nail plates (NEC 300.4)",
    defaultRoutingStyle: "all_top",
    defaultRoutingMode: "all_top",
    defaultInstall: "concealed",
    plumbingTopology: "branched_overhead",
    ceilingLightConnector: tr("Octagon Ceiling Junction Box (NEC 314)", "美标八角接线盒 (NEC 314)", "美標八角接線盒 (NEC 314)", "八角シーリングボックス (NEC 314)"),
    ceilingLightHoverNote: tr("Octagon J-Box · NM-B 14AWG · 120V (NEC)", "八角接线盒 · NM-B 14AWG · 120V (NEC)", "八角接線盒 · 120V (NEC)", "八角ボックス・120V (NEC)"),
    plumbingSystem: tr("IPC PEX-A / Copper · 1/4\" per ft Drain Slope · GFCI Wet Protection", "IPC PEX-A / 铜管 · 1/4\"/ft 排水坡度", "IPC PEX-A / 銅管", "IPC PEX-A・銅管システム"),
    plumbingSystemPdf: "IPC PEX-A / Copper | 2% Gravity Drain",
    plumbingPipeSpec: { cold: "PEX-A 3/4\"", hot: "PEX-A 1/2\"", drain: "ABS/PVC 2\"/3\"" },
    mandatoryLicensing: tr("State-Licensed Electrician & Plumber + Municipal Rough-in Inspection", "美国州持牌电工/水工 + 市政隐蔽工程验收", "州持牌電工/水工 + 市政驗收", "州免許電気・配管工＋自治体検査"),
    mandatoryLicensingPdf: "State-Licensed Electrician & Plumber + Rough-In Permit",
    redlineBadges: [
      { tone: "warn", text: tr("NEC: Mandatory GFCI (wet zones) & AFCI (living/bedrooms) breakers", "NEC 强制要求湿区 GFCI + 卧客厅 AFCI 双重保护", "NEC 強制濕區 GFCI + 居室 AFCI", "NEC：湿区GFCI・居室AFCI必須") },
    ],
    mandatoryComplianceChecks: [
      {
        id: "us-nec-gfci-afci",
        level: "warn",
        citation: "NEC (NFPA 70) 210.8 / 210.12",
        title: tr(
          "NEC GFCI & AFCI Circuit Protection",
          "NEC 湿区 GFCI 与居室 AFCI 保护",
          "NEC 濕區 GFCI 與居室 AFCI 保護",
          "NEC 水回りGFCI・居室AFCI保護",
        ),
        detail: tr(
          "Provide GFCI protection for all kitchen, bathroom, laundry and outdoor receptacles, and AFCI protection for bedroom and living-room branch circuits per NEC 210.8 / 210.12.",
          "按美国 NEC 210.8 / 210.12：厨卫、洗衣区与户外插座须设 GFCI 漏电保护，卧室与客厅照明插座分支回路须设 AFCI 电弧故障保护。",
          "按美國 NEC 210.8 / 210.12：廚衛及戶外插座須設 GFCI，睡房與客廳分路須設 AFCI。",
          "NEC 210.8/210.12に基づき水回りGFCI・居室AFCI保護を設けてください。",
        ),
      },
    ],
  },

  AU: {
    region: "AU",
    label: tr("Australia (AU)", "澳洲 (AU)", "澳洲 (AU)", "オーストラリア (AU)"),
    shortName: tr("Australia", "澳洲", "澳洲", "豪州"),
    code: "AS/NZS 3000 · AS/NZS 3500",
    pdfCode: "AS/NZS 3000 (Wiring Rules) | AS/NZS 3500",
    voltage: "230V 50Hz",
    nominalVoltageV: 230,
    plugStandard: tr("AS/NZS 3112 Type I 10A/15A (switched)", "澳标 Type I 10A/15A（带开关）", "澳標 Type I 10A/15A", "豪州 Type I 10A/15A"),
    wireColors: tr("Brown/Red Active · Light Blue N · Green-Yellow E (AS/NZS 3000)", "棕/红火线 · 浅蓝 N · 黄绿 E (AS/NZS 3000)", "啡/紅火線 · 淺藍 N · 黃綠 E", "茶/赤 L・水色 N・黄緑 E"),
    wireColorsPdf: "Brown/Red Active | Lt-Blue N | Grn-Yel E (AS/NZS 3000)",
    wireSwatches: [
      { role: "L", hex: "#92400E", label: tr("Active (Brn/Red)", "火线 (棕/红)", "火線 (啡/紅)", "L (茶/赤)") },
      { role: "N", hex: "#38BDF8", label: tr("Neutral (Blue)", "零线 (浅蓝)", "零線 (淺藍)", "N (水色)") },
      { role: "PE", hex: "#16A34A", stripeHex: "#FACC15", label: tr("Earth (Grn/Yel)", "地线 (黄绿)", "地線 (黃綠)", "E (黄緑)") },
    ],
    socketTopology: "radial",
    socketTopologyLabel: tr("Radial 20A Power / 10A Lighting (30mA RCBO on ALL final subcircuits)", "放射式 20A 插座 / 10A 照明（AS/NZS 3000 全回路 30mA 漏保）", "放射式 20A 插座 / 10A 照明", "放射状 20A電源/10A照明（全回路RCBO）"),
    wallChasingAllowed: true,
    wallChasingRule: tr("Timber/steel stud cavity TPS routing (AS/NZS 3000)", "轻钢/木龙骨空腔 TPS 电缆暗敷（AS/NZS 3000）", "龍骨空腔 TPS 暗敷", "スタッド壁内TPS配線（AS/NZS 3000）"),
    wallChasingPdf: "Stud-cavity TPS wiring (AS/NZS 3000)",
    defaultRoutingStyle: "all_top",
    defaultRoutingMode: "all_top",
    defaultInstall: "concealed",
    plumbingTopology: "branched_overhead",
    ceilingLightConnector: tr("Batten Holder / Ceiling Rose (AS/NZS 3000)", "Batten Holder / 吊顶接线座", "Batten Holder / 假天花接線座", "バトンホルダー／シーリングローズ"),
    ceilingLightHoverNote: tr("Batten Holder / Ceiling Rose · TPS 1.5mm² · 230V (AS/NZS 3000)", "Batten Holder · TPS 1.5mm² · 230V (AS/NZS 3000)", "Batten Holder · 230V (AS/NZS 3000)", "バトンホルダー・230V (AS/NZS 3000)"),
    plumbingSystem: tr("AS/NZS 3500 PEX/Copper + 50°C Tempering Valve + WaterMark", "AS/NZS 3500 PEX/铜管 + 50℃ 恒温混水阀 + WaterMark 认证", "AS/NZS 3500 PEX/銅管 + WaterMark", "AS/NZS 3500 PEX/銅管＋50°C調温弁＋WaterMark"),
    plumbingSystemPdf: "AS/NZS 3500 PEX/Copper + 50C Tempering Valve + WaterMark",
    plumbingPipeSpec: { cold: "WaterMark PEX DN20", hot: "WaterMark PEX DN16 (50°C)", drain: "DWV PVC DN50/DN100" },
    mandatoryLicensing: tr("Licensed Electrician (Certificate of Compliance) + Licensed Plumber (WaterMark)", "澳洲持牌电工签发合规证书 + 持牌水管工（WaterMark）", "澳洲持牌電工 + 持牌水喉匠（WaterMark）", "豪州免許電気工事士＋免許配管工（WaterMark）"),
    mandatoryLicensingPdf: "Licensed Electrician (CoC) + Licensed Plumber (WaterMark)",
    redlineBadges: [
      { tone: "warn", text: tr("AS/NZS 3000: 30mA RCD mandatory on ALL final subcircuits (incl. lighting)", "AS/NZS 3000：所有最终回路（含照明）均强制 30mA 漏保 · 严禁无证 DIY", "AS/NZS 3000：全迴路強制 30mA 漏保", "AS/NZS 3000：照明含む全回路30mA RCD必須") },
    ],
    mandatoryComplianceChecks: [
      {
        id: "au-as3000-rcd",
        level: "warn",
        citation: "AS/NZS 3000:2018 · AS/NZS 3500",
        title: tr(
          "AS/NZS 3000 Full-Circuit RCD & WaterMark Plumbing",
          "AS/NZS 3000 全回路漏保与 WaterMark 水管认证",
          "AS/NZS 3000 全迴路漏保與 WaterMark 水管認證",
          "AS/NZS 3000 全回路RCD・WaterMark配管認証",
        ),
        detail: tr(
          "AS/NZS 3000 requires 30 mA RCD/RCBO protection on all domestic final subcircuits (including lighting) and prohibits DIY fixed electrical work. Plumbing fixtures must carry WaterMark certification with a 50 °C tempering valve on bathroom hot supply.",
          "依澳洲 AS/NZS 3000：住宅全部最终回路（含照明）须装 30mA 漏保，严禁无证 DIY；洁具与管件须具 WaterMark 认证，浴室热水须配 50℃ 恒温限温阀（AS/NZS 3500）。",
          "依澳洲 AS/NZS 3000：全屋迴路（含照明）須裝 30mA 漏保；水件須具 WaterMark 認證並配 50℃ 限溫閥。",
          "AS/NZS 3000により照明含む全回路に30mA RCDが必要。給水器具はWaterMark認証と50°C調温弁が必須です。",
        ),
      },
    ],
  },
};

const VALID_REGION_SET = new Set<string>(Object.keys(MEP_REGIONAL_STANDARDS));

/**
 * Deterministically resolve the applicable regional MEP standard from country/market code
 * (and optional homeName hint when country code is unrecognized/omitted).
 */
export function resolveMepStandard(country?: string, homeName?: string): MepRegionalStandard {
  const code = (country ?? "").trim().toUpperCase();
  if (VALID_REGION_SET.has(code)) {
    return MEP_REGIONAL_STANDARDS[code as MepRegionCode];
  }
  // Clean fallbacks for adjacent Type-G markets when explicitly given
  if (code === "MY" || code === "AE") {
    return MEP_REGIONAL_STANDARDS.SG;
  }

  // Optional homeName / project heuristic when country is omitted or unrecognized
  const hint = (homeName ?? "").trim();
  if (hint) {
    if (/澳门|澳門|macau|macao|氹仔|路环|路環|taipa|cotai/i.test(hint)) return MEP_REGIONAL_STANDARDS.MO;
    if (/香港|hong\s*kong|九龙|九龍|太古|沙田|将军澳|將軍澳|kowloon|tsim/i.test(hint)) return MEP_REGIONAL_STANDARDS.HK;
    if (/新加坡|singapore|组屋|組屋|hdb|bto|tengah|punggol|tampines/i.test(hint)) return MEP_REGIONAL_STANDARDS.SG;
    if (/日本|japan|东京|東京|大阪|京都|横浜|一户建|一戶建|一戸建|ikkodate|ldk/i.test(hint)) return MEP_REGIONAL_STANDARDS.JP;
    if (/中国|中國|深圳|广州|廣州|上海|北京|珠海|佛山|东莞|東莞|杭州|成都|万科|萬科|大湾区|大灣區/i.test(hint)) return MEP_REGIONAL_STANDARDS.CN;
    if (/美国|美國|usa|united\s*states|new\s*york|seattle|california|texas/i.test(hint)) return MEP_REGIONAL_STANDARDS.US;
    if (/澳洲|澳大利亚|澳大利亞|australia|sydney|melbourne|brisbane/i.test(hint)) return MEP_REGIONAL_STANDARDS.AU;
  }

  return MEP_REGIONAL_STANDARDS.CN;
}
