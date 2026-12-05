"use client";

// 新增房屋：户型 → 位置和送货 → 第一个方案（可跳过），建好后直接进工作台。
import { useEffect, useMemo, useState } from "react";
import { tr } from "@/lib/home/electric/labels"; // Stage 11
import {
  ESTATE_FLOORPLANS,
  ESTATE_REGION_LABEL,
  searchEstateFloorplans,
  type EstateFloorplanEntry,
  type EstateRegion,
} from "@/lib/home/estateLibrary"; // Stage 11
import { isDomesticMarket, MARKETS } from "@/lib/home/markets";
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
} from "@/lib/home/levels"; // Villa Stage A
import { DEFAULT_ACCESS, type ClimateZone, type Floorplan, type Household, type ImportedFloorplan, type RenovationStatus, type Units } from "@/lib/home/types";
import { markPendingBuildAnim } from "@/lib/home/buildAnim";
import { STARTER_STYLES, type Occupants } from "@/lib/home/starter";
import { defaultUnits, fmtArea, inputOf, inputRange, inputUnit, metresFrom } from "@/lib/home/units";
import { FloorplanImport } from "./PlanTools";
import { HouseholdFields } from "./Household";
import { NorthArrow } from "./NorthArrow";
import { Kanshan } from "./Kanshan";
import { SegmentedTabs } from "./PanelPrimitives"; // Stage 11
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, count, toOutline, useLang } from "./ui";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth } from "@/components/auth/AuthProvider";
import { redirectAfterPrivateLogout } from "@/lib/authSync";

