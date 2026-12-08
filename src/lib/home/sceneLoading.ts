// Pure deterministic state machine, localized copy (4 languages), and lightweight architectural
// SVG blueprint geometry builder for zero-blank-screen 3D viewport loading (Item #207).
// Zero React / Three.js dependencies — safe for SSR, client, and fast Node unit tests.

import type { CatalogItem, Floorplan, Lang, Placement, RoomKind } from "./types";

export type SceneLoadingStage =
  | "downloading"
  | "initializing"
  | "rendering"
  | "ready"
  | "stalled"
  | "error";

export type SceneLoadingState = {
  stage: SceneLoadingStage;
  elapsedMs: number;
  attempt: number;
  errorReason: string | null;
  isSlowNetwork: boolean;
  progressPct: number;
};

export type SceneLoadingEvent =
  | { type: "chunk_loaded" }
  | { type: "canvas_created" }
  | { type: "first_frame_ready" }
  | { type: "tick"; elapsedMs: number }
  | { type: "error"; reason: string }
  | { type: "retry"; chunkAlreadyLoaded?: boolean };

/** Show slow-network helpful hint after 4s without first rendered 3D frame. */
export const SLOW_NETWORK_HINT_MS = 4000;

/** Offer explicit Retry 3D / Switch to 2D recovery card if loading stalls past 25s. */
export const STALL_RECOVERY_MS = 25000;

export function computeSceneLoadingProgress(stage: SceneLoadingStage, elapsedMs: number): number {
  const t = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  switch (stage) {
    case "downloading":
      return Math.min(54, Math.round(10 + 44 * (1 - Math.exp(-t / 5200))));
    case "initializing":
      return Math.min(82, Math.round(58 + 24 * (1 - Math.exp(-t / 1800))));
    case "rendering":
      return Math.min(96, Math.round(85 + 11 * (1 - Math.exp(-t / 950))));
    case "ready":
      return 100;
    case "stalled":
      return 92;
    case "error":
      return 0;
  }
}

export function createInitialSceneLoadingState(
  attempt = 0,
  chunkAlreadyLoaded = false,
): SceneLoadingState {
  const stage: SceneLoadingStage = chunkAlreadyLoaded ? "initializing" : "downloading";
  return {
    stage,
    elapsedMs: 0,
    attempt,
    errorReason: null,
    isSlowNetwork: false,
    progressPct: computeSceneLoadingProgress(stage, 0),
  };
}

export function transitionSceneLoading(
  state: SceneLoadingState,
  event: SceneLoadingEvent,
): SceneLoadingState {
  switch (event.type) {
    case "chunk_loaded": {
      if (state.stage !== "downloading") return state;
      return {
        ...state,
        stage: "initializing",
        progressPct: Math.max(state.progressPct, computeSceneLoadingProgress("initializing", 0)),
      };
    }
    case "canvas_created": {
      if (state.stage === "ready" || state.stage === "error") return state;
      return {
        ...state,
        stage: "rendering",
        progressPct: Math.max(state.progressPct, computeSceneLoadingProgress("rendering", 0)),
      };
    }
    case "first_frame_ready": {
      if (state.stage === "error") return state;
      return {
        ...state,
        stage: "ready",
        isSlowNetwork: false,
        progressPct: 100,
      };
    }
    case "tick": {
      if (state.stage === "ready" || state.stage === "error") return state;
      const elapsedMs = Math.max(state.elapsedMs, Math.max(0, event.elapsedMs));
      const isSlowNetwork = elapsedMs >= SLOW_NETWORK_HINT_MS;
      const stalled = elapsedMs >= STALL_RECOVERY_MS;
      const nextStage: SceneLoadingStage = stalled ? "stalled" : state.stage;
      const nextPct = stalled
        ? Math.max(state.progressPct, 92)
        : Math.max(state.progressPct, computeSceneLoadingProgress(nextStage, elapsedMs));
      return {
        ...state,
        stage: nextStage,
        elapsedMs,
        isSlowNetwork,
        progressPct: nextPct,
      };
    }
    case "error": {
      return {
        ...state,
        stage: "error",
        errorReason: event.reason || "webgl_error",
        progressPct: 0,
      };
    }
    case "retry": {
      return createInitialSceneLoadingState(state.attempt + 1, Boolean(event.chunkAlreadyLoaded));
    }
  }
}

