"use client";

// 水电自动设计面板：强弱电电路 + 水路自动走管 + 地暖盘管 + 墙面展开图 + 3D 透视联动。所有数字来自纯计算引擎。
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { electricalPlan, type Circuit } from "@/lib/home/electric/plan";
import { buildMepHandoverSheet } from "@/lib/home/electric/handover";
import { CLASS_COLOUR, CLASS_LABEL, DEVICE_LABEL, tr, type CircuitClass } from "@/lib/home/electric/labels";
import { COPPER_RHO, DROP_LIMIT, SIMULTANEITY } from "@/lib/home/electric/settings";
import { wallElevation } from "@/lib/home/electric/elevation";
import { wallIndex } from "@/lib/home/electric/walls";
import { ceilingWallPlan } from "@/lib/home/ceilingWall";
import { computeHvacPlan } from "@/lib/home/hvac";
import { detectMepFurnitureConflicts } from "@/lib/home/mep/conflicts";
import { detectMepCrossings } from "@/lib/home/mep/crossings";
import { MEP_REGIONAL_STANDARDS, PRIMARY_MEP_REGIONS, resolveMepStandard } from "@/lib/home/mep/standards";
import { WIFI_TOPOLOGY_META } from "@/lib/home/mep/wifiHeatmap";
import { plumbingPlan, PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL } from "@/lib/home/plumbing/plan";
import { PLUMB_COLOUR, type PlumbSystem } from "@/lib/home/plumbing/labels";
import { HEATING_PATTERNS, HEATING_SYSTEMS, heatingPathToSvgD, heatingPlan, type HeatingPattern, type HeatingSettings, type HeatingSystem } from "@/lib/home/heating";
import { buildMepBom, mepBomToCsv } from "@/lib/home/mepBom";
import {
  AC_TYPES, INSTALL_METHODS, KITCHEN_APPLIANCES, LAUNDRY_APPLIANCES, ROUTING_MODES, SMART_LEVELS, SMART_PROTOCOLS, WATER_HEATERS, WIFI_TOPOLOGIES,
  type CatalogItem, type Design, type ElectricSettings, type I18n, type Lang, type MepRegionCode, type RoutingMode, type Units, type UtilityPoint, type WifiTopology,
} from "@/lib/home/types";
import { DEFAULT_MEP_VISIBLE, type MepVisibleSystems } from "@/lib/home/mep/visibility";
import { PlanDiagram, type Drawing } from "./PlanTools";
import { bigInputOf, fmtArea, fmtRoomLen, metresFromBig, unitsOf } from "@/lib/home/units";
import { PanelHeader, SegmentedTabs } from "./PanelPrimitives";
import { RenoQuoteCard } from "./RenoQuoteCard";
import { MepPointEditorCard } from "./MepPointEditorCard";
import { MepSwitchApplianceCard } from "./MepSwitchApplianceCard";
import { MepHvacErvCard } from "./MepHvacErvCard";
import { MepHandoverSheetCard } from "./MepHandoverSheetCard";

const C = {
  tabElectric: tr("Elec & Smart", "电路与弱电", "電路與弱電", "電気・弱電"),
  tabPlumbing: tr("Plumbing", "水路自动走管", "水路自動走喉", "給排水配管"),
  tabHeating: tr("Heating & BOM", "地暖与水电BOM", "地暖與水電BOM", "床暖房・積算BOM"),
  tabElevation: tr("Wall elevation", "墙面展开图", "牆面展開圖", "壁面展開図"),
  routingModeLabel: tr("Routing craft", "走线工艺", "走線工藝", "配線工法"),
  stdHeader: tr("Active MEP Standard", "当前执行水电规范", "目前執行水電規範", "適用設備規格"),
  stdAutoTag: tr("Matched", "自动匹配", "自動匹配", "自動一致"),
  stdPreviewTag: tr("Live compare", "实时切换对比", "實時切換對比", "リアルタイム比較"),
  stdVoltagePlug: tr("Voltage & Plug", "电压 / 插头", "電壓 / 插頭", "電圧・プラグ"),
  stdWireColor: tr("Wire Colors", "线色标准", "線色標準", "電線色"),
  stdChasing: tr("Wall Chasing", "墙体开槽", "牆體開坑", "壁溝掘削"),
  stdPlumbing: tr("Plumbing Craft", "给排水工法", "給排水工法", "給排水工法"),
  stdCeiling: tr("Ceiling Drop", "顶灯连接", "頂燈連接", "天井照明接続"),
  stdLicense: tr("Mandatory License", "持牌 / 验收", "持牌 / 驗收", "有資格・検査"),
  ringBadge: tr("RING 32A", "环形 32A", "環形 32A", "リング32A"),
  jpStarBadge: tr("Header Star · 0 Tees", "分水器星型 · 0三通", "分水器星型 · 0三通", "ヘッダー星型・継手0"),
  modeWaterTopElecFloor: tr("Water-Top / Elec-Floor", "水走顶电走地", "水走頂電走地", "水天井・電床"),
  modeAllTop: tr("All Overhead 90°", "全走顶横平竖直", "全走頂橫平豎直", "全天井直交"),
  modePointToPoint: tr("Point-to-Point Swept", "点对点大弯", "點對點大彎", "活線大曲り"),
  sync3dXray: tr("Sync 3D X-Ray", "在 3D 中同步透视", "喺 3D 中同步透視", "3D 透視と同期"),
  wifiCardTitle: tr("Whole-Home Networking & 5GHz Wi-Fi", "全屋组网 & Wi-Fi 覆盖", "全屋組網 & Wi-Fi 覆蓋", "全館ネットワーク・5GHz Wi-Fi"),
  wifiHeatmapBtn: tr("3D Wi-Fi Heatmap", "3D Wi-Fi 热力图", "3D Wi-Fi 熱力圖", "3D Wi-Fi ヒートマップ"),
  wifiHeatmapOn: tr("Heatmap ON", "热力图已开启", "熱力圖已開啟", "ヒートマップ ON"),
  wifiKpiCov: tr("5GHz Cov.", "5GHz 覆盖", "5GHz 覆蓋", "5GHz カバー"),
  wifiKpiNodes: tr("Nodes", "组网节点", "組網節點", "機器台数"),
  wifiKpiDead: tr("Dead Rooms", "死角房间", "死角房間", "死角ルーム"),
  wifiKpiBackhaul: tr("Backhaul", "弱电回程", "弱電回程", "配線延長"),
  wifiGradeExcellent: tr("Full", "满格", "滿格", "良好"),
  wifiGradeFair: tr("Weak", "衰减", "衰減", "減衰"),
  wifiGradeDead: tr("Dead Zone", "死角", "死角", "死角"),
  wifiUpgradeCta: tr(
    "✨ Upgrade to AC + PoE AP for Dead-Zone-Free 5GHz Coverage",
    "✨ 一键升级 AC+PoE AP 全屋无死角覆盖",
    "✨ 一鍵升級 AC+PoE AP 全屋無死角覆蓋",
    "✨ AC+PoE AP へ一括アップグレード（全室死角ゼロ）",
  ),
  wifiRoomHint: tr("Click any room to fly 3D camera & inspect 5GHz signal", "点击任意房间，3D 相机平滑飞镜定位信号实况", "點擊任意房間，3D 相機平滑飛鏡定位訊號", "各部屋をクリックして3Dカメラ移動・電波確認"),
  wifiNodeScheduleTitle: tr("Node Placement & Orthogonal Wiring Rules", "网络节点实装点位与正交布线规范", "網絡節點實裝點位與正交布線規範", "機器設置位置・直交配線仕様"),
  wifiWeakBoxName: tr("Weak-Current Box", "弱电箱", "弱電箱", "弱電盤"),
  wifiMountWallBox: tr("Wall Box", "实墙暗装", "實牆暗裝", "壁埋込"),
  wifiMountFurniture: tr("Console Top", "台面贴墙", "檯面貼牆", "台面設置"),
  wifiMountWall86: tr("86 Wall Plate", "86 贴墙", "86 貼牆", "86壁面"),
  wifiMountCeiling: tr("Ceiling AP", "吊顶吸顶", "吊頂吸頂", "天井吸頂"),
  wifiWeakBoxTitle: tr("Weak-Current Box & Cabling Reserve", "弱电箱与网线预留规格", "弱電箱與網線預留規格", "弱電ボックス・先行配線仕様"),
  inferredBanner: tr(
    "MEP origins auto-inferred — drag/click to calibrate",
    "已智能推断起点，可拖拽校准",
    "已智能推斷起點，可拖拽校準",
    "起点を自動推定済み・位置調整可",
  ),
  calibrateBtn: tr("Calibrate →", "校准起点 →", "校準起點 →", "調整 →"),
  sysPower: tr("Power", "强电", "強電", "強電"),
  sysLighting: tr("Lighting", "照明黄管", "照明黃管", "照明黄管"),
  sysData: tr("Weak/LAN", "弱电", "弱電", "弱電"),
  sysCold: tr("Cold", "冷水", "冷水", "給水"),
  sysHot: tr("Hot", "热水", "熱水", "給湯"),
  sysDrain: tr("Drain", "排水", "排水", "排水"),
  sysHeating: tr("UFH", "地暖", "地暖", "床暖"),
  sysHvac: tr("HVAC", "冷媒", "冷媒", "冷媒"),
  kpiConduit: tr("Conduit", "管线米数", "管線米數", "配管延長"),
  kpiChase: tr("Wall chase", "墙面开槽", "牆面開坑", "壁溝掘削"),
  kpiBridges: tr("Foil bridges", "过桥弯/锡箔屏蔽", "過橋彎/錫箔屏蔽", "ブリッジ/箔"),
  kpiCodeOk: tr("Power-above-Water", "电上水下", "電上水下", "電上水下"),
  chaseCol: tr("Chase m", "开槽 m", "開坑 m", "溝 m"),
  heatingTitle: tr("Underfloor Heating (Optional)", "地暖盘管排布（按需选配）", "地暖盤管排佈（按需選配）", "床暖房レイアウト（任意）"),
  heatingEnable: tr("Enable underfloor heating", "开启地暖排布", "開啟地暖排佈", "床暖房を有効にする"),
  heatingSys: tr("System", "形式", "形式", "方式"),
  heatingHydronic: tr("Hydronic (PEX-a water)", "水地暖（PEX-a）", "水地暖（PEX-a）", "温水式（PEX-a）"),
  heatingElectric: tr("Electric heating mat", "电地暖（发热膜/电缆）", "電地暖", "電気式マット"),
  heatingPat: tr("Loop pattern", "盘管方式", "盤管方式", "配管パターン"),
  heatingSpiral: tr("Counter-flow spiral", "双回字形", "雙回字形", "渦巻き"),
  heatingSerp: tr("Serpentine meander", "蛇形", "蛇形", "蛇行"),
  heatingSpacing: tr("Spacing (mm)", "管间距 (mm)", "管間距 (mm)", "ピッチ (mm)"),
  mepBomTitle: tr("Unified Priced MEP BOM", "水电暖通综合计价清单（BOM）", "水電暖通綜合計價清單（BOM）", "設備統合積算BOM"),
  downloadCsv: tr("Download CSV", "导出 CSV 清单", "匯出 CSV 清單", "CSV出力"),
  tradeCol: tr("Trade", "工种", "工種", "工種"),
  qtyCol: tr("Qty", "工程量", "工程量", "数量"),
  rangeCol: tr("Est. range", "示意造价区间", "示意造價區間", "概算レンジ"),
  brief: tr("MEP Routing & Brief", "水电走线与需求单", "水電走線與需求單", "設備配線・要望"),
  smartLevel: tr("Smart home", "全屋智能", "全屋智能", "スマートホーム"),
  none: tr("Traditional", "传统布线", "傳統佈線", "従来型"),
  ready: tr("Pre-wired (ready)", "预留（推荐）", "預留（建議）", "先行配線（推奨）"),
  wireless: tr("Wireless + APs", "无线智能 + AP覆盖", "無線智能 + AP覆蓋", "ワイヤレス＋AP"),
  wired: tr("Wired bus (KNX)", "有线总线（深化）", "有線總線（深化）", "有線バス（KNX等）"),
  protocol: tr("Wireless protocol", "无线协议", "無線協議", "無線プロトコル"),
  acType: tr("Air-con system", "空调形式", "冷氣形式", "エアコン方式"),
  acSplit: tr("Split (1 per room)", "分体式（一拖一）", "分體式（一拖一）", "個別壁掛け"),
  acMulti: tr("Multi-split (System 3/4)", "多联机（一拖多 / System 3/4）", "多聯機（一拖多 / System 3/4）", "マルチエアコン"),
  acDucted: tr("Ducted (ceiling void)", "风管机 / 中央空调", "風管機 / 中央冷氣", "ダクト式（天井埋込）"),
  waterHeater: tr("Water heater", "热水器", "熱水爐", "給湯器"),
  storage: tr("Storage", "储水式", "儲水式", "貯湯式"),
  instant: tr("Instant", "即热式", "即熱式", "瞬間式"),
  gas: tr("Gas (GB 55009)", "燃气热水器 (强排)", "燃氣熱水爐", "ガス給湯器"),
  noHeater: tr("None", "不装", "唔裝", "なし"),
  install: tr("Installation", "布线方式", "佈線方式", "配線方法"),
  concealed: tr("Concealed in walls", "暗埋", "暗藏", "埋込"),
  trunking: tr("Surface trunking", "明线槽", "明線槽", "露出モール"),
  ceilingVoid: tr("In false ceiling", "吊顶内", "假天花內", "天井裏"),
  kitchen: tr("Kitchen appliances", "厨房电器", "廚房電器", "キッチン家電"),
  laundry: tr("Laundry", "洗衣", "洗衣", "洗濯"),
  acRooms: tr("Air-con in", "装空调的房间", "裝冷氣嘅房", "エアコンを付ける部屋"),
  ceilingH: tr("Ceiling height (m)", "层高（米）", "樓底（米）", "天井高（m）"),
  ceilingHFt: tr("Ceiling height (ft)", "层高（英尺）", "樓底（呎）", "天井高（ft）"),
  floorRaise: tr("Drain floor raise limit (mm)", "湿区地面可抬高（mm）", "濕區地面可墊高（mm）", "床上げ許容（mm）"),
  conduitFt: tr("Conduit ft", "线管 ft", "線管 ft", "配管 ft"),
  panelWays: tr("Spare breaker ways", "配电箱空余开关位", "配電箱空餘掣位", "分電盤の空き"),
  mainA: tr("Main switch (A)", "总开关（安）", "總掣（安）", "主幹ブレーカー（A）"),
  shelter: tr("Household shelter", "防空房", "防空房", "シェルター"),
  noShelter: tr("Not marked", "未标", "未標", "未指定"),
  optional: tr("optional", "可不填", "可以唔填", "任意"),
  save: tr("Save brief", "保存需求单", "儲存需求單", "要望を保存"),
  saved: tr("Saved", "已保存", "已儲存", "保存済み"),
  failed: tr("Could not save", "保存失败", "儲存失敗", "保存できませんでした"),
  circuits: tr("Circuits", "回路", "迴路", "回路"),
  id: tr("No.", "编号", "編號", "番号"),
  purpose: tr("Purpose", "用途", "用途", "用途"),
  points: tr("Points", "点位", "點位", "器具"),
  load: tr("Load W", "负荷 W", "負荷 W", "負荷 W"),
  current: tr("Design A", "设计电流 A", "設計電流 A", "設計電流 A"),
  breaker: tr("Breaker", "断路器", "斷路器", "ブレーカー"),
  cable: tr("Cable", "线径", "線徑", "電線"),
  rcd: tr("RCD", "漏保", "漏電保護", "漏電遮断"),
  conduit: tr("Conduit m", "线管 m", "線管 m", "配管 m"),
  drop: tr("Drop %", "电压降 %", "電壓降 %", "電圧降 %"),
  yes: tr("Yes", "有", "有", "あり"),
  no: tr("—", "—", "—", "—"),
  checks: tr("Checks", "检查", "檢查", "チェック"),
  totals: tr("Materials (sample)", "材料（示意）", "材料（示意）", "材料（目安）"),
  how: tr("How this circuit is sized", "这一路怎么算的", "呢一路點計", "この回路の計算"),
  all: tr("Show all", "显示全部", "顯示全部", "すべて表示"),
  height: tr("height", "离地", "離地", "高さ"),
  neutral: tr("neutral wire in box", "开关盒带零线", "掣盒有零線", "中性線あり"),
  wifiTitle: tr("Wireless signal coverage", "无线信号覆盖预测", "無線訊號覆蓋預測", "無線カバー予測"),
  refrigerantLabel: tr("Refrigerant trunk", "冷媒管（铜管）", "雪種喉（銅管）", "冷媒管"),
  dataRouteLabel: tr("Cat6 low-voltage", "六类弱电网线", "六類弱電網線", "Cat6弱電配線"),
  plumbBasis: tr(
    "Hot (H−0.22 m) runs strictly above Cold (H−0.34 m, 120 mm vertical gap; 150 mm left-hot / right-cold drops) and below overhead power; gravity drains slope continuously (1.5%–2.0%) toward stacks.",
    "严格遵循「电上水下、热上冷下」：热水（H−0.22m）位于冷水（H−0.34m）上方 120mm，混水阀左热右冷 150mm；重力排水管按 1.5%–2.0% 连续降坡流向立管。",
    "嚴格遵循「電上水下、熱上冷下」：熱水（H−0.22m）喺冷水（H−0.34m）上方 120mm，左熱右冷 150mm；重力排水按 1.5%–2.0% 連續降坡接入立管。",
    "電上水下・湯上水下を厳守：給湯（H−0.22m）を給水（H−0.34m）の上方120mmに配置（左湯右水150mm）、排水は 1.5〜2.0% 連続勾配で立管へ接続します。",
  ),
  plumbBasisJp: tr(
    "Japan Header Plumbing (さや管ヘッダー工法): central Header Box sends dedicated blue/pink sleeved PEX lines directly to every fixture with 0 mid-wall tees (Hot H−0.22 m > Cold H−0.34 m).",
    "日本「さや管ヘッダー工法」：冷热集中分水器（HDR）向每个用水点发出独立蓝/粉鞘管 PEX 星型直连，墙内零三通接头，保持热上冷下（H−0.22m / H−0.34m）与电上水下。",
    "日本「さや管ヘッダー工法」：冷熱分水器（HDR）向各點位發出獨立藍/粉鞘管 PEX 星型直連，牆內零三通接頭。",
    "さや管ヘッダー工法：集中ヘッダー（HDR）から各器具へ青/桃さや管PEXを星型直結（壁内三通継手ゼロ・湯上水下維持）。",
  ),
  plumbRuns: tr("Plumbing runs", "水路系统与管段", "水路系統與管段", "配管系統"),
  systemCol: tr("System", "系统", "系統", "系統"),
  pipeCol: tr("Pipe", "管径", "管徑", "管径"),
  lengthCol: tr("Length m", "管长 m", "喉長 m", "延長 m"),
  farthestCol: tr("Farthest m", "最远支管 m", "最遠支喉 m", "最遠 m"),
  fallCol: tr("Slope fall", "坡度落差", "坡度落差", "勾配落差"),
  dryWarn: tr("Dry zone!", "穿干区", "穿乾區", "居室横断"),
  elevHint: tr(
    "Select any room and wall to inspect actual routed vertical wall chases, ≥ 300 mm strong/weak spacing, and 150 mm left-hot / right-cold mixer drops.",
    "选择任意房间和墙面，查看真实墙面竖向开槽路径、强弱电 ≥300mm 间距标注以及混水阀左热右冷 150mm 双竖管。",
    "揀選任意房間同牆面，睇真實牆面豎向開坑路徑、強弱電 ≥300mm 間距同左熱右冷 150mm 雙豎管。",
    "部屋と壁を選ぶと、実際の縦配管ルート・強弱電 300mm 離隔・左湯右水 150mm 間隔を確認できます。",
  ),
  roomLabel: tr("Room", "房间", "房間", "部屋"),
  wallLabel: tr("Wall", "墙面", "牆面", "壁面"),
  exteriorTag: tr("Exterior wall", "外墙", "外牆", "外壁"),
  interiorTag: tr("Interior wall", "内隔墙", "內隔牆", "内壁"),
  noWallPoints: tr("No electrical or plumbing points on this wall.", "这面墙上目前没有强弱电或水路点位。", "呢面牆目前冇水電點位。", "この壁に電気・給排水器具はありません。"),
  markNow: tr("Mark in editor →", "去标点 →", "去標點 →", "位置を指定 →"),
  basis: tr(
    "Multi-lane orthogonal routing (28 mm parallel pitch, zero overlap). Click any circuit row to spotlight it across 2D & 3D X-Ray.",
    "多通道正交走线（28mm 平行间距防重叠）。点击下方任意回路行即可在 2D 与 3D 透视中单路高亮追踪。",
    "多通道正交走線（28mm 平行間距防重疊）。點擊下方任意迴路行即可喺 2D 同 3D 透視中單路高亮追蹤。",
    "28mm並列ピッチの直交配線。下の回路行をクリックすると 2D・3D X-Ray 双方で単一回路を強調表示します。",
  ),
  caution: tr(
    "Concept design with sample loads, limits and pipe sizes. Licensed electricians and plumbers must verify against local rules before any work.",
    "概念方案：负荷、坡度、线径与管径均为示意值。施工前须由当地持牌电工与水工按规范核实。",
    "概念方案：負荷、坡度、線徑同喉徑都係示意數。施工前要由持牌電工同水喉師傅按當地規例核實。",
    "概念設計です。負荷・勾配・サイズはいずれも目安です。施工前に有資格者が現地基準で確認してください。",
  ),
  conflictCardTitle: tr(
    "Furniture & Cabinet Outlet Conflict Check",
    "点位与家具/定制柜冲突检查",
    "點位與家具／訂製櫃衝突檢查",
    "家具・造作収納とのコンセント干渉チェック",
  ),
  conflictZero: tr(
    "✓ Zero blocked outlets across the home",
    "✓ 全屋零点位遮挡",
    "✓ 全屋零點位遮擋",
    "✓ 全室コンセント干渉なし",
  ),
  conflictCount: (n: number) =>
    tr(
      `${n} blocked outlet${n > 1 ? "s" : ""}`,
      `发现 ${n} 处点位被遮挡`,
      `發現 ${n} 處點位被遮擋`,
      `${n} 件の干渉を検出`,
    ),
  ceilingClashHead: tr(
    "Overhead MEP vs Ceiling Clearance",
    "顶面管线 / 风管机与吊顶下吊校核",
    "頂面管線／風管機與吊頂下吊校核",
    "天井配管・空調ダクト下がり校核",
  ),
};

