// Deterministic Hard-Decor Construction Gantt Engine + 7-Phase Site Inspection Aggregator + Demo State Builder.
// Browser-safe pure TypeScript. Activates phasedRenovationChecklists() from checklists.ts directly.

import {
  phasedRenovationChecklists,
  RENO_PHASES,
  type PhasedChecklist,
  type RenoPhase,
} from "./checklists";
import { tr } from "./electric/labels";
import {
  STAGE_TO_3D_VIEW_LINK,
  STAGE_TO_HOUSE_PHASE,
  type HouseStage,
} from "./renovationStages";
import { validDate } from "./timeline";
import type { Design, Floorplan, I18n, Lang } from "./types";
import {
  CONSTRUCTION_STAGE_IDS,
  EXPENSE_CATEGORIES,
  INSPECTION_CHECK_STATUSES,
  MATERIAL_CATEGORIES,
  PAYMENT_KINDS,
  PROCUREMENT_STATUSES,
  STAGE_STATUSES,
  type ConstructionCommandState,
  type ConstructionScheduleSettings,
  type ConstructionStageId,
  type ExpenseCategory,
  type ExpenseEntry,
  type InspectionCheckStatus,
  type MaterialCategory,
  type MaterialCompareItem,
  type MaterialVendorOption,
  type PaymentKind,
  type ProcurementStatus,
  type SiteInspectionPhoto,
  type Stage3DLinkAction,
  type StageScheduleOverride,
  type StageStatus,
} from "./constructionTypes";

export * from "./constructionTypes";

const DAY_MS = 86_400_000;

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const ts = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Date(ts + Math.round(deltaDays) * DAY_MS).toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / DAY_MS);
}

export function defaultStartDateIso(moveIn?: string, todayIso?: string): string {
  const base = todayIso && validDate(todayIso) ? todayIso : new Date().toISOString().slice(0, 10);
  if (moveIn && validDate(moveIn)) {
    const inferred = addDaysIso(moveIn, -95);
    if (diffDaysIso(base, inferred) >= -30) return inferred;
  }
  return base;
}

export const STAGE_STATUS_LABELS: Record<StageStatus, I18n> = {
  not_started: tr("Not Started", "未开始", "未開始", "未着手"),
  in_progress: tr("In Progress", "进行中", "進行中", "施工中"),
  pending_inspection: tr("Awaiting QC", "待验收", "待驗收", "検査待ち"),
  passed: tr("Passed", "已通过", "已通過", "合格"),
};

export const CHECK_STATUS_LABELS: Record<InspectionCheckStatus, I18n> = {
  pending: tr("Pending", "待检", "待檢", "未確認"),
  passed: tr("Pass", "通过", "通過", "合格"),
  needs_fix: tr("Fix Needed", "需整改", "需整改", "要是正"),
  na: tr("N/A", "不适用", "不適用", "対象外"),
};

export function nextStageStatus(cur: StageStatus): StageStatus {
  const idx = STAGE_STATUSES.indexOf(cur);
  return STAGE_STATUSES[(idx + 1) % STAGE_STATUSES.length];
}

export type StageProcurementReminder = {
  id: string;
  stageId: ConstructionStageId;
  leadDays: number;
  deadlineDate: string;
  severity: "urgent" | "warn" | "ok";
  text: I18n;
  linkedCategory?: MaterialCategory;
  satisfied: boolean;
};

export type ComputedGanttStage = {
  id: ConstructionStageId;
  order: number;
  housePhase: HouseStage;
  name: I18n;
  shortName: I18n;
  summary: I18n;
  skipped: boolean;
  defaultDurationDays: number;
  durationDays: number;
  startDayOffset: number;
  endDayOffset: number;
  startDate: string;
  endDate: string;
  status: StageStatus;
  note?: string;
  linkedInspectionPhase?: RenoPhase;
  view3d: Stage3DLinkAction;
  reminders: StageProcurementReminder[];
};

export type ConstructionGanttPlan = {
  startDate: string;
  endDate: string;
  totalDays: number;
  areaM2: number;
  includeDemolition: boolean;
  includeFloorHeating: boolean;
  includeBalconyEnclosure: boolean;
  stages: ComputedGanttStage[];
  completedCount: number;
  activeCount: number;
  pendingInspectionCount: number;
  progressPct: number;
  urgentReminders: StageProcurementReminder[];
};

type StageTemplate = {
  id: ConstructionStageId;
  name: I18n;
  shortName: I18n;
  summary: I18n;
  linkedInspectionPhase?: RenoPhase;
  view3d: Omit<Stage3DLinkAction, "stageId">;
  estimateDays: (ctx: {
    areaM2: number;
    includeDemolition: boolean;
    includeFloorHeating: boolean;
    includeBalconyEnclosure: boolean;
  }) => number;
  reminders: {
    id: string;
    leadDays: number;
    linkedCategory?: MaterialCategory;
    text: I18n;
  }[];
};

