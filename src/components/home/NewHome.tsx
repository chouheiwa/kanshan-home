"use client";

// Item #158: /homes/new 极简「1 步极速建房」流程重构
// - 允许未登录访客先预览选型/预览本地户型图，真正触发识别/建房落盘时暂存草稿至 sessionStorage 并原地弹出场景化知乎登录浮层；
// - 首屏双主路径（上传我家户型图虚线热区 + 常见户型一键创建进 3D），高级设置（名称/朝向/地区/门梯/家庭成员等）智能默认并折叠收纳；
// - 完整保留单层上传一步直达 3D、多层别墅模板与逐层上传（B1/1F/2F/3F）、小区户型库检索与 2B/2C 安全边界。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  clearPendingNewHomeDraft,
  defaultOnboardingConfigForLang,
  readPendingNewHomeDraft,
  savePendingNewHomeDraft,
} from "@/lib/authGrowth";
import { redirectAfterPrivateLogout } from "@/lib/authSync";
import { markPendingBuildAnim } from "@/lib/home/buildAnim";
import { tr } from "@/lib/home/electric/labels";
import {
  ESTATE_FLOORPLANS,
  ESTATE_REGION_LABEL,
  searchEstateFloorplans,
  type EstateFloorplanEntry,
  type EstateRegion,
} from "@/lib/home/estateLibrary";
import {
  VILLA_TEMPLATES,
  defaultStairForFloorplan,
  findVillaTemplate,
  levelLabelForIndex,
  resolveLevelFloorplan,
  type BuildingType,
  type FloorLevel,
  type LevelsSettings,
  type VillaTemplate,
} from "@/lib/home/levels";
import { isDomesticMarket, MARKETS } from "@/lib/home/markets";
import { STARTER_STYLES, type Occupants } from "@/lib/home/starter";
import {
  DEFAULT_ACCESS,
  type ClimateZone,
  type Floorplan,
  type Household,
  type ImportedFloorplan,
  type Lang,
  type RenovationStatus,
  type Units,
} from "@/lib/home/types";
import { defaultUnits, fmtArea, inputOf, inputRange, inputUnit, metresFrom } from "@/lib/home/units";
import { HouseholdFields } from "./Household";
import { Kanshan } from "./Kanshan";
import { NorthArrow } from "./NorthArrow";
import { SegmentedTabs } from "./PanelPrimitives";
import { FloorplanImport } from "./PlanTools";
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, count, toOutline, useLang } from "./ui";

const EL = {
  heroTitle: tr(
    "Build Your 3D Floorplan in 30 Seconds",
    "30 秒建立你的 3D 户型",
    "30 秒建立你的 3D 戶型",
    "30秒であなたの 3D 間取りを作成",
  ),
  heroLead: tr(
    "Upload your own floorplan for auto-3D, or pick a similar layout to start designing immediately.",
    "上传自家户型图自动建 3D，或选一套相似户型马上开装",
    "上傳自家戶型圖自動建 3D，或選一套相似戶型馬上開裝",
    "ご自宅の間取り図をアップロードして自動3D化、または近い間取りを選んで即スタート",
  ),
  path1Badge: tr("Recommended · Step 1", "首选推荐 · 一步直达", "首選推薦 · 一步直達", "おすすめ・最短ルート"),
  path1Title: tr("Upload My Floorplan", "上传我家户型图", "上傳我家戶型圖", "自宅の間取り図をアップロード"),
  path1Sub: tr(
    "Drop JPG / PNG / WebP / PDF / CAD — verify rooms and jump straight into 3D with rising-walls animation.",
    "拖拽或点选 JPG / PNG / WebP / PDF / CAD，识别校对后直接生成 3D 样板间（零二次表单提交）",
    "拖曳或點選 JPG / PNG / WebP / PDF / CAD，識別校對後直接生成 3D 樣板間（零二次表單提交）",
    "JPG / PNG / WebP / PDF / CAD をドロップするだけで自動認識し、そのまま 3D スタジオを起動",
  ),
  path1DropTitle: tr("Click or drag your floorplan image / PDF / CAD here", "点击或将自家户型图拖到这里", "點擊或將自家戶型圖拖到這裡", "クリックまたは間取り図をここにドロップ"),
  path1DropCta: tr("Upload & Build 3D", "选图识别建 3D", "選圖識別建 3D", "図面を選んで3D化"),
  path1ImportedCta: tr("Replace drawing", "重新选图", "重新選圖", "図面を変更"),
  path1FlowPill: tr("Upload → Verify → Instant 3D", "传图 → 校对 → 一步进 3D", "傳圖 → 校對 → 一步進 3D", "送信 → 確認 → 即3D起動"),
  path2Badge: tr("Zero-Upload Fast Start", "极速免传图", "極速免傳圖", "図面なしで即開始"),
  path2Title: tr("Pick a Common Layout & Launch 3D in 1 Click", "挑一套常见户型一键进 3D", "挑一套常見戶型一鍵進 3D", "定番の間取りを選んでワンクリック 3D 起動"),
  catCn: tr("Mainland China", "中国大陆常见户型", "中國大陸常見戶型", "中国本土の定番"),
  catSg: tr("Singapore HDB · Condo", "新加坡组屋·公寓", "新加坡組屋·公寓", "シンガポール HDB"),
  catVilla: tr("Multi-Story Villa", "多层别墅·一户建", "多層別墅·一戶建", "戸建て・ヴィラ"),
  catCommunity: tr("Global & Estates", "热门社区实景", "熱門社區實景", "人気物件・全地域"),
  quickCreateBtn: tr("1-Click 3D →", "一键创建进 3D", "一鍵建立進 3D", "ワンクリック3D作成"),
  creatingBtn: tr("Creating…", "创建中…", "建立中…", "作成中…"),
  primaryCreateBtn: tr("Create & Open 3D Studio", "一键创建进入 3D 工作台", "一鍵建立進入 3D 工作台", "3D スタジオを作成して開く"),
  guestPreviewHint: tr(
    "Free preview · Sign in with Zhihu when you click Create (your selection is auto-saved)",
    "免费预览选型 · 点击创建或识别时原地知乎一键登录，已选方案自动保留",
    "免費預覽選型 · 點擊建立或識別時原地知乎一鍵登入，已選方案自動保留",
    "無料プレビュー対応・作成時に知乎ログイン（選択内容は自動保持）",
  ),
  resumingBanner: tr(
    "Signed in! Restoring your floorplan selection and launching your 3D studio…",
    "已登录！正在为你恢复刚才选好的户型并自动创建 3D 工作台…",
    "已登入！正在為你恢復剛才選好的戶型並自動建立 3D 工作台…",
    "ログイン完了！選択した間取りを復元し、3D スタジオを起動しています…",
  ),
  advancedTitle: tr(
    "More Custom Settings (Optional)",
    "更多自定义设置（选填：名称 / 朝向 / 地区 / 门梯 / 家庭）",
    "更多自訂設定（選填：名稱 / 朝向 / 地區 / 門梯 / 家庭）",
    "詳細カスタマイズ設定（任意：名前・方位・地域・搬入寸法）",
  ),
  advancedHint: tr(
    "Smart defaults are already configured — expand only if you want to fine-tune.",
    "已按所选户型自动配好名称与地区默认值，需要微调时再展开",
    "已按所選戶型自動配好名稱與地區預設值，需要微調時再展開",
    "標準設定が自動適用されています。必要な場合のみ展開してください",
  ),
  defaultHomePrefix: tr("My New Home", "我的新家", "我的新家", "マイホーム"),
  searchPh: tr("Search estate, city, area (e.g. 143, BTO, Tokyo, Loft)…", "搜索小区、城市或面积（如：143、横厅、万科、BTO、Loft）…", "搜尋屋苑、城市或面積（如：143、橫廳、太古城、BTO、Loft）…", "物件・都市・面積で検索（例：143, BTO, 2LDK, Loft）…"),
  allBeds: tr("Any BR", "不限房型", "不限房型", "間取り不問"),
  bedN: tr("BR", "房", "房", "寝室"),
  bed4p: tr("4BR+", "4房+", "4房+", "4寝室+"),
  areaAll: tr("Any area", "不限面积", "不限面積", "面積不問"),
  areaS: tr("< 75 m²", "75㎡ 以下", "75㎡ 以下", "75㎡ 未満"),
  areaM: tr("75–110 m²", "75–110㎡", "75–110㎡", "75〜110㎡"),
  areaL: tr("110–140 m²", "110–140㎡", "110–140㎡", "110〜140㎡"),
  areaXL: tr("140 m²+", "140㎡ 以上", "140㎡ 以上", "140㎡ 以上"),
  matchCount: tr("layouts", "套户型", "套戶型", "件"),
  noMatches: tr("No floorplans matched your filters. Try clearing the search.", "没有找到匹配的户型，试试清空关键词或切换分类。", "沒有找到匹配的戶型，試試清空關鍵字或切換分類。", "一致する間取りがありません。検索条件をリセットしてみてください。"),
  reset: tr("Reset search", "清空搜索", "清空搜尋", "検索をリセット"),
  selected: tr("Selected", "已选用", "已選用", "選択中"),
  btypeLabel: tr("Residence", "住宅形态", "住宅形態", "住まいタイプ"),
  btApartment: tr("Apartment", "平层公寓", "平層公寓", "マンション"),
  btDuplex: tr("Duplex / Loft", "复式跃层", "複式躍層", "メゾネット"),
  btTownhouse: tr("Townhouse", "联排别墅", "聯排別墅", "タウンハウス"),
  btVilla: tr("Detached Villa", "独栋别墅", "獨棟別墅", "一戸建てヴィラ"),
  btIkkodate: tr("Japan Ikkodate", "日本一户建", "日本一戶建", "日本一戸建て"),
  villaGalleryTitle: tr("Multi-Story Villa & Japan Ikkodate Templates", "多层别墅与日本一户建样板", "多層別墅與日本一戶建樣板", "多層ヴィラ・日本一戸建て"),
  villaGalleryHint: tr("1-click loads all storeys, staircases, double-height voids & full furniture.", "一键载入全屋多层户型、楼梯、挑空中庭与全屋家具定制柜。", "一鍵載入全屋多層戶型、樓梯、挑空中庭與全屋傢俬訂造櫃。", "ワンクリックで全階間取り・階段・吹き抜け・家具を一括生成します。"),
  perFloorTitle: tr("Per-Floor Custom Floorplan Upload", "逐层上传自定义户型图", "逐層上傳自訂戶型圖", "階別カスタム間取り図アップロード"),
  perFloorHint: tr("Upload separate drawings (JPG / PNG / WebP / PDF / DXF) for B1, 1F, 2F, 3F and set each ceiling height.", "可为 B1 / 1F / 2F / 3F 分别上传独立平面图（JPG / PNG / WebP / PDF / DXF）并设置每层层高。", "可為 B1 / 1F / 2F / 3F 分別上傳獨立平面圖（JPG / PNG / WebP / PDF / DXF）並設定每層樓高。", "B1・1F・2F・3Fごとに別々の間取り図と天井高を設定できます。"),
  addFloor: tr("+ Add Floor", "+ 新增楼层", "+ 新增樓層", "+ 階を追加"),
  addBasement: tr("+ Add B1", "+ 添加地下室 B1", "+ 添加地庫 B1", "+ 地下 B1 追加"),
  ceilingH: tr("Ceiling height (m)", "本层层高（米）", "本層樓高（米）", "天井高（m）"),
  uploadThisFloor: tr("Upload floorplan for this floor", "上传本层户型图", "上傳本層戶型圖", "この階の間取り図をアップロード"),
  replaceThisFloor: tr("Replace floorplan", "重新上传本层图纸", "重新上傳本層圖紙", "この階の図面を差し替え"),
  uploadActionPill: tr("Upload", "选择图纸", "選擇圖紙", "図面を選択"),
  replaceActionPill: tr("Replace", "更换图纸", "更換圖紙", "差し替え"),
  uploadedOk: tr("Uploaded", "已识别", "已識別", "取込済"),
  notUploadedYet: tr("Not uploaded yet", "待上传", "待上傳", "未登録"),
  removeFloor: tr("Remove floor", "删除此层", "刪除此層", "この階を削除"),
  floorsCount: tr("floors", "层", "層", "階建て"),
  modeTemplate: tr("Villa Templates", "样板一键开局", "樣板一鍵開局", "テンプレート"),
  modeCustomFloors: tr("Per-Floor Upload", "逐层上传图纸", "逐層上傳圖紙", "階別アップロード"),
  cnRenoStatusLabel: tr("Property Status", "房屋现状", "房屋現狀", "物件状態"),
  cnRenoRough: tr("Bare Shell (毛坯房)", "毛坯房", "毛坯房", "スケルトン（毛坯）"),
  cnRenoSemiFitted: tr("Fitted Upgrade (精装微改)", "精装微改", "精裝微改", "内装済微改修"),
  cnRenoResale: tr("Resale Remodel (二手老房)", "二手老房翻新", "二手舊樓翻新", "中古リノベ"),
  cnClimateLabel: tr("Climate Zone", "所在气候区", "所在氣候區", "気候区分"),
  cnClimateSouth: tr("South Humid (南方梅雨)", "南方梅雨回南天", "南方梅雨回南天", "南部多湿"),
  cnClimateNorth: tr("North Heated Dry (北方供暖)", "北方供暖干燥", "北方供暖乾燥", "北部暖房乾燥"),
  cnClimateTemperate: tr("Temperate (温和气候)", "温和气候", "溫和氣候", "温暖気候"),
  cnHomeNamePh: tr("e.g. Shenzhen Nanshan 3-Bed", "例如：深圳南山三房 / 杭州西湖叠墅", "例如：深圳南山三房 / 杭州叠墅", "例：深圳南山 3LDK"),
  cnAfterCreate2: tr(
    "Whole-home RMB budget: Foshan ex-factory price, domestic delivery & install.",
    "全屋总预算：佛山出厂价、国内专线物流与上门安装，人民币直结。",
    "全屋總預算：佛山出廠價、國內專線物流與上門安裝，人民幣直結。",
    "家全体の人民元総額：仏山工場出荷価格・国内搬入設置込み。",
  ),
};