export function activeMilestoneIndex(stage: SceneLoadingStage): 1 | 2 | 3 | 4 {
  if (stage === "downloading") return 1;
  if (stage === "initializing") return 2;
  if (stage === "rendering" || stage === "stalled") return 3;
  if (stage === "ready") return 4;
  return 1;
}

export type SceneLoadingCopy = {
  blueprintBadge: string;
  instantPlanBadge: string;
  stageDownloading: string;
  stageInitializing: string;
  stageRendering: string;
  stageStalled: string;
  stageError: string;
  slowHint: string;
  stalledHint: string;
  errorHint: string;
  switchTo2d: string;
  retry3d: string;
  backTo3d: string;
  bgLoading3d: string;
  bgReady3d: string;
  milestones: [string, string, string];
  roomsUnit: (n: number) => string;
  skeletonSubtitle: string;
};

export const SCENE_LOADING_COPY: Record<Lang, SceneLoadingCopy> = {
  "zh-Hans": {
    blueprintBadge: "2D 户型蓝图预览",
    instantPlanBadge: "2D 平面图 · 即时预览",
    stageDownloading: "正在下载 3D 渲染引擎…",
    stageInitializing: "正在初始化 WebGL 画布与户型几何…",
    stageRendering: "正在应用光照与材质细节…",
    stageStalled: "3D 加载耗时较长，网络可能偏慢",
    stageError: "3D 画布初始化遇到异常",
    slowHint: "当前网络较慢，正在优先加载核心空间…",
    stalledHint: "你可以立即重试加载 3D，或先切到 2D 平面图查看尺寸与预算。",
    errorHint: "请重试开启 3D 视图，或切换至 2D 平面图继续浏览方案。",
    switchTo2d: "先看 2D 平面图",
    retry3d: "重试加载 3D",
    backTo3d: "切换到 3D 视角",
    bgLoading3d: "3D 引擎后台加载中",
    bgReady3d: "3D 已就绪",
    milestones: ["下载引擎", "构建户型", "光影材质"],
    roomsUnit: (n) => `${n} 间房`,
    skeletonSubtitle: "正在读取户型结构…",
  },
  "zh-Hant": {
    blueprintBadge: "2D 戶型藍圖預覽",
    instantPlanBadge: "2D 平面圖 · 即時預覽",
    stageDownloading: "正在下載 3D 渲染引擎…",
    stageInitializing: "正在初始化 WebGL 畫布與戶型幾何…",
    stageRendering: "正在套用光照與材質細節…",
    stageStalled: "3D 載入耗時較長，網路可能偏慢",
    stageError: "3D 畫布初始化遇到異常",
    slowHint: "目前網路較慢，正在優先載入核心空間…",
    stalledHint: "你可以立即重試載入 3D，或先切換到 2D 平面圖查看尺寸與預算。",
    errorHint: "請重試開啟 3D 視圖，或切換至 2D 平面圖繼續瀏覽方案。",
    switchTo2d: "先看 2D 平面圖",
    retry3d: "重試載入 3D",
    backTo3d: "切換到 3D 視角",
    bgLoading3d: "3D 引擎背景載入中",
    bgReady3d: "3D 已就緒",
    milestones: ["下載引擎", "建構戶型", "光影材質"],
    roomsUnit: (n) => `${n} 間房`,
    skeletonSubtitle: "正在讀取戶型結構…",
  },
  en: {
    blueprintBadge: "2D Architectural Blueprint",
    instantPlanBadge: "2D Floor Plan · Instant View",
    stageDownloading: "Downloading 3D rendering engine…",
    stageInitializing: "Initializing WebGL canvas & room geometry…",
    stageRendering: "Applying lighting & material details…",
    stageStalled: "3D loading is taking longer than expected",
    stageError: "3D WebGL viewport encountered an error",
    slowHint: "Slow connection detected — prioritizing core space geometry…",
    stalledHint: "Retry loading the 3D view, or switch to the 2D floor plan right away.",
    errorHint: "Retry initializing the 3D view, or explore your layout in 2D floor plan mode.",
    switchTo2d: "View 2D Floor Plan",
    retry3d: "Retry 3D View",
    backTo3d: "Switch to 3D View",
    bgLoading3d: "Loading 3D in background",
    bgReady3d: "3D Ready",
    milestones: ["3D Engine", "Geometry", "Lighting"],
    roomsUnit: (n) => (n === 1 ? "1 room" : `${n} rooms`),
    skeletonSubtitle: "Reading architectural layout…",
  },
  ja: {
    blueprintBadge: "2D 建築ブループリント",
    instantPlanBadge: "2D 間取り図 · 即時表示",
    stageDownloading: "3D レンダリングエンジンをダウンロード中…",
    stageInitializing: "WebGL キャンバスと間取り形状を初期化中…",
    stageRendering: "ライティングと質感ディテールを適用中…",
    stageStalled: "3D の読み込みに時間がかかっています",
    stageError: "3D キャンバスの初期化に失敗しました",
    slowHint: "回線が低速のため、コア空間を優先的に読み込んでいます…",
    stalledHint: "3D を再試行するか、先に 2D 間取り図でレイアウトと予算を確認できます。",
    errorHint: "3D 表示を再試行するか、2D 間取り図に切り替えてご確認ください。",
    switchTo2d: "先に 2D 間取り図を見る",
    retry3d: "3D を再試行",
    backTo3d: "3D ビューへ切替",
    bgLoading3d: "3D をバックグラウンド読込中",
    bgReady3d: "3D 準備完了",
    milestones: ["エンジン", "間取り構築", "光と質感"],
    roomsUnit: (n) => `${n}室`,
    skeletonSubtitle: "間取り構造を読み込み中…",
  },
};

