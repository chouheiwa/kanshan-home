"use client";

// 房屋工作台（Option A · 暖木画廊全幅沉浸画布工作台）：
// 顶部单行极简栏 + 左侧 5+1 业主心智工具轨 + 全幅 3D/2D/720°/效果图主画布 + 右侧可收起上下文属性抽屉 + 底部浮动看山师傅 AI 副驾。
import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { T, TOOL_LABEL, starters } from "./i18n";
import type { Access } from "@/lib/home/types";
import { electricalPlan } from "@/lib/home/electric/plan";
import { defaultElectric } from "@/lib/home/electric/settings";
import { CLASS_COLOUR, CLASS_LABEL } from "@/lib/home/electric/labels";
import { heatingPlan } from "@/lib/home/heating"; // Stage 2
import { computeHvacPlan } from "@/lib/home/hvac"; // Item #160
import { plumbingPlan } from "@/lib/home/plumbing/plan";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import { buildMepBom } from "@/lib/home/mepBom";
import { MEP_REGIONAL_STANDARDS, resolveMepStandard } from "@/lib/home/mep/standards";
import { WIFI_TOPOLOGY_META } from "@/lib/home/mep/wifiHeatmap";
import { computeThemeCostBreakdown } from "@/lib/home/themes/apply";
import { getStyleTheme } from "@/lib/home/themes/presets";
import type { StyleThemeId } from "@/lib/home/themes/types";
import { buildCabinetBom, CABINET_KIND_LABEL, collectCabinetMepPoints } from "@/lib/home/cabinet";
import { roomInterior } from "@/lib/home/geometry";
import { isUploadedImportedFloorplan } from "@/lib/home/importPlan";
import { detectMepCrossings } from "@/lib/home/mep/crossings";
import { detectMepFurnitureConflicts } from "@/lib/home/mep/conflicts";
import { buildMepInspectorSpec, type PowerConduitStyle } from "@/lib/home/mep/parallelRouting";
import type { MepSubTab } from "./ElectricalPanel";
import { DEFAULT_MEP_VISIBLE, type MepVisibleSystems } from "@/lib/home/mep/visibility";
import {
  createInitialSceneLoadingState,
  transitionSceneLoading,
  type SceneLoadingState,
} from "@/lib/home/sceneLoading";
import { BlueprintStageFallback } from "./BlueprintStageFallback";
import { ZhihuSignals } from "./ZhihuBits";
import { ZhihuSharePostModal } from "./ZhihuSharePostModal";
import { AccessCard, AdvisoryCard, ComparePlans, HomeVr } from "./StudioCards";
import { Bubble } from "./ChatBubble";
import { FeedbackWidget } from "./Feedback";
import { QuoteGloss } from "./QuoteGloss";
import { PanelHeader, SegmentedTabs } from "./PanelPrimitives";
import { explainBudget } from "@/lib/home/budgetExplain";
import { getMarketNotes, isDomesticMarket } from "@/lib/home/markets";
import { NUMERIC_GUARD_TRACE_NAME } from "@/lib/numericGuard";
import type { CitationAuditSummary } from "@/lib/evidence";
import { dedupeChatArtifacts } from "@/lib/home/conversation";
import { ROUTING_MODES, type AgentEvent, type Budget, type CatalogItem, type ChatArtifact, type ComplianceIssue, type Design, type Finishes, type Floorplan, type ImportedFloorplan, type Lang, type Market, type MepRegionCode, type Placement, type RoutingMode, type ToolTrace, type UtilityPoint, type WifiTopology } from "@/lib/home/types";
import type { TilingSettings } from "@/lib/home/tiling/types";
import type { CabinetSettings, CabinetSpec } from "@/lib/home/cabinet/types"; // Stage 3
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5
import {
  addCustomLight,
  createCustomLight,
  defaultLightingSettings,
  type CustomLightKind,
  type LightingSettings,
} from "@/lib/home/lighting"; // Stage 6 + Item #169
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Stage 8
import type { RoomWallElevation } from "@/lib/home/elevations"; // Item #170
import {
  autoNameCameraBookmark,
  generateDefaultTourKeyframes,
  generateRecommendedBookmarks,
  sampleKeyframeTrajectory,
  type CameraBookmark,
} from "@/lib/home/cameraPresets"; // Item #170
import type { LiveCameraPose } from "./Scene3D"; // Item #170
import type { LevelsSettings, LevelViewMode } from "@/lib/home/levels/types"; // Stage 8 + Villa B-1
import type { ConstructionCommandState, Stage3DLinkAction } from "@/lib/home/constructionTypes";
import {
  getRenovationPhaseMeta,
  isPlacementVisibleInStage,
  RENOVATION_PHASES,
  STAGE_TO_3D_VIEW_LINK,
  type HouseStage,
} from "@/lib/home/renovationStages";
import {
  MOBILE_BANNER_COPY,
  type MobileDockOverlay,
} from "@/lib/home/mobileStudioToolbar";
import { MobileCanvasCapsule, MobileCanvasOverlays } from "./MobileCanvasDock";
import type { ConstructionTab } from "./ConstructionCommandPanel";
import {
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  getEffectiveLevelIndex,
  resolveLevelFloorplan,
} from "@/lib/home/levels/multiLevel"; // Villa Stage B-1
import type { RenovationSettings } from "@/lib/home/renovation/types"; // Stage 11
import { emptyRenovationSettings } from "@/lib/home/renovation/decorAdvanced";
import { STRUCTURAL_LEGEND_COPY } from "@/lib/home/structuralGuard";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import { BRIEF_KEY, Brand, Icon, LangSwitch, PlanOutlineSvg, checkLabel, count, detectClientLang, displayHomeName, money, readSavedLang, rememberLang, useLang, type IconName } from "./ui";
import { BudgetExtras, FreightQuoteCard, PoolCard, QuotesCard, SetMatchCard, SimilarCard, TimelineCard, freightLabel } from "./Flow";
import { GlossaryCard, gloss } from "./Gloss";
import { HouseholdCard } from "./Household";
import { PetHomePanel } from "./PetHomePanel";
import {
  applyPetFriendlyLayout,
  auditPetFriendlyHome,
  defaultPetHomeSettings,
  type PetAuditCheck,
  type PetHomeSettings,
} from "@/lib/home/petHome";
import { NorthArrow } from "./NorthArrow";
import { Kanshan } from "./Kanshan";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth, type AuthSuccessMeta } from "@/components/auth/AuthProvider";
import type { AuthIntentScenario } from "@/lib/authGrowth";
import type { AuthUser } from "@/lib/auth";
import { redirectAfterPrivateLogout } from "@/lib/authSync";
import { useActionDialog } from "./ActionDialog";
import { fmtArea, fmtDims, fmtVolume, unitsOf } from "@/lib/home/units";
import { issueKey, suggestFixes } from "@/lib/home/fixes";
import type { Household, Units } from "@/lib/home/types";
// Demo Mode
import {
  DEMO_BARE_SHELL_META,
  DEMO_HANDOVER_SUGGESTIONS,
  DEMO_INTERACTIVE_AGENT_COMMANDS,
  DEMO_STYLE_CYCLE_IDS,
  DEMO_TRUSTED_AI_STAGES,
  buildConversationalDemoBundle,
  buildConversationalDemoState,
  createInitialDemoState,
  demoTurnFromStepIndex,
  describeDemoSunHour,
  enrichDesignForDemo,
  getDemoAgentScenario,
  getDemoStep,
  interpolateDemoTemplate,
  jumpToDemoStep,
  nextDemoStep,
  parseDemoStepParam,
  prevDemoStep,
  resetDemoToBareShell,
  resolveDemoVisualStage,
  selectConversationalDemoState,
  shouldAutoStartDemo,
  stripDemoQuery,
  toggleDemoPlay,
  type DemoAgentScenarioId,
  type DemoEnrichOverrides,
  type DemoPlaybackState,
  type DemoTurnNumber,
  type DemoVisualStage,
} from "@/lib/home/demoScript";
import {
  buildPlacementChoreography,
  diffNewPlacementIds,
  type PlacementArrivalSpec,
  type PlacementNarrationBeat,
  type PlacementSpeed,
} from "@/lib/home/placementChoreography";
import { DemoDirector } from "./DemoDirector";
import { DemoH3ShowcaseStage } from "./DemoH3ShowcaseStage";
import { DemoSpotlight } from "./DemoSpotlight";
// Stage 9: Global Multi-Module Undo/Redo, Canvas Direct Manipulation & Custom Asset Upload
import {
  canRedo as historyCanRedo,
  canUndo as historyCanUndo,
  createHistory,
  DEFAULT_MAX_HISTORY,
  pushSnapshot,
  redo as historyRedo,
  snapshotFromDesign,
  snapshotKey,
  undo as historyUndo,
  type DesignSnapshot,
  type HistoryState,
} from "@/lib/home/history";
import { analyzeFengshui } from "@/lib/home/fengshui"; // 格局风水确定性引擎
import {
  auditKidsRoomSafety,
  buildKidsRoomFactorySummary,
  defaultKidsRoomSettings,
  evolveKidsRoomLayout,
  listKidsCandidateRooms,
  mergeKidsRoomSettings,
  resolveEffectiveKidsStyle,
  resolveKidsRoomPalette,
  type KidsRoomSettings,
  type KidsSafetyCheck,
  type KidsStage,
  type KidsStyleKey,
  type KidsThemeId,
} from "@/lib/home/kidsRoom"; // 成长型儿童房引擎
import {
  auditWholeHomeChildSafety,
  defaultWholeHomeSafetyState,
  type EcoMaterialId,
  type WholeHomeSafetyCheck,
  type WholeHomeSafetyCheckId,
  type WholeHomeSafetyState,
} from "@/lib/home/wholeHomeChildSafety"; // Item #161 全屋适娃安全 3D 体检
import {
  buildDemoAirQualitySettings,
  summarizeAirQuality,
  type AirQualityRecord,
  type AirQualitySettings,
  type RoomAirSummary,
} from "@/lib/home/airQuality"; // Item #161 完工环保空气（甲醛/TVOC）监测
import type { KidsPanelSubTab } from "./KidsRoomPanel";
import { evaluateFurnitureFit, getEffectivePlacementSize, getFurnitureSizePresets, type CustomSize } from "@/lib/home/furnitureSizing"; // 家具卖场尺码模拟器
import { FurnitureSizerPopover } from "./FurnitureSizerPopover";
import { customAssetToCatalogItem, type CustomAssetsState } from "@/lib/home/customAssets";
import { CanvasContextBar, type CanvasSelection } from "./CanvasContextBar";
import { FirstPersonHUD } from "./FirstPersonHUD";
import type { VirtualPadState, WalkSpawnRequest, WalkTelemetry } from "./FirstPersonController";
import type { CameraFocusTarget, RoomSnapshotCaptureFn, WholeHouseTourCaptureFn } from "./Scene3D";
import type { LaserMeasureLine } from "@/lib/home/measure";
import {
  SURFACE_MATERIALS,
  applyFloorSurface,
  applyRoomAllWalls,
  applyWallSurface,
  emptySurfaceFinishes,
  eyedropSurfaceMaterial,
  findSurfaceMaterial,
  formatSurfaceMaterialName,
  type SurfaceFinishesState,
} from "@/lib/home/surfaceBrush";
import { extractEditableWalls, mergeRoomsAcrossWall, toManualImportedFloorplan, type EditableWall } from "@/lib/home/wallEdit";
import { captureStageCanvasDataUrl } from "@/lib/home/aiRender"; // Stage 10
import {
  BUILD_ANIM_SPEC,
  consumePendingBuildAnim,
  evaluateBuildAnim,
  type BuildAnimPhase,
} from "@/lib/home/buildAnim";

const BUILD_HUD_COPY = {
  scan: {
    en: "2D Blueprint → 3D Building · Scanning floor layout",
    "zh-Hans": "2D 户型图 → 3D 建模中 · 蓝图扫描铺底",
    "zh-Hant": "2D 戶型圖 → 3D 建模中 · 藍圖掃描鋪底",
    ja: "2D間取り → 3Dモデリング中 · 平面スキャン",
  },
  extrude: {
    en: "2D Blueprint → 3D Building · Extruding 3D walls",
    "zh-Hans": "2D 户型图 → 3D 建模中 · 墙体拔地而起",
    "zh-Hant": "2D 戶型圖 → 3D 建模中 · 牆體拔地而起",
    ja: "2D間取り → 3Dモデリング中 · 3D壁立ち上げ",
  },
  camera: {
    en: "2D Blueprint → 3D Building · Tilting to 3D perspective",
    "zh-Hans": "2D 户型图 → 3D 建模中 · 切换 3D 立体视角",
    "zh-Hant": "2D 戶型圖 → 3D 建模中 · 切換 3D 立體視角",
    ja: "2D間取り → 3Dモデリング中 · 3D視点へ移行",
  },
  done: {
    en: "2D → 3D Modeling Complete",
    "zh-Hans": "2D → 3D 建模完成",
    "zh-Hant": "2D → 3D 建模完成",
    ja: "2D → 3D モデリング完了",
  },
  skip: {
    en: "Skip",
    "zh-Hans": "跳过",
    "zh-Hant": "跳過",
    ja: "スキップ",
  },
  replayShort: {
    en: "Replay 2D→3D",
    "zh-Hans": "重播 2D→3D",
    "zh-Hant": "重播 2D→3D",
    ja: "2D→3D再生",
  },
  replayTitle: {
    en: "Replay 2D→3D floorplan build animation",
    "zh-Hans": "重播 2D→3D 建房动画",
    "zh-Hant": "重播 2D→3D 建房動畫",
    ja: "2D→3D建ち上げアニメーションを再生",
  },
  roomsStat: {
    en: "{n} rooms",
    "zh-Hans": "{n} 间房",
    "zh-Hant": "{n} 間房",
    ja: "{n}室",
  },
} satisfies Record<string, Record<Lang, string>>;

let scene3dChunkResolved = false;
const scene3dChunkListeners = new Set<() => void>();
let scene3dChunkPromise: Promise<typeof import("./Scene3D")> | null = null;

function loadScene3DModule(): Promise<typeof import("./Scene3D")> {
  if (!scene3dChunkPromise) {
    scene3dChunkPromise = import("./Scene3D")
      .then((mod) => {
        scene3dChunkResolved = true;
        for (const fn of scene3dChunkListeners) fn();
        scene3dChunkListeners.clear();
        return mod;
      })
      .catch((err) => {
        scene3dChunkPromise = null;
        throw err;
      });
  }
  return scene3dChunkPromise;
}

const Scene3D = dynamic(() => loadScene3DModule(), { ssr: false, loading: () => null });
const FinishControls = dynamic(() => import("./PlanTools").then((m) => m.FinishControls), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const FloorplanImport = dynamic(() => import("./PlanTools").then((m) => m.FloorplanImport), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const UtilityEditor = dynamic(() => import("./PlanTools").then((m) => m.UtilityEditor), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const WallReview = dynamic(() => import("./PlanTools").then((m) => m.WallReview), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const AssetUploadModal = dynamic(() => import("./AssetUploadModal").then((m) => m.AssetUploadModal), { ssr: false }); // Stage 9
const ElectricalPanel = dynamic(() => import("./ElectricalPanel").then((m) => m.ElectricalPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const TilingPanel = dynamic(() => import("./TilingPanel").then((m) => m.TilingPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const CabinetStudio = dynamic(() => import("./CabinetStudio").then((m) => m.CabinetStudio), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 3
const CeilingWallPanel = dynamic(() => import("./CeilingWallPanel").then((m) => m.CeilingWallPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 5
const LightingPanel = dynamic(() => import("./LightingPanel").then((m) => m.LightingPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 6
const ThemeSandboxPanel = dynamic(() => import("./ThemeSandboxPanel").then((m) => m.ThemeSandboxPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 7
const PanoramaTour = dynamic(() => import("./PanoramaTour").then((m) => m.PanoramaTour), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 7
const OpeningsLevelsPanel = dynamic(() => import("./OpeningsLevelsPanel").then((m) => m.OpeningsLevelsPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 8
const RoomElevationPanel = dynamic(() => import("./RoomElevationPanel").then((m) => m.RoomElevationPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Item #170
const RenovationPanel = dynamic(() => import("./RenovationPanel").then((m) => m.RenovationPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Stage 11
const MaterialBrushPanel = dynamic(() => import("./MaterialBrushPanel").then((m) => m.MaterialBrushPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Item #168
const WallEditCanvas = dynamic(() => import("./WallEditCanvas").then((m) => m.WallEditCanvas), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // Item #168
const FengshuiPanel = dynamic(() => import("./FengshuiPanel").then((m) => m.FengshuiPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // 格局风水
const KidsRoomPanel = dynamic(() => import("./KidsRoomPanel").then((m) => m.KidsRoomPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // 成长型儿童房
const ConstructionCommandPanel = dynamic(() => import("./ConstructionCommandPanel").then((m) => m.ConstructionCommandPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> }); // 装修落地指挥台
const RenderPanel = dynamic(() => import("./RenderPanel").then((m) => m.RenderPanel), { ssr: false, loading: () => <div className="scene-loading">…</div> });
const GroupOrderCard = dynamic(() => import("./GroupOrderCard").then((m) => m.GroupOrderCard), { ssr: false });
const RenoQuoteCard = dynamic(() => import("./RenoQuoteCard").then((m) => m.RenoQuoteCard), { ssr: false });
const FactoryFulfillmentCard = dynamic(() => import("./FactoryFulfillmentCard").then((m) => m.FactoryFulfillmentCard), { ssr: false });

type State = { design: Design; budget: Budget; compliance: ComplianceIssue[] };
type FpSummary = { id: string; name: Record<Lang, string>; blurb: Record<Lang, string>; market?: string; area: number; bedrooms: number };
type Pending = {
  user: string;
  tools: ToolTrace[];
  activeTool?: { name: string; label?: string } | null;
  artifacts: ChatArtifact[];
  rooms?: string[];
  since: number;
  streamed?: string;
} | null;
type InspectorTab = "plan" | "check" | "order" | "tools";
type ViewportMode = "design" | "walk" | "plan" | "panorama" | "photo";
type RailTool = "home" | "style" | "decor" | "cabinets" | "lighting" | "fengshui" | "kids" | "pet" | "construction" | "budget";
type HomeSubTab = "walls" | "renovation" | "utilities" | "electrical" | "elevations" | "delivery"; // Stage 11 + Item #170: added elevations sub-tab
type StyleSubTab = "themes" | "brush" | "finishes" | "furniture"; // Item #168: added single-surface Material Brush & Eyedropper sub-tab
type DecorSubTab = "tiling" | "ceiling_wall" | "openings";

type DesignPatch = {
  market?: string;
  lang?: string;
  floorplanId?: string;
  access?: Partial<Access>;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState | null; // Item #168
  wallEditFloorplan?: ImportedFloorplan; // Item #168
  tiling?: TilingSettings | null;
  cabinets?: CabinetSettings | null;
  ceilingWall?: CeilingWallSettings | null;
  lighting?: LightingSettings | null;
  themeMeta?: import("@/lib/home/themes/types").ThemeMetadata | null;
  openings?: OpeningsSettings | null;
  cameraBookmarks?: CameraBookmark[] | null; // Item #170
  levels?: LevelsSettings | null;
  renovation?: RenovationSettings | null; // Stage 11
  utilityPoints?: UtilityPoint[];
  electric?: Record<string, unknown> | null;
  importedFloorplan?: ImportedFloorplan;
  expectedFloorplanRevision?: number;
  replacePlan?: boolean;
  title?: string;
  moveIn?: string | null;
  project?: string;
  orderStage?: { stage: string; done: boolean };
  movePlacement?: { uid: string; x: number; z: number };
  placementAction?: { op: "rotate" | "duplicate" | "swap" | "delete" | "add_custom" | "resize"; uid?: string; deltaDeg?: number; toItemId?: string; assetId?: string; roomId?: string; customSize?: CustomSize | null }; // Stage 9 + 尺码模拟器
  customAssets?: CustomAssetsState | null; // Stage 9
  applyFix?: { uid: string; toItemId: string };
  fengshuiRemedy?: { findingId: string; levelIndex?: number };
  kidsRoom?: KidsRoomSettings | null;
  applyKidsRoom?: Partial<KidsRoomSettings> & { evolve?: boolean };
  petHome?: PetHomeSettings | null;
  applyPetLayout?: Partial<PetHomeSettings>;
  wholeHomeSafety?: WholeHomeSafetyState | null;
  airQuality?: AirQualitySettings | null;
  construction?: ConstructionCommandState | null;
  restore?: DesignSnapshot & { fullSnapshot?: boolean }; // Stage 9
  gallery?: boolean;
  units?: Units;
  household?: Household;
  north?: number | null;
};

export type StudioInitialData = {
  missing?: boolean;
  fpList: FpSummary[];
  catalog: CatalogItem[];
  markets: Market[];
  home?: HomeSummary;
  state?: State;
  presetFloorplan?: Floorplan | null;
  renders?: RenderInfo[];
};

type RenderInfo = { id: string; status: string; quality: string; roomId: string };

const VIEWPORT_MODES: readonly [ViewportMode, keyof typeof T, IconName][] = [
  ["design", "vp3d", "cube"],
  ["walk", "vpWalk", "walk"],
  ["panorama", "vp720", "tour"],
  ["plan", "vp2d", "plan"],
  ["photo", "vpRender", "camera"],
];

const RAIL_TOOLS: readonly { id: Exclude<RailTool, "budget">; label: keyof typeof T; icon: IconName }[] = [
  { id: "home", label: "railHome", icon: "plan" },
  { id: "style", label: "railStyle", icon: "palette" },
  { id: "decor", label: "railDecor", icon: "layers" },
  { id: "cabinets", label: "railCabinets", icon: "cabinet" },
  { id: "lighting", label: "railLighting", icon: "sun" },
  { id: "fengshui", label: "railFengshui", icon: "compass" },
  { id: "kids", label: "railKids", icon: "kids" },
  { id: "pet", label: "railPet", icon: "paw" },
  { id: "construction", label: "railConstruction", icon: "hardhat" },
];

const ARTIFACT_LABEL = {
  design: "tab3d", walls: "tabWalls", panorama: "tabPanorama", "panorama-image": "renderPanorama", utilities: "tabUtilities", electrical: "tabElectrical", plumbing: "tabPlumbing", tiling: "tabTiling", heating: "tabHeating", cabinets: "tabCabinets", ceiling_wall: "tabCeilingWall", lighting: "tabLighting", themes: "tabThemes", openings: "tabOpenings", renovation: "tabRenovation", upload: "uploadPlan", // Stage 11
} as const;

export function localizeStudioApiError(raw: string, lang: Lang = "zh-Hans"): string {
  const msg = (raw || "").trim();
  if (!msg || /LLM_API_KEY/i.test(msg)) return msg;
  const lower = msg.toLowerCase();
  if (lower === "not found" || lower.includes("http 404") || lower.includes("design not found") || lower.includes("home not found")) {
    if (lang === "en") return "This plan could not be found or belongs to another account. Please sign in or return to the homepage.";
    if (lang === "zh-Hant") return "未找到該方案或僅限原帳號存取，請先登入或返回首頁切換方案。";
    if (lang === "ja") return "プランが見つからないか別アカウント専用です。ログインまたはホームへ戻ってください。";
    return "未找到该方案或仅限原账号访问，请先登录或返回首页切换方案。";
  }
  if (lower.includes("too many requests") || lower.includes("rate limit") || lower.includes("http 429")) {
    if (lang === "en") return "Too many requests right now — please wait a few seconds and retry (signing in unlocks higher limits).";
    if (lang === "zh-Hant") return "請求過於頻繁，請稍等幾秒後重試（登入帳號可獲得更高額度）。";
    if (lang === "ja") return "リクエストが集中しています。数秒待ってから再試行してください。";
    return "请求过于频繁，请稍等几秒后重试（登录账号可获得更高额度）。";
  }
  if (lower.includes("demo home is read-only") || lower.includes("http 403")) {
    if (lang === "en") return "Demo home is read-only. Sign in with Zhihu and clone it to your workspace to edit.";
    if (lang === "zh-Hant") return "示範屋為唯讀保護模式，請先使用知乎帳號登入並「克隆為我的房屋」後再編輯。";
    if (lang === "ja") return "デモ住宅は閲覧専用です。知乎アカウントでログインして複製後に編集してください。";
    return "示范屋为只读保护模式，请先使用知乎账号登录并「克隆为我的房屋」后再编辑。";
  }
  if (lower.includes("unauthorized") || lower.includes("http 401")) {
    if (lang === "en") return "Please sign in to continue — your current design progress will be preserved.";
    if (lang === "zh-Hant") return "請先登入以繼續此操作，目前的設計進度將自動保留。";
    if (lang === "ja") return "続行するにはログインしてください。現在の設計内容は保持されます。";
    return "请先登录后继续此操作，你当前的设计进度将自动保留。";
  }
  if (lower.includes("failed to fetch") || lower.includes("networkerror") || lower.includes("load failed")) {
    if (lang === "en") return "Network connection interrupted. Please check your connection and try again.";
    if (lang === "zh-Hant") return "網路連線暫時中斷，請檢查網路後重試。";
    if (lang === "ja") return "ネットワーク接続が中断されました。接続を確認して再試行してください。";
    return "网络连接暂时中断，请检查网络后重试。";
  }
  if (lower.includes("internal server error") || lower.includes("http 500") || lower.includes("http 502") || lower.includes("http 503")) {
    if (lang === "en") return "Service is momentarily busy. Please retry in a few seconds.";
    if (lang === "zh-Hant") return "服務暫時繁忙，請稍後幾秒再重試。";
    if (lang === "ja") return "サーバーが一時的に混雑しています。少し待ってから再試行してください。";
    return "服务暂时繁忙，请稍等几秒后重试。";
  }
  if (lower.includes("blocks a doorway") || lower.includes("blocks door")) {
    if (lang === "en") return "That spot blocks a doorway (needs 50 cm clearance) — bounced back for you.";
    if (lang === "zh-Hant") return "這個位置會擋住門口通道（需預留 50cm 淨距），已幫你彈回原位。";
    if (lang === "ja") return "ドアの通路（50cm以上必要）を塞ぐため元の位置に戻しました。";
    return "这个位置会挡住门口通道（需预留 50cm 净距），已帮你弹回原位。";
  }
  if (lower.includes("blocks a stairwell") || lower.includes("double-height void")) {
    if (lang === "en") return "That spot overlaps a stairwell or double-height void opening — bounced back for you.";
    if (lang === "zh-Hant") return "這個位置落入樓梯間或挑空洞口，已幫你彈回原位。";
    if (lang === "ja") return "階段室または吹き抜け開口に重なるため元の位置に戻しました。";
    return "这个位置落入楼梯间或挑空洞口，已帮你弹回原位。";
  }
  if (lower.includes("overlaps custom cabinet")) {
    if (lang === "en") return "That spot overlaps a custom cabinet — bounced back for you.";
    if (lang === "zh-Hant") return "這個位置與定制櫃重疊，已幫你彈回原位。";
    if (lang === "ja") return "造作収納と重なるため元の位置に戻しました。";
    return "这个位置与定制柜重叠，已帮你弹回原位。";
  }
  if (lower.includes("overlaps ")) {
    if (lang === "en") return "That spot overlaps another piece of furniture — bounced back for you.";
    if (lang === "zh-Hant") return "這個位置與其他傢俬重疊，已幫你彈回原位。";
    if (lang === "ja") return "他の家具と重なるため元の位置に戻しました。";
    return "这个位置与其他家具重叠，已帮你弹回原位。";
  }
  if (lower.includes("does not fit inside") || lower.includes("keep the custom model inside")) {
    if (lang === "en") return "Keep the piece inside a valid room boundary — bounced back for you.";
    if (lang === "zh-Hant") return "請將傢俬保持在房間牆體範圍內，已幫你彈回原位。";
    if (lang === "ja") return "家具は部屋の壁の内側に収まる位置へ配置してください。";
    return "请将家具保持在房间墙体范围内，已帮你弹回原位。";
  }
  if (lower.includes("that spot is blocked")) {
    if (lang === "en") return "That spot hits a wall, door or another piece — bounced back for you.";
    if (lang === "zh-Hant") return "這裡擋住了牆、門或其他傢俬，已幫你彈回原位。";
    if (lang === "ja") return "壁・ドア・他の家具に当たるため元の位置に戻しました。";
    return "这里挡住了墙、门或其他家具，已帮你弹回原位。";
  }
  if (lower.includes("not enough clearance to rotate")) {
    if (lang === "en") return "Not enough clearance to rotate here — move nearby pieces slightly first.";
    if (lang === "zh-Hant") return "目前位置旋轉空間不足，請先稍微挪開周邊傢俬。";
    if (lang === "ja") return "回転するスペースが足りません。周囲の家具を少し空けてください。";
    return "当前位置旋转空间不足，请先稍微挪开周边家具。";
  }
  if (lower.includes("no space left in this room to duplicate")) {
    if (lang === "en") return "No clear floor space left in this room to duplicate this piece.";
    if (lang === "zh-Hant") return "這個房間已無多餘空位複製此傢俬，可先騰出空間。";
    if (lang === "ja") return "この部屋には複製を置く空きスペースがありません。";
    return "这个房间已无多余空位复制此家具，可先腾出空间。";
  }
  if (lower.includes("replacement piece does not fit") || lower.includes("replacement item does not fit")) {
    if (lang === "en") return "The replacement piece is too large for the free space in this room.";
    if (lang === "zh-Hant") return "替換後的傢俬尺寸偏大，目前房間放不下，請先騰出空間。";
    if (lang === "ja") return "交換先の家具が大きすぎてこの部屋に収まりません。";
    return "替换后的家具尺寸偏大，当前房间放不下，请先腾出空间。";
  }
  if (lower.includes("being changed by someone else")) {
    if (lang === "en") return "Another update just finished — please try that change again.";
    if (lang === "zh-Hant") return "方案剛同步完成，請再操作一次。";
    if (lang === "ja") return "別の更新と競合しました。もう一度お試しください。";
    return "方案刚刚同步完成，请再试一次。";
  }
  if (lower.includes("generate a render first")) {
    if (lang === "en") return "Generate at least one 3D render first before sharing anonymously to the gallery.";
    if (lang === "zh-Hant") return "請先生成一張 3D 效果圖，再匿名分享到同樓盤畫廊。";
    if (lang === "ja") return "ギャラリーへ匿名公開する前に、まず3Dレンダリングを1枚生成してください。";
    return "请先生成一张 3D 效果图，再匿名分享到同楼盘画廊。";
  }
  return msg;
}

async function readError(res: Response, lang: Lang = "zh-Hans"): Promise<string> {
  const txt = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(txt) as { error?: string };
    if (parsed?.error) return localizeStudioApiError(parsed.error, lang);
  } catch {}
  return localizeStudioApiError(`HTTP ${res.status}`, lang);
}

const planKey = (homeId: string) => `kanshan-plan:${homeId}`;
const WHOLE_HOME_COLORS = ["#60A5FA", "#34D399", "#FBBF24", "#CBD5E1", "#06B6D4"];
const KIND_LABEL = { electric: "compliance", access: "access", size: "kindSize", climate: "kindClimate", quarantine: "kindQuarantine", fragile: "kindFragile", local: "kindLocal", household: "kindHousehold" } as const;

const VILLA_HUD_COPY: Record<
  "floors" | "single" | "stacked" | "exploded" | "exterior" | "exteriorOn" | "floorScopeTag",
  Record<Lang, string>
> = {
  floors: { en: "Floors", "zh-Hans": "楼层", "zh-Hant": "樓層", ja: "階層" },
  single: { en: "Single", "zh-Hans": "单层", "zh-Hant": "單層", ja: "単層" },
  stacked: { en: "Full 3D", "zh-Hans": "全栋 3D", "zh-Hant": "全棟 3D", ja: "全棟 3D" },
  exploded: { en: "Exploded", "zh-Hans": "爆炸图", "zh-Hant": "爆炸圖", ja: "分解図" },
  exterior: { en: "Roof & Yard", "zh-Hans": "屋顶庭院", "zh-Hant": "屋頂庭院", ja: "屋根・庭" },
  exteriorOn: { en: "Roof & Yard On", "zh-Hans": "屋顶庭院 · 开", "zh-Hant": "屋頂庭院 · 開", ja: "屋根・庭 ON" },
  floorScopeTag: { en: "Editing floor", "zh-Hans": "当前编辑层", "zh-Hant": "現時編輯層", ja: "編集中の階" },
};

function shortFloorCode(levelIndex: number): string {
  return levelIndex < 0 ? `B${Math.abs(levelIndex)}` : `${levelIndex + 1}F`;
}

const XRAY_CRAFT_SHORT: Record<RoutingMode, Record<Lang, string>> = {
  water_top_elec_floor: { en: "Water Top / Elec Floor", "zh-Hans": "水走顶电走地", "zh-Hant": "水走頂電走地", ja: "水天井・電床" },
  all_top: { en: "All Top", "zh-Hans": "全走顶", "zh-Hant": "全走頂", ja: "全天井" },
  point_to_point: { en: "Point-to-Point", "zh-Hans": "点对点", "zh-Hant": "點對點", ja: "点対点" },
};

function describeXrayCraft(region: MepRegionCode, mode: RoutingMode, lang: Lang): string {
  if (mode === "water_top_elec_floor") {
    if (lang === "zh-Hans") return "水走顶 · 电走地（照明/冷热水走顶，插座/弱电走地）";
    if (lang === "zh-Hant") return "水走頂 · 電走地（照明/冷熱水走頂，插座/弱電走地）";
    if (lang === "ja") return "給水天井・電気床配線（照明/給湯水天井、コンセント/弱電床）";
    return "Water Top · Power Floor (Lights/Water overhead, Sockets/Data on floor)";
  }
  if (mode === "point_to_point") {
    if (lang === "zh-Hans") return "点对点大弯 · 水走顶电走地";
    if (lang === "zh-Hant") return "點對點大彎 · 水走頂電走地";
    if (lang === "ja") return "点対点大曲げ · 給水天井・電気/弱電床配線";
    return "Point-to-Point Swept · Water Top, Power & Data Floor";
  }
  if (region === "SG") {
    if (lang === "zh-Hans") return "新加坡 HDB · 全走顶明线槽（混凝土墙禁开槽）";
    if (lang === "zh-Hant") return "新加坡 HDB · 全走頂明線槽（混凝土牆禁開坑）";
    if (lang === "ja") return "SG HDB · 全天井露出モール（RC壁溝切り禁止）";
    return "SG HDB · All-Top PVC Trunking (No RC wall chasing)";
  }
  const short = MEP_REGIONAL_STANDARDS[region]?.shortName[lang] ?? region;
  if (lang === "zh-Hans") return `${short} · 全走顶横平竖直（照明/插座/弱电/水路全走顶）`;
  if (lang === "zh-Hant") return `${short} · 全走頂橫平豎直（全水電走頂）`;
  if (lang === "ja") return `${short} · 全天井直交配線（全電気・給水天井）`;
  return `${short} · All-Top Orthogonal (All electrical & water overhead)`;
}

class SceneBoundary extends Component<
  { fallback: ReactNode; onError?: (reason: string) => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: Error) {
    this.props.onError?.(err?.message || "scene_render_error");
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

const isCn = (code?: string | null) => isDomesticMarket(code);
const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";

const HONEST_DEMO_COPY = {
  replayHead: {
    en: "Demo Replay · Numbers from real deterministic engine (no live LLM)",
    "zh-Hans": "演示回放 · 数值来自真实确定性引擎（非实时大模型）",
    "zh-Hant": "演示回放 · 數值來自真實確定性引擎（非即時大模型）",
    ja: "デモ再生 · 数値は実決定論エンジン算出（ライブLLM未使用）",
  },
  replayDone: {
    en: "Computed by real deterministic engine & replayed",
    "zh-Hans": "已按真实引擎计算并演示完成",
    "zh-Hant": "已按真實引擎計算並演示完成",
    ja: "実エンジンで計算・デモ再生完了",
  },
  runRealAiCta: {
    en: "▶ Run Once with Real AI (Clone Independent Demo Home)",
    "zh-Hans": "▶ 用真实 AI 跑一次（克隆独立示范屋）",
    "zh-Hant": "▶ 用真實 AI 跑一次（複製獨立示範屋）",
    ja: "▶ 実AIで1回実行（独立デモ住宅を複製）",
  },
  runRealAiBusy: {
    en: "Cloning independent editable workspace…",
    "zh-Hans": "正在克隆独立示范屋并启动真实 AI…",
    "zh-Hant": "正在複製獨立示範屋並啟動真實 AI…",
    ja: "独立デモ住宅を複製して実AIを起動中…",
  },
  plazaPill: {
    en: "Zhihu Hackathon S3 Entry · View Project, Upvote & Comment ↗",
    "zh-Hans": "知乎黑客松 S3 参赛作品 · 去作品页点赞评论 / 体验反馈 ↗",
    "zh-Hant": "知乎黑客松 S3 參賽作品 · 去作品頁點讚評論 / 體驗反饋 ↗",
    ja: "知乎ハッカソン S3 応募作品 · 作品ページで応援・フィードバック ↗",
  },
  reverseUgcTitle: {
    en: "Reverse-UGC to Zhihu · Answer real Zhihu questions with your verified budget & measurements",
    "zh-Hans": "反向回流知乎社区 · 用你的真实预算与实测数据回答知乎问题",
    "zh-Hant": "反向回流知乎社區 · 用你的真實預算與實測數據回答知乎問題",
    ja: "知乎コミュニティへの還元 · 実測予算とデータで知乎の質問に回答",
  },
  reverseUgcSub: {
    en: "Matched to your destination market, floorplan & selected furniture — copy your verified breakdown to share manually.",
    "zh-Hans": "基于当前方案的地域、户型与已选家具匹配相关知乎热问；人工确认后可带实测明细分享经验（不会自动发帖）。",
    "zh-Hant": "基於當前方案的地域、戶型與已選傢俬匹配相關知乎熱問；人工確認後可帶實測明細分享經驗（不會自動發帖）。",
    ja: "市場・間取り・選定家具に合わせて関連する知乎の質問を提案します（自動投稿なし）。",
  },
  reverseUgcExportBtn: {
    en: "Open Delivery Pack & Preview Zhihu Draft ↗",
    "zh-Hans": "打开交付页 · 预览知乎实录草稿 ↗",
    "zh-Hant": "打開交付頁 · 預覽知乎實錄草稿 ↗",
    ja: "納品ページで知乎ドラフトを確認 ↗",
  },
  reverseUgcOfflineNote: {
    en: "Curated Zhihu discussion topics matched to your design:",
    "zh-Hans": "以下为根据当前方案匹配的精选知乎讨论话题：",
    "zh-Hant": "以下為根據當前方案匹配的精選知乎討論話題：",
    ja: "現在のプランに合わせて選んだ知乎の関連トピックです：",
  },
  offlineGateShort: {
    en: "Verbatim quote check active",
    "zh-Hans": "知乎原话核验已启用",
    "zh-Hant": "知乎原話核驗已啟用",
    ja: "知乎原文照合が有効",
  },
  offlineGateSummary: {
    en: "Verbatim quote verification & ad filtering active (offline preview)",
    "zh-Hans": "知乎原话逐字核对与软广过滤已启用（离线预览示例）",
    "zh-Hant": "知乎原話逐字核對與軟廣過濾已啟用（離線預覽示例）",
    ja: "知乎原文照合・広告フィルタ稼働中（オフラインプレビュー）",
  },
} satisfies Record<string, Record<Lang, string>>;

type ReverseUgcQuestion = { title: string; url: string; why: string; source?: string; honestNotice?: string };

const REVERSE_UGC_UI_COPY: Record<
  Lang,
  {
    offlineBadge: string;
    copyDraft: string;
    copiedDraft: string;
    copiedToast: string;
    plazaCta: string;
  }
> = {
  "zh-Hans": {
    offlineBadge: "离线示例 · 精选相关知乎热问",
    copyDraft: "📋 一键复制带实测数据的知乎回答草稿",
    copiedDraft: "✓ 已复制知乎回答草稿",
    copiedToast: "已复制带实测数据的知乎回答草稿，可直接粘贴到知乎回答并人工补充细节。",
    plazaCta: "去知乎作品页点赞评论 ↗",
  },
  "zh-Hant": {
    offlineBadge: "離線示例 · 精選相關知乎熱問",
    copyDraft: "📋 一鍵複製帶實測數據的知乎回答草稿",
    copiedDraft: "✓ 已複製知乎回答草稿",
    copiedToast: "已複製帶實測數據的知乎回答草稿，可直接貼到知乎回覆並補充細節。",
    plazaCta: "去知乎作品頁點讚評論 ↗",
  },
  en: {
    offlineBadge: "Offline Sample · Curated Zhihu Topics",
    copyDraft: "📋 Copy Verified-Data Zhihu Answer Draft",
    copiedDraft: "✓ Answer Draft Copied",
    copiedToast: "Copied Zhihu answer draft with verified budget & compliance data.",
    plazaCta: "Upvote & Comment on Zhihu S3 Project ↗",
  },
  ja: {
    offlineBadge: "オフライン見本 · 厳選知乎トピック",
    copyDraft: "📋 実測データ付き知乎回答ドラフトをコピー",
    copiedDraft: "✓ ドラフトをコピーしました",
    copiedToast: "実測予算・チェック項目入りの知乎回答ドラフトをコピーしました。",
    plazaCta: "知乎作品ページで応援 ↗",
  },
};

export function buildReverseUgcZhihuDraft(params: {
  marketCode: string;
  totalLabel?: string;
  itemCount?: number;
  cabinetCount?: number;
  savingPct?: number;
  complianceTakeaways?: string[];
  shareUrl: string;
}): string {
  const cn = isCn(params.marketCode);
  const lines: string[] = [
    cn
      ? "【佛山源头工厂直采 · 实测预算与避坑记录】"
      : `【佛山工厂直采 → ${params.marketCode.toUpperCase()} 跨境落地实测预算与避坑记录】`,
    "",
    `1. 确定性引擎实算总预算：${params.totalLabel || "按当前清单实时核算"}${
      typeof params.savingPct === "number" && params.savingPct > 0
        ? `（对比当地零售均价约省 ${params.savingPct}%）`
        : ""
    }`,
    `2. 已配家具 / 全屋定制：活动家具 ${params.itemCount ?? 0} 件，定制柜 ${params.cabinetCount ?? 0} 组（含 1220×2440 CNC 开料清单）`,
  ];
  const takeaways = (params.complianceTakeaways ?? []).filter((x) => x.trim().length > 0).slice(0, 3);
  if (takeaways.length > 0) {
    lines.push("3. 落地合规与避坑核对要点：");
    for (const tip of takeaways) {
      lines.push(`   - ${tip}`);
    }
  } else {
    lines.push(
      cn
        ? "3. 落地避坑要点：已核对入户搬运尺寸、环保板材等级（ENF）与专线物流安装拆分。"
        : "3. 落地合规要点：已核对当地电压/插头规范、入户电梯门框尺寸与海运含税到岸价拆分。",
    );
  }
  lines.push("");
  lines.push(`完整 3D 方案与透明明细参考：${params.shareUrl}`);
  lines.push("（以上数据由「看山家装：AI 3D全屋设计与佛山直采」确定性引擎生成，仅作个人装修实测参考，欢迎交流指正）");
  return lines.join("\n");
}

/** 反向回流知乎社区卡片：在工作台与演示 Step 7–8 直接呈现匹配知乎问题与实录草稿入口 */
function ZhihuReverseUgcCard({
  designId,
  marketCode,
  lang,
  demoMode,
  totalLabel,
  itemCount = 0,
  cabinetCount = 0,
  savingPct = 0,
  complianceTakeaways = [],
  onNotify,
  compact = false,
}: {
  designId: string;
  marketCode: string;
  lang: Lang;
  demoMode: boolean;
  totalLabel?: string;
  itemCount?: number;
  cabinetCount?: number;
  savingPct?: number;
  complianceTakeaways?: string[];
  onNotify?: (msg: string) => void;
  compact?: boolean;
}) {
  const [liveQuestions, setLiveQuestions] = useState<ReverseUgcQuestion[] | null>(null);
  const [liveAvailable, setLiveAvailable] = useState(false);
  const [copiedDraft, setCopiedDraft] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    fetch(`/api/designs/${designId}/zhihu?questions=1`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { available: false, questions: [] }))
      .then((j: { available?: boolean; questions?: ReverseUgcQuestion[] }) => {
        if (cancelled) return;
        setLiveAvailable(Boolean(j.available));
        setLiveQuestions(Array.isArray(j.questions) ? j.questions : []);
      })
      .catch(() => {
        if (cancelled) return;
        setLiveAvailable(false);
        setLiveQuestions([]);
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [designId]);

  const cn = isCn(marketCode);
  const uiCopy = REVERSE_UGC_UI_COPY[lang];
  const fallbackTopics: ReverseUgcQuestion[] = cn
    ? [
        {
          title: "佛山源头工厂直采全屋定制与软体家具，真实落地能省多少？有哪些避坑点？",
          url: "https://www.zhihu.com/search?type=content&q=%E4%BD%9B%E5%B1%B1%E5%AE%B6%E5%85%B7%E5%B7%A5%E5%8E%82%E7%9B%B4%E9%87%87%20%E9%81%BF%E5%9D%91",
          why: "佛山直采",
          source: "offline_sample",
        },
        {
          title: "国内三房半包装修 + 全屋定制真实预算清单怎么核价防增项？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%85%A8%E5%B1%8B%E5%AE%9A%E5%88%B6%20%E6%8A%A5%E4%BB%B7%20%E9%81%BF%E5%9D%91",
          why: "预算核价",
          source: "offline_sample",
        },
      ]
    : [
        {
          title: "国内佛山买家具海运到新加坡值得吗？含 9% GST 到岸价和清关实测怎么算？",
          url: "https://www.zhihu.com/search?type=content&q=%E5%9B%BD%E5%86%85%E4%B9%B0%E5%AE%B6%E5%85%B7%20%E6%B5%B7%E8%BF%90%E5%88%B0%E6%96%B0%E5%8A%A0%E5%9D%A1",
          why: "海运实测",
          source: "offline_sample",
        },
        {
          title: "新加坡 BTO / HDB 组屋装修与全屋定制预算怎么规划不踩坑？",
          url: "https://www.zhihu.com/search?type=content&q=%E6%96%B0%E5%8A%A0%E5%9D%A1%20BTO%20%E8%A3%85%E4%BF%AE%20%E5%AE%B6%E5%85%B7%20%E9%A2%84%E7%AE%97",
          why: "BTO 预算",
          source: "offline_sample",
        },
      ];

  const hasApiQuestions = Array.isArray(liveQuestions) && liveQuestions.length > 0;
  const usedFallback = !hasApiQuestions;
  const items = hasApiQuestions ? liveQuestions.slice(0, compact ? 2 : 4) : fallbackTopics;
  const showOfflineBadge = !liveAvailable || usedFallback || items.some((q) => q.source === "offline_sample");

  async function handleCopyDraft() {
    const origin =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "https://kanshanhome.chouheiwa.top";
    const draft = buildReverseUgcZhihuDraft({
      marketCode,
      totalLabel,
      itemCount,
      cabinetCount,
      savingPct,
      complianceTakeaways,
      shareUrl: `${origin}/d/${designId}`,
    });
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(draft);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = draft;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    setCopiedDraft(true);
    onNotify?.(uiCopy.copiedToast);
    window.setTimeout(() => setCopiedDraft(false), 3000);
  }

  return (
    <div
      className="soft-card"
      data-testid="zhihu-reverse-ugc-card"
      style={{
        border: "1px solid rgba(37, 99, 235, 0.24)",
        background: "linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)",
        padding: compact ? "10px 12px" : "12px 14px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
        <div>
          <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#111827", lineHeight: 1.35 }}>
            💬 {HONEST_DEMO_COPY.reverseUgcTitle[lang]}
          </div>
          {!compact && (
            <p className="muted tiny" style={{ margin: "3px 0 0", lineHeight: 1.4 }}>
              {HONEST_DEMO_COPY.reverseUgcSub[lang]}
              {totalLabel ? `（当前方案实算：${totalLabel}）` : ""}
            </p>
          )}
        </div>
        <a
          href={`/d/${designId}`}
          target="_blank"
          rel="noreferrer"
          className="btn-pill ghost small"
          style={{ flex: "none", fontSize: "11px", padding: "4px 9px", whiteSpace: "nowrap" }}
        >
          {HONEST_DEMO_COPY.reverseUgcExportBtn[lang]}
        </a>
      </div>

      {showOfflineBadge && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
          <span
            data-testid="reverse-ugc-offline-badge"
            style={{
              display: "inline-flex",
              alignItems: "center",
              padding: "2px 8px",
              borderRadius: "999px",
              background: "#FEF3C7",
              color: "#92400E",
              border: "1px solid #FDE68A",
              fontSize: "10.5px",
              fontWeight: 600,
              lineHeight: 1.35,
            }}
          >
            {demoMode ? "演示预览 · " : ""}
            {uiCopy.offlineBadge}
          </span>
        </div>
      )}

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "5px" }}>
        {items.map((q) => (
          <li key={q.url} style={{ fontSize: "11.5px", lineHeight: 1.4 }}>
            <a
              href={q.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#1D4ED8", fontWeight: 600, textDecoration: "none" }}
            >
              {q.title} ↗
            </a>
            <span className="muted tiny" style={{ marginLeft: "6px" }}>
              · {q.why}
            </span>
          </li>
        ))}
      </ul>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", paddingTop: "2px" }}>
        <button
          type="button"
          data-testid="reverse-ugc-copy-draft"
          onClick={() => void handleCopyDraft()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            padding: "5px 10px",
            borderRadius: "999px",
            border: "1px solid #2563EB",
            background: copiedDraft ? "#ECFDF5" : "#EFF6FF",
            color: copiedDraft ? "#047857" : "#1D4ED8",
            fontSize: "11px",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {copiedDraft ? uiCopy.copiedDraft : uiCopy.copyDraft}
        </button>
        <a
          href={HACKATHON_S3_PLAZA_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="reverse-ugc-plaza-cta"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            padding: "5px 10px",
            borderRadius: "999px",
            border: "1px solid #E2E8F0",
            background: "#FFFFFF",
            color: "#111827",
            fontSize: "11px",
            fontWeight: 600,
            textDecoration: "none",
          }}
        >
          <span aria-hidden="true" style={{ color: "#2563EB" }}>★</span>
          <span>{uiCopy.plazaCta}</span>
        </a>
      </div>
    </div>
  );
}

const COPILOT_CAPSULES_CN: { id: string; label: Record<Lang, string>; prompt: Record<Lang, string> }[] = [
  {
    id: "cn-family-budget",
    label: {
      "zh-Hans": "国内三房零穿模配家 + 算全屋人民币总预算",
      "zh-Hant": "國內三房零穿模配家 + 算全屋人民幣總預算",
      en: "CN 3-bed zero-clipping layout + RMB whole-home budget",
      ja: "中国3LDKゼロ干渉配置＋人民元総額を算出",
    },
    prompt: {
      "zh-Hans": "家里是国内三房户型，帮我按零穿模标准配齐客厅和主卧家具，并用确定性引擎核算全屋人民币总预算（含佛山工厂直采、国内专线物流入户与上门安装）。",
      "zh-Hant": "屋企係國內三房戶型，幫我按零穿模標準配齊客廳同主臥傢俬，並用確定性引擎核算全屋人民幣總預算（含佛山工廠直採與國內專線入戶安裝）。",
      en: "Furnish our Mainland China 3-bedroom living room and master bedroom with zero-clipping placement, then calculate the deterministic RMB whole-home budget (Foshan factory-direct + domestic dedicated-line delivery & installation).",
      ja: "中国本土3LDKのリビングと主寝室をゼロ干渉で配置し、仏山工場直買＋国内専用便搬入・設置込みの人民元総額を確定計算してください。",
    },
  },
  {
    id: "cn-master-wardrobe-enf",
    label: {
      "zh-Hans": "主卧加 L 型 ENF 定制衣柜并出佛山开料单",
      "zh-Hant": "主臥加 L 型 ENF 訂造衣櫃並出佛山開料單",
      en: "Add L-shaped ENF master wardrobe + Foshan cutlist",
      ja: "主寝室にL字ENF造作衣類収納＋仏山板取り表を作成",
    },
    prompt: {
      "zh-Hans": "在主卧设计一套 L 型通顶 ENF 环保等级定制衣柜，并按佛山 1220×2440 mm 标准大板与 4 mm 锯路损耗生成二维开料单、板材利用率与人民币直采价。",
      "zh-Hant": "喺主臥設計一套 L 型到頂 ENF 環保等級訂造衣櫃，按佛山 1220×2440 mm 標準大板同 4 mm 鋸路損耗生成開料單、板材利用率與人民幣直採價。",
      en: "Design a full-height L-shaped ENF custom wardrobe in the master bedroom and generate a Foshan 1220×2440 mm 2D board nesting cutlist with 4 mm kerf and RMB factory-direct pricing.",
      ja: "主寝室に天井までのL字ENF造作ワードローブを追加し、仏山1220×2440mm規格・鋸刃4mmの板取り表と人民元直買価格を算出してください。",
    },
  },
  {
    id: "cn-pitfalls-groupbuy",
    label: {
      "zh-Hans": "核查国内水电/燃气/环保避坑与小区团购省钱",
      "zh-Hant": "核查國內水電/燃氣/環保避坑與小區團購慳錢",
      en: "Audit CN MEP/gas/ENF pitfalls & compound group-buy savings",
      ja: "中国国内の水電・ガス・環境基準チェックと共同購入節約額",
    },
    prompt: {
      "zh-Hans": "请核查当前方案的国内水电（国标 220V / GB/T 50786）、燃气厨房安全与 ENF 环保避坑项，调取知乎过来人原话核对，并估算同小区 3 户团购工厂拼单能省多少钱。",
      "zh-Hant": "請核查目前方案嘅國內水電（國標 220V）、燃氣廚房安全與 ENF 環保避坑項，調取知乎過來人原話核對，並估算同小區 3 戶團購拼單可以慳幾多錢。",
      en: "Audit Mainland China electrical/plumbing (GB/T 50786), gas kitchen safety, and ENF eco-grade pitfalls with verbatim Zhihu experience checks, and estimate savings for a 3-household compound group buy.",
      ja: "中国国内の電気配管・ガス・ENF環境基準のリスクを知乎の実体験照合で点検し、同マンション3世帯共同購入での節約額を試算してください。",
    },
  },
];

const COPILOT_CAPSULES: { id: string; label: Record<Lang, string>; prompt: Record<Lang, string> }[] = [
  {
    id: "sg-family-gst",
    label: {
      "zh-Hans": "新加坡三代同堂零穿模配家 + 算 9% GST 到岸价",
      "zh-Hant": "新加坡三代同堂零穿模配家 + 計 9% GST 到岸價",
      en: "SG 3-gen zero-clipping layout + 9% GST landed cost",
      ja: "SG 3世代ゼロ干渉配置＋9% GST到着総額を算出",
    },
    prompt: {
      "zh-Hans": "家里是新加坡三代同堂，帮我按零穿模标准配齐客厅和主卧适老家具，并用确定性引擎核算含 9% GST 的到岸总价。",
      "zh-Hant": "屋企係新加坡三代同堂，幫我按零穿模標準配齊客廳同主臥適老傢俬，再用確定性引擎計清連 9% GST 到岸總價。",
      en: "Furnish our Singapore 3-generation HDB living room and senior-friendly master bedroom with zero-clipping placement, then calculate the deterministic landed cost including 9% GST.",
      ja: "シンガポール3世代向けにリビングとシニア対応主寝室をゼロ干渉で配置し、9% GST込みの到着総額を確定計算してください。",
    },
  },
  {
    id: "master-wardrobe-cutlist",
    label: {
      "zh-Hans": "主卧加 L 型定制衣柜并出佛山 1220×2440 开料单",
      "zh-Hant": "主臥加 L 型訂造衣櫃並出佛山 1220×2440 開料單",
      en: "Add L-shaped master wardrobe + Foshan 1220×2440 cutlist",
      ja: "主寝室にL字造作収納＋仏山1220×2440板取り表を作成",
    },
    prompt: {
      "zh-Hans": "在主卧设计一套 L 型通顶定制衣柜，并按佛山 1220×2440 mm 标准大板与 4 mm 锯路损耗生成二维开料单与板材利用率。",
      "zh-Hant": "喺主臥設計一套 L 型到頂訂造衣櫃，按佛山 1220×2440 mm 標準大板同 4 mm 鋸路損耗生成開料單同利用率。",
      en: "Design a full-height L-shaped custom wardrobe in the master bedroom and generate a Foshan 1220×2440 mm 2D board nesting cutlist with 4 mm kerf.",
      ja: "主寝室に天井までのL字造作ワードローブを追加し、仏山1220×2440mm規格・鋸刃4mmの板取り表と歩留まりを算出してください。",
    },
  },
  {
    id: "zhihu-pitfalls-group",
    label: {
      "zh-Hans": "核查当前方案的知乎避坑项与同楼盘拼单省钱额",
      "zh-Hant": "核查目前方案嘅知乎避坑項同同屋苑拼單慳錢額",
      en: "Audit Zhihu pitfalls & estate group-order savings",
      ja: "知乎の注意点と近隣まとめ注文の節約額を確認",
    },
    prompt: {
      "zh-Hans": "请核查当前方案的海外海运/合规风险并调取知乎过来人原话核对，同时估算同楼盘 3 户拼单拼柜能省多少钱。",
      "zh-Hant": "請核查目前方案嘅海外海運同合規風險並調取知乎過來人原話核對，同時估算同屋苑 3 戶拼單拼櫃可以慳幾多錢。",
      en: "Audit cross-border shipping and compliance risks with verbatim Zhihu experience checks, and estimate freight savings for a 3-household estate group order.",
      ja: "現在のプランの海外輸送・法規リスクを知乎の実体験原文照合で点検し、3世帯まとめ注文での節約額を試算してください。",
    },
  },
];

const CAPSULE_META: Record<string, Record<Lang, string>> = {
  heading: {
    "zh-Hans": "一键场景指令",
    "zh-Hant": "一鍵場景指令",
    en: "1-Click Scenarios",
    ja: "ワンクリック実行",
  },
  readOnlyHint: {
    "zh-Hans": "只读演示模式（克隆或新建房屋后可一键运行）",
    "zh-Hant": "唯讀演示模式（複製或新建房屋後可一鍵執行）",
    en: "Read-only demo (clone or create a home to run)",
    ja: "閲覧専用デモ（複製または新規作成で実行可）",
  },
  stepRead: {
    "zh-Hans": "读取户型与法规",
    "zh-Hant": "讀取戶型與法規",
    en: "Read plan & rules",
    ja: "間取り・法規読込",
  },
  stepRouting: {
    "zh-Hans": "AI 决策调度确定性工具…",
    "zh-Hant": "AI 決策調度確定性工具…",
    en: "AI routing deterministic engine…",
    ja: "AIが確定計算ツールを選定中…",
  },
  stepComputing: {
    "zh-Hans": "确定性引擎核算与校验中…",
    "zh-Hant": "確定性引擎核算與校驗中…",
    en: "Deterministic engine computing…",
    ja: "確定エンジンで検算中…",
  },
  stepWriting: {
    "zh-Hans": "生成可信结论与审计明细…",
    "zh-Hant": "生成可信結論與審計明細…",
    en: "Composing audited summary…",
    ja: "監査付き回答を生成中…",
  },
};

function engineStepLabel(toolName: string, lang: Lang, marketCode?: string): string {
  const cn = isCn(marketCode);
  if (lang === "zh-Hans") {
    if (toolName === "place_item" || toolName === "place_items") return "3D 零穿模摆放";
    if (toolName === "get_budget" || toolName === "fit_budget") {
      return cn ? "确定性引擎核算国内直采总预算" : "确定性引擎核算 9% GST 到岸价";
    }
    if (toolName === "add_cabinet" || toolName === "auto_cabinets" || toolName === "get_cabinet_bom") return "佛山 1220×2440 开料排料";
    if (toolName === "zhihu_experience" || toolName === "zhihu_perspectives") return "知乎原话逐字核对";
    if (toolName === "pool_estimate") return cn ? "同小区团购阶梯价核算" : "同楼盘拼柜省钱核算";
  }
  if (cn && (toolName === "get_budget" || toolName === "fit_budget")) {
    if (lang === "zh-Hant") return "確定性引擎核算國內直採總預算";
    if (lang === "ja") return "確定エンジンで国内直買総額を算出";
    return "Deterministic domestic direct-sourcing total";
  }
  return TOOL_LABEL[toolName]?.[lang] ?? toolName;
}

/** 流式工具执行实时进度条：展示每个确定性引擎步骤的 ✓ / ⟳ 状态与耗时秒数 */
function LiveToolProgressBar({
  tools,
  activeTool,
  since,
  streamed,
  lang,
  marketCode,
}: {
  tools: ToolTrace[];
  activeTool?: { name: string; label?: string } | null;
  since: number;
  streamed: boolean;
  lang: Lang;
  marketCode?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  const visibleTools = tools.filter((x) => x.name !== NUMERIC_GUARD_TRACE_NAME);
  const secs = Math.max(0, Math.floor((now - since) / 1000));
  const activeStep = streamed
    ? CAPSULE_META.stepWriting[lang]
    : activeTool
      ? (activeTool.label || engineStepLabel(activeTool.name, lang, marketCode))
      : visibleTools.length === 0
        ? CAPSULE_META.stepRouting[lang]
        : CAPSULE_META.stepComputing[lang];
  const recentTools = visibleTools.slice(-4);

  return (
    <div className="s3-copilot-progress" data-testid="copilot-live-progress" role="status" aria-live="polite">
      <div className="s3-copilot-progress-steps">
        <span className="s3-copilot-step done">✓ {CAPSULE_META.stepRead[lang]}</span>
        {recentTools.map((tr, i) => (
          <span key={`${tr.name}-${i}`} className="s3-copilot-step-pair">
            <span className="s3-copilot-arrow" aria-hidden="true">→</span>
            <span className={`s3-copilot-step ${tr.ok ? "done" : "fail"}`} title={tr.summary}>
              {tr.ok ? "✓" : "✕"} {engineStepLabel(tr.name, lang, marketCode)}
            </span>
          </span>
        ))}
        <span className="s3-copilot-step-pair">
          <span className="s3-copilot-arrow" aria-hidden="true">→</span>
          <span
            className="s3-copilot-step active"
            data-testid={activeTool && !streamed ? "copilot-active-tool" : undefined}
            data-tool-name={activeTool && !streamed ? activeTool.name : undefined}
          >
            <span className="s3-copilot-spin" aria-hidden="true">⟳</span> {activeStep}
          </span>
        </span>
      </div>
      <span className="s3-copilot-timer" data-testid="copilot-elapsed-timer">{secs}s</span>
    </div>
  );
}

/** 独立聊天输入组件：打字只重渲染输入栏本身，不再触发整页 Studio、Scene3D 与预算重算 */
const ChatComposer = memo(function ChatComposer(props: {
  draftReset: { text: string; seq: number };
  readyPlan: Floorplan | null;
  scoped: string[];
  setScope: React.Dispatch<React.SetStateAction<string[]>>;
  lang: Lang;
  marketCode?: string;
  locked: boolean;
  demoReadOnly?: boolean;
  hideCapsules?: boolean;
  pending: boolean;
  placeholder: string;
  scopeLabel: string;
  scopeHint: string;
  scopeAll: string;
  uploadLabel: string;
  stopLabel: string;
  sendLabel: string;
  onSend: (text: string) => void;
  onStop: () => void;
  onOpenImport: () => void;
  onDraftChange?: (text: string) => void;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(props.draftReset.text);
    props.onDraftChange?.(props.draftReset.text);
  }, [props.draftReset]);
  const submit = () => {
    if (props.locked || !text.trim()) return;
    const msg = text;
    setText("");
    props.onDraftChange?.("");
    props.onSend(msg);
  };
  const showCapsules = !props.pending && !props.hideCapsules && (props.demoReadOnly || !text.trim());
  return (
    <form className="chat-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {showCapsules && (
        <div className="s3-copilot-capsules" data-testid="copilot-scenario-capsules">
          <div className="s3-copilot-capsules-head">
            <span className="s3-copilot-capsules-label">⚡ {CAPSULE_META.heading[props.lang]}</span>
            {props.demoReadOnly && (
              <span className="s3-copilot-capsules-ro" data-testid="copilot-capsules-readonly-note">
                {CAPSULE_META.readOnlyHint[props.lang]}
              </span>
            )}
          </div>
          <div className="s3-copilot-capsules-list">
            {(isCn(props.marketCode) ? COPILOT_CAPSULES_CN : COPILOT_CAPSULES).map((c) => (
              <button
                key={c.id}
                type="button"
                className="s3-copilot-capsule"
                data-testid={`copilot-capsule-${c.id}`}
                disabled={props.locked}
                onClick={() => props.onSend(c.prompt[props.lang])}
              >
                {c.label[props.lang]}
              </button>
            ))}
          </div>
        </div>
      )}
      {props.readyPlan && (
        <div className="scope-bar" role="group" aria-label={props.scopeLabel} title={props.scopeHint}>
          <span className="muted tiny">{props.scopeLabel}</span>
          <button type="button" className="scope-chip" aria-pressed={!props.scoped.length} disabled={props.locked} onClick={() => props.setScope([])}>{props.scopeAll}</button>
          {props.readyPlan.rooms.map((r) => (
            <button key={r.id} type="button" className="scope-chip" aria-pressed={props.scoped.includes(r.id)} disabled={props.locked}
              onClick={() => props.setScope((cur) => {
                const next = cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id];
                return next.length >= props.readyPlan!.rooms.length ? [] : next;
              })}>
              {r.name[props.lang]}
            </button>
          ))}
        </div>
      )}
      <textarea
        aria-label={props.placeholder}
        maxLength={8000}
        value={text}
        rows={2}
        onChange={(e) => {
          setText(e.target.value);
          props.onDraftChange?.(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={props.placeholder}
        disabled={props.locked}
      />
      <div className="chat-input-bar">
        <button className="icon-btn" type="button" disabled={props.locked} onClick={props.onOpenImport} aria-label={props.uploadLabel} title={props.uploadLabel}><Icon name="plus" /></button>
        {props.pending ? (
          <button className="btn-pill ghost small stop-btn" type="button" onClick={props.onStop}>
            ■ {props.stopLabel}
          </button>
        ) : (
          <button className="send-btn" disabled={props.locked || !text.trim()} aria-label={props.sendLabel}><Icon name="send" /></button>
        )}
      </div>
    </form>
  );
});

export default function Studio({ homeId, initial }: { homeId: string; initial?: StudioInitialData }) {
  const [presetFloorplan, setPresetFloorplan] = useState<Floorplan | null>(() => initial?.presetFloorplan ?? null);
  const [catalog, setCatalog] = useState<Map<string, CatalogItem>>(() => new Map((initial?.catalog ?? []).map((x) => [x.id, x])));
  const [markets, setMarkets] = useState<Market[]>(() => initial?.markets ?? []);
  const [home, setHome] = useState<HomeSummary | null>(() => initial?.home ?? null);
  const [missing, setMissing] = useState(() => Boolean(initial?.missing));
  const [st, setSt] = useState<State | null>(() => initial?.state ?? null);
  const [fpList, setFpList] = useState<FpSummary[]>(() => initial?.fpList ?? []);
  const { user, isFactoryOnly, refreshAuth, openAuthModal, handleAuthRequired, showToast, resumedIntent, clearResumedIntent } = useAuth();
  const isGuest = !user || isFactoryOnly;
  const draftTextRef = useRef("");

  const gateGuest = useCallback(
    (
      actionLabel: string,
      onAuthed?: (u: AuthUser, meta?: AuthSuccessMeta) => void | Promise<void>,
      intent?: AuthIntentScenario,
      nextPath?: string,
    ) => {
      const currentDraft = draftTextRef.current.trim();
      openAuthModal({
        actionLabel,
        intent: intent ?? "general",
        nextPath,
        draftText: currentDraft || undefined,
        homeId: home?.isDemo ? home.id : undefined,
        onAuthed: async (u, meta) => {
          if (onAuthed) {
            await onAuthed(u, meta);
            return;
          }
          if (meta?.homeId) {
            location.href = `/h/${meta.homeId}${meta.designId ? `?plan=${meta.designId}` : ""}`;
            return;
          }
          if (home?.isDemo) {
            const r = await fetch(`/api/homes/${home.id}/clone`, { method: "POST" });
            if (r.ok) {
              const created = (await r.json()) as { home?: { id: string }; design?: { id: string } };
              if (created.home?.id && created.design?.id) {
                location.href = `/h/${created.home.id}?plan=${created.design.id}`;
                return;
              }
            }
          }
        },
      });
    },
    [openAuthModal, home?.id, home?.isDemo],
  );

  // Option A Shell State: pure 4-mode viewport + left rail contextual right drawer + floating AI copilot
  const [viewport, setViewport] = useState<ViewportMode>("design");
  // Item #207: Zero-blank-screen progressive 3D loading state machine & retry counter
  const [sceneRetrySeq, setSceneRetrySeq] = useState(0);
  const [sceneLoading, setSceneLoading] = useState<SceneLoadingState>(() =>
    createInitialSceneLoadingState(0, scene3dChunkResolved),
  );
  const [sceneOverlayMounted, setSceneOverlayMounted] = useState(true);
  const sceneLoadStartRef = useRef<number>(Date.now());
  const scene3dReady = sceneLoading.stage === "ready";
  const [activeTool, setActiveTool] = useState<RailTool | null>("budget");
  const [drawerWide, setDrawerWide] = useState(false);
  const [homeSub, setHomeSub] = useState<HomeSubTab>("walls");
  const [styleSub, setStyleSub] = useState<StyleSubTab>("themes");
  const [decorSub, setDecorSub] = useState<DecorSubTab>("tiling");
  const [chatOpen, setChatOpen] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<RailTool | "chat" | null>(null);
  const [mobileDockOverlay, setMobileDockOverlay] = useState<MobileDockOverlay>(null);

  // Live WYSIWYG draft preview overlays (instant 3D canvas feedback while editing drawer panels)
  const [previewTiling, setPreviewTiling] = useState<TilingSettings | null>(null);
  const [previewCabinets, setPreviewCabinets] = useState<CabinetSettings | null>(null);
  const [previewCeilingWall, setPreviewCeilingWall] = useState<CeilingWallSettings | null>(null);
  const [previewLighting, setPreviewLighting] = useState<LightingSettings | null>(null);
  // Item #169: 3D Free Ceiling Lighting selection & click-to-place mode
  const [selectedLightId, setSelectedLightId] = useState<string | null>(null);
  const [freeLightPlaceActive, setFreeLightPlaceActive] = useState(false);
  const [activeLightPlaceKind, setActiveLightPlaceKind] = useState<CustomLightKind>("spotlight");
  const [previewRenovation, setPreviewRenovation] = useState<RenovationSettings | null>(null); // Stage 11: live 3D renovation preview
  // Item #168 (Kujiale Tier 1): Laser Measure Ruler, Free Wall Edit Preview & Single-Surface Material Brush / Eyedropper
  const [measureActive, setMeasureActive] = useState(false);
  const [measureLines, setMeasureLines] = useState<LaserMeasureLine[]>([]);
  const [measurePendingPt, setMeasurePendingPt] = useState<{ x: number; z: number } | null>(null);
  const [wallEditOpen, setWallEditOpen] = useState(false);
  const [showPlanUnderlay, setShowPlanUnderlay] = useState(false);
  const [planUnderlayOpacity, setPlanUnderlayOpacity] = useState(0.45);
  const [previewFloorplan, setPreviewFloorplan] = useState<Floorplan | null>(null);
  const [brushMode, setBrushMode] = useState<"brush" | "eyedropper" | null>(null);
  const [activeBrushMaterialId, setActiveBrushMaterialId] = useState<string>("wall-fluted-oak-slats");
  const [previewSurfaceFinishes, setPreviewSurfaceFinishes] = useState<SurfaceFinishesState | null>(null);
  const [brushUndoStack, setBrushUndoStack] = useState<SurfaceFinishesState[]>([]);
  const [levelUiOverride, setLevelUiOverride] = useState<{
    designId: string;
    activeLevelIndex?: number;
    viewMode?: LevelViewMode;
    showExteriorShell?: boolean;
  } | null>(null); // Villa Stage B-1: instant optimistic floor/viewMode/exterior-shell switching
  const [cabinetDoorsOpen, setCabinetDoorsOpen] = useState(false); // Stage 11: interactive 3D cabinet door/drawer open state

  const [panoramaRoom, setPanoramaRoom] = useState("");
  // First-Person Walkthrough state (localized view-mode & ceiling look-up wiring)
  const [walkSpawnReq, setWalkSpawnReq] = useState<WalkSpawnRequest | null>(null);
  const [walkTelemetry, setWalkTelemetry] = useState<WalkTelemetry | null>(null);
  const walkPadRef = useRef<VirtualPadState>({ forward: 0, strafe: 0 });
  const walkWakeRef = useRef<(() => void) | null>(null);
  const walkSpawnSeqRef = useRef(0);
  const [importOpen, setImportOpen] = useState(false);
  // Stage 9: Canvas direct manipulation selection, focused drawer room & custom asset modal
  const [selection, setSelection] = useState<CanvasSelection | null>(null);
  // 家具卖场尺码模拟器：点选家具 + 本地实时预览（只读示范屋 / 演示模式下也能试尺码）
  const [sizerUid, setSizerUid] = useState<string | null>(null);
  const [sizerOverride, setSizerOverride] = useState<{ uid: string; customSize?: CustomSize; rot?: number } | null>(null);
  // 成长型儿童房：未登录/示范屋支持只读 3 阶段 3D 演进预览，保存/克隆走既有 Option A 鉴权守卫
  const [previewKidsRoom, setPreviewKidsRoom] = useState<KidsRoomSettings | null>(null);
  const [previewKidsPlacements, setPreviewKidsPlacements] = useState<Placement[] | null>(null);
  const [activeKidsSafetyId, setActiveKidsSafetyId] = useState<string | null>(null);
  const [kidsBusy, setKidsBusy] = useState(false);
  // Item #161: 全屋适娃安全防护 + 完工环保空气监测（甲醛/TVOC）3D 强联动状态
  const [kidsSubTab, setKidsSubTab] = useState<KidsPanelSubTab>("kids_room");
  const [previewWholeSafety, setPreviewWholeSafety] = useState<WholeHomeSafetyState | null>(null);
  const [activeWholeSafetyId, setActiveWholeSafetyId] = useState<string | null>(null);
  const [showWholeSafetyBeacons, setShowWholeSafetyBeacons] = useState(false);
  const [showAirOverlay, setShowAirOverlay] = useState(false);
  const [activeAirRoomId, setActiveAirRoomId] = useState<string | null>(null);
  const [previewAirQuality, setPreviewAirQuality] = useState<AirQualitySettings | null>(null);
  // Item #165: 3D 宠物友好型家装（插电 ⚡ / 非插电双模式实时预览 + 6 项 3D 飞镜体检）
  const [previewPetSettings, setPreviewPetSettings] = useState<PetHomeSettings | null>(null);
  const [previewPetPlacements, setPreviewPetPlacements] = useState<Placement[] | null>(null);
  const [petBusy, setPetBusy] = useState(false);
  const [showPetBeacons, setShowPetBeacons] = useState(false);
  const [activePetAuditId, setActivePetAuditId] = useState<string | null>(null);
  const kidsFocusClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resizeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focusRoomId, setFocusRoomId] = useState<string | null>(null);
  const [focusCwSubTab, setFocusCwSubTab] = useState<"ceiling" | "feature" | null>(null);
  const [assetModal, setAssetModal] = useState<{ open: boolean; tab?: "texture" | "glb"; surface?: "floor" | "wall"; roomId?: string }>({ open: false });
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const stageRef = useRef<HTMLElement>(null);
  const sceneCaptureRef = useRef<RoomSnapshotCaptureFn | null>(null);
  const sceneTourCaptureRef = useRef<WholeHouseTourCaptureFn | null>(null);
  const cameraReadRef = useRef<(() => LiveCameraPose | null) | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captureRoom3D = useCallback(
    (
      targetRoomId?: string,
      opts?: { width?: number; height?: number; customCamera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } },
    ) => sceneCaptureRef.current?.(targetRoomId, opts) ?? null,
    [],
  );
  const captureWholeHouseTour = useCallback<WholeHouseTourCaptureFn>(
    async (rooms, opts) => {
      if (sceneTourCaptureRef.current) {
        return sceneTourCaptureRef.current(rooms, opts);
      }
      return rooms.map((r) => ({ id: r.id, roomId: r.roomId, firstFrameDataUrl: null, lastFrameDataUrl: null }));
    },
    [],
  );
  // Item #195: Zhihu anti-pitfall review post & share poster modal (zero login wall)
  const [zhihuShareOpen, setZhihuShareOpen] = useState(false);
  const [zhihuShareShot, setZhihuShareShot] = useState<string | null>(null);
  const captureLive3DSnapshot = useCallback((): string | null => {
    const pose = cameraReadRef.current?.();
    if (pose && sceneCaptureRef.current) {
      const liveShot = sceneCaptureRef.current(undefined, {
        width: 1080,
        height: 620,
        customCamera: { pos: pose.pos, target: pose.target, fov: pose.fov },
      });
      if (liveShot) return liveShot;
    }
    const roomShot = sceneCaptureRef.current?.(undefined, { width: 1080, height: 620 });
    if (roomShot) return roomShot;
    return captureStageCanvasDataUrl(stageRef.current, 1080);
  }, []);
  const openZhihuShareModal = useCallback(() => {
    const shot = captureLive3DSnapshot();
    setZhihuShareShot(shot);
    setZhihuShareOpen(true);
  }, [captureLive3DSnapshot]);
  // Item #170: Multi-Camera Bookmarks, Live 3D Trajectory Preview / WebM Recording & 720° Material Tags
  const [bookmarkBarOpen, setBookmarkBarOpen] = useState(false);
  const [localBookmarks, setLocalBookmarks] = useState<CameraBookmark[] | null>(null);
  const [showTourAnnotations, setShowTourAnnotations] = useState(true);
  const [renderInitTab, setRenderInitTab] = useState<"ai_fast" | "ai_video" | "virtual_staging" | "video_export">("ai_fast");
  const [trajectoryPose, setTrajectoryPose] = useState<{ pos: [number, number, number]; target: [number, number, number]; fov?: number } | null>(null);
  const [trajectoryPlaying, setTrajectoryPlaying] = useState(false);
  const [trajectoryRecording, setTrajectoryRecording] = useState(false);
  const [trajectoryNotice, setTrajectoryNotice] = useState<string>("");
  const trajectoryRafRef = useRef<number | null>(null);
  const trajectoryStopRef = useRef<(() => void) | null>(null);
  const [photoRoom, setPhotoRoom] = useState<string | null>(null);
  const [stageCaptureUrl, setStageCaptureUrl] = useState<string | null>(null); // Stage 10
  const [renders, setRenders] = useState<RenderInfo[]>(() => initial?.renders ?? []);
  const [draftReset, setDraftReset] = useState({ text: "", seq: 0 });
  const resetDraft = useCallback((text: string) => setDraftReset((d) => ({ text, seq: d.seq + 1 })), []);
  useEffect(() => {
    if (!user || !resumedIntent) return;
    if (resumedIntent.draftText) {
      resetDraft(resumedIntent.draftText);
      setChatOpen(true);
    }
    clearResumedIntent();
  }, [user, resumedIntent, resetDraft, clearResumedIntent]);
  const openPlanAbort = useRef<AbortController | null>(null);
  const hydratedHomeRef = useRef<string | null>(initial ? homeId : null);
  const loadedFpIdRef = useRef<string | null>(
    initial?.presetFloorplan && initial.state && !initial.state.design.awaitingFloorplan && !initial.state.design.importedFloorplan
      ? (initial.state.design.floorplanId ?? "")
      : null,
  );
  const rendersHydratedRef = useRef<string | null>(initial?.renders && initial.state ? initial.state.design.id : null);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState("");
  const [hl, setHl] = useState<string | null>(null);
  const [scope, setScope] = useState<string[]>([]);
  const [tab, setTab] = useState<InspectorTab>("plan");
  const [visitedTabs, setVisitedTabs] = useState<Set<InspectorTab>>(() => new Set(["plan"]));
  const selectTab = useCallback((next: InspectorTab) => {
    setTab(next);
    setVisitedTabs((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }, []);
  const [houseStage, setHouseStage] = useState<HouseStage>("furnish");
  const [xray, setXray] = useState(false);
  const [mepRawXray, setMepRawXray] = useState(true);
  const [mepFloorHeatOverlay, setMepFloorHeatOverlay] = useState(false);
  const [mepPowerStyle, setMepPowerStyle] = useState<PowerConduitStyle>("red");
  const [mepShowHeightRuler, setMepShowHeightRuler] = useState(false);
  const [selectedMepPointId, setSelectedMepPointId] = useState<string | null>(null);
  const [focusEditMepPointId, setFocusEditMepPointId] = useState<string | null>(null);
  const [mepVisibleSystems, setMepVisibleSystems] = useState<MepVisibleSystems>(DEFAULT_MEP_VISIBLE);
  const [highlightedCircuitId, setHighlightedCircuitId] = useState<string | null>(null);
  const [highlightedRunId, setHighlightedRunId] = useState<string | null>(null);
  const [mepRegionOverride, setMepRegionOverride] = useState<MepRegionCode | null>(null);
  const [routingModeOverride, setRoutingModeOverride] = useState<RoutingMode | null>(null);
  const [showWifiHeatmap, setShowWifiHeatmap] = useState(false);
  const [wifiTopologyOverride, setWifiTopologyOverride] = useState<WifiTopology | null>(null);
  const [showHvacOverlay, setShowHvacOverlay] = useState(false);
  const [electricPreviewPatch, setElectricPreviewPatch] = useState<Partial<NonNullable<Design["electric"]>> | null>(null);
  const handleChangeMepRegion = useCallback((next: MepRegionCode | null) => {
    if (isGuest) {
      gateGuest("切换水电地区规范");
      return;
    }
    setMepRegionOverride(next);
    setRoutingModeOverride(null);
  }, [isGuest, gateGuest]);
  const [cutaway, setCutaway] = useState(false);
  const [tour3d, setTour3d] = useState(false);
  const [mepTab, setMepTab] = useState<MepSubTab>("electric");
  const [utilityKind, setUtilityKind] = useState<UtilityPoint["kind"] | undefined>(undefined);
  const [cloningDemo, setCloningDemo] = useState(false);
  const [launchingRealAi, setLaunchingRealAi] = useState(false);
  const aiPromptFiredRef = useRef(false);
  const [demoZhihuAudit, setDemoZhihuAudit] = useState<{
    loaded: boolean;
    audit: CitationAuditSummary | null;
    auditSource: "live" | "gate_self_check" | null;
  }>({ loaded: false, audit: null, auditSource: null });
  const [kanshanWave, setKanshanWave] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "warn" } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const planMenuRef = useRef<HTMLDetailsElement>(null);
  const prefsMenuRef = useRef<HTMLDetailsElement>(null);

  const flashKanshan = useCallback((text: string, tone: "ok" | "warn" = "ok") => {
    setToast({ text, tone });
    if (tone === "ok") setKanshanWave(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast(null);
      setKanshanWave(false);
    }, 4500);
  }, []);

  const [appLang] = useLang();
  const [localLangOverride, setLocalLangOverride] = useState<Lang | null>(null);
  useEffect(() => {
    const saved = readSavedLang();
    if (saved && (home?.isDemo || isGuest)) {
      setLocalLangOverride(saved);
    }
  }, [home?.isDemo, isGuest]);
  const lang: Lang = localLangOverride ?? st?.design.lang ?? appLang;
  const fp = st?.design.awaitingFloorplan ? null : st?.design.importedFloorplan ?? presetFloorplan;
  const baseReadyPlan = fp && (!st?.design.floorplanId || fp.id === st.design.floorplanId) ? fp : null;
  const readyPlan = previewFloorplan ?? baseReadyPlan;
  const sceneViewportActive =
    viewport === "design" ||
    viewport === "walk" ||
    viewport === "plan" ||
    viewport === "photo" ||
    (viewport === "panorama" && tour3d);
  const sceneMountKey = `${st?.design.id ?? ""}/${st?.design.floorplanRevision ?? 0}/${viewport === "panorama" ? "pano" : "3d"}/${sceneRetrySeq}`;
  const prevSceneMountKeyRef = useRef(sceneMountKey);

  // Eagerly preload Scene3D chunk immediately on Studio mount so download runs in parallel with hydration.
  useEffect(() => {
    if (scene3dChunkResolved) {
      setSceneLoading((cur) => transitionSceneLoading(cur, { type: "chunk_loaded" }));
      return;
    }
    const onResolved = () => {
      setSceneLoading((cur) => transitionSceneLoading(cur, { type: "chunk_loaded" }));
    };
    scene3dChunkListeners.add(onResolved);
    void loadScene3DModule().catch((err) => {
      setSceneLoading((cur) =>
        transitionSceneLoading(cur, {
          type: "error",
          reason: err instanceof Error ? err.message : "chunk_load_failed",
        }),
      );
    });
    return () => {
      scene3dChunkListeners.delete(onResolved);
    };
  }, [sceneRetrySeq]);

  // Reset progressive loading state only when SceneBoundary actually remounts (design switch / retry).
  useEffect(() => {
    if (prevSceneMountKeyRef.current === sceneMountKey) return;
    prevSceneMountKeyRef.current = sceneMountKey;
    sceneLoadStartRef.current = Date.now();
    setSceneOverlayMounted(true);
    setSceneLoading(createInitialSceneLoadingState(sceneRetrySeq, scene3dChunkResolved));
  }, [sceneMountKey, sceneRetrySeq]);

  // Drive smooth milestone progress, 4s slow-network hint, and 25s stall recovery timer.
  useEffect(() => {
    if (!sceneViewportActive || sceneLoading.stage === "ready" || sceneLoading.stage === "error") return;
    const id = window.setInterval(() => {
      const elapsedMs = Date.now() - sceneLoadStartRef.current;
      setSceneLoading((cur) => transitionSceneLoading(cur, { type: "tick", elapsedMs }));
    }, 250);
    return () => window.clearInterval(id);
  }, [sceneViewportActive, sceneLoading.stage]);

  // Keep Blueprint overlay mounted briefly so opacity-0 fade-out completes smoothly with zero flash.
  useEffect(() => {
    if (!scene3dReady) {
      setSceneOverlayMounted(true);
      return;
    }
    const tId = window.setTimeout(() => setSceneOverlayMounted(false), 360);
    return () => window.clearTimeout(tId);
  }, [scene3dReady]);

  const handleSceneCanvasCreated = useCallback(() => {
    setSceneLoading((cur) => transitionSceneLoading(cur, { type: "canvas_created" }));
  }, []);
  const handleSceneFirstFrameReady = useCallback(() => {
    setSceneLoading((cur) => transitionSceneLoading(cur, { type: "first_frame_ready" }));
  }, []);
  const handleSceneError = useCallback((reason: string) => {
    setSceneLoading((cur) => transitionSceneLoading(cur, { type: "error", reason }));
  }, []);
  const handleRetryScene3D = useCallback(() => {
    sceneLoadStartRef.current = Date.now();
    setSceneOverlayMounted(true);
    setSceneLoading((cur) =>
      transitionSceneLoading(cur, { type: "retry", chunkAlreadyLoaded: scene3dChunkResolved }),
    );
    setSceneRetrySeq((n) => n + 1);
  }, []);
  const handleFallbackSwitchTo2D = useCallback(() => {
    setViewport("plan");
  }, []);
  const handleFallbackSwitchTo3D = useCallback(() => {
    setViewport("design");
  }, []);
  const dPlacements = st?.design.placements;
  const dUtilityPoints = st?.design.utilityPoints;
  const dElectric = st?.design.electric;
  const dMarket = st?.design.market;

  // Demo Mode: guided interactive walkthrough state, live sub-animations, interactive Agent sandbox & non-destructive enrichment
  type DemoAgentEntry = {
    id: string;
    scenarioId: DemoAgentScenarioId;
    showUser: boolean;
    toolStates: ("pending" | "running" | "done")[];
    showReply: boolean;
    vars: {
      total: string;
      delta: string;
      boards: string | number;
      yieldPct: string | number;
      cabCount: string | number;
      circuits: string | number;
      bridges: string | number;
    };
  };
  const [demo, setDemo] = useState<DemoPlaybackState>(() => createInitialDemoState(false, -1));
  const [demoVisualStage, setDemoVisualStage] = useState<DemoVisualStage>(() =>
    resolveDemoVisualStage(0, "done", 0),
  );
  const [preservedDemoDesign, setPreservedDemoDesign] = useState<Design | null>(null);
  const [demoHandoverSuggestions, setDemoHandoverSuggestions] = useState(false);
  const [demoStyleIdx, setDemoStyleIdx] = useState(0);
  const [demoCabDoorsOpen, setDemoCabDoorsOpen] = useState(false);
  const [demoSunHour, setDemoSunHour] = useState(9.0);
  const [demoMepPhase, setDemoMepPhase] = useState(0);
  const [demoAiStage, setDemoAiStage] = useState(0);
  const [demoAgentEntries, setDemoAgentEntries] = useState<DemoAgentEntry[]>([]);
  const [demoAgentThemeId, setDemoAgentThemeId] = useState<StyleThemeId | null>(null);
  const [demoAgentDoorsOpen, setDemoAgentDoorsOpen] = useState(false);
  const [demoAgentXray, setDemoAgentXray] = useState(false);
  const [demoAgentRunningId, setDemoAgentRunningId] = useState<DemoAgentScenarioId | null>(null);
  const demoAgentTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // 2D Blueprint -> 3D Extrusion Build Animation state (triggered on custom floorplan import/create/replay)
  const [buildAnimSeq, setBuildAnimSeq] = useState(0);
  const [buildAnimSkipSeq, setBuildAnimSkipSeq] = useState(0);
  const [buildAnimHud, setBuildAnimHud] = useState<{ visible: boolean; phase: BuildAnimPhase; progress: number }>({
    visible: false,
    phase: "idle",
    progress: 0,
  });
  const buildAnimDoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buildAnimFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buildAnimFallbackRafRef = useRef<number | null>(null);
  const buildAnimWebglAliveRef = useRef(false);
  const buildAnimConsumedDesignRef = useRef<string | null>(null);

  const clearBuildAnimTimers = useCallback(() => {
    if (buildAnimDoneTimerRef.current) {
      clearTimeout(buildAnimDoneTimerRef.current);
      buildAnimDoneTimerRef.current = null;
    }
    if (buildAnimFallbackTimerRef.current) {
      clearTimeout(buildAnimFallbackTimerRef.current);
      buildAnimFallbackTimerRef.current = null;
    }
    if (buildAnimFallbackRafRef.current !== null) {
      cancelAnimationFrame(buildAnimFallbackRafRef.current);
      buildAnimFallbackRafRef.current = null;
    }
  }, []);

  useEffect(() => clearBuildAnimTimers, [clearBuildAnimTimers]);

  const scheduleBuildAnimFadeOut = useCallback((ms = 1750) => {
    if (buildAnimDoneTimerRef.current) clearTimeout(buildAnimDoneTimerRef.current);
    buildAnimDoneTimerRef.current = setTimeout(() => {
      setBuildAnimHud((prev) => (prev.phase === "done" ? { ...prev, visible: false } : prev));
    }, ms);
  }, []);

  const handleBuildAnimState = useCallback(
    (state: { active: boolean; phase: BuildAnimPhase; progress: number }) => {
      buildAnimWebglAliveRef.current = true;
      if (buildAnimFallbackTimerRef.current) {
        clearTimeout(buildAnimFallbackTimerRef.current);
        buildAnimFallbackTimerRef.current = null;
      }
      if (buildAnimFallbackRafRef.current !== null) {
        cancelAnimationFrame(buildAnimFallbackRafRef.current);
        buildAnimFallbackRafRef.current = null;
      }
      setBuildAnimHud({ visible: true, phase: state.phase, progress: state.progress });
      if (state.phase === "done") {
        scheduleBuildAnimFadeOut(1750);
      }
    },
    [scheduleBuildAnimFadeOut],
  );

  const startBuildAnim = useCallback(() => {
    clearBuildAnimTimers();
    setViewport("design");
    const reduced = typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (reduced) {
      setBuildAnimHud({ visible: true, phase: "done", progress: 1 });
      scheduleBuildAnimFadeOut(1100);
      return;
    }
    buildAnimWebglAliveRef.current = false;
    setBuildAnimSeq((s) => s + 1);
    setBuildAnimHud({ visible: true, phase: "scan", progress: 0 });

    // Graceful fallback driver when WebGL is disabled (e.g. headless environments) so HUD still settles cleanly
    const startTs = performance.now();
    buildAnimFallbackTimerRef.current = setTimeout(() => {
      if (buildAnimWebglAliveRef.current) return;
      const tick = () => {
        if (buildAnimWebglAliveRef.current) return;
        const elapsedSec = (performance.now() - startTs) / 1000;
        const snap = evaluateBuildAnim(elapsedSec, BUILD_ANIM_SPEC);
        setBuildAnimHud({ visible: true, phase: snap.phase, progress: snap.progress });
        if (snap.done) {
          buildAnimFallbackRafRef.current = null;
          scheduleBuildAnimFadeOut(1750);
          return;
        }
        buildAnimFallbackRafRef.current = requestAnimationFrame(tick);
      };
      buildAnimFallbackRafRef.current = requestAnimationFrame(tick);
    }, 240);
  }, [clearBuildAnimTimers, scheduleBuildAnimFadeOut]);

  const skipBuildAnim = useCallback(() => {
    clearBuildAnimTimers();
    setBuildAnimSkipSeq((s) => s + 1);
    setBuildAnimHud({ visible: true, phase: "done", progress: 1 });
    scheduleBuildAnimFadeOut(1150);
  }, [clearBuildAnimTimers, scheduleBuildAnimFadeOut]);

  // Trigger Scenario A: one-shot entry from /homes/new after uploading a custom floorplan (refresh never replays)
  const importedDesignId = st?.design.importedFloorplan ? st.design.id : null;
  useEffect(() => {
    if (!importedDesignId || typeof window === "undefined") return;
    if (buildAnimConsumedDesignRef.current === importedDesignId) return;
    buildAnimConsumedDesignRef.current = importedDesignId;
    const { shouldPlay, cleanedSearch } = consumePendingBuildAnim(importedDesignId, window.location.search);
    if (cleanedSearch !== null) {
      window.history.replaceState(null, "", `${window.location.pathname}${cleanedSearch}${window.location.hash}`);
    }
    if (shouldPlay) {
      startBuildAnim();
    }
  }, [importedDesignId, startBuildAnim]);
  const demoAutoInitRef = useRef(false);
  const demoPromptSetRef = useRef(false);
  const demoActiveTurn: DemoTurnNumber = demo.active ? demoTurnFromStepIndex(demo.stepIndex) : 0;
  const demoStep = demo.active && demoActiveTurn > 0 ? getDemoStep(demoActiveTurn - 1) : null;
  const demoHighlight = demoStep?.action.highlightTarget ?? null;
  const demoAnim = demoStep?.action.animation ?? null;
  const demoH3ShowcaseStage =
    demo.active && demoVisualStage.turn === 6 ? demoVisualStage.h3ShowcaseStage : "none";
  const demoH3ShowcaseActive = demoH3ShowcaseStage !== "none";

  // Clear live draft overlays when active design changes or tool switches away
  const activeDesignId = st?.design.id;
  useEffect(() => {
    setPreviewTiling(null);
    setPreviewCabinets(null);
    setPreviewCeilingWall(null);
    setPreviewLighting(null);
    setLevelUiOverride(null);
    setMepRegionOverride(null);
    setRoutingModeOverride(null);
    setWifiTopologyOverride(null);
    setSelection(null); // Stage 9
    setSizerUid(null); // 家具卖场尺码模拟器
    setSizerOverride(null);
  }, [activeDesignId]);

  useEffect(() => {
    if (!mepRegionOverride) setRoutingModeOverride(null);
  }, [dElectric?.routingMode, mepRegionOverride]);

  useEffect(() => {
    setWifiTopologyOverride(null);
  }, [dElectric?.wifiTopology]);

  // Stage 9: Merge user-uploaded custom .glb models into the live catalog map
  const effectiveCatalog = useMemo(() => {
    const customGlbs = st?.design.customAssets?.items?.filter((a) => a.kind === "glb");
    if (!st || !customGlbs?.length) return catalog;
    const merged = new Map(catalog);
    for (const a of customGlbs) {
      if (a.kind === "glb") {
        const ci = customAssetToCatalogItem(a, st.design.id);
        merged.set(ci.id, ci);
      }
    }
    return merged;
  }, [catalog, st]);

  const demoEnrichOverrides: DemoEnrichOverrides | undefined = useMemo(() => {
    if (!demo.active || !demoStep) return undefined;
    if (demoAgentThemeId) {
      return { themeId: demoAgentThemeId };
    }
    if (demoStep.action.animation === "style_cycle") {
      return { themeId: DEMO_STYLE_CYCLE_IDS[demoStyleIdx % DEMO_STYLE_CYCLE_IDS.length] };
    }
    if (demoStep.action.animation === "sun_sweep") {
      return { lightingHour: demoSunHour };
    }
    return undefined;
  }, [demo.active, demoStep, demoAgentThemeId, demoStyleIdx, demoSunHour]);

  // 5-Turn Conversational Demo: precomputed bundle + O(1) progressive per-tool 3D sub-stage selection
  const demoConvBundle = useMemo(
    () => (demo.active && readyPlan && st ? buildConversationalDemoBundle(readyPlan, st.design) : null),
    [demo.active, readyPlan, st],
  );
  const demoConvState = useMemo(
    () =>
      demoConvBundle
        ? selectConversationalDemoState(demoConvBundle, demoVisualStage.turn, demoVisualStage.completedTools)
        : null,
    [demoConvBundle, demoVisualStage.turn, demoVisualStage.completedTools],
  );
  const demoDesign = useMemo(() => {
    if (demo.active && demoConvState) return demoConvState.design;
    if (
      !demo.active &&
      preservedDemoDesign &&
      st &&
      preservedDemoDesign.id === st.design.id &&
      preservedDemoDesign.updatedAt === st.design.updatedAt
    ) {
      return preservedDemoDesign;
    }
    return null;
  }, [demo.active, demoConvState, preservedDemoDesign, st]);

  // Baseline cost for live style delta badges (strictly in-memory, zero DB writes)
  const demoBaseCostLocal = useMemo(() => {
    if (!demo.active || !readyPlan || !st) return null;
    const base = enrichDesignForDemo(readyPlan, st.design, demoStep ?? undefined);
    return computeThemeCostBreakdown(base, base.market, undefined, readyPlan).totalLocal;
  }, [demo.active, readyPlan, st, demoStep]);

  const effectiveTiling = (demo.active ? undefined : previewTiling) ?? demoDesign?.tiling ?? st?.design.tiling;
  const effectiveCabinets = (demo.active ? undefined : previewCabinets) ?? demoDesign?.cabinets ?? st?.design.cabinets;
  const effectiveCeilingWall = (demo.active ? undefined : previewCeilingWall) ?? demoDesign?.ceilingWall ?? st?.design.ceilingWall;
  const effectiveLighting = (demo.active ? undefined : previewLighting) ?? demoDesign?.lighting ?? st?.design.lighting;
  const effectiveRenovation = (demo.active ? undefined : previewRenovation) ?? demoDesign?.renovation ?? st?.design.renovation;
  const effectiveSurfaceFinishes = previewSurfaceFinishes ?? st?.design.surfaceFinishes;
  const activeBrushSpec = findSurfaceMaterial(activeBrushMaterialId) ?? SURFACE_MATERIALS[0];
  const effectiveCabinetDoorsOpen = demo.active
    ? (demoVisualStage.cabinetDoorsOpen ? demoCabDoorsOpen : demoAgentDoorsOpen)
    : cabinetDoorsOpen;
  const effectiveXray = demo.active ? (demoVisualStage.xray || demoAgentXray) : xray;

  // Villa Stage B-1: Multi-story effective levels, active floorplan & level-scoped placements/cabinets
  const rawLevels = demoDesign?.levels ?? st?.design.levels;
  const effectiveLevels: LevelsSettings | undefined = useMemo(() => {
    if (!rawLevels) return undefined;
    if (!levelUiOverride || levelUiOverride.designId !== st?.design.id) return rawLevels;
    const nextViewMode = levelUiOverride.viewMode ?? rawLevels.viewMode;
    return {
      ...rawLevels,
      ...(levelUiOverride.activeLevelIndex !== undefined ? { activeLevelIndex: levelUiOverride.activeLevelIndex } : {}),
      ...(nextViewMode ? { viewMode: nextViewMode, showStacked3D: nextViewMode !== "single" } : {}),
      ...(levelUiOverride.showExteriorShell !== undefined ? { showExteriorShell: levelUiOverride.showExteriorShell } : {}),
    };
  }, [rawLevels, levelUiOverride, st?.design.id]);

  const isMultiLevel = Boolean(effectiveLevels?.enabled && effectiveLevels.levels.length > 1);
  const activeLevelIndex = effectiveLevels?.activeLevelIndex ?? 0;
  const activeLevelViewMode: LevelViewMode =
    effectiveLevels?.viewMode ?? (effectiveLevels?.showStacked3D === false ? "single" : "stacked");
  const showExteriorShell = effectiveLevels?.showExteriorShell !== false;
  const hasExteriorShellData = Boolean(effectiveLevels?.roof || (effectiveLevels?.exterior?.length ?? 0) > 0);

  const activeFloorplan = useMemo(
    () => (readyPlan ? resolveLevelFloorplan(readyPlan, effectiveLevels, activeLevelIndex) : null),
    [readyPlan, effectiveLevels, activeLevelIndex],
  );

  const activeLevelPlacements = useMemo(() => {
    const all = previewPetPlacements ?? previewKidsPlacements ?? st?.design.placements ?? [];
    return isMultiLevel ? filterPlacementsForLevel(all, activeLevelIndex) : all;
  }, [previewPetPlacements, previewKidsPlacements, st?.design.placements, isMultiLevel, activeLevelIndex]);

  const activeLevelCabinets: CabinetSettings | undefined = useMemo(() => {
    if (!effectiveCabinets) return undefined;
    if (!isMultiLevel) return effectiveCabinets;
    return {
      ...effectiveCabinets,
      items: filterCabinetsForLevel(effectiveCabinets, activeLevelIndex),
    };
  }, [effectiveCabinets, isMultiLevel, activeLevelIndex]);

  const activeLevelDesign: Design | null = useMemo(() => {
    const base = demoDesign ?? st?.design;
    if (!base) return null;
    if (!isMultiLevel) return base;
    return {
      ...base,
      placements: activeLevelPlacements,
      cabinets: activeLevelCabinets ?? {
        items: [],
        boardFormatId: base.cabinets?.boardFormatId ?? "tall_1220x2750",
        kerfMm: base.cabinets?.kerfMm ?? 3,
        minOffcutMm: base.cabinets?.minOffcutMm ?? 150,
      },
      levels: effectiveLevels,
    };
  }, [demoDesign, st?.design, isMultiLevel, activeLevelPlacements, activeLevelCabinets, effectiveLevels]);

  // 家具实时摆放（含卖场尺码模拟器实时预览的 customSize / rot，以及只读示范屋成长型儿童房 3 阶段预览），供 Scene3D 与格局风水引擎同步使用
  const scenePlacements = useMemo(() => {
    const base = demoDesign?.placements ?? previewPetPlacements ?? previewKidsPlacements ?? st?.design.placements ?? [];
    const ov = sizerOverride;
    if (!ov || !base.some((p) => p.uid === ov.uid)) return base;
    return base.map((p) => {
      if (p.uid !== ov.uid) return p;
      const next = { ...p };
      if (ov.customSize) next.customSize = ov.customSize;
      else delete next.customSize;
      if (ov.rot !== undefined) next.rot = ov.rot;
      return next;
    });
  }, [demoDesign, previewPetPlacements, previewKidsPlacements, st?.design.placements, sizerOverride]);

  useEffect(() => {
    setPreviewKidsRoom(null);
    setPreviewKidsPlacements(null);
    setActiveKidsSafetyId(null);
    setPreviewPetSettings(null);
    setPreviewPetPlacements(null);
    setActivePetAuditId(null);
    setPreviewFloorplan(null);
    setPreviewSurfaceFinishes(null);
    setBrushUndoStack([]);
    setMeasureLines([]);
    setMeasurePendingPt(null);
    setLocalBookmarks(null);
  }, [st?.design.id, demo.active]);

  // 面板联动 3D 平滑飞镜 + 聚光灯焦点状态
  const [cameraFocus, setCameraFocus] = useState<CameraFocusTarget | null>(null);
  const focusSeqRef = useRef(0);
  const focusCamera = useCallback((target: Omit<CameraFocusTarget, "seq"> | null) => {
    if (!target) {
      setCameraFocus(null);
      return;
    }
    focusSeqRef.current += 1;
    setCameraFocus({ ...target, seq: focusSeqRef.current });
  }, []);
  useEffect(() => {
    setCameraFocus(null);
  }, [activeTool, st?.design.id, activeLevelIndex]);

  const effectiveBookmarks: CameraBookmark[] = useMemo(
    () => localBookmarks ?? st?.design.cameraBookmarks ?? [],
    [localBookmarks, st?.design.cameraBookmarks],
  );

  const commitBookmarks = useCallback(
    (next: CameraBookmark[]) => {
      setLocalBookmarks(next);
      if (!isGuest && !demo.active && !home?.isDemo && !savingRef.current) {
        void patch({ cameraBookmarks: next });
      }
    },
    [isGuest, demo.active, home?.isDemo, patch],
  );

  const handleSaveCurrentBookmark = useCallback(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return;
    const pose = cameraReadRef.current?.();
    const fallbackPos: [number, number, number] = pose
      ? pose.pos
      : [
          Math.round(((fp.bounds.minX + fp.bounds.maxX) / 2 + 2.8) * 100) / 100,
          3.8,
          Math.round(((fp.bounds.minZ + fp.bounds.maxZ) / 2 + 3.2) * 100) / 100,
        ];
    const fallbackTarget: [number, number, number] = pose
      ? pose.target
      : [
          Math.round(((fp.bounds.minX + fp.bounds.maxX) / 2) * 100) / 100,
          0.9,
          Math.round(((fp.bounds.minZ + fp.bounds.maxZ) / 2) * 100) / 100,
        ];
    const auto = autoNameCameraBookmark(fp, fallbackPos, fallbackTarget, effectiveBookmarks.length, lang);
    const bm: CameraBookmark = {
      id: `cam-${Date.now().toString(36).slice(-5)}`,
      name: auto.name,
      roomId: auto.roomId,
      pos: fallbackPos,
      target: fallbackTarget,
      fov: pose?.fov ?? 52,
      createdAt: Date.now(),
    };
    commitBookmarks([...effectiveBookmarks, bm]);
    flashKanshan(lang === "en" ? `Saved camera: ${bm.name}` : `已收藏机位：${bm.name}`, "ok");
  }, [activeFloorplan, readyPlan, effectiveBookmarks, lang, commitBookmarks]);

  const handleGenerateRecommendedBookmarks = useCallback(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return;
    const presets = generateRecommendedBookmarks(fp, scenePlacements, lang);
    commitBookmarks(presets);
    flashKanshan(lang === "en" ? "Generated 4 flagship camera views" : "已一键生成全屋 4 大推荐机位", "ok");
  }, [activeFloorplan, readyPlan, scenePlacements, lang, commitBookmarks]);

  const handleDeleteBookmark = useCallback(
    (id: string) => {
      commitBookmarks(effectiveBookmarks.filter((b) => b.id !== id));
    },
    [effectiveBookmarks, commitBookmarks],
  );

  const stopTrajectoryPlayback = useCallback(() => {
    if (trajectoryRafRef.current !== null) {
      cancelAnimationFrame(trajectoryRafRef.current);
      trajectoryRafRef.current = null;
    }
    trajectoryStopRef.current?.();
    trajectoryStopRef.current = null;
    setTrajectoryPlaying(false);
    setTrajectoryRecording(false);
    setTrajectoryPose(null);
  }, []);

  useEffect(() => () => stopTrajectoryPlayback(), [stopTrajectoryPlayback]);

  const handleFocusBookmark = useCallback(
    (bm: CameraBookmark) => {
      stopTrajectoryPlayback();
      if (viewport !== "design") {
        setPhotoRoom(null);
        setViewport("design");
      }
      focusCamera({
        x: bm.target[0],
        y: bm.target[1],
        z: bm.target[2],
        fromPos: bm.pos,
        fov: bm.fov,
        label: bm.name,
        color: "#2563EB",
        radius: 0.3,
      });
    },
    [stopTrajectoryPlayback, viewport, focusCamera],
  );

  const handleFocusWallCamera = useCallback(
    (elev: RoomWallElevation) => {
      stopTrajectoryPlayback();
      if (viewport !== "design") {
        setPhotoRoom(null);
        setViewport("design");
      }
      focusCamera({
        x: elev.cameraFocus.x,
        y: elev.cameraFocus.y,
        z: elev.cameraFocus.z,
        fromPos: elev.cameraFocus.fromPos,
        distance: elev.cameraFocus.distance,
        label: elev.cameraFocus.label,
        color: "#0284C7",
        radius: 0.35,
      });
    },
    [stopTrajectoryPlayback, viewport, focusCamera],
  );

  const handlePreviewTrajectory3D = useCallback(
    (customFrames?: CameraBookmark[], secPerSeg = 3) => {
      const fp = activeFloorplan ?? readyPlan;
      if (!fp) return;
      stopTrajectoryPlayback();
      const frames =
        customFrames && customFrames.length >= 2
          ? customFrames
          : effectiveBookmarks.length >= 2
            ? effectiveBookmarks
            : generateDefaultTourKeyframes(fp, scenePlacements, lang);
      if (frames.length < 2) return;
      if (viewport !== "design") {
        setPhotoRoom(null);
        setViewport("design");
      }
      setTrajectoryNotice("");
      setTrajectoryPlaying(true);
      const totalMs = Math.max(2000, (frames.length - 1) * secPerSeg * 1000);
      const startTs = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - startTs) / totalMs);
        const pose = sampleKeyframeTrajectory(frames, p, { secPerSegment: secPerSeg });
        if (pose) {
          setTrajectoryPose({ pos: pose.pos, target: pose.target, fov: pose.fov });
        }
        if (p < 1) {
          trajectoryRafRef.current = requestAnimationFrame(step);
        } else {
          trajectoryRafRef.current = null;
          setTrajectoryPlaying(false);
        }
      };
      trajectoryRafRef.current = requestAnimationFrame(step);
    },
    [activeFloorplan, readyPlan, stopTrajectoryPlayback, effectiveBookmarks, scenePlacements, lang, viewport],
  );

  const handleRecordWebm3D = useCallback(async () => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp || trajectoryRecording) return;
    stopTrajectoryPlayback();
    const frames =
      effectiveBookmarks.length >= 2
        ? effectiveBookmarks
        : generateDefaultTourKeyframes(fp, scenePlacements, lang);
    if (frames.length < 2) return;
    if (viewport !== "design") {
      setPhotoRoom(null);
      setViewport("design");
    }

    const canvas = webglCanvasRef.current ?? stageRef.current?.querySelector("canvas") ?? null;
    const canCapture =
      Boolean(canvas) &&
      typeof canvas?.captureStream === "function" &&
      typeof MediaRecorder !== "undefined";

    if (!canCapture || !canvas) {
      setTrajectoryNotice(
        lang === "en"
          ? "Browser lacks live WebM MediaRecorder — previewing smooth 3D trajectory instead."
          : "当前浏览器环境不支持实时 WebM 编码，已自动切换为平滑 3D 轨迹预览（可在效果图→视频导出获取分镜）。",
      );
      handlePreviewTrajectory3D(frames, 2);
      return;
    }

    const preferredMime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    });

    try {
      const stream = canvas.captureStream(30);
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, videoBitsPerSecond: 3_500_000 })
        : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: preferredMime ?? "video/webm" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = `kanshan-3d-tour-${fp.id}.webm`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          setTrajectoryNotice(lang === "en" ? "Exported WebM tour video ✓" : "已录制并导出室内漫游 WebM 视频 ✓");
        }
        setTrajectoryRecording(false);
        setTrajectoryPlaying(false);
      };
      recorder.onerror = () => {
        setTrajectoryNotice(
          lang === "en" ? "WebM codec unavailable in headless mode — trajectory previewed." : "当前环境编码器受限，已降级完成轨迹演示。",
        );
        setTrajectoryRecording(false);
        setTrajectoryPlaying(false);
      };

      setTrajectoryRecording(true);
      setTrajectoryPlaying(true);
      setTrajectoryNotice(lang === "en" ? "Recording 30fps WebM tour…" : "正在 30fps 录制室内漫游视频…");
      recorder.start(200);

      const totalMs = Math.max(2400, (frames.length - 1) * 2000);
      const startTs = performance.now();
      trajectoryStopRef.current = () => {
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {}
      };
      const tick = (now: number) => {
        const p = Math.min(1, (now - startTs) / totalMs);
        const pose = sampleKeyframeTrajectory(frames, p, { secPerSegment: 2 });
        if (pose) setTrajectoryPose({ pos: pose.pos, target: pose.target, fov: pose.fov });
        if (p < 1) {
          trajectoryRafRef.current = requestAnimationFrame(tick);
        } else {
          trajectoryRafRef.current = null;
          try {
            if (recorder.state !== "inactive") recorder.stop();
          } catch {
            setTrajectoryRecording(false);
            setTrajectoryPlaying(false);
          }
        }
      };
      trajectoryRafRef.current = requestAnimationFrame(tick);
    } catch {
      setTrajectoryNotice(
        lang === "en"
          ? "WebM capture unsupported here — switched to live 3D trajectory preview."
          : "当前环境不支持实时 WebM 录制，已优雅降级为 3D 轨迹预览。",
      );
      setTrajectoryRecording(false);
      handlePreviewTrajectory3D(frames, 2);
    }
  }, [activeFloorplan, readyPlan, trajectoryRecording, stopTrajectoryPlayback, effectiveBookmarks, scenePlacements, lang, viewport, handlePreviewTrajectory3D]);

  // Unified 3D Staggered Placement Choreography & Spatial Layout Narration Driver
  // Powers BOTH ?demo=1 walkthroughs AND formal AI chat (auto_furnish / place_items / add_cabinet) & manual adds identically.
  const [demoPacingSpeed, setDemoPacingSpeed] = useState<PlacementSpeed>("1x");
  const [placementArrivals, setPlacementArrivals] = useState<ReadonlyMap<string, PlacementArrivalSpec>>(() => new Map());
  const [placementSettleSeq, setPlacementSettleSeq] = useState(0);
  const [placementChoreoBusy, setPlacementChoreoBusy] = useState(false);
  const [activePlacementBeat, setActivePlacementBeat] = useState<PlacementNarrationBeat | null>(null);
  const [choreographyFocus, setChoreographyFocus] = useState<{ x: number; z: number; seq: number } | null>(null);
  const choreoTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const choreoFocusSeqRef = useRef(0);
  const choreoDesignKeyRef = useRef<string>("");
  const choreoPrevPlacementIdsRef = useRef<Set<string> | null>(null);
  const choreoPrevCabinetIdsRef = useRef<Set<string> | null>(null);
  const choreoSkipNextRef = useRef(false);
  const choreoFinishAtMsRef = useRef(0);

  const clearChoreoTimers = useCallback(() => {
    for (const tid of choreoTimersRef.current) clearTimeout(tid);
    choreoTimersRef.current = [];
  }, []);

  const settlePlacementChoreography = useCallback((skipNextDiff = false) => {
    clearChoreoTimers();
    choreoFinishAtMsRef.current = 0;
    if (skipNextDiff) choreoSkipNextRef.current = true;
    setPlacementChoreoBusy(false);
    setActivePlacementBeat(null);
    setChoreographyFocus(null);
    setPlacementArrivals(new Map());
    setPlacementSettleSeq((s) => s + 1);
  }, [clearChoreoTimers]);

  useEffect(() => () => clearChoreoTimers(), [clearChoreoTimers]);

  useEffect(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp || !st?.design) return;

    const cabItems = effectiveCabinets?.items ?? [];
    const nextPIds = scenePlacements.map((p) => p.uid);
    const nextCIds = cabItems.map((c) => c.id);
    const nextKey = `${st.design.id}:${fp.id}:${demo.active ? "demo" : "live"}`;

    // Initial mount or switching design / entering demo: snapshot existing IDs settled without rain-from-sky
    if (choreoDesignKeyRef.current !== nextKey || choreoPrevPlacementIdsRef.current === null) {
      choreoDesignKeyRef.current = nextKey;
      choreoPrevPlacementIdsRef.current = new Set(nextPIds);
      choreoPrevCabinetIdsRef.current = new Set(nextCIds);
      choreoSkipNextRef.current = false;
      choreoFinishAtMsRef.current = 0;
      clearChoreoTimers();
      setPlacementChoreoBusy(false);
      setActivePlacementBeat(null);
      setChoreographyFocus(null);
      setPlacementArrivals(new Map());
      return;
    }

    const addedPIdSet = new Set(diffNewPlacementIds(choreoPrevPlacementIdsRef.current, nextPIds));
    const addedCIdSet = new Set(diffNewPlacementIds(choreoPrevCabinetIdsRef.current ?? new Set(), nextCIds));
    choreoPrevPlacementIdsRef.current = new Set(nextPIds);
    choreoPrevCabinetIdsRef.current = new Set(nextCIds);

    if (addedPIdSet.size === 0 && addedCIdSet.size === 0) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const skipNow = choreoSkipNextRef.current || reducedMotion;
    choreoSkipNextRef.current = false;

    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const plan = buildPlacementChoreography({
      newPlacements: scenePlacements.filter((p) => addedPIdSet.has(p.uid)),
      allPlacements: scenePlacements,
      newCabinets: cabItems.filter((c) => addedCIdSet.has(c.id)),
      catalog: effectiveCatalog,
      floorplan: fp,
      market: st.design.market,
      lang,
      speed: demo.active ? demoPacingSpeed : "1x",
      nowMs,
      immediate: skipNow,
    });

    if (skipNow || plan.arrivals.length === 0) {
      clearChoreoTimers();
      choreoFinishAtMsRef.current = 0;
      setPlacementChoreoBusy(false);
      setActivePlacementBeat(null);
      setChoreographyFocus(null);
      setPlacementArrivals(new Map());
      setPlacementSettleSeq((s) => s + 1);
      return;
    }

    clearChoreoTimers();
    choreoFinishAtMsRef.current = Math.max(choreoFinishAtMsRef.current, nowMs + plan.totalDurationMs);
    setPlacementChoreoBusy(true);
    setPlacementArrivals((prev) => {
      const merged = new Map(prev);
      for (const [id, spec] of plan.arrivalMap) merged.set(id, spec);
      return merged;
    });

    // Schedule synchronized real-metric layout narration beats (throttled per zone/headline so every rationale is readable)
    let lastShownHeadline = "";
    let lastShownAt = -1000;
    const minHeadlineGapMs = demo.active && demoPacingSpeed === "instant" ? 120 : demo.active && demoPacingSpeed === "2x" ? 360 : 580;

    for (let i = 0; i < plan.beats.length; i++) {
      const beat = plan.beats[i];
      const isFirst = i === 0;
      const isLastBeat = i === plan.beats.length - 1;
      const headlineChanged = beat.headline !== lastShownHeadline;
      const enoughGap = beat.delayMs - lastShownAt >= minHeadlineGapMs;
      if (!isFirst && !isLastBeat && (!headlineChanged || !enoughGap)) continue;

      lastShownHeadline = beat.headline;
      lastShownAt = beat.delayMs;

      const tid = setTimeout(() => {
        setActivePlacementBeat(beat);
        choreoFocusSeqRef.current += 1;
        setChoreographyFocus({
          x: beat.focusPoint.x,
          z: beat.focusPoint.z,
          seq: choreoFocusSeqRef.current,
        });
      }, beat.delayMs);
      choreoTimersRef.current.push(tid);
    }

    // Mark staggered placement arrivals finished once the last piece lands (so Demo auto-play advances cleanly afterwards)
    const remainingBusyMs = Math.max(120, Math.ceil(choreoFinishAtMsRef.current - nowMs) + 160);
    const doneTid = setTimeout(() => {
      choreoFinishAtMsRef.current = 0;
      setPlacementChoreoBusy(false);
    }, remainingBusyMs);
    choreoTimersRef.current.push(doneTid);

    // Hold final rationale briefly after last piece settles, then fade cleanly
    const clearTid = setTimeout(() => {
      setActivePlacementBeat(null);
      setChoreographyFocus(null);
    }, remainingBusyMs + 2200);
    choreoTimersRef.current.push(clearTid);
  }, [
    scenePlacements,
    effectiveCabinets,
    activeFloorplan,
    readyPlan,
    st?.design,
    effectiveCatalog,
    lang,
    demo.active,
    demoPacingSpeed,
    clearChoreoTimers,
  ]);

  // 格局风水：全量同步实时 scenePlacements / effectiveCabinets / effectiveLevels / home.north；切入自动开叠层，离开自动收起（除非用户手动固定）
  const [showFengshuiOverlay, setShowFengshuiOverlay] = useState(false);
  const fsManualOverlayRef = useRef(false);
  const fsWasOpenRef = useRef(false);
  const [activeFengshuiFindingId, setActiveFengshuiFindingId] = useState<string | null>(null);
  const [fsApplyingId, setFsApplyingId] = useState<string | null>(null);
  const fengshuiDesign = useMemo<Design | null>(() => {
    const base = demoDesign ?? st?.design;
    if (!base) return null;
    return {
      ...base,
      placements: scenePlacements,
      cabinets: effectiveCabinets,
      levels: effectiveLevels,
    };
  }, [demoDesign, st?.design, scenePlacements, effectiveCabinets, effectiveLevels]);
  const fengshuiReport = useMemo(
    () => (readyPlan && fengshuiDesign ? analyzeFengshui(home ? { north: home.north } : null, fengshuiDesign, activeLevelIndex, readyPlan) : null),
    [readyPlan, fengshuiDesign, home, activeLevelIndex],
  );
  const handleToggleFengshuiOverlay = useCallback((v: boolean) => {
    fsManualOverlayRef.current = v;
    setShowFengshuiOverlay(v);
  }, []);
  useEffect(() => {
    const fsOpen =
      activeTool === "fengshui" ||
      mobileSheet === "fengshui" ||
      (demo.active && demoVisualStage.fengshuiOverlay);
    if (fsOpen && !fsWasOpenRef.current) {
      fsManualOverlayRef.current = false;
      setShowFengshuiOverlay(true);
    } else if (!fsOpen && fsWasOpenRef.current) {
      if (!fsManualOverlayRef.current) setShowFengshuiOverlay(false);
      setActiveFengshuiFindingId(null);
    }
    fsWasOpenRef.current = fsOpen;
  }, [activeTool, mobileSheet, demo.active, demoVisualStage.fengshuiOverlay]);

  // 统一点选聚焦回调：格局风水发现卡 / 明财位、房间（吊顶/背景墙）、定制柜
  const focusRoomCamera = useCallback(
    (roomId: string, opts?: { color?: string; distance?: number; label?: string }) => {
      const fp = activeFloorplan ?? readyPlan;
      const room = fp?.rooms.find((r) => r.id === roomId);
      if (!room) return;
      const ctr = roomInterior(room.polygon);
      focusCamera({
        x: ctr.x,
        y: 1.0,
        z: ctr.z,
        distance: opts?.distance ?? 6.2,
        label: opts?.label ?? room.name[lang],
        color: opts?.color ?? "#2563EB",
        radius: 0.65,
      });
    },
    [activeFloorplan, readyPlan, focusCamera, lang],
  );

  const focusCabinetCamera = useCallback(
    (cab: CabinetSpec) => {
      const label = cab.name || CABINET_KIND_LABEL[cab.kind][lang];
      if (cab.worldPos) {
        const y = Math.min(1.4, (cab.heightMm / 1000) * 0.55 + (cab.worldPos.elevationM ?? 0));
        focusCamera({
          x: cab.worldPos.x,
          y,
          z: cab.worldPos.z,
          distance: 4.6,
          label,
          color: "#2563EB",
          radius: 0.5,
        });
        return;
      }
      if (cab.roomId) focusRoomCamera(cab.roomId, { label, distance: 5.5 });
    },
    [focusCamera, focusRoomCamera, lang],
  );

  // 装修落地指挥台：3D 强联动状态与工序视口回调（点击甘特图阶段/验收阶段自动切换 4 阶段图层/透视/剖视/柜门/镜头聚焦）
  const [activeConstruction3D, setActiveConstruction3D] = useState<Stage3DLinkAction | null>(null);
  const [constructionInitialTab, setConstructionInitialTab] = useState<ConstructionTab>("gantt");
  useEffect(() => {
    if (mobileSheet || demo.active || (viewport !== "design" && viewport !== "plan")) {
      setMobileDockOverlay(null);
    }
  }, [mobileSheet, demo.active, viewport]);

  const handleSelectHouseStageFromPanel = useCallback(
    (stage: HouseStage) => {
      setHouseStage(stage);
      if (viewport !== "design" && viewport !== "plan") {
        setViewport("design");
      }
      if (stage !== "bare") {
        setXray(false);
      }
    },
    [viewport],
  );
  const handleConstruction3DLink = useCallback(
    (action: Stage3DLinkAction) => {
      setActiveConstruction3D(action);
      if (viewport !== "design" && viewport !== "plan") {
        setViewport("design");
      }
      const linkedStage = action.houseStage ?? STAGE_TO_3D_VIEW_LINK[action.stageId]?.houseStage;
      if (linkedStage) {
        setHouseStage(linkedStage);
      }
      if (action.xray !== undefined) {
        setXray(action.xray);
      } else if (linkedStage && linkedStage !== "bare") {
        setXray(false);
      }
      if (action.mepSystems) {
        setMepVisibleSystems({
          ...DEFAULT_MEP_VISIBLE,
          ...action.mepSystems,
        });
      } else if (action.xray) {
        setMepVisibleSystems(DEFAULT_MEP_VISIBLE);
      }
      if (action.cutaway !== undefined) {
        setCutaway(action.cutaway);
      }
      if (action.openCabinetDoors !== undefined) {
        setCabinetDoorsOpen(action.openCabinetDoors);
      } else {
        setCabinetDoorsOpen(false);
      }

      const fp = activeFloorplan ?? readyPlan;
      if (!fp) return;

      if (action.kind === "cabinets" && effectiveCabinets?.items?.length) {
        focusCabinetCamera(effectiveCabinets.items[0]);
        return;
      }

      const targetRoom =
        (action.focusRoomId ? fp.rooms.find((r) => r.id === action.focusRoomId) : undefined) ??
        (action.roomKinds?.length
          ? fp.rooms.find((r) => action.roomKinds!.includes(r.kind))
          : undefined) ??
        fp.rooms.find((r) => r.kind === "living") ??
        fp.rooms[0];

      if (targetRoom && action.kind !== "overview" && action.kind !== "handover") {
        focusRoomCamera(targetRoom.id, {
          color: action.accentColor,
          distance: action.kind === "waterproof_heating" ? 4.8 : action.kind === "ceiling" ? 6.6 : 5.8,
          label: action.label[lang],
        });
      } else {
        focusCamera(null);
      }
    },
    [viewport, activeFloorplan, readyPlan, effectiveCabinets, focusCabinetCamera, focusRoomCamera, focusCamera, lang],
  );
  useEffect(() => {
    if (activeTool !== "construction" && mobileSheet !== "construction") {
      setActiveConstruction3D(null);
    }
  }, [activeTool, mobileSheet]);

  const handleSelectFengshuiFinding = useCallback(
    (id: string | null) => {
      setActiveFengshuiFindingId(id);
      if (!id || !fengshuiReport) {
        focusCamera(null);
        return;
      }
      setShowFengshuiOverlay(true);
      const f = fengshuiReport.findings.find((item) => item.id === id);
      if (!f) return;
      const color = f.severity === "warning" ? "#D97706" : f.severity === "advisory" ? "#F59E0B" : "#059669";
      const label = f.title[lang];
      if (f.overlay?.kind === "line") {
        const { a, b } = f.overlay;
        const span = Math.hypot(b.x - a.x, b.z - a.z);
        focusCamera({
          x: (a.x + b.x) / 2,
          y: 1.05,
          z: (a.z + b.z) / 2,
          distance: Math.max(4.4, Math.min(6.4, span * 1.35 + 2.9)),
          label,
          color,
          radius: 0.42,
        });
        return;
      }
      if (f.overlay?.kind === "ribbon") {
        focusCamera({
          x: f.overlay.a.x,
          y: Math.max(0.95, f.overlay.h + 0.08),
          z: f.overlay.a.z,
          distance: 4.5,
          label,
          color,
          radius: 0.45,
        });
        return;
      }
      if (f.overlay?.kind === "zone") {
        focusCamera({
          x: f.overlay.a.x,
          y: 0.85,
          z: f.overlay.a.z,
          distance: 4.6,
          label,
          color,
          radius: 0.45,
        });
        return;
      }
      if (f.overlay?.kind === "point") {
        focusCamera({
          x: f.overlay.a.x,
          y: f.ruleId === "wealth_corner_spot" ? 1.15 : 0.75,
          z: f.overlay.a.z,
          distance: 4.4,
          label,
          color: f.ruleId === "wealth_corner_spot" ? "#059669" : color,
          radius: 0.38,
        });
        return;
      }
      if (f.ruleId === "wealth_corner_spot" && fengshuiReport.wealthCorner) {
        const wc = fengshuiReport.wealthCorner;
        focusCamera({ x: wc.x, y: 1.15, z: wc.z, distance: 4.4, label, color: "#059669", radius: 0.38 });
        return;
      }
      if (f.ruleId === "through_draft" && fengshuiReport.entry) {
        const e = fengshuiReport.entry;
        focusCamera({ x: e.x + e.dirX * 0.7, y: 1.0, z: e.z + e.dirZ * 0.7, distance: 4.8, label, color: "#059669", radius: 0.45 });
        return;
      }
      if (f.roomId) {
        focusRoomCamera(f.roomId, { label, color, distance: 6.0 });
      }
    },
    [fengshuiReport, focusCamera, focusRoomCamera, lang],
  );

  const mergeActiveLevelCabinets = useCallback(
    (levelCabinets: CabinetSettings): CabinetSettings => {
      if (!isMultiLevel) return levelCabinets;
      const existingAll = st?.design.cabinets?.items ?? [];
      const otherFloorItems = existingAll.filter((c) => getEffectiveLevelIndex(c) !== activeLevelIndex);
      const taggedActiveItems = levelCabinets.items.map((c) => ({
        ...c,
        levelIndex: activeLevelIndex,
      }));
      return {
        ...levelCabinets,
        items: [...otherFloorItems, ...taggedActiveItems],
      };
    },
    [isMultiLevel, st?.design.cabinets?.items, activeLevelIndex],
  );

  const startDemo = useCallback(() => {
    setPreviewTiling(null);
    setPreviewCabinets(null);
    setPreviewCeilingWall(null);
    setPreviewLighting(null);
    setPreviewRenovation(null);
    setPreservedDemoDesign(null);
    setDemoHandoverSuggestions(false);
    setDemoVisualStage(resolveDemoVisualStage(0, "done", 0));
    setDemo(createInitialDemoState(true, -1));
  }, []);

  // Demo Mode exit: cleanly leaves scripted walkthrough, preserves constructed 3D showroom state, strips ?demo=1 from URL
  const exitDemo = useCallback(() => {
    if (readyPlan && st && demoActiveTurn > 0) {
      const built = buildConversationalDemoState(readyPlan, st.design, demoActiveTurn);
      setPreservedDemoDesign(built.design);
    }
    setDemo(createInitialDemoState(false, -1));
    setDemoVisualStage(resolveDemoVisualStage(0, "done", 0));
    setXray(false);
    setShowFengshuiOverlay(false);
    setPreviewTiling(null);
    setPreviewCabinets(null);
    setPreviewCeilingWall(null);
    setPreviewLighting(null);
    setPreviewRenovation(null);
    if (demoPromptSetRef.current) {
      resetDraft("");
      demoPromptSetRef.current = false;
    }
    try {
      const nextUrl = stripDemoQuery(location.href);
      if (nextUrl !== location.href) {
        history.replaceState(history.state, "", nextUrl);
      }
    } catch {}
  }, [readyPlan, st, demoActiveTurn, resetDraft]);

  useEffect(() => {
    if (demoAutoInitRef.current || !readyPlan) return;
    demoAutoInitRef.current = true;
    if (shouldAutoStartDemo(location.search)) {
      const initialStepIndex = parseDemoStepParam(location.search);
      const initialTurn = demoTurnFromStepIndex(initialStepIndex);
      setDemoVisualStage(resolveDemoVisualStage(initialTurn, "done", Number.POSITIVE_INFINITY));
      setDemo(createInitialDemoState(true, initialStepIndex));
    }
  }, [readyPlan]);

  useEffect(() => {
    if (!demo.active || !readyPlan) return;
    if (planMenuRef.current) planMenuRef.current.open = false;
    if (prefsMenuRef.current) prefsMenuRef.current.open = false;
    setPhotoRoom(null);
    setViewport("design");
    setTour3d(false);
    setActiveTool(null);
    setDrawerWide(false);
    setCutaway(false);
    setXray(demoVisualStage.xray);
    setChatOpen(false);
    setMobileSheet(null);
    setPreviewTiling(null);
    setPreviewCabinets(null);
    setPreviewCeilingWall(null);
    setPreviewLighting(null);
    if (demoStep?.action.copilotSamplePrompt) {
      resetDraft(demoStep.action.copilotSamplePrompt[lang]);
      demoPromptSetRef.current = true;
    } else if (demoPromptSetRef.current) {
      resetDraft("");
      demoPromptSetRef.current = false;
    }
  }, [demo.active, demoVisualStage.turn, demoVisualStage.xray, demoStep, readyPlan, lang, resetDraft]);

  const clearDemoAgentTimers = useCallback(() => {
    for (const tid of demoAgentTimersRef.current) clearTimeout(tid);
    demoAgentTimersRef.current = [];
  }, []);

  // Live read-only Agent-Does-Design choreographed playback (ZERO DB writes, ZERO LLM calls!)
  const runDemoAgentScenario = useCallback(
    (scenarioId: DemoAgentScenarioId, opts?: { reset?: boolean }) => {
      if (!readyPlan || !st) return;
      clearDemoAgentTimers();
      const scenario = getDemoAgentScenario(scenarioId);
      const reducedMotion =
        typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

      // Compute real deterministic metrics from the current floorplan/design (zero fake numbers!)
      const targetTheme: StyleThemeId | undefined =
        scenarioId === "intro_full" ? "modern_minimal" : scenarioId === "style_wabi" ? "japandi_wabi" : undefined;
      const baseEnriched = enrichDesignForDemo(readyPlan, st.design, demoStep ?? undefined);
      const nextEnriched = targetTheme
        ? enrichDesignForDemo(readyPlan, st.design, demoStep ?? undefined, { themeId: targetTheme })
        : baseEnriched;
      const baseCost = computeThemeCostBreakdown(baseEnriched, baseEnriched.market, undefined, readyPlan);
      const nextCost = computeThemeCostBreakdown(nextEnriched, nextEnriched.market, undefined, readyPlan);
      const deltaNum = Math.round(nextCost.totalLocal - baseCost.totalLocal);
      const deltaText =
        deltaNum === 0
          ? lang === "en" ? "±0" : "±0"
          : `${deltaNum > 0 ? "+" : "-"}${nextCost.currency} ${Math.abs(deltaNum).toLocaleString("en")}`;

      const cabSettings = nextEnriched.cabinets ?? baseEnriched.cabinets;
      const cabCountRaw = cabSettings?.items?.length;
      const cabBom = cabSettings && cabCountRaw && cabCountRaw > 0 ? buildCabinetBom(cabSettings, nextEnriched.market) : null;
      const boards: string | number = cabBom ? cabBom.layout.totalSheets : "—";
      const yieldPct: string | number = cabBom ? Math.round(cabBom.layout.overallUtilizationPct) : "—";

      const demoElecSettings = {
        ...defaultElectric(nextEnriched.market),
        ...nextEnriched.electric,
        smartLevel:
          nextEnriched.electric?.smartLevel && nextEnriched.electric.smartLevel !== "none"
            ? nextEnriched.electric.smartLevel
            : ("wireless" as const),
        routingMode: nextEnriched.electric?.routingMode ?? ("water_top_elec_floor" as const),
      };
      const demoElec = electricalPlan({
        fp: readyPlan,
        placements: nextEnriched.placements,
        utilityPoints: st.design.utilityPoints,
        settings: demoElecSettings,
        market: nextEnriched.market,
        lookup: (id) => catalog.get(id),
        levels: effectiveLevels,
      });
      const demoPlumb = plumbingPlan({
        fp: readyPlan,
        utilityPoints: st.design.utilityPoints,
        settings: demoElecSettings,
        market: nextEnriched.market,
        levels: effectiveLevels,
      });
      const crossings = detectMepCrossings({
        circuits: demoElec.circuits,
        dataRoute: demoElec.dataRoute,
        plumbingRuns: demoPlumb.runs,
      });
      const vars = {
        total: `${nextCost.currency} ${Math.round(nextCost.totalLocal).toLocaleString("en")}`,
        delta: deltaText,
        boards,
        yieldPct,
        cabCount: typeof cabCountRaw === "number" ? cabCountRaw : "—",
        circuits: typeof demoElec?.circuits?.length === "number" ? demoElec.circuits.length : "—",
        bridges: typeof crossings?.length === "number" ? crossings.length : "—",
      };

      const entryId = `${scenarioId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const initialEntry: DemoAgentEntry = {
        id: entryId,
        scenarioId,
        showUser: reducedMotion,
        toolStates: scenario.tools.map(() => (reducedMotion ? "done" : "pending")),
        showReply: reducedMotion,
        vars,
      };

      const applyEffect = (effect: (typeof scenario.tools)[number]["effect"]) => {
        if (effect === "theme_modern") {
          setDemoAgentXray(false);
          setDemoAgentThemeId("modern_minimal");
        } else if (effect === "theme_wabi") {
          setDemoAgentXray(false);
          setDemoAgentDoorsOpen(false);
          setDemoAgentThemeId("japandi_wabi");
        } else if (effect === "open_cabinets") {
          setDemoAgentXray(false);
          setDemoAgentDoorsOpen(true);
        } else if (effect === "enable_xray") {
          setDemoAgentDoorsOpen(false);
          setDemoAgentXray(true);
        } else if (effect === "focus_trust") {
          setDemoAiStage(2);
        }
      };

      setDemoAgentEntries((prev) => (opts?.reset ? [initialEntry] : [...prev.slice(-3), initialEntry]));
      setDemoAgentRunningId(reducedMotion ? null : scenarioId);

      if (reducedMotion) {
        for (const tool of scenario.tools) applyEffect(tool.effect);
        return;
      }

      const schedule = (ms: number, fn: () => void) => {
        const tid = setTimeout(fn, ms);
        demoAgentTimersRef.current.push(tid);
      };

      // t ≈ 0.25s: animate user bubble in
      schedule(250, () => {
        setDemoAgentEntries((prev) => prev.map((e) => (e.id === entryId ? { ...e, showUser: true } : e)));
      });

      // Stream each tool chip ⟳ -> ✓ in sync with REAL 3D scene changes!
      scenario.tools.forEach((tool, idx) => {
        schedule(tool.startMs, () => {
          setDemoAgentEntries((prev) =>
            prev.map((e) =>
              e.id === entryId
                ? { ...e, toolStates: e.toolStates.map((s, i) => (i === idx ? "running" : s)) }
                : e,
            ),
          );
          if (idx === 0) setDemoAiStage(0);
          else if (idx === 1 || idx === 2) setDemoAiStage(1);
          else setDemoAiStage(2);
          applyEffect(tool.effect);
        });
        schedule(tool.doneMs, () => {
          setDemoAgentEntries((prev) =>
            prev.map((e) =>
              e.id === entryId
                ? { ...e, toolStates: e.toolStates.map((s, i) => (i === idx ? "done" : s)) }
                : e,
            ),
          );
        });
      });

      // Full assistant reply + Trusted AI audit strip
      schedule(scenario.replyMs, () => {
        setDemoAgentEntries((prev) =>
          prev.map((e) =>
            e.id === entryId
              ? { ...e, showReply: true, toolStates: e.toolStates.map(() => "done") }
              : e,
          ),
        );
        setDemoAgentRunningId(null);
      });
    },
    [readyPlan, st, demoStep, lang, catalog, effectiveLevels, clearDemoAgentTimers],
  );

  const runDemoAgentRef = useRef(runDemoAgentScenario);
  runDemoAgentRef.current = runDemoAgentScenario;

  // Auto-scroll Copilot chat log cleanly when simulated Agent bubbles or tool steps arrive
  useEffect(() => {
    if (!demo.active || !chatOpen) return;
    const el = chatLog.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [demo.active, chatOpen, demoAgentEntries]);

  // Live Step Animation Driver: runs strictly in-memory animations per step & cleans up immediately on step change or exit
  useEffect(() => {
    clearDemoAgentTimers();
    setDemoAgentThemeId(null);
    setDemoAgentDoorsOpen(false);
    setDemoAgentXray(false);
    setDemoAgentRunningId(null);

    if (!demo.active || !readyPlan || !demoAnim) {
      setDemoStyleIdx(0);
      setDemoCabDoorsOpen(false);
      setDemoMepPhase(0);
      setDemoAiStage(0);
      setDemoAgentEntries([]);
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    // Step 2: Live whole-home style cycling (Cream Wood -> Modern Minimal -> Japandi Wabi) every 2.8s
    if (demoAnim === "style_cycle") {
      setDemoStyleIdx(0);
      const id = setInterval(() => {
        setDemoStyleIdx((i) => (i + 1) % DEMO_STYLE_CYCLE_IDS.length);
      }, 2800);
      return () => clearInterval(id);
    }

    // Step 3: 3D Cabinet Doors physically open & close right after generate_cabinets(4 zones) completes
    if (demoAnim === "cabinet_doors") {
      if (!demoVisualStage.cabinetDoorsOpen) {
        setDemoCabDoorsOpen(false);
        return;
      }
      setDemoCabDoorsOpen(false);
      const openTimer = setTimeout(() => setDemoCabDoorsOpen(true), 280);
      if (reducedMotion) {
        return () => clearTimeout(openTimer);
      }
      const cycleTimer = setInterval(() => {
        setDemoCabDoorsOpen((v) => !v);
      }, 2700);
      return () => {
        clearTimeout(openTimer);
        clearInterval(cycleTimer);
      };
    }

    // Step 5: Smooth daytime -> dusk sun-hour sweep (09:00 -> 13:30 -> 17:30 -> 20:00 warm glow)
    if (demoAnim === "sun_sweep") {
      if (reducedMotion) {
        setDemoSunHour(17.5);
        return;
      }
      let cur = 9.0;
      let holdTicks = 0;
      setDemoSunHour(cur);
      const id = setInterval(() => {
        if (cur >= 20.0) {
          holdTicks += 1;
          if (holdTicks >= 6) {
            cur = 9.0;
            holdTicks = 0;
            setDemoSunHour(cur);
          }
          return;
        }
        cur = Math.min(20.0, Math.round((cur + 0.25) * 100) / 100);
        setDemoSunHour(cur);
      }, 210);
      return () => clearInterval(id);
    }

    // Step 6: MEP X-Ray sequential circuit spotlight cycle every 2.2s
    if (demoAnim === "mep_circuits") {
      setDemoMepPhase(0);
      const id = setInterval(() => {
        setDemoMepPhase((p) => (p + 1) % 4);
      }, 2200);
      return () => clearInterval(id);
    }

    // Step 7: Live Animated Agent-Does-Design Playback + Trusted AI + Zhihu Trust Gate
    // Only run the legacy Copilot drawer sandbox replay when Copilot is actually open so Turn 2's
    // 5-turn DemoDirector walkthrough isn't flooded with background Copilot state re-renders.
    if (demoAnim === "trusted_ai_walkthrough") {
      if (!chatOpen) {
        setDemoAiStage(0);
        setDemoAgentEntries([]);
        return;
      }
      setDemoAiStage(0);
      runDemoAgentRef.current("intro_full", { reset: true });
      return () => clearDemoAgentTimers();
    }
  }, [demo.active, demo.stepIndex, demoAnim, demoVisualStage.cabinetDoorsOpen, readyPlan, clearDemoAgentTimers]);

  // Fetch real Zhihu citation audit telemetry during Demo Mode (never hard-code fake Zhihu counts!)
  useEffect(() => {
    if (!demo.active || !activeDesignId) return;
    let cancelled = false;
    const ctrl = new AbortController();
    fetch(`/api/designs/${activeDesignId}/zhihu?signals=1&demo=1`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { audit?: CitationAuditSummary | null; auditSource?: "live" | "gate_self_check" | null } | null) => {
        if (cancelled) return;
        setDemoZhihuAudit({
          loaded: true,
          audit: j?.audit ?? null,
          auditSource: j?.auditSource ?? "gate_self_check",
        });
      })
      .catch(() => {
        if (cancelled) return;
        setDemoZhihuAudit({ loaded: true, audit: null, auditSource: "gate_self_check" });
      });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [demo.active, activeDesignId]);

  const demoZhihuVars = useMemo(() => {
    if (demoZhihuAudit.auditSource === "live" && demoZhihuAudit.audit) {
      const verified = demoZhihuAudit.audit.verifiedCount;
      const blocked = demoZhihuAudit.audit.droppedUnverifiedCount + demoZhihuAudit.audit.filteredAdCount;
      if (lang === "en") {
        return {
          zhihuGateSummary: `Live Zhihu audit: **${verified} verified** · **${blocked} unverified/ad claims blocked**`,
          zhihuGateShort: `Zhihu Live ${verified}✓/${blocked}🛡`,
        };
      }
      if (lang === "ja") {
        return {
          zhihuGateSummary: `ライブ知乎照合：検証済 **${verified}件** · 未検証/広告遮断 **${blocked}件**`,
          zhihuGateShort: `知乎ライブ ${verified}✓/${blocked}🛡`,
        };
      }
      if (lang === "zh-Hant") {
        return {
          zhihuGateSummary: `即時知乎檢索核驗：通過 **${verified} 條** · 攔截未核實/軟廣 **${blocked} 條**`,
          zhihuGateShort: `知乎即時核驗 ${verified}✓/${blocked}🛡`,
        };
      }
      return {
        zhihuGateSummary: `实时知乎检索核验：通过 **${verified} 条** · 拦截未核实/软广 **${blocked} 条**`,
        zhihuGateShort: `知乎实时核验 ${verified}✓/${blocked}🛡`,
      };
    }
    return {
      zhihuGateSummary: HONEST_DEMO_COPY.offlineGateSummary[lang],
      zhihuGateShort: HONEST_DEMO_COPY.offlineGateShort[lang],
    };
  }, [demoZhihuAudit, lang]);

  // Reset MEP circuit filter/highlight cleanly when leaving Step 6 or exiting Demo Mode
  useEffect(() => {
    if (!demo.active || demoAnim !== "mep_circuits") {
      setHighlightedCircuitId(null);
      setHighlightedRunId(null);
      setMepVisibleSystems(DEFAULT_MEP_VISIBLE);
    }
  }, [demo.active, demoAnim]);

  const effectiveElectricBase = demoDesign?.electric ?? dElectric;
  const effectiveMepRegion = mepRegionOverride ?? effectiveElectricBase?.mepStandard;
  const effectiveElectric = useMemo(() => {
    if (!mepRegionOverride && !routingModeOverride && !wifiTopologyOverride) return effectiveElectricBase;
    const regionCode = mepRegionOverride ?? effectiveElectricBase?.mepStandard ?? resolveMepStandard(dMarket, home?.name).region;
    const regStd = MEP_REGIONAL_STANDARDS[regionCode];
    return {
      smartLevel: effectiveElectricBase?.smartLevel ?? "ready",
      waterHeater: effectiveElectricBase?.waterHeater ?? "storage",
      kitchen: effectiveElectricBase?.kitchen ?? ["hob"],
      laundry: effectiveElectricBase?.laundry ?? ["washer"],
      install: effectiveElectricBase?.install ?? regStd.defaultInstall,
      ...(effectiveElectricBase ?? {}),
      ...(mepRegionOverride ? { mepStandard: mepRegionOverride, install: regStd.defaultInstall } : {}),
      routingMode: routingModeOverride ?? (mepRegionOverride ? regStd.defaultRoutingMode : (effectiveElectricBase?.routingMode ?? regStd.defaultRoutingMode)),
      ...(wifiTopologyOverride ? { wifiTopology: wifiTopologyOverride } : {}),
    };
  }, [effectiveElectricBase, mepRegionOverride, routingModeOverride, wifiTopologyOverride, dMarket, home?.name]);
  const mepFloorplan = activeFloorplan ?? readyPlan;
  const needMepForAudit = activeTool === "budget" && tab === "check";
  const syncedCeilingH = effectiveCeilingWall?.ceilingHeightM ?? effectiveElectric?.ceilingH;
  const syncedElectric = useMemo(() => {
    const hasPreview = Boolean(electricPreviewPatch);
    if (syncedCeilingH === undefined && !hasPreview) return effectiveElectric;
    if (!hasPreview && effectiveElectric?.ceilingH === syncedCeilingH) return effectiveElectric;
    const regionCode = effectiveElectric?.mepStandard ?? resolveMepStandard(dMarket, home?.name).region;
    const regStd = MEP_REGIONAL_STANDARDS[regionCode];
    return {
      smartLevel: effectiveElectric?.smartLevel ?? "ready",
      waterHeater: effectiveElectric?.waterHeater ?? "storage",
      kitchen: effectiveElectric?.kitchen ?? ["hob"],
      laundry: effectiveElectric?.laundry ?? ["washer"],
      install: effectiveElectric?.install ?? regStd.defaultInstall,
      routingMode: effectiveElectric?.routingMode ?? regStd.defaultRoutingMode,
      ...(effectiveElectric ?? {}),
      ...(electricPreviewPatch ?? {}),
      ...(electricPreviewPatch?.hvac ? { hvac: { ...(effectiveElectric?.hvac ?? {}), ...electricPreviewPatch.hvac } } : {}),
      ...(syncedCeilingH !== undefined ? { ceilingH: syncedCeilingH } : {}),
    };
  }, [effectiveElectric, electricPreviewPatch, syncedCeilingH, dMarket, home?.name]);
  const effectivePetSettings = useMemo<PetHomeSettings>(() => {
    return (
      previewPetSettings ??
      st?.design.petHome ??
      defaultPetHomeSettings({
        household: st?.design.household,
        kidsRoom: st?.design.kidsRoom,
        placements: st?.design.placements,
        fp: activeFloorplan ?? readyPlan ?? undefined,
      })
    );
  }, [previewPetSettings, st?.design.petHome, st?.design.household, st?.design.kidsRoom, st?.design.placements, activeFloorplan, readyPlan]);

  const elecPlan = useMemo(() => {
    if (!mepFloorplan || !dMarket) return null;
    return electricalPlan({
      fp: mepFloorplan,
      placements: activeLevelPlacements,
      utilityPoints: dUtilityPoints,
      settings: syncedElectric,
      market: dMarket,
      mepRegion: effectiveMepRegion,
      homeName: home?.name,
      lookup: (id) => catalog.get(id),
      levels: effectiveLevels,
      cabinets: activeLevelCabinets,
      petHome: effectivePetSettings,
    });
  }, [mepFloorplan, activeLevelPlacements, dUtilityPoints, syncedElectric, dMarket, effectiveMepRegion, home?.name, catalog, effectiveLevels, activeLevelCabinets, effectivePetSettings]);
  const plumbPlan = useMemo(() => {
    if (!mepFloorplan || !dMarket) return null;
    return plumbingPlan({
      fp: mepFloorplan,
      utilityPoints: dUtilityPoints,
      settings: syncedElectric,
      market: dMarket,
      mepRegion: effectiveMepRegion,
      homeName: home?.name,
      levels: effectiveLevels,
      placements: activeLevelPlacements,
      lookup: (id) => catalog.get(id),
      cabinets: activeLevelCabinets,
    });
  }, [mepFloorplan, dUtilityPoints, syncedElectric, dMarket, effectiveMepRegion, home?.name, effectiveLevels, activeLevelPlacements, catalog, activeLevelCabinets]);
  const effectiveFloorHeatOn = Boolean(
    mepFloorHeatOverlay || (syncedElectric?.heating?.enabled && mepVisibleSystems.heating),
  );
  const heatPlan = useMemo(() => {
    const enabled = Boolean(mepFloorHeatOverlay || syncedElectric?.heating?.enabled);
    if (!mepFloorplan || !dMarket || !enabled) return null;
    const baseHeating = syncedElectric?.heating;
    return heatingPlan({
      fp: mepFloorplan,
      market: dMarket,
      settings: {
        system: "hydronic",
        pattern: "spiral",
        spacingMm: 180,
        dryZonesOnly: !baseHeating?.enabled,
        ...(baseHeating ?? {}),
        enabled: true,
      },
      utilityPoints: dUtilityPoints,
      shelterRoomId: syncedElectric?.shelterRoomId,
      placements: activeLevelPlacements,
      cabinets: activeLevelCabinets,
      lookup: (id) => catalog.get(id),
    });
  }, [mepFloorHeatOverlay, mepFloorplan, dMarket, syncedElectric, dUtilityPoints, activeLevelPlacements, activeLevelCabinets, catalog]);
  const hvacPlan = useMemo(() => {
    if (!mepFloorplan || !dMarket) return null;
    return computeHvacPlan({
      fp: mepFloorplan,
      market: dMarket,
      settings: syncedElectric,
      placements: activeLevelPlacements,
      cabinets: activeLevelCabinets,
      ceilingWall: effectiveCeilingWall,
      household: st?.design.household,
      lookup: (id) => catalog.get(id),
    });
  }, [mepFloorplan, dMarket, syncedElectric, activeLevelPlacements, activeLevelCabinets, effectiveCeilingWall, st?.design.household, catalog]);
  const mepPlans = useMemo(() => (elecPlan && plumbPlan ? { electrical: elecPlan, plumbing: plumbPlan, heating: heatPlan, hvac: hvacPlan } : null), [elecPlan, plumbPlan, heatPlan, hvacPlan]);
  const mepStudioConflicts = useMemo(() => {
    if (!mepFloorplan || !elecPlan || !plumbPlan) return [];
    return detectMepFurnitureConflicts(
      mepFloorplan,
      activeLevelPlacements,
      activeLevelCabinets,
      elecPlan,
      plumbPlan,
      (id) => catalog.get(id),
    );
  }, [mepFloorplan, activeLevelPlacements, activeLevelCabinets, elecPlan, plumbPlan, catalog]);
  const mepInspectorSpec = useMemo(() => {
    if (!elecPlan || !plumbPlan) return null;
    return buildMepInspectorSpec({
      electrical: elecPlan,
      plumbing: plumbPlan,
      heating: heatPlan,
      conflicts: mepStudioConflicts,
      highlightedCircuitId,
      highlightedRunId,
      selectedPointId: selectedMepPointId,
      powerStyle: mepPowerStyle,
      lang,
    });
  }, [elecPlan, plumbPlan, heatPlan, mepStudioConflicts, highlightedCircuitId, highlightedRunId, selectedMepPointId, mepPowerStyle, lang]);
  const kidsCandidateRooms = useMemo(() => listKidsCandidateRooms(activeFloorplan ?? readyPlan), [activeFloorplan, readyPlan]);
  const effectiveKidsSettings = useMemo<KidsRoomSettings>(() => {
    const fp = activeFloorplan ?? readyPlan;
    const src = previewKidsRoom ?? st?.design.kidsRoom;
    if (src) return mergeKidsRoomSettings(undefined, src, fp);
    return defaultKidsRoomSettings(fp);
  }, [previewKidsRoom, st?.design.kidsRoom, activeFloorplan, readyPlan]);
  const effectiveKidsStyle = useMemo<KidsStyleKey>(() => {
    const baseDesign = demoDesign ?? st?.design;
    return resolveEffectiveKidsStyle({
      styleOverride: effectiveKidsSettings.styleOverride,
      themeId: baseDesign?.themeMeta?.themeId,
      finishes: baseDesign?.finishes,
    });
  }, [effectiveKidsSettings.styleOverride, demoDesign, st?.design]);
  const effectiveKidsPalette = useMemo(
    () => resolveKidsRoomPalette(effectiveKidsStyle, effectiveKidsSettings.kidsTheme),
    [effectiveKidsStyle, effectiveKidsSettings.kidsTheme],
  );
  const kidsRoomVisual = useMemo(
    () =>
      effectiveKidsSettings.enabled && effectiveKidsSettings.roomId
        ? { roomId: effectiveKidsSettings.roomId, stage: effectiveKidsSettings.stage, palette: effectiveKidsPalette }
        : null,
    [effectiveKidsSettings.enabled, effectiveKidsSettings.roomId, effectiveKidsSettings.stage, effectiveKidsPalette],
  );
  const kidsSafetyReport = useMemo(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return null;
    return auditKidsRoomSafety({
      fp,
      roomId: effectiveKidsSettings.roomId,
      stage: effectiveKidsSettings.stage,
      placements: scenePlacements,
      cabinets: effectiveCabinets,
      electricPlan: elecPlan,
    });
  }, [activeFloorplan, readyPlan, effectiveKidsSettings.roomId, effectiveKidsSettings.stage, scenePlacements, effectiveCabinets, elecPlan]);
  const kidsFactorySummary = useMemo(
    () =>
      buildKidsRoomFactorySummary({
        roomId: effectiveKidsSettings.roomId,
        stage: effectiveKidsSettings.stage,
        placements: scenePlacements,
        cabinets: effectiveCabinets,
      }),
    [effectiveKidsSettings.roomId, effectiveKidsSettings.stage, scenePlacements, effectiveCabinets],
  );
  async function applyKidsRoomChange(
    partial: Partial<KidsRoomSettings>,
    opts?: { evolve?: boolean; focusRoom?: boolean },
  ) {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp || !st) return;
    const canPersist = !isGuest && !home?.isDemo && !demo.active;
    const shouldEvolve = opts?.evolve === true;
    const nextRev = (effectiveKidsSettings.revision ?? 0) + (shouldEvolve ? 1 : 0);
    const nextSettings: KidsRoomSettings = mergeKidsRoomSettings(
      effectiveKidsSettings,
      { ...partial, enabled: partial.enabled ?? true, revision: nextRev },
      fp,
    );
    setActiveKidsSafetyId(null);
    if (kidsFocusClearTimerRef.current) {
      clearTimeout(kidsFocusClearTimerRef.current);
      kidsFocusClearTimerRef.current = null;
    }
    const frameKidsRoom = (rid: string) => {
      focusRoomCamera(rid, { distance: 5.4, color: "#2563EB" });
      kidsFocusClearTimerRef.current = setTimeout(() => {
        setCameraFocus((cur) => (cur && cur.radius === 0.65 ? null : cur));
        kidsFocusClearTimerRef.current = null;
      }, 1150);
    };

    if (!canPersist) {
      // 只读示范屋 / 访客：纯前端 3D 演进预览，不写库；点击保存/克隆走 Option A 鉴权守卫
      setPreviewKidsRoom(nextSettings);
      if (shouldEvolve) {
        const basePlacements = previewKidsPlacements ?? st.design.placements;
        const res = evolveKidsRoomLayout({
          fp,
          roomId: nextSettings.roomId,
          stage: nextSettings.stage,
          existingPlacements: basePlacements,
          cabinets: effectiveCabinets,
          levels: effectiveLevels,
          revision: nextRev,
        });
        if (res.ok) setPreviewKidsPlacements(res.placements);
      }
      if (opts?.focusRoom !== false) frameKidsRoom(nextSettings.roomId);
      return;
    }

    setKidsBusy(true);
    try {
      await patch({
        applyKidsRoom: {
          roomId: nextSettings.roomId,
          stage: nextSettings.stage,
          kidsTheme: nextSettings.kidsTheme,
          styleOverride: nextSettings.styleOverride,
          enabled: true,
          evolve: shouldEvolve,
        },
      });
      if (opts?.focusRoom !== false) frameKidsRoom(nextSettings.roomId);
    } finally {
      setKidsBusy(false);
    }
  }
  const handleSelectKidsSafetyCheck = useCallback(
    (chk: KidsSafetyCheck) => {
      if (kidsFocusClearTimerRef.current) {
        clearTimeout(kidsFocusClearTimerRef.current);
        kidsFocusClearTimerRef.current = null;
      }
      if (activeKidsSafetyId === chk.id) {
        setActiveKidsSafetyId(null);
        focusCamera(null);
        return;
      }
      setActiveKidsSafetyId(chk.id);
      const color = chk.status === "risk" ? "#DC2626" : chk.status === "warn" ? "#D97706" : "#059669";
      focusCamera({
        x: chk.focus3D.x,
        y: chk.focus3D.y,
        z: chk.focus3D.z,
        distance: chk.focus3D.distance,
        radius: chk.focus3D.radius,
        label: chk.title[lang],
        color,
      });
    },
    [activeKidsSafetyId, focusCamera, lang],
  );
  const askAiKidsRoom = useCallback(() => {
    const targetRoom = kidsCandidateRooms.find((r) => r.id === effectiveKidsSettings.roomId);
    const rName = targetRoom?.name[lang] ?? (lang === "en" ? "Bedroom 2" : "卧室二");
    const prompt =
      lang === "en"
        ? `Turn ${rName} into a 6–12y growable cream-wood kids' room with left-hand daylight desk and run the 6-point child safety audit.`
        : `帮我把${rName}改成 6-12 岁奶油原木成长型儿童房，保留原有衣柜不动，并做一次 6 项儿童安全体检。`;
    resetDraft(prompt);
    if (typeof window !== "undefined" && window.innerWidth <= 860) {
      setMobileSheet("chat");
    } else {
      setChatOpen(true);
    }
  }, [kidsCandidateRooms, effectiveKidsSettings.roomId, lang, resetDraft]);

  // Item #161: Whole-Home Child Safety 3D Audit & Air Quality HCHO/TVOC Engine
  const petAuditReport = useMemo(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return null;
    return auditPetFriendlyHome({
      fp,
      placements: activeLevelPlacements,
      settings: effectivePetSettings,
      electrical: elecPlan,
      finishes: st?.design.finishes,
      cabinets: effectiveCabinets,
      kidsRoom: effectiveKidsSettings,
      household: st?.design.household,
    });
  }, [activeFloorplan, readyPlan, activeLevelPlacements, effectivePetSettings, elecPlan, st?.design.finishes, effectiveCabinets, effectiveKidsSettings, st?.design.household]);

  const handleUpdatePetSettings = useCallback(
    async (partial: Partial<PetHomeSettings>, opts?: { relayout?: boolean }) => {
      const fp = activeFloorplan ?? readyPlan;
      const next: PetHomeSettings = {
        ...effectivePetSettings,
        ...partial,
        litterBox: partial.litterBox ? { ...effectivePetSettings.litterBox, ...partial.litterBox } : effectivePetSettings.litterBox,
        waterFountain: partial.waterFountain ? { ...effectivePetSettings.waterFountain, ...partial.waterFountain } : effectivePetSettings.waterFountain,
        autoFeeder: partial.autoFeeder ? { ...effectivePetSettings.autoFeeder, ...partial.autoFeeder } : effectivePetSettings.autoFeeder,
        updatedAt: Date.now(),
      };
      let nextPlacements: Placement[] | null = null;
      if (opts?.relayout && fp) {
        const res = applyPetFriendlyLayout({
          fp,
          placements: previewPetPlacements ?? st?.design.placements ?? [],
          settings: next,
          cabinets: effectiveCabinets,
          levels: effectiveLevels,
          kidsRoom: effectiveKidsSettings,
          levelIndex: activeLevelIndex,
        });
        nextPlacements = res.placements;
      }
      setPreviewPetSettings(next);
      if (nextPlacements) setPreviewPetPlacements(nextPlacements);

      if (isGuest || home?.isDemo || demo.active) return;
      setPetBusy(true);
      try {
        const ok = await patch(opts?.relayout ? { applyPetLayout: next } : { petHome: next });
        if (ok) {
          setPreviewPetSettings(null);
          setPreviewPetPlacements(null);
        }
      } finally {
        setPetBusy(false);
      }
    },
    [
      activeFloorplan,
      readyPlan,
      effectivePetSettings,
      previewPetPlacements,
      st?.design.placements,
      effectiveCabinets,
      effectiveLevels,
      effectiveKidsSettings,
      activeLevelIndex,
      isGuest,
      home?.isDemo,
      demo.active,
      patch,
    ],
  );

  const handleApplyPetLayout = useCallback(async () => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return;
    const next: PetHomeSettings = { ...effectivePetSettings, enabled: true, updatedAt: Date.now() };
    const res = applyPetFriendlyLayout({
      fp,
      placements: previewPetPlacements ?? st?.design.placements ?? [],
      settings: next,
      cabinets: effectiveCabinets,
      levels: effectiveLevels,
      kidsRoom: effectiveKidsSettings,
      levelIndex: activeLevelIndex,
    });
    setPreviewPetSettings(next);
    setPreviewPetPlacements(res.placements);
    setShowPetBeacons(true);
    const focusTarget = res.placed[0];
    if (focusTarget) {
      focusCamera({
        x: focusTarget.x,
        y: 0.55,
        z: focusTarget.z,
        distance: 4.0,
        radius: 0.6,
        label: lang === "en" ? "Pet Zone Placed" : "宠物专属区已科学落位",
        color: "#059669",
      });
    }
    if (isGuest || home?.isDemo || demo.active) return;
    setPetBusy(true);
    try {
      const ok = await patch({ applyPetLayout: next });
      if (ok) {
        setPreviewPetSettings(null);
        setPreviewPetPlacements(null);
      }
    } finally {
      setPetBusy(false);
    }
  }, [
    activeFloorplan,
    readyPlan,
    effectivePetSettings,
    previewPetPlacements,
    st?.design.placements,
    effectiveCabinets,
    effectiveLevels,
    effectiveKidsSettings,
    activeLevelIndex,
    focusCamera,
    lang,
    isGuest,
    home?.isDemo,
    demo.active,
    patch,
  ]);

  const handleSelectPetAuditCheck = useCallback(
    (chk: PetAuditCheck) => {
      setShowPetBeacons(true);
      if (activePetAuditId === chk.id) {
        setActivePetAuditId(null);
        focusCamera(null);
        return;
      }
      setActivePetAuditId(chk.id);
      const color = chk.status === "risk" ? "#DC2626" : chk.status === "warn" ? "#D97706" : "#059669";
      focusCamera({
        x: chk.focus3D.x,
        y: chk.focus3D.y,
        z: chk.focus3D.z,
        distance: chk.focus3D.distance,
        radius: chk.focus3D.radius,
        label: chk.title[lang],
        color,
      });
    },
    [activePetAuditId, focusCamera, lang],
  );

  const handleSelectPetSocket = useCallback(
    (pt: { id: string; at: { x: number; z: number }; h: number; device: string }) => {
      setXray(true);
      focusCamera({
        x: pt.at.x,
        y: pt.h,
        z: pt.at.z,
        distance: 3.2,
        radius: 0.42,
        label: lang === "en" ? `Pet Outlet · ${Math.round(pt.h * 1000)}mm` : `宠物专属插座 · ${Math.round(pt.h * 1000)}mm`,
        color: "#EA580C",
      });
    },
    [focusCamera, lang],
  );

  const askAiPetHome = useCallback(() => {
    const poweredSummary =
      effectivePetSettings.litterBox.powered || effectivePetSettings.waterFountain.powered || effectivePetSettings.autoFeeder.powered
        ? "插电智能猫砂盆/饮水机/喂食器并联动规划防溅防咬水电插座"
        : "非插电猫砂盆与食水碗（不加多余插座）并保证食水与猫砂盆 ≥1.5m 分区";
    const prompt =
      lang === "en"
        ? `Configure a pet-friendly home for ${effectivePetSettings.petCount} ${effectivePetSettings.petType}(s)${effectivePetSettings.hasKids ? " with kids at home" : ""}, optimize ≥1.5m litter-to-feed separation and matching MEP outlets.`
        : `我家养了 ${effectivePetSettings.petCount} 只${effectivePetSettings.petType === "dog" ? "狗" : effectivePetSettings.petType === "both" ? "猫狗双全" : "猫"}${effectivePetSettings.hasKids ? "且家中有娃" : ""}，请按「${poweredSummary}」帮我科学规划 3D 位置、水电点位与童宠共存体检。`;
    resetDraft(prompt);
    if (window.matchMedia("(max-width: 1024px)").matches) {
      setMobileSheet("chat");
    } else {
      setChatOpen(true);
    }
  }, [effectivePetSettings, lang, resetDraft]);

  const effectiveWholeSafetyState = useMemo<WholeHomeSafetyState>(() => {
    return previewWholeSafety ?? st?.design.wholeHomeSafety ?? defaultWholeHomeSafetyState(effectiveCabinets);
  }, [previewWholeSafety, st?.design.wholeHomeSafety, effectiveCabinets]);

  const wholeHomeSafetyReport = useMemo(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return null;
    return auditWholeHomeChildSafety({
      fp,
      placements: previewKidsPlacements ?? st?.design.placements ?? [],
      cabinets: effectiveCabinets,
      tiling: effectiveTiling,
      state: effectiveWholeSafetyState,
    });
  }, [activeFloorplan, readyPlan, previewKidsPlacements, st?.design.placements, effectiveCabinets, effectiveTiling, effectiveWholeSafetyState]);

  const { airQualitySummary, usingDemoAirSample, savedAirSettings } = useMemo(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!fp) return { airQualitySummary: null, usingDemoAirSample: false, savedAirSettings: null as AirQualitySettings | null };
    const saved = previewAirQuality ?? st?.design.airQuality ?? null;
    const hasSaved = Boolean(saved?.records?.length);
    const effectiveAir = hasSaved ? saved! : buildDemoAirQualitySettings(fp);
    return {
      airQualitySummary: summarizeAirQuality(fp, effectiveAir),
      usingDemoAirSample: !hasSaved,
      savedAirSettings: saved,
    };
  }, [activeFloorplan, readyPlan, previewAirQuality, st?.design.airQuality]);

  const handleKidsSubTabChange = useCallback((next: KidsPanelSubTab) => {
    setKidsSubTab(next);
    setActiveWholeSafetyId(null);
    setActiveAirRoomId(null);
    focusCamera(null);
    if (next === "whole_safety") {
      setShowWholeSafetyBeacons(true);
      setShowAirOverlay(false);
    } else if (next === "air_quality") {
      setShowAirOverlay(true);
      setShowWholeSafetyBeacons(false);
    } else {
      setShowWholeSafetyBeacons(false);
      setShowAirOverlay(false);
    }
  }, [focusCamera]);

  const handleSelectWholeSafetyCheck = useCallback(
    (chk: WholeHomeSafetyCheck) => {
      setShowWholeSafetyBeacons(true);
      if (activeWholeSafetyId === chk.id) {
        setActiveWholeSafetyId(null);
        focusCamera(null);
        return;
      }
      setActiveWholeSafetyId(chk.id);
      const color = chk.status === "risk" ? "#DC2626" : chk.status === "warn" ? "#D97706" : "#059669";
      focusCamera({
        x: chk.focus3D.x,
        y: chk.focus3D.y,
        z: chk.focus3D.z,
        distance: chk.focus3D.distance,
        radius: chk.focus3D.radius,
        label: chk.title[lang],
        color,
      });
    },
    [activeWholeSafetyId, focusCamera, lang],
  );

  const handleToggleEcoMaterial = useCallback(
    (id: EcoMaterialId) => {
      const cur = new Set(effectiveWholeSafetyState.ecoMaterialsChecked ?? []);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      const next: WholeHomeSafetyState = {
        ...effectiveWholeSafetyState,
        ecoMaterialsChecked: [...cur],
        updatedAt: Date.now(),
      };
      if (isGuest || home?.isDemo || demo.active) {
        setPreviewWholeSafety(next);
        return;
      }
      setPreviewWholeSafety(next);
      void patch({ wholeHomeSafety: next }).then((ok) => {
        if (ok) setPreviewWholeSafety(null);
      });
    },
    [effectiveWholeSafetyState, isGuest, home?.isDemo, demo.active, patch],
  );

  const handleToggleWholeSafetyAck = useCallback(
    (id: WholeHomeSafetyCheckId) => {
      const cur = new Set(effectiveWholeSafetyState.acknowledgedCheckIds ?? []);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      const next: WholeHomeSafetyState = {
        ...effectiveWholeSafetyState,
        acknowledgedCheckIds: [...cur],
        updatedAt: Date.now(),
      };
      if (isGuest || home?.isDemo || demo.active) {
        setPreviewWholeSafety(next);
        return;
      }
      setPreviewWholeSafety(next);
      void patch({ wholeHomeSafety: next }).then((ok) => {
        if (ok) setPreviewWholeSafety(null);
      });
    },
    [effectiveWholeSafetyState, isGuest, home?.isDemo, demo.active, patch],
  );

  const handleSelectAirRoom = useCallback(
    (rSum: RoomAirSummary) => {
      setShowAirOverlay(true);
      setActiveAirRoomId(rSum.roomId);
      const color =
        rSum.status === "fail" ? "#DC2626" : rSum.status === "caution" ? "#D97706" : rSum.status === "pass" ? "#059669" : "#2563EB";
      const label = rSum.latest
        ? `${rSum.roomName[lang]} · HCHO ${rSum.latest.hchoMgM3.toFixed(3)}`
        : `${rSum.roomName[lang]} · ${rSum.statusLabel[lang]}`;
      focusCamera({
        x: rSum.center3D.x,
        y: 1.15,
        z: rSum.center3D.z,
        distance: 5.4,
        radius: 0.7,
        label,
        color,
      });
    },
    [focusCamera, lang],
  );

  const handleAddAirRecord = useCallback(
    (rec: Omit<AirQualityRecord, "id">) => {
      const existingRecords = savedAirSettings?.records ?? [];
      const nextRecord: AirQualityRecord = {
        ...rec,
        id: `air-${Date.now().toString(36).slice(-6)}`,
      };
      const nextAir: AirQualitySettings = {
        ...(savedAirSettings ?? {}),
        records: [...existingRecords, nextRecord],
        updatedAt: Date.now(),
      };
      setPreviewAirQuality(nextAir);
      void patch({ airQuality: nextAir }).then((ok) => {
        if (ok) setPreviewAirQuality(null);
      });
    },
    [savedAirSettings, patch],
  );

  const handleDeleteAirRecord = useCallback(
    (recordId: string) => {
      const existingRecords = savedAirSettings?.records ?? [];
      const nextAir: AirQualitySettings = {
        ...(savedAirSettings ?? {}),
        records: existingRecords.filter((r) => r.id !== recordId),
        updatedAt: Date.now(),
      };
      setPreviewAirQuality(nextAir);
      void patch({ airQuality: nextAir }).then((ok) => {
        if (ok) setPreviewAirQuality(null);
      });
    },
    [savedAirSettings, patch],
  );
  const cabinetMepPoints = useMemo(() => collectCabinetMepPoints(elecPlan, plumbPlan), [elecPlan, plumbPlan]);
  const auditMepBom = useMemo(() => {
    if (!needMepForAudit || !elecPlan || !plumbPlan || !st) return null;
    return buildMepBom({ electrical: elecPlan, plumbing: plumbPlan, heating: heatPlan ?? undefined, hvac: hvacPlan ?? undefined, market: st.design.market, units: unitsOf(st.design) });
  }, [needMepForAudit, elecPlan, plumbPlan, heatPlan, hvacPlan, st]);

  // Unified Whole-Home Budget Ledger (single source of truth across Top Bar Pill, Budget Card & Theme Sandbox)
  const wholeHomeCost = useMemo(() => {
    if (!readyPlan || !st) return null;
    const baseDesign = demoDesign ?? st.design;
    const designForCost: Design = {
      ...baseDesign,
      tiling: effectiveTiling ?? baseDesign.tiling,
      cabinets: effectiveCabinets ?? baseDesign.cabinets,
      ceilingWall: effectiveCeilingWall ?? baseDesign.ceilingWall,
      electric: syncedElectric ?? baseDesign.electric,
    };
    return computeThemeCostBreakdown(designForCost, designForCost.market, undefined, readyPlan, home?.name);
  }, [readyPlan, st, demoDesign, effectiveTiling, effectiveCabinets, effectiveCeilingWall, syncedElectric, home?.name]);

  // Step 6 live MEP circuit spotlight synchronization (strictly read-only visual filter)
  const demoMepTargetCircuits = useMemo(() => {
    const circuits = elecPlan?.circuits ?? [];
    const light = circuits.find((c) => c.cls === "lighting") ?? circuits[0] ?? null;
    const socket =
      circuits.find((c) => c.id === "C3") ??
      circuits.find((c) => c.cls === "general" && c.id !== light?.id) ??
      circuits.find((c) => c.id !== light?.id) ??
      light;
    return { light, socket };
  }, [elecPlan]);

  useEffect(() => {
    if (!demo.active || demoAnim !== "mep_circuits") return;
    if (demoMepPhase === 0) {
      setMepVisibleSystems(DEFAULT_MEP_VISIBLE);
      setHighlightedCircuitId(null);
      setHighlightedRunId(null);
    } else if (demoMepPhase === 1) {
      setMepVisibleSystems(DEFAULT_MEP_VISIBLE);
      setHighlightedCircuitId(demoMepTargetCircuits.light?.id ?? null);
      setHighlightedRunId(null);
    } else if (demoMepPhase === 2) {
      setMepVisibleSystems(DEFAULT_MEP_VISIBLE);
      setHighlightedCircuitId(demoMepTargetCircuits.socket?.id ?? null);
      setHighlightedRunId(null);
    } else {
      setHighlightedCircuitId(null);
      setHighlightedRunId(null);
      setMepVisibleSystems({
        power: false,
        lighting: false,
        data: false,
        cold: true,
        hot: true,
        drain: true,
        heating: true,
        hvac: false,
      });
    }
  }, [demo.active, demoAnim, demoMepPhase, demoMepTargetCircuits]);

  const t = (k: keyof typeof T) => T[k][lang];
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const chatAbort = useRef<AbortController | null>(null);
  const market = markets.find((m) => m.code === st?.design.market);

  const refreshHome = useCallback(async () => {
    const r = await fetch(`/api/homes/${homeId}`);
    if (r.status === 404) return setMissing(true);
    if (r.ok) setHome(await r.json());
  }, [homeId]);

  const openTool = useCallback((tool: RailTool, opts?: { homeSub?: HomeSubTab; decorSub?: DecorSubTab; styleSub?: StyleSubTab; budgetTab?: InspectorTab; toggle?: boolean; mobile?: boolean }) => {
    if (planMenuRef.current) planMenuRef.current.open = false;
    if (prefsMenuRef.current) prefsMenuRef.current.open = false;
    if (opts?.homeSub) setHomeSub(opts.homeSub);
    if (opts?.decorSub) setDecorSub(opts.decorSub);
    if (opts?.styleSub) setStyleSub(opts.styleSub);
    if (opts?.budgetTab) selectTab(opts.budgetTab);
    if (opts?.mobile) {
      setMobileSheet((cur) => (opts?.toggle && cur === tool ? null : tool));
    } else {
      setActiveTool((cur) => (opts?.toggle && cur === tool ? null : tool));
    }
  }, [selectTab]);

  // ---------- 打开方案 ----------
  async function openPlan(id: string, opts: { brief?: boolean } = {}) {
    openPlanAbort.current?.abort();
    const ctrl = new AbortController();
    openPlanAbort.current = ctrl;
    const res = await fetch(`/api/designs/${id}`, { signal: ctrl.signal });
    if (ctrl.signal.aborted) return;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const s: State = await res.json();
    if (ctrl.signal.aborted) return;
    try {
      localStorage.setItem(planKey(homeId), id);
      if (!home?.isDemo && !readSavedLang()) {
        rememberLang(s.design.lang);
      }
    } catch {}
    const url = new URL(location.href);
    url.searchParams.set("plan", id);
    history.replaceState(history.state, "", url);
    setPhotoRoom(null);
    setPanoramaRoom("");
    setViewport("design");
    setError("");
    resetDraft("");
    setScope([]);
    setTab("plan");
    setVisitedTabs(new Set(["plan"]));
    setSt(s);
    if (planMenuRef.current) planMenuRef.current.open = false;
    if (opts.brief) {
      let brief: string | null = null;
      const urlObj = new URL(location.href);
      const aiPromptParam = urlObj.searchParams.get("aiPrompt");
      const openChatParam = urlObj.searchParams.get("openChat");
      if (aiPromptParam && !aiPromptFiredRef.current && !shouldAutoStartDemo(location.search)) {
        aiPromptFiredRef.current = true;
        urlObj.searchParams.delete("aiPrompt");
        history.replaceState(history.state, "", urlObj);
        try {
          sessionStorage.removeItem(BRIEF_KEY(id));
        } catch {}
        setChatOpen(true);
        void send(aiPromptParam, s);
      } else if (openChatParam === "1" && !shouldAutoStartDemo(location.search)) {
        urlObj.searchParams.delete("openChat");
        history.replaceState(history.state, "", urlObj);
        if (typeof window !== "undefined" && window.innerWidth <= 860) {
          setMobileSheet("chat");
        } else {
          setChatOpen(true);
        }
        setDemoHandoverSuggestions(true);
      } else {
        try {
          brief = sessionStorage.getItem(BRIEF_KEY(id));
          sessionStorage.removeItem(BRIEF_KEY(id));
        } catch {}
        if (brief && !s.design.messages.length) {
          setChatOpen(true);
          void send(brief, s);
        }
      }
    }
    return s;
  }

  // ---------- 初始化 ----------
  useEffect(() => {
    if (hydratedHomeRef.current === homeId && initial) {
      hydratedHomeRef.current = null;
      if (initial.missing) return;
      if (initial.home && initial.state) {
        const activeId = initial.state.design.id;
        const urlPlan = new URLSearchParams(location.search).get("plan");
        let savedPlan: string | null = null;
        try {
          savedPlan = localStorage.getItem(planKey(homeId));
        } catch {}
        if (!urlPlan && savedPlan && savedPlan !== activeId && initial.home.plans.some((p) => p.id === savedPlan)) {
          void openPlan(savedPlan, { brief: true }).catch((e) => setError(String(e)));
          return;
        }
        try {
          localStorage.setItem(planKey(homeId), activeId);
          if (!initial.home.isDemo && !readSavedLang()) {
            rememberLang(initial.state.design.lang);
          }
        } catch {}
        if (urlPlan !== activeId) {
          const url = new URL(location.href);
          url.searchParams.set("plan", activeId);
          history.replaceState(history.state, "", url);
        }
        const urlObj = new URL(location.href);
        const aiPromptParam = urlObj.searchParams.get("aiPrompt");
        const openChatParam = urlObj.searchParams.get("openChat");
        if (aiPromptParam && !aiPromptFiredRef.current && !initial.home.isDemo && !shouldAutoStartDemo(location.search)) {
          aiPromptFiredRef.current = true;
          urlObj.searchParams.delete("aiPrompt");
          history.replaceState(history.state, "", urlObj);
          try {
            sessionStorage.removeItem(BRIEF_KEY(activeId));
          } catch {}
          setChatOpen(true);
          void send(aiPromptParam, initial.state);
          return;
        }
        if (openChatParam === "1" && !shouldAutoStartDemo(location.search)) {
          urlObj.searchParams.delete("openChat");
          history.replaceState(history.state, "", urlObj);
          if (typeof window !== "undefined" && window.innerWidth <= 860) {
            setMobileSheet("chat");
          } else {
            setChatOpen(true);
          }
          setDemoHandoverSuggestions(true);
          return;
        }
        let brief: string | null = null;
        try {
          brief = sessionStorage.getItem(BRIEF_KEY(activeId));
          sessionStorage.removeItem(BRIEF_KEY(activeId));
        } catch {}
        if (brief && !initial.state.design.messages.length) {
          setChatOpen(true);
          void send(brief, initial.state);
        }
        return;
      }
      if (initial.home && !initial.home.plans.length) {
        (async () => {
          const l: Lang = detectClientLang();
          await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }) });
          const summary: HomeSummary = await fetch(`/api/homes/${homeId}`).then((r) => r.json());
          setHome(summary);
          const id = [...summary.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0].id;
          await openPlan(id, { brief: true });
        })().catch((e) => setError(String(e)));
        return;
      }
    }
    (async () => {
      const [list, c, h] = await Promise.all([fetch("/api/floorplan?list=1").then((r) => r.json()), fetch("/api/catalog").then((r) => r.json()), fetch(`/api/homes/${homeId}`)]);
      setFpList(list);
      setCatalog(new Map((c.catalog as CatalogItem[]).map((x) => [x.id, x])));
      setMarkets(c.markets);
      if (!h.ok) return setMissing(true);
      let summary: HomeSummary = await h.json();
      if (!summary.plans.length) {
        const l: Lang = detectClientLang();
        await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }) });
        summary = await fetch(`/api/homes/${homeId}`).then((r) => r.json());
      }
      setHome(summary);
      let id = new URLSearchParams(location.search).get("plan");
      if (!id || !summary.plans.some((p) => p.id === id)) {
        try {
          id = localStorage.getItem(planKey(homeId));
        } catch {}
      }
      if (!id || !summary.plans.some((p) => p.id === id)) id = [...summary.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0].id;
      await openPlan(id, { brief: true });
    })().catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeId]);

  // 方案用哪套户型，就加载哪套
  const fpId = st && !st.design.awaitingFloorplan && !st.design.importedFloorplan ? st.design.floorplanId ?? "" : null;
  useEffect(() => {
    if (fpId === null) return;
    if (loadedFpIdRef.current === fpId && presetFloorplan) return;
    const controller = new AbortController();
    fetch(`/api/floorplan?id=${encodeURIComponent(fpId)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((fpData) => {
        loadedFpIdRef.current = fpId;
        setPresetFloorplan(fpData);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(String(e));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpId]);

  // 已经出过的效果图
  const designId = st?.design.id;
  useEffect(() => {
    if (!designId || viewport === "photo") return;
    if (rendersHydratedRef.current === designId) {
      rendersHydratedRef.current = null;
      return;
    }
    let live = true;
    fetch(`/api/designs/${designId}/renders`)
      .then((r) => r.json())
      .then((j: { jobs: RenderInfo[] }) => live && setRenders(j.jobs.filter((x) => x.status === "done" && x.quality !== "panorama").slice(0, 3)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [designId, viewport]);

  async function update(state: State, body: DesignPatch) {
    // Demo Mode: strictly read-only — never persist mutations to SQLite during guided demo
    if (savingRef.current || demo.active) return null;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/designs/${state.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data: State & { error?: string; code?: string } = await res.json().catch(() => ({} as State & { error?: string; code?: string }));
      if (
        handleAuthRequired(res, data as unknown as Record<string, unknown>, {
          actionLabel: body.gallery ? "分享到同楼盘匿名画廊" : "保存方案改动",
          onAuthed: () => {
            void update(state, body);
          },
        })
      ) {
        return null;
      }
      if (!res.ok) throw new Error(localizeStudioApiError(data.error ?? `HTTP ${res.status}`, lang));
      setSt(data);
      if (body.tiling !== undefined) setPreviewTiling(null);
      if (body.cabinets !== undefined) setPreviewCabinets(null);
      if (body.ceilingWall !== undefined) setPreviewCeilingWall(null);
      if (body.lighting !== undefined) setPreviewLighting(null);
      if (body.levels !== undefined) setLevelUiOverride(null);
      if (body.floorplanId || body.importedFloorplan) {
        if (body.importedFloorplan) openTool("home", { homeSub: "walls" });
        setViewport("design");
        setPhotoRoom(null);
        setPanoramaRoom("");
      }
      if (body.lang) rememberLang(body.lang as Lang);
      void refreshHome();
      return data;
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      if (msg) flashKanshan(msg, "warn");
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function patch(body: DesignPatch) {
    return st && !pending ? !!(await update(st, body)) : false;
  }

  // ---------- Stage 9: 全局多模块 Undo/Redo 历史栈（最多 40 步）与 3D 拖拽 ----------
  const historyRef = useRef<{ designId: string; state: HistoryState<DesignSnapshot> } | null>(null);
  const historyApplying = useRef(false);
  const [historyMeta, setHistoryMeta] = useState<{ undo: number; redo: number }>({ undo: 0, redo: 0 });
  const designSnapKey = st ? snapshotKey(snapshotFromDesign(st.design)) : "";

  useEffect(() => {
    if (!st) return;
    const d = st.design;
    const snap = snapshotFromDesign(d);
    const cur = historyRef.current;
    if (!cur || cur.designId !== d.id) {
      historyRef.current = { designId: d.id, state: createHistory(snap, DEFAULT_MAX_HISTORY) };
      historyApplying.current = false;
      setHistoryMeta({ undo: 0, redo: 0 });
      return;
    }
    if (historyApplying.current) {
      historyApplying.current = false;
      cur.state = { ...cur.state, present: snap };
      setHistoryMeta({ undo: cur.state.past.length, redo: cur.state.future.length });
      return;
    }
    const next = pushSnapshot(cur.state, snap, (a, b) => snapshotKey(a) === snapshotKey(b));
    if (next !== cur.state) {
      cur.state = next;
      setHistoryMeta({ undo: next.past.length, redo: next.future.length });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st?.design.id, designSnapKey]);

  async function applyHistory(dir: "undo" | "redo") {
    if (!st || locked || !historyRef.current || historyRef.current.designId !== st.design.id) return;
    const prevState = historyRef.current.state;
    if (dir === "undo" ? !historyCanUndo(prevState) : !historyCanRedo(prevState)) return;
    const nextState = dir === "undo" ? historyUndo(prevState) : historyRedo(prevState);
    historyRef.current.state = nextState;
    setHistoryMeta({ undo: nextState.past.length, redo: nextState.future.length });
    historyApplying.current = true;
    try {
      const res = await fetch(`/api/designs/${st.design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restore: { ...nextState.present, fullSnapshot: true } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(localizeStudioApiError(data.error ?? `HTTP ${res.status}`, lang));
      setPreviewTiling(null);
      setPreviewCabinets(null);
      setPreviewCeilingWall(null);
      setPreviewLighting(null);
      setPreviewRenovation(null);
      setSt(data);
      void refreshHome();
    } catch (e) {
      historyRef.current.state = prevState;
      setHistoryMeta({ undo: prevState.past.length, redo: prevState.future.length });
      historyApplying.current = false;
      const msg = (e as Error).message;
      setError(msg);
      if (msg) flashKanshan(msg, "warn");
    }
  }

  async function undo() {
    await applyHistory("undo");
  }

  async function redo() {
    await applyHistory("redo");
  }

  async function moveItem(uid: string, x: number, z: number) {
    if (!st || locked) return;
    const prev = st;
    historyApplying.current = true;
    setSt({ ...st, design: { ...st.design, placements: st.design.placements.map((p) => (p.uid === uid ? { ...p, x, z } : p)) } });
    try {
      const res = await fetch(`/api/designs/${st.design.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ movePlacement: { uid, x, z } }) });
      const data = await res.json();
      if (!res.ok) throw new Error(localizeStudioApiError(data.error ?? `HTTP ${res.status}`, lang));
      // Let useEffect push the committed move onto the multi-module history stack cleanly
      if (historyRef.current && historyRef.current.designId === prev.design.id) {
        historyRef.current.state = { ...historyRef.current.state, present: snapshotFromDesign(prev.design) };
      }
      historyApplying.current = false;
      setSt(data);
    } catch (e) {
      historyApplying.current = true;
      setSt(prev);
      const msg = (e as Error).message;
      setError(msg);
      flashKanshan(msg || t("kanshanBlocked"), "warn");
    }
  }

  async function applyFix(uid: string, toItemId: string) {
    if (!st || locked) return;
    if (houseStage !== "furnish") {
      setHouseStage("furnish");
    }
    const ok = await patch({ applyFix: { uid, toItemId } });
    if (ok) flashKanshan(t("kanshanFixed"), "ok");
  }

  // 格局风水一键空间化解：服务端确定性引擎校验零穿模 + 评分不降才落位，走既有保存/历史栈
  async function handleApplyFengshuiRemedy(findingId: string) {
    if (!st || !fengshuiReport) return;
    if (locked) {
      flashKanshan(t("fsReadOnlyHint"), "warn");
      return;
    }
    const before = fengshuiReport.score;
    setFsApplyingId(findingId);
    try {
      const data = await update(st, { fengshuiRemedy: { findingId, levelIndex: activeLevelIndex } });
      if (data) {
        const after = analyzeFengshui(home ? { north: home.north } : null, data.design, activeLevelIndex, readyPlan ?? undefined).score;
        flashKanshan(t("fsRemedyToast").replace("{before}", String(before)).replace("{after}", String(after)), "ok");
        setActiveFengshuiFindingId(null);
        focusCamera(null);
      }
    } finally {
      setFsApplyingId(null);
    }
  }

  function askAiFengshui() {
    if (locked) {
      flashKanshan(t("fsReadOnlyHint"), "warn");
      return;
    }
    setChatOpen(true);
    const prompt =
      lang === "en"
        ? "Please check the spatial harmony (fengshui) of this home: call check_fengshui, then explain the findings in paired traditional + scientific perspective and tell me which one-click remedies to apply."
        : lang === "ja"
          ? "この家の格局風水をチェックしてください：check_fengshui を呼び、伝統のならわし＋住環境科学の両視点で解読し、ワンクリック化解の推奨を教えてください。"
          : lang === "zh-Hant"
            ? "請幫我看這套房的格局風水：調用 check_fengshui 核驗穿堂、床頭靠山、梳化靠山、明財位與羅盤坐向，用傳統講究＋人居科學雙視角解讀，並告訴我哪些可以一鍵化解。"
            : "请帮我看这套房的格局风水：调用 check_fengshui 核验穿堂、床头靠山、沙发靠山、明财位与罗盘坐向，用传统讲究＋人居科学双视角解读，并告诉我哪些可以一键化解。";
    void send(prompt);
  }

  async function newPlan(from?: string) {
    if (locked) return;
    const r = await fetch(`/api/homes/${homeId}/designs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, from }) });
    const payload = await r.json().catch(() => ({}));
    if (
      handleAuthRequired(r, payload, {
        actionLabel: "新建对比方案",
        onAuthed: () => {
          void newPlan(from);
        },
      })
    ) {
      return;
    }
    if (!r.ok) return setError(payload.error ?? `HTTP ${r.status}`);
    const d: Design = payload;
    await refreshHome();
    await openPlan(d.id);
  }

  async function renamePlan(current: PlanSummary | undefined) {
    if (!st || locked) return;
    const title = await askPrompt(t("namePrompt"), current?.title ?? "");
    if (title !== null) await patch({ title });
  }

  async function deletePlan() {
    if (!st || !home || locked || home.plans.length < 2 || !(await askConfirm(t("confirmDeletePlan"), { danger: true }))) return;
    const r = await fetch(`/api/designs/${st.design.id}`, { method: "DELETE" });
    if (!r.ok) return setError((await r.json()).error ?? `HTTP ${r.status}`);
    const next = home.plans.find((p) => p.id !== st.design.id)!;
    await refreshHome();
    await openPlan(next.id);
  }

  async function renameHome() {
    if (!home || locked) return;
    const name = await askPrompt(t("namePrompt"), home.name);
    if (name === null) return;
    const r = await fetch(`/api/homes/${homeId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (r.ok) setHome(await r.json());
  }

  function switchViewport(next: ViewportMode) {
    // Public demo showroom opens RenderPanel read-only so unauthenticated visitors can preview
    // the real MiniMax-H3 showcase video in 0.5s; live GPU image/video generation stays auth-gated.
    if (next === "photo" && isGuest && !home?.isDemo && !demo.active) {
      gateGuest(t("vpRender"), undefined, "ai_render");
      return;
    }
    const nextPhotoRoom =
      next === "photo" && readyPlan
        ? (readyPlan.rooms.find((r) => r.kind === "living") ?? readyPlan.rooms[0]).id
        : null;
    // Stage 10: synchronous on-demand Three.js interior camera capture when entering 效果图
    if (next === "photo" && viewport !== "photo") {
      const live3d = sceneCaptureRef.current?.(nextPhotoRoom ?? undefined, { width: 1280, height: 800 }) ?? null;
      setStageCaptureUrl(live3d ?? captureStageCanvasDataUrl(stageRef.current, 1280));
    }
    if (next === "walk" && viewport !== "walk") {
      setSizerUid(null);
      setSizerOverride(null);
      walkSpawnSeqRef.current += 1;
      setWalkSpawnReq({ id: walkSpawnSeqRef.current, roomId: panoramaRoom || undefined });
    }
    if (next !== "walk") {
      walkPadRef.current.forward = 0;
      walkPadRef.current.strafe = 0;
    }
    setPhotoRoom(nextPhotoRoom);
    setViewport(next);
  }

  const handleCeilingLookUp = useCallback((roomId: string) => {
    setViewport((prev) => {
      if (prev === "walk") {
        walkPadRef.current.forward = 0;
        walkPadRef.current.strafe = 0;
        return "design";
      }
      setSizerUid(null);
      setSizerOverride(null);
      walkSpawnSeqRef.current += 1;
      setWalkSpawnReq({ id: walkSpawnSeqRef.current, roomId, ceilingLookUp: true });
      setPhotoRoom(null);
      setMobileSheet(null);
      return "walk";
    });
  }, []);

  const handleWalkTeleport = useCallback((roomId: string) => {
    walkSpawnSeqRef.current += 1;
    setWalkSpawnReq({ id: walkSpawnSeqRef.current, roomId });
  }, []);

  const handleWalkPitchToggle = useCallback(() => {
    walkSpawnSeqRef.current += 1;
    setWalkSpawnReq({
      id: walkSpawnSeqRef.current,
      pitchOnly: true,
      ceilingLookUp: !(walkTelemetry?.lookingUp ?? false),
    });
  }, [walkTelemetry?.lookingUp]);

  function showArtifact(artifact: ChatArtifact) {
    if (artifact.kind === "upload") return setImportOpen(true);
    if (artifact.kind === "renovation") { // Stage 11
      setPhotoRoom(null);
      openTool("home", { homeSub: "renovation" });
      return;
    }
    if (artifact.kind === "plumbing") {
      setPhotoRoom(null);
      setMepTab("plumbing");
      openTool("home", { homeSub: "electrical" });
      return;
    }
    if (artifact.kind === "heating") {
      setPhotoRoom(null);
      setMepTab("heating");
      openTool("home", { homeSub: "electrical" });
      return;
    }
    if (artifact.kind === "electrical") {
      setPhotoRoom(null);
      setMepTab("electric");
      openTool("home", { homeSub: "electrical" });
      return;
    }
    if (artifact.kind === "walls") {
      setPhotoRoom(null);
      openTool("home", { homeSub: "walls" });
      return;
    }
    if (artifact.kind === "utilities") {
      setPhotoRoom(null);
      openTool("home", { homeSub: "utilities" });
      return;
    }
    if (artifact.kind === "tiling") {
      setPhotoRoom(null);
      openTool("decor", { decorSub: "tiling" });
      return;
    }
    if (artifact.kind === "ceiling_wall") {
      setPhotoRoom(null);
      openTool("decor", { decorSub: "ceiling_wall" });
      return;
    }
    if (artifact.kind === "openings") {
      setPhotoRoom(null);
      openTool("decor", { decorSub: "openings" });
      return;
    }
    if (artifact.kind === "cabinets") {
      setPhotoRoom(null);
      openTool("cabinets");
      return;
    }
    if (artifact.kind === "lighting") {
      setPhotoRoom(null);
      openTool("lighting");
      return;
    }
    if (artifact.kind === "themes") {
      setPhotoRoom(null);
      openTool("style", { styleSub: "themes" });
      return;
    }
    if (artifact.kind === "panorama" || artifact.kind === "panorama-image") {
      setViewport("panorama");
      setPanoramaRoom(artifact.roomId ?? "");
      setPhotoRoom(artifact.kind === "panorama-image" ? artifact.roomId ?? "default" : null);
      return;
    }
    setPhotoRoom(null);
    setViewport("design");
  }

  function openUtilities(kind?: UtilityPoint["kind"]) {
    setUtilityKind(kind);
    openTool("home", { homeSub: "utilities" });
  }

  async function cloneThisDemo() {
    if (!home || cloningDemo) return;
    if (isGuest) {
      gateGuest("复制示范屋为我的房屋", undefined, "create_home");
      return;
    }
    setCloningDemo(true);
    try {
      const r = await fetch(`/api/homes/${home.id}/clone`, { method: "POST" });
      const payload = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, payload, {
          actionLabel: "复制示范屋为我的房屋",
          homeId: home.isDemo ? home.id : undefined,
          onAuthed: (_u, meta) => {
            if (meta?.homeId) {
              location.href = `/h/${meta.homeId}${meta.designId ? `?plan=${meta.designId}` : ""}`;
              return;
            }
            void cloneThisDemo();
          },
        })
      ) {
        return;
      }
      if (!r.ok) {
        setError(typeof payload.error === "string" ? payload.error : `HTTP ${r.status}`);
        return;
      }
      const created = payload as { home: { id: string }; design: { id: string } };
      location.href = `/h/${created.home.id}?plan=${created.design.id}`;
    } finally {
      setCloningDemo(false);
    }
  }

  /** One-click "▶ 用真实 AI 跑一次（克隆独立示范屋）": requires Zhihu auth (opens AuthModal for guests; clones via /clone when signed in) */
  async function runWithRealAi(opts?: { openChatOnly?: boolean }) {
    if (launchingRealAi) return;
    if (isGuest) {
      const activeMarket = st?.design.market ?? home?.market ?? "SG";
      const defaultPrompt = (isCn(activeMarket) ? COPILOT_CAPSULES_CN[0] : COPILOT_CAPSULES[0]).prompt[lang];
      const encodedPrompt = encodeURIComponent(defaultPrompt);
      gateGuest("接管真实 AI 副驾并解锁编辑", async (_u, meta) => {
        if (meta?.homeId && meta?.designId) {
          const nextQ = opts?.openChatOnly
            ? `plan=${meta.designId}&openChat=1`
            : `plan=${meta.designId}&aiPrompt=${encodedPrompt}`;
          if (!opts?.openChatOnly) {
            try {
              sessionStorage.setItem(BRIEF_KEY(meta.designId), defaultPrompt);
            } catch {}
          }
          location.href = `/h/${meta.homeId}?${nextQ}`;
          return;
        }
        if (home?.id) {
          const cloneRes = await fetch(`/api/homes/${home.id}/clone`, { method: "POST" });
          if (cloneRes.ok) {
            const created = (await cloneRes.json()) as { home?: { id: string }; design?: { id: string } };
            if (created?.home?.id && created?.design?.id) {
              const nextQ = opts?.openChatOnly
                ? `plan=${created.design.id}&openChat=1`
                : `plan=${created.design.id}&aiPrompt=${encodedPrompt}`;
              location.href = `/h/${created.home.id}?${nextQ}`;
              return;
            }
          }
        }
      }, "ai_chat");
      return;
    }
    setLaunchingRealAi(true);
    setError("");
    const activeMarket = st?.design.market ?? home?.market ?? "SG";
    const defaultPrompt = (isCn(activeMarket) ? COPILOT_CAPSULES_CN[0] : COPILOT_CAPSULES[0]).prompt[lang];
    const encodedPrompt = encodeURIComponent(defaultPrompt);
    const nextQuery = (designId: string) =>
      opts?.openChatOnly ? `plan=${designId}&openChat=1` : `plan=${designId}&aiPrompt=${encodedPrompt}`;
    try {
      // 1. Authenticated user: clone official demo home into own workspace via POST /api/homes/[id]/clone
      if (home?.id) {
        const cloneRes = await fetch(`/api/homes/${home.id}/clone`, { method: "POST" });
        if (cloneRes.ok) {
          const created = (await cloneRes.json()) as { home?: { id: string }; design?: { id: string } };
          if (created?.home?.id && created?.design?.id) {
            if (!opts?.openChatOnly) {
              try {
                sessionStorage.setItem(BRIEF_KEY(created.design.id), defaultPrompt);
              } catch {}
            }
            location.href = `/h/${created.home.id}?${nextQuery(created.design.id)}`;
            return;
          }
        }
      }

      // 3. Fallback: if openChatOnly takeover, exit demo locally preserving full constructed state
      if (opts?.openChatOnly) {
        if (readyPlan && st) {
          setPreservedDemoDesign(buildConversationalDemoState(readyPlan, st.design, 5).design);
        }
        setDemo(createInitialDemoState(false, -1));
        setXray(false);
        setShowFengshuiOverlay(false);
        setDemoHandoverSuggestions(true);
        if (typeof window !== "undefined" && window.innerWidth <= 860) {
          setMobileSheet("chat");
        } else {
          setChatOpen(true);
        }
        try {
          history.replaceState(history.state, "", stripDemoQuery(location.href));
        } catch {}
        setLaunchingRealAi(false);
        return;
      }

      // 4. Final fallback to /homes/new with current template
      const tpl = st?.design.floorplanId ?? "sg-hdb-4rm";
      location.href = `/homes/new?template=${encodeURIComponent(tpl)}`;
    } catch (e) {
      setError((e as Error).message);
      setLaunchingRealAi(false);
    }
  }

  /**
   * "立即接管真 AI 副驾":
   * - On editable workspaces: exits scripted demo in-place, preserves full constructed showroom state,
   *   opens the real AI Chat Drawer (/api/designs/[id]/chat), and pre-populates 3 follow-up chips.
   * - On official read-only demo home: clones into an editable judge workspace and opens the real AI Chat Drawer with 3 follow-up chips.
   */
  const takeOverRealAi = useCallback(() => {
    if (isGuest) {
      void runWithRealAi({ openChatOnly: true });
      return;
    }
    if (!home?.isDemo) {
      if (readyPlan && st) {
        setPreservedDemoDesign(buildConversationalDemoState(readyPlan, st.design, 5).design);
      }
      setDemo(createInitialDemoState(false, -1));
      setDemoVisualStage(resolveDemoVisualStage(0, "done", 0));
      setXray(false);
      setShowFengshuiOverlay(false);
      setDemoHandoverSuggestions(true);
      if (typeof window !== "undefined" && window.innerWidth <= 860) {
        setMobileSheet("chat");
      } else {
        setChatOpen(true);
      }
      try {
        history.replaceState(history.state, "", stripDemoQuery(location.href));
      } catch {}
      return;
    }
    void runWithRealAi({ openChatOnly: true });
  }, [isGuest, home?.isDemo, readyPlan, st]);

  // Stable memoized callbacks passed to <DemoDirector> (defense-in-depth alongside DemoDirector's ref-backed callbacks)
  const handleDemoSettleChoreography = useCallback(
    (skipNextDiff = true) => settlePlacementChoreography(skipNextDiff),
    [settlePlacementChoreography],
  );
  const handleDemoPrev = useCallback(() => setDemo((s) => prevDemoStep(s)), []);
  const handleDemoNext = useCallback(() => setDemo((s) => nextDemoStep(s)), []);
  const handleDemoJump = useCallback((idx: number) => setDemo((s) => jumpToDemoStep(s, idx)), []);
  const handleDemoResetBare = useCallback(() => setDemo((s) => resetDemoToBareShell(s)), []);
  const handleDemoTogglePlay = useCallback(() => setDemo((s) => toggleDemoPlay(s)), []);
  const handleDemoOpenBudgetDrawer = useCallback(() => {
    setActiveTool("budget");
    selectTab("plan");
  }, [selectTab]);

  const refresh = useCallback(async (id: string) => {
    const res = await fetch(`/api/designs/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const state: State = await res.json();
    setSt(state);
    void refreshHome();
  }, [refreshHome]);

  // Fix Bug d: NEVER auto-scroll .chat-log past the welcome greeting & AI advisor emblem when there are no messages yet!
  useEffect(() => {
    const log = chatLog.current;
    if (!log) return;
    if ((st?.design.messages.length ?? 0) > 0 || pending) {
      log.scrollTop = log.scrollHeight;
    } else {
      log.scrollTop = 0;
    }
  }, [st?.design.messages.length, pending, readyPlan?.id, chatOpen, mobileSheet]);

  // ---------- 对话 ----------
  async function send(text: string, base?: State) {
    const current = base ?? st;
    // Demo Mode: strictly read-only — never fire chat / LLM mutations during guided demo
    if (!current || pending || savingRef.current || demo.active || !text.trim()) return;
    let queuedExport: ChatArtifact | undefined;
    const rooms = base ? [] : scope;
    const controller = new AbortController();
    chatAbort.current = controller;
    setError("");
    setPending({ user: text, tools: [], activeTool: null, artifacts: [], rooms, since: Date.now() });
    let deltaBuf = "";
    let deltaTimer: ReturnType<typeof setTimeout> | null = null;
    const flushDelta = () => {
      if (deltaTimer) {
        clearTimeout(deltaTimer);
        deltaTimer = null;
      }
      if (!deltaBuf) return;
      const chunk = deltaBuf;
      deltaBuf = "";
      setPending((p) => (p ? { ...p, activeTool: null, streamed: (p.streamed ?? "") + chunk } : p));
    };
    try {
      const res = await fetch(`/api/designs/${current.design.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, ...(rooms.length ? { rooms } : {}) }),
        signal: controller.signal,
      });
      if (res.status === 401) {
        const errData = await res.json().catch(() => ({}));
        if (!user) void refreshAuth();
        if (
          handleAuthRequired(res, errData, {
            actionLabel: "继续看山师傅 AI 对话",
            intent: "ai_chat",
            draftText: text,
            onAuthed: () => {
              void send(text, base);
            },
          })
        ) {
          setPending(null);
          if (!base) resetDraft(text);
          return;
        }
        throw new Error(localizeStudioApiError(typeof errData.error === "string" ? errData.error : `HTTP ${res.status}`, lang));
      }
      if (!res.ok || !res.body) throw new Error(await readError(res, lang));
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const e = JSON.parse(line.slice(6)) as AgentEvent | { type: "tool_start"; name: string; label?: string };
          if (e.type === "delta") {
            deltaBuf += e.content;
            if (!deltaTimer) deltaTimer = setTimeout(flushDelta, 60);
            continue;
          }
          flushDelta();
          if (e.type === "tool_start") {
            setPending((p) => (p ? { ...p, activeTool: { name: e.name, label: e.label } } : p));
          }
          if (e.type === "tool") {
            setPending((p) =>
              p
                ? {
                    ...p,
                    activeTool: p.activeTool?.name === e.name ? null : p.activeTool,
                    tools: [...p.tools, { name: e.name, summary: e.summary, ok: e.ok }],
                  }
                : p,
            );
          }
          if (e.type === "design") setSt((s) => (s && s.design.id === e.design.id ? { design: e.design, budget: e.budget ?? s.budget, compliance: e.compliance ?? s.compliance } : s));
          if (e.type === "artifact") {
            setPending((p) => (p ? { ...p, artifacts: [...p.artifacts, e.artifact] } : p));
            if (e.artifact.kind === "panorama-image") queuedExport = e.artifact;
            else if (e.artifact.kind !== "upload") showArtifact(e.artifact);
          }
          if (e.type === "done") finished = true;
          if (e.type === "error") throw new Error(localizeStudioApiError(e.message, lang));
        }
      }
      flushDelta();
      if (!finished) throw new Error(t("chatInterrupted"));
      if (!user) void refreshAuth();
      const refreshed = await fetch(`/api/designs/${current.design.id}`).then((r) => (r.ok ? r.json() : null)) as State | null;
      if (refreshed) {
        setSt(refreshed);
        void refreshHome();
        if (refreshed.budget.savingPct >= 30 && refreshed.design.placements.length > 0) {
          flashKanshan(t("kanshanSaved").replace("{pct}", String(refreshed.budget.savingPct)), "ok");
        }
      } else {
        await refresh(current.design.id);
      }
      if (queuedExport) showArtifact(queuedExport);
      setPending(null);
    } catch (e) {
      flushDelta();
      if (controller.signal.aborted) {
        setError(t("chatStopped"));
      } else {
        setError(localizeStudioApiError((e as Error).message, lang));
      }
      if (!base) resetDraft(text);
      await refresh(current.design.id).catch(() => {});
      setPending(null);
    } finally {
      if (deltaTimer) clearTimeout(deltaTimer);
      if (chatAbort.current === controller) chatAbort.current = null;
    }
  }

  const isDemoReadOnly = !!home?.isDemo;
  const readOnly = isGuest || isDemoReadOnly || demo.active;
  const busyLocked = !!pending || saving || demo.active;
  // Option A Enforcement: guests (!user), read-only official demos, and active guided demo are strictly locked
  const locked = busyLocked || readOnly;
  const promptWriteBlocked = (actionLabel: string, intent?: AuthIntentScenario) => {
    if (isGuest) {
      gateGuest(actionLabel, undefined, intent);
      return;
    }
    if (isDemoReadOnly) {
      showToast(t("demoCloneToEditHint"));
    }
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  const moveItemRef = useRef(moveItem);
  moveItemRef.current = moveItem;
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;

  // Stage 9 + Option A: Clear canvas selection & local overrides for guests, Demo Mode, or non-interactive viewports
  useEffect(() => {
    if (isGuest || demo.active || isDemoReadOnly || (viewport !== "design" && viewport !== "plan")) {
      setSelection(null);
    }
    if (isGuest) {
      setSizerUid(null);
      setSizerOverride(null);
      setMepRegionOverride(null);
      setRoutingModeOverride(null);
      setLevelUiOverride(null);
      setCabinetDoorsOpen(false);
      setPreviewTiling(null);
      setPreviewCabinets(null);
      setPreviewCeilingWall(null);
      setPreviewLighting(null);
      setPreviewRenovation(null);
    }
  }, [isGuest, demo.active, isDemoReadOnly, viewport]);

  // Stage 9: Global Cmd/Ctrl+Z (undo) & Cmd/Ctrl+Shift+Z / Ctrl+Y (redo) + Escape (dismiss selection)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelection(null);
        setSizerUid(null);
        setSizerOverride(null);
        setViewport((cur) => {
          if (cur === "walk") {
            walkPadRef.current.forward = 0;
            walkPadRef.current.strafe = 0;
            return "design";
          }
          return cur;
        });
        return;
      }
      if (locked) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        void undoRef.current();
      } else if ((key === "z" && e.shiftKey) || (key === "y" && !e.metaKey)) {
        e.preventDefault();
        void redoRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [locked]);

  const handleSendText = useCallback((msg: string) => { void sendRef.current(msg); }, []);
  const handleStopChat = useCallback(() => { chatAbort.current?.abort(); }, []);
  const handleOpenImport = useCallback(() => { setImportOpen(true); }, []);
  const ensureStageVisibleForFurniture = useCallback(
    (category?: string) => {
      if (houseStage === "furnish") return;
      if (category && isPlacementVisibleInStage(category, houseStage)) return;
      setHouseStage("furnish");
      flashKanshan(
        lang === "en"
          ? "Switched to 4. Furnishing view so loose furniture is visible."
          : lang === "ja"
            ? "家具を表示するため「4. 家具搬入」ビューに切り替えました。"
            : lang === "zh-Hant"
              ? "已自動切換至「4. 傢俬入場」視圖以顯示傢俬。"
              : "已自动切换至「4. 家具入场」视图以显示家具。",
        "ok",
      );
    },
    [houseStage, lang, flashKanshan],
  );
  const handleSceneMove = useCallback(
    (uid: string, x: number, z: number) => {
      ensureStageVisibleForFurniture();
      void moveItemRef.current(uid, x, z);
    },
    [ensureStageVisibleForFurniture],
  );
  const handleSceneMoveBlocked = useCallback((reason: string) => {
    const msg = localizeStudioApiError(reason, lang);
    setError(msg);
    flashKanshan(msg || t("kanshanBlocked"), "warn");
  }, [flashKanshan, lang, t]);
  const variantsVersion = useMemo(() => {
    if (!st) return "";
    const d = st.design;
    const itemsKey = d.placements
      .map((p) => `${p.uid}:${p.itemId}:${p.roomId}:${p.customSize ? `${p.customSize.w}x${p.customSize.d}` : ""}`)
      .join("|");
    return `${itemsKey}#${d.market}#${d.messages.length}#${JSON.stringify(d.quotes ?? [])}`;
  }, [st]);

  const cur = useMemo(
    () => (market ? { code: market.currency, perCny: market.perCny } : { code: st?.budget.currency ?? "SGD", perCny: 1 }),
    [market, st?.budget.currency],
  );
  const scoped = useMemo(
    () => (activeFloorplan ? scope.filter((id) => activeFloorplan.rooms.some((r) => r.id === id)) : []),
    [activeFloorplan, scope],
  );
  const budgetRows = useMemo(
    () => (st && market ? explainBudget(st.budget, market, lang) : []),
    [st, market, lang],
  );
  const fixes = useMemo(
    () => (st ? suggestFixes(st.design, st.compliance) : {}),
    [st],
  );
  const { debates, plainNotes } = useMemo(() => {
    const map = new Map<string, { decision: string; pro: Design["notes"]; con: Design["notes"] }>();
    const plain: Design["notes"] = [];
    for (const n of st?.design.notes ?? []) {
      if (n.stance) {
        const k = n.decision || n.query;
        const g = map.get(k) ?? { decision: k, pro: [], con: [] };
        (n.stance === "pro" ? g.pro : g.con).push(n);
        map.set(k, g);
      } else {
        plain.push(n);
      }
    }
    return { debates: map, plainNotes: plain };
  }, [st?.design.notes]);

  if (missing) {
    return (
      <main className="studio-loading">
        <Kanshan mood="idle" size={120} />
        <p>{t("homeMissing")}</p>
        <a className="btn-pill primary" href="/">{t("backHomes")}</a>
      </main>
    );
  }
  if (!st || !home) return <main className="studio-loading"><Kanshan mood={error ? "idle" : "working"} size={96} /><span>{error || t("homeLoading")}</span></main>;

  const currentSt = st;
  const currentHome = home;
  const design = currentSt.design;
  const activePlan = currentHome.plans.find((p) => p.id === design.id);
  const planIndex = currentHome.plans.findIndex((p) => p.id === design.id);
  const planLabel = (p: PlanSummary, i: number) => p.title || `${t("plan")} ${i + 1}`;
  const activeTitle = activePlan ? planLabel(activePlan, planIndex) : t("plan");
  const homeTitle = displayHomeName(currentHome.name, currentHome.planName, lang, t("untitledHome"));
  const b = currentSt.budget;
  const fmt = (cny: number) => money(cur.code, cny * cur.perCny);
  const fmtLocalVal = (v: number) => money(cur.code, v);
  const defaultRoom = activeFloorplan ? activeFloorplan.rooms.find((room) => room.kind === "living") ?? activeFloorplan.rooms[0] : null;
  const activeRoom = activeFloorplan ? activeFloorplan.rooms.find((room) => room.id === panoramaRoom) ?? defaultRoom : null;
  const riskCount = st.compliance.filter((c) => c.level === "risk").length;
  const warnCount = st.compliance.filter((c) => c.level === "warn").length;
  const issueCount = riskCount + warnCount;
  const check = checkLabel(riskCount, warnCount, lang, t);
  const units = unitsOf(design);
  const totalHomeAreaM2 =
    isMultiLevel && effectiveLevels
      ? effectiveLevels.levels.reduce((s, l) => s + (l.floorAreaM2 ?? 0), 0) || home.outline?.area || 0
      : home.outline?.area ?? 0;
  const floorCountTag =
    isMultiLevel && effectiveLevels
      ? lang === "en"
        ? `${effectiveLevels.levels.length}F`
        : lang === "ja"
          ? `${effectiveLevels.levels.length}階`
          : `${effectiveLevels.levels.length}层`
      : null;
  const homeMeta = [market?.name[lang], totalHomeAreaM2 > 0 ? fmtArea(totalHomeAreaM2, units) : null, floorCountTag].filter(Boolean).join(" · ");
  const allLevelRooms = readyPlan
    ? isMultiLevel && effectiveLevels
      ? effectiveLevels.levels.flatMap((l) => resolveLevelFloorplan(readyPlan, effectiveLevels, l.levelIndex).rooms)
      : readyPlan.rooms
    : [];
  const roomName = (id: string) =>
    activeFloorplan?.rooms.find((r) => r.id === id)?.name[lang] ??
    allLevelRooms.find((r) => r.id === id)?.name[lang] ??
    id;

  const updateVillaLevels = (nextPatch: {
    activeLevelIndex?: number;
    viewMode?: LevelViewMode;
    showExteriorShell?: boolean;
  }) => {
    if (isGuest) {
      gateGuest("切换别墅楼层与视图");
      return;
    }
    if (!effectiveLevels || !st) return;
    setLevelUiOverride((prev) => ({
      designId: st.design.id,
      activeLevelIndex: nextPatch.activeLevelIndex ?? (prev?.designId === st.design.id ? prev.activeLevelIndex : effectiveLevels.activeLevelIndex),
      viewMode: nextPatch.viewMode ?? (prev?.designId === st.design.id ? prev.viewMode : activeLevelViewMode),
      showExteriorShell: nextPatch.showExteriorShell ?? (prev?.designId === st.design.id ? prev.showExteriorShell : showExteriorShell),
    }));
    if (nextPatch.activeLevelIndex !== undefined && nextPatch.activeLevelIndex !== activeLevelIndex) {
      setSelection(null);
      setScope([]);
    }
    if (!locked) {
      const nextMode = nextPatch.viewMode ?? activeLevelViewMode;
      void patch({
        levels: {
          ...effectiveLevels,
          ...nextPatch,
          viewMode: nextMode,
          showStacked3D: nextMode !== "single",
        },
      });
    }
  };
  const handleHudRoutingMode = (mode: RoutingMode) => {
    if (isGuest) {
      gateGuest("切换水电走线工艺");
      return;
    }
    if (locked) return;
    setRoutingModeOverride(mode);
    if (!mepRegionOverride) {
      void patch({ electric: { routingMode: mode } });
    }
  };
  const glossSeen = new Set<string>();

  const cabinetCount = effectiveCabinets?.items?.length ?? 0;
  const looseItemCount = design.placements.length;
  const displayTotalLocal = wholeHomeCost ? wholeHomeCost.totalLocal : b.totalLocal;
  const wholeSegs = wholeHomeCost && wholeHomeCost.totalLocal > 0
    ? [
        wholeHomeCost.hardDecorLocal,
        wholeHomeCost.tilingLocal,
        wholeHomeCost.cabinetsLocal,
        wholeHomeCost.furnitureLocal,
        wholeHomeCost.mepLocal,
      ].map((v) => (v / wholeHomeCost.totalLocal) * 100)
    : [];

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen?.().catch(() => {});
  };

  const importDialog = importOpen && (
    <FloorplanImport lang={lang} units={units} onClose={() => setImportOpen(false)} onSave={async (plan, sourceImageDataUrl) => {
      const replacing = !design.awaitingFloorplan;
      if (replacing && !(await askConfirm(t("switchFp"), { danger: true }))) return false;
      const resume = design.messages.at(-1)?.artifacts?.some((artifact) => artifact.kind === "upload");
      const attached = await update(st, {
        importedFloorplan: plan,
        ...(sourceImageDataUrl ? { floorplanSourceImageDataUrl: sourceImageDataUrl } : {}),
        expectedFloorplanRevision: design.floorplanRevision ?? 0,
        replacePlan: replacing,
      });
      if (!attached) return false;
      setImportOpen(false);
      startBuildAnim();
      if (resume) {
        setChatOpen(true);
        void send(t("continueAfterUpload"), attached);
      }
      return true;
    }} />
  );

  const samplePicker = (
    <label className="inline-field sample-picker">
      <span>{t("useSample")}</span>
      <select value="" disabled={locked} onChange={async (e) => {
        const id = e.target.value;
        if (!id) return;
        if (!design.awaitingFloorplan && !(await askConfirm(t("switchFp"), { danger: true }))) return;
        void patch({ floorplanId: id });
      }}>
        <option value="" disabled>{t("chooseHome")}</option>
        {fpList.map((f) => <option key={f.id} value={f.id}>{f.name[lang]}</option>)}
      </select>
    </label>
  );

  function resultButtons(artifacts: ChatArtifact[]) {
    const unique = dedupeChatArtifacts(artifacts);
    if (!unique.length) return null;
    return <div className="chat-results">{unique.map((artifact, i) => {
      const current = artifact.kind === "upload" || (design.floorplanRevision ?? 0) === artifact.revision;
      return (
        <button key={i} type="button" className="chat-result" disabled={!current || (artifact.kind !== "upload" && !readyPlan) || ((artifact.kind === "upload" || artifact.kind === "panorama-image") && locked)} onClick={() => showArtifact(artifact)}>
          {t(ARTIFACT_LABEL[artifact.kind])}{current ? " ↗" : ` · ${t("previousPlan")}`}
        </button>
      );
    })}</div>;
  }

  // Reusable Furniture List Card (shared between Style -> Furniture and Budget -> Plan)
  const visibleFurnitureList = isMultiLevel && activeLevelViewMode === "single" ? activeLevelPlacements : design.placements;
  const furnitureListCard = (
    <div className="soft-card">
      <div className="row-between">
        <h3 className="serif">
          {t("items")}
          {isMultiLevel && (
            <span className="villa-panel-floor-pill">{shortFloorCode(activeLevelIndex)}</span>
          )}
        </h3>
        <span className="muted small">
          {isMultiLevel && activeLevelViewMode === "single"
            ? `${activeLevelPlacements.length} / ${count(looseItemCount, t("itemsN"), lang)}`
            : count(looseItemCount, t("itemsN"), lang)}
        </span>
      </div>
      {visibleFurnitureList.length === 0 ? (
        <p className="muted small">{t("empty")}</p>
      ) : (
        <ul className="items-list">
          {visibleFurnitureList.map((p) => {
            const it = effectiveCatalog.get(p.itemId);
            if (!it) return null;
            const flagged = st.compliance.some((c) => c.uid === p.uid && c.level === "risk");
            const isSel = (selection?.kind === "furniture" && selection.uid === p.uid) || sizerUid === p.uid;
            const pLvl = getEffectiveLevelIndex(p);
            const eff = getEffectivePlacementSize(p, it);
            return (
              <li
                key={p.uid}
                className={`${flagged ? "flagged " : ""}${!locked ? "selectable " : ""}${isSel ? "selected" : ""}`.trim()}
                data-placement-uid={p.uid}
                onMouseEnter={() => setHl(p.uid)}
                onMouseLeave={() => setHl(null)}
                onClick={() => {
                  if (isGuest) {
                    gateGuest("试用家具尺码模拟器");
                    return;
                  }
                  if (locked) return;
                  ensureStageVisibleForFurniture(it.category);
                  if (viewport === "design" || viewport === "plan") {
                    setSizerUid(p.uid);
                    setSizerOverride(null);
                  }
                  if (viewport === "design" || viewport === "plan") {
                    if (isMultiLevel && pLvl !== activeLevelIndex) {
                      updateVillaLevels({ activeLevelIndex: pLvl });
                    }
                    setSelection({ kind: "furniture", uid: p.uid });
                    focusCamera({
                      x: p.x,
                      y: Math.max(0.6, eff.h * 0.6),
                      z: p.z,
                      distance: 4.6,
                      label: it.name[lang],
                      color: flagged ? "#DC2626" : "#2563EB",
                      radius: 0.45,
                    });
                  }
                }}
              >
                <span className="swatch" style={{ background: it.color }} />
                <span className="it-name">
                  {isMultiLevel && <em className="villa-panel-lvl-badge">{shortFloorCode(pLvl)}</em>}
                  {it.name[lang]}
                  <small>{it.city} · {fmtDims([eff.w, eff.d], units)}{p.customSize ? " · 改尺" : ""}{activeFloorplan && (scoped.length || isMultiLevel) ? ` · ${roomName(p.roomId)}` : ""}</small>
                </span>
                <span className="it-price">{it.priceCny > 0 ? fmt(it.priceCny) : "GLB"}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  // Reusable AI Copilot chat panel (rendered inside Desktop Floating Drawer OR Mobile Bottom Sheet)
  const chatContent = (onCloseChat: () => void) => (
    <section className="chat-card wb-copilot-card" aria-label={t("kanshan")}>
      <div className="chat-head">
        <Kanshan action={pending || demo.active ? "laptop" : kanshanWave ? "greet" : "idle"} size={40} className="chat-avatar" />
        <div className="wb-chat-head-copy">
          <b>{t("kanshan")}</b>
          <small><i className="dot ok" aria-hidden="true" /> {t("chattingAbout")} · {activeTitle}</small>
        </div>
        <button type="button" className="icon-btn wb-close-btn" onClick={onCloseChat} aria-label={t("copilotMinimize")} title={t("copilotMinimize")}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {/* Demo Mode: sample prompt preview notice */}
      {demo.active && demoStep?.action.copilotSamplePrompt && (
        <div className="demo-copilot-banner" data-testid="demo-copilot-preview" role="status">
          <span>✨ {t("demoCopilotPreviewBadge")}</span>
        </div>
      )}
      <div className="chat-log" ref={chatLog} aria-live="polite">
        {/* Demo Mode Live Animated Agent-Does-Design Conversation (100% read-only: 0 DB writes, 0 LLM calls) */}
        {demo.active && demoAgentEntries.length > 0 ? (
          <div className="demo-agent-feed" data-testid="demo-trusted-ai-walkthrough">
            {demoAgentEntries.map((entry) => {
              const sc = getDemoAgentScenario(entry.scenarioId);
              const mergedVars = { ...entry.vars, ...demoZhihuVars };
              const replyText = interpolateDemoTemplate(sc.assistantReply[lang], mergedVars);
              const decisionText = interpolateDemoTemplate(sc.auditDecision[lang], mergedVars);
              const engineText = interpolateDemoTemplate(sc.auditEngine[lang], mergedVars);
              const hasAnyTool = entry.toolStates.some((s) => s !== "pending");
              return (
                <div key={entry.id} className="demo-agent-turn" data-scenario={entry.scenarioId}>
                  {entry.showUser && (
                    <div className="demo-step-enter">
                      <Bubble role="user" content={sc.userPrompt[lang]} lang={lang} onlyLabel={t("scopeOnly")} />
                    </div>
                  )}
                  {hasAnyTool && (
                    <div className="demo-agent-tools-box demo-step-enter" data-testid={`demo-agent-tools-${entry.scenarioId}`} role="status">
                      <div className="demo-agent-tools-head">
                        <span aria-hidden="true" style={{ fontSize: "11px", color: "#2563EB" }}>⚙</span>
                        <span>{HONEST_DEMO_COPY.replayHead[lang]}</span>
                      </div>
                      <div className="demo-agent-tool-chips">
                        {sc.tools.map((tool, idx) => {
                          const stVal = entry.toolStates[idx] ?? "pending";
                          if (stVal === "pending") return null;
                          return (
                            <span
                              key={tool.id}
                              className={`demo-agent-chip ${stVal}`}
                              data-tool-id={tool.id}
                              data-tool-state={stVal}
                            >
                              <span className={stVal === "running" ? "s3-copilot-spin" : undefined} aria-hidden="true">
                                {stVal === "done" ? "✓" : "⟳"}
                              </span>
                              <span>{tool.label[lang]}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {entry.showReply && (
                    <div className="demo-step-enter" data-testid={`demo-agent-reply-${entry.scenarioId}`}>
                      <Bubble role="assistant" content={replyText} lang={lang} onlyLabel={t("scopeOnly")} />
                      <div className="demo-agent-audit-strip" data-testid="demo-trusted-ai-audit-strip">
                        <div className="demo-agent-audit-badge">
                          ✓{" "}
                          {lang === "en"
                            ? "Trusted AI · AI Decides, Never Does Math"
                            : lang === "ja"
                              ? "信頼 AI · AIは判断のみ・計算はコード"
                              : lang === "zh-Hant"
                                ? "可信 AI · AI 只能決策，不能算賬"
                                : "可信 AI · AI 只能决策，不能算账"}
                        </div>
                        <div className="demo-agent-audit-rows">
                          <span>{decisionText}</span>
                          <b>{engineText}</b>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {!design.messages.length && !pending && (
              <>
                <div className="agent-greeting">
                  <Kanshan action="greet" size={88} className="greeting-kanshan" alt={t("title")} />
                  <div>
                    <h2>{t("chatWelcome")}</h2>
                    <p className="kanshan-intro">{t(isCn(design.market) ? "kanshanIntroCn" : "kanshanIntro")}</p>
                    <p>{t("chatWelcomeDetail")}</p>
                  </div>
                </div>
                <div className="starters">
                  {(readyPlan && market ? starters(lang, market, !!design.importedFloorplan) : [t("chatExampleStyle"), t("chatExampleBudget")]).map((s) => (
                    <button key={s} type="button" className="starter" disabled={locked} onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </>
            )}
            {design.messages.map((m, i) => (
              <div key={i}>
                <Bubble role={m.role} content={m.content} tools={m.tools} lang={lang} market={design.market} rooms={m.rooms?.map(roomName)} onlyLabel={t("scopeOnly")} />
                {m.artifacts && resultButtons(m.artifacts)}
              </div>
            ))}
          </>
        )}
        {pending && (
          <>
            <Bubble role="user" content={pending.user} lang={lang} market={design.market} rooms={pending.rooms?.map(roomName)} onlyLabel={t("scopeOnly")} />
            <Bubble role="assistant" content={pending.streamed ?? ""} tools={pending.tools} lang={lang} market={design.market} working={pending.streamed ? undefined : t("thinking")} streaming since={pending.since} />
            {resultButtons(pending.artifacts)}
          </>
        )}
        {error && <div className="chat-error" role="alert">{/LLM_API_KEY/.test(error) ? t("noKey") : error}</div>}
      </div>
      {/* Pre-populated follow-up suggestion chips after taking over real AI from ?demo=1 */}
      {!demo.active && demoHandoverSuggestions && !pending && (
        <div className="demo-handover-chips-bar" data-testid="demo-handover-suggestions">
          <div className="demo-handover-chips-head">
            <span>
              ✨{" "}
              {lang === "en"
                ? "You're now on Real AI Copilot — try a follow-up prompt:"
                : lang === "ja"
                  ? "実AIコパイロットへ切替完了 — 続けて質問できます："
                  : lang === "zh-Hant"
                    ? "已接管真實 AI 副駕（已保留滿配方案），點一下即可繼續提問："
                    : "已接管真实 AI 副驾（已保留满配方案），点一下即可继续自由改造："}
            </span>
            <button
              type="button"
              className="demo-handover-chips-close"
              onClick={() => setDemoHandoverSuggestions(false)}
              aria-label="close"
            >
              ×
            </button>
          </div>
          <div className="demo-handover-chips-list">
            {DEMO_HANDOVER_SUGGESTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className="demo-handover-suggestion-chip"
                data-testid={`demo-handover-chip-${s.id}`}
                onClick={() => {
                  setDemoHandoverSuggestions(false);
                  if (locked) {
                    resetDraft(s.prompt[lang]);
                  } else {
                    void send(s.prompt[lang]);
                  }
                }}
              >
                {s.label[lang]}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* Interactive Read-Only Demo Replay Commands + High-Contrast "Run with Real AI" CTA */}
      {demo.active && (
        <div className="demo-agent-cmd-bar" data-testid="demo-agent-commands">
          <div className="demo-agent-cmd-head">
            <span>⚙ {HONEST_DEMO_COPY.replayHead[lang]}</span>
          </div>
          <div className="demo-agent-cmd-list">
            {DEMO_INTERACTIVE_AGENT_COMMANDS.map((cmd) => {
              const isRunning = demoAgentRunningId === cmd.id;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  className={`demo-agent-cmd-btn${isRunning ? " running" : ""}`}
                  data-testid={`demo-agent-cmd-${cmd.id}`}
                  onClick={() => runDemoAgentScenario(cmd.id)}
                >
                  <span className="demo-agent-cmd-icon" aria-hidden="true">{isRunning ? "⟳" : "▶"}</span>
                  <span>{cmd.buttonLabel?.[lang] ?? cmd.userPrompt[lang]}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={launchingRealAi}
            data-testid="demo-run-real-ai-btn"
            onClick={() => void runWithRealAi()}
            style={{
              marginTop: "4px",
              width: "100%",
              padding: "8px 12px",
              borderRadius: "9px",
              border: "none",
              background: "#2563EB",
              color: "#FFFFFF",
              fontSize: "12px",
              fontWeight: 700,
              cursor: launchingRealAi ? "wait" : "pointer",
              boxShadow: "0 2px 8px rgba(37, 99, 235, 0.28)",
              textAlign: "center",
            }}
          >
            {launchingRealAi ? HONEST_DEMO_COPY.runRealAiBusy[lang] : HONEST_DEMO_COPY.runRealAiCta[lang]}
          </button>
          <p className="demo-agent-sandbox-note" data-testid="demo-agent-sandbox-note">
            {lang === "en"
              ? "Above replays use deterministic engine outputs (0 LLM tokens). Click the blue button to clone an independent home & run live AI."
              : lang === "ja"
                ? "上記のデモは決定論エンジンで算出（LLM未使用）。青いボタンから独立デモ住宅を複製して実AIを実行できます。"
                : lang === "zh-Hant"
                  ? "上方回放數值由真實確定性引擎算得（0 大模型額度）；點擊藍色按鈕立即複製獨立示範屋並用真實 AI 跑一次。"
                  : "上方回放数值来自真实确定性引擎（0 大模型额度）；点击蓝色按钮立即克隆独立示范屋并用真实 AI 跑一次。"}
          </p>
        </div>
      )}
      {pending && (
        <LiveToolProgressBar
          tools={pending.tools}
          activeTool={pending.activeTool}
          since={pending.since}
          streamed={Boolean(pending.streamed)}
          lang={lang}
          marketCode={design.market}
        />
      )}
      {isGuest && !demo.active && (
        <div
          data-testid="copilot-guest-readonly-bar"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px 10px",
            padding: "7px 11px",
            margin: "0 10px 6px",
            borderRadius: "10px",
            border: "1px solid #BFDBFE",
            background: "#EFF6FF",
            fontSize: "11.5px",
            color: "#1E3A8A",
          }}
        >
          <span>
            {t("guestDemoBanner")}
          </span>
          <button
            type="button"
            data-testid="copilot-guest-login-btn"
            onClick={() => gateGuest(lang === "en" ? "AI Design & 3D Editing" : "解锁全套 3D 编辑与 AI 设计")}
            style={{
              border: "none",
              background: "#0066FF",
              color: "#FFFFFF",
              padding: "4px 10px",
              borderRadius: "999px",
              fontSize: "11.5px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {lang === "en"
              ? "Sign in with Zhihu"
              : lang === "ja"
                ? "知乎ログイン"
                : lang === "zh-Hant"
                  ? "知乎登入"
                  : "知乎登录"}
          </button>
        </div>
      )}
      <ChatComposer
        draftReset={draftReset}
        readyPlan={activeFloorplan}
        scoped={scoped}
        setScope={setScope}
        lang={lang}
        marketCode={design.market}
        locked={locked}
        demoReadOnly={readOnly}
        hideCapsules={demo.active}
        pending={!!pending}
        placeholder={scoped.length ? t("scopePlaceholder").replace("{rooms}", scoped.map(roomName).join(lang === "en" ? ", " : "、")) : t("placeholder")}
        scopeLabel={t("scopeLabel")}
        scopeHint={t("scopeHint")}
        scopeAll={t("scopeAll")}
        uploadLabel={t("uploadPlan")}
        stopLabel={t("stop")}
        sendLabel={t("send")}
        onSend={handleSendText}
        onStop={handleStopChat}
        onOpenImport={handleOpenImport}
        onDraftChange={(v) => {
          draftTextRef.current = v;
        }}
      />
    </section>
  );

  // Contextual Right Drawer Body by RailTool
  function renderDrawerBody(tool: RailTool) {
    if (tool === "home") {
      return (
        <div className="wb-drawer-stack">
          <SegmentedTabs
            value={homeSub}
            onChange={setHomeSub}
            ariaLabel={t("railHome")}
            compact
            columns={3}
            className="home-sub-tabs"
            items={[
              { id: "walls", label: t("railHomeWalls"), testId: "home-tab-walls" },
              { id: "renovation", label: t("railHomeRenovation"), testId: "home-tab-renovation" }, // Stage 11
              { id: "utilities", label: t("railHomeUtilities"), testId: "home-tab-utilities" },
              { id: "electrical", label: t("railHomeElectrical"), testId: "home-tab-electrical" },
              { id: "elevations", label: t("railHomeElevations"), testId: "home-tab-elevations" }, // Item #170
              { id: "delivery", label: t("railHomeDelivery"), testId: "home-tab-delivery" },
            ]}
          />
          {homeSub === "renovation" && ( // Stage 11
            activeFloorplan ? (
              <RenovationPanel
                fp={activeFloorplan}
                design={activeLevelDesign ?? demoDesign ?? design}
                lang={lang}
                locked={locked}
                onSave={(renovation) => patch({ renovation })}
                onPreview={locked ? undefined : setPreviewRenovation}
                onOpenWallEditor={() => setWallEditOpen(true)}
                onDemolishPartitionWall={handleDemolishPartitionWall}
              />
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {homeSub === "walls" && (
            <div className="wb-drawer-section" data-demo-target="floorplan-panel">
              <div className="soft-card">
                <PanelHeader title={t("homeWalls")} lang={lang} />
                <div className="home-panel-bar">
                  <button type="button" className="btn-pill primary small" disabled={locked} onClick={() => setImportOpen(true)}>
                    <Icon name="upload" size={14} /> {readyPlan ? t("replacePlan") : t("uploadPlan")}
                  </button>
                  {readyPlan && (
                    <button
                      type="button"
                      className="btn-pill ghost small"
                      data-testid="open-wall-edit-btn"
                      onClick={() => setWallEditOpen(true)}
                    >
                      📐 {lang === "en" ? "Free Wall Edit" : "自由改墙 / 改尺寸"}
                    </button>
                  )}
                  {samplePicker}
                </div>
              </div>
              {activeFloorplan ? (
                <div className="soft-card plan-north-wrap">
                  <WallReview fp={activeFloorplan} lang={lang} units={units} placements={activeLevelPlacements} catalog={catalog} northDeg={design.north} design={activeLevelDesign ?? demoDesign ?? design} />
                  <NorthArrow deg={design.north} lang={lang} disabled={locked} onChange={(north) => void patch({ north })} />
                </div>
              ) : (
                <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
              )}
            </div>
          )}
          {homeSub === "utilities" && (
            activeFloorplan ? (
              <div className="soft-card wb-utility-wrap">
                <UtilityEditor
                  key={`${design.id}/${design.floorplanRevision ?? 0}/${activeLevelIndex}/${JSON.stringify(design.utilityPoints ?? [])}`}
                  fp={activeFloorplan}
                  lang={lang}
                  locked={locked}
                  initial={design.utilityPoints ?? []}
                  initialKind={utilityKind}
                  design={design}
                  catalog={catalog}
                  onSave={(utilityPoints) => patch({ utilityPoints })}
                />
              </div>
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {homeSub === "electrical" && (
            activeFloorplan ? (
              <div data-demo-target="mep-panel">
                <ElectricalPanel
                  fp={activeFloorplan}
                  design={activeLevelDesign ?? demoDesign ?? design}
                  lang={lang}
                  catalog={catalog}
                  locked={locked}
                  initialTab={mepTab}
                  onOpenUtilities={openUtilities}
                  onSave={(electric) => {
                    const nextCeilingH = typeof electric.ceilingH === "number" ? electric.ceilingH : undefined;
                    if (nextCeilingH !== undefined && design.ceilingWall && design.ceilingWall.ceilingHeightM !== nextCeilingH) {
                      return patch({ electric, ceilingWall: { ...design.ceilingWall, ceilingHeightM: nextCeilingH } });
                    }
                    return patch({ electric });
                  }}
                  hideRenoQuote
                  visibleSystems={mepVisibleSystems}
                  onChangeVisibleSystems={setMepVisibleSystems}
                  highlightedCircuitId={highlightedCircuitId}
                  onHighlightCircuit={setHighlightedCircuitId}
                  highlightedRunId={highlightedRunId}
                  onHighlightRun={setHighlightedRunId}
                  xrayActive={xray}
                  onToggleXray={setXray}
                  mepRegionOverride={mepRegionOverride}
                  onChangeMepRegion={handleChangeMepRegion}
                  routingModeOverride={routingModeOverride}
                  onChangeRoutingMode={(mode) => {
                    if (isGuest) {
                      gateGuest("切换水电走线工艺");
                      return;
                    }
                    setRoutingModeOverride(mode);
                  }}
                  showWifiHeatmap={showWifiHeatmap}
                  onToggleWifiHeatmap={setShowWifiHeatmap}
                  wifiTopologyOverride={wifiTopologyOverride}
                  onChangeWifiTopology={(topo) => {
                    if (isGuest) {
                      gateGuest("切换全屋组网方案");
                      return;
                    }
                    setWifiTopologyOverride(topo);
                  }}
                  showHvacOverlay={showHvacOverlay}
                  onToggleHvacOverlay={setShowHvacOverlay}
                  electricPreviewPatch={electricPreviewPatch}
                  onPreviewElectric={setElectricPreviewPatch}
                  onFocusPoint={(pt) => focusCamera(pt)}
                  focusEditPointId={focusEditMepPointId}
                  onClearFocusEditPoint={() => setFocusEditMepPointId(null)}
                />
              </div>
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {homeSub === "elevations" && ( // Item #170: Per-Room 4-Way Wall Elevations (A/B/C/D)
            activeFloorplan ? (
              <RoomElevationPanel
                fp={activeFloorplan}
                placements={activeLevelPlacements}
                catalog={effectiveCatalog}
                finishes={demoDesign?.finishes ?? design.finishes}
                surfaceFinishes={effectiveSurfaceFinishes}
                ceilingWall={effectiveCeilingWall}
                cabinets={effectiveCabinets}
                openings={design.openings}
                electricSettings={design.electric}
                utilityPoints={design.utilityPoints}
                elecPlan={mepPlans?.electrical}
                plumbPlan={mepPlans?.plumbing}
                market={design.market}
                ceilingH={syncedCeilingH}
                lang={lang}
                units={units}
                onFocusWallCamera={handleFocusWallCamera}
              />
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {homeSub === "delivery" && (
            <div className="wb-drawer-section">
              <div className="soft-card">
                <div className="row-between">
                  <h3 className="serif">{homeTitle}</h3>
                  <button type="button" className="btn-pill ghost small" disabled={locked} onClick={() => void renameHome()}>{t("renameHome")}</button>
                </div>
                <label className="field">
                  <span>{t("shipTo")}</span>
                  <select value={design.market} disabled={locked} onChange={(e) => patch({ market: e.target.value })}>
                    {markets.map((m) => <option key={m.code} value={m.code}>{m.name[lang]} · {m.currency}</option>)}
                  </select>
                </label>
              </div>
              <AccessCard design={design} t={t} units={units} locked={locked} onChange={(access) => patch({ access })} />
              <div className="zsp-drawer-card" data-testid="delivery-zhihu-share-cta">
                <div className="zsp-drawer-card-top">
                  <span className="zsp-zhihu-badge">知乎双向闭环</span>
                  <span className="zsp-drawer-free">
                    {lang === "en" ? "No Login Needed" : lang === "ja" ? "ログイン不要" : "免登录直出"}
                  </span>
                </div>
                <div className="zsp-drawer-card-title">
                  {lang === "en"
                    ? "Zhihu Renovation Review Post & Share Poster"
                    : lang === "ja"
                      ? "知乎リフォーム実録＆シェアポスター"
                      : lang === "zh-Hant"
                        ? "知乎曬家復盤帖 & 高清對比分享圖"
                        : "知乎晒家复盘帖 & 高清对比分享图"}
                </div>
                <p className="zsp-drawer-card-desc">
                  {lang === "en"
                    ? "Export real 3D takeoff, 4-stage budget & Foshan direct savings into a Zhihu Article/Pin + PNG card."
                    : lang === "ja"
                      ? "3D 積算・4段階予算・設備検証をそのまま知乎投稿文＋高画質PNGカードに変換。"
                      : lang === "zh-Hant"
                        ? "把真實 3D 算量、四階段總賬與水電避坑核驗，一鍵轉為知乎長文/想法 + 曬家分享圖。"
                        : "把真实 3D 算量、四阶段总账与水电避坑核验，一键转为知乎长文/想法 + 晒家分享图。"}
                </p>
                <button
                  type="button"
                  className="zsp-drawer-cta-btn"
                  data-testid="delivery-zhihu-share-btn"
                  onClick={openZhihuShareModal}
                >
                  {lang === "en"
                    ? "✨ Generate Zhihu Review & PNG"
                    : lang === "ja"
                      ? "✨ 知乎レビュー・PNGを生成"
                      : lang === "zh-Hant"
                        ? "✨ 一鍵生成知乎避坑復盤帖"
                        : "✨ 一键生成知乎避坑复盘帖"}
                </button>
              </div>
              <div className="soft-card"><HomeVr key={currentHome.id} designId={currentHome.id} t={t} locked={locked} /></div>
            </div>
          )}
        </div>
      );
    }

    if (tool === "fengshui") {
      return fengshuiReport ? (
        <FengshuiPanel
          report={fengshuiReport}
          lang={lang}
          activeFindingId={activeFengshuiFindingId}
          onSelectFinding={handleSelectFengshuiFinding}
          showOverlay={showFengshuiOverlay}
          onToggleOverlay={handleToggleFengshuiOverlay}
          onApplyRemedy={(id) => void handleApplyFengshuiRemedy(id)}
          applyingId={fsApplyingId}
          locked={locked}
          onAskAi={askAiFengshui}
          onBlockedAction={(label) => promptWriteBlocked(label, "fengshui")}
        />
      ) : (
        <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
      );
    }

    if (tool === "pet") {
      return petAuditReport ? (
        <PetHomePanel
          lang={lang}
          settings={effectivePetSettings}
          report={petAuditReport}
          elecPoints={elecPlan?.points ?? []}
          xrayActive={xray}
          showBeacons={showPetBeacons}
          activeCheckId={activePetAuditId}
          previewOnly={readOnly}
          busy={petBusy || busyLocked}
          onUpdateSettings={(p, o) => void handleUpdatePetSettings(p, o)}
          onApplyLayout={() => void handleApplyPetLayout()}
          onToggleXray={(v) => setXray(v)}
          onToggleBeacons={(v) => setShowPetBeacons(v)}
          onSelectCheck={handleSelectPetAuditCheck}
          onSelectSocket={handleSelectPetSocket}
          onOpenMepHandover={() => openTool("home", { homeSub: "electrical" })}
          onSaveOrAuth={
            isGuest
              ? () => gateGuest("保存 3D 宠物友好方案与专属水电点位", undefined, "pet_home")
              : isDemoReadOnly
                ? () => void cloneThisDemo()
                : undefined
          }
          onAskAi={askAiPetHome}
        />
      ) : (
        <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
      );
    }

    if (tool === "kids") {
      return kidsSafetyReport && kidsCandidateRooms.length > 0 ? (
        <KidsRoomPanel
          lang={lang}
          rooms={kidsCandidateRooms}
          allRooms={(activeFloorplan ?? readyPlan)?.rooms ?? kidsCandidateRooms}
          settings={effectiveKidsSettings}
          effectiveStyle={effectiveKidsStyle}
          palette={effectiveKidsPalette}
          safetyReport={kidsSafetyReport}
          factorySummary={kidsFactorySummary}
          activeSafetyId={activeKidsSafetyId}
          previewOnly={readOnly}
          busy={kidsBusy || busyLocked}
          currency={cur}
          subTab={kidsSubTab}
          onSubTabChange={handleKidsSubTabChange}
          wholeHomeSafetyState={effectiveWholeSafetyState}
          wholeHomeSafetyReport={wholeHomeSafetyReport}
          activeWholeSafetyId={activeWholeSafetyId}
          showWholeSafetyBeacons={showWholeSafetyBeacons}
          onToggleWholeSafetyBeacons={setShowWholeSafetyBeacons}
          onSelectWholeSafetyCheck={handleSelectWholeSafetyCheck}
          onToggleEcoMaterial={handleToggleEcoMaterial}
          onToggleWholeSafetyAck={handleToggleWholeSafetyAck}
          airSummary={airQualitySummary}
          usingDemoAirSample={usingDemoAirSample}
          showAirOverlay={showAirOverlay}
          activeAirRoomId={activeAirRoomId}
          onToggleAirOverlay={setShowAirOverlay}
          onSelectAirRoom={handleSelectAirRoom}
          onAddAirRecord={handleAddAirRecord}
          onDeleteAirRecord={handleDeleteAirRecord}
          onSelectRoom={(roomId) => {
            void applyKidsRoomChange({ roomId }, { evolve: effectiveKidsSettings.enabled, focusRoom: true });
          }}
          onEnable={() => {
            void applyKidsRoomChange({ enabled: true }, { evolve: true, focusRoom: true });
          }}
          onSelectStage={(stage: KidsStage) => {
            void applyKidsRoomChange({ enabled: true, stage }, { evolve: true, focusRoom: true });
          }}
          onSelectStyle={(styleOverride: KidsStyleKey | "inherit") => {
            void applyKidsRoomChange({ enabled: true, styleOverride }, { evolve: !effectiveKidsSettings.enabled, focusRoom: false });
          }}
          onSelectTheme={(kidsTheme: KidsThemeId) => {
            void applyKidsRoomChange({ enabled: true, kidsTheme }, { evolve: !effectiveKidsSettings.enabled, focusRoom: false });
          }}
          onSelectSafetyCheck={handleSelectKidsSafetyCheck}
          onCloneDemo={
            isGuest
              ? () => gateGuest("定制并保存成长型儿童房方案", undefined, "kids_room")
              : isDemoReadOnly
                ? () => void cloneThisDemo()
                : undefined
          }
          onAskAi={askAiKidsRoom}
          onBlockedAction={(label) => promptWriteBlocked(label, "kids_room")}
        />
      ) : (
        <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
      );
    }

    if (tool === "construction") {
      return (
        <ConstructionCommandPanel
          key={`${design.id}-${constructionInitialTab}`}
          design={demoDesign ?? design}
          fp={activeFloorplan ?? readyPlan ?? null}
          lang={lang}
          homeName={home?.name}
          readOnly={readOnly}
          isDemoReadOnly={isDemoReadOnly}
          isGuest={isGuest}
          activeStageId={activeConstruction3D?.stageId ?? null}
          activeHouseStage={houseStage}
          budgetLeadDays={b.leadDays}
          initialTab={constructionInitialTab}
          onSelectHouseStage={handleSelectHouseStageFromPanel}
          onFocus3DStage={handleConstruction3DLink}
          onSaveConstruction={(construction) => patch({ construction })}
          onPhotoStateUpdated={(updatedDesign) => {
            setSt((prev) => (prev ? { ...prev, design: updatedDesign } : prev));
          }}
          onBlockedWrite={promptWriteBlocked}
          onNotify={(msg, tone) => flashKanshan(msg, tone === "warn" ? "warn" : "ok")}
        />
      );
    }

    if (tool === "style") {
      return (
        <div className="wb-drawer-stack">
          <SegmentedTabs
            value={styleSub}
            onChange={setStyleSub}
            ariaLabel={t("railStyle")}
            compact
            columns={2}
            items={[
              { id: "themes", label: t("styleTabThemes") },
              {
                id: "brush",
                label: lang === "en" ? "Material Brush" : "单面材质刷",
                testId: "style-tab-brush",
              },
              { id: "finishes", label: t("styleTabFinishes") },
              { id: "furniture", label: t("styleTabFurniture"), badge: looseItemCount },
            ]}
          />
          {styleSub === "brush" && (
            readyPlan ? (
              <MaterialBrushPanel
                fp={activeFloorplan ?? readyPlan}
                lang={lang}
                ceilingH={syncedCeilingH}
                surfaceFinishes={effectiveSurfaceFinishes}
                brushMode={brushMode}
                activeMaterialId={activeBrushMaterialId}
                canUndo={brushUndoStack.length > 0}
                readOnly={readOnly || locked}
                onSelectMaterial={setActiveBrushMaterialId}
                onChangeBrushMode={(mode) => {
                  setBrushMode(mode);
                  if (mode) {
                    setMeasureActive(false);
                    setSelection(null);
                  }
                }}
                onBrushWall={handleBrushWall}
                onBrushAllRoomWalls={handleBrushRoomAllWalls}
                onBrushFloor={handleBrushFloor}
                onUndo={handleUndoBrush}
                onResetAll={handleResetSurfaceFinishes}
              />
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {styleSub === "themes" && (
            readyPlan ? (
              <div data-demo-target="theme-panel">
                <ThemeSandboxPanel
                  fp={readyPlan}
                  design={demoDesign ?? design}
                  lang={lang}
                  locked={locked}
                  onBlockedAction={(label) => promptWriteBlocked(label, "style_swap")}
                  onApply={async (nextDesign, summaryText) => {
                    const ok = await patch({
                      restore: { placements: nextDesign.placements, finishes: nextDesign.finishes },
                      finishes: nextDesign.finishes,
                      tiling: nextDesign.tiling,
                      ...(nextDesign.cabinets ? { cabinets: nextDesign.cabinets } : {}),
                      ...(nextDesign.ceilingWall ? { ceilingWall: nextDesign.ceilingWall } : {}),
                      ...(nextDesign.lighting ? { lighting: nextDesign.lighting } : {}),
                      ...(nextDesign.themeMeta ? { themeMeta: nextDesign.themeMeta } : {}),
                    });
                    if (ok) {
                      if (houseStage !== "furnish") setHouseStage("furnish");
                      flashKanshan(summaryText, "ok");
                    }
                    return ok;
                  }}
                />
              </div>
            ) : <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          )}
          {styleSub === "finishes" && readyPlan && (
            <div className="wb-drawer-section">
              <div className="soft-card">
                <PanelHeader title={t("styleTabFinishes")} lang={lang} />
                <FinishControls initial={design.finishes} lang={lang} disabled={locked} onSave={(finishes) => void patch({ finishes })} />
                {/* Stage 9: Custom showroom texture & GLB upload entry */}
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn-pill ghost small"
                    disabled={locked}
                    onClick={() => setAssetModal({ open: true, tab: "texture" })}
                  >
                    <Icon name="upload" size={14} /> {t("uploadAssets")}
                  </button>
                </div>
              </div>
              <div className="soft-card">
                <PanelHeader title={t("renders")} lang={lang} />
                <div className="render-strip" aria-label={t("renders")}>
                  {renders.map((r) => (
                    <a key={r.id} href={`/api/renders/${r.id}/image`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/renders/${r.id}/image`} alt={readyPlan.rooms.find((x) => x.id === r.roomId)?.name[lang] ?? t("renders")} />
                    </a>
                  ))}
                  <button type="button" className="render-add" disabled={!isGuest && locked} onClick={() => switchViewport("photo")}>{t("newRender")}</button>
                  {design.estateId && (
                    <button type="button" className="render-add" disabled={locked} onClick={() => void patch({ gallery: !design.gallery })}>
                      {design.gallery ? t("galleryShared") : t("galleryShare")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
          {styleSub === "furniture" && (
            <div className="wb-drawer-section">
              {design.placements.length > 0 && !pending && (
                <ComparePlans
                  designId={design.id}
                  version={variantsVersion}
                  rooms={scoped}
                  roomNames={scoped.map(roomName)}
                  t={t}
                  lang={lang}
                  currency={b.currency}
                  locked={busyLocked}
                  guestLocked={isGuest && !demo.active}
                  demoLocked={!isGuest && isDemoReadOnly && !demo.active}
                  onBlockedAction={promptWriteBlocked}
                  onApply={(s) => { setSt(s); void refreshHome(); }}
                />
              )}
              {furnitureListCard}
            </div>
          )}
        </div>
      );
    }

    if (tool === "decor") {
      return (
        <div className="wb-drawer-stack" data-demo-target="hardfinish-panel">
          <SegmentedTabs
            value={decorSub}
            onChange={setDecorSub}
            ariaLabel={t("railDecor")}
            compact
            items={[
              { id: "tiling", label: t("railDecorTiling"), testId: "decor-tab-tiling" },
              { id: "ceiling_wall", label: t("railDecorCeiling"), testId: "decor-tab-ceiling" },
              { id: "openings", label: t("railDecorOpenings"), testId: "decor-tab-openings" },
            ]}
          />
          {!readyPlan || !activeFloorplan ? (
            <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
          ) : decorSub === "tiling" ? (
            <TilingPanel fp={activeFloorplan} design={activeLevelDesign ?? demoDesign ?? design} lang={lang} catalog={effectiveCatalog} locked={locked} focusRoomId={focusRoomId} onSave={(tiling) => patch({ tiling })} onPreview={locked ? undefined : setPreviewTiling} />
          ) : decorSub === "ceiling_wall" ? (
            <CeilingWallPanel fp={activeFloorplan} design={activeLevelDesign ?? demoDesign ?? design} lang={lang} catalog={effectiveCatalog} locked={locked} focusRoomId={focusRoomId} focusSubTab={focusCwSubTab} isCeilingLookUpActive={viewport === "walk"} onToggleCeilingLookUp={handleCeilingLookUp} onFocusRoom={(rid) => focusRoomCamera(rid)} onSave={(ceilingWall) => patch({ ceilingWall, ...(typeof ceilingWall.ceilingHeightM === "number" ? { electric: { ceilingH: ceilingWall.ceilingHeightM } } : {}) })} onPreview={locked ? undefined : setPreviewCeilingWall} />
          ) : (
            <OpeningsLevelsPanel
              fp={readyPlan}
              design={effectiveLevels ? { ...design, levels: effectiveLevels } : design}
              lang={lang}
              locked={locked}
              onSaveOpenings={(openings) => patch({ openings })}
              onSaveLevels={(levels) => patch({ levels })}
              onFocusWallCamera={handleFocusWallCamera}
            />
          )}
        </div>
      );
    }

    if (tool === "cabinets") {
      return activeFloorplan ? (
        <div data-demo-target="cabinet-panel">
          <CabinetStudio
            key={`${design.id}-L${activeLevelIndex}`}
            fp={activeFloorplan}
            design={activeLevelDesign ?? demoDesign ?? design}
            lang={lang}
            locked={locked}
            onSave={(cabinets) => patch({ cabinets: isMultiLevel ? mergeActiveLevelCabinets(cabinets) : cabinets })}
            onPreview={locked ? undefined : (cabinets) => setPreviewCabinets(isMultiLevel ? mergeActiveLevelCabinets(cabinets) : cabinets)}
            doorsOpen={effectiveCabinetDoorsOpen}
            mepPoints={cabinetMepPoints}
            onFocusCabinet={focusCabinetCamera}
            onFocusPoint3D={(pt) => focusCamera(pt)}
            onToggleDoorsOpen={(open) => {
              if (isGuest) {
                gateGuest("互动展开定制柜门");
                return;
              }
              if (locked) return;
              setCabinetDoorsOpen(open);
            }}
          />
        </div>
      ) : (
        <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
      );
    }

    if (tool === "lighting") {
      return activeFloorplan ? (
        <div data-demo-target="lighting-panel">
          <LightingPanel
            fp={activeFloorplan}
            design={activeLevelDesign ?? demoDesign ?? design}
            catalog={catalog}
            lang={lang}
            locked={locked}
            onSave={(lighting) => patch({ lighting })}
            onOpenNorth={() => openTool("home", { homeSub: "walls" })}
            onPreview={locked ? undefined : setPreviewLighting}
            externalLighting={previewLighting}
            selectedLightId={selectedLightId}
            onSelectLight={setSelectedLightId}
            freePlaceActive={freeLightPlaceActive}
            onToggleFreePlace={(next) => {
              setFreeLightPlaceActive(next);
              if (next) {
                setMeasureActive(false);
                setBrushMode(null);
              }
            }}
            activePlaceKind={activeLightPlaceKind}
            onActivePlaceKindChange={setActiveLightPlaceKind}
          />
        </div>
      ) : (
        <div className="soft-card"><p className="muted small">{t("awaitingStage")}</p></div>
      );
    }

    // tool === "budget": Unified Whole-Home Budget Ledger + Checks/Audit + Order + Tools
    const cn = isCn(design.market);
    const marketNotes = getMarketNotes(design.market);
    const fbCount = Object.values(design.feedback ?? {}).reduce((s, f) => s + f.up + f.down + f.comments.length, 0);
    const orderBadge = design.quotes?.length ?? 0;
    const flow = market
      ? {
          st: currentSt,
          market,
          lang,
          t,
          locked,
          onState: (s: State) => { setSt(s); void refreshHome(); },
          patch: (body: Record<string, unknown>) => patch(body as DesignPatch),
        }
      : null;

    return (
      <div className="wb-drawer-stack inspector" aria-label={t("workspaceDetails")}>
        {/* Unified Whole-Home Budget Dark Card */}
        <div className="dark-card budget-card">
          <div className="row-between">
            <span className="on-dark-muted small">{wholeHomeCost ? t("wholeHomeTotal") : t(cn ? "landedTotalCn" : "landedTotal")}</span>
            {(b.lines.length > 0 || issueCount > 0) && (
              <button type="button" className={`chip ${check.tone} chip-clickable`} onClick={() => selectTab("check")}>
                {check.text}
              </button>
            )}
          </div>
          <div className="big-money on-dark">
            <small>{cur.code}</small>
            <b>{Math.round(displayTotalLocal).toLocaleString("en")}</b>
          </div>

          {wholeHomeCost && wholeSegs.length > 0 && (
            <>
              <div className="seg-bar" aria-hidden="true">
                {wholeSegs.map((w, i) => w > 0 && <i key={i} style={{ width: `${w}%`, background: WHOLE_HOME_COLORS[i] }} />)}
              </div>
              <div className="wb-ledger-buckets">
                <div className="wb-ledger-row">
                  <span><i style={{ background: WHOLE_HOME_COLORS[3] }} />{t(cn ? "bucketFurnitureCn" : "bucketFurniture")} · {count(looseItemCount, t("itemsN"), lang)}</span>
                  <b>{fmtLocalVal(wholeHomeCost.furnitureLocal)}</b>
                </div>
                <div className="wb-ledger-row">
                  <span><i style={{ background: WHOLE_HOME_COLORS[2] }} />{t("bucketCabinets")} · {count(cabinetCount, t("cabinetsN"), lang)}</span>
                  <b>{fmtLocalVal(wholeHomeCost.cabinetsLocal)}</b>
                </div>
                <div className="wb-ledger-row">
                  <span><i style={{ background: WHOLE_HOME_COLORS[1] }} />{t("bucketTiling")}</span>
                  <b>{fmtLocalVal(wholeHomeCost.tilingLocal)}</b>
                </div>
                <div className="wb-ledger-row">
                  <span><i style={{ background: WHOLE_HOME_COLORS[0] }} />{t("bucketHardDecor")}</span>
                  <b>{fmtLocalVal(wholeHomeCost.hardDecorLocal)}</b>
                </div>
                <div className="wb-ledger-row" data-testid="budget-bucket-mep">
                  <span><i style={{ background: WHOLE_HOME_COLORS[4] }} />{t("bucketMep")}</span>
                  <b>{fmtLocalVal(wholeHomeCost.mepLocal)}</b>
                </div>
              </div>
              <button
                type="button"
                className="cc-budget-bridge-btn"
                data-testid="budget-open-construction-ledger"
                onClick={() => {
                  setConstructionInitialTab("ledger");
                  openTool("construction");
                }}
              >
                <span>
                  {lang === "en"
                    ? "Full Landing Ledger (+Windows / Demo / Appliances / Actuals)"
                    : "查看全屋落地总账（含封窗/拆改/辅材/家电 + 实支增项预警）"}
                </span>
                <span>→</span>
              </button>
            </>
          )}

          {b.totalLocal > 0 && (
            <details className="wb-crossborder-details">
              <summary>
                <span>{t(cn ? "crossBorderDetailCn" : "crossBorderDetail")}</span>
                <b>{fmtLocalVal(b.totalLocal)}</b>
              </summary>
              {market && <BudgetExtras b={b} market={market} lang={lang} t={t} />}
              <div className="budget-lines">
                {budgetRows.map((row) => {
                  const rowTitle =
                    row.key === "goods" && looseItemCount === 0 && cabinetCount > 0
                      ? t("cabinetGoodsOnly")
                      : row.key === "goods" && looseItemCount > 0 && cabinetCount > 0
                      ? t("furnAndCabGoods")
                      : cn && row.key === "freight"
                      ? t("freightCn")
                      : cn && row.key === "inland"
                      ? t("inlandCn")
                      : cn && row.key === "duty"
                      ? t("dutyCn")
                      : cn && row.key === "lead"
                      ? t("leadCn")
                      : t(row.key);
                  return (
                    <details key={row.key}>
                      <summary>
                        <span>
                          {cn ? rowTitle : gloss(rowTitle, lang, glossSeen)}
                          {row.key === "freight" && (
                            <> · {fmtVolume(b.cbm, units)} · {cn ? freightLabel(b, t, design.market) : gloss(freightLabel(b, t), lang, glossSeen)}</>
                          )}
                        </span>
                        <b>{row.cny !== undefined ? fmt(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                      </summary>
                      <p>{cn ? row.how : gloss(row.how, lang, glossSeen)}</p>
                    </details>
                  );
                })}
              </div>
            </details>
          )}
          <p className="on-dark-muted tiny" style={{ margin: 0 }}>{t("howCalc")}</p>
          {marketNotes && (
            <div
              data-testid="market-benchmark-note"
              style={{
                marginTop: "6px",
                paddingTop: "6px",
                borderTop: "1px solid rgba(255, 255, 255, 0.12)",
                display: "flex",
                flexDirection: "column",
                gap: "3px",
              }}
            >
              <span className="on-dark-muted tiny" style={{ lineHeight: 1.35 }}>
                • {marketNotes.tariffNote[lang]}
              </span>
              <span className="on-dark-muted tiny" style={{ lineHeight: 1.35 }}>
                • {marketNotes.benchmarkNote[lang]}
              </span>
            </div>
          )}
        </div>

        {/* Item #195 Entry A: Bidirectional Zhihu Ecosystem Loop CTA Card (Zero login wall — works in guest demo & logged-in studio) */}
        {readyPlan && (
          <div className="zsp-drawer-card" data-testid="budget-zhihu-share-cta">
            <div className="zsp-drawer-card-top">
              <span className="zsp-zhihu-badge">
                {lang === "en"
                  ? "Zhihu Ecosystem Loop"
                  : lang === "ja"
                    ? "知乎双方向ループ"
                    : lang === "zh-Hant"
                      ? "知乎生態雙向閉環"
                      : "知乎生态双向闭环"}
              </span>
              <span className="zsp-drawer-free">
                {lang === "en"
                  ? "Free · Instant PNG"
                  : lang === "ja"
                    ? "無料・PNG付"
                    : lang === "zh-Hant"
                      ? "免登入 · 含曬家圖"
                      : "免登录 · 含晒家图"}
              </span>
            </div>
            <div className="zsp-drawer-card-title">
              {lang === "en"
                ? "Turn This 3D Plan into a Zhihu Review Post"
                : lang === "ja"
                  ? "この 3D プランを知乎実録＆シェアカード化"
                  : lang === "zh-Hant"
                    ? "一鍵生成知乎避坑復盤帖（反哺知乎社區）"
                    : "一键生成知乎避坑复盘帖（反哺知乎社区）"}
            </div>
            <p className="zsp-drawer-card-desc">
              {lang === "en"
                ? "Real 4-stage budget, MEP/cabinet checks & Foshan savings → Zhihu Article / Pin + 3D PNG poster."
                : lang === "ja"
                  ? "4段階予算・水電/収納検証・仏山直採の節約額を、そのまま知乎長文/ピン＋3Dシェア画像に。"
                  : lang === "zh-Hant"
                    ? "知乎避坑入庫 → 3D 算量核驗 → 一鍵生成長文/想法草稿與 3D 曬家對比圖。"
                    : "知乎避坑入库 → 3D 算量核验 → 一键生成长文/想法草稿与 3D 晒家对比图。"}
            </p>
            <button
              type="button"
              className="zsp-drawer-cta-btn"
              data-testid="budget-zhihu-share-btn"
              onClick={openZhihuShareModal}
            >
              {lang === "en"
                ? "✨ Generate Zhihu Review & Share Card"
                : lang === "ja"
                  ? "✨ 知乎レビュー・シェア図を生成"
                  : lang === "zh-Hant"
                    ? "✨ 一鍵生成知乎避坑復盤帖"
                    : "✨ 一键生成知乎避坑复盘帖"}
            </button>
          </div>
        )}

        <SegmentedTabs
          value={tab}
          onChange={selectTab}
          ariaLabel={t("workspaceDetails")}
          className="inspector-tabs"
          compact
          items={[
            { id: "plan", label: t("tabPlan"), badge: looseItemCount },
            { id: "check", label: t("auditTabLabel"), badge: issueCount, badgeTone: issueCount > 0 ? "risk" : "ok" },
            { id: "order", label: t("tabOrder"), badge: orderBadge },
            { id: "tools", label: t("tabTools"), badge: fbCount },
          ]}
        />

        {visitedTabs.has("plan") && (
          <div className="inspector-panel" data-tab="plan" hidden={tab !== "plan"}>
            {design.placements.length > 0 && !pending && (
              <ComparePlans
                designId={design.id}
                version={variantsVersion}
                rooms={scoped}
                roomNames={scoped.map(roomName)}
                t={t}
                lang={lang}
                currency={b.currency}
                locked={busyLocked}
                guestLocked={isGuest && !demo.active}
                demoLocked={!isGuest && isDemoReadOnly && !demo.active}
                onBlockedAction={promptWriteBlocked}
                onApply={(s) => { setSt(s); void refreshHome(); }}
              />
            )}
            {furnitureListCard}
            <GlossaryCard lang={lang} title={t("glossary")} hint={t("glossaryHint")} />
          </div>
        )}

        {visitedTabs.has("check") && (
          <div className="inspector-panel" data-tab="check" hidden={tab !== "check"}>
            <div className="soft-card" data-demo-target="trust-ai-panel">
              <h3 className="serif">{t("compliance2")}</h3>
              {currentSt.compliance.length === 0 ? (
                <p className="muted small">{t("noChecksYet")}</p>
              ) : (
                <ul className="checks">
                  {currentSt.compliance.map((c, i) => {
                    const fix = fixes[issueKey(c)];
                    const linkedPlacement = c.uid ? scenePlacements.find((p) => p.uid === c.uid) : undefined;
                    const linkedItem = linkedPlacement ? effectiveCatalog.get(linkedPlacement.itemId) : undefined;
                    const focusCompliance = linkedPlacement
                      ? () => {
                          setHl(linkedPlacement.uid);
                          const eff = linkedItem ? getEffectivePlacementSize(linkedPlacement, linkedItem) : null;
                          focusCamera({
                            x: linkedPlacement.x,
                            y: Math.max(0.65, (eff?.h ?? 0.9) * 0.6),
                            z: linkedPlacement.z,
                            distance: 4.6,
                            label: linkedItem?.name[lang] ?? t(KIND_LABEL[c.kind]),
                            color: c.level === "risk" ? "#DC2626" : "#D97706",
                            radius: 0.45,
                          });
                        }
                      : undefined;
                    return (
                      <li
                        key={i}
                        className={`${c.level}${focusCompliance ? " is-focusable" : ""}`}
                        onMouseEnter={() => setHl(c.uid)}
                        onMouseLeave={() => setHl(null)}
                        onClick={focusCompliance}
                      >
                        <span className="check-tag">{c.level === "risk" ? "RISK" : c.level === "warn" ? "CHECK" : t("tagNote")} · {t(KIND_LABEL[c.kind])}</span>
                        <span>{gloss(c.message[lang], lang, glossSeen)}</span>
                        {fix && (
                          <button type="button" className="fix-btn" disabled={locked} onClick={(e) => { e.stopPropagation(); void applyFix(fix.uid, fix.toItemId); }} title={fix.reason[lang]}>
                            ✨ {t("applyFix")} {fix.toName[lang]} ({fix.deltaLocal >= 0 ? "+" : ""}{money(fix.currency, fix.deltaLocal)})
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {!pending && currentSt.compliance.length > 0 && (
                <ZhihuSignals designId={design.id} issues={currentSt.compliance} lang={lang} labels={Object.fromEntries(Object.entries(KIND_LABEL).map(([k, v]) => [k, t(v)]))} demoMode={demo.active} />
              )}
              {readyPlan && (
                <button
                  type="button"
                  className="zsp-inline-loop-btn"
                  data-testid="check-tab-zhihu-share-btn"
                  onClick={openZhihuShareModal}
                >
                  <span>
                    {lang === "en"
                      ? "✨ Share Verified Pitfalls & 3D Card Back to Zhihu"
                      : lang === "ja"
                        ? "✨ 検証済みリスク＆3Dカードを知乎へ投稿"
                        : lang === "zh-Hant"
                          ? "✨ 把以上避坑實測一鍵生成知乎復盤帖 + 曬家圖"
                          : "✨ 把以上避坑实测一键生成知乎复盘帖 + 晒家图"}
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              )}
            </div>

            {/* P1-2: Reverse-UGC Loop — surface matched Zhihu questions so homeowners can share verified data back */}
            <ZhihuReverseUgcCard
              designId={design.id}
              marketCode={design.market}
              lang={lang}
              demoMode={demo.active}
              totalLabel={displayTotalLocal > 0 ? fmtLocalVal(displayTotalLocal) : undefined}
              itemCount={design.placements.length}
              cabinetCount={design.cabinets?.items?.length ?? 0}
              savingPct={currentSt.budget.savingPct}
              complianceTakeaways={currentSt.compliance.slice(0, 3).map((c) => c.message[lang])}
              onNotify={showToast}
            />

            {/* Unified Renovation Quote & Contract Risk Audit Card (promoted from buried Electrical panel!) */}
            {readyPlan && elecPlan && (
              <RenoQuoteCard design={design} plan={elecPlan} fp={readyPlan} lang={lang} locked={locked} mepBom={auditMepBom} />
            )}

            {design.notes.length > 0 && (
              <div className="green-card">
                <span className="eyebrow">{t("zhihu")}</span>
                {[...debates.values()].map((g, gi) => (
                  <div key={`deb-${gi}`} className="zh-debate">
                    <b className="small">{t("zhihuDebate")} · {g.decision}</b>
                    <div className="zh-debate-grid">
                      {[...g.pro, ...g.con].map((n, ni) => (
                        <a key={ni} className={`zh-note zh-side ${n.stance}`} href={n.url} target="_blank" rel="noreferrer">
                          <span className={`chip ${n.stance === "pro" ? "ok" : "warn"}`}>{t(n.stance === "pro" ? "stancePro" : "stanceCon")}</span>
                          <blockquote>「{n.quote}」</blockquote>
                          <QuoteGloss text={n.quote} lang={lang} />
                          <span className="zh-meta">
                            @{n.author}
                            {n.badge && <em className="zh-badge">{n.badge}</em>}
                            {typeof n.votes === "number" && n.votes > 0 && <> · {n.votes} {t("zhihuVotes")}</>}
                            {" "}· ✓ {t("verified")} ↗
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                ))}
                {plainNotes.map((n, i) => (
                  <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                    <blockquote>「{n.quote}」</blockquote>
                    <QuoteGloss text={n.quote} lang={lang} />
                    <span className="zh-meta">
                      @{n.author}
                      {n.badge && <em className="zh-badge">{n.badge}</em>}
                      {typeof n.votes === "number" && n.votes > 0 && <> · {n.votes} {t("zhihuVotes")}</>}
                      {" "}· ✓ {t("verified")} ↗
                    </span>
                  </a>
                ))}
              </div>
            )}

            <HouseholdCard
              key={design.homeId}
              value={design.household}
              t={t}
              lang={lang}
              locked={locked}
              onSave={(household) => patch({ household })}
              rooms={readyPlan?.rooms.filter((r) => r.kind === "bedroom" || r.kind === "other" || r.kind === "living").map((r) => ({ id: r.id, name: r.name[lang] }))}
            />
            <AdvisoryCard lang={lang} t={t} market={design.market} />
          </div>
        )}

        {visitedTabs.has("order") && (
          <div className="inspector-panel" data-tab="order" hidden={tab !== "order"}>
            <div data-demo-target="factory-sync-panel">
              <FactoryFulfillmentCard designId={design.id} lang={lang} variant="drawer" market={design.market} />
            </div>
            <ZhihuReverseUgcCard
              designId={design.id}
              marketCode={design.market}
              lang={lang}
              demoMode={demo.active}
              totalLabel={displayTotalLocal > 0 ? fmtLocalVal(displayTotalLocal) : undefined}
              itemCount={design.placements.length}
              cabinetCount={design.cabinets?.items?.length ?? 0}
              savingPct={currentSt.budget.savingPct}
              complianceTakeaways={currentSt.compliance.slice(0, 3).map((c) => c.message[lang])}
              onNotify={showToast}
              compact
            />
            {design.placements.length > 0 && flow && market ? (
              <>
                <TimelineCard {...flow} />
                {!cn && <FreightQuoteCard {...flow} />}
                <PoolCard {...flow} />
                {design.estateId && <GroupOrderCard designId={design.id} estateId={design.estateId} market={market} lang={lang} locked={locked} />}
                <QuotesCard {...flow} />
              </>
            ) : (
              <div className="soft-card"><p className="muted small">{t(cn ? "orderTabEmptyCn" : "orderTabEmpty")}</p></div>
            )}
          </div>
        )}

        {visitedTabs.has("tools") && (
          <div className="inspector-panel" data-tab="tools" hidden={tab !== "tools"}>
            {readyPlan && market && !pending && <SetMatchCard st={currentSt} market={market} lang={lang} t={t} locked={locked} onState={(s) => { setSt(s); void refreshHome(); }} patch={(body) => patch(body as DesignPatch)} />}
            {readyPlan && market && !pending && <SimilarCard st={currentSt} market={market} lang={lang} t={t} locked={locked} onState={(s) => { setSt(s); void refreshHome(); }} patch={(body) => patch(body as DesignPatch)} />}
            {design.feedback && Object.values(design.feedback).some((f) => f.up + f.down > 0 || f.comments.length > 0) && (
              <div className="soft-card">
                <h3 className="serif">{t("familyFeedback")}</h3>
                <p className="muted tiny">{t("feedbackHint")}</p>
                {Object.entries(design.feedback).map(([itemId, fb]) => {
                  const it = catalog.get(itemId);
                  if (!it || (fb.up + fb.down === 0 && !fb.comments.length)) return null;
                  return (
                    <div key={itemId} className="fb-row">
                      <span className="swatch" style={{ background: it.color }} />
                      <span className="it-name">{it.name[lang]}</span>
                      <FeedbackWidget itemId={itemId} initial={fb} lang={lang} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <p className="muted tiny" style={{ margin: "2px 4px" }}>{t(cn ? "sampleCn" : "sample")}</p>
      </div>
    );
  }

  const drawerTitleKey: Record<RailTool, keyof typeof T> = {
    home: "railHome",
    style: "railStyle",
    decor: "railDecor",
    cabinets: "railCabinets",
    lighting: "railLighting",
    fengshui: "railFengshui",
    kids: "railKids",
    pet: "railPet",
    construction: "railConstruction",
    budget: "railBudget",
  };

  // Stage 9: Canvas Direct Manipulation handlers ("点谁改谁")
  const selectedPlacement = selection?.kind === "furniture" ? design.placements.find((p) => p.uid === selection.uid) : undefined;
  const selectedCatalogItem = selectedPlacement ? effectiveCatalog.get(selectedPlacement.itemId) : undefined;
  const selectedCategoryVariants = selectedCatalogItem
    ? [...catalog.values()].filter((it) => it.category === selectedCatalogItem.category)
    : [];
  const selectedRoom =
    selection?.kind === "room"
      ? activeFloorplan?.rooms.find((r) => r.id === selection.roomId) ?? allLevelRooms.find((r) => r.id === selection.roomId)
      : undefined;
  const selectedCabinet = selection?.kind === "cabinet" ? effectiveCabinets?.items?.find((c) => c.id === selection.cabinetId) : undefined;

  const handleRotateFurniture = async (uid: string) => {
    await patch({ placementAction: { op: "rotate", uid, deltaDeg: 90 } });
  };
  const handleDuplicateFurniture = async (uid: string) => {
    await patch({ placementAction: { op: "duplicate", uid } });
  };
  const handleSwapFurniture = async (uid: string) => {
    const p = design.placements.find((x) => x.uid === uid);
    const curItem = p ? catalog.get(p.itemId) : undefined;
    if (!p || !curItem) return;
    const sameCat = [...catalog.values()].filter((x) => x.category === curItem.category);
    if (sameCat.length < 2) return;
    const idx = sameCat.findIndex((x) => x.id === curItem.id);
    const nextItem = sameCat[(idx + 1) % sameCat.length];
    await patch({ placementAction: { op: "swap", uid, toItemId: nextItem.id } });
  };
  const handleDeleteFurniture = async (uid: string) => {
    const ok = await patch({ placementAction: { op: "delete", uid } });
    if (ok) setSelection(null);
  };
  const handleStepCabinetWidth = async (cabinetId: string, deltaMm: number) => {
    if (!effectiveCabinets?.items?.length) return;
    const nextItems = effectiveCabinets.items.map((c) =>
      c.id === cabinetId ? { ...c, widthMm: Math.max(400, Math.min(4800, c.widthMm + deltaMm)) } : c,
    );
    await patch({ cabinets: { ...effectiveCabinets, items: nextItems } });
  };

  // ---------- 家具卖场尺码模拟器（Sims 式尺码 + 房间匹配度） ----------
  const sizerReadOnly = readOnly; // 未登录 / 只读示范屋 / 演示中严格禁止修改
  const sizerPlacement = sizerUid ? scenePlacements.find((p) => p.uid === sizerUid) : undefined;
  const sizerItem = sizerPlacement ? effectiveCatalog.get(sizerPlacement.itemId) : undefined;
  const sizerPresets = useMemo(() => (sizerItem ? getFurnitureSizePresets(sizerItem.id, sizerItem) : []), [sizerItem]);
  const sizerReport = useMemo(() => {
    const fp = activeFloorplan ?? readyPlan;
    if (!sizerPlacement || !sizerItem || !fp) return null;
    return evaluateFurnitureFit(sizerPlacement, effectiveCatalog, fp.rooms, fp.doors, scenePlacements, effectiveCabinets);
  }, [sizerPlacement, sizerItem, activeFloorplan, readyPlan, effectiveCatalog, scenePlacements, effectiveCabinets]);
  const sizerFit = sizerPlacement && sizerReport ? { placement: sizerPlacement, report: sizerReport } : null;

  /** 落库：改尺码是「如实保存 + 报告冲突」，不是拒绝保存；上一次保存还在路上时稍后重试。 */
  const persistSizerSize = async (uid: string, customSize: CustomSize | null) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const ok = await patch({ placementAction: { op: "resize", uid, customSize } });
      if (ok) return;
      await new Promise((r) => setTimeout(r, 350));
    }
  };

  /** 实时预览（本地立即生效）+ 防抖落库 */
  const handleSizerResize = (size: { w: number; d: number; h: number } | null) => {
    if (isGuest) {
      gateGuest("调整家具尺寸");
      return;
    }
    if (!sizerUid || sizerReadOnly) return;
    setSizerOverride((prev) => ({ uid: sizerUid, rot: prev?.uid === sizerUid ? prev.rot : undefined, ...(size ? { customSize: size } : {}) }));
    if (resizeTimer.current) clearTimeout(resizeTimer.current);
    resizeTimer.current = setTimeout(() => {
      resizeTimer.current = null;
      void persistSizerSize(sizerUid, size);
    }, 380);
  };

  const handleSizerRotate = () => {
    if (isGuest) {
      gateGuest("旋转家具朝向");
      return;
    }
    if (!sizerUid || sizerReadOnly) return;
    void handleRotateFurniture(sizerUid);
  };

  const handleSizerClose = useCallback(() => {
    setSizerUid(null);
    setSizerOverride(null);
  }, []);

  const handleSelectPlacementForSizer = useCallback((uid: string | null) => {
    if (isGuest) {
      if (uid) gateGuest("试用家具尺码模拟器");
      return;
    }
    if (locked) return;
    setSizerUid(uid);
    if (!uid) setSizerOverride(null);
  }, [isGuest, locked, gateGuest]);

  // 离开 3D / 2D 画布时收起尺码面板
  useEffect(() => {
    if (viewport !== "design" && viewport !== "plan") {
      setSizerUid(null);
      setSizerOverride(null);
      setMeasureActive(false);
      setBrushMode(null);
    }
  }, [viewport]);

  // ---------- Item #168 (Kujiale Tier 1): Laser Measure, Single-Surface Material Brush & Free Wall Edit ----------
  const handleToggleMeasure = useCallback(() => {
    setMeasureActive((prev) => {
      const next = !prev;
      if (next) {
        setBrushMode(null);
        setSelection(null);
      }
      return next;
    });
  }, []);

  const handleAddMeasureLine = useCallback((line: LaserMeasureLine) => {
    setMeasureLines((prev) => [...prev.slice(-11), line]);
  }, []);

  const handleClearMeasureLines = useCallback(() => {
    setMeasureLines([]);
    setMeasurePendingPt(null);
  }, []);

  const commitSurfaceFinishes = useCallback(
    (next: SurfaceFinishesState, toastText?: string) => {
      const prev = effectiveSurfaceFinishes ?? emptySurfaceFinishes();
      setBrushUndoStack((stack) => [...stack.slice(-19), structuredClone(prev)]);
      setPreviewSurfaceFinishes(next);
      if (toastText) flashKanshan(toastText, "ok");
      if (!readOnly && !locked) {
        void patch({ surfaceFinishes: next }).then((ok) => {
          if (ok) setPreviewSurfaceFinishes(null);
        });
      }
    },
    [effectiveSurfaceFinishes, readOnly, locked, patch, flashKanshan],
  );

  const handleBrushWall = useCallback(
    (roomId: string, wallIndex: number) => {
      const spec = findSurfaceMaterial(activeBrushMaterialId);
      if (!spec || spec.target !== "wall") return;
      const next = applyWallSurface(effectiveSurfaceFinishes, roomId, wallIndex, spec.id);
      const room = readyPlan?.rooms.find((r) => r.id === roomId);
      commitSurfaceFinishes(
        next,
        lang === "en"
          ? `Painted ${room?.name.en ?? roomId} wall #${wallIndex + 1}: ${spec.name.en}`
          : `已刷涂 ${room?.name[lang] ?? roomId} 墙${wallIndex + 1}：${formatSurfaceMaterialName(spec, lang)}`,
      );
    },
    [activeBrushMaterialId, effectiveSurfaceFinishes, readyPlan, commitSurfaceFinishes, lang],
  );

  const handleBrushRoomAllWalls = useCallback(
    (roomId: string) => {
      const spec = findSurfaceMaterial(activeBrushMaterialId);
      if (!spec || spec.target !== "wall" || !readyPlan) return;
      const next = applyRoomAllWalls(effectiveSurfaceFinishes, readyPlan, roomId, spec.id);
      const room = readyPlan.rooms.find((r) => r.id === roomId);
      commitSurfaceFinishes(
        next,
        lang === "en"
          ? `Painted all walls in ${room?.name.en ?? roomId}: ${spec.name.en}`
          : `已一键刷涂 ${room?.name[lang] ?? roomId} 四面墙：${formatSurfaceMaterialName(spec, lang)}`,
      );
    },
    [activeBrushMaterialId, effectiveSurfaceFinishes, readyPlan, commitSurfaceFinishes, lang],
  );

  const handleBrushFloor = useCallback(
    (roomId: string) => {
      const spec = findSurfaceMaterial(activeBrushMaterialId);
      if (!spec || spec.target !== "floor") return;
      const next = applyFloorSurface(effectiveSurfaceFinishes, roomId, spec.id);
      const room = readyPlan?.rooms.find((r) => r.id === roomId);
      commitSurfaceFinishes(
        next,
        lang === "en"
          ? `Applied ${spec.name.en} to ${room?.name.en ?? roomId} floor`
          : `已铺贴 ${room?.name[lang] ?? roomId} 地面：${spec.name[lang]}（损耗 ${Math.round(spec.wastagePct * 100)}%）`,
      );
    },
    [activeBrushMaterialId, effectiveSurfaceFinishes, readyPlan, commitSurfaceFinishes, lang],
  );

  const handleEyedropWall = useCallback(
    (roomId: string, wallIndex: number) => {
      const sampled = eyedropSurfaceMaterial(effectiveSurfaceFinishes, { kind: "wall", roomId, wallIndex });
      if (!sampled) return;
      setActiveBrushMaterialId(sampled.id);
      setBrushMode("brush");
      flashKanshan(
        lang === "en"
          ? `Eyedropped wall finish: ${sampled.name.en} — switched to Brush`
          : `已吸取墙面材质「${formatSurfaceMaterialName(sampled, lang)}」，已自动切回材质刷！`,
        "ok",
      );
    },
    [effectiveSurfaceFinishes, lang, flashKanshan],
  );

  const handleEyedropFloor = useCallback(
    (roomId: string) => {
      const sampled = eyedropSurfaceMaterial(effectiveSurfaceFinishes, { kind: "floor", roomId });
      if (!sampled) return;
      setActiveBrushMaterialId(sampled.id);
      setBrushMode("brush");
      flashKanshan(
        lang === "en"
          ? `Eyedropped floor finish: ${sampled.name.en} — switched to Brush`
          : `已吸取地面材质「${sampled.name[lang]}」，已自动切回材质刷！`,
        "ok",
      );
    },
    [effectiveSurfaceFinishes, lang, flashKanshan],
  );

  const handleUndoBrush = useCallback(() => {
    setBrushUndoStack((stack) => {
      if (!stack.length) return stack;
      const prev = stack[stack.length - 1];
      setPreviewSurfaceFinishes(prev);
      if (!readOnly && !locked) {
        void patch({ surfaceFinishes: prev }).then((ok) => {
          if (ok) setPreviewSurfaceFinishes(null);
        });
      }
      flashKanshan(lang === "en" ? "Undid last brush stroke." : "已撤销上一次材质刷涂。", "ok");
      return stack.slice(0, -1);
    });
  }, [readOnly, locked, patch, lang, flashKanshan]);

  const handleResetSurfaceFinishes = useCallback(() => {
    commitSurfaceFinishes(
      emptySurfaceFinishes(),
      lang === "en" ? "Cleared all single-surface overrides." : "已清空所有单面墙/地面材质覆写。",
    );
  }, [commitSurfaceFinishes, lang]);

  const handleApplyWallEdit = useCallback(
    async (nextFp: Floorplan, opts?: { correctionMode?: boolean }): Promise<boolean> => {
      if (readOnly || locked) {
        setPreviewFloorplan(nextFp);
        flashKanshan(
          lang === "en"
            ? "Updated 3D walls, room areas, tiling & budget locally!"
            : "已实时同步到 3D 户型，房间净面积、铺砖、乳胶漆与预算已联动重算！",
          "ok",
        );
        return true;
      }
      const payload = toManualImportedFloorplan(nextFp);
      const ok = await patch({
        wallEditFloorplan: payload,
        ...(opts?.correctionMode ? { floorplanCorrectionMode: true } : {}),
      });
      if (ok) {
        setPreviewFloorplan(null);
        flashKanshan(
          lang === "en"
            ? "Saved custom wall layout & recalculated 3D, tiling, paint, MEP & budget!"
            : "已保存户型修正方案，3D 墙体、净面积、铺砖、水电与全屋总预算已同步重算！",
          "ok",
        );
      }
      return ok;
    },
    [readOnly, locked, patch, lang, flashKanshan],
  );

  const handleDemolishPartitionWall = useCallback(
    async (wall: EditableWall): Promise<boolean> => {
      const baseFp = activeFloorplan ?? readyPlan;
      if (!baseFp) return false;
      const merged = mergeRoomsAcrossWall(baseFp, wall.id, {
        shelterRoomId: design.electric?.shelterRoomId,
        market: design.market,
      });
      if (!merged.ok || !merged.floorplan) {
        flashKanshan(
          merged.errorI18n?.[lang] ?? merged.error ?? (lang === "en" ? "Structural wall cannot be demolished." : "承重墙严禁拆改！"),
          "warn",
        );
        return false;
      }
      const baseReno = effectiveRenovation ?? emptyRenovationSettings();
      const demoRecord = {
        id: `demo-${Date.now().toString(36).slice(-4)}${baseReno.walls.length + 1}`,
        roomId: wall.roomIds[0],
        label: wall.label[lang],
        p1: wall.a,
        p2: wall.b,
        thicknessMm: wall.thicknessMm,
        heightM: syncedCeilingH ?? 2.6,
        kind: "demolish" as const,
        isLoadBearing: false,
        material: "brick" as const,
      };
      const nextReno: RenovationSettings = {
        ...baseReno,
        walls: [...baseReno.walls, demoRecord],
      };

      if (readOnly || locked) {
        setPreviewFloorplan(merged.floorplan);
        setPreviewRenovation(nextReno);
        setSelection(null);
        flashKanshan(
          lang === "en"
            ? `Knocked down "${wall.label.en}" & merged rooms in 2D/3D (local preview)!`
            : `已打通非承重隔断「${wall.label[lang]}」，2D/3D 空间已实时贯通合并（本地预览）！`,
          "ok",
        );
        return true;
      }

      const payload = toManualImportedFloorplan(merged.floorplan);
      const ok = await patch({ wallEditFloorplan: payload, renovation: nextReno });
      if (ok) {
        setPreviewFloorplan(null);
        setPreviewRenovation(null);
        setSelection(null);
        flashKanshan(
          lang === "en"
            ? `Knocked down "${wall.label.en}", merged rooms in 2D/3D & logged demolition takeoff!`
            : `已打通非承重隔断「${wall.label[lang]}」，2D/3D 空间已真实贯通并记入拆改工程量！`,
          "ok",
        );
      }
      return ok;
    },
    [
      activeFloorplan,
      readyPlan,
      design.electric?.shelterRoomId,
      design.market,
      effectiveRenovation,
      syncedCeilingH,
      readOnly,
      locked,
      patch,
      lang,
      flashKanshan,
    ],
  );

  // ESC key clears active laser lines / exits measure or brush tool cleanly
  useEffect(() => {
    if (!measureActive && !brushMode && !wallEditOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (wallEditOpen) {
        setWallEditOpen(false);
        return;
      }
      if (measureActive) {
        if (measurePendingPt) return; // LaserMeasureOverlay3D handles pending first
        if (measureLines.length > 0) setMeasureLines([]);
        else setMeasureActive(false);
        return;
      }
      if (brushMode) {
        setBrushMode(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [measureActive, measurePendingPt, measureLines.length, brushMode, wallEditOpen]);


  // Dynamic real-time Live Action Pill text for DemoDirector (reflects exact running sub-animation)
  const demoLiveStatusText = (() => {
    if (!demo.active || !demoStep) return undefined;
    if (demoAnim === "style_cycle") {
      const themeId = DEMO_STYLE_CYCLE_IDS[demoStyleIdx % DEMO_STYLE_CYCLE_IDS.length];
      const theme = getStyleTheme(themeId);
      const delta =
        wholeHomeCost && demoBaseCostLocal !== null
          ? Math.round(wholeHomeCost.totalLocal - demoBaseCostLocal)
          : 0;
      const deltaStr = delta === 0
        ? (lang === "en" ? "Base" : lang === "ja" ? "基準" : "基准价")
        : `${delta > 0 ? "+" : "-"}${cur.code} ${Math.abs(delta).toLocaleString("en")}`;
      if (lang === "en") return `Live Style: ${theme.name.en} · Cost delta ${deltaStr}`;
      if (lang === "ja") return `スタイル実演中：「${theme.name.ja}」 · 差額 ${deltaStr}`;
      if (lang === "zh-Hant") return `正在演示：切換「${theme.name["zh-Hant"]}」材質 · 造價差額 ${deltaStr}`;
      return `正在演示：实时切换「${theme.name["zh-Hans"]}」材质 · 造价差额 ${deltaStr}`;
    }
    if (demoAnim === "cabinet_doors") {
      if (effectiveCabinetDoorsOpen) {
        if (lang === "en") return "Cabinet doors OPEN — inspecting interior shelves, rods, LED & 1220×2440 cutlist";
        if (lang === "ja") return "3D収納扉を開放中 — 内部棚・LED・1220×2440板取りを表示";
        if (lang === "zh-Hant") return "正在演示：3D 訂造櫃門已自動打開，展示內部格局與 1220×2440 開料排板";
        return "正在演示：3D 定制柜门已自动打开，展示内部结构与 1220×2440 开料排板";
      }
      if (lang === "en") return "Closing 3D cabinet doors — inspecting flush exterior facade & clearances";
      if (lang === "ja") return "3D収納扉を閉鎖中 — 外観ドアと収まりを確認";
      if (lang === "zh-Hant") return "正在演示：3D 訂造櫃門閉合，檢查外觀門板與過道淨距";
      return "正在演示：3D 定制柜门闭合，检查外观门板与过道净距";
    }
    if (demoAnim === "sun_sweep") {
      const sunPhase = describeDemoSunHour(demoSunHour, lang);
      if (lang === "en") return `Solar time ${sunPhase} — live 3D shadows & 3000K interior lighting`;
      if (lang === "ja") return `太陽時 ${sunPhase} — 3D日影と3000K室内照明をリアルタイム連動`;
      if (lang === "zh-Hant") return `正在演示：${sunPhase} · 晝夜光影流轉，實測採光與無主燈照度`;
      return `正在演示：${sunPhase} · 昼夜光影流转，实测采光与无主灯照度`;
    }
    if (demoAnim === "mep_circuits") {
      if (demoMepPhase === 0) {
        if (lang === "en") return "Glass X-Ray active — showing all strong/weak conduits, bridges & plumbing";
        if (lang === "ja") return "X-Ray透過中 — 強弱電・過橋・給排水の全配管を表示";
        if (lang === "zh-Hant") return "正在演示：牆體玻璃透視 · 全部強弱電、過橋彎與給排水管線";
        return "正在演示：墙体玻璃透视 · 全部强弱电、过桥弯与给排水管线";
      }
      if (demoMepPhase === 1 && demoMepTargetCircuits.light) {
        const c = demoMepTargetCircuits.light;
        const name = `${c.id} ${CLASS_LABEL[c.cls][lang]}`;
        if (lang === "en") return `Spotlighting circuit: ${name} (DB panel → ceiling fixtures)`;
        if (lang === "ja") return `回路ハイライト中：${name}（分電盤→照明器具）`;
        if (lang === "zh-Hant") return `正在演示：高亮單迴路「${name}」真實 3D 走線路徑`;
        return `正在演示：高亮单回路「${name}」真实 3D 走线路径`;
      }
      if (demoMepPhase === 2 && demoMepTargetCircuits.socket) {
        const c = demoMepTargetCircuits.socket;
        const name = `${c.id} ${CLASS_LABEL[c.cls][lang]}`;
        if (lang === "en") return `Spotlighting circuit: ${name} (orthogonal floor/wall chase)`;
        if (lang === "ja") return `回路ハイライト中：${name}（直交床・壁ルート）`;
        if (lang === "zh-Hant") return `正在演示：高亮單迴路「${name}」客餐廳插座 3D 走線`;
        return `正在演示：高亮单回路「${name}」客餐厅插座 3D 走线`;
      }
      if (lang === "en") return "Spotlighting plumbing: Cold/Hot water & sloped drainage stacks";
      if (lang === "ja") return "給排水ハイライト中：給水・給湯・勾配排水管ルート";
      if (lang === "zh-Hant") return "正在演示：高亮冷熱水與坡度排水管線走位";
      return "正在演示：高亮冷热水与坡度排水管线走位";
    }
    if (demoAnim === "trusted_ai_walkthrough") {
      const latest = demoAgentEntries[demoAgentEntries.length - 1];
      if (latest) {
        const sc = getDemoAgentScenario(latest.scenarioId);
        const mergedVars = { ...latest.vars, ...demoZhihuVars };
        const runningIdx = latest.toolStates.findIndex((s) => s === "running");
        if (runningIdx >= 0 && sc.tools[runningIdx]) {
          const toolName = sc.tools[runningIdx].label[lang];
          return `${HONEST_DEMO_COPY.replayHead[lang]}：${toolName}`;
        }
        if (latest.showReply) {
          return `${HONEST_DEMO_COPY.replayDone[lang]} · ${interpolateDemoTemplate(sc.auditEngine[lang], mergedVars)}`;
        }
      }
      const stage = DEMO_TRUSTED_AI_STAGES[demoAiStage % DEMO_TRUSTED_AI_STAGES.length];
      if (lang === "en") return `${stage.badge.en}: ${stage.title.en}`;
      if (lang === "ja") return `${stage.badge.ja}：${stage.title.ja}`;
      if (lang === "zh-Hant") return `演示回放：${stage.badge["zh-Hant"]} · ${stage.title["zh-Hant"]}`;
      return `演示回放：${stage.badge["zh-Hans"]} · ${stage.title["zh-Hans"]}`;
    }
    return demoStep.liveActionPill[lang];
  })();

  const handleToggleDayNight = () => {
    const base = effectiveLighting ?? defaultLightingSettings(design.household);
    const nextNight = !base.nightMode;
    const next: LightingSettings = {
      ...base,
      nightMode: nextNight,
      ...(nextNight && base.mood === "daylight"
        ? { mood: "warm_home", hour: 20 }
        : !nextNight && base.hour >= 19.5
        ? { mood: "daylight", hour: 11 }
        : {}),
    };
    setPreviewLighting(next);
    if (!locked && !isGuest) {
      void patch({ lighting: next });
    }
  };

  const handleToggleFreeLight = () => {
    if (freeLightPlaceActive) {
      setFreeLightPlaceActive(false);
    } else {
      setMeasureActive(false);
      setBrushMode(null);
      setFreeLightPlaceActive(true);
      setActiveTool("lighting");
      if (typeof window !== "undefined" && window.innerWidth <= 900) {
        setMobileSheet("lighting");
      }
    }
  };

  const handleToggleBrush = () => {
    if (brushMode) {
      setBrushMode(null);
    } else {
      setMeasureActive(false);
      setBrushMode("brush");
      setActiveTool("style");
      setStyleSub("brush");
      if (typeof window !== "undefined" && window.innerWidth <= 900) {
        setMobileSheet("style");
      }
    }
  };

  const handleToggleHvacOverlay = () => {
    setShowHvacOverlay((prev) => {
      const next = !prev;
      if (next && hvacPlan && !hvacPlan.isCentralAc && !hvacPlan.erv.enabled) {
        setElectricPreviewPatch((cur) => ({
          ...(cur ?? {}),
          acType: "multi",
          hvac: { ...(cur?.hvac ?? {}), ervMode: "ceiling_supply_return" },
        }));
      }
      return next;
    });
  };

  const handleOpenAssetUpload = () => {
    if (isGuest || isDemoReadOnly) {
      promptWriteBlocked(t("uploadAssetsShort"));
      return;
    }
    setAssetModal({ open: true, tab: "texture" });
  };

  const handleResetMobileDefaultView = () => {
    setCutaway(false);
    setShowWifiHeatmap(false);
    setShowHvacOverlay(false);
    setBookmarkBarOpen(false);
    setFreeLightPlaceActive(false);
    setMeasureActive(false);
    setBrushMode(null);
    setWallEditOpen(false);
  };

  return (
    <div className={`studio wb-shell${demo.active ? " demo-active" : ""}${demoH3ShowcaseActive ? " demo-h3-active" : ""}`}>
      {actionDialog}
      {importDialog}
      {/* Stage 9: Custom Showroom Texture Cropper & .glb Upload Modal */}
      {assetModal.open && activeFloorplan && (
        <AssetUploadModal
          designId={design.id}
          fp={activeFloorplan}
          customAssets={design.customAssets}
          lang={lang}
          locked={locked}
          initialTab={assetModal.tab}
          initialSurface={assetModal.surface}
          initialRoomId={assetModal.roomId}
          onClose={() => setAssetModal({ open: false })}
          onStateUpdated={(nextState) => {
            setSt(nextState);
            void refreshHome();
            flashKanshan(t("assetApplied"), "ok");
          }}
          onPatchCustomAssets={(customAssets) => patch({ customAssets })}
          onPlaceCustomGlb={(assetId, roomId) => patch({ placementAction: { op: "add_custom", assetId, roomId } })}
        />
      )}

      {/* 1. Slim Single-Row Top Bar (<= 52px desktop, <= 56px mobile) */}
      <header className="studio-head wb-topbar">
        <div className="wb-top-left">
          <Brand label={t("backHomes")} size={30} />
          <a className="wb-home-link" href="/" title={`${homeTitle}${homeMeta ? ` · ${homeMeta}` : ""}`}>
            <b className="serif">{homeTitle}</b>
            {homeMeta && <small className="wb-home-meta">{homeMeta}</small>}
          </a>
          <details className="card-menu wb-plan-picker" ref={planMenuRef}>
            <summary className="wb-plan-trigger" aria-label={t("plan")}>
              <span>{activeTitle}</span>
              {activePlan && activePlan.risks > 0 && <i className="dot risk" aria-hidden="true" />}
              <Icon name="chevron" size={14} />
            </summary>
            <div className="wb-plan-menu">
              {home.plans.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-current={p.id === design.id ? "page" : undefined}
                  disabled={locked && p.id !== design.id}
                  onClick={() => p.id !== design.id && void openPlan(p.id)}
                >
                  <span>{planLabel(p, i)}</span>
                  {p.risks > 0 && <i className="dot risk" aria-hidden="true" />}
                </button>
              ))}
              <hr className="wb-menu-sep" />
              <button
                type="button"
                data-testid="plan-menu-new-btn"
                disabled={busyLocked}
                onClick={() => {
                  if (isGuest || isDemoReadOnly) {
                    if (planMenuRef.current) planMenuRef.current.open = false;
                    promptWriteBlocked(t("newPlan"));
                    return;
                  }
                  void newPlan();
                }}
              >
                {isGuest ? `🔒 + ${t("newPlan")}` : `+ ${t("newPlan")}`}
              </button>
              <button
                type="button"
                disabled={busyLocked}
                onClick={() => {
                  if (isGuest || isDemoReadOnly) {
                    if (planMenuRef.current) planMenuRef.current.open = false;
                    promptWriteBlocked(t("renamePlan"));
                    return;
                  }
                  void renamePlan(activePlan);
                }}
              >
                {isGuest ? `🔒 ${t("renamePlan")}` : t("renamePlan")}
              </button>
              <button
                type="button"
                disabled={busyLocked}
                onClick={() => {
                  if (isGuest || isDemoReadOnly) {
                    if (planMenuRef.current) planMenuRef.current.open = false;
                    promptWriteBlocked(t("duplicatePlan"));
                    return;
                  }
                  void newPlan(design.id);
                }}
              >
                {isGuest ? `🔒 ${t("duplicatePlan")}` : t("duplicatePlan")}
              </button>
              <button type="button" className="danger" disabled={locked || home.plans.length < 2} onClick={() => void deletePlan()}>{t("deletePlan")}</button>
            </div>
          </details>
        </div>

        {/* Center: Pure 3D / First-Person / 720° / 2D / Render viewport switcher */}
        <nav className="stage-nav wb-viewport-nav" aria-label={t("plan")}>
          {VIEWPORT_MODES.map(([mode, label, icon]) => (
            <button
              key={mode}
              type="button"
              className={mode === "plan" && demoHighlight === "viewport-2d" ? "demo-spotlight" : undefined}
              aria-pressed={viewport === mode}
              disabled={!readyPlan}
              data-viewport={mode}
              data-testid={mode === "walk" ? "view-mode-walk" : undefined}
              onClick={() => switchViewport(mode)}
            >
              <Icon name={icon} size={14} />
              <span>{t(label)}</span>
            </button>
          ))}
        </nav>

        {/* Right: Demo Trigger + Unified Budget Pill + Single Preferences Popover + Export CTA */}
        <div className="studio-head-end wb-top-right">
          {/* Demo Mode */}
          <button
            type="button"
            className={`wb-demo-trigger${demo.active ? " active" : ""}`}
            aria-pressed={demo.active}
            disabled={!readyPlan}
            title={demo.active ? t("demoExit") : t("heroCtaGuidedDemo")}
            aria-label={demo.active ? t("topbarDemoActive") : t("topbarDemoTrigger")}
            data-testid="topbar-demo-trigger"
            onClick={() => (demo.active ? exitDemo() : startDemo())}
          >
            <svg width={11} height={11} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
            </svg>
            <span>{demo.active ? t("topbarDemoActive") : t("topbarDemoTrigger")}</span>
          </button>

          <button
            type="button"
            className={`wb-budget-pill${activeTool === "budget" ? " active" : ""}`}
            onClick={() => openTool("budget", { toggle: true })}
            data-testid="topbar-budget-pill"
          >
            <span className="wb-budget-amt">{fmtLocalVal(displayTotalLocal)}</span>
            {issueCount > 0 && (
              <span className={`wb-budget-badge ${riskCount > 0 ? "risk" : "warn"}`}>
                {issueCount}
              </span>
            )}
          </button>

          <a
            className="wb-icon-pill wb-help-link"
            href="/help"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("studioHelpLabel")}
            title={t("studioHelpLabel")}
            data-testid="topbar-help"
          >
            <Icon name="help" size={16} />
          </a>

          <details className="card-menu wb-prefs-menu" ref={prefsMenuRef}>
            <summary className="wb-icon-pill" aria-label={t("prefsLabel")} title={t("prefsLabel")} data-testid="topbar-prefs">
              <Icon name="settings" size={16} />
            </summary>
            <div className="wb-prefs-pop">
              <div className="wb-prefs-group">
                <span className="muted tiny">{t("langLabel")}</span>
                <LangSwitch
                  lang={lang}
                  variant="segmented"
                  disabled={busyLocked}
                  onChange={(l) => {
                    setLocalLangOverride(l);
                    rememberLang(l);
                    if (!readOnly) void patch({ lang: l });
                  }}
                />
              </div>
              <div className="wb-prefs-group">
                <span className="muted tiny">{t("unitsLabel")}</span>
                <div className="lang-switch" role="group" aria-label={t("unitsLabel")}>
                  {(["metric", "imperial"] as const).map((u) => (
                    <button key={u} type="button" aria-pressed={units === u} disabled={locked} onClick={() => units !== u && void patch({ units: u })}>
                      {u === "metric" ? "cm" : "in"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </details>

          <AccountMenu
            compact
            loginMode="modal"
            showSyncHint
            lang={lang}
            privateRoute={!isDemoReadOnly}
            onAfterLogout={
              !isDemoReadOnly
                ? () => {
                    redirectAfterPrivateLogout(window.location.pathname);
                  }
                : undefined
            }
          />

          {readyPlan && (
            <button
              type="button"
              className="btn-pill small wb-zhihu-share-cta"
              data-testid="topbar-zhihu-share-cta"
              title={
                lang === "en"
                  ? "Generate Zhihu Review Post & 3D Share Poster"
                  : lang === "ja"
                    ? "知乎実録・3Dシェアカードを生成"
                    : lang === "zh-Hant"
                      ? "一鍵生成知乎避坑復盤帖 & 曬家分享圖"
                      : "一键生成知乎避坑复盘帖 & 晒家分享图"
              }
              onClick={openZhihuShareModal}
            >
              <span>✨ {lang === "en" ? "Zhihu Post" : lang === "ja" ? "知乎シェア" : lang === "zh-Hant" ? "曬家復盤" : "晒家复盘"}</span>
            </button>
          )}

          <a
            className={`btn-pill primary small wb-export-cta${demoHighlight === "topbar-export" ? " demo-spotlight" : ""}`}
            href={`/d/${design.id}`}
            target="_blank"
            rel="noreferrer"
            data-testid="topbar-export-cta"
            onClick={(e) => {
              if (isGuest) {
                e.preventDefault();
                gateGuest(t("exportDeliver"));
              }
            }}
          >
            <Icon name="download" size={14} />
            <span>{t("exportDeliver")}</span>
          </a>
        </div>
      </header>

      {isGuest && !demo.active ? (
        <div className="demo-banner guest-readonly-banner" role="status" data-testid="guest-readonly-banner">
          <span className="demo-banner-copy-desktop">
            🔒 {t("guestDemoBanner")}
          </span>
          <span className="demo-banner-copy-mobile">
            🔒 {MOBILE_BANNER_COPY.guestShort[lang]}
          </span>
          <span className="demo-banner-actions">
            <button
              type="button"
              className="btn-pill primary small"
              data-testid="guest-banner-login-btn"
              onClick={() => gateGuest(lang === "en" ? "Clone, Edit & AI Design" : "免费设计我家 · 解锁 AI 对话与编辑", undefined, "general")}
            >
              <span className="demo-banner-btn-desktop">
                {lang === "en"
                  ? "Free Design · Sign In with Zhihu"
                  : lang === "ja"
                    ? "無料設計・知乎ログイン"
                    : lang === "zh-Hant"
                      ? "免費設計我家 / 知乎登入"
                      : "免费设计我家 / 知乎登录"}
              </span>
              <span className="demo-banner-btn-mobile">
                {MOBILE_BANNER_COPY.zhihuLoginShort[lang]}
              </span>
            </button>
            {isDemoReadOnly && (
              <button
                type="button"
                className="btn-pill ghost small demo-banner-secondary-btn"
                disabled={cloningDemo}
                data-testid="demo-clone-btn"
                onClick={() => void cloneThisDemo()}
              >
                {cloningDemo ? t("cloningDemo") : t("cloneDemo")}
              </button>
            )}
          </span>
        </div>
      ) : isDemoReadOnly && !demo.active ? (
        <div className="demo-banner" role="status" data-testid="demo-readonly-banner">
          <span className="demo-banner-copy-desktop">✨ {t("demoReadOnlyBanner")}</span>
          <span className="demo-banner-copy-mobile">✨ {MOBILE_BANNER_COPY.demoShort[lang]}</span>
          <button
            type="button"
            className="btn-pill primary small"
            disabled={cloningDemo}
            data-testid="demo-clone-btn"
            onClick={() => void cloneThisDemo()}
          >
            <span className="demo-banner-btn-desktop">{cloningDemo ? t("cloningDemo") : t("cloneDemo")}</span>
            <span className="demo-banner-btn-mobile">
              {cloningDemo ? MOBILE_BANNER_COPY.cloningShort[lang] : MOBILE_BANNER_COPY.cloneShort[lang]}
            </span>
          </button>
        </div>
      ) : null}

      {/* 2. Workbench Main Body: Left Vertical Tool Rail + Full-Bleed Live Canvas + Contextual Right Drawer */}
      <div className="wb-body">
        {/* Left Vertical Tool Rail (Desktop) */}
        <nav className="wb-rail" aria-label={t("workspaceDetails")}>
          <div className="wb-rail-top">
            {RAIL_TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="wb-rail-btn"
                aria-pressed={activeTool === tool.id}
                data-rail={tool.id}
                onClick={() => openTool(tool.id, { toggle: true })}
              >
                <Icon name={tool.icon} size={19} />
                <span>{t(tool.label)}</span>
              </button>
            ))}
          </div>
          <div className="wb-rail-bottom">
            <button
              type="button"
              className="wb-rail-btn wb-rail-budget"
              aria-pressed={activeTool === "budget"}
              data-rail="budget"
              onClick={() => openTool("budget", { toggle: true })}
            >
              <Icon name="wallet" size={19} />
              <span>{t("railBudget")}</span>
              {issueCount > 0 && <i className={`wb-rail-dot ${riskCount > 0 ? "risk" : "warn"}`} aria-hidden="true" />}
            </button>
          </div>
        </nav>

        {/* Dominant Full-Bleed Live Canvas */}
        <section className="wb-canvas-wrap stage-col" ref={stageRef} aria-label={activeTitle}>
          <div className="stage-card wb-canvas-card">
            {/* Mobile-only compact viewport switcher pill at top of canvas (hidden during First-Person HUD & full-bleed RenderPanel) */}
            {viewport !== "walk" && viewport !== "photo" && (
              <nav className="wb-mobile-vp" aria-label={t("plan")}>
                {VIEWPORT_MODES.map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={viewport === mode}
                    disabled={!readyPlan}
                    data-mobile-viewport={mode}
                    onClick={() => switchViewport(mode)}
                  >
                    {t(label)}
                  </button>
                ))}
              </nav>
            )}

            {/* Lightweight 4-Stage Renovation Indicator Banner when layers are filtered (bare / hard / soft) */}
            {!demo.active && houseStage !== "furnish" && (viewport === "design" || viewport === "plan") && readyPlan && (() => {
              const meta = getRenovationPhaseMeta(houseStage);
              return (
                <div
                  className={`house-stage-banner${effectiveXray ? " under-xray" : ""}`}
                  data-testid="house-stage-banner"
                  role="status"
                >
                  <span className="house-stage-banner-dot" style={{ background: meta.accentColor }} aria-hidden="true" />
                  <span className="house-stage-banner-text">
                    <b>{lang === "en" ? `Stage: ${meta.title.en}` : `当前阶段：${meta.title[lang]}`}</b>
                    <span>（{meta.hiddenHint[lang]}）</span>
                  </span>
                  <button
                    type="button"
                    className="house-stage-restore-btn"
                    data-testid="house-stage-restore-furnish"
                    onClick={() => setHouseStage("furnish")}
                  >
                    {lang === "en" ? "Back to Full Furnished" : lang === "ja" ? "完成ビューへ戻る" : lang === "zh-Hant" ? "切回完整精裝" : "切回完整精装"}
                  </button>
                </div>
              );
            })()}

            {/* Interactive GB Template-Site 3D X-Ray Control Bar + Craft Switcher */}
            {(viewport === "design" || viewport === "plan") && readyPlan && effectiveXray && (
              <div className="xray-hud-stack">
                <div
                  className={`xray-legend${demo.active && (demoAnim === "mep_circuits" || demoAgentXray) ? " demo-spotlight" : ""}`}
                  role="toolbar"
                  aria-label={t("mepXray")}
                  data-testid="mep-xray-toolbar"
                >
                  {([
                    [
                      "power",
                      mepPowerStyle === "yellow" ? "#EAB308" : "#DC2626",
                      lang === "en"
                        ? mepPowerStyle === "yellow" ? "Power Yellow" : "Power Red"
                        : mepPowerStyle === "yellow" ? "强电黄管" : "强电红管",
                    ],
                    ["lighting", "#F59E0B", lang === "en" ? "Lighting Yellow" : "照明黄管"],
                    ["data", "#2563EB", lang === "en" ? "Data Blue" : "弱电蓝管"],
                    ["cold", "#0EA5E9", lang === "en" ? "Cold PPR" : "冷水 PPR"],
                    ["hot", "#EF4444", lang === "en" ? "Hot PPR" : "热水 PPR"],
                    ["drain", "#64748B", lang === "en" ? "PVC Drain" : "PVC 排水"],
                  ] as const).map(([key, col, label]) => (
                    <button
                      key={key}
                      type="button"
                      data-testid={`mep-layer-${key}`}
                      className={`xray-legend-pill${mepVisibleSystems[key] ? " on" : ""}`}
                      aria-pressed={mepVisibleSystems[key]}
                      onClick={() => setMepVisibleSystems((prev) => ({ ...prev, [key]: !prev[key] }))}
                    >
                      <i style={{ background: col }} />{label}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="mep-toggle-floorheat"
                    className={`xray-legend-pill xray-mode-pill${effectiveFloorHeatOn ? " on" : ""}`}
                    aria-pressed={effectiveFloorHeatOn}
                    onClick={() => {
                      if (effectiveFloorHeatOn) {
                        setMepFloorHeatOverlay(false);
                        setMepVisibleSystems((prev) => ({ ...prev, heating: false }));
                        if (highlightedRunId === "UFH-MANIFOLD" || highlightedRunId?.startsWith("H")) {
                          setHighlightedRunId(null);
                        }
                      } else {
                        setMepFloorHeatOverlay(true);
                        setMepVisibleSystems((prev) => ({ ...prev, heating: true }));
                      }
                    }}
                  >
                    <i style={{ background: "#EA580C" }} />
                    {lang === "en" ? "Floor Heating" : "地暖盘管"}
                  </button>
                  <button
                    type="button"
                    data-testid="mep-power-style-toggle"
                    className="xray-legend-pill xray-style-chip"
                    title={lang === "en" ? "Switch Strong Power Conduit Red / Yellow" : "切换强电管红/黄国标色"}
                    onClick={() => setMepPowerStyle((prev) => (prev === "red" ? "yellow" : "red"))}
                  >
                    <i style={{ background: mepPowerStyle === "red" ? "#EAB308" : "#DC2626" }} />
                    {lang === "en" ? (mepPowerStyle === "red" ? "Yellow" : "Red") : mepPowerStyle === "red" ? "切黄管" : "切红管"}
                  </button>
                  <span className="xray-legend-sep" aria-hidden="true" />
                  <button
                    type="button"
                    data-testid="mep-toggle-raw-xray"
                    className={`xray-legend-pill xray-mode-pill${mepRawXray ? " on" : ""}`}
                    aria-pressed={mepRawXray}
                    onClick={() => setMepRawXray((prev) => !prev)}
                  >
                    {lang === "en" ? "Raw X-Ray" : "毛坯 X 光"}
                  </button>
                  <button
                    type="button"
                    data-testid="mep-toggle-height-ruler"
                    className={`xray-legend-pill xray-mode-pill${mepShowHeightRuler ? " on" : ""}`}
                    aria-pressed={mepShowHeightRuler}
                    onClick={() => setMepShowHeightRuler((prev) => !prev)}
                  >
                    {lang === "en" ? "Height Ruler" : "高度标尺"}
                  </button>
                  {(highlightedCircuitId || highlightedRunId || selectedMepPointId) && (
                    <button
                      type="button"
                      data-testid="mep-reset-isolation"
                      className="xray-legend-pill xray-reset-pill on"
                      onClick={() => {
                        setHighlightedCircuitId(null);
                        setHighlightedRunId(null);
                        setSelectedMepPointId(null);
                      }}
                    >
                      ✕ {lang === "en" ? "Reset All" : "重置全部显示"}
                    </button>
                  )}
                </div>
                {elecPlan && (() => {
                  const strongCnt = elecPlan.circuits.filter((c) => c.cls !== "lighting").length;
                  const lightCnt = elecPlan.circuits.filter((c) => c.cls === "lighting").length;
                  const starCnt = elecPlan.dataRoute?.branches?.length ?? elecPlan.totals.dataPoints;
                  return (
                  <div
                    className="xray-craft-bar"
                    data-testid="xray-craft-bar"
                    role="region"
                    aria-label={lang === "en" ? "MEP routing craft" : "水电走线工艺"}
                  >
                    <span className="xray-craft-status">
                      <span className="xray-craft-dot" aria-hidden="true" />
                      <span className="xray-craft-text">
                        {describeXrayCraft(elecPlan.standardRegion, elecPlan.settings.routingMode, lang)}
                      </span>
                      <span className="xray-craft-stats" data-testid="mep-xray-stats">
                        {lang === "en"
                          ? `· ${strongCnt} Power · ${starCnt} Star Data · ${lightCnt} Lighting`
                          : `· 强电 ${strongCnt} 路 · 星型弱电 ${starCnt} 管 · 照明 ${lightCnt} 路`}
                      </span>
                      {effectiveFloorHeatOn && heatPlan?.enabled && (
                        <button
                          type="button"
                          className="xray-craft-ufh-chip"
                          data-testid="mep-floorheat-summary"
                          onClick={() => {
                            setHighlightedCircuitId(null);
                            setSelectedMepPointId(null);
                            setHighlightedRunId((prev) => (prev === "UFH-MANIFOLD" ? null : "UFH-MANIFOLD"));
                          }}
                        >
                          {lang === "en"
                            ? `UFH ${heatPlan.totals.loopCount} loops · ${heatPlan.totals.heatedAreaM2}㎡ · ${heatPlan.totals.pipeLengthM}m`
                            : `回字地暖 ${heatPlan.totals.loopCount} 路 · ${heatPlan.totals.heatedAreaM2}㎡ · ${heatPlan.totals.pipeLengthM}m`}
                        </button>
                      )}
                    </span>
                    <div className="xray-craft-seg" role="group" aria-label={lang === "en" ? "Switch routing craft" : "切换走线工艺"}>
                      {ROUTING_MODES.map((mode) => {
                        const active = elecPlan.settings.routingMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            className={`xray-craft-btn${active ? " on" : ""}`}
                            aria-pressed={active}
                            disabled={!isGuest && locked}
                            data-testid={`xray-craft-btn-${mode}`}
                            onClick={() => handleHudRoutingMode(mode)}
                          >
                            {XRAY_CRAFT_SHORT[mode][lang]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  );
                })()}
              </div>
            )}

            {/* Item #166: 3D Circuit / Run / Point Engineering Spec Floating Inspector Card */}
            {(viewport === "design" || viewport === "plan") && readyPlan && effectiveXray && mepInspectorSpec && (
              <aside className="mep-spec-card" data-testid="mep-spec-card" aria-label={lang === "en" ? "MEP Circuit Specification" : "水电回路规格卡"}>
                <div className="mep-spec-head">
                  <span className="mep-spec-badge" style={{ background: mepInspectorSpec.color }}>
                    {mepInspectorSpec.badge}
                  </span>
                  <strong className="mep-spec-title">{mepInspectorSpec.title}</strong>
                  <button
                    type="button"
                    className="mep-spec-close"
                    aria-label={lang === "en" ? "Reset isolation" : "重置全部显示"}
                    onClick={() => {
                      setHighlightedCircuitId(null);
                      setHighlightedRunId(null);
                      setSelectedMepPointId(null);
                    }}
                  >
                    ✕
                  </button>
                </div>
                <p className="mep-spec-line">{mepInspectorSpec.specLine}</p>
                <div className="mep-spec-metrics">
                  {mepInspectorSpec.areaM2 !== undefined && (
                    <span>{lang === "en" ? `Area ${mepInspectorSpec.areaM2}㎡` : `铺设面积 ${mepInspectorSpec.areaM2}㎡`}</span>
                  )}
                  {mepInspectorSpec.loopCount !== undefined && (
                    <span>{lang === "en" ? `${mepInspectorSpec.loopCount} loops` : `${mepInspectorSpec.loopCount} 回路`}</span>
                  )}
                  {mepInspectorSpec.lengthM !== undefined && (
                    <span>{lang === "en" ? `Length ${mepInspectorSpec.lengthM}m` : `管长 ${mepInspectorSpec.lengthM}m`}</span>
                  )}
                  {mepInspectorSpec.heightMm !== undefined && (
                    <span>{lang === "en" ? `Height ${mepInspectorSpec.heightMm}mm` : `离地 H=${mepInspectorSpec.heightMm}mm`}</span>
                  )}
                  {mepInspectorSpec.pointCount !== undefined && (
                    <span>{lang === "en" ? `${mepInspectorSpec.pointCount} pts` : `${mepInspectorSpec.pointCount} 个点位`}</span>
                  )}
                  {mepInspectorSpec.kind !== "heating" && (
                  <span className={mepInspectorSpec.blockedBy ? "mep-spec-warn" : "mep-spec-ok"}>
                    {mepInspectorSpec.blockedBy
                      ? lang === "en"
                        ? `⚠ Blocked by ${mepInspectorSpec.blockedBy}`
                        : `⚠ 被${mepInspectorSpec.blockedBy}遮挡`
                      : lang === "en"
                        ? "✓ Clear of furniture"
                        : "✓ 无家具/柜体遮挡"}
                  </span>
                  )}
                </div>
                <div className="mep-spec-actions">
                  {mepInspectorSpec.editablePointId && (
                    <button
                      type="button"
                      data-testid="mep-spec-edit-point"
                      className="mep-spec-btn primary"
                      onClick={() => {
                        setHomeSub("electrical");
                        setMepTab("electric");
                        openTool("home");
                        setFocusEditMepPointId(mepInspectorSpec.editablePointId!);
                        if (mepInspectorSpec.focusPos) {
                          focusCamera({
                            x: mepInspectorSpec.focusPos.x,
                            y: mepInspectorSpec.focusPos.y,
                            z: mepInspectorSpec.focusPos.z,
                            distance: 3.4,
                            label: mepInspectorSpec.title,
                            color: mepInspectorSpec.color,
                          });
                        }
                      }}
                    >
                      {lang === "en" ? "Adjust Height / Edit" : "调高度 / 编辑点位"}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="mep-spec-ruler-btn"
                    className={`mep-spec-btn${mepShowHeightRuler ? " active" : ""}`}
                    onClick={() => setMepShowHeightRuler((prev) => !prev)}
                  >
                    {lang === "en" ? "Height Ruler" : "高度标尺"}
                  </button>
                  <button
                    type="button"
                    data-testid="mep-spec-reset"
                    className="mep-spec-btn"
                    onClick={() => {
                      setHighlightedCircuitId(null);
                      setHighlightedRunId(null);
                      setSelectedMepPointId(null);
                    }}
                  >
                    {lang === "en" ? "Show All" : "重置全部显示"}
                  </button>
                </div>
              </aside>
            )}

            {/* Construction Command 3D Stage Link HUD Pill */}
            {(viewport === "design" || viewport === "plan") && readyPlan && activeConstruction3D && (
              <div className="cc-3d-stage-hud" data-testid="cc-3d-stage-hud" role="status">
                <span className="cc-3d-stage-dot" style={{ background: activeConstruction3D.accentColor }} />
                <span>{activeConstruction3D.label[lang]}</span>
                <button
                  type="button"
                  aria-label="clear 3d stage link"
                  onClick={() => {
                    setActiveConstruction3D(null);
                    setXray(false);
                    setCutaway(false);
                    setCabinetDoorsOpen(false);
                    focusCamera(null);
                  }}
                >
                  ×
                </button>
              </div>
            )}

            {/* Compact 5GHz Wi-Fi Heatmap Canvas Legend HUD */}
            {(viewport === "design" || viewport === "plan") && readyPlan && showWifiHeatmap && elecPlan?.wifi && (
              <div className={`wifi-canvas-hud${effectiveXray ? " under-xray" : ""}`} data-testid="wifi-canvas-hud" role="status">
                <span className="wifi-hud-topo">
                  📶 {WIFI_TOPOLOGY_META[elecPlan.wifi.topology].title[lang]} · <b>{elecPlan.wifi.overallCoveragePct}%</b>
                </span>
                <span className="wifi-hud-scale">
                  <span><i style={{ background: "#10B981" }} />-35..-62</span>
                  <span><i style={{ background: "#F59E0B" }} />-63..-72</span>
                  <span><i style={{ background: "#EF4444" }} />&lt;-73 dBm</span>
                </span>
              </div>
            )}

            {/* Unified 3D Spatial Layout Narration Pill (Demo Mode desktop + Formal AI Chat desktop & mobile) */}
            {(viewport === "design" || viewport === "plan") && readyPlan && activePlacementBeat && (
              <div
                className={`layout-narration-hud${demo.active ? " in-demo" : ""}${effectiveXray ? " under-xray" : ""}`}
                data-testid="layout-narration-hud"
                role="status"
                aria-live="polite"
              >
                <span className="layout-narration-dot" aria-hidden="true" />
                {activePlacementBeat.totalSteps > 1 && (
                  <span className="layout-narration-count">
                    {activePlacementBeat.stepNum}/{activePlacementBeat.totalSteps}
                  </span>
                )}
                <span className="layout-narration-text">{activePlacementBeat.headline}</span>
              </div>
            )}

            {toast && (
              <div className={`kanshan-toast ${toast.tone}`} role="status">
                <Kanshan mood={toast.tone === "ok" ? "wave" : "working"} size={24} className="toast-ai-icon" />
                <span>{toast.text}</span>
              </div>
            )}

            {/* Stage 9 + Item #197: Floating Direct Manipulation Context Bar (wall structural badges also visible on read-only demo homes) */}
            {selection &&
              readyPlan &&
              (viewport === "design" || viewport === "plan") &&
              !demo.active &&
              (selection.kind === "wall" || (!isGuest && !isDemoReadOnly)) && (
              <CanvasContextBar
                selection={selection}
                lang={lang}
                units={units}
                locked={locked}
                readOnlyDemo={isDemoReadOnly || isGuest}
                placement={selectedPlacement}
                catalogItem={selectedCatalogItem}
                canSwapVariant={selectedCategoryVariants.length >= 2}
                room={selectedRoom}
                cabinet={selectedCabinet}
                onClose={() => setSelection(null)}
                onRotateFurniture={(uid) => void handleRotateFurniture(uid)}
                onDuplicateFurniture={(uid) => void handleDuplicateFurniture(uid)}
                onSwapFurniture={(uid) => void handleSwapFurniture(uid)}
                onDeleteFurniture={(uid) => void handleDeleteFurniture(uid)}
                onOpenRoomTiling={(roomId) => {
                  setFocusRoomId(roomId);
                  openTool("decor", { decorSub: "tiling" });
                }}
                onOpenRoomCeiling={(roomId) => {
                  setFocusRoomId(roomId);
                  setFocusCwSubTab("ceiling");
                  openTool("decor", { decorSub: "ceiling_wall" });
                }}
                onOpenStyleThemes={() => openTool("style", { styleSub: "themes" })}
                onOpenAssetUpload={(surface, roomId) => setAssetModal({ open: true, tab: "texture", surface, roomId })}
                onOpenFeatureWall={(roomId) => {
                  if (roomId) setFocusRoomId(roomId);
                  setFocusCwSubTab("feature");
                  openTool("decor", { decorSub: "ceiling_wall" });
                }}
                onOpenOpenings={() => openTool("decor", { decorSub: "openings" })}
                onDemolishWall={(sel) => {
                  const baseFp = activeFloorplan ?? readyPlan;
                  if (!baseFp || !sel.wallId) return;
                  const target = extractEditableWalls(baseFp, {
                    shelterRoomId: design.electric?.shelterRoomId,
                    market: design.market,
                  }).find((w) => w.id === sel.wallId);
                  if (target) void handleDemolishPartitionWall(target);
                }}
                onEditCabinet={() => openTool("cabinets")}
                onStepCabinetWidth={(cabId, deltaMm) => void handleStepCabinetWidth(cabId, deltaMm)}
              />
            )}

            {/* Item #197: Sales-Office 2D Architectural Structural Wall Legend Pill + Optional Persisted Underlay Toggle */}
            {readyPlan && viewport === "plan" && !demo.active && (
              <div className="plan-2d-wall-legend" data-testid="plan-2d-wall-legend" role="note">
                <span className="plan-2d-legend-item">
                  <b className="kj-wall-swatch-solid" aria-hidden="true" />
                  <span>{STRUCTURAL_LEGEND_COPY.loadBearing[lang]}</span>
                </span>
                <span className="plan-2d-legend-sep" aria-hidden="true">|</span>
                <span className="plan-2d-legend-item">
                  <b className="kj-wall-swatch-hollow" aria-hidden="true" />
                  <span>{STRUCTURAL_LEGEND_COPY.partition[lang]}</span>
                </span>
                {design.importedFloorplan?.recognition?.sourceImageAsset && (
                  <>
                    <span className="plan-2d-legend-sep" aria-hidden="true">|</span>
                    <label className="plan-2d-underlay-toggle" data-testid="studio-2d-underlay-toggle">
                      <input
                        type="checkbox"
                        checked={showPlanUnderlay}
                        onChange={(e) => setShowPlanUnderlay(e.target.checked)}
                      />
                      <span>{lang === "en" ? "Original overlay" : "对照原图"}</span>
                    </label>
                    {showPlanUnderlay && (
                      <input
                        type="range"
                        min={15}
                        max={80}
                        step={5}
                        value={Math.round(planUnderlayOpacity * 100)}
                        aria-label={lang === "en" ? "Overlay opacity" : "原图透明度"}
                        data-testid="studio-2d-underlay-opacity"
                        className="plan-2d-underlay-slider"
                        onChange={(e) => setPlanUnderlayOpacity(Number(e.target.value) / 100)}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {/* 家具卖场尺码模拟器：登录后点选任意家具即弹出尺码 / 匹配度面板（测距标尺或材质刷激活时自动让出画布） */}
            {!isGuest && !measureActive && !brushMode && sizerPlacement && sizerItem && sizerReport && (viewport === "design" || viewport === "plan") && (
              <FurnitureSizerPopover
                item={sizerItem}
                placement={sizerPlacement}
                report={sizerReport}
                presets={sizerPresets}
                lang={lang}
                locked={sizerReadOnly}
                onResize={handleSizerResize}
                onRotate={handleSizerRotate}
                onClose={handleSizerClose}
              />
            )}

            {/* Villa Stage B-1: Coohom Pure-White Floating Canvas Floor Switcher HUD */}
            {isMultiLevel && effectiveLevels && readyPlan && (viewport === "design" || viewport === "plan") && (
              <aside
                className={`villa-hud-dock${effectiveXray ? " with-xray" : ""}`}
                data-testid="villa-floor-hud"
                aria-label={VILLA_HUD_COPY.floors[lang]}
              >
                <div className="villa-hud-floors" role="group" aria-label={VILLA_HUD_COPY.floors[lang]}>
                  {[...effectiveLevels.levels]
                    .sort((a, b) => b.levelIndex - a.levelIndex)
                    .map((lvl) => {
                      const isCur = lvl.levelIndex === activeLevelIndex;
                      const code = shortFloorCode(lvl.levelIndex);
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          className={`villa-hud-floor-btn${isCur ? " active" : ""}`}
                          aria-pressed={isCur}
                          title={`${lvl.label[lang]}${lvl.floorAreaM2 ? ` · ${fmtArea(lvl.floorAreaM2, units)}` : ""}`}
                          data-testid={`villa-hud-floor-${lvl.levelIndex}`}
                          onClick={() => updateVillaLevels({ activeLevelIndex: lvl.levelIndex })}
                        >
                          <span className="villa-hud-floor-code">{code}</span>
                          {lvl.floorAreaM2 ? <small className="villa-hud-floor-area">{Math.round(lvl.floorAreaM2)}㎡</small> : null}
                        </button>
                      );
                    })}
                </div>
                <div className="villa-hud-divider" aria-hidden="true" />
                <div className="villa-hud-modes" role="group" aria-label="3D View Mode">
                  {(["single", "stacked", "exploded"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`villa-hud-mode-btn${activeLevelViewMode === m ? " active" : ""}`}
                      aria-pressed={activeLevelViewMode === m}
                      data-testid={`villa-hud-mode-${m}`}
                      onClick={() => updateVillaLevels({ viewMode: m })}
                    >
                      {VILLA_HUD_COPY[m][lang]}
                    </button>
                  ))}
                </div>
                {hasExteriorShellData && (
                  <>
                    <div className="villa-hud-divider" aria-hidden="true" />
                    <button
                      type="button"
                      className={`villa-hud-ext-btn${showExteriorShell && activeLevelViewMode !== "single" ? " active" : ""}`}
                      aria-pressed={showExteriorShell && activeLevelViewMode !== "single"}
                      data-testid="villa-hud-exterior-toggle"
                      onClick={() => {
                        if (activeLevelViewMode === "single") {
                          updateVillaLevels({ viewMode: "stacked", showExteriorShell: true });
                        } else {
                          updateVillaLevels({ showExteriorShell: !showExteriorShell });
                        }
                      }}
                    >
                      <span className="villa-hud-ext-dot" aria-hidden="true" />
                      <span>{VILLA_HUD_COPY.exterior[lang]}</span>
                    </button>
                  </>
                )}
              </aside>
            )}

            {/* Single unified toolbar ONLY when in 3D Orbit mode inside Panorama (Hotspot mode embeds controls cleanly inside PanoramaTour's single topbar) */}
            {viewport === "panorama" && tour3d && activeRoom && activeFloorplan && !photoRoom && (
              <div className="stage-tools">
                <button type="button" aria-pressed={!tour3d} onClick={() => setTour3d(false)}>{t("tourHotspotMode")}</button>
                <button type="button" aria-pressed={tour3d} onClick={() => setTour3d(true)}>{t("tour3dMode")}</button>
                <select aria-label={t("room")} value={activeRoom.id} onChange={(e) => setPanoramaRoom(e.target.value)}>
                  {activeFloorplan.rooms.map((r) => <option key={r.id} value={r.id}>{r.name[lang]}</option>)}
                </select>
                <button
                  type="button"
                  aria-pressed={showTourAnnotations}
                  data-testid="tour-3d-annotations-toggle"
                  onClick={() => setShowTourAnnotations((v) => !v)}
                >
                  🏷 {lang === "en" ? "Material Tags" : "材质与预算标注"}
                </button>
                <button
                  type="button"
                  disabled={!isGuest && locked}
                  onClick={() => {
                    if (isGuest) {
                      gateGuest(t("renderPanorama"), undefined, "ai_render");
                      return;
                    }
                    setPhotoRoom(activeRoom.id);
                  }}
                >
                  {t("renderPanorama")}
                </button>
                <button type="button" onClick={toggleFullscreen}>{t("fullscreen")}</button>
              </div>
            )}

            <div className="stage-body">
              {!readyPlan && !design.awaitingFloorplan && (
                <BlueprintStageFallback
                  floorplan={null}
                  lang={lang}
                  loadingState={sceneLoading}
                  mode="loading"
                  withDemoDock={demo.active}
                  onSwitchTo2D={handleFallbackSwitchTo2D}
                  onSwitchTo3D={handleFallbackSwitchTo3D}
                  onRetry3D={handleRetryScene3D}
                />
              )}
              {!readyPlan && design.awaitingFloorplan && (
                <div className="stage-empty">
                  <span className="drop-icon"><Icon name="upload" size={28} /></span>
                  <p>{t("awaitingStage")}</p>
                  <button type="button" className="btn-pill primary" disabled={locked} onClick={() => setImportOpen(true)}>{t("uploadPlan")}</button>
                  {samplePicker}
                </div>
              )}

              {/* 720° Multi-Room Interactive Hotspot Panorama Tour (single unified toolbar, zero duplicate Fullscreen!) */}
              {activeFloorplan && viewport === "panorama" && !tour3d && !photoRoom && (
                <div className="stage-pano-wrap">
                  <PanoramaTour
                    fp={activeFloorplan}
                    placements={activeLevelPlacements}
                    catalog={catalog}
                    finishes={design.finishes}
                    surfaceFinishes={effectiveSurfaceFinishes}
                    tiling={effectiveTiling}
                    cabinets={effectiveCabinets}
                    themeMeta={design.themeMeta}
                    lang={lang}
                    units={units}
                    northDeg={design.north}
                    initialRoomId={activeRoom?.id}
                    onRoomChange={setPanoramaRoom}
                    onFullscreen={toggleFullscreen}
                    extraControls={
                      <>
                        <div className="pano-mode-switch" role="group" aria-label={t("vp720")}>
                          <button type="button" aria-pressed={!tour3d} onClick={() => setTour3d(false)}>{t("tourHotspotMode")}</button>
                          <button type="button" aria-pressed={tour3d} onClick={() => setTour3d(true)}>{t("tour3dMode")}</button>
                        </div>
                        {activeRoom && (
                          <button
                            type="button"
                            className="pano-ctrl-btn"
                            disabled={!isGuest && locked}
                            onClick={() => {
                              if (isGuest) {
                                gateGuest(t("renderPanorama"), undefined, "ai_render");
                                return;
                              }
                              setPhotoRoom(activeRoom.id);
                            }}
                          >
                            {t("renderPanorama")}
                          </button>
                        )}
                      </>
                    }
                  />
                </div>
              )}

              {/* Live Interactive 3D / First-Person Walk / 2D Plan / 3D Room Orbit / Hidden Interior Capture Viewport */}
              {readyPlan && sceneViewportActive && (
                <SceneBoundary key={sceneMountKey} onError={handleSceneError} fallback={null}>
                  <Scene3D
                    floorplan={readyPlan}
                    placements={scenePlacements}
                    catalog={effectiveCatalog}
                    lang={lang}
                    currency={cur}
                    highlight={hl}
                    top={viewport === "plan"}
                    underlayImageUrl={
                      viewport === "plan" && showPlanUnderlay && design.importedFloorplan?.recognition?.sourceImageAsset
                        ? `/api/designs/${encodeURIComponent(design.id)}/floorplan-image?v=${encodeURIComponent(design.importedFloorplan.recognition.sourceImageAsset.id)}`
                        : undefined
                    }
                    underlaySourceCrop={design.importedFloorplan?.recognition?.sourceCrop}
                    underlayOpacity={showPlanUnderlay ? planUnderlayOpacity : 0}
                    cutaway={cutaway && viewport === "design"}
                    walkMode={viewport === "walk"}
                    photoCaptureMode={viewport === "photo"}
                    captureRef={sceneCaptureRef}
                    tourCaptureRef={sceneTourCaptureRef}
                    walkSpawnRequest={walkSpawnReq}
                    walkVirtualPadRef={walkPadRef}
                    walkWakeCanvasRef={walkWakeRef}
                    onWalkTelemetry={setWalkTelemetry}
                    finishes={demoDesign?.finishes ?? design.finishes}
                    tiling={effectiveTiling}
                    cabinets={effectiveCabinets}
                    cabinetDoorsOpen={effectiveCabinetDoorsOpen}
                    ceilingWall={effectiveCeilingWall}
                    lighting={effectiveLighting}
                    selectedLightId={selectedLightId}
                    onSelectLight={(id) => {
                      setSelectedLightId(id);
                      if (id && activeTool !== "lighting") {
                        setActiveTool("lighting");
                      }
                    }}
                    freeLightPlaceActive={freeLightPlaceActive && !locked && (viewport === "design" || viewport === "plan")}
                    onPlaceLightAt={(roomId, pt) => {
                      if (locked) return;
                      const base = effectiveLighting ?? defaultLightingSettings(design.household);
                      const created = createCustomLight(activeLightPlaceKind, roomId, pt);
                      const next: LightingSettings = {
                        ...base,
                        customLights: addCustomLight(base.customLights, created),
                      };
                      setPreviewLighting(next);
                      setSelectedLightId(created.id);
                    }}
                    openings={design.openings}
                    levels={effectiveLevels}
                    renovation={effectiveRenovation}
                    designId={design.id}
                    customAssets={design.customAssets}
                    selection={selection}
                    onSelect={
                      (viewport === "design" || viewport === "plan") && !demo.active
                        ? (sel) => {
                            if (locked && sel && sel.kind !== "wall") return;
                            setSelection(sel);
                          }
                        : undefined
                    }
                    market={design.market}
                    shelterRoomId={design.electric?.shelterRoomId}
                    north={design.north}
                    household={design.household}
                    panoramaRoom={viewport === "panorama" ? activeRoom ?? undefined : undefined}
                    onMove={(viewport === "design" || viewport === "plan") && !locked ? handleSceneMove : undefined}
                    onMoveBlocked={(viewport === "design" || viewport === "plan") && !locked ? handleSceneMoveBlocked : undefined}
                    units={units}
                    focusRooms={scoped}
                    houseStage={demo.active ? "furnish" : houseStage}
                    xray={effectiveXray && (viewport === "design" || viewport === "plan")}
                    mepRawXray={mepRawXray}
                    mepPowerStyle={mepPowerStyle}
                    mepShowHeightRuler={mepShowHeightRuler}
                    mepHeightRulerTargets={mepInspectorSpec?.rulerTargets}
                    selectedMepPointId={selectedMepPointId}
                    showHvacOverlay={showHvacOverlay && (viewport === "design" || viewport === "plan")}
                    mep={mepPlans}
                    mepVisibleSystems={mepVisibleSystems}
                    highlightedCircuitId={highlightedCircuitId}
                    highlightedRunId={highlightedRunId}
                    onSelectCircuit={(id) => { setHighlightedCircuitId(id); if (id) { setHighlightedRunId(null); setSelectedMepPointId(null); } }}
                    onSelectRun={(id) => { setHighlightedRunId(id); if (id) { setHighlightedCircuitId(null); setSelectedMepPointId(null); } }}
                    onSelectMepPoint={(ptId, circuitId) => {
                      setSelectedMepPointId(ptId);
                      if (circuitId) {
                        setHighlightedCircuitId(circuitId);
                        setHighlightedRunId(null);
                      }
                    }}
                    ceilingH={syncedCeilingH}
                    fengshui={fengshuiReport}
                    showFengshuiOverlay={showFengshuiOverlay && (viewport === "design" || viewport === "plan")}
                    activeFengshuiFindingId={activeFengshuiFindingId}
                    showWifiHeatmap={showWifiHeatmap && (viewport === "design" || viewport === "plan")}
                    cameraFocus={cameraFocus}
                    kidsRoomVisual={kidsRoomVisual}
                    showWholeHomeSafetyBeacons={showWholeSafetyBeacons && (activeTool === "kids" || mobileSheet === "kids") && (viewport === "design" || viewport === "plan")}
                    wholeHomeSafetyChecks={wholeHomeSafetyReport?.checks}
                    activeWholeHomeSafetyId={activeWholeSafetyId}
                    showPetAuditBeacons={showPetBeacons && (activeTool === "pet" || mobileSheet === "pet") && (viewport === "design" || viewport === "plan")}
                    petAuditChecks={petAuditReport?.checks}
                    activePetAuditId={activePetAuditId}
                    showAirQualityOverlay={showAirOverlay && (activeTool === "kids" || mobileSheet === "kids") && (viewport === "design" || viewport === "plan")}
                    airQualitySummary={airQualitySummary}
                    activeAirRoomId={activeAirRoomId}
                    demoActive={demo.active}
                    demoStepKey={demo.active ? (demoStep ? demoStep.id : DEMO_BARE_SHELL_META.id) : undefined}
                    demoCameraTarget={demo.active ? (demoStep ? demoStep.cameraTarget : DEMO_BARE_SHELL_META.cameraTarget) : null}
                    demoAnimation={demoAnim}
                    placementArrivals={placementArrivals}
                    placementSettleSeq={placementSettleSeq}
                    choreographyFocus={choreographyFocus}
                    selectedPlacementId={sizerUid}
                    onSelectPlacement={viewport === "design" || viewport === "plan" ? handleSelectPlacementForSizer : undefined}
                    furnitureFit={sizerFit}
                    buildAnimSeq={buildAnimSeq}
                    buildAnimSkipSeq={buildAnimSkipSeq}
                    onBuildAnimState={handleBuildAnimState}
                    measureActive={measureActive && (viewport === "design" || viewport === "plan")}
                    measureLines={measureLines}
                    onAddMeasureLine={handleAddMeasureLine}
                    onMeasurePendingChange={setMeasurePendingPt}
                    surfaceFinishes={effectiveSurfaceFinishes}
                    brushMode={viewport === "design" || viewport === "plan" ? brushMode : null}
                    activeBrushTarget={activeBrushSpec.target}
                    onBrushWall={handleBrushWall}
                    onBrushFloor={handleBrushFloor}
                    onEyedropWall={handleEyedropWall}
                    onEyedropFloor={handleEyedropFloor}
                    cameraReadRef={cameraReadRef}
                    webglCanvasRef={webglCanvasRef}
                    trajectoryPose={trajectoryPose}
                    onSelectPanoramaRoom={setPanoramaRoom}
                    showTourAnnotations={showTourAnnotations}
                    onCanvasCreated={handleSceneCanvasCreated}
                    onFirstFrameReady={handleSceneFirstFrameReady}
                    onWebGLError={handleSceneError}
                  />
                </SceneBoundary>
              )}

              {/* Item #207: Zero-Blank-Screen Instant Architectural Blueprint + Progressive 3D Loading Overlay */}
              {readyPlan && sceneViewportActive && sceneOverlayMounted && (
                <BlueprintStageFallback
                  floorplan={readyPlan}
                  placements={scenePlacements}
                  catalog={effectiveCatalog}
                  lang={lang}
                  loadingState={sceneLoading}
                  mode={viewport === "plan" ? "plan2d" : "loading"}
                  withDemoDock={demo.active}
                  onSwitchTo2D={handleFallbackSwitchTo2D}
                  onSwitchTo3D={handleFallbackSwitchTo3D}
                  onRetry3D={handleRetryScene3D}
                />
              )}

              {/* Item #168: Floating Laser Measure HUD Pill (click 2 points, clear, ESC exit) */}
              {measureActive && readyPlan && (viewport === "design" || viewport === "plan") && (
                <div className="kj-floating-hud" data-testid="laser-measure-hud" role="status">
                  <span className="kj-hud-badge">📏 {lang === "en" ? "Laser Measure" : "激光测距标尺"}</span>
                  <span className="kj-hud-text">
                    {measurePendingPt
                      ? lang === "en"
                        ? "Click 2nd point (magnetic snap active) · ESC cancels"
                        : "请点击第 2 点拉出测距线（自动磁吸墙角/门洞/家具角点）"
                      : lang === "en"
                        ? "Click any 1st point in 3D/2D to start measuring"
                        : "点击 3D/2D 任意第 1 点开始测距 · 支持连续拉多条"}
                  </span>
                  {measureLines.length > 0 && (
                    <button
                      type="button"
                      className="kj-hud-btn"
                      data-testid="laser-measure-clear-btn"
                      onClick={handleClearMeasureLines}
                    >
                      {lang === "en" ? `Clear (${measureLines.length})` : `清空标尺 (${measureLines.length})`}
                    </button>
                  )}
                  <button
                    type="button"
                    className="kj-hud-btn is-close"
                    data-testid="laser-measure-exit-btn"
                    onClick={() => setMeasureActive(false)}
                  >
                    ✕ ESC
                  </button>
                </div>
              )}

              {/* Item #168: Floating Material Brush / Eyedropper HUD Pill */}
              {brushMode && !measureActive && readyPlan && (viewport === "design" || viewport === "plan") && (
                <div className="kj-floating-hud" data-testid="material-brush-hud" role="status">
                  <span
                    className="kj-hud-swatch"
                    style={{ backgroundColor: activeBrushSpec.swatchHex }}
                  />
                  <span className="kj-hud-badge">
                    {brushMode === "eyedropper"
                      ? lang === "en"
                        ? "🧪 Eyedropper"
                        : "🧪 材质吸管"
                      : lang === "en"
                        ? "🖌️ Brush"
                        : "🖌️ 材质刷"}
                  </span>
                  <span className="kj-hud-text">
                    {brushMode === "eyedropper"
                      ? lang === "en"
                        ? "Click any wall or floor to sample its finish"
                        : "点击 3D 墙面或地面吸取材质，自动切回刷涂"
                      : `${formatSurfaceMaterialName(activeBrushSpec, lang)} · ${
                          activeBrushSpec.target === "floor"
                            ? lang === "en"
                              ? "Click room floor"
                              : "单击房间地面铺贴"
                            : lang === "en"
                              ? "Click single wall"
                              : "单击单面墙刷涂"
                        }`}
                  </span>
                  <button
                    type="button"
                    className="kj-hud-btn"
                    data-testid="hud-toggle-eyedropper-btn"
                    onClick={() => setBrushMode((m) => (m === "eyedropper" ? "brush" : "eyedropper"))}
                  >
                    {brushMode === "eyedropper"
                      ? lang === "en"
                        ? "🖌️ Brush"
                        : "切材质刷"
                      : lang === "en"
                        ? "🧪 Eyedrop"
                        : "吸管取色"}
                  </button>
                  {brushUndoStack.length > 0 && (
                    <button
                      type="button"
                      className="kj-hud-btn"
                      data-testid="hud-brush-undo-btn"
                      onClick={handleUndoBrush}
                    >
                      ↩ {lang === "en" ? "Undo" : "撤销"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="kj-hud-btn is-close"
                    onClick={() => setBrushMode(null)}
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Item #168: Free Wall Drag / Resize & Room Merge/Split Editor Overlay */}
              {wallEditOpen && readyPlan && (
                <div
                  className="kj-wall-modal-backdrop"
                  data-testid="wall-edit-modal"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setWallEditOpen(false);
                  }}
                >
                  <div className="kj-wall-modal-shell">
                    <WallEditCanvas
                      fp={activeFloorplan ?? readyPlan}
                      lang={lang}
                      ceilingH={syncedCeilingH}
                      market={design.market}
                      shelterRoomId={design.electric?.shelterRoomId}
                      readOnly={readOnly || locked}
                      underlayImageUrl={
                        design.importedFloorplan?.recognition?.sourceImageAsset
                          ? `/api/designs/${encodeURIComponent(design.id)}/floorplan-image?v=${encodeURIComponent(design.importedFloorplan.recognition.sourceImageAsset.id)}`
                          : undefined
                      }
                      sourceCrop={design.importedFloorplan?.recognition?.sourceCrop}
                      allowCorrectionMode={isUploadedImportedFloorplan(design.importedFloorplan)}
                      onApply={handleApplyWallEdit}
                      onClose={() => setWallEditOpen(false)}
                    />
                  </div>
                </div>
              )}

              {/* 2D -> 3D Floorplan Extrusion Progress Floating Pill HUD */}
              {buildAnimHud.visible && readyPlan && (viewport === "design" || viewport === "plan") && (
                <div
                  className={`build-anim-hud${buildAnimHud.phase === "done" ? " is-done" : ""}`}
                  data-testid="build-anim-hud"
                  data-phase={buildAnimHud.phase}
                  role="status"
                  aria-live="polite"
                >
                  <span className="build-anim-hud-icon" aria-hidden="true">
                    {buildAnimHud.phase === "done" ? (
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
                      </svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M10 2.5 17 6.5v7L10 17.5 3 13.5v-7l7-4Z" />
                        <path d="M10 10.5V17.5M10 10.5l7-4M10 10.5l-7-4" />
                      </svg>
                    )}
                  </span>
                  <span className="build-anim-hud-text">
                    {BUILD_HUD_COPY[buildAnimHud.phase === "idle" ? "scan" : buildAnimHud.phase][lang]}
                  </span>
                  <span className="build-anim-hud-stat">
                    {BUILD_HUD_COPY.roomsStat[lang].replace("{n}", String(readyPlan.rooms.length))} · {fmtArea(readyPlan.rooms.reduce((s, r) => s + r.area, 0), units)}
                  </span>
                  {buildAnimHud.phase !== "done" && (
                    <button
                      type="button"
                      className="build-anim-hud-skip"
                      data-testid="build-anim-skip-btn"
                      onClick={skipBuildAnim}
                    >
                      {BUILD_HUD_COPY.skip[lang]}
                    </button>
                  )}
                  <span className="build-anim-hud-track" aria-hidden="true">
                    <span
                      className="build-anim-hud-fill"
                      style={{ width: `${Math.round(buildAnimHud.progress * 100)}%` }}
                    />
                  </span>
                </div>
              )}

              {/* First-Person Walkthrough Floating HUD (Room Badge, Controls Hint, Pitch Toggle, 2D Minimap & Mobile Pad) */}
              {readyPlan && activeFloorplan && viewport === "walk" && (
                <FirstPersonHUD
                  floorplan={activeFloorplan}
                  lang={lang}
                  telemetry={walkTelemetry}
                  virtualPadRef={walkPadRef}
                  wakeCanvasRef={walkWakeRef}
                  onTeleportRoom={handleWalkTeleport}
                  onToggleCeilingPitch={handleWalkPitchToggle}
                  onExitWalk={() => switchViewport("design")}
                />
              )}

              {/* Item #170: Floating Multi-Camera Bookmarks & Keyframe Trajectory Bar */}
              {bookmarkBarOpen && readyPlan && (viewport === "design" || viewport === "plan") && (
                <div className="cam-bookmark-hud" data-testid="camera-bookmarks-bar" role="region" aria-label="Camera Bookmarks">
                  <div className="cam-bm-top">
                    <span className="cam-bm-title">
                      📷 {lang === "en" ? "Camera Views & Walkthrough" : "多机位收藏 · 漫游轨迹"}
                    </span>
                    <div className="cam-bm-actions">
                      <button
                        type="button"
                        className="btn-pill ghost small"
                        data-testid="stage-save-bookmark-btn"
                        onClick={handleSaveCurrentBookmark}
                      >
                        {lang === "en" ? "+ Save View" : "+ 收藏当前机位"}
                      </button>
                      <button
                        type="button"
                        className="btn-pill ghost small"
                        data-testid="stage-gen-presets-btn"
                        onClick={handleGenerateRecommendedBookmarks}
                      >
                        {lang === "en" ? "✨ 4 Presets" : "✨ 4大推荐机位"}
                      </button>
                      <button
                        type="button"
                        className="btn-pill ghost small"
                        data-testid="stage-preview-trajectory-btn"
                        onClick={() => (trajectoryPlaying ? stopTrajectoryPlayback() : handlePreviewTrajectory3D())}
                      >
                        {trajectoryPlaying ? (lang === "en" ? "⏹ Stop" : "⏹ 停止预览") : (lang === "en" ? "▶ Preview Path" : "▶ 预览轨迹")}
                      </button>
                      <button
                        type="button"
                        className="btn-pill ghost small"
                        disabled={trajectoryRecording}
                        data-testid="stage-record-webm-btn"
                        onClick={() => void handleRecordWebm3D()}
                      >
                        {trajectoryRecording ? (lang === "en" ? "● Rec…" : "● 录制中…") : (lang === "en" ? "🎥 Export WebM" : "🎥 录制 WebM")}
                      </button>
                      <button
                        type="button"
                        className="btn-pill primary small"
                        data-testid="stage-batch-render-btn"
                        onClick={() => {
                          setRenderInitTab("ai_fast");
                          switchViewport("photo");
                        }}
                      >
                        {lang === "en" ? "Batch Render" : "批量出图"}
                      </button>
                      <button
                        type="button"
                        className="kj-hud-btn is-close"
                        aria-label="Close bookmarks"
                        onClick={() => setBookmarkBarOpen(false)}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  {effectiveBookmarks.length > 0 && (
                    <div className="cam-bm-chips">
                      {effectiveBookmarks.map((bm, idx) => (
                        <button
                          key={bm.id}
                          type="button"
                          className="cam-bm-chip"
                          data-testid={`stage-bookmark-chip-${idx}`}
                          onClick={() => handleFocusBookmark(bm)}
                        >
                          {idx + 1}. {bm.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {trajectoryNotice && (
                    <div className="tiny muted" style={{ marginTop: 4 }} data-testid="trajectory-notice">
                      {trajectoryNotice}
                    </div>
                  )}
                </div>
              )}

              {/* Photorealistic Render Panel */}
              {activeFloorplan && photoRoom && (viewport === "photo" || viewport === "panorama") && (
                <RenderPanel
                  designId={design.id}
                  version={JSON.stringify([activeLevelPlacements, design.finishes, effectiveTiling, effectiveCeilingWall, effectiveLighting, effectiveRenovation])}
                  fp={activeFloorplan}
                  roomId={activeFloorplan.rooms.find((room) => room.id === photoRoom)?.id ?? activeRoom!.id}
                  setRoomId={setPhotoRoom}
                  lang={lang}
                  t={t}
                  panorama={viewport === "panorama"}
                  onClose={() => viewport === "photo" ? switchViewport("design") : setPhotoRoom(null)}
                  design={activeLevelDesign ?? demoDesign ?? design}
                  baseFloorplan={readyPlan ?? activeFloorplan}
                  allPlacements={scenePlacements}
                  catalog={catalog}
                  locked={locked}
                  isDemoHome={Boolean(home?.isDemo || demo.active)}
                  initialCaptureDataUrl={stageCaptureUrl}
                  onCaptureRoom3D={captureRoom3D}
                  onCaptureWholeHouseTour={captureWholeHouseTour}
                  onBlockedAction={(label) => promptWriteBlocked(label, "ai_render")}
                  initialSubTab={renderInitTab}
                  bookmarks={effectiveBookmarks}
                  onSaveCurrentBookmark={handleSaveCurrentBookmark}
                  onGenerateRecommendedBookmarks={handleGenerateRecommendedBookmarks}
                  onDeleteBookmark={handleDeleteBookmark}
                  onFocusBookmark={handleFocusBookmark}
                  onPreviewTrajectory3D={handlePreviewTrajectory3D}
                />
              )}
            </div>

            {/* Floating Desktop AI Copilot Drawer (docked bottom-left inside canvas when open) */}
            {chatOpen && (
              <div className="wb-copilot-overlay" data-testid="copilot-drawer">
                {chatContent(() => setChatOpen(false))}
              </div>
            )}

            {/* Demo Mode Turn 5 Completion Action Strip: Real AI CTA + Reverse-UGC + S3 Popularity Award Funnel */}
            {demo.active && readyPlan && demoStep?.stepNumber === 5 && (
              <div
                data-testid="demo-completion-bar"
                className="demo-completion-strip"
              >
                <button
                  type="button"
                  disabled={launchingRealAi}
                  data-testid="demo-completion-real-ai-btn"
                  onClick={() => void runWithRealAi()}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "999px",
                    border: "none",
                    background: "#2563EB",
                    color: "#FFFFFF",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: launchingRealAi ? "wait" : "pointer",
                    boxShadow: "0 2px 8px rgba(37, 99, 235, 0.28)",
                  }}
                >
                  {launchingRealAi ? HONEST_DEMO_COPY.runRealAiBusy[lang] : HONEST_DEMO_COPY.runRealAiCta[lang]}
                </button>
                <a
                  href={`/d/${design.id}`}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="demo-reverse-ugc-link"
                  onClick={(e) => {
                    if (isGuest) {
                      e.preventDefault();
                      gateGuest(HONEST_DEMO_COPY.reverseUgcTitle[lang]);
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "5px 10px",
                    borderRadius: "999px",
                    border: "1px solid #BFDBFE",
                    background: "#EFF6FF",
                    color: "#1D4ED8",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  <span>💬 {HONEST_DEMO_COPY.reverseUgcTitle[lang]}</span>
                </a>
                <a
                  href={HACKATHON_S3_PLAZA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="demo-hackathon-s3-plaza-pill"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "5px 10px",
                    borderRadius: "999px",
                    border: "1px solid #E2E8F0",
                    background: "#FFFFFF",
                    color: "#111827",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  <span aria-hidden="true" style={{ color: "#2563EB" }}>★</span>
                  <span>{HONEST_DEMO_COPY.plazaPill[lang]}</span>
                </a>
              </div>
            )}

            {/* Demo Mode Turn 6 Cinema Showcase: 3D ⇄ MiniMax-H3-Image Photoreal Still + MiniMax-H3 5.17s Walkthrough Video */}
            {demo.active && readyPlan && demoH3ShowcaseStage !== "none" && (
              <DemoH3ShowcaseStage
                lang={lang}
                stage={demoH3ShowcaseStage}
                onOpenRenderStudio={() => {
                  setRenderInitTab("ai_video");
                  exitDemo();
                  switchViewport("photo");
                }}
              />
            )}

            {/* Demo Mode: 6-Turn AI Conversational Demo Dock */}
            {demo.active && readyPlan && (
              <DemoDirector
                lang={lang}
                stepIndex={demo.stepIndex}
                playing={demo.playing}
                metrics={demoConvState?.metrics ?? null}
                zhihuVars={demoZhihuVars}
                designId={design.id}
                withCopilot={chatOpen}
                isAuthenticated={!isGuest}
                onOpenZhihuLogin={() =>
                  gateGuest(
                    lang === "en" ? "Design My Home in 3D" : "知乎一键登录 · 免费设计我家",
                    undefined,
                    "create_home",
                    "/homes/new",
                  )
                }
                isStepReady={Boolean(readyPlan && (scene3dReady || viewport === "plan"))}
                isPlacementChoreographyActive={placementChoreoBusy}
                liveStatusText={demoLiveStatusText}
                placementNarration={activePlacementBeat?.headline ?? null}
                onSpeedChange={setDemoPacingSpeed}
                onSettlePlacementChoreography={handleDemoSettleChoreography}
                onVisualStageChange={setDemoVisualStage}
                onTakeOverRealAi={takeOverRealAi}
                onSkipToRealAi={() => void runWithRealAi()}
                launchingRealAi={launchingRealAi}
                onOpenBudgetDrawer={handleDemoOpenBudgetDrawer}
                onEnterFirstPersonWalk={() => {
                  exitDemo();
                  switchViewport("walk");
                }}
                onOpenRenderStudio={() => {
                  setRenderInitTab("ai_video");
                  exitDemo();
                  switchViewport("photo");
                }}
                onPrev={handleDemoPrev}
                onNext={handleDemoNext}
                onJump={handleDemoJump}
                onResetBare={handleDemoResetBare}
                onTogglePlay={handleDemoTogglePlay}
                onExit={exitDemo}
              />
            )}

            {/* Bottom Floating Bar: Left = AI Copilot Trigger, Right/Center = Compact Canvas Viewport Controls */}
            {viewport !== "photo" && viewport !== "walk" && (
              <div className="wb-canvas-bottom">
                {!chatOpen ? (
                  <button
                    type="button"
                    className="wb-copilot-trigger"
                    onClick={() => {
                      if (isGuest && !demo.active) {
                        gateGuest("使用 AI 设计师副驾", undefined, "ai_chat");
                        return;
                      }
                      setChatOpen(true);
                    }}
                    data-testid="copilot-trigger"
                  >
                    <Kanshan action={pending || demo.active ? "laptop" : kanshanWave ? "greet" : "idle"} size={38} className="chat-avatar" />
                    <span className="wb-copilot-placeholder">{t("copilotPrompt")}</span>
                    <span className="wb-copilot-cta">
                      {t("copilotOpen")}
                      {design.messages.length > 0 && <em>{design.messages.length}</em>}
                    </span>
                  </button>
                ) : (
                  <span aria-hidden="true" />
                )}

                {(viewport === "design" || viewport === "plan") && readyPlan && (
                  <div className="wb-canvas-bottom-right">
                    {!demo.active && (
                      <div
                        className="house-stage-bar"
                        role="tablist"
                        aria-label={lang === "en" ? "4-Stage Renovation View" : "装修四阶段 3D 视图切换"}
                        data-testid="house-stage-switcher"
                      >
                        {RENOVATION_PHASES.map((ph) => {
                          const active = houseStage === ph.id;
                          return (
                            <button
                              key={ph.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              data-testid={`house-stage-btn-${ph.id}`}
                              data-stage={ph.id}
                              className={`house-stage-pill${active ? " active" : ""}`}
                              style={active ? ({ "--stage-accent": ph.accentColor } as React.CSSProperties) : undefined}
                              title={ph.description[lang]}
                              onClick={() => setHouseStage(ph.id)}
                            >
                              <span
                                className="house-stage-step-dot"
                                style={{ background: active ? "#ffffff" : ph.accentColor }}
                                aria-hidden="true"
                              >
                                {ph.order}
                              </span>
                              <span className="house-stage-label">{ph.shortTitle[lang]}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {/* Mobile (<768px): Ultra-clean single-row floating capsule bar (Stage / MEP / Day-Night / Tools) */}
                    <MobileCanvasCapsule
                      lang={lang}
                      viewport={viewport}
                      demoActive={demo.active}
                      overlay={mobileDockOverlay}
                      onOverlayChange={setMobileDockOverlay}
                      houseStage={houseStage}
                      xray={xray}
                      onToggleXray={() => setXray((v) => !v)}
                      nightMode={Boolean(effectiveLighting?.nightMode)}
                      onToggleDayNight={handleToggleDayNight}
                      cutaway={cutaway}
                      showWifiHeatmap={showWifiHeatmap}
                      showHvacOverlay={showHvacOverlay}
                      bookmarkBarOpen={bookmarkBarOpen}
                      freeLightPlaceActive={freeLightPlaceActive}
                      measureActive={measureActive}
                      brushMode={brushMode}
                      wallEditOpen={wallEditOpen}
                    />
                    <div className={`stage-badge wb-canvas-controls${demoHighlight === "controls-mep-cutaway" ? " demo-spotlight" : ""}`} role="toolbar" aria-label={t("plan")}>
                    <button
                      type="button"
                      className={`xray-btn${xray ? " on" : ""}`}
                      aria-pressed={xray}
                      onClick={() => setXray((v) => !v)}
                    >
                      ⚡ {xray ? t("mepXrayOn") : t("mepXray")}
                    </button>
                    {/* Item #169: Prominent Day Natural Light <-> Night Lights-On toggle & Free Ceiling Lighting trigger */}
                    <button
                      type="button"
                      className={`xray-btn${effectiveLighting?.nightMode ? " on" : ""}`}
                      aria-pressed={Boolean(effectiveLighting?.nightMode)}
                      data-testid="canvas-day-night-btn"
                      onClick={handleToggleDayNight}
                    >
                      {effectiveLighting?.nightMode
                        ? (lang === "en" ? "🌙 Night ON" : "🌙 夜间开灯✓")
                        : (lang === "en" ? "☀️ Day ⇄ 🌙 Night" : "☀️ 白天⇄夜间")}
                    </button>
                    <button
                      type="button"
                      className={`xray-btn${freeLightPlaceActive ? " on" : ""}`}
                      aria-pressed={freeLightPlaceActive}
                      data-testid="canvas-free-light-btn"
                      onClick={handleToggleFreeLight}
                    >
                      💡 {freeLightPlaceActive ? (lang === "en" ? "Lights ON" : "布灯中✓") : (lang === "en" ? "Free Lights" : "自由布灯")}
                    </button>
                    {/* Item #170: Multi-Camera Bookmarks & Keyframe Trajectory Toggle */}
                    <button
                      type="button"
                      className={`xray-btn${bookmarkBarOpen ? " on" : ""}`}
                      aria-pressed={bookmarkBarOpen}
                      data-testid="canvas-bookmarks-btn"
                      onClick={() => setBookmarkBarOpen((v) => !v)}
                    >
                      📷 {lang === "en" ? `Views (${effectiveBookmarks.length})` : `多机位 (${effectiveBookmarks.length})`}
                    </button>
                    {/* Item #168: Laser Distance Measure Ruler toggle */}
                    <button
                      type="button"
                      className={`xray-btn${measureActive ? " on" : ""}`}
                      aria-pressed={measureActive}
                      data-testid="canvas-measure-btn"
                      onClick={handleToggleMeasure}
                    >
                      📏 {measureActive ? (lang === "en" ? "Measure ON" : "测距标尺✓") : (lang === "en" ? "Measure" : "测距标尺")}
                    </button>
                    {/* Item #168: Single-Surface Material Brush & Eyedropper quick trigger */}
                    <button
                      type="button"
                      className={`xray-btn${brushMode ? " on" : ""}`}
                      aria-pressed={Boolean(brushMode)}
                      data-testid="canvas-brush-btn"
                      onClick={handleToggleBrush}
                    >
                      🖌️ {brushMode === "eyedropper" ? (lang === "en" ? "Eyedropper✓" : "材质吸管✓") : brushMode === "brush" ? (lang === "en" ? "Brush ON" : "材质刷✓") : (lang === "en" ? "Material Brush" : "材质刷")}
                    </button>
                    {/* Item #168: Free Wall Edit quick trigger in 2D Plan mode */}
                    {viewport === "plan" && (
                      <button
                        type="button"
                        className={`xray-btn${wallEditOpen ? " on" : ""}`}
                        aria-pressed={wallEditOpen}
                        data-testid="canvas-wall-edit-btn"
                        onClick={() => setWallEditOpen(true)}
                      >
                        📐 {lang === "en" ? "Edit Walls" : "自由改墙"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`xray-btn${showWifiHeatmap ? " on" : ""}`}
                      aria-pressed={showWifiHeatmap}
                      data-testid="canvas-wifi-heatmap-btn"
                      onClick={() => setShowWifiHeatmap((v) => !v)}
                    >
                      📶 {showWifiHeatmap ? (lang === "en" ? "Wi-Fi ON" : "Wi-Fi 热力图✓") : (lang === "en" ? "Wi-Fi 5GHz" : "3D Wi-Fi 热力图")}
                    </button>
                    <button
                      type="button"
                      className={`xray-btn${showHvacOverlay ? " on" : ""}`}
                      aria-pressed={showHvacOverlay}
                      data-testid="canvas-hvac-overlay-btn"
                      onClick={handleToggleHvacOverlay}
                    >
                      ❄️ {showHvacOverlay ? (lang === "en" ? "HVAC/ERV ON" : "空调新风 3D✓") : (lang === "en" ? "AC & ERV 3D" : "空调新风 3D")}
                    </button>
                    {viewport === "design" && (
                      <button
                        type="button"
                        className={`xray-btn${cutaway ? " on" : ""}`}
                        aria-pressed={cutaway}
                        onClick={() => setCutaway((v) => !v)}
                      >
                        ◫ {cutaway ? t("cutawayViewOn") : t("cutawayView")}
                      </button>
                    )}
                    {Boolean(design.importedFloorplan) && (
                      <button
                        type="button"
                        className={`xray-btn build-anim-replay-btn${buildAnimHud.visible && buildAnimHud.phase !== "done" ? " on" : ""}`}
                        data-testid="replay-build-anim-btn"
                        title={BUILD_HUD_COPY.replayTitle[lang]}
                        aria-label={BUILD_HUD_COPY.replayTitle[lang]}
                        onClick={startBuildAnim}
                      >
                        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M10 2.5 17 6.5v7L10 17.5 3 13.5v-7l7-4Z" />
                          <path d="M10 10.5V17.5M10 10.5l7-4M10 10.5l-7-4" />
                        </svg>
                        <span>{BUILD_HUD_COPY.replayShort[lang]}</span>
                      </button>
                    )}
                    {/* Stage 9: Custom Showroom Texture & GLB Upload trigger */}
                    <button
                      type="button"
                      className="xray-btn"
                      disabled={busyLocked}
                      title={t("uploadAssets")}
                      data-testid="open-asset-upload-btn"
                      onClick={handleOpenAssetUpload}
                    >
                      {isGuest ? "🔒 " : ""}
                      <Icon name="upload" size={12} /> {t("uploadAssetsShort")}
                    </button>
                    {/* Stage 9: Global Multi-Module Undo / Redo with step-count tooltips */}
                    <span className="wb-history-group" role="group" aria-label={`${t("undo")} / ${t("redo")}`}>
                      <button
                        type="button"
                        className="wb-history-btn"
                        disabled={locked || historyMeta.undo === 0}
                        title={t("undoStepsTip").replace("{n}", String(historyMeta.undo))}
                        aria-label={t("undoStepsTip").replace("{n}", String(historyMeta.undo))}
                        data-testid="undo-btn"
                        onClick={() => void undo()}
                      >
                        ↩ {t("undo")}
                        {historyMeta.undo > 0 && <em>{historyMeta.undo}</em>}
                      </button>
                      <button
                        type="button"
                        className="wb-history-btn"
                        disabled={locked || historyMeta.redo === 0}
                        title={t("redoStepsTip").replace("{n}", String(historyMeta.redo))}
                        aria-label={t("redoStepsTip").replace("{n}", String(historyMeta.redo))}
                        data-testid="redo-btn"
                        onClick={() => void redo()}
                      >
                        ↪ {t("redo")}
                        {historyMeta.redo > 0 && <em>{historyMeta.redo}</em>}
                      </button>
                    </span>
                    <button type="button" className="xray-btn" onClick={toggleFullscreen} title={t("fullscreen")} aria-label={t("fullscreen")}>
                      <Icon name="fullscreen" size={13} />
                    </button>
                  </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Contextual Right Drawer (Desktop, 360-400px, collapsible to expand canvas to 90%+) */}
        {activeTool && (
          <aside className={`wb-drawer${drawerWide ? " wide" : ""}`} data-tool={activeTool} data-testid="workbench-drawer" aria-label={t(drawerTitleKey[activeTool])}>
            <div className="wb-drawer-head">
              <h2 className="serif">{t(drawerTitleKey[activeTool])}</h2>
              <div className="wb-drawer-head-actions">
                <button
                  type="button"
                  className="icon-btn wb-close-btn"
                  onClick={() => setDrawerWide((w) => !w)}
                  aria-label={drawerWide ? t("drawerCollapse") : t("drawerExpand")}
                  title={drawerWide ? t("drawerCollapse") : t("drawerExpand")}
                >
                  <Icon name={drawerWide ? "collapse" : "expand"} size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn wb-close-btn"
                  onClick={() => setActiveTool(null)}
                  aria-label={t("drawerClose")}
                  title={t("drawerClose")}
                  data-testid="drawer-close"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </div>
            <div className="wb-drawer-scroll">
              {renderDrawerBody(activeTool)}
            </div>
          </aside>
        )}
      </div>

      {/* 3. Mobile Native-Feeling Slide-Up Bottom Sheet + Canvas Quick Overlays + Fixed Bottom Navigation Bar */}
      {(viewport === "design" || viewport === "plan") && readyPlan && !demo.active && (
        <MobileCanvasOverlays
          lang={lang}
          viewport={viewport}
          demoActive={demo.active}
          overlay={mobileDockOverlay}
          onOverlayChange={setMobileDockOverlay}
          houseStage={houseStage}
          onSelectHouseStage={setHouseStage}
          xray={xray}
          onToggleXray={() => setXray((v) => !v)}
          nightMode={Boolean(effectiveLighting?.nightMode)}
          onToggleDayNight={handleToggleDayNight}
          cutaway={cutaway}
          onToggleCutaway={() => setCutaway((v) => !v)}
          showWifiHeatmap={showWifiHeatmap}
          onToggleWifiHeatmap={() => setShowWifiHeatmap((v) => !v)}
          showHvacOverlay={showHvacOverlay}
          onToggleHvacOverlay={handleToggleHvacOverlay}
          bookmarkBarOpen={bookmarkBarOpen}
          bookmarkCount={effectiveBookmarks.length}
          onToggleBookmarks={() => setBookmarkBarOpen((v) => !v)}
          onToggleFullscreen={toggleFullscreen}
          hasImportedFloorplan={Boolean(design.importedFloorplan)}
          buildAnimPlaying={buildAnimHud.visible && buildAnimHud.phase !== "done"}
          onReplayBuildAnim={startBuildAnim}
          freeLightPlaceActive={freeLightPlaceActive}
          onToggleFreeLight={handleToggleFreeLight}
          measureActive={measureActive}
          onToggleMeasure={handleToggleMeasure}
          brushMode={brushMode}
          onToggleBrush={handleToggleBrush}
          wallEditOpen={wallEditOpen}
          onOpenWallEdit={() => setWallEditOpen(true)}
          isGuest={isGuest}
          busyLocked={busyLocked}
          onOpenAssetUpload={handleOpenAssetUpload}
          locked={locked}
          undoCount={historyMeta.undo}
          redoCount={historyMeta.redo}
          onUndo={() => void undo()}
          onRedo={() => void redo()}
          onResetDefaultView={handleResetMobileDefaultView}
          closeLabel={t("drawerClose")}
        />
      )}

      {mobileSheet && (
        <div className="wb-mobile-sheet-backdrop" onClick={() => setMobileSheet(null)}>
          <div className="wb-mobile-sheet" data-testid="mobile-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="wb-sheet-handle" aria-hidden="true" />
            {mobileSheet === "chat" ? (
              chatContent(() => setMobileSheet(null))
            ) : (
              <>
                <div className="wb-drawer-head">
                  <h2 className="serif">{t(drawerTitleKey[mobileSheet])}</h2>
                  <button type="button" className="icon-btn wb-close-btn" onClick={() => setMobileSheet(null)} aria-label={t("drawerClose")}>
                    <Icon name="close" size={16} />
                  </button>
                </div>
                <div className="wb-drawer-scroll">
                  {renderDrawerBody(mobileSheet)}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <nav className="wb-mobile-bar" aria-label={t("workspaceDetails")}>
        <button
          type="button"
          className="wb-mobile-btn"
          aria-pressed={mobileSheet === "chat"}
          data-mobile-nav="chat"
          onClick={() => {
            if (isGuest && !demo.active) {
              gateGuest("使用 AI 设计师副驾", undefined, "ai_chat");
              return;
            }
            setMobileSheet((cur) => (cur === "chat" ? null : "chat"));
          }}
        >
          <Icon name="chat" size={18} />
          <span>{t("railAi")}</span>
        </button>
        {RAIL_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="wb-mobile-btn"
            aria-pressed={mobileSheet === tool.id}
            data-mobile-nav={tool.id}
            onClick={() => openTool(tool.id, { toggle: true, mobile: true })}
          >
            <Icon name={tool.icon} size={18} />
            <span>{t(tool.label)}</span>
          </button>
        ))}
        <button
          type="button"
          className="wb-mobile-btn"
          aria-pressed={mobileSheet === "budget"}
          data-mobile-nav="budget"
          onClick={() => openTool("budget", { toggle: true, mobile: true })}
        >
          <Icon name="wallet" size={18} />
          <span>{t("railBudget")}</span>
          {issueCount > 0 && <i className={`wb-rail-dot ${riskCount > 0 ? "risk" : "warn"}`} aria-hidden="true" />}
        </button>
      </nav>
      {/* Demo Mode: Non-blocking DOM-anchored spotlight ring (only when an explicit inspector drawer is open) */}
      {demo.active && readyPlan && demoStep && activeTool && (
        <DemoSpotlight
          active={demo.active}
          targetKey={demoStep.action.domTarget}
          callout={demoStep.spotlightCallout[lang]}
          stepNumber={demoStep.stepNumber}
          lang={lang}
        />
      )}
      {/* Item #195: Zero-login-wall Zhihu Anti-Pitfall Review Post & High-Res Share Poster Modal */}
      {(activeFloorplan ?? readyPlan) && (
        <ZhihuSharePostModal
          open={zhihuShareOpen}
          onClose={() => setZhihuShareOpen(false)}
          design={design}
          floorplan={(activeFloorplan ?? readyPlan)!}
          lang={lang}
          homeName={homeTitle}
          budget={currentSt.budget}
          compliance={currentSt.compliance}
          electrical={elecPlan}
          heating={heatPlan}
          fengshui={fengshuiReport}
          petAudit={petAuditReport}
          initialSnapshotDataUrl={zhihuShareShot}
          onCaptureSnapshot={captureLive3DSnapshot}
          onNotify={showToast}
        />
      )}
    </div>
  );
}
