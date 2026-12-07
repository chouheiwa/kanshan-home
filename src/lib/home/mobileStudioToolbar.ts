// Single source of truth for mobile (<768px) 3D workbench decluttered dock:
// - 4-item single-row floating capsule bar (Stage / MEP X-Ray / Day-Night / Tools)
// - 4-stage quick selection popover & 3-column tools bottom sheet
// - Slim single-line mobile read-only demo banner copy
// - Pure active-tool badge counter shared by UI and unit tests

import { tr } from "./electric/labels";
import type { HouseStage } from "./renovationStages";
import type { I18n, Lang } from "./types";

export type MobileDockOverlay = "stage" | "tools" | null;

export type MobileDrawerToolState = {
  viewport: "design" | "plan" | "panorama" | "walk" | "photo";
  cutaway: boolean;
  showWifiHeatmap: boolean;
  showHvacOverlay: boolean;
  bookmarkBarOpen: boolean;
  freeLightPlaceActive: boolean;
  measureActive: boolean;
  brushActive: boolean;
  wallEditOpen?: boolean;
};

export type ActiveMobileDrawerToolKey =
  | "cutaway"
  | "wifi"
  | "hvac"
  | "bookmarks"
  | "freeLight"
  | "measure"
  | "brush"
  | "wallEdit";

/** Returns the list of currently active tools inside the mobile "Tools" drawer. */
export function listActiveMobileDrawerTools(state: MobileDrawerToolState): ActiveMobileDrawerToolKey[] {
  const active: ActiveMobileDrawerToolKey[] = [];
  if (state.viewport === "design" && state.cutaway) active.push("cutaway");
  if (state.showWifiHeatmap) active.push("wifi");
  if (state.showHvacOverlay) active.push("hvac");
  if (state.bookmarkBarOpen) active.push("bookmarks");
  if (state.freeLightPlaceActive) active.push("freeLight");
  if (state.measureActive) active.push("measure");
  if (state.brushActive) active.push("brush");
  if (state.viewport === "plan" && state.wallEditOpen) active.push("wallEdit");
  return active;
}

/** Count of active analysis/edit tools inside the mobile "Tools" drawer (for badge display). */
export function countActiveMobileDrawerTools(state: MobileDrawerToolState): number {
  return listActiveMobileDrawerTools(state).length;
}

/** Ultra-compact 4-stage label for the mobile single-row capsule pill (<= 6 chars in all 4 locales). */
export const MOBILE_STAGE_PILL_LABELS: Readonly<Record<HouseStage, I18n>> = {
  bare: tr("1·Bare", "1·毛坯", "1·毛坯", "1·素地"),
  hard: tr("2·Hard", "2·硬装", "2·硬裝", "2·内装"),
  soft: tr("3·Soft", "3·软装", "3·軟裝", "3·軟装"),
  furnish: tr("4·Full", "4·家具", "4·傢俬", "4·家具"),
};

export function formatMobileStagePill(stage: HouseStage, lang: Lang): string {
  return (MOBILE_STAGE_PILL_LABELS[stage] ?? MOBILE_STAGE_PILL_LABELS.furnish)[lang];
}

/** Concise 4-language copy for mobile single-row capsule, stage popover & tools drawer. */
export const MOBILE_DOCK_COPY = {
  dockAriaLabel: tr("Canvas quick tools", "画布快捷工具栏", "畫布快捷工具欄", "キャンバスクイックツール"),
  xrayShort: tr("MEP", "水电", "水電", "配管"),
  dayNightShort: tr("Light", "昼夜", "晝夜", "昼夜"),
  nightOnShort: tr("Night", "夜景", "夜景", "夜景"),
  toolsShort: tr("Tools", "工具", "工具", "ツール"),

  // 4-Stage popover
  stagePopoverTitle: tr("4-Stage Renovation View", "装修四阶段 3D 视图", "裝修四階段 3D 視圖", "リフォーム4段階 3D表示"),
  stageCurrentBadge: tr("Current", "当前", "目前", "現在"),

  // Tools bottom sheet
  toolsSheetTitle: tr("Studio Tools", "工作台工具", "工作台工具", "スタジオツール"),
  activeCountSuffix: tr("active", "项开启", "項開啟", "件オン"),
  resetDefaultView: tr("Reset Default View", "恢复默认视图", "恢復預設視圖", "デフォルトに戻す"),

  // Groups
  groupAnalysis: tr("Spatial Analysis & View", "空间分析与视角", "空間分析與視角", "空間分析・視点"),
  groupEdit: tr("Interactive Edit & Tools", "交互编辑与工具", "互動編輯與工具", "編集・ツール"),

  // Spatial Analysis & View tiles
  toolCutaway: tr("Low Wall", "低墙剖视", "低牆剖視", "低壁カット"),
  toolWifi: tr("3D Wi-Fi", "3D Wi-Fi 热力图", "3D Wi-Fi 熱力圖", "3D Wi-Fi"),
  toolHvac: tr("AC & ERV", "空调新风 3D", "空調新風 3D", "空調・換気"),
  toolBookmarks: tr("Views", "多机位", "多機位", "カメラ視点"),
  toolFullscreen: tr("Fullscreen", "全屏视角", "全螢幕視角", "全画面"),
  toolReplayBuild: tr("Replay 3D", "重播建房", "重播建房", "建築再生"),

  // Interactive Edit & Tools tiles
  toolFreeLight: tr("Free Lights", "自由布灯", "自由佈燈", "自由照明"),
  toolMeasure: tr("Measure", "测距标尺", "測距標尺", "距離測定"),
  toolBrush: tr("Brush", "材质刷", "材質刷", "素材ブラシ"),
  toolWallEdit: tr("Edit Walls", "自由改墙", "自由改牆", "壁を編集"),
  toolUpload: tr("Upload", "上传素材", "上傳素材", "素材追加"),
  toolUndo: tr("Undo", "撤销", "撤銷", "元に戻す"),
  toolRedo: tr("Redo", "重做", "重做", "やり直す"),
} as const;

/** Slim single-line mobile (<768px) read-only demo banner copy. */
export const MOBILE_BANNER_COPY = {
  guestShort: tr(
    "Official Demo · Sign in to edit",
    "官方示范屋 · 登录后可编辑",
    "官方示範屋 · 登入後可編輯",
    "公式デモ · ログインで編集可",
  ),
  demoShort: tr(
    "Official Demo · Clone to edit",
    "官方示范屋 · 克隆后可编辑",
    "官方示範屋 · 複製後可編輯",
    "公式デモ · 複製して編集",
  ),
  zhihuLoginShort: tr("Sign In", "知乎登录", "知乎登入", "知乎ログイン"),
  cloneShort: tr("Clone", "克隆", "複製", "複製"),
  cloningShort: tr("Cloning…", "克隆中…", "複製中…", "複製中…"),
} as const;