export const STAGE_TEMPLATES: readonly StageTemplate[] = [
  {
    id: "prep_protection",
    name: tr(
      "1. Kickoff, Property Filing & Site Protection",
      "1. 开工筹备 & 物业报备 & 成品保护",
      "1. 開工籌備 & 物業報備 & 成品保護",
      "1. 着工準備・管理届出・養生",
    ),
    shortName: tr("Kickoff & Prep", "开工保护", "開工保護", "着工養生"),
    summary: tr(
      "Property permit filing, door/lift protection, floor-drain caps, baseline hollowness check.",
      "办理物业装修许可、入户门与电梯保护、封堵下水口、验原墙空鼓与门窗。",
      "辦理物業裝修許可、大門與電梯保護、封堵去水口、檢驗原牆空鼓。",
      "管理組合届出、玄関・共用部養生、排水口キャップ、既存下地確認。",
    ),
    linkedInspectionPhase: "demolition",
    view3d: {
      kind: "overview",
      houseStage: "bare",
      label: tr("Whole-Home Site Protection View", "全屋开工保护视角", "全屋開工保護視角", "全室養生ビュー"),
      xray: false,
      cutaway: true,
      accentColor: "#2563EB",
    },
    estimateDays: () => 3,
    reminders: [
      {
        id: "rem_demo_cabinet_door",
        leadDays: 3,
        linkedCategory: "cabinets",
        text: tr(
          "Confirm initial kitchen cabinet layout & entrance security door before demolition.",
          "拆改前须确认橱柜初测方案与防盗门尺寸",
          "拆改前須確認廚櫃初測方案與防盜門尺寸",
          "解体前にキッチン初回採寸と玄関ドア寸法を確定",
        ),
      },
    ],
  },
  {
    id: "demolition_masonry",
    name: tr(
      "2. Wall Demolition & New Masonry",
      "2. 主体拆改 & 新砌墙",
      "2. 主體拆改 & 新砌牆",
      "2. 解体・間仕切り造作",
    ),
    shortName: tr("Demolition", "拆改砌墙", "拆改砌牆", "解体造作"),
    summary: tr(
      "Non-load-bearing wall removal, new partition masonry with rebar ties, debris haul-away.",
      "严禁动承重墙与阳台配重墙；新砌墙植筋挂网、门洞过梁与建渣清运。",
      "嚴禁動承重牆與陽台配重牆；新砌牆植筋掛網、門洞過樑與泥頭清運。",
      "非耐力壁解体・新規間仕切り・鉄筋アンカー・廃材搬出。",
    ),
    linkedInspectionPhase: "demolition",
    view3d: {
      kind: "renovation",
      houseStage: "bare",
      label: tr("3D Red/Blue Demolition & Masonry Layer", "3D 红蓝拆改砌墙图层", "3D 紅藍拆改砌牆圖層", "3D 解体・新設壁レイヤー"),
      xray: false,
      cutaway: true,
      accentColor: "#DC2626",
    },
    estimateDays: ({ areaM2, includeDemolition }) =>
      includeDemolition ? Math.max(4, Math.min(10, Math.round(4 + areaM2 / 60))) : 0,
    reminders: [
      {
        id: "rem_window_order_early",
        leadDays: 15,
        linkedCategory: "windows",
        text: tr(
          "Measure & order thermal-break windows 15–30 days ahead (factory lead time).",
          "封窗需提前 15–30 天测量下单，防止延误瓦工贴砖",
          "封窗需提前 15–30 天測量下單，防止延誤瓦工貼磚",
          "断熱サッシは工場納期のため15〜30日前に採寸発注",
        ),
      },
    ],
  },
  {
    id: "windows_hvac_order",
    name: tr(
      "3. Window Measurement & HVAC / Fresh-Air Rough-In",
      "3. 封窗测量下单 & 中央空调/新风定位交底",
      "3. 封窗測量下單 & 中央空調/新風定位交底",
      "3. サッシ採寸発注・空調/換気先行打合せ",
    ),
    shortName: tr("Windows & HVAC", "封窗暖通", "封窗暖通", "窓・空調"),
    summary: tr(
      "Lock balcony/window drawings, confirm AC indoor unit & fresh-air duct height before MEP.",
      "确认封窗分格与开启扇，空调/新风定位挂机，确定吊顶下吊高度与检修口。",
      "確認封窗分格與開啟扇，空調/新風定位掛機，確定假天花高度。",
      "サッシ仕様確定・天井カセット空調/換気ダクト位置と点検口確認。",
    ),
    view3d: {
      kind: "openings",
      houseStage: "hard",
      label: tr("3D Balcony & Window Openings Focus", "3D 封窗门窗洞口聚焦", "3D 封窗門窗洞口聚焦", "3D サッシ・開口部フォーカス"),
      xray: false,
      cutaway: false,
      roomKinds: ["balcony", "living"],
      accentColor: "#0284C7",
    },
    estimateDays: ({ includeBalconyEnclosure }) => (includeBalconyEnclosure ? 4 : 3),
    reminders: [
      {
        id: "rem_hvac_confirm",
        leadDays: 15,
        linkedCategory: "windows",
        text: tr(
          "Order custom balcony windows 15–30 days before installation; verify elevator glass clearance.",
          "开工后尽早落实封窗下单（工期 15–30 天）并核对电梯玻璃进场尺寸",
          "開工後盡早落實封窗下單（工期 15–30 天）並核對電梯玻璃尺寸",
          "サッシ製作（15〜30日）を早期発注し搬入経路を確認",
        ),
      },
    ],
  },
  {
    id: "mep_rough_in",
    name: tr(
      "4. MEP Rough-In & 0.8 MPa Pressure Acceptance",
      "4. 水电开槽布线 & 0.8MPa 打压验收",
      "4. 水電開槽佈線 & 0.8MPa 打壓驗收",
      "4. 電気・給排水配管・0.8MPa水圧検査",
    ),
    shortName: tr("MEP Rough-In", "水电开槽", "水電開槽", "電気給排水"),
    summary: tr(
      "Electrical chasing, dedicated circuits, PPR water lines, 0.8 MPa 30-min pressure test & photo archive.",
      "强弱电分管间距 ≥300mm、水走顶电走地、冷热水 0.8MPa 打压 30 分钟并全景拍照留底。",
      "強弱電分管間距 ≥300mm、冷熱水 0.8MPa 打壓 30 分鐘並全景拍照留底。",
      "強弱電分離配管・専用回路・0.8MPa耐圧試験・隠蔽前写真記録。",
    ),
    linkedInspectionPhase: "mep_rough_in",
    view3d: {
      kind: "mep_xray",
      houseStage: "bare",
      label: tr("3D X-Ray MEP Conduit & Piping Layer", "3D 水电透视图层", "3D 水電透視圖層", "3D 設備配管透視レイヤー"),
      xray: true,
      cutaway: false,
      mepSystems: { power: true, data: true, cold: true, hot: true, drain: true, heating: true, hvac: true },
      accentColor: "#7C3AED",
    },
    estimateDays: ({ areaM2 }) => Math.max(6, Math.min(14, Math.round(6 + areaM2 / 40))),
    reminders: [
      {
        id: "rem_tiles_before_tiling",
        leadDays: 10,
        linkedCategory: "tiles",
        text: tr(
          "Order all floor/wall tiles at least 10 days before tiling (incl. cutting & delivery).",
          "瓦工前 10 天须完成瓷砖/加工砖下单与排产",
          "瓦工前 10 天須完成瓷磚/加工磚下單與排產",
          "タイル施工の10日前までにタイル材・加工品を発注",
        ),
      },
    ],
  },
  {
    id: "heating_waterproof",
    name: tr(
      "5. Underfloor Heating & 48h Waterproof Flood Test",
      "5. 地暖铺设 & 卫生间防水 48h 闭水试验",
      "5. 地暖鋪設 & 浴室防水 48h 閉水試驗",
      "5. 床暖房・浴室防水48時間湛水試験",
    ),
    shortName: tr("Waterproof/UFH", "地暖防水", "地暖防水", "床暖・防水"),
    summary: tr(
      "UFH loop laying & 0.6 MPa screed curing (if enabled) + wet-zone 1.8m waterproofing & 48h flood test.",
      "地暖铺设带压回填（如配置）；厨卫两遍十字防水（淋浴墙 ≥1.8m）并闭水 48 小时验楼下无渗漏。",
      "地暖鋪設帶壓回填；廚衛兩遍防水（淋浴牆 ≥1.8m）並閉水 48 小時驗無滲漏。",
      "床暖房敷設・水回り2回塗り防水（1.8m立上げ）・48時間湛水試験。",
    ),
    linkedInspectionPhase: "waterproofing",
    view3d: {
      kind: "waterproof_heating",
      houseStage: "bare",
      label: tr("3D Wet-Zone Plumbing & Heating X-Ray", "3D 涉水与地暖透视聚焦", "3D 涉水與地暖透視聚焦", "3D 水回り・床暖房透視"),
      xray: true,
      cutaway: false,
      mepSystems: { power: false, data: false, cold: true, hot: true, drain: true, heating: true, hvac: false },
      roomKinds: ["bathroom", "kitchen"],
      accentColor: "#0EA5E9",
    },
    estimateDays: ({ includeFloorHeating }) => (includeFloorHeating ? 8 : 5),
    reminders: [
      {
        id: "rem_drain_threshold",
        leadDays: 5,
        linkedCategory: "sanitary",
        text: tr(
          "Prepare hidden floor drains, threshold stones & window sills before tiling starts.",
          "防水闭水期间须备齐防臭地漏、过门石与窗台石进场",
          "防水閉水期間須備齊防臭地漏、過門石與窗台石進場",
          "湛水試験中に防臭排水口・見切り石・窓台石を手配完了",
        ),
      },
    ],
  },
  {
    id: "tiling_masonry",
    name: tr(
      "6. Masonry, Tiling & Threshold / Drain Acceptance",
      "6. 瓦工贴砖 & 门槛石/地漏验收",
      "6. 瓦工貼磚 & 門檻石/地漏驗收",
      "6. タイル貼り・見切り石・排水口検査",
    ),
    shortName: tr("Tiling", "瓦工贴砖", "瓦工貼磚", "タイル施工"),
    summary: tr(
      "Floor & wet-wall tiling, 45° mitred corners, hollowness tap check (≤5%), 1% shower drain slope.",
      "厨卫墙地砖与全屋地砖铺贴、海棠角收口、空鼓锤逐块验收（地砖零空鼓）与泼水坡度测试。",
      "廚衛牆地磚與全屋地磚鋪貼、海棠角收口、空鼓錘驗收與坡度測試。",
      "床・壁タイル施工、留め加工、打診浮き検査、排水勾配テスト。",
    ),
    linkedInspectionPhase: "tiling",
    view3d: {
      kind: "tiling",
      houseStage: "hard",
      label: tr("3D Tiling Layout & Wet-Zone Highlight", "3D 瓦工铺贴效果高亮", "3D 瓦工鋪貼效果高亮", "3D タイル仕上げハイライト"),
      xray: false,
      cutaway: false,
      roomKinds: ["living", "bathroom", "kitchen"],
      accentColor: "#10B981",
    },
    estimateDays: ({ areaM2 }) => Math.max(9, Math.min(20, Math.round(8 + areaM2 / 22))),
    reminders: [
      {
        id: "rem_cabinet_second_measure",
        leadDays: 3,
        linkedCategory: "cabinets",
        text: tr(
          "Book kitchen & wardrobe final laser measurement right after tiling finishes (25–35d production).",
          "贴砖完工当天预约全屋定制与橱柜复尺下单（生产需 25–35 天）",
          "貼磚完工當天預約全屋定制與廚櫃複尺下單（生產需 25–35 天）",
          "タイル完了直後に造作収納・キッチンの本採寸と製作発注（納期25〜35日）",
        ),
      },
    ],
  },
  {
    id: "carpentry_cabinet_measure",
    name: tr(
      "7. Suspended Ceilings & Custom Cabinet Final Measure",
      "7. 木工吊顶 & 定制柜初复尺下单",
      "7. 木工假天花 & 定制櫃初複尺下單",
      "7. 天井造作・オーダー家具本採寸発注",
    ),
    shortName: tr("Carpentry", "木工吊顶", "木工假天花", "木工事"),
    summary: tr(
      "Light-steel framing, L-cut anti-crack ceiling corners, curtain pelmets, final cabinet production sign-off.",
      "轻钢龙骨吊顶、整板 L 型转角防开裂、窗帘盒与灯槽预埋，同步落地定制柜与木门复尺下单。",
      "輕鋼龍骨假天花、整板 L 型轉角防裂、窗簾盒預埋，同步落實定制櫃複尺下單。",
      "軽鉄天井下地・L字クラック防止施工・カーテンボックス・造作収納本発注。",
    ),
    linkedInspectionPhase: "carpentry",
    view3d: {
      kind: "ceiling",
      houseStage: "hard",
      label: tr("3D Ceiling Framing & Feature Wall View", "3D 木工吊顶与造型视角", "3D 木工假天花與造型視角", "3D 天井・造作壁ビュー"),
      xray: false,
      cutaway: false,
      roomKinds: ["living"],
      accentColor: "#F59E0B",
    },
    estimateDays: ({ areaM2 }) => Math.max(7, Math.min(16, Math.round(7 + areaM2 / 30))),
    reminders: [
      {
        id: "rem_doors_flooring_order",
        leadDays: 7,
        linkedCategory: "wooden_doors",
        text: tr(
          "Confirm wooden interior doors & flooring delivery schedule before painting starts.",
          "油漆前 7 天确认室内木门、踢脚线与木地板排产档期",
          "油漆前 7 天確認室內木門、腳線與木地板排產檔期",
          "塗装7日前までに室内ドア・巾木・フローリングの納期確定",
        ),
      },
    ],
  },
  {
    id: "painting_putty",
    name: tr(
      "8. Skim-Coat Putty & Latex Painting",
      "8. 油漆腻子找平 & 乳胶漆涂刷",
      "8. 油漆膩子找平 & 乳膠漆塗刷",
      "8. パテ下地処理・塗装仕上げ",
    ),
    shortName: tr("Painting", "油漆腻子", "油漆膩子", "塗装仕上"),
    summary: tr(
      "Mesh crack prevention, 2 skim coats, raking-light flatness check (≤3mm/2m), 1 primer + 2 topcoats.",
      "吊顶防裂网格布、两遍耐水腻子强光手电打磨找平（≤3mm/2m），一底两面滚涂乳胶漆。",
      "吊頂防裂網格布、兩遍耐水膩子側光找平（≤3mm/2m），一底兩面滾塗乳膠漆。",
      "クラック防止メッシュ・パテ2回・斜光平坦検査・シーラー＋上塗り2回。",
    ),
    linkedInspectionPhase: "painting",
    view3d: {
      kind: "walls_finish",
      houseStage: "hard",
      label: tr("3D Wall Finishes & Grazing-Light View", "3D 墙面饰面与漆面视角", "3D 牆面飾面與漆面視角", "3D 壁仕上げビュー"),
      xray: false,
      cutaway: false,
      roomKinds: ["living", "bedroom"],
      accentColor: "#EC4899",
    },
    estimateDays: ({ areaM2 }) => Math.max(9, Math.min(18, Math.round(9 + areaM2 / 30))),
    reminders: [
      {
        id: "rem_paint_color_confirm",
        leadDays: 5,
        linkedCategory: "paint_putty",
        text: tr(
          "Confirm tinted latex paint colour cards & order switches/lights before topcoat.",
          "刷漆前 5 天核对调色色卡，并备齐开关面板、筒射灯与卫浴洁具",
          "刷漆前 5 天核對調色色卡，並備齊開關面板、筒射燈與衛浴潔具",
          "塗装5日前までに色見本確定・スイッチ/照明/衛生機器を手配",
        ),
      },
    ],
  },
  {
    id: "install_grout",
    name: tr(
      "9. Cabinets, Doors, Sanitary, Lighting & Epoxy Grout",
      "9. 主材/定制柜/木门/洁具/灯具安装 & 美缝",
      "9. 主材/定制櫃/木門/潔具/燈具安裝 & 美縫",
      "9. 造作家具・建具・衛生機器・照明設置・目地",
    ),
    shortName: tr("Installation", "主材安装", "主材安裝", "設備取付"),
    summary: tr(
      "Epoxy grout → flooring → custom cabinets → interior doors → switches/lights → sanitary ware.",
      "按顺序施工：美缝 → 木地板 → 全屋定制柜 → 木门 → 开关灯具 → 卫浴洁具 → 补漆收口。",
      "按順序施工：美縫 → 木地板 → 全屋定制櫃 → 木門 → 開關燈具 → 衛浴潔具。",
      "目地施工→床材→造作収納→室内建具→照明スイッチ→衛生機器→補修。",
    ),
    linkedInspectionPhase: "carpentry",
    view3d: {
      kind: "cabinets",
      houseStage: "hard",
      label: tr("3D Custom Cabinets & Fixtures Showcase", "3D 全屋定制柜与安装高亮", "3D 全屋定制櫃與安裝高亮", "3D 造作収納ハイライト"),
      xray: false,
      cutaway: false,
      openCabinetDoors: true,
      accentColor: "#D97706",
    },
    estimateDays: ({ areaM2 }) => Math.max(10, Math.min(18, Math.round(10 + areaM2 / 45))),
    reminders: [
      {
        id: "rem_appliances_delivery",
        leadDays: 7,
        linkedCategory: "appliances",
        text: tr(
          "Schedule built-in kitchen appliances & smart-lock delivery to match cabinet installation.",
          "安装前 7 天确认烟灶/洗碗机/嵌入式冰箱与智能门锁送货档期",
          "安裝前 7 天確認煙灶/洗碗機/嵌入式雪櫃與智能門鎖送貨檔期",
          "設置7日前までにビルトイン家電とスマートロック配送日を調整",
        ),
      },
    ],
  },
  {
    id: "cleaning_handover",
    name: tr(
      "10. Deep Cleaning, Final Acceptance & Ventilation",
      "10. 拓荒保洁 & 竣工验收 & 散味通风",
      "10. 拓荒保潔 & 竣工驗收 & 散味通風",
      "10. ハウスクリーニング・竣工検査・換気",
    ),
    shortName: tr("Handover", "竣工散味", "竣工散味", "竣工引渡"),
    summary: tr(
      "Post-reno deep cleaning, full socket/RCD & plumbing live test, GB 50325 air check & 15–30d ventilation.",
      "全屋拓荒保洁、插座相位与漏保跳闸测试、留存保修卡，持续开窗通风散味 15–30 天达标入住。",
      "全屋拓荒保潔、插座相位與漏保跳閘測試、留存保修卡，通風散味 15–30 天達標入住。",
      "美装・全回路/給排水通水検査・保証書受領・15〜30日換気後入居。",
    ),
    linkedInspectionPhase: "handover",
    view3d: {
      kind: "handover",
      houseStage: "hard",
      label: tr("3D Hard-Finish Handover Overview", "3D 硬装竣工全景验收", "3D 硬裝竣工全景驗收", "3D 内装竣工全体ビュー"),
      xray: false,
      cutaway: false,
      accentColor: "#059669",
    },
    estimateDays: () => 18,
    reminders: [],
  },
  {
    id: "soft_decor_install",
    name: tr(
      "11. Soft Decor, Curtains, Rugs & Accent Lighting",
      "11. 软装布艺与灯饰进场",
      "11. 軟裝布藝與燈飾進場",
      "11. ソフト装飾・カーテン・照明搬入",
    ),
    shortName: tr("Soft Decor", "软装进场", "軟裝進場", "ソフト装飾"),
    summary: tr(
      "Install curtain tracks/drapery, framed wall art, rugs, indoor plants, floor/table lamps & mirrors.",
      "安装窗帘轨道布艺、墙面挂画、地毯绿植、装饰落地灯与穿衣镜，核对夜间色温与软装配色。",
      "安裝窗簾路軌布藝、牆面掛畫、地氈綠植、裝飾燈與穿衣鏡，核對夜間色溫配色。",
      "カーテン・アート・ラグ・観葉植物・フロアランプ・姿見を設置し色味と調光を確認。",
    ),
    linkedInspectionPhase: "soft_decor",
    view3d: {
      kind: "soft_decor",
      houseStage: "soft",
      label: tr("3D Soft Decor & Drapery Stage", "3D 软装布艺与挂画阶段", "3D 軟裝布藝與掛畫階段", "3D ソフト装飾ステージ"),
      xray: false,
      cutaway: false,
      accentColor: "#7C3AED",
    },
    estimateDays: () => 5,
    reminders: [
      {
        id: "rem_soft_curtains_order",
        leadDays: 10,
        linkedCategory: "soft_decor",
        text: tr(
          "Measure window pelmets & order custom curtains/rugs 10 days before soft-decor install.",
          "软装进场前 10 天完成窗帘复尺下单与地毯/挂画备货",
          "軟裝進場前 10 天完成窗簾複尺下單與地氈掛畫備貨",
          "ソフト装飾の10日前までにカーテン採寸発注・ラグ手配を完了",
        ),
      },
    ],
  },
  {
    id: "furniture_move_in",
    name: tr(
      "12. Loose Furniture Delivery, Assembly & Final Sign-Off",
      "12. 成品家具送装入场与验收",
      "12. 成品傢俬送裝入場與驗收",
      "12. 家具搬入・組立・最終検収",
    ),
    shortName: tr("Furnishing", "家具入场", "傢俬入場", "家具搬入"),
    summary: tr(
      "Factory-direct furniture delivery, uncut unboxing video, hardware/level check, 220V/3C live test & move-in.",
      "对接佛山工厂/专线物流送装入户、拆箱验货与调平、带电通电测试、清理包材后达标入住。",
      "對接工廠專線送裝入戶、拆箱驗貨調平、通電測試與清運包材，達標入伙。",
      "工場直採家具の搬入・開梱動画記録・水平調整・通電テスト・梱包撤去後に入居。",
    ),
    linkedInspectionPhase: "furnishing",
    view3d: {
      kind: "furnish",
      houseStage: "furnish",
      label: tr("3D Full Move-In Furnished View", "3D 家具入场完整精装全景", "3D 傢俬入場完整精裝全景", "3D 家具搬入・完成ビュー"),
      xray: false,
      cutaway: false,
      accentColor: "#059669",
    },
    estimateDays: () => 5,
    reminders: [],
  },
];