export function stageLabelFor(stage: SceneLoadingStage, lang: Lang): string {
  const copy = SCENE_LOADING_COPY[lang] ?? SCENE_LOADING_COPY["zh-Hans"];
  switch (stage) {
    case "downloading":
      return copy.stageDownloading;
    case "initializing":
      return copy.stageInitializing;
    case "rendering":
      return copy.stageRendering;
    case "stalled":
      return copy.stageStalled;
    case "error":
      return copy.stageError;
    case "ready":
      return copy.bgReady3d;
  }
}

// ---------------- Lightweight 0ms Architectural Blueprint SVG Geometry ----------------

export type BlueprintRoomSvg = {
  id: string;
  kind: RoomKind;
  name: string;
  areaM2: number;
  points: string;
  cx: number;
  cz: number;
  fill: string;
};

export type BlueprintSegmentSvg = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};

export type BlueprintFurnitureSvg = {
  uid: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
};

export type BlueprintSvgModel = {
  hasFloorplan: boolean;
  viewBox: string;
  minX: number;
  minZ: number;
  width: number;
  height: number;
  strokeW: number;
  fontSize: number;
  rooms: BlueprintRoomSvg[];
  doors: BlueprintSegmentSvg[];
  windows: BlueprintSegmentSvg[];
  furniture: BlueprintFurnitureSvg[];
  totalAreaM2: number;
  roomCount: number;
};

const BLUEPRINT_ROOM_TINT: Record<RoomKind, string> = {
  living: "rgba(0, 102, 255, 0.055)",
  dining: "rgba(0, 102, 255, 0.04)",
  bedroom: "rgba(37, 99, 235, 0.045)",
  study: "rgba(59, 130, 246, 0.05)",
  kitchen: "rgba(14, 165, 233, 0.06)",
  bathroom: "rgba(6, 182, 212, 0.075)",
  laundry: "rgba(14, 165, 233, 0.05)",
  balcony: "rgba(16, 185, 129, 0.065)",
  terrace: "rgba(16, 185, 129, 0.06)",
  courtyard: "rgba(34, 197, 94, 0.06)",
  basement: "rgba(100, 116, 139, 0.07)",
  garage: "rgba(100, 116, 139, 0.065)",
  genkan: "rgba(245, 158, 11, 0.055)",
  washitsu: "rgba(217, 119, 6, 0.055)",
  stairwell: "rgba(100, 116, 139, 0.07)",
  void: "rgba(59, 130, 246, 0.035)",
  other: "rgba(148, 163, 184, 0.05)",
};

function polygonCentroid(pts: { x: number; z: number }[]): { cx: number; cz: number } {
  if (!pts.length) return { cx: 0, cz: 0 };
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p.x;
    sz += p.z;
  }
  return { cx: sx / pts.length, cz: sz / pts.length };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Build a crisp, zero-dependency architectural SVG blueprint model straight from Floorplan JSON.
 * Falls back to a clean architectural wireframe skeleton when `floorplan` is still loading.
 */