const KITCHEN_LABEL: Record<(typeof KITCHEN_APPLIANCES)[number], I18n> = {
  hob: DEVICE_LABEL.hob, oven: DEVICE_LABEL.oven, dishwasher: DEVICE_LABEL.dishwasher, purifier: DEVICE_LABEL.purifier, disposer: DEVICE_LABEL.disposer,
};
const LAUNDRY_LABEL: Record<(typeof LAUNDRY_APPLIANCES)[number], I18n> = { washer: DEVICE_LABEL.washer, dryer: DEVICE_LABEL.dryer, rack: DEVICE_LABEL.rack };
const LEVEL_LABEL = { none: C.none, ready: C.ready, wireless: C.wireless, wired: C.wired } as const;
const AC_TYPE_LABEL = { split: C.acSplit, multi: C.acMulti, ducted: C.acDucted } as const;
const HEATER_LABEL = { storage: C.storage, instant: C.instant, gas: C.gas, none: C.noHeater } as const;
const INSTALL_LABEL = { concealed: C.concealed, trunking: C.trunking, ceilingVoid: C.ceilingVoid } as const;
const ROUTING_MODE_LABEL: Record<RoutingMode, I18n> = {
  water_top_elec_floor: C.modeWaterTopElecFloor,
  all_top: C.modeAllTop,
  point_to_point: C.modePointToPoint,
};
const ISSUE_JUMP_KIND: Record<string, UtilityPoint["kind"]> = {
  no_panel: "panel", panel_in_shelter: "panel",
  inferred_origins: "panel",
  data: "network", no_ac_outdoor: "ac_outdoor",
  no_supply: "supply", supply_in_shelter: "supply",
  no_stack: "stack", stack_in_shelter: "stack",
};

export type MepSubTab = "electric" | "plumbing" | "heating" | "elevation";
type Props = {
  fp: Drawing;
  design: Design;
  lang: Lang;
  catalog: Map<string, CatalogItem>;
  locked: boolean;
  initialTab?: MepSubTab;
  onOpenUtilities?: (kind?: UtilityPoint["kind"]) => void;
  onSave: (electric: Record<string, unknown>) => Promise<boolean>;
  hideRenoQuote?: boolean;
  visibleSystems?: MepVisibleSystems;
  onChangeVisibleSystems?: (next: MepVisibleSystems) => void;
  highlightedCircuitId?: string | null;
  onHighlightCircuit?: (id: string | null) => void;
  highlightedRunId?: string | null;
  onHighlightRun?: (id: string | null) => void;
  xrayActive?: boolean;
  onToggleXray?: (next: boolean) => void;
  mepRegionOverride?: MepRegionCode | null;
  onChangeMepRegion?: (region: MepRegionCode | null) => void;
  routingModeOverride?: RoutingMode | null;
  onChangeRoutingMode?: (mode: RoutingMode | null) => void;
  showWifiHeatmap?: boolean;
  onToggleWifiHeatmap?: (next: boolean) => void;
  wifiTopologyOverride?: WifiTopology | null;
  onChangeWifiTopology?: (topology: WifiTopology | null) => void;
  /** Item #160: Central AC & Whole-Home ERV 3D overlay toggle */
  showHvacOverlay?: boolean;
  onToggleHvacOverlay?: (next: boolean) => void;
  /** Item #160: Local interactive preview patch for public demo / read-only users (syncs to 3D without writing DB) */
  electricPreviewPatch?: Partial<ElectricSettings> | null;
  onPreviewElectric?: (patch: Partial<ElectricSettings> | null) => void;
  /** 点击遮挡冲突点位或回路时联动 3D 平滑飞镜高亮 */
  onFocusPoint?: (target: { x: number; y?: number; z: number; distance?: number; label?: string; color?: string; radius?: number } | null) => void;
  /** Item #166: Jump directly into inline height editor for a point clicked in 3D X-Ray */
  focusEditPointId?: string | null;
  onClearFocusEditPoint?: () => void;
};