export function buildConstructionGantt(
  design: Pick<Design, "market" | "moveIn" | "electric" | "renovation" | "openings" | "renovationStatus" | "construction">,
  fp?: Pick<Floorplan, "rooms"> | null,
  opts: { asOfDate?: string; stateOverride?: ConstructionCommandState } = {},
): ConstructionGanttPlan {
  const state = opts.stateOverride ?? design.construction;
  const sched = state?.schedule;
  const areaM2 = fp?.rooms?.length
    ? Math.max(20, Math.round(fp.rooms.reduce((s, r) => s + r.area, 0) * 10) / 10)
    : 90;

  const inferredDemo = Boolean(
    design.renovation?.walls?.some((w) => w.kind === "demolish" || w.kind === "build_new") ||
      design.renovationStatus === "resale",
  );
  const inferredHeating = Boolean(design.electric?.heating?.enabled);
  const inferredBalcony = Boolean(
    design.openings?.items?.some((o) => o.kind === "balcony_enclosure" || o.kind === "casement_window") ||
      fp?.rooms?.some((r) => r.kind === "balcony"),
  );

  const includeDemolition = sched?.includeDemolition ?? inferredDemo;
  const includeFloorHeating = sched?.includeFloorHeating ?? inferredHeating;
  const includeBalconyEnclosure = sched?.includeBalconyEnclosure ?? inferredBalcony;

  const todayIso = opts.asOfDate && validDate(opts.asOfDate) ? opts.asOfDate : new Date().toISOString().slice(0, 10);
  const startDate = sched?.startDate && validDate(sched.startDate) ? sched.startDate : defaultStartDateIso(design.moveIn, todayIso);

  const materialItems = state?.materials?.items ?? [];

  let cursorDay = 0;
  const stages: ComputedGanttStage[] = [];
  const urgentReminders: StageProcurementReminder[] = [];

  for (let i = 0; i < STAGE_TEMPLATES.length; i++) {
    const tpl = STAGE_TEMPLATES[i];
    const override = sched?.stages?.[tpl.id];
    const defaultDays = tpl.estimateDays({
      areaM2,
      includeDemolition,
      includeFloorHeating,
      includeBalconyEnclosure,
    });
    const skipped = tpl.id === "demolition_masonry" && !includeDemolition && !(override?.durationDays && override.durationDays > 0);
    const durationDays = skipped
      ? 0
      : Math.max(1, Math.min(60, Math.round(override?.durationDays ?? Math.max(1, defaultDays))));

    const startDayOffset = cursorDay;
    const endDayOffset = skipped ? cursorDay : cursorDay + durationDays;
    const stageStart = addDaysIso(startDate, startDayOffset);
    const stageEnd = addDaysIso(startDate, Math.max(startDayOffset, endDayOffset - (skipped ? 0 : 1)));
    const status: StageStatus = skipped ? "passed" : (override?.status ?? "not_started");

    const reminders: StageProcurementReminder[] = skipped
      ? []
      : tpl.reminders.map((r) => {
          const deadlineDate = addDaysIso(stageStart, -r.leadDays);
          const matchingMaterials = r.linkedCategory
            ? materialItems.filter((m) => m.category === r.linkedCategory)
            : [];
          const satisfied =
            status === "passed" ||
            (matchingMaterials.length > 0 && matchingMaterials.every((m) => m.status !== "comparing"));
          const daysUntilDeadline = diffDaysIso(todayIso, deadlineDate);
          const severity: "urgent" | "warn" | "ok" = satisfied
            ? "ok"
            : daysUntilDeadline <= 3
              ? "urgent"
              : daysUntilDeadline <= 12
                ? "warn"
                : "ok";
          const rem: StageProcurementReminder = {
            id: r.id,
            stageId: tpl.id,
            leadDays: r.leadDays,
            deadlineDate,
            severity,
            text: r.text,
            linkedCategory: r.linkedCategory,
            satisfied,
          };
          if (!satisfied && (severity === "urgent" || severity === "warn")) {
            urgentReminders.push(rem);
          }
          return rem;
        });

    stages.push({
      id: tpl.id,
      order: i + 1,
      housePhase: STAGE_TO_HOUSE_PHASE[tpl.id],
      name: tpl.name,
      shortName: tpl.shortName,
      summary: tpl.summary,
      skipped,
      defaultDurationDays: defaultDays,
      durationDays,
      startDayOffset,
      endDayOffset,
      startDate: stageStart,
      endDate: stageEnd,
      status,
      note: override?.note,
      linkedInspectionPhase: tpl.linkedInspectionPhase,
      view3d: {
        ...tpl.view3d,
        houseStage: tpl.view3d.houseStage ?? STAGE_TO_3D_VIEW_LINK[tpl.id].houseStage,
        stageId: tpl.id,
      },
      reminders,
    });

    cursorDay = endDayOffset;
  }

  const activeStages = stages.filter((s) => !s.skipped);
  const completedCount = activeStages.filter((s) => s.status === "passed").length;
  const activeCount = activeStages.filter((s) => s.status === "in_progress").length;
  const pendingInspectionCount = activeStages.filter((s) => s.status === "pending_inspection").length;
  const progressPct = activeStages.length > 0 ? Math.round((completedCount / activeStages.length) * 100) : 0;

  return {
    startDate,
    endDate: addDaysIso(startDate, Math.max(0, cursorDay - 1)),
    totalDays: cursorDay,
    areaM2,
    includeDemolition,
    includeFloorHeating,
    includeBalconyEnclosure,
    stages,
    completedCount,
    activeCount,
    pendingInspectionCount,
    progressPct,
    urgentReminders,
  };
}