// Stage 11: Searchable Estate Floorplan Library UI labels (4 languages)
const EL = {
  tabLibrary: tr("Estate Floorplan Library", "小区户型库", "屋苑戶型庫", "物件間取りライブラリ"),
  tabQuick: tr("Upload / Quick Samples", "上传图纸 / 快捷样板", "上傳圖紙 / 快捷樣板", "図面アップロード・サンプル"),
  searchPh: tr("Search estate, city, keyword (e.g. 143, BTO, Tokyo, Loft)…", "搜索小区、城市或关键词（如：143、横厅、万科、BTO、Loft、东京）…", "搜尋屋苑、城市或關鍵字（如：143、橫廳、太古城、BTO、Loft）…", "物件名・都市・キーワード検索（例：143, BTO, 2LDK, Loft）…"),
  allBeds: tr("Any BR", "不限房型", "不限房型", "間取り不問"),
  bedN: tr("BR", "房", "房", "寝室"),
  bed4p: tr("4BR+", "4房+", "4房+", "4寝室+"),
  areaAll: tr("Any area", "不限面积", "不限面積", "面積不問"),
  areaS: tr("< 75 m²", "75㎡ 以下", "75㎡ 以下", "75㎡ 未満"),
  areaM: tr("75–110 m²", "75–110㎡", "75–110㎡", "75〜110㎡"),
  areaL: tr("110–140 m²", "110–140㎡", "110–140㎡", "110〜140㎡"),
  areaXL: tr("140 m²+", "140㎡ 以上", "140㎡ 以上", "140㎡ 以上"),
  matchCount: tr("layouts matched", "套匹配户型", "套匹配戶型", "件の間取りが一致"),
  noMatches: tr("No estate floorplans matched your filters. Try clearing the keyword or switching region.", "没有找到匹配的小区户型，试试清空关键词或切换区域筛选。", "沒有找到匹配的屋苑戶型，試試清空關鍵字或切換區域篩選。", "条件に一致する間取りが見つかりません。キーワードや地域を緩めてお試しください。"),
  reset: tr("Reset filters", "重置筛选", "重設篩選", "条件をリセット"),
  selected: tr("Selected", "已选用", "已選用", "選択中"),
  // Villa Stage A: Building Type Selector, Villa Template Gallery & Per-Floor Custom Upload
  btypeLabel: tr("Residence Type", "住宅形态", "住宅形態", "住まいタイプ"),
  btApartment: tr("Apartment", "平层公寓", "平層公寓", "マンション"),
  btDuplex: tr("Duplex / Loft", "复式跃层", "複式躍層", "メゾネット"),
  btTownhouse: tr("Townhouse", "联排别墅", "聯排別墅", "タウンハウス"),
  btVilla: tr("Detached Villa", "独栋别墅", "獨棟別墅", "一戸建てヴィラ"),
  btIkkodate: tr("Japan Ikkodate", "日本一户建", "日本一戶建", "日本一戸建て"),
  villaGalleryTitle: tr("Multi-Story Villa & Japan Ikkodate Templates", "多层别墅与日本一户建样板库", "多層別墅與日本一戶建樣板庫", "多層ヴィラ・日本一戸建てテンプレート"),
  villaGalleryHint: tr("1-click loads all storeys, staircases, double-height voids, exterior features & zero-clipping furniture.", "一键载入全屋多层户型、楼梯、挑空中庭、庭院外立面与零穿模家具定制柜。", "一鍵載入全屋多層戶型、樓梯、挑空中庭、庭院外立面與零穿模傢俬訂造櫃。", "ワンクリックで全階間取り・階段・吹き抜け・外構・家具配置を一括生成します。"),
  perFloorTitle: tr("Per-Floor Custom Floorplan Upload", "逐层上传自定义户型图", "逐層上傳自訂戶型圖", "階別カスタム間取り図アップロード"),
  perFloorHint: tr("Upload separate floorplan drawings (JPG / JPEG / PNG / WebP / PDF / DXF) for B1, 1F, 2F, 3F and set each floor's ceiling height.", "可为 B1 / 1F / 2F / 3F 分别上传独立平面图（JPG / JPEG / PNG / WebP / PDF / DXF）并设置每层层高。", "可為 B1 / 1F / 2F / 3F 分別上傳獨立平面圖（JPG / JPEG / PNG / WebP / PDF / DXF）並設定每層樓高。", "B1・1F・2F・3Fごとに別々の間取り図（JPG・JPEG・PNG・WebP・PDF・DXF）と天井高を設定できます。"),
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
  modeTemplate: tr("Villa Templates", "样板一键开局", "樣板一鍵開局", "テンプレートから選ぶ"),
  modeCustomFloors: tr("Per-Floor Upload", "逐层上传图纸", "逐層上傳圖紙", "階別に図面アップロード"),
  // Mainland China (CN) domestic domain selectors in Step 2
  cnRenoStatusLabel: tr("Property Status", "房屋现状", "房屋現狀", "物件状態"),
  cnRenoRough: tr("Bare Shell (毛坯房)", "毛坯房", "毛坯房", "スケルトン（毛坯）"),
  cnRenoSemiFitted: tr("Fitted Upgrade (精装微改)", "精装微改", "精裝微改", "内装済微改修"),
  cnRenoResale: tr("Resale Remodel (二手老房)", "二手老房翻新", "二手舊樓翻新", "中古リノベ"),
  cnClimateLabel: tr("Climate Zone", "所在气候区", "所在氣候區", "気候区分"),
  cnClimateSouth: tr("South Humid (南方梅雨回南天)", "南方梅雨回南天", "南方梅雨回南天", "南部多湿（梅雨）"),
  cnClimateNorth: tr("North Heated Dry (北方供暖干燥)", "北方供暖干燥", "北方供暖乾燥", "北部暖房乾燥"),
  cnClimateTemperate: tr("Temperate (温和气候)", "温和气候", "溫和氣候", "温暖気候"),
  cnHomeNamePh: tr("e.g. Shenzhen Nanshan 3-Bed", "例如：深圳南山三房 / 杭州西湖叠墅", "例如：深圳南山三房 / 杭州叠墅", "例：深圳南山 3LDK"),
  cnAfterCreate2: tr(
    "Whole-home RMB budget: Foshan ex-factory price, domestic dedicated-line delivery & installation, 0% export duty.",
    "全屋总预算：佛山工厂出厂价、国内专线物流与上门安装，人民币直结 0 关税。",
    "全屋總預算：佛山工廠出廠價、國內專線物流與上門安裝，人民幣直結 0 關稅。",
    "家全体の人民元総額：仏山工場出荷価格・中国国内専用便搬入・設置費込み（輸出関税ゼロ）。",
  ),
};