export function buildBlueprintSvgModel(
  floorplan: Floorplan | null | undefined,
  lang: Lang,
  placements?: Placement[],
  catalog?: Map<string, CatalogItem>,
): BlueprintSvgModel {
  if (!floorplan || !floorplan.rooms.length) {
    // Architectural wireframe skeleton fallback (never a blank white box)
    return {
      hasFloorplan: false,
      viewBox: "0 0 12 9",
      minX: 0,
      minZ: 0,
      width: 12,
      height: 9,
      strokeW: 0.08,
      fontSize: 0.34,
      rooms: [
        { id: "sk-living", kind: "living", name: "", areaM2: 0, points: "1,1 7.2,1 7.2,5.6 1,5.6", cx: 4.1, cz: 3.3, fill: BLUEPRINT_ROOM_TINT.living },
        { id: "sk-bed1", kind: "bedroom", name: "", areaM2: 0, points: "7.2,1 11,1 11,4.6 7.2,4.6", cx: 9.1, cz: 2.8, fill: BLUEPRINT_ROOM_TINT.bedroom },
        { id: "sk-bed2", kind: "bedroom", name: "", areaM2: 0, points: "7.2,4.6 11,4.6 11,8 7.2,8", cx: 9.1, cz: 6.3, fill: BLUEPRINT_ROOM_TINT.bedroom },
        { id: "sk-kit", kind: "kitchen", name: "", areaM2: 0, points: "1,5.6 4.4,5.6 4.4,8 1,8", cx: 2.7, cz: 6.8, fill: BLUEPRINT_ROOM_TINT.kitchen },
        { id: "sk-bath", kind: "bathroom", name: "", areaM2: 0, points: "4.4,5.6 7.2,5.6 7.2,8 4.4,8", cx: 5.8, cz: 6.8, fill: BLUEPRINT_ROOM_TINT.bathroom },
      ],
      doors: [],
      windows: [],
      furniture: [],
      totalAreaM2: 0,
      roomCount: 0,
    };
  }

  const { minX, maxX, minZ, maxZ } = floorplan.bounds;
  const spanX = Math.max(2, maxX - minX);
  const spanZ = Math.max(2, maxZ - minZ);
  const span = Math.max(spanX, spanZ);
  const pad = span * 0.14;
  const vbMinX = round2(minX - pad);
  const vbMinZ = round2(minZ - pad);
  const vbW = round2(spanX + pad * 2);
  const vbH = round2(spanZ + pad * 2);
  const strokeW = Math.max(0.04, round2(span / 135));
  const fontSize = Math.max(0.24, Math.min(0.46, round2(span / 32)));

  const rooms: BlueprintRoomSvg[] = floorplan.rooms.map((r) => {
    const { cx, cz } = polygonCentroid(r.polygon);
    return {
      id: r.id,
      kind: r.kind,
      name: r.name?.[lang] ?? r.name?.["zh-Hans"] ?? r.name?.en ?? r.id,
      areaM2: Math.round(r.area * 10) / 10,
      points: r.polygon.map((p) => `${round2(p.x)},${round2(p.z)}`).join(" "),
      cx: round2(cx),
      cz: round2(cz),
      fill: BLUEPRINT_ROOM_TINT[r.kind] ?? BLUEPRINT_ROOM_TINT.other,
    };
  });

  const doors: BlueprintSegmentSvg[] = (floorplan.doors ?? []).map((d) => {
    const half = 0.45;
    const dx = Math.cos(d.rad) * half;
    const dz = Math.sin(d.rad) * half;
    return {
      x1: round2(d.x - dx),
      y1: round2(d.z - dz),
      x2: round2(d.x + dx),
      y2: round2(d.z + dz),
    };
  });

  const windows: BlueprintSegmentSvg[] = [];

  const furniture: BlueprintFurnitureSvg[] = [];
  if (placements?.length && catalog) {
    for (const p of placements) {
      const item = catalog.get(p.itemId);
      if (!item || item.shape === "rug") continue;
      const w = p.customSize?.w ?? item.w;
      const d = p.customSize?.d ?? item.d;
      if (w <= 0 || d <= 0) continue;
      furniture.push({
        uid: p.uid,
        x: round2(p.x),
        z: round2(p.z),
        w: round2(w),
        d: round2(d),
        rot: p.rot ?? 0,
      });
    }
  }

  const totalAreaM2 = Math.round(floorplan.rooms.reduce((s, r) => s + r.area, 0) * 10) / 10;

  return {
    hasFloorplan: true,
    viewBox: `${vbMinX} ${vbMinZ} ${vbW} ${vbH}`,
    minX: vbMinX,
    minZ: vbMinZ,
    width: vbW,
    height: vbH,
    strokeW,
    fontSize,
    rooms,
    doors,
    windows,
    furniture,
    totalAreaM2,
    roomCount: floorplan.rooms.length,
  };
}