// ---------- 7-Phase Site Inspection Aggregator (wraps checklists.ts) ----------

export type PhaseInspectionProgress = {
  checklist: PhasedChecklist;
  totalItems: number;
  passedCount: number;
  needsFixCount: number;
  naCount: number;
  pendingCount: number;
  pct: number;
  photos: SiteInspectionPhoto[];
  view3d: Stage3DLinkAction;
};

export type SiteInspectionSummary = {
  phases: PhaseInspectionProgress[];
  totalItems: number;
  passedCount: number;
  needsFixCount: number;
  pendingCount: number;
  totalPhotos: number;
  overallPct: number;
  needsFixItems: { phase: RenoPhase; phaseTitle: I18n; itemId: string; text: I18n; note?: string }[];
};

const PHASE_TO_STAGE: Record<RenoPhase, ConstructionStageId> = {
  demolition: "demolition_masonry",
  mep_rough_in: "mep_rough_in",
  waterproofing: "heating_waterproof",
  tiling: "tiling_masonry",
  carpentry: "carpentry_cabinet_measure",
  painting: "painting_putty",
  handover: "cleaning_handover",
  soft_decor: "soft_decor_install",
  furnishing: "furniture_move_in",
};

export function stage3dLinkForPhase(phase: RenoPhase): Stage3DLinkAction {
  const stageId = PHASE_TO_STAGE[phase];
  const tpl = STAGE_TEMPLATES.find((t) => t.id === stageId) ?? STAGE_TEMPLATES[0];
  return {
    ...tpl.view3d,
    houseStage: tpl.view3d.houseStage ?? STAGE_TO_3D_VIEW_LINK[tpl.id].houseStage,
    stageId: tpl.id,
  };
}