export function ElectricalPanel({
  fp,
  design,
  lang,
  catalog,
  locked,
  initialTab,
  onOpenUtilities,
  onSave,
  hideRenoQuote = false,
  visibleSystems: propVisibleSystems,
  onChangeVisibleSystems,
  highlightedCircuitId: propHighlightedCircuit,
  onHighlightCircuit,
  highlightedRunId: propHighlightedRun,
  onHighlightRun,
  xrayActive,
  onToggleXray,
  mepRegionOverride: propMepRegion,
  onChangeMepRegion,
  routingModeOverride: propRoutingMode,
  onChangeRoutingMode,
  showWifiHeatmap,
  onToggleWifiHeatmap,
  wifiTopologyOverride: propWifiTopology,
  onChangeWifiTopology,
  showHvacOverlay,
  onToggleHvacOverlay,
  electricPreviewPatch,
  onPreviewElectric,
  onFocusPoint,
  focusEditPointId,
  onClearFocusEditPoint,
}: Props) {
  const { user, openAuthModal } = useAuth();
  const isGuest = !user;
  const t = (x: I18n) => x[lang];
  const [subTab, setSubTab] = useState<MepSubTab>(initialTab ?? "electric");
  const [electricFocus, setElectricFocus] = useState<"points" | "controls">("points");
  const [localPreviewPatch, setLocalPreviewPatch] = useState<Partial<ElectricSettings> | null>(null);
  useEffect(() => { setLocalPreviewPatch(null); }, [design.id]);
  useEffect(() => { if (initialTab) setSubTab(initialTab); }, [initialTab]);
  useEffect(() => {
    if (!focusEditPointId) return;
    setSubTab("electric");
    setElectricFocus("points");
  }, [focusEditPointId]);
  const activePreviewPatch = electricPreviewPatch !== undefined ? electricPreviewPatch : localPreviewPatch;
  const readOnlyPreview = isGuest || locked;

  const handleMutateElectric = (patchObj: Record<string, unknown>) => {
    const nextMerged: Partial<ElectricSettings> = {
      ...(activePreviewPatch ?? {}),
      ...(patchObj as Partial<ElectricSettings>),
      ...(patchObj.hvac ? { hvac: { ...(design.electric?.hvac ?? {}), ...(activePreviewPatch?.hvac ?? {}), ...(patchObj.hvac as Record<string, unknown>) } } : {}),
    };
    if (onPreviewElectric) onPreviewElectric(nextMerged);
    else setLocalPreviewPatch(nextMerged);
    if (!readOnlyPreview) {
      void onSave(patchObj).then((ok) => {
        if (ok) {
          if (onPreviewElectric) onPreviewElectric(null);
          else setLocalPreviewPatch(null);
        }
      });
    }
  };

  // Local fallbacks when rendered standalone without Studio sync props
  const [localVisible, setLocalVisible] = useState<MepVisibleSystems>(DEFAULT_MEP_VISIBLE);
  const visibleSystems = propVisibleSystems ?? localVisible;
  const setVisible = (patch: Partial<MepVisibleSystems>) => {
    const next = { ...visibleSystems, ...patch };
    if (onChangeVisibleSystems) onChangeVisibleSystems(next);
    else setLocalVisible(next);
  };

  const [localRegionOverride, setLocalRegionOverride] = useState<MepRegionCode | null>(null);
  const homeDefaultRegion = useMemo(() => resolveMepStandard(design.market).region, [design.market]);
  const activeRegionOverride = propMepRegion !== undefined ? propMepRegion : localRegionOverride;
  const activeMepRegion: MepRegionCode = activeRegionOverride ?? design.electric?.mepStandard ?? homeDefaultRegion;
  const activeStandard = MEP_REGIONAL_STANDARDS[activeMepRegion];
  const isPreviewRegion = activeMepRegion !== homeDefaultRegion;

  const [localRoutingOverride, setLocalRoutingOverride] = useState<RoutingMode | null>(null);
  const routingOverride = propRoutingMode !== undefined ? propRoutingMode : localRoutingOverride;
  useEffect(() => { setLocalRoutingOverride(null); }, [design.id, design.electric?.routingMode]);

  const [localWifiOverride, setLocalWifiOverride] = useState<WifiTopology | null>(null);
  const wifiOverride = propWifiTopology !== undefined ? propWifiTopology : localWifiOverride;
  useEffect(() => { setLocalWifiOverride(null); }, [design.id, design.electric?.wifiTopology]);
  const [activeWifiRoomId, setActiveWifiRoomId] = useState<string | null>(null);

  const handleSelectMepRegion = (next: MepRegionCode) => {
    if (isGuest) {
      openAuthModal({
        actionLabel: "切换水电地区规范",
        reason: "当前为未登录只读预览，请先登录后再切换 5 地水电规范标准。",
      });
      return;
    }
    if (locked) return;
    const nextOverride = next === homeDefaultRegion && !design.electric?.mepStandard ? null : next;
    if (onChangeMepRegion) onChangeMepRegion(nextOverride);
    else setLocalRegionOverride(nextOverride);
    // Reset routing override so switching CN <-> SG <-> HK <-> MO <-> JP immediately adopts the region's compliant craft
    if (onChangeRoutingMode) onChangeRoutingMode(null);
    else setLocalRoutingOverride(null);
  };

  const effectiveSettings: ElectricSettings | undefined = useMemo(() => {
    const base = design.electric;
    if (!base && !routingOverride && !activeRegionOverride && !wifiOverride && !activePreviewPatch) return undefined;
    const regionDefaults = MEP_REGIONAL_STANDARDS[activeMepRegion];
    const next: ElectricSettings = {
      smartLevel: base?.smartLevel ?? "ready",
      waterHeater: base?.waterHeater ?? "storage",
      kitchen: base?.kitchen ?? ["hob"],
      laundry: base?.laundry ?? ["washer"],
      install: activeRegionOverride ? regionDefaults.defaultInstall : (base?.install ?? regionDefaults.defaultInstall),
      ...(base ?? {}),
      ...(activePreviewPatch ?? {}),
      ...(activePreviewPatch?.hvac ? { hvac: { ...(base?.hvac ?? {}), ...activePreviewPatch.hvac } } : {}),
      mepStandard: activeMepRegion,
      routingMode: routingOverride ?? (activeRegionOverride ? regionDefaults.defaultRoutingMode : (base?.routingMode ?? regionDefaults.defaultRoutingMode)),
      ...(wifiOverride ? { wifiTopology: wifiOverride } : {}),
    };
    if (activeRegionOverride) {
      next.install = regionDefaults.defaultInstall;
    }
    return next;
  }, [design.electric, routingOverride, activeRegionOverride, activeMepRegion, wifiOverride, activePreviewPatch]);

  const plan = useMemo(
    () => electricalPlan({ fp, placements: design.placements, utilityPoints: design.utilityPoints, settings: effectiveSettings, market: design.market, mepRegion: activeMepRegion, lookup: (id) => catalog.get(id), levels: design.levels, cabinets: design.cabinets, petHome: design.petHome }),
    [fp, design.placements, design.utilityPoints, design.levels, design.cabinets, design.petHome, effectiveSettings, design.market, activeMepRegion, catalog],
  );
  const plumb = useMemo(
    () =>
      plumbingPlan({
        fp,
        utilityPoints: design.utilityPoints,
        settings: effectiveSettings,
        market: design.market,
        mepRegion: activeMepRegion,
        levels: design.levels,
        placements: design.placements,
        lookup: (id) => catalog.get(id),
        cabinets: design.cabinets,
      }),
    [fp, design.utilityPoints, design.levels, effectiveSettings, design.market, activeMepRegion, design.placements, catalog, design.cabinets],
  );
  const furnitureConflicts = useMemo(
    () => detectMepFurnitureConflicts(fp, design.placements, design.cabinets, plan, plumb, (id) => catalog.get(id)),
    [fp, design.placements, design.cabinets, plan, plumb, catalog],
  );
  const ceilingMepClashes = useMemo(
    () =>
      ceilingWallPlan({
        fp,
        settings: design.ceilingWall,
        market: design.market,
        ceilingH: plan.settings.ceilingH,
        elecPlan: plan,
        plumbPlan: plumb,
      }).mepClashes,
    [fp, design.ceilingWall, design.market, plan, plumb],
  );

  const [heatingOverride, setHeatingOverride] = useState<HeatingSettings | null>(null);
  const heatingKey = JSON.stringify(design.electric?.heating ?? null);
  useEffect(() => { setHeatingOverride(null); }, [design.id, heatingKey]);
  const effectiveHeating = heatingOverride ?? design.electric?.heating;
  const updateHeating = async (patch: Partial<HeatingSettings>) => {
    const next: HeatingSettings = { ...(effectiveHeating ?? {}), ...patch };
    setHeatingOverride(next);
    const ok = await onSave({ heating: next });
    if (!ok) setHeatingOverride(null);
  };
  const heat = useMemo(
    () => heatingPlan({ fp, market: design.market, settings: effectiveHeating, utilityPoints: design.utilityPoints, shelterRoomId: design.electric?.shelterRoomId, placements: design.placements, cabinets: design.cabinets, lookup: (id) => catalog.get(id) }),
    [fp, design.market, effectiveHeating, design.utilityPoints, design.electric?.shelterRoomId, design.placements, design.cabinets, catalog],
  );
  const hvacPlan = useMemo(
    () =>
      computeHvacPlan({
        fp,
        market: design.market,
        settings: effectiveSettings,
        placements: design.placements,
        cabinets: design.cabinets,
        ceilingWall: design.ceilingWall,
        household: design.household,
        lookup: (id) => catalog.get(id),
      }),
    [fp, design.market, effectiveSettings, design.placements, design.cabinets, design.ceilingWall, design.household, catalog],
  );
  const handoverSheet = useMemo(
    () =>
      buildMepHandoverSheet({
        fp,
        electrical: plan,
        plumbing: plumb,
        conflicts: furnitureConflicts,
        lang,
      }),
    [fp, plan, plumb, furnitureConflicts, lang],
  );
  const mepBom = useMemo(
    () => buildMepBom({ electrical: plan, plumbing: plumb, heating: heat, hvac: hvacPlan, market: design.market, units: unitsOf(design) }),
    [plan, plumb, heat, hvacPlan, design],
  );
  const allCrossings = useMemo(
    () => detectMepCrossings({ circuits: plan.circuits, dataRoute: plan.dataRoute, plumbingRuns: plumb.runs }),
    [plan.circuits, plan.dataRoute, plumb.runs],
  );

  const [localSelectedCircuit, setLocalSelectedCircuit] = useState<string | null>(null);
  const [localSelectedRun, setLocalSelectedRun] = useState<string | null>(null);
  const [activeConflictId, setActiveConflictId] = useState<string | null>(null);
  const selected = propHighlightedCircuit !== undefined ? propHighlightedCircuit : localSelectedCircuit;
  const selectedRun = propHighlightedRun !== undefined ? propHighlightedRun : localSelectedRun;

  const selectCircuit = (id: string | null) => {
    if (onHighlightCircuit) onHighlightCircuit(id);
    else setLocalSelectedCircuit(id);
    if (id && onHighlightRun) onHighlightRun(null);
    else if (id) setLocalSelectedRun(null);
    setActiveConflictId(null);
    if (!id) {
      onFocusPoint?.(null);
      return;
    }
    if (!xrayActive && onToggleXray) onToggleXray(true);
    const hit = plan.circuits.find((c) => c.id === id);
    if (hit && onFocusPoint) {
      const pts = hit.points.map((pid) => plan.points.find((pt) => pt.id === pid)).filter((pt): pt is NonNullable<typeof pt> => !!pt);
      let fx: number | null = null;
      let fy = 1.0;
      let fz: number | null = null;
      if (pts.length > 0) {
        fx = pts.reduce((s, p) => s + p.at.x, 0) / pts.length;
        fy = pts.reduce((s, p) => s + p.h, 0) / pts.length;
        fz = pts.reduce((s, p) => s + p.at.z, 0) / pts.length;
      } else if (hit.rooms.length > 0) {
        const rm = fp.rooms.find((r) => r.id === hit.rooms[0]);
        if (rm && rm.polygon.length > 0) {
          fx = rm.polygon.reduce((s, p) => s + p.x, 0) / rm.polygon.length;
          fz = rm.polygon.reduce((s, p) => s + p.z, 0) / rm.polygon.length;
        }
      }
      if (fx !== null && fz !== null) {
        onFocusPoint({
          x: fx,
          y: fy,
          z: fz,
          distance: 5.8,
          label: `${hit.id} · ${t(CLASS_LABEL[hit.cls])}`,
          color: CLASS_COLOUR[hit.cls],
          radius: 0.55,
        });
      }
    }
  };
  const selectRun = (id: string | null) => {
    if (onHighlightRun) onHighlightRun(id);
    else setLocalSelectedRun(id);
    if (id && onHighlightCircuit) onHighlightCircuit(null);
    else if (id) setLocalSelectedCircuit(null);
    setActiveConflictId(null);
    if (!id) {
      onFocusPoint?.(null);
      return;
    }
    if (!xrayActive && onToggleXray) onToggleXray(true);
    const run = plumb.runs.find((r) => r.id === id);
    if (run && run.segments.length > 0 && onFocusPoint) {
      const pts = run.segments.flatMap((s) => [s.a, s.b]);
      const fx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const fz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
      onFocusPoint({
        x: fx,
        y: 0.85,
        z: fz,
        distance: 5.5,
        label: t(PLUMB_SYSTEM_LABEL[run.system]),
        color: PLUMB_COLOUR[run.system],
        radius: 0.5,
      });
    }
  };

  const handleChangeRoutingMode = async (mode: RoutingMode) => {
    if (isGuest) {
      openAuthModal({
        actionLabel: "切换水电走线工艺",
        reason: "当前为未登录只读预览，请先登录后再切换水电走线工艺。",
      });
      return;
    }
    if (locked) return;
    if (onChangeRoutingMode) onChangeRoutingMode(mode);
    else setLocalRoutingOverride(mode);
    const ok = await onSave({ routingMode: mode });
    if (!ok) {
      if (onChangeRoutingMode) onChangeRoutingMode(null);
      else setLocalRoutingOverride(null);
    }
  };

  const handleChangeWifiTopology = async (topology: WifiTopology, autoEnableHeatmap = false) => {
    if (isGuest) {
      openAuthModal({
        actionLabel: "切换全屋组网方案",
        reason: "当前为未登录只读预览，请先登录后再切换全屋组网与 Wi-Fi 方案。",
      });
      return;
    }
    if (locked) return;
    if (onChangeWifiTopology) onChangeWifiTopology(topology);
    else setLocalWifiOverride(topology);
    if (autoEnableHeatmap && onToggleWifiHeatmap) onToggleWifiHeatmap(true);
    const ok = await onSave({ wifiTopology: topology });
    if (!ok) {
      if (onChangeWifiTopology) onChangeWifiTopology(null);
      else setLocalWifiOverride(null);
    }
  };

  const circuit = plan.circuits.find((c) => c.id === selected) ?? null;
  const pointById = new Map(plan.points.map((p) => [p.id, p]));
  const roomName = (id: string) => fp.rooms.find((r) => r.id === id)?.name[lang] ?? id;
  const units = unitsOf(design);
  const len = (m: number) => fmtRoomLen(m, units);
  const { minX, maxX, minZ, maxZ } = fp.bounds;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const colour = (cls: CircuitClass) => CLASS_COLOUR[cls];
  const dim = (id?: string) => (selected && id !== selected ? 0.14 : 1);
  const dimRun = (id?: string) => (selectedRun && id !== selectedRun ? 0.14 : 1);

  const bridgeCount = allCrossings.filter((x) => x.kind === "power_data_bridge").length;
  const waterCrossings = allCrossings.filter((x) => x.kind === "water_power_crossing");
  const waterCodeOk = waterCrossings.every((x) => x.codeCompliant);
  const totalChaseM = Math.round((plan.totals.chaseM + plumb.totals.chaseM) * 10) / 10;

  return (
    <section className="elec-panel">
      <div className="soft-card elec-card">
        <div className="row-between" style={{ gap: 6, flexWrap: "wrap" }}>
          <PanelHeader title={t(C.brief)} lang={lang} />
          <div className="mep-header-actions">
            {onToggleWifiHeatmap && (
              <button
                type="button"
                className={`btn-pill small ${showWifiHeatmap ? "primary" : "ghost"}`}
                aria-pressed={Boolean(showWifiHeatmap)}
                onClick={() => onToggleWifiHeatmap(!showWifiHeatmap)}
                data-testid="mep-sync-wifi-heatmap"
              >
                📶 {showWifiHeatmap ? t(C.wifiHeatmapOn) : t(C.wifiHeatmapBtn)}
              </button>
            )}
            {onToggleXray && (
              <button
                type="button"
                className={`btn-pill small ${xrayActive ? "primary" : "ghost"}`}
                aria-pressed={Boolean(xrayActive)}
                onClick={() => onToggleXray(!xrayActive)}
                data-testid="mep-sync-3d-xray"
              >
                ⚡ {t(C.sync3dXray)}
              </button>
            )}
          </div>
        </div>

        {/* Item #60: 5-Jurisdiction Adaptive MEP Standard Switcher (中国大陆 / 香港 / 澳门 / 新加坡 / 日本) + 合规红线卡 */}
        <div className="mep-region-bar" data-testid="mep-region-switcher">
          <div className="row-between">
            <span className="mep-region-title">
              <b>{t(C.stdHeader)}</b>
              <span className={`chip ${isPreviewRegion ? "warn" : "ok"}`} style={{ marginLeft: 6 }}>
                {isPreviewRegion ? t(C.stdPreviewTag) : `${t(C.stdAutoTag)} · ${homeDefaultRegion}`}
              </span>
            </span>
          </div>
          <div className="mep-region-btns" role="group" aria-label={t(C.stdHeader)}>
            {PRIMARY_MEP_REGIONS.map((reg) => {
              const st = MEP_REGIONAL_STANDARDS[reg];
              const active = activeMepRegion === reg;
              return (
                <button
                  key={reg}
                  type="button"
                  className={`mep-region-btn${active ? " on" : ""}`}
                  aria-pressed={active}
                  disabled={!isGuest && locked}
                  data-testid={`mep-region-${reg}`}
                  onClick={() => handleSelectMepRegion(reg)}
                >
                  <span>{st.shortName[lang]}</span>
                  <small>{reg}</small>
                </button>
              );
            })}
          </div>

          <div className="mep-redline-card" data-testid="mep-redline-card">
            <div className="mep-redline-head">
              <strong>{activeStandard.label[lang]}</strong>
              <code>{activeStandard.code}</code>
            </div>
            <div className="mep-redline-badges">
              {activeStandard.redlineBadges.map((b, idx) => (
                <span key={idx} className={`mep-redline-badge ${b.tone}`}>
                  {b.tone === "risk" ? "⛔ " : b.tone === "warn" ? "⚠ " : "✦ "}
                  {b.text[lang]}
                </span>
              ))}
            </div>
            <dl className="mep-redline-grid">
              <div>
                <dt>{t(C.stdVoltagePlug)}</dt>
                <dd>{activeStandard.voltage} · {activeStandard.plugStandard[lang]}</dd>
              </div>
              <div>
                <dt>{t(C.stdWireColor)}</dt>
                <dd className="mep-wire-swatches">
                  {activeStandard.wireSwatches.map((sw) => (
                    <span key={sw.role} className="mep-wire-chip">
                      <i
                        style={{
                          background: sw.stripeHex
                            ? `repeating-linear-gradient(45deg, ${sw.hex}, ${sw.hex} 3px, ${sw.stripeHex} 3px, ${sw.stripeHex} 6px)`
                            : sw.hex,
                        }}
                      />
                      {sw.label[lang]}
                    </span>
                  ))}
                </dd>
              </div>
              <div>
                <dt>{t(C.stdChasing)}</dt>
                <dd>{activeStandard.wallChasingRule[lang]}</dd>
              </div>
              <div>
                <dt>{t(C.stdCeiling)}</dt>
                <dd>{activeStandard.ceilingLightConnector[lang]}</dd>
              </div>
              <div>
                <dt>{t(C.stdPlumbing)}</dt>
                <dd>{activeStandard.plumbingSystem[lang]}</dd>
              </div>
              <div>
                <dt>{t(C.stdLicense)}</dt>
                <dd>{activeStandard.mandatoryLicensing[lang]}</dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Auto-inferred origins notice */}
        {(plan.originsInferred || plumb.originsInferred) && (
          <div className="mep-inferred-banner small">
            <span>✦ {t(C.inferredBanner)}</span>
            {onOpenUtilities && (
              <button type="button" className="link-btn" onClick={() => onOpenUtilities("panel")}>
                {t(C.calibrateBtn)}
              </button>
            )}
          </div>
        )}

        {/* Per-system layer switches (synced with 2D & 3D) */}
        <div className="mep-layer-pills" role="group" aria-label="MEP Systems">
          {([
            ["power", C.sysPower, "#DC2626"],
            ["lighting", C.sysLighting, "#F59E0B"],
            ["data", C.sysData, "#2563EB"],
            ["cold", C.sysCold, "#0EA5E9"],
            ["hot", C.sysHot, "#EF4444"],
            ["drain", C.sysDrain, "#64748B"],
            ["heating", C.sysHeating, "#EA580C"],
            ...(plan.refrigerant ? [["hvac", C.sysHvac, "#0F766E"] as const] : []),
          ] as const).map(([key, label, col]) => (
            <button
              key={key}
              type="button"
              className={`mep-pill${visibleSystems[key] ? " on" : ""}`}
              aria-pressed={visibleSystems[key]}
              onClick={() => setVisible({ [key]: !visibleSystems[key] })}
            >
              <i style={{ background: col }} />{t(label)}
            </button>
          ))}
        </div>

        {/* Routing craft switcher (水走顶电走地 / 全走顶横平竖直 / 点对点大弯) */}
        <div className="mep-mode-bar" role="group" aria-label={t(C.routingModeLabel)}>
          <span className="muted tiny">{t(C.routingModeLabel)}</span>
          <div className="mep-mode-btns">
            {ROUTING_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                className={`mep-mode-btn${plan.settings.routingMode === mode ? " on" : ""}`}
                aria-pressed={plan.settings.routingMode === mode}
                disabled={!isGuest && locked}
                onClick={() => void handleChangeRoutingMode(mode)}
              >
                {t(ROUTING_MODE_LABEL[mode])}
              </button>
            ))}
          </div>
        </div>

        {/* Live conduit / wall-chase / crossing KPI strip */}
        <div className="mep-kpi-strip">
          <div>
            <span>{t(C.kpiConduit)}</span>
            <strong>{plan.totals.conduitM} m</strong>
          </div>
          <div>
            <span>{t(C.kpiChase)}</span>
            <strong>{totalChaseM} m</strong>
          </div>
          <div>
            <span>{t(C.kpiBridges)}</span>
            <strong>{bridgeCount}</strong>
          </div>
          <div>
            <span>{t(C.kpiCodeOk)}</span>
            <strong style={{ color: waterCodeOk ? "#15803d" : "#b91c1c" }}>{waterCodeOk ? "✓" : "!"}</strong>
          </div>
        </div>

        <SegmentedTabs
          value={subTab}
          onChange={setSubTab}
          ariaLabel={t(C.brief)}
          compact
          columns={2}
          items={[
            { id: "electric", label: t(C.tabElectric), badge: plan.circuits.length },
            { id: "plumbing", label: t(C.tabPlumbing), badge: plumb.runs.length || plumb.fixtures.length },
            { id: "heating", label: t(C.tabHeating), badge: heat.enabled ? heat.loops.length : mepBom.lines.length },
            { id: "elevation", label: t(C.tabElevation) },
          ]}
        />

        {/* Item #160: Quick Engineering Sub-Navigation (强弱电与点位 / 双控与家电预留 / 空调与新风 3D / 交底高度表) */}
        <div className="mep-upgrade-nav" data-testid="mep-upgrade-nav" role="group" aria-label={lang === "en" ? "MEP engineering tools" : "水电暖通工程子功能"}>
          <button
            type="button"
            className={`mep-upgrade-pill${subTab === "electric" && electricFocus === "points" ? " on" : ""}`}
            data-testid="mep-nav-points"
            onClick={() => {
              setSubTab("electric");
              setElectricFocus("points");
            }}
          >
            ⚡ {lang === "en" ? "Points & Circuits" : "强弱电与点位"}
          </button>
          <button
            type="button"
            className={`mep-upgrade-pill${subTab === "electric" && electricFocus === "controls" ? " on" : ""}`}
            data-testid="mep-nav-controls"
            onClick={() => {
              setSubTab("electric");
              setElectricFocus("controls");
            }}
          >
            🔀 {lang === "en" ? "2/3-Way & Appliances" : "双控与家电预留"}
          </button>
          <button
            type="button"
            className={`mep-upgrade-pill${subTab === "heating" ? " on" : ""}`}
            data-testid="mep-nav-hvac"
            onClick={() => {
              setSubTab("heating");
              onFocusPoint?.(null);
              onToggleHvacOverlay?.(true);
            }}
          >
            ❄️ {lang === "en" ? "AC & ERV 3D" : "空调与新风 3D"}
          </button>
          <button
            type="button"
            className={`mep-upgrade-pill${subTab === "elevation" ? " on" : ""}`}
            data-testid="mep-nav-handover"
            onClick={() => setSubTab("elevation")}
          >
            📋 {lang === "en" ? "Height Handover" : "交底高度表"}
          </button>
        </div>
      </div>

      <BriefForm key={JSON.stringify(design.electric ?? null) + fp.id + units} fp={fp} lang={lang} settings={plan.settings} market={design.market} locked={locked} onSave={onSave} open={false} units={units} />

      {subTab === "electric" && (
        <>
          {electricFocus === "points" ? (
            <>
              <MepPointEditorCard
                fp={fp}
                plan={plan}
                plumb={plumb}
                conflicts={furnitureConflicts}
                lang={lang}
                readOnlyPreview={readOnlyPreview}
                onMutateElectric={handleMutateElectric}
                onFocusPoint={onFocusPoint}
                onEnsureXray={() => { if (!xrayActive && onToggleXray) onToggleXray(true); }}
                externalFocusPointId={focusEditPointId}
                onClearExternalFocusPoint={onClearFocusEditPoint}
              />
              <MepSwitchApplianceCard
                fp={fp}
                plan={plan}
                lang={lang}
                onMutateElectric={handleMutateElectric}
                onFocusPoint={onFocusPoint}
                onEnsureXray={() => { if (!xrayActive && onToggleXray) onToggleXray(true); }}
              />
            </>
          ) : (
            <>
              <MepSwitchApplianceCard
                fp={fp}
                plan={plan}
                lang={lang}
                onMutateElectric={handleMutateElectric}
                onFocusPoint={onFocusPoint}
                onEnsureXray={() => { if (!xrayActive && onToggleXray) onToggleXray(true); }}
              />
              <MepPointEditorCard
                fp={fp}
                plan={plan}
                plumb={plumb}
                conflicts={furnitureConflicts}
                lang={lang}
                readOnlyPreview={readOnlyPreview}
                onMutateElectric={handleMutateElectric}
                onFocusPoint={onFocusPoint}
                onEnsureXray={() => { if (!xrayActive && onToggleXray) onToggleXray(true); }}
                externalFocusPointId={focusEditPointId}
                onClearExternalFocusPoint={onClearFocusEditPoint}
              />
            </>
          )}

          {/* Item #139: Whole-Home Networking Planner & 3D 5GHz Wi-Fi Signal Heatmap Card */}
          <div className="soft-card elec-card wifi-planner-card" data-testid="wifi-planner-card">
            <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
              <h3 className="serif" style={{ margin: 0 }}>📶 {t(C.wifiCardTitle)}</h3>
              {onToggleWifiHeatmap && (
                <button
                  type="button"
                  className={`btn-pill small ${showWifiHeatmap ? "primary" : "ghost"}`}
                  aria-pressed={Boolean(showWifiHeatmap)}
                  onClick={() => onToggleWifiHeatmap(!showWifiHeatmap)}
                  data-testid="wifi-heatmap-toggle"
                >
                  {showWifiHeatmap ? `● ${t(C.wifiHeatmapOn)}` : `📶 ${t(C.wifiHeatmapBtn)}`}
                </button>
              )}
            </div>

            {/* 4-Way Topology Switcher (Option A auth-gated) */}
            <div className="wifi-topo-grid" role="group" aria-label={t(C.wifiCardTitle)} data-testid="wifi-topology-switcher">
              {WIFI_TOPOLOGIES.map((topo) => {
                const meta = WIFI_TOPOLOGY_META[topo];
                const active = plan.wifi.topology === topo;
                return (
                  <button
                    key={topo}
                    type="button"
                    className={`wifi-topo-btn${active ? " on" : ""}`}
                    aria-pressed={active}
                    disabled={!isGuest && locked}
                    data-testid={`wifi-topo-${topo}`}
                    onClick={() => void handleChangeWifiTopology(topo)}
                  >
                    <span className="wifi-topo-name">{t(meta.title)}</span>
                    <small className="wifi-topo-badge">{t(meta.badge)}</small>
                  </button>
                );
              })}
            </div>
            <p className="muted tiny wifi-topo-desc">{t(WIFI_TOPOLOGY_META[plan.wifi.topology].summary)}</p>

            {/* Instant 5GHz Coverage KPI Strip */}
            <div className="wifi-kpi-strip" data-testid="wifi-kpi-strip">
              <div>
                <span>{t(C.wifiKpiCov)}</span>
                <strong
                  style={{
                    color:
                      plan.wifi.overallCoveragePct >= 90
                        ? "#059669"
                        : plan.wifi.overallCoveragePct >= 75
                          ? "#D97706"
                          : "#DC2626",
                  }}
                  data-testid="wifi-kpi-coverage"
                >
                  {plan.wifi.overallCoveragePct}%
                </strong>
              </div>
              <div>
                <span>{t(C.wifiKpiNodes)}</span>
                <strong data-testid="wifi-kpi-nodes">
                  {plan.wifi.nodes.length} {lang === "en" ? "AP" : "台"}
                </strong>
              </div>
              <div>
                <span>{t(C.wifiKpiDead)}</span>
                <strong
                  style={{ color: plan.wifi.deadRoomCount > 0 ? "#DC2626" : "#059669" }}
                  data-testid="wifi-kpi-dead"
                >
                  {plan.wifi.deadRoomCount} {lang === "en" ? "" : "间"}
                </strong>
              </div>
              <div>
                <span>{t(C.wifiKpiBackhaul)}</span>
                <strong>{plan.wifi.totalBackhaulM > 0 ? `${plan.wifi.totalBackhaulM} m` : "—"}</strong>
              </div>
            </div>

            {/* One-Click Upgrade CTA whenever dead zones exist */}
            {(plan.wifi.deadRoomCount > 0 || plan.wifi.overallCoveragePct < 88) && plan.wifi.topology !== "ac_poe_ap" && plan.wifi.topology !== "fttr" && (
              <button
                type="button"
                className="wifi-upgrade-cta"
                disabled={!isGuest && locked}
                data-testid="wifi-upgrade-cta"
                onClick={() => void handleChangeWifiTopology("ac_poe_ap", true)}
              >
                {t(C.wifiUpgradeCta)}
              </button>
            )}

            {/* Per-Room 5GHz Signal List (Clickable → Turn ON Heatmap + Fly 3D Camera Straight to Room) */}
            <div className="wifi-room-head">
              <span className="muted tiny">{t(C.wifiRoomHint)}</span>
              <span className="wifi-ramp-dots" aria-hidden="true">
                <i style={{ background: "#10B981" }} />
                <i style={{ background: "#F59E0B" }} />
                <i style={{ background: "#EF4444" }} />
              </span>
            </div>
            <div className="wifi-room-list" data-testid="wifi-room-list">
              {plan.wifi.roomStats.map((rs) => {
                const active = activeWifiRoomId === rs.roomId;
                const gradeLabel =
                  rs.grade === "excellent"
                    ? t(C.wifiGradeExcellent)
                    : rs.grade === "fair"
                      ? t(C.wifiGradeFair)
                      : t(C.wifiGradeDead);
                const focusColor =
                  rs.grade === "excellent" ? "#10B981" : rs.grade === "fair" ? "#F59E0B" : "#EF4444";
                return (
                  <button
                    key={rs.roomId}
                    type="button"
                    className={`wifi-room-row ${rs.grade}${active ? " is-active" : ""}`}
                    data-testid={`wifi-room-${rs.roomId}`}
                    onClick={() => {
                      setActiveWifiRoomId(rs.roomId);
                      if (onToggleWifiHeatmap && !showWifiHeatmap) onToggleWifiHeatmap(true);
                      onFocusPoint?.({
                        x: rs.center.x,
                        y: 0.6,
                        z: rs.center.z,
                        distance: 4.8,
                        label: `${rs.roomName[lang]} · ${rs.avgDbm} dBm (${gradeLabel})`,
                        color: focusColor,
                        radius: 0.45,
                      });
                    }}
                    title={rs.tip[lang]}
                  >
                    <div className="wifi-room-main">
                      <strong>{rs.roomName[lang]}</strong>
                      <span className="muted tiny">{rs.tip[lang]}</span>
                    </div>
                    <span className={`wifi-dbm-badge ${rs.grade}`}>
                      {rs.avgDbm} dBm · {gradeLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Node Placement & Orthogonal Wiring Schedule */}
            <div className="wifi-node-schedule" data-testid="wifi-node-schedule">
              <div className="wifi-node-schedule-title">📐 {t(C.wifiNodeScheduleTitle)}</div>
              <div className="wifi-node-list">
                <button
                  type="button"
                  className="wifi-node-row"
                  data-testid="wifi-node-row-netbox"
                  onClick={() => {
                    if (onToggleWifiHeatmap && !showWifiHeatmap) onToggleWifiHeatmap(true);
                    onFocusPoint?.({
                      x: plan.wifi.networkBox.x,
                      y: plan.wifi.networkBox.y,
                      z: plan.wifi.networkBox.z,
                      distance: 3.6,
                      label: `${t(C.wifiWeakBoxName)} · ${plan.wifi.networkBox.mountLabel[lang]}`,
                      color: "#7C3AED",
                      radius: 0.35,
                    });
                  }}
                >
                  <div className="wifi-node-main">
                    <div className="wifi-node-headline">
                      <i className="wifi-node-dot" style={{ background: "#7C3AED" }} />
                      <strong>{t(C.wifiWeakBoxName)}</strong>
                      <span className="wifi-node-arrow">→</span>
                      <span>{plan.wifi.networkBox.mountLabel[lang]}</span>
                    </div>
                    <span className="muted tiny">
                      {plan.wifi.topology === "fttr"
                        ? tr("ONT + FTTR optical splitter hub", "光猫 + FTTR 主光猫/分光器汇聚点", "光貓 + FTTR 主光貓匯聚點", "ONU＋FTTR主光ゲートウェイ")[lang]
                        : plan.wifi.topology === "ac_poe_ap"
                          ? tr("ONT + concealed PoE AC switch hub", "光猫 + 弱电箱内藏 PoE AC 主交换机", "光貓 + PoE AC 主交換機", "ONU＋PoE ACスイッチ収納")[lang]
                          : tr("ONT + Cat6A star distribution hub", "入户光纤光猫 + Cat6A 弱电星型汇聚点", "光貓 + Cat6A 弱電匯聚點", "ONU＋Cat6Aスター配線起点")[lang]}
                    </span>
                  </div>
                  <span className="wifi-mount-badge wall_box">{t(C.wifiMountWallBox)}</span>
                </button>
                {plan.wifi.nodes.map((node) => {
                  const run = plan.wifi.backhaulRuns.find((r) => r.nodeId === node.id);
                  const mountBadge =
                    node.mountType === "ceiling"
                      ? t(C.wifiMountCeiling)
                      : node.mountType === "wall_86"
                        ? t(C.wifiMountWall86)
                        : node.mountType === "wall_box"
                          ? t(C.wifiMountWallBox)
                          : t(C.wifiMountFurniture);
                  const dotColor =
                    node.backhaul === "fiber"
                      ? "#06B6D4"
                      : node.mountType === "ceiling"
                        ? "#0066FF"
                        : node.mountType === "wall_86"
                          ? "#2563EB"
                          : "#7C3AED";
                  return (
                    <button
                      key={node.id}
                      type="button"
                      className="wifi-node-row"
                      data-testid={`wifi-node-row-${node.id}`}
                      onClick={() => {
                        if (onToggleWifiHeatmap && !showWifiHeatmap) onToggleWifiHeatmap(true);
                        onFocusPoint?.({
                          x: node.x,
                          y: node.y,
                          z: node.z,
                          distance: 3.6,
                          label: `${node.shortLabel[lang]} → ${node.mountLabel[lang]}`,
                          color: dotColor,
                          radius: 0.35,
                        });
                      }}
                    >
                      <div className="wifi-node-main">
                        <div className="wifi-node-headline">
                          <i className="wifi-node-dot" style={{ background: dotColor }} />
                          <strong>{node.shortLabel[lang]}</strong>
                          <span className="wifi-node-arrow">→</span>
                          <span>{node.mountLabel[lang]}</span>
                        </div>
                        <span className="muted tiny">
                          {node.wiringLabel[lang]}
                          {run ? ` · ${run.lengthM} m` : ""}
                        </span>
                      </div>
                      <span className={`wifi-mount-badge ${node.mountType}`}>{mountBadge}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Weak-Current Box & Dual Cat6A Reserve Spec Callout */}
            <div className="wifi-weakbox-spec" data-testid="wifi-weakbox-spec">
              <div className="wifi-weakbox-title">✦ {t(C.wifiWeakBoxTitle)}</div>
              <ul>
                <li>{t(plan.wifi.weakBoxSpec.summary)}</li>
                <li>{t(plan.wifi.weakBoxSpec.tvWallTip)}</li>
                <li>{t(plan.wifi.weakBoxSpec.backhaulSpec)}</li>
              </ul>
            </div>
          </div>

          <div className="soft-card elec-card">
            <p className="muted small">{t(C.basis)}</p>
            <PlanDiagram fp={fp} lang={lang}>
              {(visibleSystems.power || visibleSystems.lighting) &&
                (["halo", "run"] as const).map((layer) => (
                  <g key={layer}>
                    {plan.circuits
                      .filter((c) => (c.cls === "lighting" ? visibleSystems.lighting : visibleSystems.power))
                      .flatMap((c) =>
                      c.segments
                        .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005)
                        .map((s, i) => (
                          <line
                            key={`${c.id}-${i}`}
                            x1={s.a.x}
                            y1={s.a.z}
                            x2={s.b.x}
                            y2={s.b.z}
                            vectorEffect="non-scaling-stroke"
                            strokeLinecap="round"
                            stroke={layer === "halo" ? "#FFFFFF" : c.cls === "lighting" ? "#F59E0B" : colour(c.cls)}
                            strokeOpacity={layer === "halo" ? dim(c.id) * 0.9 : dim(c.id)}
                            strokeWidth={(selected === c.id ? 3.2 : 1.8) + (layer === "halo" ? 2.4 : 0)}
                          />
                        )),
                    )}
                  </g>
                ))}
              {/* HK / SG 13A Ring Final Circuit return leg (emerald dashed loop back to DB) */}
              {visibleSystems.power &&
                plan.circuits
                  .filter((c) => c.topology === "ring_final" && c.returnLegSegments?.length)
                  .flatMap((c) =>
                    c.returnLegSegments!
                      .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005)
                      .map((s, i) => (
                        <line
                          key={`ring-ret-${c.id}-${i}`}
                          x1={s.a.x}
                          y1={s.a.z}
                          x2={s.b.x}
                          y2={s.b.z}
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                          stroke="#10B981"
                          strokeDasharray="6 3"
                          strokeOpacity={dim(c.id)}
                          strokeWidth={selected === c.id ? 3.4 : 2.1}
                        />
                      )),
                  )}
              {/* 弱电网线（紫色虚线） */}
              {visibleSystems.data &&
                plan.dataRoute?.segments
                  .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005)
                  .map((s, i) => (
                    <line
                      key={`data-${i}`}
                      x1={s.a.x}
                      y1={s.a.z}
                      x2={s.b.x}
                      y2={s.b.z}
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      stroke="#7c3aed"
                      strokeDasharray="5 3"
                      strokeOpacity={selected && selected !== "DATA" ? 0.14 : 0.92}
                      strokeWidth={selected === "DATA" ? 3 : 1.8}
                    />
                  ))}
              {/* 多联机 / 风管机冷媒管（青色虚线） */}
              {visibleSystems.hvac &&
                plan.refrigerant?.segments
                  .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005)
                  .map((s, i) => (
                    <line
                      key={`ref-${i}`}
                      x1={s.a.x}
                      y1={s.a.z}
                      x2={s.b.x}
                      y2={s.b.z}
                      vectorEffect="non-scaling-stroke"
                      strokeLinecap="round"
                      stroke="#0f766e"
                      strokeDasharray="8 4"
                      strokeOpacity={selected && selected !== "HVAC" ? 0.14 : 0.85}
                      strokeWidth={2.2}
                    />
                  ))}
              {/* 强弱电交叉过桥弯 + 300mm 锡箔纸标记 */}
              {visibleSystems.power &&
                visibleSystems.data &&
                plan.crossings
                  .filter((cr) => cr.kind === "power_data_bridge")
                  .map((cr) => (
                    <g key={cr.id} opacity={selected && selected !== cr.circuitId ? 0.2 : 1}>
                      <circle cx={cr.x} cy={cr.z} r={span * 0.013} fill="#E2E8F0" stroke="#D97706" strokeWidth={1.6} vectorEffect="non-scaling-stroke">
                        <title>{cr.note[lang]}</title>
                      </circle>
                      <path
                        d={`M ${cr.x - span * 0.007} ${cr.z + span * 0.002} Q ${cr.x} ${cr.z - span * 0.009} ${cr.x + span * 0.007} ${cr.z + span * 0.002}`}
                        fill="none"
                        stroke="#B45309"
                        strokeWidth={1.5}
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ))}
              {/* 多层立管符号 ◎ */}
              {plan.risers.map((r) => (
                <circle key={r.id} cx={r.x} cy={r.z} r={span * 0.022} fill="none" stroke={r.color} strokeDasharray="3 2" strokeWidth={1.6} vectorEffect="non-scaling-stroke">
                  <title>{`${r.label[lang]} (${r.dnLabel})`}</title>
                </circle>
              ))}
              {plan.points.map((p) => {
                if (p.cls === "data" && !visibleSystems.data) return null;
                if (p.cls !== "data" && !visibleSystems.power) return null;
                const r = span * (p.mount === "ceiling" ? 0.011 : 0.009);
                const fill = colour(p.cls);
                const lightConnectorNote = p.device === "light" ? `\n${plan.standard.ceilingLightHoverNote[lang]}` : "";
                const title = `${t(DEVICE_LABEL[p.device])} · ${roomName(p.roomId)} · ${t(C.height)} ${len(p.h)}${p.circuitId ? ` · ${p.circuitId}` : ""}${p.neutral ? ` · ${t(C.neutral)}` : ""}${lightConnectorNote}\n${t(p.reason)}`;
                const targetId = p.cls === "data" ? "DATA" : (p.circuitId ?? null);
                const onClick = () => selectCircuit(targetId && targetId !== selected ? targetId : null);
                const common = { opacity: dim(targetId ?? undefined), onClick, style: { cursor: "pointer" } };
                if (p.device === "ap") {
                  return (
                    <g key={p.id} opacity={selected && selected !== "DATA" ? 0.2 : 1} onClick={onClick} style={{ cursor: "pointer" }}>
                      <circle cx={p.at.x} cy={p.at.z} r={r * 2.4} fill="#7c3aed" fillOpacity={0.14} stroke="#7c3aed" strokeDasharray="2 2" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                      <circle cx={p.at.x} cy={p.at.z} r={r} fill="#7c3aed" stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke"><title>{title}</title></circle>
                    </g>
                  );
                }
                if (p.device === "switch") return <rect key={p.id} {...common} x={p.at.x - r} y={p.at.z - r} width={r * 2} height={r * 2} fill="#fff" stroke={fill} strokeWidth={1.5} vectorEffect="non-scaling-stroke"><title>{title}</title></rect>;
                if (p.cls === "data") return <path key={p.id} {...common} d={`M${p.at.x} ${p.at.z - r * 1.3}L${p.at.x + r * 1.3} ${p.at.z}L${p.at.x} ${p.at.z + r * 1.3}L${p.at.x - r * 1.3} ${p.at.z}Z`} fill={fill}><title>{title}</title></path>;
                return <circle key={p.id} {...common} cx={p.at.x} cy={p.at.z} r={r} fill={p.mount === "ceiling" ? "#fff" : fill} stroke={fill} strokeWidth={p.mount === "ceiling" ? 2 : 1} vectorEffect="non-scaling-stroke"><title>{title}</title></circle>;
              })}
              {plan.panel && (
                <g>
                  <rect x={plan.panel.at.x - span * 0.022} y={plan.panel.at.z - span * 0.015} width={span * 0.044} height={span * 0.03} fill="#0F172A" rx={span * 0.004} />
                  <text x={plan.panel.at.x} y={plan.panel.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.02} fill="#fff">DB</text>
                  <title>{t(DEVICE_LABEL.panel)}</title>
                </g>
              )}
              {plan.networkBox && (
                <g>
                  <rect x={plan.networkBox.at.x - span * 0.024} y={plan.networkBox.at.z - span * 0.015} width={span * 0.048} height={span * 0.03} fill="#7c3aed" rx={span * 0.004} />
                  <text x={plan.networkBox.at.x} y={plan.networkBox.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.018} fill="#fff">NET</text>
                  <title>{t(DEVICE_LABEL.network_box)}</title>
                </g>
              )}
              {plan.acOutdoors.map((ac) => (
                <g key={ac.id}>
                  <rect x={ac.at.x - span * 0.022} y={ac.at.z - span * 0.015} width={span * 0.044} height={span * 0.03} fill="#0f766e" rx={span * 0.004} />
                  <text x={ac.at.x} y={ac.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.018} fill="#fff">AC</text>
                  <title>{t(DEVICE_LABEL.ac_outdoor)}</title>
                </g>
              ))}
            </PlanDiagram>
            <div className="elec-legend small">
              {[...new Set(plan.points.map((p) => p.cls))].map((cls) => <span key={cls}><i style={{ background: colour(cls) }} />{t(CLASS_LABEL[cls])}</span>)}
              {plan.dataRoute && <span><i style={{ background: "#7c3aed" }} />{t(C.dataRouteLabel)} ({plan.dataRoute.lengthM} m)</span>}
              {plan.refrigerant && <span><i style={{ background: "#0f766e" }} />{t(C.refrigerantLabel)} ({plan.refrigerant.lengthM} m)</span>}
            </div>
          </div>

          <div className="soft-card elec-card">
            <div className="row-between">
              <h3 className="serif">{t(C.circuits)} · {plan.circuits.length} · {plan.voltage} V</h3>
              {selected && <button type="button" className="btn-pill ghost small" onClick={() => selectCircuit(null)}>{t(C.all)}</button>}
            </div>
            <div className="elec-table-wrap">
              <table className="elec-table">
                <thead>
                  <tr>
                    {[C.id, C.purpose, C.points, C.load, C.current, C.breaker, C.cable, C.rcd, units === "imperial" ? C.conduitFt : C.conduit, C.chaseCol, C.drop].map((h, i) => (
                      <th key={i} className={i > 1 ? "num" : undefined}>{t(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plan.circuits.map((c) => (
                    <tr key={c.id} data-testid={`mep-circuit-row-${c.id}`} aria-selected={selected === c.id} onClick={() => selectCircuit(selected === c.id ? null : c.id)}>
                      <td className="elec-id">
                        <i className="elec-dot" style={{ background: colour(c.cls) }} />{c.id}
                        {c.topology === "ring_final" && (
                          <span className="chip ok" style={{ marginLeft: 4 }}>{t(C.ringBadge)}</span>
                        )}
                      </td>
                      <td>{c.label ? t(c.label) : t(CLASS_LABEL[c.cls])}<span className="muted"> · {c.rooms.map(roomName).join("、")}</span></td>
                      <td className="num">{c.points.length}{c.unreached.length ? <span className="chip warn">−{c.unreached.length}</span> : null}</td>
                      <td className="num">{c.loadW}</td>
                      <td className="num">{c.designA}</td>
                      <td className="num">{c.breakerA} A</td>
                      <td className="num">{c.cableMm2} mm²</td>
                      <td className="num">{c.rcd ? t(C.yes) : t(C.no)}</td>
                      <td className="num">{plan.panel ? (units === "imperial" ? Math.round(c.lengthM * 3.2808 * 10) / 10 : c.lengthM) : "—"}</td>
                      <td className="num">{plan.panel ? c.chaseM : "—"}</td>
                      <td className="num">{plan.panel ? c.dropPct : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {circuit && (
              <CircuitDetail
                c={circuit}
                voltage={plan.voltage}
                lang={lang}
                points={circuit.points.map((id) => pointById.get(id)!).filter(Boolean)}
                crossingCount={allCrossings.filter((x) => x.circuitId === circuit.id && x.kind === "power_data_bridge").length}
                roomName={roomName}
                len={len}
              />
            )}
          </div>

          <div className="soft-card elec-card">
            <div className="row-between" style={{ gap: 8 }}>
              <h3 className="serif">{t(C.conflictCardTitle)}</h3>
              <span className={`chip ${furnitureConflicts.length ? "warn" : "ok"}`}>
                {furnitureConflicts.length ? t(C.conflictCount(furnitureConflicts.length)) : t(C.conflictZero)}
              </span>
            </div>
            {furnitureConflicts.length === 0 ? (
              <p className="muted small" style={{ marginTop: 6 }}>{t(C.conflictZero)}</p>
            ) : (
              <ul className="elec-issues" style={{ marginTop: 8 }}>
                {furnitureConflicts.map((cf) => {
                  const focusConflict = () => {
                    const nextId = activeConflictId === cf.id ? null : cf.id;
                    setActiveConflictId(nextId);
                    if (!nextId) {
                      onFocusPoint?.(null);
                      return;
                    }
                    onFocusPoint?.({
                      x: cf.x,
                      y: cf.y,
                      z: cf.z,
                      distance: 4.1,
                      label: `${t(cf.roomName)} · ${t(cf.pointLabel)}`,
                      color: "#EF4444",
                      radius: 0.3,
                    });
                  };
                  return (
                    <li
                      key={cf.id}
                      className={`elec-conflict-item${activeConflictId === cf.id ? " active" : ""}`}
                      data-testid="mep-conflict-item"
                      role="button"
                      tabIndex={0}
                      onClick={focusConflict}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          focusConflict();
                        }
                      }}
                    >
                      <span className="chip warn">!</span>
                      <span>
                        <b>{t(cf.roomName)} · {t(cf.pointLabel)}</b> ({Math.round(cf.y * 1000)}mm) ← {t(cf.blockerName)}
                        <div className="small">{t(cf.suggestion)}</div>
                        {cf.cutoutNote && <div className="muted tiny">✂ {t(cf.cutoutNote)}</div>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="soft-card elec-card">
            <h3 className="serif">{t(C.checks)}</h3>
            <ul className="elec-issues">
              {ceilingMepClashes.map((cl) => (
                <li key={cl.id}>
                  <span className={`chip ${cl.severity}`}>!</span>
                  <span>
                    <b>{t(C.ceilingClashHead)}</b> — {t(cl.message)}
                    <div className="muted tiny">{t(cl.suggestion)}</div>
                  </span>
                </li>
              ))}
              {plan.issues.map((i, k) => {
                const jumpKind = ISSUE_JUMP_KIND[i.code];
                return (
                  <li key={k} onClick={i.circuitId ? () => selectCircuit(i.circuitId!) : undefined}>
                    <span className={`chip ${i.level === "info" ? "plain" : i.level}`}>{i.level === "info" ? "i" : "!"}</span>
                    <span>
                      {t(i.message)}
                      {jumpKind && onOpenUtilities && (
                        <button type="button" className="link-btn" style={{ marginLeft: 8 }} onClick={(e) => { e.stopPropagation(); onOpenUtilities(jumpKind); }}>
                          {t(C.markNow)}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <h3 className="serif">{t(C.totals)}</h3>
            <Totals plan={plan} lang={lang} />
            <p className="muted small">{t(C.caution)}</p>
          </div>

          {!hideRenoQuote && <RenoQuoteCard design={design} plan={plan} fp={fp} lang={lang} locked={locked} mepBom={mepBom} />}
        </>
      )}

      {subTab === "plumbing" && (
        <>
          <div className="soft-card elec-card">
            <p className="muted small">{plumb.standard.plumbingTopology === "jp_header_star" ? t(C.plumbBasisJp) : t(C.plumbBasis)}</p>
            <PlanDiagram fp={fp} lang={lang}>
              {(["halo", "run"] as const).map((layer) => (
                <g key={layer}>
                  {plumb.runs.flatMap((r) => {
                    if (r.system === "cold" && !visibleSystems.cold) return [];
                    if (r.system === "hot" && !visibleSystems.hot) return [];
                    if (r.system === "drain" && !visibleSystems.drain) return [];
                    const isStar = r.topology === "jp_header_star";
                    const col =
                      r.system === "hot"
                        ? isStar ? "#F43F5E" : "#EF4444"
                        : r.system === "cold"
                          ? isStar ? "#0EA5E9" : "#2563EB"
                          : "#64748B";
                    return r.segments
                      .filter((s) => Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.005)
                      .map((s, i) => (
                        <line
                          key={`${r.id}-${i}`}
                          x1={s.a.x}
                          y1={s.a.z}
                          x2={s.b.x}
                          y2={s.b.z}
                          vectorEffect="non-scaling-stroke"
                          strokeLinecap="round"
                          stroke={layer === "halo" ? "#FFFFFF" : col}
                          strokeDasharray={layer === "run" && r.system === "drain" ? "6 4" : undefined}
                          strokeOpacity={layer === "halo" ? dimRun(r.id) * 0.9 : dimRun(r.id)}
                          strokeWidth={(selectedRun === r.id ? 3.5 : r.system === "drain" ? 2.6 : 2) + (layer === "halo" ? 2.4 : 0)}
                        />
                      ));
                  })}
                </g>
              ))}
              {plumb.fixtures.map((f) => {
                const r = span * 0.011;
                const primary: PlumbSystem = f.systems.includes("hot") ? "hot" : f.systems.includes("cold") ? "cold" : "drain";
                const fill = primary === "hot" ? "#EF4444" : primary === "cold" ? "#2563EB" : "#64748B";
                const title = `${t(PLUMB_KIND_LABEL[f.kind])} · ${roomName(f.roomId)} · ${t(C.height)} ${len(f.h)}${f.drainDiameterMm ? ` · DN${f.drainDiameterMm}` : ""}\n${t(f.reason)}`;
                return (
                  <circle key={f.id} cx={f.at.x} cy={f.at.z} r={r} fill={f.mount === "floor" ? "#fff" : fill} stroke={fill} strokeWidth={2} vectorEffect="non-scaling-stroke">
                    <title>{title}</title>
                  </circle>
                );
              })}
              {plumb.headerBox ? (
                <g>
                  <rect x={plumb.headerBox.at.x - span * 0.028} y={plumb.headerBox.at.z - span * 0.016} width={span * 0.056} height={span * 0.032} fill="#0369A1" stroke="#F43F5E" strokeWidth={1.6} vectorEffect="non-scaling-stroke" rx={span * 0.004} />
                  <text x={plumb.headerBox.at.x} y={plumb.headerBox.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.017} fill="#fff">HDR</text>
                  <title>{tr("JP Header Manifold Box (さや管ヘッダー)", "日本冷热集中分水器 (さや管ヘッダー)", "日本冷熱集中分水器", "さや管ヘッダー分水器")[lang]}</title>
                </g>
              ) : plumb.supply ? (
                <g>
                  <rect x={plumb.supply.at.x - span * 0.022} y={plumb.supply.at.z - span * 0.015} width={span * 0.044} height={span * 0.03} fill={PLUMB_COLOUR.cold} rx={span * 0.004} />
                  <text x={plumb.supply.at.x} y={plumb.supply.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.018} fill="#fff">IN</text>
                  <title>{t(PLUMB_KIND_LABEL.supply)}</title>
                </g>
              ) : null}
              {plumb.stacks.map((st, idx) => (
                <g key={st.id}>
                  <circle cx={st.at.x} cy={st.at.z} r={span * 0.02} fill={PLUMB_COLOUR.drain} stroke="#fff" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                  <text x={st.at.x} y={st.at.z + span * 0.007} textAnchor="middle" fontSize={span * 0.017} fill="#fff">S{idx + 1}</text>
                  <title>{t(PLUMB_KIND_LABEL.stack)} #{idx + 1}</title>
                </g>
              ))}
            </PlanDiagram>
            <div className="elec-legend small">
              {(["cold", "hot", "drain"] as const).map((sys) => <span key={sys}><i style={{ background: PLUMB_COLOUR[sys] }} />{t(PLUMB_SYSTEM_LABEL[sys])}</span>)}
            </div>
          </div>

          <div className="soft-card elec-card">
            <div className="row-between">
              <h3 className="serif">{t(C.plumbRuns)} · {plumb.runs.length}</h3>
              {selectedRun && <button type="button" className="btn-pill ghost small" onClick={() => selectRun(null)}>{t(C.all)}</button>}
            </div>
            <div className="elec-table-wrap">
              <table className="elec-table">
                <thead>
                  <tr>
                    <th>{t(C.id)}</th>
                    <th>{t(C.systemCol)}</th>
                    <th className="num">{t(C.pipeCol)}</th>
                    <th className="num">{t(C.points)}</th>
                    <th className="num">{t(C.lengthCol)}</th>
                    <th className="num">{t(C.chaseCol)}</th>
                    <th className="num">{t(C.farthestCol)}</th>
                    <th className="num">{t(C.fallCol)}</th>
                  </tr>
                </thead>
                <tbody>
                  {plumb.runs.map((r) => (
                    <tr key={r.id} aria-selected={selectedRun === r.id} onClick={() => selectRun(selectedRun === r.id ? null : r.id)}>
                      <td className="elec-id"><i className="elec-dot" style={{ background: PLUMB_COLOUR[r.system] }} />{r.id}</td>
                      <td>
                        {t(PLUMB_SYSTEM_LABEL[r.system])}
                        <span className="muted"> · {r.rooms.map(roomName).join("、")}</span>
                        {r.topology === "jp_header_star" && <span className="chip ok" style={{ marginLeft: 6 }}>{t(C.jpStarBadge)}</span>}
                        {r.crossesDryRoom && <span className="chip warn" style={{ marginLeft: 6 }}>{t(C.dryWarn)}</span>}
                      </td>
                      <td className="num">DN{r.pipeMm}</td>
                      <td className="num">{r.fixtures.length}</td>
                      <td className="num">{r.lengthM}</td>
                      <td className="num">{r.chaseM}</td>
                      <td className="num">{r.farthestM}</td>
                      <td className="num">{r.fallMm !== undefined ? `${r.fallMm} mm` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="soft-card elec-card">
            <h3 className="serif">{t(C.checks)}</h3>
            <ul className="elec-issues">
              {plumb.issues.map((i, k) => {
                const jumpKind = ISSUE_JUMP_KIND[i.code];
                return (
                  <li key={k} onClick={i.runId ? () => selectRun(i.runId!) : undefined}>
                    <span className={`chip ${i.level === "info" ? "plain" : i.level}`}>{i.level === "info" ? "i" : "!"}</span>
                    <span>
                      {t(i.message)}
                      {jumpKind && onOpenUtilities && (
                        <button type="button" className="link-btn" style={{ marginLeft: 8 }} onClick={(e) => { e.stopPropagation(); onOpenUtilities(jumpKind); }}>
                          {t(C.markNow)}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <h3 className="serif">{t(C.totals)}</h3>
            <ul className="elec-totals small">
              <li>{tr(
                `Cold PPR DN25: ${plumb.totals.coldPipeM} m · Hot PPR DN20: ${plumb.totals.hotPipeM} m · Wall chase: ${plumb.totals.chaseM} m`,
                `冷水管 PPR DN25：${plumb.totals.coldPipeM} m · 热水管 PPR DN20：${plumb.totals.hotPipeM} m · 墙面开槽：${plumb.totals.chaseM} m`,
                `冷水管 PPR DN25：${plumb.totals.coldPipeM} m · 熱水管 PPR DN20：${plumb.totals.hotPipeM} m · 牆面開坑：${plumb.totals.chaseM} m`,
                `給水管 PPR DN25：${plumb.totals.coldPipeM} m · 給湯管 PPR DN20：${plumb.totals.hotPipeM} m · 壁溝：${plumb.totals.chaseM} m`,
              )[lang]}</li>
              <li>{tr(
                `PVC drainage: DN50 ${plumb.totals.drain50M} m · DN110 soil ${plumb.totals.drain110M} m`,
                `PVC 排水管：DN50 ${plumb.totals.drain50M} m · DN110 主排污 ${plumb.totals.drain110M} m`,
                `PVC 排水喉：DN50 ${plumb.totals.drain50M} m · DN110 排污喉 ${plumb.totals.drain110M} m`,
                `PVC排水管：DN50 ${plumb.totals.drain50M} m · DN110汚水 ${plumb.totals.drain110M} m`,
              )[lang]}</li>
              <li>{tr(
                `Angle valves: ${plumb.totals.angleValves} · Floor drains: ${plumb.totals.floorDrains} · Tees: ${plumb.totals.tees} · Elbows: ${plumb.totals.elbows}`,
                `角阀：${plumb.totals.angleValves} 个 · 地漏：${plumb.totals.floorDrains} 个 · 三通：${plumb.totals.tees} 个 · 弯头：${plumb.totals.elbows} 个`,
                `角閥：${plumb.totals.angleValves} 個 · 地漏：${plumb.totals.floorDrains} 個 · 三通：${plumb.totals.tees} 個 · 彎頭：${plumb.totals.elbows} 個`,
                `止水栓：${plumb.totals.angleValves} 個 · 床排水口：${plumb.totals.floorDrains} 個 · チーズ：${plumb.totals.tees} · エルボ：${plumb.totals.elbows}`,
              )[lang]}</li>
            </ul>
            <p className="muted small">{t(C.caution)}</p>
          </div>
        </>
      )}

      {subTab === "heating" && (
        <>
          <MepHvacErvCard
            fp={fp}
            hvac={hvacPlan}
            lang={lang}
            showHvacOverlay={showHvacOverlay}
            onToggleHvacOverlay={onToggleHvacOverlay}
            onMutateElectric={handleMutateElectric}
            onFocusPoint={onFocusPoint}
          />

          <div className="soft-card elec-card">
            <div className="row-between">
              <h3 className="serif">{t(C.heatingTitle)}</h3>
              <label className="small" style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={heat.enabled}
                  disabled={locked}
                  onChange={(e) => void updateHeating({ enabled: e.target.checked })}
                />
                {t(C.heatingEnable)}
              </label>
            </div>
            <p className="muted small">{t(heat.climateNote)}</p>
            {heat.enabled && (
              <>
                <div className="elec-form">
                  <label>{t(C.heatingSys)}
                    <select
                      value={heat.system}
                      disabled={locked}
                      onChange={(e) => void updateHeating({ enabled: true, system: e.target.value as HeatingSystem })}
                    >
                      {HEATING_SYSTEMS.map((v) => <option key={v} value={v}>{v === "hydronic" ? t(C.heatingHydronic) : t(C.heatingElectric)}</option>)}
                    </select>
                  </label>
                  <label>{t(C.heatingPat)}
                    <select
                      value={heat.pattern}
                      disabled={locked}
                      onChange={(e) => void updateHeating({ enabled: true, pattern: e.target.value as HeatingPattern })}
                    >
                      {HEATING_PATTERNS.map((v) => <option key={v} value={v}>{v === "spiral" ? t(C.heatingSpiral) : t(C.heatingSerp)}</option>)}
                    </select>
                  </label>
                  <label>{t(C.heatingSpacing)}
                    <select
                      value={heat.spacingMm}
                      disabled={locked}
                      onChange={(e) => void updateHeating({ enabled: true, spacingMm: Number(e.target.value) })}
                    >
                      {[150, 200, 250].map((sp) => <option key={sp} value={sp}>{sp} mm</option>)}
                    </select>
                  </label>
                </div>
                <PlanDiagram fp={fp} lang={lang}>
                  {heat.loops.map((loop, li) => {
                    const supD = heatingPathToSvgD(loop.supplyTrunk);
                    const coilD = heatingPathToSvgD(loop.path);
                    const retD = heatingPathToSvgD(loop.returnTrunk);
                    return (
                      <g key={loop.id}>
                        {/* Supply trunk (red-orange) */}
                        {supD && (
                          <path
                            d={supD}
                            fill="none"
                            stroke="#EA580C"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            opacity={0.92}
                          />
                        )}
                        {/* Room coil (smooth rounded bends) */}
                        {coilD && (
                          <path
                            d={coilD}
                            fill="none"
                            stroke={li % 2 === 0 ? "#EA580C" : "#C2410C"}
                            strokeWidth={1.5}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            opacity={0.86}
                          />
                        )}
                        {/* Return trunk (blue-cyan) */}
                        {retD && (
                          <path
                            d={retD}
                            fill="none"
                            stroke="#0284C7"
                            strokeWidth={1.6}
                            strokeDasharray="4 2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            vectorEffect="non-scaling-stroke"
                            opacity={0.86}
                          />
                        )}
                      </g>
                    );
                  })}
                  {heat.manifold && (
                    <g>
                      <rect x={heat.manifold.at.x - span * 0.025} y={heat.manifold.at.z - span * 0.015} width={span * 0.05} height={span * 0.03} fill="#b45309" rx={span * 0.004} />
                      <text x={heat.manifold.at.x} y={heat.manifold.at.z + span * 0.008} textAnchor="middle" fontSize={span * 0.017} fill="#fff">UFH</text>
                    </g>
                  )}
                </PlanDiagram>
                <div className="elec-table-wrap">
                  <table className="elec-table">
                    <thead>
                      <tr>
                        <th>{t(C.id)}</th>
                        <th>{t(C.roomLabel)}</th>
                        <th className="num">{tr("Area", "面积", "面積", "面積")[lang]}</th>
                        <th className="num">{t(C.lengthCol)}</th>
                        <th className="num">{t(C.load)}</th>
                        <th className="num">ΔP kPa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {heat.loops.map((loop) => (
                        <tr key={loop.id} className={!loop.balanced ? "warn-row" : ""}>
                          <td>{loop.id}</td>
                          <td>{loop.roomName[lang]}</td>
                          <td className="num">{fmtArea(loop.heatedAreaM2, units)}</td>
                          <td className="num">{loop.pipeLengthM}</td>
                          <td className="num">{loop.heatLoadW}</td>
                          <td className="num">{loop.pressureDropKpa}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="elec-issues">
                  {heat.issues.map((i, k) => (
                    <li key={k}>
                      <span className={`chip ${i.level === "info" ? "plain" : i.level}`}>{i.level === "info" ? "i" : "!"}</span>
                      <span>{t(i.message)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="soft-card elec-card">
            <div className="row-between">
              <h3 className="serif">{t(C.mepBomTitle)} · {mepBom.currency} {mepBom.totalLow.toLocaleString("en")}–{mepBom.totalHigh.toLocaleString("en")}</h3>
              <button
                type="button"
                className="btn-pill ghost small"
                disabled={!isGuest && locked}
                onClick={() => {
                  if (isGuest) {
                    openAuthModal({
                      actionLabel: t(C.downloadCsv),
                      reason: "请先登录后再导出水电工程量 BOM 清单 CSV。",
                    });
                    return;
                  }
                  if (locked) return;
                  const blob = new Blob([mepBomToCsv(mepBom, lang)], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `mep-bom-${design.id}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                {t(C.downloadCsv)}
              </button>
            </div>
            <div className="elec-table-wrap">
              <table className="elec-table">
                <thead>
                  <tr>
                    <th>{t(C.tradeCol)}</th>
                    <th>{t(C.purpose)}</th>
                    <th className="num">{t(C.qtyCol)}</th>
                    <th className="num">{t(C.rangeCol)}</th>
                  </tr>
                </thead>
                <tbody>
                  {mepBom.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.trade.toUpperCase()}</td>
                      <td>{t(l.label)}<div className="muted tiny">{t(l.explain)}</div></td>
                      <td className="num">{l.displayQty}</td>
                      <td className="num">{mepBom.currency} {l.totalLow.toLocaleString("en")}–{l.totalHigh.toLocaleString("en")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">{t(mepBom.explain[0])}</p>
          </div>
        </>
      )}

      {subTab === "elevation" && (
        <>
          <MepHandoverSheetCard
            sheet={handoverSheet}
            projectTitle={design.title ?? fp.name[lang]}
            lang={lang}
            onFocusPoint={onFocusPoint}
            onEnsureXray={() => { if (!xrayActive && onToggleXray) onToggleXray(true); }}
          />
          <WallElevationCard fp={fp} placements={design.placements} catalog={catalog} elecPlan={plan} plumbPlan={plumb} lang={lang} len={len} />
        </>
      )}
    </section>
  );
}

function WallElevationCard({ fp, placements, catalog, elecPlan, plumbPlan, lang, len }: {
  fp: Drawing;
  placements: Design["placements"];
  catalog: Map<string, CatalogItem>;
  elecPlan: ReturnType<typeof electricalPlan>;
  plumbPlan: ReturnType<typeof plumbingPlan>;
  lang: Lang;
  len: (m: number) => string;
}) {
  const t = (x: I18n) => x[lang];
  const idx = useMemo(() => wallIndex(fp), [fp]);
  const [roomId, setRoomId] = useState(fp.rooms[0]?.id ?? "");
  const walls = idx.byRoom.get(roomId) ?? [];
  const [wallIdx, setWallIdx] = useState<number>(walls[0]?.index ?? 0);
  const effectiveWallIdx = walls.some((w) => w.index === wallIdx) ? wallIdx : (walls[0]?.index ?? 0);

  const elev = useMemo(
    () => wallElevation({ fp, placements, lookup: (id) => catalog.get(id), elecPlan, plumbPlan, roomId, wallIdx: effectiveWallIdx }),
    [fp, placements, catalog, elecPlan, plumbPlan, roomId, effectiveWallIdx],
  );

  if (!elev) return null;
  const padX = 0.45, padY = 0.35;
  const vbW = elev.len + padX * 2;
  const vbH = elev.ceilingH + padY * 2;
  const yOf = (h: number) => padY + (elev.ceilingH - h);
  const xOf = (s: number) => padX + s;
  const isElecFloor = elecPlan.settings.routingMode === "water_top_elec_floor" || elecPlan.settings.routingMode === "point_to_point";

  // Find adjacent strong-weak pairs on this wall to draw 300mm clearance callouts
  const strongWallPts = elev.electric.filter((p) => p.cls !== "data" && p.s !== undefined);
  const weakWallPts = elev.electric.filter((p) => p.cls === "data" && p.s !== undefined);
  const spacingCallouts = weakWallPts
    .map((d) => {
      let nearest: { p: (typeof strongWallPts)[number]; gapM: number } | null = null;
      for (const p of strongWallPts) {
        const gapM = Math.abs((p.s ?? 0) - (d.s ?? 0));
        if (!nearest || gapM < nearest.gapM) nearest = { p, gapM };
      }
      return nearest && nearest.gapM <= 1.2 ? { data: d, power: nearest.p, gapMm: Math.round(nearest.gapM * 1000) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);

  return (
    <div className="soft-card elec-card">
      <p className="muted small">{t(C.elevHint)}</p>
      <div className="elec-form">
        <label>{t(C.roomLabel)}
          <select value={roomId} onChange={(e) => {
            const nextRoom = e.target.value;
            setRoomId(nextRoom);
            setWallIdx(idx.byRoom.get(nextRoom)?.[0]?.index ?? 0);
          }}>
            {fp.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}
          </select>
        </label>
        <label>{t(C.wallLabel)}
          <select value={effectiveWallIdx} onChange={(e) => setWallIdx(Number(e.target.value))}>
            {walls.map((w, i) => (
              <option key={w.index} value={w.index}>
                #{i + 1} · {len(w.len)} · {w.exterior > 0.5 ? t(C.exteriorTag) : t(C.interiorTag)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <svg className="elevation-svg" viewBox={`0 0 ${vbW} ${vbH}`} role="img" aria-label={t(C.tabElevation)}>
        {/* 墙面底板 */}
        <rect x={padX} y={padY} width={elev.len} height={elev.ceilingH} fill="#fbf7ef" stroke="#3f463b" strokeWidth={0.025} />
        {/* 水平走线/走管带（强电顶带 H-0.08 / 热水 H-0.22 热上 / 冷水 H-0.34 冷下 / 弱电：水走顶电走地走地面 0.03 强弱分离，全走顶走顶面 H-0.45） */}
        <line x1={padX} y1={yOf(elev.ceilingH - 0.08)} x2={padX + elev.len} y2={yOf(elev.ceilingH - 0.08)} stroke="#b7861f" strokeWidth={0.012} strokeDasharray="0.06 0.04" opacity={0.75}>
          <title>{t(tr("Lighting / overhead power band: H−0.08m", "照明/顶面强电带：H-0.08m", "照明/頂面強電帶：H-0.08m", "照明/天井強電帯：H-0.08m"))}</title>
        </line>
        <line x1={padX} y1={yOf(elev.ceilingH - 0.22)} x2={padX + elev.len} y2={yOf(elev.ceilingH - 0.22)} stroke="#EF4444" strokeWidth={0.012} strokeDasharray="0.05 0.04" opacity={0.75}>
          <title>{t(tr("Hot water band (RH): H−0.22m", "热水顶带（RH）：H-0.22m", "熱水頂帶（RH）：H-0.22m", "給湯天井帯（RH）：H-0.22m"))}</title>
        </line>
        <line x1={padX} y1={yOf(elev.ceilingH - 0.34)} x2={padX + elev.len} y2={yOf(elev.ceilingH - 0.34)} stroke="#2563EB" strokeWidth={0.012} strokeDasharray="0.05 0.04" opacity={0.75}>
          <title>{t(tr("Cold water band (J): H−0.34m", "冷水顶带（J）：H-0.34m", "冷水頂帶（J）：H-0.34m", "給水天井帯（J）：H-0.34m"))}</title>
        </line>
        {!isElecFloor && (
          <line x1={padX} y1={yOf(elev.ceilingH - 0.45)} x2={padX + elev.len} y2={yOf(elev.ceilingH - 0.45)} stroke={CLASS_COLOUR.data} strokeWidth={0.011} strokeDasharray="0.04 0.04" opacity={0.75}>
            <title>{t(tr("Weak-current data band: Ceiling H−0.45m", "弱电网线带：顶面 H-0.45m", "弱電網線帶：頂面 H-0.45m", "弱電LAN帯：天井 H-0.45m"))}</title>
          </line>
        )}
        {isElecFloor && (
          <>
            <line x1={padX} y1={yOf(0.03)} x2={padX + elev.len} y2={yOf(0.03)} stroke="#3d5a40" strokeWidth={0.014} strokeDasharray="0.07 0.03" opacity={0.8}>
              <title>{t(tr("Power floor band: Floor 0.03m", "强电地面带：地面 0.03m", "強電地面帶：地面 0.03m", "強電床配線帯：床 0.03m"))}</title>
            </line>
            <line x1={padX} y1={yOf(0.055)} x2={padX + elev.len} y2={yOf(0.055)} stroke={CLASS_COLOUR.data} strokeWidth={0.012} strokeDasharray="0.04 0.03" opacity={0.85}>
              <title>{t(tr("Weak-current data band: Floor 0.03m (power/data separated)", "弱电网线带：地面 0.03m（强弱分离）", "弱電網線帶：地面 0.03m（強弱分離）", "弱電LAN帯：床 0.03m（強弱分離）"))}</title>
            </line>
          </>
        )}

        {/* 门窗洞 */}
        {elev.openings.map((op, i) => (
          <g key={`op-${i}`}>
            <rect x={xOf(op.s0)} y={yOf(op.top)} width={op.s1 - op.s0} height={op.top - op.bottom}
              fill={op.kind === "window" ? "#E0F2FE" : "#F1F5F9"} stroke="#64748B" strokeWidth={0.018} />
            <text x={xOf((op.s0 + op.s1) / 2)} y={yOf((op.top + op.bottom) / 2)} textAnchor="middle" fontSize={0.11} fill="#5e594f">
              {op.kind === "window" ? "WIN" : "DOOR"}
            </text>
          </g>
        ))}

        {/* 靠墙家具投影 */}
        {elev.furniture.map((f) => (
          <g key={f.uid}>
            <rect x={xOf(f.s0)} y={yOf(f.h)} width={f.s1 - f.s0} height={f.h}
              fill={f.color} fillOpacity={0.14} stroke="#8c857c" strokeWidth={0.015} strokeDasharray="0.05 0.03" />
            <text x={xOf((f.s0 + f.s1) / 2)} y={yOf(f.h / 2)} textAnchor="middle" fontSize={0.1} fill="#5e594f">
              {f.name[lang].slice(0, 12)}
            </text>
          </g>
        ))}

        {/* 强弱电点位与真实工艺竖向开槽 */}
        {elev.electric.map((p) => {
          const sx = xOf(p.s ?? 0), py = yOf(p.h);
          const col = CLASS_COLOUR[p.cls];
          const isFloorDrop = isElecFloor && p.cls !== "lighting";
          const targetBandH = p.cls === "data"
            ? (isElecFloor ? 0.03 : elev.ceilingH - 0.45)
            : isFloorDrop
              ? 0.03
              : elev.ceilingH - 0.1;
          const endY = yOf(targetBandH);
          const dataBandLabel = isElecFloor
            ? t(tr("Floor 0.03m (power/data separated)", "地面 0.03m（强弱分离）", "地面 0.03m（強弱分離）", "床 0.03m（強弱分離）"))
            : t(tr("Ceiling H-0.45m", "顶面 H-0.45m", "頂面 H-0.45m", "天井 H-0.45m"));
          return (
            <g key={p.id}>
              <line x1={sx} y1={endY} x2={sx} y2={py} stroke={col} strokeWidth={0.022} strokeDasharray={p.cls === "data" ? "0.05 0.03" : undefined} opacity={0.9} />
              <rect x={sx - 0.055} y={py - 0.055} width={0.11} height={0.11} rx={0.015} fill={col} stroke="#fff" strokeWidth={0.012}>
                <title>{`${t(DEVICE_LABEL[p.device])} · ${t(C.height)} ${len(p.h)} · s=${len(p.s ?? 0)}${p.cls === "data" ? ` · ${dataBandLabel}` : ""}`}</title>
              </rect>
              <text x={sx} y={py + 0.15} textAnchor="middle" fontSize={0.08} fill="#0F172A">{len(p.h)}</text>
              <text x={sx} y={padY + elev.ceilingH + 0.12} textAnchor="middle" fontSize={0.07} fill="#64748B">{len(p.s ?? 0)}</text>
            </g>
          );
        })}

        {/* 强弱电 ≥ 300mm 间距标尺 */}
        {spacingCallouts.map((sc, i) => {
          const x1 = xOf(sc.power.s ?? 0);
          const x2 = xOf(sc.data.s ?? 0);
          const yMid = yOf(Math.min(elev.ceilingH - 0.65, Math.max(sc.data.h, sc.power.h) + 0.35));
          const ok = sc.gapMm >= 300;
          const col = ok ? "#15803D" : "#D97706";
          return (
            <g key={`sw-${i}`}>
              <line x1={x1} y1={yMid} x2={x2} y2={yMid} stroke={col} strokeWidth={0.014} />
              <text x={(x1 + x2) / 2} y={yMid - 0.05} textAnchor="middle" fontSize={0.075} fontWeight={700} fill={col}>
                {sc.gapMm}mm {ok ? "✓" : "!"}
              </text>
            </g>
          );
        })}

        {/* 水路点位与左热右冷 150mm 双竖管 */}
        {elev.plumbing.map((f) => {
          const sx = xOf(f.s ?? 0), py = yOf(f.h);
          const hasCold = f.systems.includes("cold");
          const hasHot = f.systems.includes("hot");
          const hasDrain = f.systems.includes("drain");
          const isDualMixer = hasCold && hasHot && f.kind !== "water_heater";
          const hotX = isDualMixer ? sx - 0.075 : sx;
          const coldX = isDualMixer ? sx + 0.075 : sx;
          return (
            <g key={f.id}>
              {hasHot && <line x1={hotX} y1={yOf(elev.ceilingH - 0.22)} x2={hotX} y2={py} stroke="#EF4444" strokeWidth={0.022} opacity={0.92} />}
              {hasCold && <line x1={coldX} y1={yOf(elev.ceilingH - 0.34)} x2={coldX} y2={py} stroke="#2563EB" strokeWidth={0.022} opacity={0.92} />}
              {hasDrain && <line x1={sx} y1={py} x2={sx} y2={yOf(0.04)} stroke="#64748B" strokeWidth={0.028} opacity={0.88} />}
              {isDualMixer ? (
                <>
                  <circle cx={hotX} cy={py} r={0.045} fill="#EF4444" stroke="#fff" strokeWidth={0.012}><title>{`${t(PLUMB_KIND_LABEL[f.kind])} · 左热`}</title></circle>
                  <circle cx={coldX} cy={py} r={0.045} fill="#2563EB" stroke="#fff" strokeWidth={0.012}><title>{`${t(PLUMB_KIND_LABEL[f.kind])} · 右冷`}</title></circle>
                  <line x1={hotX} y1={py - 0.12} x2={coldX} y2={py - 0.12} stroke="#0F172A" strokeWidth={0.012} />
                  <text x={sx} y={py - 0.16} textAnchor="middle" fontSize={0.072} fontWeight={600} fill="#0F172A">150mm (左热右冷)</text>
                </>
              ) : (
                <circle cx={sx} cy={py} r={0.055} fill={hasHot ? "#EF4444" : hasCold ? "#2563EB" : "#64748B"} stroke="#fff" strokeWidth={0.012}>
                  <title>{`${t(PLUMB_KIND_LABEL[f.kind])} · ${t(C.height)} ${len(f.h)} · s=${len(f.s ?? 0)}`}</title>
                </circle>
              )}
              <text x={sx} y={py + 0.14} textAnchor="middle" fontSize={0.078} fill="#205baa">{len(f.h)}</text>
              <text x={sx} y={padY + elev.ceilingH + 0.12} textAnchor="middle" fontSize={0.07} fill="#205baa">{len(f.s ?? 0)}</text>
            </g>
          );
        })}

        {/* 尺寸标尺 */}
        <text x={padX + elev.len / 2} y={vbH - 0.08} textAnchor="middle" fontSize={0.11} fill="#5e594f">
          {len(elev.len)}
        </text>
        <text x={0.18} y={padY + elev.ceilingH / 2} textAnchor="middle" fontSize={0.11} fill="#5e594f" transform={`rotate(-90 0.18 ${padY + elev.ceilingH / 2})`}>
          {len(elev.ceilingH)}
        </text>
      </svg>

      <p className="muted tiny" style={{ marginTop: 4 }}>
        {isElecFloor
          ? t(tr(
              "Bands: Hot H−0.22m · Cold H−0.34m · Power floor 0.03m · Weak-current Floor 0.03m (power/data separated)",
              "参考标高带：热水 H-0.22m · 冷水 H-0.34m · 强电插座 地面 0.03m · 弱电 地面 0.03m（强弱分离）",
              "參考標高帶：熱水 H-0.22m · 冷水 H-0.34m · 強電插座 地面 0.03m · 弱電 地面 0.03m（強弱分離）",
              "基準帯：給湯 H-0.22m・給水 H-0.34m・強電 床 0.03m・弱電 床 0.03m（強弱分離）",
            ))
          : t(tr(
              "Bands: Hot H−0.22m · Cold H−0.34m · Overhead power H−0.10m · Weak-current Ceiling H−0.45m",
              "参考标高带：热水 H-0.22m · 冷水 H-0.34m · 强电顶带 H-0.10m · 弱电 顶面 H-0.45m",
              "參考標高帶：熱水 H-0.22m · 冷水 H-0.34m · 強電頂帶 H-0.10m · 弱電 頂面 H-0.45m",
              "基準帯：給湯 H-0.22m・給水 H-0.34m・強電天井 H-0.10m・弱電 天井 H-0.45m",
            ))}
      </p>

      {elev.electric.length === 0 && elev.plumbing.length === 0 ? (
        <p className="muted small">{t(C.noWallPoints)}</p>
      ) : (
        <ul className="elec-totals small">
          {elev.electric.map((p) => (
            <li key={p.id}>
              <b>{t(DEVICE_LABEL[p.device])}</b> · {t(C.height)} {len(p.h)} · s = {len(p.s ?? 0)}{p.circuitId ? ` · ${p.circuitId}` : ""}
            </li>
          ))}
          {elev.plumbing.map((f) => (
            <li key={f.id}>
              <b>{t(PLUMB_KIND_LABEL[f.kind])}</b> · {t(C.height)} {len(f.h)} · s = {len(f.s ?? 0)} ({f.systems.map((sys) => t(PLUMB_SYSTEM_LABEL[sys])).join("/")})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Totals({ plan, lang }: { plan: ReturnType<typeof electricalPlan>; lang: Lang }) {
  const x = plan.totals;
  const cable = Object.entries(x.cableM).sort((a, b) => Number(a[0]) - Number(b[0])).map(([mm2, m]) => `${mm2} mm² ${m} m`).join(" · ");
  const lines: I18n[] = [
    tr(`Conduit ${x.conduitM} m (vertical wall chases ${x.chaseM} m, one conduit per circuit)`, `线管 ${x.conduitM} m（含墙面竖向开槽 ${x.chaseM} m，一管一回路）`, `線管 ${x.conduitM} m（含牆面開坑 ${x.chaseM} m，一管一迴路）`, `配管 ${x.conduitM} m（壁縦溝 ${x.chaseM} m・1回路1配管）`),
    tr(`Cable ${cable || "—"} (live, neutral and earth: conduit length × 3)`, `电线 ${cable || "—"}（火、零、地三根：线管长度 × 3）`, `電線 ${cable || "—"}（火、零、地三條：線管長度 × 3）`, `電線 ${cable || "—"}（L・N・PEの3本：配管長 × 3）`),
    ...(x.powerDataBridgeCount > 0 ? [tr(`Strong/weak crossing bridges: ${x.powerDataBridgeCount} (300 mm aluminum-foil EMI shield each)`, `强弱电过桥弯：${x.powerDataBridgeCount} 处（每处包 300mm 锡箔纸屏蔽）`, `強弱電過橋彎：${x.powerDataBridgeCount} 處（每處包 300mm 錫箔紙）`, `強弱電交差ブリッジ：${x.powerDataBridgeCount} 箇所（各300mmアルミ箔シールド）`)] : []),
    ...(x.cat6M > 0 ? [tr(`Cat6 network cable ${x.cat6M} m (${x.dataPoints} points, ${x.apCount} ceiling APs)`, `六类网线 ${x.cat6M} m（${x.dataPoints} 个点位，含 ${x.apCount} 个吸顶 AP）`, `六類網線 ${x.cat6M} m（${x.dataPoints} 個點位，含 ${x.apCount} 個吸頂 AP）`, `Cat6 LANケーブル ${x.cat6M} m（${x.dataPoints}点・AP ${x.apCount}台）`)] : []),
    ...(x.refrigerantM > 0 ? [tr(`Insulated refrigerant copper trunk ~${x.refrigerantM} m`, `保温冷媒铜管约 ${x.refrigerantM} m`, `保溫雪種銅喉約 ${x.refrigerantM} m`, `冷媒配管（断熱銅管）約 ${x.refrigerantM} m`)] : []),
    tr(`${x.boxes} wall boxes, ${x.junctions} junction boxes at branches`, `底盒 ${x.boxes} 个，分支接线盒 ${x.junctions} 个`, `底盒 ${x.boxes} 個，分支接線盒 ${x.junctions} 個`, `壁ボックス ${x.boxes} 個、分岐ジョイントボックス ${x.junctions} 個`),
    tr(`Estimated demand ${x.demandA} A = sum of circuit design currents × ${SIMULTANEITY}`, `估算总需求 ${x.demandA} A = 各回路设计电流之和 × ${SIMULTANEITY}`, `估算總需求 ${x.demandA} A = 各迴路設計電流之和 × ${SIMULTANEITY}`, `推定需要電流 ${x.demandA} A = 各回路の設計電流の合計 × ${SIMULTANEITY}`),
  ];
  return <ul className="elec-totals small">{lines.map((l, i) => <li key={i}>{l[lang]}</li>)}</ul>;
}

function CircuitDetail({ c, voltage, lang, points, crossingCount, roomName, len }: {
  c: Circuit;
  voltage: number;
  lang: Lang;
  points: ReturnType<typeof electricalPlan>["points"];
  crossingCount: number;
  roomName: (id: string) => string;
  len: (m: number) => string;
}) {
  const summary = tr(
    `Conduit ${c.conduitM} m · Wall chase ${c.chaseM} m · ${c.breakerA} A / ${c.cableMm2} mm² · Elbows ${c.elbowCount} · Foil bridges ${crossingCount}`,
    `管线 ${c.conduitM} m · 墙面开槽 ${c.chaseM} m · 规格 ${c.breakerA} A / ${c.cableMm2} mm² · 弯头 ${c.elbowCount} · 过桥弯/锡箔屏蔽 ${crossingCount} 处`,
    `管線 ${c.conduitM} m · 牆面開坑 ${c.chaseM} m · 規格 ${c.breakerA} A / ${c.cableMm2} mm² · 彎頭 ${c.elbowCount} · 過橋彎 ${crossingCount} 處`,
    `配管 ${c.conduitM} m・壁溝 ${c.chaseM} m・${c.breakerA} A / ${c.cableMm2} mm²・エルボ ${c.elbowCount}・箔ブリッジ ${crossingCount}`,
  );
  const sizing = tr(
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A breaker (≥ 1.25 × I and the minimum for ${CLASS_LABEL[c.cls].en.toLowerCase()}) → ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A 断路器（≥ 1.25 × I，且不低于${CLASS_LABEL[c.cls]["zh-Hans"]}回路下限）→ ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A 斷路器（≥ 1.25 × I，而且唔低過${CLASS_LABEL[c.cls]["zh-Hant"]}迴路下限）→ ${c.baseCableMm2} mm²`,
    `I = ${c.loadW} W × ${c.diversity} ÷ ${voltage} V = ${c.designA} A → ${c.breakerA} A ブレーカー（1.25 × I 以上かつ${CLASS_LABEL[c.cls].ja}回路の下限以上）→ ${c.baseCableMm2} mm²`,
  );
  const drop = tr(
    `Voltage drop = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V (${c.dropPct}%, limit ${DROP_LIMIT * 100}%)`,
    `电压降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%，上限 ${DROP_LIMIT * 100}%）`,
    `電壓降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%，上限 ${DROP_LIMIT * 100}%）`,
    `電圧降 = 2 × ${c.farthestM} m × ${c.designA} A × ${COPPER_RHO} ÷ ${c.cableMm2} mm² = ${c.dropV} V（${c.dropPct}%、上限 ${DROP_LIMIT * 100}%）`,
  );
  return (
    <div className="elec-detail">
      <strong>{C.how[lang]} · {c.id}</strong>
      <div className="small">{summary[lang]}</div>
      <code>{sizing[lang]}</code>
      <code>{drop[lang]}</code>
      <ul>
        {points.map((p) => (
          <li key={p.id}>
            <b>{DEVICE_LABEL[p.device][lang]}</b> · {roomName(p.roomId)} · {C.height[lang]} {len(p.h)}{p.loadW ? ` · ${p.loadW} W` : ""}
            <span className="muted"> — {p.reason[lang]}{p.neutral ? ` · ${C.neutral[lang]}` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BriefForm({ fp, lang, settings, market, locked, onSave, open, units }: { fp: Drawing; lang: Lang; settings: ReturnType<typeof electricalPlan>["settings"]; market: string; locked: boolean; onSave: Props["onSave"]; open: boolean; units: Units }) {
  const t = (x: I18n) => x[lang];
  const [draft, setDraft] = useState(settings);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const change = (patch: Partial<typeof draft>) => {
    setDraft({ ...draft, ...patch });
    setStatus(null);
  };
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const num = (value: string) => (value.trim() === "" ? undefined : Number(value));
  const rooms = fp.rooms.filter((r) => r.id !== draft.shelterRoomId && r.kind !== "bathroom" && r.kind !== "balcony");

  async function save() {
    setStatus("saving");
    const body: Record<string, unknown> = {
      smartLevel: draft.smartLevel, protocol: draft.protocol, acType: draft.acType,
      waterHeater: draft.waterHeater, install: draft.install, routingMode: draft.routingMode,
      kitchen: draft.kitchen, laundry: draft.laundry,
      acRooms: draft.acRooms, ceilingH: draft.ceilingH, floorRaiseMm: draft.floorRaiseMm,
      panelWays: draft.panelWays ?? null, mainA: draft.mainA ?? null, shelterRoomId: draft.shelterRoomId ?? null,
    };
    setStatus((await onSave(body)) ? "saved" : "failed");
  }

  return (
    <details className="soft-card elec-card" open={open}>
      <summary className="serif">{t(C.brief)}</summary>
      <div className="elec-form">
        <label>{t(C.smartLevel)}
          <select value={draft.smartLevel} disabled={locked} onChange={(e) => change({ smartLevel: e.target.value as ElectricSettings["smartLevel"] })}>
            {SMART_LEVELS.map((v) => <option key={v} value={v}>{t(LEVEL_LABEL[v])}</option>)}
          </select>
        </label>
        {draft.smartLevel === "wireless" && (
          <label>{t(C.protocol)}
            <select value={draft.protocol} disabled={locked} onChange={(e) => change({ protocol: e.target.value as NonNullable<ElectricSettings["protocol"]> })}>
              {SMART_PROTOCOLS.map((v) => <option key={v} value={v}>{v.toUpperCase()}</option>)}
            </select>
          </label>
        )}
        <label>{t(C.acType)}
          <select value={draft.acType} disabled={locked} onChange={(e) => change({ acType: e.target.value as NonNullable<ElectricSettings["acType"]> })}>
            {AC_TYPES.map((v) => <option key={v} value={v}>{t(AC_TYPE_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(C.waterHeater)}
          <select value={draft.waterHeater} disabled={locked} onChange={(e) => change({ waterHeater: e.target.value as ElectricSettings["waterHeater"] })}>
            {WATER_HEATERS.map((v) => <option key={v} value={v}>{t(HEATER_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(C.install)}
          <select value={draft.install} disabled={locked} onChange={(e) => change({ install: e.target.value as ElectricSettings["install"] })}>
            {INSTALL_METHODS.map((v) => <option key={v} value={v}>{t(INSTALL_LABEL[v])}</option>)}
          </select>
        </label>
        <label>{t(units === "imperial" ? C.ceilingHFt : C.ceilingH)}
          {units === "imperial"
            ? <input type="number" min={7.2} max={13.1} step={0.1} defaultValue={bigInputOf(draft.ceilingH ?? 2.6, units)} disabled={locked} onChange={(e) => change({ ceilingH: Math.round(metresFromBig(num(e.target.value) ?? 8.5, units) * 100) / 100 })} />
            : <input type="number" min={2.2} max={4} step={0.05} value={draft.ceilingH} disabled={locked} onChange={(e) => change({ ceilingH: num(e.target.value) ?? 2.6 })} />}
        </label>
        <label>{t(C.floorRaise)}
          <input type="number" min={20} max={250} step={5} value={draft.floorRaiseMm} disabled={locked} onChange={(e) => change({ floorRaiseMm: num(e.target.value) ?? 80 })} />
        </label>
        <label>{t(C.panelWays)}
          <input type="number" min={1} max={60} step={1} placeholder={t(C.optional)} value={draft.panelWays ?? ""} disabled={locked} onChange={(e) => change({ panelWays: num(e.target.value) })} />
        </label>
        <label>{t(C.mainA)}
          <input type="number" min={10} max={200} step={1} placeholder={t(C.optional)} value={draft.mainA ?? ""} disabled={locked} onChange={(e) => change({ mainA: num(e.target.value) })} />
        </label>
        {market.toUpperCase() === "SG" && (
          <label>{t(C.shelter)}
            <select value={draft.shelterRoomId ?? ""} disabled={locked} onChange={(e) => {
              const id = e.target.value || undefined;
              change({ shelterRoomId: id, acRooms: draft.acRooms.filter((r) => r !== id) });
            }}>
              <option value="">{t(C.noShelter)}</option>
              {fp.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}
            </select>
          </label>
        )}
      </div>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.kitchen)}</legend>
        {KITCHEN_APPLIANCES.map((v) => <label key={v}><input type="checkbox" checked={draft.kitchen.includes(v)} onChange={() => change({ kitchen: toggle(draft.kitchen, v) })} />{t(KITCHEN_LABEL[v])}</label>)}
      </fieldset>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.laundry)}</legend>
        {LAUNDRY_APPLIANCES.map((v) => <label key={v}><input type="checkbox" checked={draft.laundry.includes(v)} onChange={() => change({ laundry: toggle(draft.laundry, v) })} />{t(LAUNDRY_LABEL[v])}</label>)}
      </fieldset>
      <fieldset className="elec-checks" disabled={locked}>
        <legend>{t(C.acRooms)}</legend>
        {rooms.map((r) => <label key={r.id}><input type="checkbox" checked={draft.acRooms.includes(r.id)} onChange={() => change({ acRooms: toggle(draft.acRooms, r.id) })} />{r.name[lang]}</label>)}
      </fieldset>
      <div className="plan-toolbar">
        <button type="button" className="btn-pill primary small" disabled={locked || status === "saving"} onClick={() => void save()}>{t(C.save)}</button>
        {status === "saved" && <span role="status" className="muted small">{t(C.saved)}</span>}
        {status === "failed" && <span role="status" className="small" style={{ color: "var(--risk)" }}>{t(C.failed)}</span>}
      </div>
    </details>
  );
}