type PlanTab = "library" | "quick";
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
  // Compute cumulative elevations anchored at 1F (levelIndex === 0 -> elevationM = 0)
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

type FpSummary = { id: string; name: Record<string, string>; market?: string; area: number; bedrooms: number };
type EstateSummary = { id: string; market: string; kind: string; name: Record<string, string>; town: Record<string, string>; keys: string; moveIn: string; households: number; layouts: { floorplanId: string; flatType: Record<string, string>; units: number }[] };
type Choice = { kind: "sample"; id: string } | { kind: "import"; plan: ImportedFloorplan } | { kind: "later" };

export default function NewHome() {
  const [lang, setLang, t] = useLang();
  const { handleAuthRequired } = useAuth();
  const [samples, setSamples] = useState<FpSummary[]>([]);
  const [choice, setChoice] = useState<Choice>({ kind: "sample", id: "sg-hdb-4rm" });
  const [preview, setPreview] = useState<Floorplan | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importInitialFile, setImportInitialFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [market, setMarket] = useState("SG");
  const [renovationStatus, setRenovationStatus] = useState<RenovationStatus>("rough");
  const [climateZone, setClimateZone] = useState<ClimateZone>("south_humid");
  // 送货尺寸存米，输入框按单位显示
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
  const [error, setError] = useState("");
  const [qsOn, setQsOn] = useState(false);
  const [qsOcc, setQsOcc] = useState<Occupants>("couple");
  const [qsStyle, setQsStyle] = useState("japandi");
  const [qsBudget, setQsBudget] = useState("");
  // Stage 11: Searchable Estate Floorplan Library state
  const [planTab, setPlanTab] = useState<PlanTab>("library");
  const [libQuery, setLibQuery] = useState("");
  const [libRegion, setLibRegion] = useState<EstateRegion | "ALL">("ALL");
  const [libBeds, setLibBeds] = useState<number | "all" | "4+">("all");
  const [libArea, setLibArea] = useState<AreaBand>("all");
  // Villa Stage A: Building type, built-in multi-story templates & per-floor custom floorplan upload
  const [buildingType, setBuildingType] = useState<BuildingType>("apartment");
  const [villaSourceMode, setVillaSourceMode] = useState<VillaSourceMode>("template");
  const [selectedVillaId, setSelectedVillaId] = useState<string | null>(null);
  const [previewLevelIdx, setPreviewLevelIdx] = useState<number>(0);
  const [customFloors, setCustomFloors] = useState<CustomFloorDraft[]>(() => defaultDraftFloorsFor("villa"));
  const [activeFloorTab, setActiveFloorTab] = useState<number>(0);
  const [importTargetLevel, setImportTargetLevel] = useState<number | null>(null);
  const [dropHoverTarget, setDropHoverTarget] = useState<"single" | number | null>(null);

  const isMultiStory = buildingType !== "apartment";
  const activeVillaTemplate = useMemo(
    () => (selectedVillaId ? findVillaTemplate(selectedVillaId) ?? null : null),
    [selectedVillaId],
  );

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
      region: libRegion,
      bedrooms: libBeds,
      ...areaRange,
    });
  }, [libQuery, libRegion, libBeds, libArea]);

  function pickLibraryEntry(entry: EstateFloorplanEntry) {
    setEstateId(null);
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
  }

  function pickVillaTemplate(tpl: VillaTemplate) {
    setEstateId(null);
    setSelectedVillaId(tpl.id);
    setVillaSourceMode("template");
    setChoice({ kind: "sample", id: tpl.id });
    setPreviewLevelIdx(0);
    setPreview(tpl.baseFloorplan);
    setProject(tpl.name[lang]);
    if (MARKETS.some((m) => m.code === tpl.market)) setMarket(tpl.market);
  }

  function handleSelectBuildingType(next: BuildingType) {
    setBuildingType(next);
    if (next === "apartment") {
      if (selectedVillaId) {
        setSelectedVillaId(null);
        setChoice({ kind: "sample", id: "sg-hdb-4rm" });
      }
      return;
    }
    setCustomFloors((prev) => (prev.some((f) => f.plan) ? prev : defaultDraftFloorsFor(next)));
    setActiveFloorTab(0);
    // Auto-preselect the most relevant multi-story villa template for the selected building type
    const preferred =
      VILLA_TEMPLATES.find((t) => t.buildingType === next) ??
      (next === "duplex" ? VILLA_TEMPLATES[1] : VILLA_TEMPLATES[0]);
    if (villaSourceMode === "template" && preferred) {
      pickVillaTemplate(preferred);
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

  useEffect(() => {
    fetch("/api/estates").then((r) => r.json()).then((list: EstateSummary[]) => {
      setEstates(list);
      // 从同楼盘社群页「加入」过来：?estate=<id>
      const pre = new URLSearchParams(location.search).get("estate");
      const e = list.find((x) => x.id === pre);
      if (e) pickEstate(e, e.layouts[0].floorplanId);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch("/api/floorplan?list=1").then((r) => r.json()).then((list: FpSummary[]) => setSamples(list)).catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (choice.kind === "import") return setPreview(choice.plan);
    if (choice.kind === "later") return setPreview(null);
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(choice.id)}`, { signal: controller.signal }).then((r) => r.json()).then(setPreview).catch(() => {});
    return () => controller.abort();
  }, [choice]);

  function pickEstate(e: EstateSummary, floorplanId: string) {
    setEstateId(e.id);
    setChoice({ kind: "sample", id: floorplanId });
    setMarket(e.market);
    setProject(e.name.en);
    setMoveIn(e.moveIn);
  }

  function pickSample(s: FpSummary) {
    setEstateId(null);
    setChoice({ kind: "sample", id: s.id });
    if (s.market && MARKETS.some((m) => m.code === s.market)) setMarket(s.market);
  }

  async function doSubmit() {
    setBusy(true);
    setError("");
    try {
      const useCustomMultiFloor = isMultiStory && villaSourceMode === "custom_floors";
      const groundDraft = customFloors.find((f) => f.levelIndex === 0 && f.plan) ?? customFloors.find((f) => f.plan);
      const customLevels = useCustomMultiFloor ? buildCustomLevelsPayload(buildingType, customFloors) : undefined;
      const effectiveImported = useCustomMultiFloor
        ? groundDraft?.plan
        : choice.kind === "import"
          ? choice.plan
          : undefined;
      const effectiveVillaId = !useCustomMultiFloor
        ? (selectedVillaId ?? (choice.kind === "sample" && findVillaTemplate(choice.id) ? choice.id : undefined))
        : undefined;
      const effectiveFloorplanId = effectiveImported
        ? null
        : useCustomMultiFloor
          ? null
          : effectiveVillaId ?? (choice.kind === "sample" ? choice.id : null);

      const res = await fetch("/api/homes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(), market, lang,
          floorplanId: effectiveFloorplanId,
          importedFloorplan: effectiveImported,
          ...(effectiveVillaId ? { villaTemplateId: effectiveVillaId } : {}),
          ...(customLevels ? { initialLevels: customLevels } : {}),
          access, units, household, north,
          ...(isDomesticMarket(market) ? { renovationStatus, climateZone } : {}),
          moveIn: moveIn || undefined, project: project.trim() || undefined,
          estateId: estateId && choice.kind === "sample" && !effectiveVillaId && !useCustomMultiFloor ? estateId : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, data, {
          actionLabel: "创建更多房屋方案",
          onAuthed: () => {
            void doSubmit();
          },
        })
      ) {
        setBusy(false);
        return;
      }
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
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
          return;
        }
      }
      try {
        if (brief.trim()) sessionStorage.setItem(BRIEF_KEY(data.design.id), brief.trim());
      } catch {}
      if (effectiveImported) markPendingBuildAnim(data.design.id);
      location.href = `/h/${data.home.id}?plan=${data.design.id}${effectiveImported ? "&buildAnim=1" : ""}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    await doSubmit();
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

  return (
    <div className="page">
      {importOpen && (
        <FloorplanImport lang={lang} units={units} initialFile={importInitialFile} onClose={() => { setImportOpen(false); setImportTargetLevel(null); setImportInitialFile(null); }} onSave={async (plan) => {
          if (importTargetLevel !== null) {
            setCustomFloors((prev) =>
              prev.map((f) => (f.levelIndex === importTargetLevel ? { ...f, plan, fileName: plan.name[lang] || plan.source } : f)),
            );
            setImportTargetLevel(null);
            setImportInitialFile(null);
            setImportOpen(false);
            return true;
          }
          setChoice({ kind: "import", plan });
          setImportInitialFile(null);
          setImportOpen(false);
          return true;
        }} />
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
            privateRoute
            onAfterLogout={() => {
              redirectAfterPrivateLogout(window.location.pathname);
            }}
          />
        </div>
      </header>

      <main className="page-main new-home">
        <form className="new-home-form" onSubmit={submit}>
          <div>
            <h1 className="display">{t("newHomeTitle")}</h1>
            <p className="lead">{t("newHomeLead")}</p>
          </div>

          <section className="soft-card step" aria-labelledby="step1">
            <div className="step-head"><span className="step-no">1</span><h2 id="step1">{t("stepPlan")}</h2></div>
            {/* Villa Stage A: Residence Type Selector (平层公寓 | 复式跃层 | 联排别墅 | 独栋别墅 | 日本一户建) */}
            <div className="btype-bar" role="group" aria-label={EL.btypeLabel[lang]} data-testid="building-type-selector">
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

            {isMultiStory ? (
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
                    <div className="sample-grid villa-tpl-grid">
                      {VILLA_TEMPLATES.map((tpl) => {
                        const picked = selectedVillaId === tpl.id;
                        return (
                          <button
                            key={tpl.id}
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
                            {picked && <span className="chip ok estate-picked-badge">✓ {EL.selected[lang]}</span>}
                          </button>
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
                            onDragOver={(e) => { e.preventDefault(); setDropHoverTarget(activeDraftFloor.levelIndex); }}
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
            <>
            {/* Stage 11: Searchable Estate Floorplan Library ("小区户型库") vs Upload/Quick Samples */}
            <SegmentedTabs
              value={planTab}
              onChange={setPlanTab}
              ariaLabel={t("stepPlan")}
              compact
              items={[
                { id: "library", label: EL.tabLibrary[lang], badge: ESTATE_FLOORPLANS.length, testId: "newhome-tab-library" },
                { id: "quick", label: EL.tabQuick[lang], testId: "newhome-tab-quick" },
              ]}
            />

            {planTab === "library" ? (
              <div className="estate-lib" data-testid="estate-floorplan-library">
                <div className="estate-lib-search">
                  <input
                    type="search"
                    value={libQuery}
                    placeholder={EL.searchPh[lang]}
                    aria-label={EL.tabLibrary[lang]}
                    data-testid="estate-lib-search-input"
                    onChange={(e) => setLibQuery(e.target.value)}
                  />
                  <select
                    value={libArea}
                    aria-label={EL.areaAll[lang]}
                    data-testid="estate-lib-area-select"
                    onChange={(e) => setLibArea(e.target.value as AreaBand)}
                  >
                    <option value="all">{EL.areaAll[lang]}</option>
                    <option value="s">{EL.areaS[lang]}</option>
                    <option value="m">{EL.areaM[lang]}</option>
                    <option value="l">{EL.areaL[lang]}</option>
                    <option value="xl">{EL.areaXL[lang]}</option>
                  </select>
                </div>

                <div className="estate-lib-filters">
                  <div className="chip-row" role="group" aria-label="region">
                    {(["ALL", "SG", "CN", "HK", "JP", "AU", "US"] as const).map((reg) => (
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
                    <span className="muted tiny estate-lib-count" data-testid="estate-lib-count">
                      {filteredEstatePlans.length} {EL.matchCount[lang]}
                    </span>
                  </div>
                </div>

                {filteredEstatePlans.length === 0 ? (
                  <div className="estate-lib-empty">
                    <p className="muted small">{EL.noMatches[lang]}</p>
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      onClick={() => { setLibQuery(""); setLibRegion("ALL"); setLibBeds("all"); setLibArea("all"); }}
                    >
                      {EL.reset[lang]}
                    </button>
                  </div>
                ) : (
                  <div className="sample-grid estate-lib-grid">
                    {filteredEstatePlans.map((entry) => {
                      const picked = choice.kind === "sample" && choice.id === entry.id;
                      return (
                        <button
                          key={entry.id}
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
                          <small className="estate-lib-tag">{entry.layoutTag[lang]} · {entry.city[lang]}</small>
                          <small className="muted">{entry.highlights[lang]}</small>
                          {picked && <span className="chip ok estate-picked-badge">✓ {EL.selected[lang]}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                {estates.length > 0 && (
                  <div className="estate-pick">
                    <b>{t("estateTitle")}</b>
                    <small className="muted">{t("estateHint")}</small>
                    <div className="sample-grid">
                      {estates.map((e) => (
                        <div key={e.id} className="sample estate-card" aria-current={estateId === e.id}>
                          <b>{e.name[lang]}</b>
                          <small>{[e.town[lang], e.kind, `${t("estateKeys")} ${e.keys}`, e.households ? `${e.households} ${t("estateHouseholds")}` : null].filter(Boolean).join(" · ")}</small>
                          <span className="chip-row">
                            {e.layouts.map((l) => (
                              <button key={l.floorplanId} type="button" className="chip-btn" aria-pressed={estateId === e.id && choice.kind === "sample" && choice.id === l.floorplanId} onClick={() => pickEstate(e, l.floorplanId)}>
                                {l.flatType[lang]}
                              </button>
                            ))}
                          </span>
                        </div>
                      ))}
                    </div>
                    {estateId && (
                      <button type="button" className="link-btn small" onClick={() => setEstateId(null)}>{t("estateNone")}</button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className={`drop-zone${choice.kind === "import" ? " done" : ""}${dropHoverTarget === "single" ? " over" : ""}`}
                  data-testid="newhome-upload-plan-btn"
                  onDragOver={(e) => { e.preventDefault(); setDropHoverTarget("single"); }}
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
                  <span className="drop-icon" aria-hidden="true">
                    <svg width="24" height="24" viewBox="0 0 28 28" fill="none">
                      <rect x="3" y="5" width="22" height="18" rx="4" fill="#EFF6FF" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M3 12h7v11" stroke="#93C5FD" strokeWidth="1.4" />
                      <path d="M14 19V11.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                      <path d="m10.5 14.5 3.5-3.5 3.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span className="drop-copy">
                    <b>{choice.kind === "import" ? `${t("imported")} · ${choice.plan.name[lang]}` : t("dropPlan")}</b>
                    <small>{t("dropPlanHint")}</small>
                  </span>
                  <span className="drop-cta-pill">
                    {choice.kind === "import" ? EL.replaceActionPill[lang] : EL.uploadActionPill[lang]}
                  </span>
                </button>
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
              </>
            )}
            </>
            )}
          </section>

          <section className="soft-card step" aria-labelledby="step2">
            <div className="step-head"><span className="step-no">2</span><h2 id="step2">{t("stepPlace")}</h2></div>
            <div className="field-grid">
              <label className="field">
                <span>{t("homeName")}</span>
                <input value={name} maxLength={60} placeholder={isDomesticMarket(market) ? EL.cnHomeNamePh[lang] : t("homeNamePh")} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="field">
                <span>{t("shipTo")}</span>
                <select value={market} onChange={(e) => setMarket(e.target.value)}>
                  {MARKETS.map((m) => <option key={m.code} value={m.code}>{m.name[lang]} · {m.currency}</option>)}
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
                <span>{t("moveIn")} <small className="muted">· {t("optional")}</small></span>
                <input type="date" value={moveIn} onChange={(e) => setMoveIn(e.target.value)} />
              </label>
              <label className="field">
                <span>{t(isDomesticMarket(market) ? "projectCn" : "project")} <small className="muted">· {t("optional")}</small></span>
                <input value={project} maxLength={80} placeholder={t(isDomesticMarket(market) ? "projectPhCn" : "projectPh")} onChange={(e) => setProject(e.target.value)} />
              </label>
            </div>
            {isDomesticMarket(market) && (
              <div
                className="cn-domain-selectors"
                data-testid="cn-domain-selectors"
                style={{ display: "grid", gap: 10, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line, rgba(0,0,0,0.08))" }}
              >
                <div style={{ display: "grid", gap: 6 }} role="group" aria-label={EL.cnRenoStatusLabel[lang]} data-testid="cn-renovation-status-row">
                  <span className="muted tiny">{EL.cnRenoStatusLabel[lang]}</span>
                  <div className="chip-row" style={{ flexWrap: "wrap" }}>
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
            <div className="measure-grid">
              {(["doorW", "liftDoorW", "liftDepth"] as const).map((k) => (
                <label key={k} className="measure">
                  <span>{t(k)}</span>
                  <span className="measure-value">
                    <input type="number" {...inputRange(units)} value={inputOf(access[k], units)} onChange={(e) => setAccess((a) => ({ ...a, [k]: metresFrom(Number(e.target.value), units) }))} />
                    <small>{inputUnit(units)}</small>
                  </span>
                </label>
              ))}
            </div>
            <p className="hint">{t("accessHint")}</p>
          </section>

          <section className="soft-card step" aria-labelledby="step3">
            <div className="step-head"><span className="step-no muted-no">3</span><h2 id="step3">{t("stepBrief")}</h2><span className="muted small">{t("optional")}</span></div>
            <button type="button" className="link-btn small" aria-pressed={qsOn} onClick={() => setQsOn(!qsOn)}>{t("quickStart")}</button>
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
                    <button key={c} type="button" className="chip-btn" onClick={() => setBrief((b) => (b.includes(c) ? b : `${b.trim()}${b.trim() ? lang === "en" ? ", " : "，" : ""}${c}`))}>{c}</button>
                  ))}
                </div>
              </>
            )}
            <div className="household-step">
              <b className="small">{t("household")}</b>
              <small className="muted">{t("householdHint")}</small>
              <HouseholdFields value={household} onChange={setHousehold} t={t} lang={lang} />
            </div>
          </section>

          {error && <p className="error" role="alert">{error}</p>}
          <div className="form-actions">
            <a className="btn-pill ghost large" href="/">{t("cancel")}</a>
            <button className="btn-pill primary large" disabled={busy}>
              {busy ? t("creatingHome") : t("createHome")} <Icon name="arrow" />
            </button>
          </div>
        </form>

        <aside className="new-home-side" aria-label={t("preview")}>
          <div className="dark-card plan-preview">
            <div className="row-between">
              <b className="serif">{t("preview")}</b>
              {effectivePreview && <span className="chip ok">{count(effectivePreview.rooms.length, t("roomsN"), lang)} · {fmtArea(toOutline(effectivePreview).area, units)}</span>}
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
              {effectivePreview ? <PlanOutlineSvg outline={toOutline(effectivePreview)} label={effectivePreview.name[lang]} /> : <div className="preview-empty"><Kanshan mood="idle" size={96} /><p>{t("noPreview")}</p></div>}
              {effectivePreview && <NorthArrow deg={north} lang={lang} onChange={(d) => setNorth(d ?? undefined)} />}
            </div>
            {effectivePreview && (
              <div className="stat-tiles">
                <div><small>{t("statRooms")}</small><b>{effectivePreview.rooms.length}</b></div>
                <div><small>{t("statBedrooms")}</small><b>{bedrooms}</b></div>
                <div><small>{t("statDoors")}</small><b>{doors}</b></div>
              </div>
            )}
          </div>
          <div className="soft-card next-steps">
            <b className="serif">{t("afterCreate")}</b>
            <ol>
              <li>{t("afterCreate1")}</li>
              <li>{isDomesticMarket(market) ? EL.cnAfterCreate2[lang] : t("afterCreate2")}</li>
              <li>{t("afterCreate3")}</li>
            </ol>
          </div>
        </aside>
      </main>
    </div>
  );
}