export function buildSiteInspectionSummary(
  design: Pick<Design, "market" | "moveIn" | "electric" | "renovationStatus" | "climateZone" | "construction">,
  fp?: Pick<Floorplan, "rooms"> | null,
  stateOverride?: ConstructionCommandState,
): SiteInspectionSummary {
  const checklists = phasedRenovationChecklists(design, fp);
  const state = stateOverride ?? design.construction;
  const checks = state?.inspections?.checks ?? {};
  const photos = state?.inspections?.photos ?? [];

  let totalItems = 0;
  let passedCount = 0;
  let needsFixCount = 0;
  let pendingCount = 0;
  const needsFixItems: SiteInspectionSummary["needsFixItems"] = [];

  const phases: PhaseInspectionProgress[] = checklists.map((checklist) => {
    let pPass = 0;
    let pFix = 0;
    let pNa = 0;
    let pPending = 0;

    for (const item of checklist.items) {
      const rec = checks[item.id];
      const st: InspectionCheckStatus = rec?.status ?? "pending";
      if (st === "passed") pPass += 1;
      else if (st === "needs_fix") {
        pFix += 1;
        needsFixItems.push({
          phase: checklist.phase,
          phaseTitle: checklist.title,
          itemId: item.id,
          text: item.text,
          note: rec?.note,
        });
      } else if (st === "na") pNa += 1;
      else pPending += 1;
    }

    const applicable = Math.max(0, checklist.items.length - pNa);
    const pct = applicable > 0 ? Math.round((pPass / applicable) * 100) : checklist.items.length > 0 ? 100 : 0;

    totalItems += checklist.items.length;
    passedCount += pPass;
    needsFixCount += pFix;
    pendingCount += pPending;

    return {
      checklist,
      totalItems: checklist.items.length,
      passedCount: pPass,
      needsFixCount: pFix,
      naCount: pNa,
      pendingCount: pPending,
      pct,
      photos: photos.filter((ph) => ph.phase === checklist.phase),
      view3d: stage3dLinkForPhase(checklist.phase),
    };
  });

  const applicableTotal = phases.reduce((s, p) => s + Math.max(0, p.totalItems - p.naCount), 0);
  const overallPct = applicableTotal > 0 ? Math.round((passedCount / applicableTotal) * 100) : 0;

  return {
    phases,
    totalItems,
    passedCount,
    needsFixCount,
    pendingCount,
    totalPhotos: photos.length,
    overallPct,
    needsFixItems,
  };
}