type CategoryTab = "cn" | "sg" | "villa" | "community";
type AreaBand = "all" | "s" | "m" | "l" | "xl";
type VillaSourceMode = "template" | "custom_floors";

type CustomFloorDraft = {
  levelIndex: number;
  ceilingHeightM: number;
  plan?: ImportedFloorplan;
  fileName?: string;
};

const BUILDING_TYPE_OPTIONS: Array<{ id: BuildingType; label: Record<string, string>; multiStory: boolean }> = [
  { id: "apartment", label: EL.btApartment, multiStory: false },
  { id: "duplex", label: EL.btDuplex, multiStory: true },
  { id: "townhouse", label: EL.btTownhouse, multiStory: true },
  { id: "villa", label: EL.btVilla, multiStory: true },
  { id: "ikkodate", label: EL.btIkkodate, multiStory: true },
];

const CURATED_CN_IDS = [
  "est-cn-78-2br",
  "est-cn-89-3br",
  "est-cn-105-3br2b",
  "est-cn-118-3br2b",
  "est-cn-143-4br-wide",
  "est-cn-62-loft",
];

const CURATED_SG_IDS = [
  "est-sg-bto-3rm",
  "est-sg-bto-4rm",
  "est-sg-bto-5rm",
  "est-sg-condo-2brs",
  "est-sg-condo-3br",
];

function shortFloorTag(levelIndex: number): string {
  return levelIndex < 0 ? `B${Math.abs(levelIndex)}` : `${levelIndex + 1}F`;
}

function defaultDraftFloorsFor(bt: BuildingType): CustomFloorDraft[] {
  if (bt === "duplex") {
    return [
      { levelIndex: 0, ceilingHeightM: 2.8 },
      { levelIndex: 1, ceilingHeightM: 2.7 },
    ];
  }
  if (bt === "townhouse") {
    return [
      { levelIndex: -1, ceilingHeightM: 2.75 },
      { levelIndex: 0, ceilingHeightM: 3.2 },
      { levelIndex: 1, ceilingHeightM: 3.0 },
    ];
  }
  if (bt === "ikkodate") {
    return [
      { levelIndex: 0, ceilingHeightM: 2.6 },
      { levelIndex: 1, ceilingHeightM: 2.6 },
      { levelIndex: 2, ceilingHeightM: 2.4 },
    ];
  }
  return [
    { levelIndex: 0, ceilingHeightM: 3.0 },
    { levelIndex: 1, ceilingHeightM: 2.8 },
    { levelIndex: 2, ceilingHeightM: 2.5 },
  ];
}

function buildCustomLevelsPayload(buildingType: BuildingType, drafts: CustomFloorDraft[]): LevelsSettings {
  const sorted = [...drafts].sort((a, b) => a.levelIndex - b.levelIndex);
  const slab = 0.22;
  const elevMap = new Map<number, number>();
  elevMap.set(0, 0);
  const above = sorted.filter((f) => f.levelIndex > 0);
  let curUp = (sorted.find((f) => f.levelIndex === 0)?.ceilingHeightM ?? 2.8) + slab;
  for (const f of above) {
    elevMap.set(f.levelIndex, Math.round(curUp * 100) / 100);
    curUp += f.ceilingHeightM + slab;
  }
  const below = sorted.filter((f) => f.levelIndex < 0).sort((a, b) => b.levelIndex - a.levelIndex);
  let curDown = 0;
  for (const f of below) {
    curDown -= f.ceilingHeightM + slab;
    elevMap.set(f.levelIndex, Math.round(curDown * 100) / 100);
  }

  const levels: FloorLevel[] = sorted.map((f, idx) => {
    const hasUpper = idx < sorted.length - 1;
    const stairSpec =
      hasUpper && f.plan
        ? defaultStairForFloorplan(f.plan, {
            id: `stair-${f.levelIndex}`,
            floorToFloorM: Math.round((f.ceilingHeightM + slab) * 100) / 100,
          })
        : undefined;
    return {
      id: `lvl-${f.levelIndex}`,
      levelIndex: f.levelIndex,
      label: levelLabelForIndex(f.levelIndex),
      elevationM: elevMap.get(f.levelIndex) ?? 0,
      ceilingHeightM: f.ceilingHeightM,
      slabThicknessM: slab,
      ...(f.plan ? { rooms: f.plan.rooms, doors: f.plan.doors, floorAreaM2: Math.round(f.plan.rooms.reduce((s, r) => s + r.area, 0) * 10) / 10 } : {}),
      ...(f.fileName ? { uploadedPlanName: f.fileName } : {}),
      ...(stairSpec ? { stairSpec } : {}),
    };
  });

  return {
    enabled: true,
    activeLevelIndex: 0,
    showStacked3D: true,
    buildingType,
    viewMode: "stacked",
    showExteriorShell: true,
    levels,
  };
}

function smartHomeName(opts: {
  explicitName?: string;
  lang: Lang;
  fallbackLabel?: string;
  fileName?: string;
}): string {
  const trimmed = opts.explicitName?.trim();
  if (trimmed) return trimmed.slice(0, 60);
  if (opts.fileName) {
    const stem = opts.fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
    if (stem) return `${EL.defaultHomePrefix[opts.lang]} · ${stem}`.slice(0, 60);
  }
  if (opts.fallbackLabel) {
    return `${EL.defaultHomePrefix[opts.lang]} · ${opts.fallbackLabel}`.slice(0, 60);
  }
  return EL.defaultHomePrefix[opts.lang];
}