// ---------- Printable / Exportable Acceptance Sheet ----------

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function generateInspectionReportHtml(
  design: Pick<Design, "title" | "market" | "moveIn" | "electric" | "renovationStatus" | "climateZone" | "construction">,
  fp: Pick<Floorplan, "rooms" | "name"> | null | undefined,
  lang: Lang = "zh-Hans",
  stateOverride?: ConstructionCommandState,
): string {
  const summary = buildSiteInspectionSummary(design, fp, stateOverride);
  const checks = (stateOverride ?? design.construction)?.inspections?.checks ?? {};
  const titleText =
    lang === "en"
      ? "Phased On-Site Renovation Acceptance Record"
      : lang === "ja"
        ? "段階別・現場施工検査記録表"
        : lang === "zh-Hant"
          ? "工地分階段驗收記錄表"
          : "工地分阶段验收记录表";
  const dateStr = new Date().toISOString().slice(0, 10);

  const sections = summary.phases
    .map((p) => {
      const rows = p.checklist.items
        .map((it) => {
          const rec = checks[it.id];
          const st: InspectionCheckStatus = rec?.status ?? "pending";
          const badge = CHECK_STATUS_LABELS[st][lang];
          const cls = st === "passed" ? "pass" : st === "needs_fix" ? "fix" : "pend";
          return `<tr>
            <td>${it.critical ? "★ " : ""}${escHtml(it.text[lang])}${it.threshold ? `<div class="th">${escHtml(it.threshold)}</div>` : ""}</td>
            <td class="st ${cls}">${escHtml(badge)}</td>
            <td>${escHtml(rec?.note ?? "")}</td>
          </tr>`;
        })
        .join("");
      const photoNote = p.photos.length
        ? `<div class="photos">留底实景照 (${p.photos.length}): ${p.photos.map((ph) => escHtml(ph.caption || ph.id)).join(" / ")}</div>`
        : "";
      return `<section>
        <h2>${escHtml(p.checklist.title[lang])} <span>(${p.passedCount}/${p.totalItems - p.naCount} · ${p.pct}%)</span></h2>
        <table>
          <thead><tr><th>${lang === "en" ? "Acceptance Standard" : "验收标准条目"}</th><th style="width:92px">${lang === "en" ? "Status" : "结论"}</th><th style="width:200px">${lang === "en" ? "Rectification Note" : "整改备注"}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        ${photoNote}
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<title>${escHtml(titleText)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; color: #0f172a; margin: 24px; line-height: 1.5; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .meta { color: #475569; font-size: 12px; margin-bottom: 18px; }
  section { margin-bottom: 18px; page-break-inside: avoid; }
  h2 { font-size: 14px; background: #f1f5f9; padding: 6px 10px; border-left: 3px solid #2563eb; margin: 0 0 8px; }
  h2 span { font-weight: 400; color: #475569; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; font-weight: 600; }
  .th { font-size: 11px; color: #0369a1; margin-top: 2px; }
  .st { font-weight: 600; text-align: center; }
  .pass { color: #047857; background: #ecfdf5; }
  .fix { color: #b91c1c; background: #fef2f2; }
  .pend { color: #64748b; }
  .photos { font-size: 11px; color: #334155; margin-top: 4px; }
  .sign { margin-top: 24px; display: flex; justify-content: space-between; font-size: 12px; color: #334155; border-top: 1px solid #cbd5e1; padding-top: 12px; }
  @media print { body { margin: 10mm; } }
</style>
</head>
<body>
  <h1>${escHtml(titleText)}</h1>
  <div class="meta">${escHtml(design.title || fp?.name?.[lang] || "Kanshan Home")} · ${dateStr} · ${summary.passedCount}/${summary.totalItems} (${summary.overallPct}%) · ${lang === "en" ? "Needs fix" : "需整改"}: ${summary.needsFixCount} · ${lang === "en" ? "Photos" : "留底照"}: ${summary.totalPhotos}</div>
  ${sections}
  <div class="sign">
    <span>${lang === "en" ? "Homeowner Signature" : "业主签字"}：________________</span>
    <span>${lang === "en" ? "Foreman / Supervisor" : "工长/监理签字"}：________________</span>
    <span>${lang === "en" ? "Date" : "验收日期"}：____-__-__</span>
  </div>
</body>
</html>`;
}

// ---------- Safe Photo ID & URL Helpers ----------

export const MAX_SITE_PHOTOS_PER_DESIGN = 40;
export const MAX_SITE_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export function isSafeSitePhotoId(id: string): boolean {
  return /^[a-f0-9]{12,32}$/.test(id);
}

export function sitePhotoUrl(designId: string, photoId: string): string {
  return `/api/designs/${encodeURIComponent(designId)}/site-photos/${encodeURIComponent(photoId)}`;
}

// ---------- Server-side Sanitization & Merging ----------

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, maxLen);
}

function cleanId(v: unknown, fallbackPrefix: string, idx: number): string {
  const s = cleanStr(v, 48).replace(/[^a-zA-Z0-9_-]/g, "");
  return s || `${fallbackPrefix}_${idx + 1}`;
}

function cleanNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function mergeConstructionState(
  prev: ConstructionCommandState | undefined,
  rawPatch: unknown,
): ConstructionCommandState {
  if (!rawPatch || typeof rawPatch !== "object" || Array.isArray(rawPatch)) {
    throw new Error("Invalid construction payload.");
  }
  const p = rawPatch as Record<string, unknown>;
  const next: ConstructionCommandState = prev ? structuredClone(prev) : {};

  if (p.schedule !== undefined) {
    if (p.schedule === null) {
      delete next.schedule;
    } else if (typeof p.schedule === "object" && !Array.isArray(p.schedule)) {
      const s = p.schedule as Record<string, unknown>;
      const startDate =
        typeof s.startDate === "string" && validDate(s.startDate)
          ? s.startDate
          : next.schedule?.startDate ?? new Date().toISOString().slice(0, 10);
      const stages: Partial<Record<ConstructionStageId, StageScheduleOverride>> = {};
      if (s.stages && typeof s.stages === "object" && !Array.isArray(s.stages)) {
        const rawStages = s.stages as Record<string, unknown>;
        for (const id of CONSTRUCTION_STAGE_IDS) {
          const item = rawStages[id];
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const rec = item as Record<string, unknown>;
          const status = STAGE_STATUSES.includes(rec.status as StageStatus)
            ? (rec.status as StageStatus)
            : "not_started";
          const dur =
            rec.durationDays !== undefined
              ? Math.round(cleanNum(rec.durationDays, 1, 60, 5))
              : undefined;
          const note = cleanStr(rec.note, 200) || undefined;
          stages[id] = {
            status,
            ...(dur !== undefined ? { durationDays: dur } : {}),
            ...(note ? { note } : {}),
            updatedAt: typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now(),
          };
        }
      } else if (next.schedule?.stages) {
        Object.assign(stages, next.schedule.stages);
      }
      next.schedule = {
        startDate,
        ...(typeof s.includeDemolition === "boolean"
          ? { includeDemolition: s.includeDemolition }
          : next.schedule?.includeDemolition !== undefined
            ? { includeDemolition: next.schedule.includeDemolition }
            : {}),
        ...(typeof s.includeFloorHeating === "boolean"
          ? { includeFloorHeating: s.includeFloorHeating }
          : next.schedule?.includeFloorHeating !== undefined
            ? { includeFloorHeating: next.schedule.includeFloorHeating }
            : {}),
        ...(typeof s.includeBalconyEnclosure === "boolean"
          ? { includeBalconyEnclosure: s.includeBalconyEnclosure }
          : next.schedule?.includeBalconyEnclosure !== undefined
            ? { includeBalconyEnclosure: next.schedule.includeBalconyEnclosure }
            : {}),
        stages,
      };
    }
  }

  if (p.inspections !== undefined) {
    if (p.inspections === null) {
      delete next.inspections;
    } else if (typeof p.inspections === "object" && !Array.isArray(p.inspections)) {
      const ins = p.inspections as Record<string, unknown>;
      const checks: Record<string, { status: InspectionCheckStatus; note?: string; updatedAt?: number }> = {};
      if (ins.checks && typeof ins.checks === "object" && !Array.isArray(ins.checks)) {
        const entries = Object.entries(ins.checks as Record<string, unknown>).slice(0, 120);
        for (const [k, v] of entries) {
          const cleanKey = cleanStr(k, 64).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!cleanKey || !v || typeof v !== "object" || Array.isArray(v)) continue;
          const rec = v as Record<string, unknown>;
          const status = INSPECTION_CHECK_STATUSES.includes(rec.status as InspectionCheckStatus)
            ? (rec.status as InspectionCheckStatus)
            : "pending";
          const note = cleanStr(rec.note, 280) || undefined;
          checks[cleanKey] = {
            status,
            ...(note ? { note } : {}),
            updatedAt: typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now(),
          };
        }
      } else if (next.inspections?.checks) {
        Object.assign(checks, next.inspections.checks);
      }
      // Photos are managed via dedicated /site-photos upload route, but caption edits on existing photos are allowed here
      const existingPhotos = next.inspections?.photos ?? [];
      let photos = existingPhotos;
      if (Array.isArray(ins.photos)) {
        const byId = new Map(existingPhotos.map((ph) => [ph.id, ph]));
        photos = ins.photos
          .filter((ph): ph is Record<string, unknown> => Boolean(ph && typeof ph === "object" && !Array.isArray(ph)))
          .map((ph) => {
            const id = cleanStr(ph.id, 36);
            const existing = byId.get(id);
            if (!existing) return null;
            return {
              ...existing,
              caption: cleanStr(ph.caption, 180) || existing.caption,
              phase: RENO_PHASES.includes(ph.phase as RenoPhase) ? (ph.phase as RenoPhase) : existing.phase,
            };
          })
          .filter((x): x is SiteInspectionPhoto => x !== null)
          .slice(0, MAX_SITE_PHOTOS_PER_DESIGN);
      }
      next.inspections = { checks, photos };
    }
  }

  if (p.ledger !== undefined) {
    if (p.ledger === null) {
      delete next.ledger;
    } else if (typeof p.ledger === "object" && !Array.isArray(p.ledger)) {
      const l = p.ledger as Record<string, unknown>;
      const budgetOverrides: Partial<Record<ExpenseCategory, number>> = {};
      if (l.budgetOverrides && typeof l.budgetOverrides === "object" && !Array.isArray(l.budgetOverrides)) {
        const rawOv = l.budgetOverrides as Record<string, unknown>;
        for (const cat of EXPENSE_CATEGORIES) {
          if (rawOv[cat] !== undefined && rawOv[cat] !== null && rawOv[cat] !== "") {
            budgetOverrides[cat] = Math.round(cleanNum(rawOv[cat], 0, 100_000_000, 0));
          }
        }
      } else if (next.ledger?.budgetOverrides) {
        Object.assign(budgetOverrides, next.ledger.budgetOverrides);
      }

      const expenses: ExpenseEntry[] = Array.isArray(l.expenses)
        ? l.expenses
            .slice(0, 300)
            .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object" && !Array.isArray(e)))
            .map((e, idx) => {
              const cat = EXPENSE_CATEGORIES.includes(e.category as ExpenseCategory)
                ? (e.category as ExpenseCategory)
                : "misc";
              const kind = PAYMENT_KINDS.includes(e.paymentKind as PaymentKind)
                ? (e.paymentKind as PaymentKind)
                : "progress";
              const date =
                typeof e.date === "string" && validDate(e.date)
                  ? e.date
                  : new Date().toISOString().slice(0, 10);
              return {
                id: cleanId(e.id, "exp", idx),
                category: cat,
                amountLocal: Math.round(cleanNum(e.amountLocal, 0, 100_000_000, 0) * 100) / 100,
                paymentKind: kind,
                vendor: cleanStr(e.vendor, 80) || "施工方/商家",
                date,
                ...(cleanStr(e.note, 200) ? { note: cleanStr(e.note, 200) } : {}),
                createdAt: typeof e.createdAt === "number" && Number.isFinite(e.createdAt) ? e.createdAt : Date.now(),
              };
            })
        : (next.ledger?.expenses ?? []);

      next.ledger = {
        ...(Object.keys(budgetOverrides).length ? { budgetOverrides } : {}),
        expenses,
      };
    }
  }

  if (p.materials !== undefined) {
    if (p.materials === null) {
      delete next.materials;
    } else if (typeof p.materials === "object" && !Array.isArray(p.materials)) {
      const m = p.materials as Record<string, unknown>;
      const items: MaterialCompareItem[] = Array.isArray(m.items)
        ? m.items
            .slice(0, 60)
            .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === "object" && !Array.isArray(it)))
            .map((it, idx) => {
              const cat = MATERIAL_CATEGORIES.includes(it.category as MaterialCategory)
                ? (it.category as MaterialCategory)
                : "other";
              const stageId = CONSTRUCTION_STAGE_IDS.includes(it.linkedStageId as ConstructionStageId)
                ? (it.linkedStageId as ConstructionStageId)
                : "tiling_masonry";
              const status = PROCUREMENT_STATUSES.includes(it.status as ProcurementStatus)
                ? (it.status as ProcurementStatus)
                : "comparing";
              const vendors: MaterialVendorOption[] = Array.isArray(it.vendors)
                ? it.vendors
                    .slice(0, 6)
                    .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v)))
                    .map((v, vi) => ({
                      id: cleanId(v.id, "ven", vi),
                      brandModel: cleanStr(v.brandModel, 80) || `候选 ${vi + 1}`,
                      shop: cleanStr(v.shop, 80) || "门店",
                      unitPriceLocal: Math.round(cleanNum(v.unitPriceLocal, 0, 10_000_000, 0) * 100) / 100,
                      unit: cleanStr(v.unit, 16) || "㎡",
                      qty: Math.round(cleanNum(v.qty, 0.1, 100_000, 1) * 100) / 100,
                      ...(cleanStr(v.prosCons, 160) ? { prosCons: cleanStr(v.prosCons, 160) } : {}),
                    }))
                : [];
              const selId = cleanStr(it.selectedVendorId, 48);
              return {
                id: cleanId(it.id, "mat", idx),
                category: cat,
                name: cleanStr(it.name, 80) || `主材 ${idx + 1}`,
                linkedStageId: stageId,
                leadDaysBeforeStage: Math.round(cleanNum(it.leadDaysBeforeStage, 0, 60, 10)),
                status,
                ...(selId && vendors.some((v) => v.id === selId) ? { selectedVendorId: selId } : {}),
                vendors,
                ...(cleanStr(it.note, 200) ? { note: cleanStr(it.note, 200) } : {}),
              };
            })
        : (next.materials?.items ?? []);
      next.materials = { items };
    }
  }

  return next;
}

// ---------- Rich Read-Only Demo Showcase Seed ----------