type FpSummary = { id: string; name: Record<string, string>; market?: string; area: number; bedrooms: number };
type EstateSummary = { id: string; market: string; kind: string; name: Record<string, string>; town: Record<string, string>; keys: string; moveIn: string; households: number; layouts: { floorplanId: string; flatType: Record<string, string>; units: number }[] };
type Choice = { kind: "sample"; id: string } | { kind: "import"; plan: ImportedFloorplan } | { kind: "later" };

type SubmitOverrides = {
  floorplanId?: string | null;
  villaTemplateId?: string;
  importedFloorplan?: ImportedFloorplan;
  floorplanSourceImageDataUrl?: string;
  name?: string;
  market?: string;
  estateId?: string | null;
  project?: string;
  fileName?: string;
  fallbackLabel?: string;
};

export default function NewHome() {
  const [lang, setLang, t] = useLang();
  const { user, isFactoryOnly, loading: authLoading, openAuthModal, handleAuthRequired } = useAuth();
  const isGuestOrFactory = !user || isFactoryOnly;
  const initialLangCfg = defaultOnboardingConfigForLang(lang);

  const [samples, setSamples] = useState<FpSummary[]>([]);
  const [choice, setChoice] = useState<Choice>({ kind: "sample", id: initialLangCfg.floorplanId });
  const [preview, setPreview] = useState<Floorplan | null>(
    () => ESTATE_FLOORPLANS.find((e) => e.id === initialLangCfg.floorplanId)?.floorplan ?? null,
  );
  const [importOpen, setImportOpen] = useState(false);
  const [importInitialFile, setImportInitialFile] = useState<File | null>(null);
  const [importSourceImageDataUrl, setImportSourceImageDataUrl] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [market, setMarket] = useState(initialLangCfg.market);
  const [renovationStatus, setRenovationStatus] = useState<RenovationStatus>("rough");
  const [climateZone, setClimateZone] = useState<ClimateZone>("south_humid");
  const [access, setAccess] = useState({ doorW: DEFAULT_ACCESS.doorW, liftDoorW: DEFAULT_ACCESS.liftDoorW, liftDepth: DEFAULT_ACCESS.liftDepth });
  const [unitChoice, setUnitChoice] = useState<Units | null>(null);
  const units: Units = unitChoice ?? defaultUnits(market);
  const [household, setHousehold] = useState<Household>({});
  const [north, setNorth] = useState<number | undefined>();
  const [brief, setBrief] = useState("");
  const [moveIn, setMoveIn] = useState("");
  const [project, setProject] = useState("");
  const [estates, setEstates] = useState<EstateSummary[]>([]);
  const [estateId, setEstateId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creatingCardId, setCreatingCardId] = useState<string | null>(null);
  const [resumingNotice, setResumingNotice] = useState(false);
  const [error, setError] = useState("");
  const [qsOn, setQsOn] = useState(false);
  const [qsOcc, setQsOcc] = useState<Occupants>("couple");
  const [qsStyle, setQsStyle] = useState("japandi");
  const [qsBudget, setQsBudget] = useState("");

  // Simplified 1-step UI state (defaults adapt dynamically to language: zh-Hans->CN, zh-Hant->HK, ja->JP, en->SG)
  const [categoryTab, setCategoryTab] = useState<CategoryTab>(initialLangCfg.categoryTab);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [libQuery, setLibQuery] = useState("");
  const [libRegion, setLibRegion] = useState<EstateRegion | "ALL">(initialLangCfg.regionFilter);
  const [libBeds, setLibBeds] = useState<number | "all" | "4+">("all");
  const [libArea, setLibArea] = useState<AreaBand>("all");
  const userTouchedSelectionRef = useRef(false);

  // Villa Stage A: Building type, multi-story templates & per-floor upload
  const [buildingType, setBuildingType] = useState<BuildingType>("apartment");
  const [villaSourceMode, setVillaSourceMode] = useState<VillaSourceMode>("template");
  const [selectedVillaId, setSelectedVillaId] = useState<string | null>(null);
  const [previewLevelIdx, setPreviewLevelIdx] = useState<number>(0);
  const [customFloors, setCustomFloors] = useState<CustomFloorDraft[]>(() => defaultDraftFloorsFor("villa"));
  const [activeFloorTab, setActiveFloorTab] = useState<number>(0);
  const [importTargetLevel, setImportTargetLevel] = useState<number | null>(null);
  const [dropHoverTarget, setDropHoverTarget] = useState<"single" | number | null>(null);

  const resumedOnceRef = useRef(false);

  const isMultiStory = buildingType !== "apartment" || categoryTab === "villa";
  const activeVillaTemplate = useMemo(
    () => (selectedVillaId ? findVillaTemplate(selectedVillaId) ?? null : null),
    [selectedVillaId],
  );

  const hasActiveSearch = libQuery.trim().length > 0;

  const filteredEstatePlans = useMemo(() => {
    const areaRange =
      libArea === "s"
        ? { maxAreaM2: 74 }
        : libArea === "m"
          ? { minAreaM2: 75, maxAreaM2: 110 }
          : libArea === "l"
            ? { minAreaM2: 111, maxAreaM2: 139 }
            : libArea === "xl"
              ? { minAreaM2: 140 }
              : {};
    return searchEstateFloorplans({
      query: libQuery,
      region: hasActiveSearch ? "ALL" : libRegion,
      bedrooms: hasActiveSearch ? "all" : libBeds,
      ...(hasActiveSearch ? {} : areaRange),
    });
  }, [libQuery, libRegion, libBeds, libArea, hasActiveSearch]);

  const displayedCategoryCards = useMemo(() => {
    if (hasActiveSearch) return filteredEstatePlans;
    if (categoryTab === "cn") {
      return CURATED_CN_IDS.map((id) => ESTATE_FLOORPLANS.find((e) => e.id === id)).filter(
        (x): x is EstateFloorplanEntry => Boolean(x),
      );
    }
    if (categoryTab === "sg") {
      return CURATED_SG_IDS.map((id) => ESTATE_FLOORPLANS.find((e) => e.id === id)).filter(
        (x): x is EstateFloorplanEntry => Boolean(x),
      );
    }
    return filteredEstatePlans;
  }, [categoryTab, filteredEstatePlans, hasActiveSearch]);

  const pickLibraryEntry = useCallback(
    (entry: EstateFloorplanEntry) => {
      userTouchedSelectionRef.current = true;
      setEstateId(null);
      setBuildingType(entry.villaTemplateId ? entry.buildingType ?? "villa" : "apartment");
      setChoice({ kind: "sample", id: entry.id });
      setPreview(entry.floorplan);
      setProject(entry.estateName[lang]);
      if (MARKETS.some((m) => m.code === entry.market)) setMarket(entry.market);
      if (entry.villaTemplateId) {
        setSelectedVillaId(entry.villaTemplateId);
        setPreviewLevelIdx(0);
      } else {
        setSelectedVillaId(null);
      }
    },
    [lang],
  );

  const pickVillaTemplate = useCallback(
    (tpl: VillaTemplate) => {
      userTouchedSelectionRef.current = true;
      setEstateId(null);
      setCategoryTab("villa");
      setBuildingType(tpl.buildingType);
      setSelectedVillaId(tpl.id);
      setVillaSourceMode("template");
      setChoice({ kind: "sample", id: tpl.id });
      setPreviewLevelIdx(0);
      setPreview(tpl.baseFloorplan);
      setProject(tpl.name[lang]);
      if (MARKETS.some((m) => m.code === tpl.market)) setMarket(tpl.market);
    },
    [lang],
  );

  function handleSelectBuildingType(next: BuildingType) {
    setBuildingType(next);
    if (next === "apartment") {
      if (categoryTab === "villa") setCategoryTab("cn");
      if (selectedVillaId) {
        setSelectedVillaId(null);
        const def = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-105-3br2b");
        if (def) pickLibraryEntry(def);
        else setChoice({ kind: "sample", id: "sg-hdb-4rm" });
      }
      return;
    }
    setCategoryTab("villa");
    setCustomFloors((prev) => (prev.some((f) => f.plan) ? prev : defaultDraftFloorsFor(next)));
    setActiveFloorTab(0);
    const preferred =
      VILLA_TEMPLATES.find((vt) => vt.buildingType === next) ??
      (next === "duplex" ? VILLA_TEMPLATES[1] : VILLA_TEMPLATES[0]);
    if (villaSourceMode === "template" && preferred) {
      pickVillaTemplate(preferred);
    }
  }

  function handleCategoryTabChange(next: CategoryTab) {
    userTouchedSelectionRef.current = true;
    setCategoryTab(next);
    setLibQuery("");
    if (next === "community") setLibRegion("ALL");
    if (next === "villa") {
      if (buildingType === "apartment") setBuildingType("villa");
      if (!selectedVillaId && villaSourceMode === "template") {
        pickVillaTemplate(VILLA_TEMPLATES[0]);
      }
    } else {
      setBuildingType("apartment");
      setSelectedVillaId(null);
      if (next === "cn") {
        const cnDef = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-105-3br2b");
        if (cnDef && choice.kind !== "import") pickLibraryEntry(cnDef);
      } else if (next === "sg") {
        const sgDef = ESTATE_FLOORPLANS.find((e) => e.id === "est-sg-bto-4rm");
        if (sgDef && choice.kind !== "import") pickLibraryEntry(sgDef);
      }
    }
  }

  function addCustomFloor(basement = false) {
    setCustomFloors((prev) => {
      if (prev.length >= 6) return prev;
      if (basement) {
        const minIdx = Math.min(...prev.map((f) => f.levelIndex));
        const nextIdx = minIdx <= -1 ? minIdx - 1 : -1;
        if (nextIdx < -2 || prev.some((f) => f.levelIndex === nextIdx)) return prev;
        setActiveFloorTab(nextIdx);
        return [{ levelIndex: nextIdx, ceilingHeightM: 2.75 }, ...prev].sort((a, b) => a.levelIndex - b.levelIndex);
      }
      const maxIdx = Math.max(...prev.map((f) => f.levelIndex));
      const nextIdx = maxIdx + 1;
      if (nextIdx > 4) return prev;
      setActiveFloorTab(nextIdx);
      return [...prev, { levelIndex: nextIdx, ceilingHeightM: 2.7 }].sort((a, b) => a.levelIndex - b.levelIndex);
    });
  }

  function removeCustomFloor(levelIndex: number) {
    if (levelIndex === 0) return;
    setCustomFloors((prev) => {
      const next = prev.filter((f) => f.levelIndex !== levelIndex);
      if (activeFloorTab === levelIndex) setActiveFloorTab(0);
      return next;
    });
  }

  function updateCustomFloorCeiling(levelIndex: number, ceilingHeightM: number) {
    const safeH = Number.isFinite(ceilingHeightM) ? Math.max(2.2, Math.min(4.5, ceilingHeightM)) : 2.8;
    setCustomFloors((prev) => prev.map((f) => (f.levelIndex === levelIndex ? { ...f, ceilingHeightM: safeH } : f)));
  }

  function pickEstate(e: EstateSummary, floorplanId: string) {
    setEstateId(e.id);
    setBuildingType("apartment");
    setSelectedVillaId(null);
    setChoice({ kind: "sample", id: floorplanId });
    setMarket(e.market);
    setProject(e.name.en);
    setMoveIn(e.moveIn);
  }

  function pickSample(s: FpSummary) {
    setEstateId(null);
    setBuildingType("apartment");
    setSelectedVillaId(null);
    setChoice({ kind: "sample", id: s.id });
    if (s.market && MARKETS.some((m) => m.code === s.market)) setMarket(s.market);
  }

  // Sync default market & layout when UI language changes (before user explicitly picks a plan/market)
  useEffect(() => {
    if (userTouchedSelectionRef.current) return;
    const sp = new URLSearchParams(location.search);
    if (sp.get("preset") || sp.get("estate") || sp.get("resume") === "1") return;
    const cfg = defaultOnboardingConfigForLang(lang);
    setMarket(cfg.market);
    setCategoryTab(cfg.categoryTab);
    setLibRegion(cfg.regionFilter);
    setChoice({ kind: "sample", id: cfg.floorplanId });
    const matched = ESTATE_FLOORPLANS.find((e) => e.id === cfg.floorplanId);
    if (matched) setPreview(matched.floorplan);
  }, [lang]);

  // Handle ?preset= / ?upload=1 / ?estate= query params on mount
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const preset = (sp.get("preset") ?? "").trim().toLowerCase();
    const openUpload = sp.get("upload") === "1";

    if (preset === "2br") {
      const entry = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-78-2br");
      if (entry) {
        setCategoryTab("cn");
        pickLibraryEntry(entry);
      }
    } else if (preset === "3br") {
      const entry = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-105-3br2b");
      if (entry) {
        setCategoryTab("cn");
        pickLibraryEntry(entry);
      }
    } else if (preset === "4br") {
      const entry = ESTATE_FLOORPLANS.find((e) => e.id === "est-cn-143-4br-wide");
      if (entry) {
        setCategoryTab("cn");
        pickLibraryEntry(entry);
      }
    } else if (preset === "villa") {
      pickVillaTemplate(VILLA_TEMPLATES[0]);
    } else if (preset === "sg") {
      const entry = ESTATE_FLOORPLANS.find((e) => e.id === "est-sg-bto-4rm");
      if (entry) {
        setCategoryTab("sg");
        pickLibraryEntry(entry);
      }
    }

    if (openUpload && sp.get("resume") !== "1") {
      setImportTargetLevel(null);
      setImportInitialFile(null);
      setImportOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch("/api/estates")
      .then((r) => r.json())
      .then((list: EstateSummary[]) => {
        setEstates(list);
        const pre = new URLSearchParams(location.search).get("estate");
        const e = list.find((x) => x.id === pre);
        if (e) {
          setCategoryTab("community");
          pickEstate(e, e.layouts[0].floorplanId);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch("/api/floorplan?list=1")
      .then((r) => r.json())
      .then((list: FpSummary[]) => setSamples(list))
      .catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (choice.kind === "import") return setPreview(choice.plan);
    if (choice.kind === "later") return setPreview(null);
    const localEstate = ESTATE_FLOORPLANS.find((e) => e.id === choice.id);
    if (localEstate) {
      setPreview(localEstate.floorplan);
      return;
    }
    const localVilla = findVillaTemplate(choice.id);
    if (localVilla) {
      setPreview(localVilla.baseFloorplan);
      return;
    }
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(choice.id)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then(setPreview)
      .catch(() => {});
    return () => controller.abort();
  }, [choice]);

  const promptLoginWithSavedDraft = useCallback(
    (opts: {
      mode: "template" | "upload" | "villa";
      floorplanId?: string | null;
      villaTemplateId?: string | null;
      importedFloorplan?: ImportedFloorplan;
      overrideName?: string;
      overrideMarket?: string;
      overrideProject?: string;
      overrideEstateId?: string | null;
      autoSubmit?: boolean;
      autoOpenUpload?: boolean;
      actionLabel?: string;
    }) => {
      savePendingNewHomeDraft({
        mode: opts.mode,
        floorplanId: opts.floorplanId ?? null,
        villaTemplateId: opts.villaTemplateId ?? null,
        importedFloorplan: opts.importedFloorplan,
        name: opts.overrideName ?? name,
        market: opts.overrideMarket ?? market,
        units,
        north,
        renovationStatus,
        climateZone,
        project: opts.overrideProject ?? project,
        moveIn,
        estateId: opts.overrideEstateId !== undefined ? opts.overrideEstateId : estateId,
        autoSubmit: Boolean(opts.autoSubmit),
        autoOpenUpload: Boolean(opts.autoOpenUpload),
      });
      openAuthModal({
        intent: "create_home",
        actionLabel: opts.actionLabel ?? EL.primaryCreateBtn[lang],
        nextPath: opts.autoOpenUpload ? "/homes/new?resume=1&upload=1" : "/homes/new?resume=1",
      });
    },
    [climateZone, estateId, lang, market, moveIn, name, north, openAuthModal, project, renovationStatus, units],
  );

  const doSubmit = useCallback(
    async (overrides?: SubmitOverrides): Promise<boolean> => {
      const useCustomMultiFloor = !overrides && isMultiStory && villaSourceMode === "custom_floors";
      const groundDraft = customFloors.find((f) => f.levelIndex === 0 && f.plan) ?? customFloors.find((f) => f.plan);
      const customLevels = useCustomMultiFloor ? buildCustomLevelsPayload(buildingType, customFloors) : undefined;
      const effectiveImported =
        overrides?.importedFloorplan ??
        (useCustomMultiFloor
          ? groundDraft?.plan
          : choice.kind === "import"
            ? choice.plan
            : undefined);
      const effectiveVillaId =
        overrides?.villaTemplateId ??
        (!overrides?.importedFloorplan && !overrides?.floorplanId && !useCustomMultiFloor
          ? selectedVillaId ?? (choice.kind === "sample" && findVillaTemplate(choice.id) ? choice.id : undefined)
          : undefined);
      const effectiveFloorplanId = effectiveImported
        ? null
        : useCustomMultiFloor
          ? null
          : overrides?.floorplanId !== undefined
            ? overrides.floorplanId
            : effectiveVillaId ?? (choice.kind === "sample" ? choice.id : null);
      const effectiveMarket = overrides?.market ?? market;
      const effectiveProject = overrides?.project ?? project;
      const effectiveEstateId = overrides?.estateId !== undefined ? overrides.estateId : estateId;
      const selectedEstateMeta = effectiveFloorplanId
        ? ESTATE_FLOORPLANS.find((e) => e.id === effectiveFloorplanId)
        : undefined;
      const selectedVillaMeta = effectiveVillaId ? findVillaTemplate(effectiveVillaId) : undefined;
      const effectiveName = smartHomeName({
        explicitName: overrides?.name ?? name,
        lang,
        fileName: overrides?.fileName,
        fallbackLabel:
          overrides?.fallbackLabel ??
          selectedVillaMeta?.name[lang] ??
          selectedEstateMeta?.layoutTag[lang] ??
          effectiveImported?.name[lang],
      });

      // Unauthenticated visitor: preserve selection in sessionStorage and pop contextual Zhihu OAuth modal in-place (zero backend write)
      if (!authLoading && isGuestOrFactory) {
        promptLoginWithSavedDraft({
          mode: effectiveImported ? "upload" : effectiveVillaId ? "villa" : "template",
          floorplanId: effectiveFloorplanId,
          villaTemplateId: effectiveVillaId ?? null,
          importedFloorplan: effectiveImported,
          overrideName: effectiveName,
          overrideMarket: effectiveMarket,
          overrideProject: effectiveProject,
          overrideEstateId: effectiveEstateId,
          autoSubmit: true,
        });
        return false;
      }

      setBusy(true);
      setError("");
      try {
        const res = await fetch("/api/homes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: effectiveName,
            market: effectiveMarket,
            lang,
            floorplanId: effectiveFloorplanId,
            importedFloorplan: effectiveImported,
            ...((overrides?.floorplanSourceImageDataUrl ?? (effectiveImported ? importSourceImageDataUrl : undefined))
              ? { floorplanSourceImageDataUrl: overrides?.floorplanSourceImageDataUrl ?? importSourceImageDataUrl }
              : {}),
            ...(effectiveVillaId ? { villaTemplateId: effectiveVillaId } : {}),
            ...(customLevels ? { initialLevels: customLevels } : {}),
            access,
            units,
            household,
            north,
            ...(isDomesticMarket(effectiveMarket) ? { renovationStatus, climateZone } : {}),
            moveIn: moveIn || undefined,
            project: effectiveProject.trim() || undefined,
            estateId:
              effectiveEstateId && choice.kind === "sample" && !effectiveVillaId && !useCustomMultiFloor
                ? effectiveEstateId
                : undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (
          handleAuthRequired(res, data, {
            actionLabel: EL.primaryCreateBtn[lang],
            intent: "create_home",
            nextPath: "/homes/new?resume=1",
            onAuthed: () => {
              void doSubmit(overrides);
            },
          })
        ) {
          savePendingNewHomeDraft({
            mode: effectiveImported ? "upload" : effectiveVillaId ? "villa" : "template",
            floorplanId: effectiveFloorplanId,
            villaTemplateId: effectiveVillaId ?? null,
            importedFloorplan: effectiveImported,
            name: effectiveName,
            market: effectiveMarket,
            units,
            north,
            renovationStatus,
            climateZone,
            project: effectiveProject,
            moveIn,
            estateId: effectiveEstateId,
            autoSubmit: true,
          });
          setBusy(false);
          setCreatingCardId(null);
          return false;
        }
        if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
        clearPendingNewHomeDraft();
        if (qsOn) {
          const sr = await fetch(`/api/homes/${data.home.id}/starter`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ style: qsStyle, occupants: qsOcc, budget: Number(qsBudget) || undefined, lang }),
          });
          const sj = await sr.json();
          if (sr.ok) {
            if (effectiveImported) markPendingBuildAnim(sj.design.id);
            location.href = `/h/${data.home.id}?plan=${sj.design.id}${effectiveImported ? "&buildAnim=1" : ""}`;
            return true;
          }
        }
        try {
          if (brief.trim()) sessionStorage.setItem(BRIEF_KEY(data.design.id), brief.trim());
        } catch {}
        if (effectiveImported) markPendingBuildAnim(data.design.id);
        location.href = `/h/${data.home.id}?plan=${data.design.id}${effectiveImported ? "&buildAnim=1" : ""}`;
        return true;
      } catch (err) {
        setError((err as Error).message);
        setBusy(false);
        setCreatingCardId(null);
        return false;
      }
    },
    [
      access,
      authLoading,
      brief,
      buildingType,
      choice,
      climateZone,
      customFloors,
      estateId,
      handleAuthRequired,
      household,
      isGuestOrFactory,
      isMultiStory,
      lang,
      market,
      moveIn,
      name,
      north,
      project,
      promptLoginWithSavedDraft,
      qsBudget,
      qsOcc,
      qsOn,
      qsStyle,
      renovationStatus,
      selectedVillaId,
      units,
      villaSourceMode,
    ],
  );

  // Resume pending draft automatically after returning from Zhihu OAuth (/homes/new?resume=1)
  useEffect(() => {
    if (authLoading || resumedOnceRef.current) return;
    const sp = new URLSearchParams(location.search);
    if (sp.get("resume") !== "1") return;
    const draft = readPendingNewHomeDraft();
    if (!draft) return;
    resumedOnceRef.current = true;

    if (draft.name) setName(draft.name);
    if (draft.market && MARKETS.some((m) => m.code === draft.market)) setMarket(draft.market);
    if (draft.units) setUnitChoice(draft.units);
    if (typeof draft.north === "number") setNorth(draft.north);
    if (draft.renovationStatus) setRenovationStatus(draft.renovationStatus);
    if (draft.climateZone) setClimateZone(draft.climateZone);
    if (draft.project) setProject(draft.project);
    if (draft.moveIn) setMoveIn(draft.moveIn);
    if (draft.estateId !== undefined) setEstateId(draft.estateId);

    if (draft.importedFloorplan) {
      setChoice({ kind: "import", plan: draft.importedFloorplan });
      setPreview(draft.importedFloorplan);
    } else if (draft.villaTemplateId) {
      const vt = findVillaTemplate(draft.villaTemplateId);
      if (vt) pickVillaTemplate(vt);
    } else if (draft.floorplanId) {
      const entry = ESTATE_FLOORPLANS.find((e) => e.id === draft.floorplanId);
      if (entry) {
        setCategoryTab(entry.region === "SG" ? "sg" : entry.region === "CN" ? "cn" : "community");
        pickLibraryEntry(entry);
      } else {
        setChoice({ kind: "sample", id: draft.floorplanId });
      }
    }

    if (user && !isFactoryOnly) {
      clearPendingNewHomeDraft();
      if (draft.autoOpenUpload && !draft.importedFloorplan) {
        setImportTargetLevel(null);
        setImportInitialFile(null);
        setImportOpen(true);
        return;
      }
      if (draft.autoSubmit) {
        setResumingNotice(true);
        void doSubmit({
          floorplanId: draft.floorplanId ?? undefined,
          villaTemplateId: draft.villaTemplateId ?? undefined,
          importedFloorplan: draft.importedFloorplan,
          name: draft.name,
          market: draft.market,
          project: draft.project,
          estateId: draft.estateId,
        });
      }
    }
  }, [authLoading, doSubmit, isFactoryOnly, pickLibraryEntry, pickVillaTemplate, user]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    await doSubmit();
  }

  async function quickCreateEstate(entry: EstateFloorplanEntry) {
    if (busy) return;
    pickLibraryEntry(entry);
    setCreatingCardId(entry.id);
    await doSubmit({
      floorplanId: entry.villaTemplateId ? undefined : entry.id,
      villaTemplateId: entry.villaTemplateId,
      market: MARKETS.some((m) => m.code === entry.market) ? entry.market : market,
      project: entry.estateName[lang],
      fallbackLabel: `${entry.estateName[lang]} · ${entry.layoutTag[lang]}`,
      estateId: null,
    });
  }

  async function quickCreateVilla(tpl: VillaTemplate) {
    if (busy) return;
    pickVillaTemplate(tpl);
    setCreatingCardId(tpl.id);
    await doSubmit({
      villaTemplateId: tpl.id,
      market: MARKETS.some((m) => m.code === tpl.market) ? tpl.market : market,
      project: tpl.name[lang],
      fallbackLabel: tpl.name[lang],
      estateId: null,
    });
  }

  const chips = t("styleChips").split("|");
  const effectivePreview = useMemo(() => {
    if (isMultiStory && villaSourceMode === "custom_floors") {
      const activeDraft = customFloors.find((f) => f.levelIndex === activeFloorTab);
      return activeDraft?.plan ?? null;
    }
    if (activeVillaTemplate) {
      return resolveLevelFloorplan(activeVillaTemplate.baseFloorplan, activeVillaTemplate.levels, previewLevelIdx);
    }
    return preview;
  }, [isMultiStory, villaSourceMode, customFloors, activeFloorTab, activeVillaTemplate, previewLevelIdx, preview]);
  const doors = effectivePreview?.doors.length ?? 0;
  const bedrooms = effectivePreview?.rooms.filter((r) => r.kind === "bedroom").length ?? 0;
  const activeDraftFloor = customFloors.find((f) => f.levelIndex === activeFloorTab) ?? customFloors[0];

  const isSingleFloorImport = importTargetLevel === null;

  return (
    <div className="page">
      {importOpen && (
        <FloorplanImport
          lang={lang}
          mode={isSingleFloorImport ? "onboarding" : "studio"}
          units={units}
          initialFile={importInitialFile}
          onClose={() => {
            setImportOpen(false);
            setImportTargetLevel(null);
            setImportInitialFile(null);
          }}
          onBeforeRecognize={() => {
            if (!authLoading && isGuestOrFactory) {
              promptLoginWithSavedDraft({
                mode: "upload",
                autoOpenUpload: true,
                autoSubmit: false,
                actionLabel: EL.path1DropCta[lang],
              });
              return false;
            }
            return true;
          }}
          onCreateNow={
            isSingleFloorImport
              ? async (plan, uploadedFileName, sourceImageDataUrl) => {
                  setChoice({ kind: "import", plan });
                  setImportSourceImageDataUrl(sourceImageDataUrl);
                  return doSubmit({
                    importedFloorplan: plan,
                    floorplanSourceImageDataUrl: sourceImageDataUrl,
                    fileName: uploadedFileName,
                    fallbackLabel: plan.name[lang],
                    estateId: null,
                  });
                }
              : undefined
          }
          onSave={async (plan, sourceImageDataUrl) => {
            if (importTargetLevel !== null) {
              setCustomFloors((prev) =>
                prev.map((f) =>
                  f.levelIndex === importTargetLevel ? { ...f, plan, fileName: plan.name[lang] || plan.source } : f,
                ),
              );
              setImportTargetLevel(null);
              setImportInitialFile(null);
              setImportOpen(false);
              return true;
            }
            setChoice({ kind: "import", plan });
            setImportSourceImageDataUrl(sourceImageDataUrl);
            setImportInitialFile(null);
            setImportOpen(false);
            return true;
          }}
        />
      )}

      <header className="site-head">
        <div className="site-brand">
          <Brand label={t("backHomes")} />
          <nav className="crumbs" aria-label="breadcrumb">
            <a href="/">{t("myHomes")}</a>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{t("addHome")}</span>
          </nav>
        </div>
        <div className="site-head-end">
          <LangSwitch lang={lang} onChange={setLang} />
          <AccountMenu
            loginMode="modal"
            showSyncHint
            privateRoute={Boolean(user)}
            onAfterLogout={() => {
              redirectAfterPrivateLogout(window.location.pathname);
            }}
          />
        </div>
      </header>

      <main className="page-main new-home new-home-v2" data-testid="simple-newhome-page">
        <form className="new-home-form" onSubmit={submit}>
          {/* Minimal, crisp header */}
          <div className="nh-hero-head">
            <h1 className="display">{EL.heroTitle[lang]}</h1>
            <p className="lead">{EL.heroLead[lang]}</p>
          </div>

          {resumingNotice && (
            <div className="nh-resume-banner" role="status" data-testid="newhome-resume-banner">
              <span className="kh-spinner" aria-hidden="true" />
              <span>{EL.resumingBanner[lang]}</span>
            </div>
          )}

          {/* Path 1 (Default Highlighted): Embedded Dashed Drag-and-Drop Floorplan Upload Hotzone */}
          <section className="soft-card nh-upload-hero" aria-labelledby="nh-path1-h" data-testid="newhome-upload-hero">
            <div className="nh-path-head">
              <div className="nh-path-title-row">
                <span className="nh-path-badge primary">{EL.path1Badge[lang]}</span>
                <h2 id="nh-path1-h">{EL.path1Title[lang]}</h2>
              </div>
              <span className="nh-flow-pill">{EL.path1FlowPill[lang]}</span>
            </div>
            <p className="muted small nh-path-sub">{EL.path1Sub[lang]}</p>

            <button
              type="button"
              className={`drop-zone nh-hero-dropzone${choice.kind === "import" ? " done" : ""}${dropHoverTarget === "single" ? " over" : ""}`}
              data-testid="newhome-upload-plan-btn"
              onDragOver={(e) => {
                e.preventDefault();
                setDropHoverTarget("single");
              }}
              onDragLeave={() => setDropHoverTarget((cur) => (cur === "single" ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                setDropHoverTarget(null);
                setEstateId(null);
                setImportTargetLevel(null);
                setImportInitialFile(e.dataTransfer.files?.[0] ?? null);
                setImportOpen(true);
              }}
              onClick={() => {
                setEstateId(null);
                setImportTargetLevel(null);
                setImportInitialFile(null);
                setImportOpen(true);
              }}
            >
              <span className="drop-icon nh-drop-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 28 28" fill="none">
                  <rect x="3" y="5" width="22" height="18" rx="4" fill="#EFF6FF" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M3 12h7v11" stroke="#93C5FD" strokeWidth="1.5" />
                  <path d="M14 19V11.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
                  <path d="m10.5 14.5 3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span className="drop-copy">
                <b>{choice.kind === "import" ? `${t("imported")} · ${choice.plan.name[lang]}` : EL.path1DropTitle[lang]}</b>
                <small>{t("dropPlanHint")}</small>
              </span>
              <span className="drop-cta-pill primary">
                {choice.kind === "import" ? EL.path1ImportedCta[lang] : EL.path1DropCta[lang]}
              </span>
            </button>

            {/* Lightweight 1-row quick meta strip: Auto home name + CN Property Status pills (毛坯 / 精装微改 / 二手老房) */}
            <div className="nh-quick-meta-bar" data-testid="newhome-quick-meta">
              <label className="nh-quick-name-field">
                <span className="muted tiny">{t("homeName")}</span>
                <input
                  value={name}
                  maxLength={60}
                  placeholder={isDomesticMarket(market) ? EL.cnHomeNamePh[lang] : t("homeNamePh")}
                  data-testid="newhome-quick-name-input"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {isDomesticMarket(market) && (
                <div className="nh-quick-reno-group" role="group" aria-label={EL.cnRenoStatusLabel[lang]} data-testid="cn-renovation-status-row">
                  <span className="muted tiny">{EL.cnRenoStatusLabel[lang]}</span>
                  <div className="chip-row">
                    {(
                      [
                        ["rough", EL.cnRenoRough],
                        ["semi_fitted", EL.cnRenoSemiFitted],
                        ["resale", EL.cnRenoResale],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        className={`chip-btn${renovationStatus === val ? " active" : ""}`}
                        aria-pressed={renovationStatus === val}
                        data-testid={`cn-reno-${val}`}
                        onClick={() => setRenovationStatus(val)}
                      >
                        {lbl[lang]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Path 2: Quick Pick Common Floorplans (1-Click Launch into 3D) */}
          <section className="soft-card nh-templates-section" aria-labelledby="nh-path2-h" data-testid="estate-floorplan-library">
            <div className="nh-path-head">
              <div className="nh-path-title-row">
                <span className="nh-path-badge">{EL.path2Badge[lang]}</span>
                <h2 id="nh-path2-h">{EL.path2Title[lang]}</h2>
              </div>
              <div className="nh-inline-search">
                <input
                  type="search"
                  value={libQuery}
                  placeholder={EL.searchPh[lang]}
                  aria-label={EL.path2Title[lang]}
                  data-testid="estate-lib-search-input"
                  onChange={(e) => {
                    const v = e.target.value;
                    setLibQuery(v);
                    if (v.trim() && categoryTab === "villa") {
                      setBuildingType("apartment");
                      setCategoryTab("community");
                    }
                  }}
                />
              </div>
            </div>

            {/* Clean 4-category segmented tabs */}
            <div className="nh-cat-tabs-row" data-testid="newhome-category-tabs">
              <SegmentedTabs
                value={categoryTab}
                onChange={handleCategoryTabChange}
                ariaLabel={EL.path2Title[lang]}
                compact
                items={[
                  { id: "cn", label: EL.catCn[lang], badge: CURATED_CN_IDS.length, testId: "newhome-cat-cn" },
                  { id: "sg", label: EL.catSg[lang], badge: CURATED_SG_IDS.length, testId: "newhome-cat-sg" },
                  { id: "villa", label: EL.catVilla[lang], badge: VILLA_TEMPLATES.length, testId: "newhome-cat-villa" },
                  { id: "community", label: EL.catCommunity[lang], badge: ESTATE_FLOORPLANS.length, testId: "newhome-cat-community" },
                ]}
              />
            </div>

            {/* Compact Residence Type pills (1-click jump into Villa / Ikkodate / Duplex or back to Apartment) */}
            <div className="btype-bar nh-btype-compact" role="group" aria-label={EL.btypeLabel[lang]} data-testid="building-type-selector">
              <span className="btype-label muted tiny">{EL.btypeLabel[lang]}</span>
              <div className="chip-row btype-chips">
                {BUILDING_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`chip-btn btype-chip${buildingType === opt.id ? " active" : ""}`}
                    aria-pressed={buildingType === opt.id}
                    data-testid={`btype-${opt.id}`}
                    onClick={() => handleSelectBuildingType(opt.id)}
                  >
                    {opt.label[lang]}
                  </button>
                ))}
              </div>
            </div>

            {/* Multi-Story Villa / Ikkodate Panel */}
            {categoryTab === "villa" && !hasActiveSearch ? (
              <div className="villa-onboard" data-testid="villa-onboarding-panel">
                <SegmentedTabs
                  value={villaSourceMode}
                  onChange={(m) => {
                    setVillaSourceMode(m);
                    if (m === "template" && !selectedVillaId) {
                      const preferred = VILLA_TEMPLATES.find((vt) => vt.buildingType === buildingType) ?? VILLA_TEMPLATES[0];
                      pickVillaTemplate(preferred);
                    }
                  }}
                  ariaLabel={EL.villaGalleryTitle[lang]}
                  compact
                  items={[
                    { id: "template", label: EL.modeTemplate[lang], badge: VILLA_TEMPLATES.length, testId: "villa-mode-template" },
                    { id: "custom_floors", label: EL.modeCustomFloors[lang], badge: customFloors.length, testId: "villa-mode-custom" },
                  ]}
                />

                {villaSourceMode === "template" ? (
                  <div className="villa-tpl-section" data-testid="villa-templates-gallery">
                    <div className="villa-section-head">
                      <b>{EL.villaGalleryTitle[lang]}</b>
                      <small className="muted">{EL.villaGalleryHint[lang]}</small>
                    </div>
                    <div className="sample-grid villa-tpl-grid nh-quick-grid">
                      {VILLA_TEMPLATES.map((tpl) => {
                        const picked = selectedVillaId === tpl.id;
                        const cardBusy = busy && creatingCardId === tpl.id;
                        return (
                          <div
                            key={tpl.id}
                            className={`nh-plan-card-wrap${picked ? " picked" : ""}`}
                          >
                            <button
                              type="button"
                              className={`sample estate-lib-card villa-tpl-card${picked ? " picked" : ""}`}
                              aria-pressed={picked}
                              data-testid={`villa-template-${tpl.id}`}
                              onClick={() => pickVillaTemplate(tpl)}
                            >
                              <div className="row-between">
                                <span className="chip plain">{tpl.country}</span>
                                <span className="chip villa-floor-badge">{tpl.floorBadge[lang]}</span>
                              </div>
                              <b>{tpl.name[lang]}</b>
                              <small className="estate-lib-tag">
                                {fmtArea(tpl.totalAreaM2, units)} · {tpl.levels.levels.length} {EL.floorsCount[lang]} · {tpl.city[lang]}
                              </small>
                              <small className="muted">{tpl.highlights[lang]}</small>
                            </button>
                            <button
                              type="button"
                              className="nh-card-quick-btn"
                              disabled={busy}
                              data-testid={`quick-create-${tpl.id}`}
                              onClick={() => void quickCreateVilla(tpl)}
                            >
                              {cardBusy ? EL.creatingBtn[lang] : EL.quickCreateBtn[lang]}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="per-floor-panel" data-testid="per-floor-upload-panel">
                    <div className="villa-section-head">
                      <b>{EL.perFloorTitle[lang]}</b>
                      <small className="muted">{EL.perFloorHint[lang]}</small>
                    </div>
                    <div className="per-floor-tabs-bar">
                      <div className="chip-row" role="tablist" aria-label={EL.perFloorTitle[lang]}>
                        {customFloors.map((fl) => (
                          <button
                            key={fl.levelIndex}
                            type="button"
                            role="tab"
                            aria-selected={activeFloorTab === fl.levelIndex}
                            className={`chip-btn floor-tab-btn${activeFloorTab === fl.levelIndex ? " active" : ""}`}
                            data-testid={`floor-tab-${fl.levelIndex}`}
                            onClick={() => setActiveFloorTab(fl.levelIndex)}
                          >
                            <span>{shortFloorTag(fl.levelIndex)}</span>
                            <span className={`floor-dot${fl.plan ? " ok" : ""}`} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                      <div className="per-floor-add-btns">
                        {!customFloors.some((f) => f.levelIndex < 0) && (
                          <button type="button" className="btn-pill ghost small" data-testid="add-basement-btn" onClick={() => addCustomFloor(true)}>
                            {EL.addBasement[lang]}
                          </button>
                        )}
                        <button type="button" className="btn-pill ghost small" data-testid="add-floor-btn" onClick={() => addCustomFloor(false)} disabled={customFloors.length >= 6}>
                          {EL.addFloor[lang]}
                        </button>
                      </div>
                    </div>

                    {activeDraftFloor && (
                      <div className="per-floor-editor" data-testid={`floor-editor-${activeDraftFloor.levelIndex}`}>
                        <div className="row-between per-floor-editor-head">
                          <div className="per-floor-editor-title">
                            <b>{levelLabelForIndex(activeDraftFloor.levelIndex)[lang]}</b>
                            <span className={`chip ${activeDraftFloor.plan ? "ok" : "plain"}`}>
                              {activeDraftFloor.plan
                                ? `${EL.uploadedOk[lang]} · ${activeDraftFloor.plan.rooms.length} ${t("statRooms")}`
                                : EL.notUploadedYet[lang]}
                            </span>
                          </div>
                          {activeDraftFloor.levelIndex !== 0 && (
                            <button
                              type="button"
                              className="link-btn small"
                              onClick={() => removeCustomFloor(activeDraftFloor.levelIndex)}
                            >
                              {EL.removeFloor[lang]}
                            </button>
                          )}
                        </div>
                        <div className="per-floor-controls">
                          <label className="field per-floor-ceil-field">
                            <span>{EL.ceilingH[lang]}</span>
                            <input
                              type="number"
                              step={0.05}
                              min={2.2}
                              max={4.5}
                              value={activeDraftFloor.ceilingHeightM}
                              data-testid={`floor-ceiling-${activeDraftFloor.levelIndex}`}
                              onChange={(e) => updateCustomFloorCeiling(activeDraftFloor.levelIndex, Number(e.target.value))}
                            />
                          </label>
                          <button
                            type="button"
                            className={`drop-zone per-floor-drop${activeDraftFloor.plan ? " done" : ""}${dropHoverTarget === activeDraftFloor.levelIndex ? " over" : ""}`}
                            data-testid={`floor-upload-btn-${activeDraftFloor.levelIndex}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDropHoverTarget(activeDraftFloor.levelIndex);
                            }}
                            onDragLeave={() => setDropHoverTarget((cur) => (cur === activeDraftFloor.levelIndex ? null : cur))}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDropHoverTarget(null);
                              const dropped = e.dataTransfer.files?.[0] ?? null;
                              setImportTargetLevel(activeDraftFloor.levelIndex);
                              setImportInitialFile(dropped);
                              setImportOpen(true);
                            }}
                            onClick={() => {
                              setImportTargetLevel(activeDraftFloor.levelIndex);
                              setImportInitialFile(null);
                              setImportOpen(true);
                            }}
                          >
                            <span className="drop-icon" aria-hidden="true">
                              <svg width="22" height="22" viewBox="0 0 28 28" fill="none">
                                <rect x="3" y="5" width="22" height="18" rx="4" fill="#EFF6FF" stroke="currentColor" strokeWidth="1.6" />
                                <path d="M14 19V11.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                                <path d="m10.5 14.5 3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </span>
                            <span className="drop-copy">
                              <b>
                                {activeDraftFloor.plan
                                  ? `${EL.replaceThisFloor[lang]} · ${activeDraftFloor.fileName ?? activeDraftFloor.plan.name[lang]}`
                                  : EL.uploadThisFloor[lang]}
                              </b>
                              <small>{t("dropPlanHint")}</small>
                            </span>
                            <span className="drop-cta-pill">
                              {activeDraftFloor.plan ? EL.replaceActionPill[lang] : EL.uploadActionPill[lang]}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Apartment / Curated Category / Community Floorplan Cards */
              <div className="estate-lib">
                {categoryTab === "community" && !hasActiveSearch && (
                  <div className="estate-lib-filters">
                    <div className="chip-row" role="group" aria-label="region">
                      {(["ALL", "CN", "SG", "HK", "JP", "AU", "US"] as const).map((reg) => (
                        <button
                          key={reg}
                          type="button"
                          className={`chip-btn${libRegion === reg ? " active" : ""}`}
                          aria-pressed={libRegion === reg}
                          data-testid={`estate-region-${reg}`}
                          onClick={() => setLibRegion(reg)}
                        >
                          {ESTATE_REGION_LABEL[reg][lang]}
                        </button>
                      ))}
                    </div>
                    <div className="chip-row" role="group" aria-label="bedrooms">
                      {(["all", 2, 3, "4+"] as const).map((b) => (
                        <button
                          key={String(b)}
                          type="button"
                          className={`chip-btn${libBeds === b ? " active" : ""}`}
                          aria-pressed={libBeds === b}
                          data-testid={`estate-beds-${b}`}
                          onClick={() => setLibBeds(b)}
                        >
                          {b === "all" ? EL.allBeds[lang] : b === "4+" ? EL.bed4p[lang] : `${b}${EL.bedN[lang]}`}
                        </button>
                      ))}
                      <select
                        value={libArea}
                        aria-label={EL.areaAll[lang]}
                        data-testid="estate-lib-area-select"
                        className="nh-area-select"
                        onChange={(e) => setLibArea(e.target.value as AreaBand)}
                      >
                        <option value="all">{EL.areaAll[lang]}</option>
                        <option value="s">{EL.areaS[lang]}</option>
                        <option value="m">{EL.areaM[lang]}</option>
                        <option value="l">{EL.areaL[lang]}</option>
                        <option value="xl">{EL.areaXL[lang]}</option>
                      </select>
                      <span className="muted tiny estate-lib-count" data-testid="estate-lib-count">
                        {displayedCategoryCards.length} {EL.matchCount[lang]}
                      </span>
                    </div>
                  </div>
                )}

                {displayedCategoryCards.length === 0 ? (
                  <div className="estate-lib-empty">
                    <p className="muted small">{EL.noMatches[lang]}</p>
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      onClick={() => {
                        setLibQuery("");
                        setLibRegion("ALL");
                        setLibBeds("all");
                        setLibArea("all");
                      }}
                    >
                      {EL.reset[lang]}
                    </button>
                  </div>
                ) : (
                  <div className="sample-grid estate-lib-grid nh-quick-grid">
                    {displayedCategoryCards.map((entry) => {
                      const picked = choice.kind === "sample" && choice.id === entry.id;
                      const cardBusy = busy && creatingCardId === entry.id;
                      return (
                        <div key={entry.id} className={`nh-plan-card-wrap${picked ? " picked" : ""}`}>
                          <button
                            type="button"
                            className={`sample estate-lib-card${picked ? " picked" : ""}`}
                            aria-pressed={picked}
                            data-testid={`estate-card-${entry.id}`}
                            onClick={() => pickLibraryEntry(entry)}
                          >
                            <div className="row-between">
                              <span className="chip plain">{entry.region}</span>
                              <span className="muted tiny">{fmtArea(entry.areaM2, units)}</span>
                            </div>
                            <b>{entry.estateName[lang]}</b>
                            <small className="estate-lib-tag">
                              {entry.layoutTag[lang]} · {entry.city[lang]}
                            </small>
                            <small className="muted">{entry.highlights[lang]}</small>
                          </button>
                          <button
                            type="button"
                            className="nh-card-quick-btn"
                            disabled={busy}
                            data-testid={`quick-create-${entry.id}`}
                            onClick={() => void quickCreateEstate(entry)}
                          >
                            {cardBusy ? EL.creatingBtn[lang] : EL.quickCreateBtn[lang]}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {categoryTab === "community" && !hasActiveSearch && estates.length > 0 && (
                  <div className="estate-pick nh-community-estates">
                    <b>{t("estateTitle")}</b>
                    <small className="muted">{t("estateHint")}</small>
                    <div className="sample-grid">
                      {estates.map((e) => (
                        <div key={e.id} className="sample estate-card" aria-current={estateId === e.id}>
                          <b>{e.name[lang]}</b>
                          <small>
                            {[e.town[lang], e.kind, `${t("estateKeys")} ${e.keys}`, e.households ? `${e.households} ${t("estateHouseholds")}` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                          <span className="chip-row">
                            {e.layouts.map((l) => (
                              <button
                                key={l.floorplanId}
                                type="button"
                                className="chip-btn"
                                aria-pressed={estateId === e.id && choice.kind === "sample" && choice.id === l.floorplanId}
                                onClick={() => pickEstate(e, l.floorplanId)}
                              >
                                {l.flatType[lang]}
                              </button>
                            ))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Collapsible Advanced Settings (<details>, Default Collapsed — zero visual clutter!) */}
          <details
            className="soft-card nh-advanced-card"
            data-testid="newhome-advanced-panel"
            open={advancedOpen}
            onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary
              className="nh-advanced-toggle"
              aria-expanded={advancedOpen}
              data-testid="newhome-advanced-toggle"
            >
              <div className="nh-advanced-toggle-copy">
                <b>{EL.advancedTitle[lang]}</b>
                <small className="muted">{EL.advancedHint[lang]}</small>
              </div>
              <span className={`nh-advanced-chevron${advancedOpen ? " open" : ""}`} aria-hidden="true">
                ▾
              </span>
            </summary>

            {advancedOpen && (
              <div className="nh-advanced-body" data-testid="newhome-advanced-body">
                <div className="field-grid">
                  <label className="field">
                    <span>{t("shipTo")}</span>
                    <select
                      value={market}
                      onChange={(e) => {
                        userTouchedSelectionRef.current = true;
                        setMarket(e.target.value);
                      }}
                    >
                      {MARKETS.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.name[lang]} · {m.currency}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t("unitsLabel")}</span>
                    <select value={units} onChange={(e) => setUnitChoice(e.target.value as Units)}>
                      <option value="metric">{t("unitsMetric")}</option>
                      <option value="imperial">{t("unitsImperial")}</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>
                      {t("moveIn")} <small className="muted">· {t("optional")}</small>
                    </span>
                    <input type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>
                      {t(isDomesticMarket(market) ? "projectCn" : "project")} <small className="muted">· {t("optional")}</small>
                    </span>
                    <input
                      value={project}
                      maxLength={80}
                      placeholder={t(isDomesticMarket(market) ? "projectPhCn" : "projectPh")}
                      onChange={(e) => setProject(e.target.value)}
                    />
                  </label>
                </div>

                {effectivePreview && (
                  <div className="nh-advanced-north">
                    <span className="muted tiny">{lang === "en" ? "Orientation / North Compass" : lang === "ja" ? "方位（北向き設定）" : "户型朝向 / 指北针"}</span>
                    <NorthArrow deg={north} lang={lang} onChange={(d) => setNorth(d ?? undefined)} />
                  </div>
                )}

                {isDomesticMarket(market) && (
                  <div className="cn-domain-selectors" data-testid="cn-domain-selectors" style={{ display: "grid", gap: 10, marginTop: 8, paddingTop: 10, borderTop: "1px solid var(--line, rgba(0,0,0,0.08))" }}>
                    <div style={{ display: "grid", gap: 6 }} role="group" aria-label={EL.cnClimateLabel[lang]} data-testid="cn-climate-zone-row">
                      <span className="muted tiny">{EL.cnClimateLabel[lang]}</span>
                      <div className="chip-row" style={{ flexWrap: "wrap" }}>
                        {(
                          [
                            ["south_humid", EL.cnClimateSouth],
                            ["north_dry", EL.cnClimateNorth],
                            ["temperate", EL.cnClimateTemperate],
                          ] as const
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            className={`chip-btn${climateZone === val ? " active" : ""}`}
                            aria-pressed={climateZone === val}
                            data-testid={`cn-climate-${val}`}
                            onClick={() => setClimateZone(val)}
                          >
                            {lbl[lang]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="measure-grid" style={{ marginTop: 12 }}>
                  {(["doorW", "liftDoorW", "liftDepth"] as const).map((k) => (
                    <label key={k} className="measure">
                      <span>{t(k)}</span>
                      <span className="measure-value">
                        <input
                          type="number"
                          {...inputRange(units)}
                          value={inputOf(access[k], units)}
                          onChange={(e) => setAccess((a) => ({ ...a, [k]: metresFrom(Number(e.target.value), units) }))}
                        />
                        <small>{inputUnit(units)}</small>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="hint">{t("accessHint")}</p>

                <div className="nh-advanced-brief">
                  <button type="button" className="link-btn small" aria-pressed={qsOn} onClick={() => setQsOn(!qsOn)}>
                    {t("quickStart")}
                  </button>
                  {qsOn ? (
                    <div className="quick-start">
                      <p className="muted small" style={{ margin: 0 }}>{t("quickStartHint")}</p>
                      <div className="qs-row">
                        <span className="muted small">{t("whoLives")}</span>
                        {(["couple", "family", "solo"] as const).map((o) => (
                          <button key={o} type="button" className={`qs-opt${qsOcc === o ? " picked" : ""}`} aria-pressed={qsOcc === o} onClick={() => setQsOcc(o)}>
                            {t(o === "couple" ? "occCouple" : o === "family" ? "occFamily" : "occSolo")}
                          </button>
                        ))}
                      </div>
                      <div>
                        <span className="muted small">{t("stylePick")}</span>
                        <div className="style-cards" style={{ marginTop: 6 }}>
                          {STARTER_STYLES.map((s) => (
                            <button key={s.id} type="button" className={`style-card${qsStyle === s.id ? " picked" : ""}`} aria-pressed={qsStyle === s.id} onClick={() => setQsStyle(s.id)}>
                              <span className="style-dots">{s.palette.map((c) => <i key={c} style={{ background: c }} />)}</span>
                              <b>{s.name[lang]}</b>
                              <small className="muted">{s.blurb[lang]}</small>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="qs-row">
                        <span className="muted small">{t("budgetTotal")}</span>
                        <input type="number" min={0} inputMode="decimal" value={qsBudget} onChange={(e) => setQsBudget(e.target.value)} placeholder={MARKETS.find((m) => m.code === market)?.currency} aria-label={t("budgetTotal")} />
                        <small className="muted">{MARKETS.find((m) => m.code === market)?.currency} · {t("optional")}</small>
                      </div>
                    </div>
                  ) : (
                    <>
                      <label className="field">
                        <span>{t("briefLabel")}</span>
                        <textarea rows={2} maxLength={2000} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={t("chatExampleStyle")} />
                      </label>
                      <div className="chip-row">
                        {chips.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className="chip-btn"
                            onClick={() =>
                              setBrief((b) => (b.includes(c) ? b : `${b.trim()}${b.trim() ? (lang === "en" ? ", " : "，") : ""}${c}`))
                            }
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <div className="household-step">
                    <b className="small">{t("household")}</b>
                    <small className="muted">{t("householdHint")}</small>
                    <HouseholdFields value={household} onChange={setHousehold} t={t} lang={lang} />
                  </div>
                </div>

                {samples.filter((s) => !s.id.startsWith("est-")).length > 0 && (
                  <div className="nh-extra-samples">
                    <div className="divider-label"><span>{t("orSample")}</span></div>
                    <div className="sample-grid">
                      {samples.filter((s) => !s.id.startsWith("est-")).map((s) => (
                        <button key={s.id} type="button" className="sample" aria-pressed={!estateId && choice.kind === "sample" && choice.id === s.id} onClick={() => pickSample(s)}>
                          <b>{s.name[lang]}</b>
                          <small>{[s.market, fmtArea(s.area, units), s.bedrooms ? count(s.bedrooms, t("bedroomsN"), lang) : null].filter(Boolean).join(" · ")}</small>
                        </button>
                      ))}
                      <button type="button" className="sample" aria-pressed={choice.kind === "later"} onClick={() => { setEstateId(null); setChoice({ kind: "later" }); }}>
                        <b>{t("laterPlan")}</b>
                        <small>{t("laterPlanHint")}</small>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </details>

          {error && <p className="error" role="alert">{error}</p>}

          <div className="form-actions nh-form-actions">
            <a className="btn-pill ghost large" href="/">{t("cancel")}</a>
            <button
              type="submit"
              className="btn-pill primary large"
              disabled={busy}
              data-testid="newhome-primary-create-btn"
            >
              {busy ? t("creatingHome") : EL.primaryCreateBtn[lang]} <Icon name="arrow" />
            </button>
          </div>
        </form>

        {/* Compact Right Sticky Preview Card */}
        <aside className="new-home-side" aria-label={t("preview")}>
          <div className="dark-card plan-preview nh-preview-card">
            <div className="row-between">
              <b className="serif">{t("preview")}</b>
              {effectivePreview && (
                <span className="chip ok">
                  {count(effectivePreview.rooms.length, t("roomsN"), lang)} · {fmtArea(toOutline(effectivePreview).area, units)}
                </span>
              )}
            </div>
            {activeVillaTemplate && (!isMultiStory || villaSourceMode === "template") && (
              <div className="chip-row villa-preview-floors" role="group" aria-label="preview floor">
                {activeVillaTemplate.levels.levels.map((lvl) => (
                  <button
                    key={lvl.levelIndex}
                    type="button"
                    className={`chip-btn${previewLevelIdx === lvl.levelIndex ? " active" : ""}`}
                    aria-pressed={previewLevelIdx === lvl.levelIndex}
                    onClick={() => setPreviewLevelIdx(lvl.levelIndex)}
                  >
                    {shortFloorTag(lvl.levelIndex)} · {lvl.ceilingHeightM}m
                  </button>
                ))}
              </div>
            )}
            <div className="plan-preview-canvas">
              {effectivePreview ? (
                <PlanOutlineSvg outline={toOutline(effectivePreview)} label={effectivePreview.name[lang]} />
              ) : (
                <div className="preview-empty">
                  <Kanshan mood="idle" size={88} />
                  <p>{t("noPreview")}</p>
                </div>
              )}
            </div>
            {effectivePreview && (
              <div className="stat-tiles">
                <div><small>{t("statRooms")}</small><b>{effectivePreview.rooms.length}</b></div>
                <div><small>{t("statBedrooms")}</small><b>{bedrooms}</b></div>
                <div><small>{t("statDoors")}</small><b>{doors}</b></div>
              </div>
            )}
            <button
              type="button"
              className="btn-pill primary large nh-side-create-btn"
              disabled={busy}
              data-testid="newhome-side-create-btn"
              onClick={() => void doSubmit()}
            >
              <span>{busy ? t("creatingHome") : EL.primaryCreateBtn[lang]}</span>
              <Icon name="arrow" />
            </button>
            {isGuestOrFactory && !authLoading && (
              <p className="nh-guest-preview-note" data-testid="newhome-guest-preview-note">
                {EL.guestPreviewHint[lang]}
              </p>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