const DEMO_MEP_PHOTO_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#334155"/></linearGradient></defs><rect width="420" height="260" fill="url(#g)"/><rect x="24" y="22" width="372" height="196" rx="8" fill="#475569" stroke="#94a3b8" stroke-width="1.5"/><path d="M55 218 L55 72 L360 72" fill="none" stroke="#ef4444" stroke-width="6" stroke-linecap="round"/><path d="M88 218 L88 94 L360 94" fill="none" stroke="#3b82f6" stroke-width="6" stroke-linecap="round"/><path d="M130 218 L130 142 L340 142" fill="none" stroke="#22c55e" stroke-width="5" stroke-dasharray="10 6"/><rect x="170" y="64" width="28" height="38" fill="#e2e8f0" opacity="0.85"/><text x="210" y="188" text-anchor="middle" fill="#f8fafc" font-family="sans-serif" font-size="13" font-weight="700">主卧北墙水电管线留底 · 距地 35cm/120cm</text><text x="210" y="208" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="11">红=强电 · 蓝=弱电(间距≥300mm) · 绿=热水管 0.8MPa 打压合格</text><text x="24" y="244" fill="#94a3b8" font-family="sans-serif" font-size="11">示范屋实景留底样例 · 登录后可上传真实工地照片</text></svg>`,
)}`;

const DEMO_WP_PHOTO_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><rect width="420" height="260" fill="#0f172a"/><rect x="24" y="24" width="372" height="190" rx="8" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1.5"/><rect x="24" y="148" width="372" height="66" fill="#0284c7" opacity="0.45"/><line x1="24" y1="148" x2="396" y2="148" stroke="#7dd3fc" stroke-width="2" stroke-dasharray="6 4"/><text x="210" y="102" text-anchor="middle" fill="#e0f2fe" font-family="sans-serif" font-size="14" font-weight="700">主卫 48h 闭水试验留底 · 蓄水深 25mm</text><text x="210" y="128" text-anchor="middle" fill="#bae6fd" font-family="sans-serif" font-size="11">淋浴墙涂刷高 1.85m · 楼下顶面复检干燥无渗潮</text><text x="24" y="244" fill="#94a3b8" font-family="sans-serif" font-size="11">示范屋实景留底样例 · 支持 JPG/PNG/WebP 自动压缩上传</text></svg>`,
)}`;

export function buildDemoConstructionState(
  design: Pick<Design, "market" | "moveIn">,
  fp?: Pick<Floorplan, "rooms"> | null,
  asOfDate?: string,
): ConstructionCommandState {
  const today = asOfDate && validDate(asOfDate) ? asOfDate : new Date().toISOString().slice(0, 10);
  // Start 14 days ago so stages 1-3 are completed, stage 4 (MEP) is in progress, and tiles are urgent!
  const startDate = addDaysIso(today, -14);
  const scale = design.market.toUpperCase() === "CN" ? 1 : design.market.toUpperCase() === "JP" ? 20 : 0.18;
  const p = (cny: number) => Math.max(10, Math.round(cny * scale));
  const area = fp?.rooms?.length ? Math.round(fp.rooms.reduce((s, r) => s + r.area, 0)) : 95;

  return {
    schedule: {
      startDate,
      includeDemolition: true,
      includeFloorHeating: true,
      includeBalconyEnclosure: true,
      stages: {
        prep_protection: { status: "passed", durationDays: 3, note: "物业已备案，电梯与入户门已贴保护膜" },
        demolition_masonry: { status: "passed", durationDays: 5, note: "阳台非承重垛已拆，新砌墙植筋验收合格" },
        windows_hvac_order: { status: "passed", durationDays: 3, note: "封窗 108 断桥铝已下单，中央空调内机已吊装" },
        mep_rough_in: { status: "in_progress", durationDays: 8, note: "正在穿线封槽，待周六 0.8MPa 打压验收" },
        heating_waterproof: { status: "not_started", durationDays: 7 },
        tiling_masonry: { status: "not_started", durationDays: 12 },
        carpentry_cabinet_measure: { status: "not_started", durationDays: 10 },
        painting_putty: { status: "not_started", durationDays: 12 },
        install_grout: { status: "not_started", durationDays: 12 },
        cleaning_handover: { status: "not_started", durationDays: 18 },
        soft_decor_install: { status: "not_started", durationDays: 5 },
        furniture_move_in: { status: "not_started", durationDays: 5 },
      },
    },
    inspections: {
      checks: {
        demo_loadbearing: { status: "passed", note: "承重剪力墙零改动，物业巡检签字" },
        demo_protect: { status: "passed", note: "入户门与全部下水口已封盖" },
        demo_debris: { status: "passed" },
        mep_pressure: { status: "passed", note: "0.8MPa 保压 35 分钟，压降 0.02MPa 合格" },
        mep_electric_sep: { status: "needs_fix", note: "客厅电视墙强弱电交叉处未包锡箔纸，已要求电工补包" },
        mep_drain_slope: { status: "passed", note: "主卫/客卫倒水顺畅无积水" },
        mep_photos: { status: "passed", note: "已拍全屋水电留底归档" },
      },
      photos: [
        {
          id: "demo00000001a1",
          phase: "mep_rough_in",
          caption: "主卧北墙水电管线留底，日后打孔避让（强弱电间距 320mm）",
          mime: "image/png",
          bytes: 184_200,
          createdAt: Date.now() - 2 * DAY_MS,
          demoPreviewSvg: DEMO_MEP_PHOTO_SVG,
        },
        {
          id: "demo00000002b2",
          phase: "waterproofing",
          caption: "主卫防水 48h 闭水试验参考样张（淋浴墙 1.85m）",
          mime: "image/png",
          bytes: 162_500,
          createdAt: Date.now() - DAY_MS,
          demoPreviewSvg: DEMO_WP_PHOTO_SVG,
        },
      ],
    },
    ledger: {
      expenses: [
        {
          id: "exp_demo_1",
          category: "demolition",
          amountLocal: p(6800),
          paymentKind: "final",
          vendor: "陈工长拆改队",
          date: addDaysIso(today, -10),
          note: "拆墙、建渣清运、新砌轻体砖墙",
          createdAt: Date.now() - 10 * DAY_MS,
        },
        {
          id: "exp_demo_2",
          category: "windows_doors",
          amountLocal: p(14500),
          paymentKind: "deposit",
          vendor: "凤铝系统门窗旗舰店",
          date: addDaysIso(today, -8),
          note: "108 系列断桥铝双层 Low-E 订金 50%",
          createdAt: Date.now() - 8 * DAY_MS,
        },
        {
          id: "exp_demo_3",
          category: "mep",
          amountLocal: p(12800),
          paymentKind: "progress",
          vendor: "陈工长水电班组",
          date: addDaysIso(today, -4),
          note: "伟星 PPR + 远东国标线首期水电款",
          createdAt: Date.now() - 4 * DAY_MS,
        },
        {
          id: "exp_demo_4",
          category: "mep",
          amountLocal: p(4900),
          paymentKind: "change_order",
          vendor: "陈工长水电班组",
          date: addDaysIso(today, -2),
          note: "新增厨房嵌入式蒸烤箱 4mm² 专线 + 阳台补位插座（现场增项）",
          createdAt: Date.now() - 2 * DAY_MS,
        },
      ],
    },
    materials: {
      items: [
        {
          id: "mat_demo_tiles",
          category: "tiles",
          name: "客餐厅 750×1500 柔光砖",
          linkedStageId: "tiling_masonry",
          leadDaysBeforeStage: 10,
          status: "comparing",
          note: "瓦工即将进场，需尽快锁色下单避免误工",
          vendors: [
            {
              id: "v_tile_1",
              brandModel: "佛山原厂柔光砖 FS-7515",
              shop: "佛山瓷砖直发仓",
              unitPriceLocal: p(118),
              unit: "㎡",
              qty: Math.max(45, Math.round(area * 0.65)),
              prosCons: "性价比高、含加工费，运费自理",
            },
            {
              id: "v_tile_2",
              brandModel: "马可波罗素色微水泥",
              shop: "居然之家门店",
              unitPriceLocal: p(168),
              unit: "㎡",
              qty: Math.max(45, Math.round(area * 0.65)),
              prosCons: "包送货上楼与补退货，单价偏高",
            },
          ],
        },
        {
          id: "mat_demo_windows",
          category: "windows",
          name: "阳台断桥铝系统封窗",
          linkedStageId: "windows_hvac_order",
          leadDaysBeforeStage: 15,
          status: "deposit_paid",
          selectedVendorId: "v_win_1",
          vendors: [
            {
              id: "v_win_1",
              brandModel: "108 系列 1.8mm 壁厚 + 好博五金",
              shop: "凤铝系统门窗旗舰店",
              unitPriceLocal: p(780),
              unit: "㎡",
              qty: 16,
              prosCons: "含开启扇 2 扇 + 304 金刚网，写明不加收立柱费",
            },
            {
              id: "v_win_2",
              brandModel: "80 系列基础款",
              shop: "建材城 A 区 18 号",
              unitPriceLocal: p(650),
              unit: "㎡",
              qty: 16,
              prosCons: "单价低但开启扇另收 580/扇、打胶另算",
            },
          ],
        },
        {
          id: "mat_demo_cabinets",
          category: "cabinets",
          name: "全屋 ENF 级定制衣柜 + 橱柜",
          linkedStageId: "carpentry_cabinet_measure",
          leadDaysBeforeStage: 5,
          status: "comparing",
          vendors: [
            {
              id: "v_cab_1",
              brandModel: "佛山直采 ENF 多层实木 + 百隆铰链",
              shop: "看山合作直采厂",
              unitPriceLocal: p(890),
              unit: "㎡",
              qty: 28,
              prosCons: "PUR 封边含五金，复尺后 28 天出货",
            },
            {
              id: "v_cab_2",
              brandModel: "大牌门店颗粒板套餐",
              shop: "红星美凯龙店",
              unitPriceLocal: p(1280),
              unit: "㎡",
              qty: 28,
              prosCons: "售后网点多，见光板与抽屉加价较多",
            },
          ],
        },
      ],
    },
  };
}
