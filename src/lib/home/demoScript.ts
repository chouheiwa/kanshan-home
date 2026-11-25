// Pure-TS Interactive Full-Flow Guided Demo Mode script, state machine & deterministic preview enrichment.
// Drives the live 3D/2D/720° Studio workbench step-by-step without mutating saved DB state or firing paid LLM calls.
import { suggestCabinetsForFloorplan } from "./cabinet/presets";
import type { CabinetSettings } from "./cabinet/types";
import { defaultCeilingWallSettings } from "./ceilingWall/presets";
import type { CeilingWallSettings } from "./ceilingWall/types";
import { tr } from "./electric/labels";
import type { LightingMood, LightingSettings } from "./lighting/types";
import { buildThemeTilingSettings } from "./themes/apply";
import { getStyleTheme } from "./themes/presets";
import { optimizeAllOrigins } from "./tiling/optimize";
import type { TilingSettings } from "./tiling/types";
import type { Design, Floorplan, I18n } from "./types";

export type DemoViewport = "design" | "plan" | "panorama" | "photo";
export type DemoRailTool = "home" | "style" | "decor" | "cabinets" | "lighting" | "budget";
export type DemoHomeSubTab = "walls" | "utilities" | "electrical" | "delivery";
export type DemoStyleSubTab = "themes" | "finishes" | "furniture";
export type DemoDecorSubTab = "tiling" | "ceiling_wall" | "openings";
export type DemoBudgetTab = "plan" | "check" | "order" | "tools";

export type DemoHighlightTarget =
  | "viewport-2d"
  | "drawer-style"
  | "drawer-tiling"
  | "drawer-ceiling"
  | "drawer-cabinets"
  | "controls-mep-cutaway"
  | "copilot-720"
  | "topbar-export";

export type DemoStepAction = {
  viewport: DemoViewport;
  activeTool: DemoRailTool | null;
  homeSub?: DemoHomeSubTab;
  styleSub?: DemoStyleSubTab;
  decorSub?: DemoDecorSubTab;
  budgetTab?: DemoBudgetTab;
  cutaway: boolean;
  xray: boolean;
  tour3d?: boolean;
  copilotOpen: boolean;
  /** Sample homeowner prompt shown in the AI Copilot composer — NEVER auto-sent to external LLMs. */
  copilotSamplePrompt?: I18n;
  /** Optional showcase lighting mood applied as a non-destructive preview during the lighting step. */
  lightingMood?: LightingMood;
  highlightTarget: DemoHighlightTarget;
  drawerWide?: boolean;
};

export type DemoStep = {
  id: string;
  stepNumber: number;
  durationMs: number;
  badge: I18n;
  title: I18n;
  narration: I18n;
  spotlightHint: I18n;
  action: DemoStepAction;
};

export type DemoPlaybackState = {
  active: boolean;
  stepIndex: number;
  playing: boolean;
};

export type DemoPreviewOverlays = {
  tiling: TilingSettings;
  cabinets: CabinetSettings;
  ceilingWall: CeilingWallSettings;
  lighting: LightingSettings;
};

export const DEMO_STEPS: readonly DemoStep[] = [
  {
    id: "floorplan-2d",
    stepNumber: 1,
    durationMs: 6500,
    badge: tr("2D Floorplan", "2D 户型精编", "2D 戶型精編", "2D 間取り"),
    title: tr(
      "Smart Floorplan & Precision 2D Layout",
      "智能户型与 2D 精编",
      "智能戶型與 2D 精編",
      "スマート間取りと 2D 精密編集",
    ),
    narration: tr(
      "Start in crisp 2D plan view with exact wall dimensions, compass orientation, and one-click PDF/CAD floorplan import.",
      "在 2D 平面视图中精确核对墙体尺寸、指北针朝向，并支持一键上传 PDF/CAD 户型图快速建模。",
      "在 2D 平面視圖中精確核對牆體尺寸、指北針朝向，並支援一鍵上傳 PDF/CAD 戶型圖快速建模。",
      "2D 平面ビューで壁寸法や方位を正確に確認。PDF/CAD 間取り図のワンクリック取込にも対応します。",
    ),
    spotlightHint: tr(
      "2D Plan · PDF/CAD Import & Wall Dimensions",
      "当前焦点：2D 平面视图 · 户型图上传与尺寸复核",
      "目前焦點：2D 平面視圖 · 戶型圖上傳與尺寸覆核",
      "注目：2D 平面ビュー・PDF/CAD 取込と寸法確認",
    ),
    action: {
      viewport: "plan",
      activeTool: "home",
      homeSub: "walls",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "viewport-2d",
    },
  },
  {
    id: "style-3d",
    stepNumber: 2,
    durationMs: 6500,
    badge: tr("3D Styling", "3D 一键换装", "3D 一鍵換裝", "3D スタイル"),
    title: tr(
      "Live 3D Scene & One-Click Whole-Home Themes",
      "3D 实景与一键整屋换装",
      "3D 實景與一鍵整屋換裝",
      "ライブ 3D とワンクリック全体着せ替え",
    ),
    narration: tr(
      "Switch to interactive 3D and preview coordinated whole-home themes—walls, flooring, cabinets, and furniture update together.",
      "切换 3D 实景画布，在右侧一键预览整屋风格主题，墙地面、定制柜与软装家具联动切换并同步对比造价。",
      "切換 3D 實景畫布，在右側一鍵預覽整屋風格主題，牆地面、訂造櫃與軟裝傢俬聯動切換並同步對比造價。",
      "3D ビューへ切替し、壁・床・収納・家具を連動させるスタイルテーマと概算比較をライブで確認できます。",
    ),
    spotlightHint: tr(
      "Live 3D · 5 Curated Style Themes & Cost Compare",
      "当前焦点：3D 实景 · 五套整屋风格联动换装",
      "目前焦點：3D 實景 · 五套整屋風格聯動換裝",
      "注目：3D ライブ・5種のスタイル比較",
    ),
    action: {
      viewport: "design",
      activeTool: "style",
      styleSub: "themes",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-style",
    },
  },
  {
    id: "tiling-opt",
    stepNumber: 3,
    durationMs: 6500,
    badge: tr("Smart Tiling", "精细排砖", "精細排磚", "タイル割付"),
    title: tr(
      "Precision Tiling & Anti-Sliver Optimization",
      "精细排砖与防废砖寻优",
      "精細排磚與防廢磚尋優",
      "精密タイル割付と端材削減最適化",
    ),
    narration: tr(
      "Inspect per-room tile patterns live in 3D, auto-optimize starting origins to eliminate narrow slivers, and reuse offcuts in the BOM.",
      "3D 实时渲染客餐厅通铺与厨卫砖缝，一键起铺点寻优消除难看窄条砖，并按二维余料复用精准算箱数与美缝。",
      "3D 即時渲染客飯廳通鋪與廚衛磚縫，一鍵起鋪點尋優消除難看窄條磚，並按二維餘料復用精準計箱數與美縫。",
      "3D で床タイル割付を確認しながら、起点を自動最適化して細幅カットを減らし、端材再利用で発注箱数を積算します。",
    ),
    spotlightHint: tr(
      "Hard Decor → Tiling · Origin Optimizer & Offcut BOM",
      "当前焦点：硬装门窗 → 铺砖 · 一键优排省砖与算料",
      "目前焦點：硬裝門窗 → 鋪磚 · 一鍵優排慳磚與算料",
      "注目：内装建具 → タイル・自動最適化と資材積算",
    ),
    action: {
      viewport: "design",
      activeTool: "decor",
      decorSub: "tiling",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-tiling",
    },
  },
  {
    id: "ceiling-wall",
    stepNumber: 4,
    durationMs: 6500,
    badge: tr("Ceiling & Wall", "顶墙硬装", "頂牆硬裝", "天井・壁面"),
    title: tr(
      "Architectural Ceilings & Feature Walls",
      "顶面吊顶与背景墙硬装",
      "頂面吊頂與背景牆硬裝",
      "折り上げ天井とアクセントウォール造作",
    ),
    narration: tr(
      "Configure double-eyelid borders, warm LED coves, curtain boxes, and fluted wood-slat TV walls with automatic clear-height checks.",
      "可视化搭配双眼皮边吊、暗藏线性灯带、双轨窗帘盒与木格栅/悬浮电视背景墙，并自动校核净高与插座避让。",
      "視覺化配搭雙眼皮邊吊、暗藏線性燈帶、雙軌窗簾盒與木格柵/懸浮電視背景牆，並自動校核淨高與插座避讓。",
      "二段ボーダー天井・間接 LED・カーテンボックス・木ルーバー壁を 3D 連動で設計し、天井高とコンセント干渉を確認します。",
    ),
    spotlightHint: tr(
      "Hard Decor → Ceiling & Wall · Double-Eyelid & Fluted Slats",
      "当前焦点：硬装门窗 → 顶墙 · 双眼皮灯槽与木格栅墙",
      "目前焦點：硬裝門窗 → 頂牆 · 雙眼皮燈槽與木格柵牆",
      "注目：内装建具 → 天井壁・二段天井と木ルーバー",
    ),
    action: {
      viewport: "design",
      activeTool: "decor",
      decorSub: "ceiling_wall",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-ceiling",
    },
  },
  {
    id: "cabinets-cutlist",
    stepNumber: 5,
    durationMs: 6500,
    badge: tr("Custom Cabinets", "全屋定制柜", "全屋訂造櫃", "造作収納"),
    title: tr(
      "Parametric Custom Cabinets & 2D Cutlist Pricing",
      "全屋定制柜与板材核价",
      "全屋訂造櫃與板材核價",
      "カスタム収納と板取り・透明見積",
    ),
    narration: tr(
      "Compare showroom projection vs. expanded-area pricing side by side, inspect 2D sheet nesting utilization, and export factory DXF cutlists.",
      "联动 3D 全屋定制柜，一眼看清投影面积 vs 展开面积与工厂拆单直供差价，并自动输出板材利用率与 DXF 开料排料图。",
      "聯動 3D 全屋訂造櫃，一眼睇清投影面積 vs 展開面積與工廠拆單直供差價，並自動輸出板材利用率與 DXF 開料排料圖。",
      "3D 収納と連動し、投影面積・展開面積・工場直販の見積比較から 2D 板取り歩留まり・DXF 出力まで一貫確認できます。",
    ),
    spotlightHint: tr(
      "Custom Cabinets · Projection vs. Expanded Area & DXF Cutlist",
      "当前焦点：定制柜 · 投影/展开避坑核价与 2D 排料图",
      "目前焦點：訂造櫃 · 投影/展開避坑核價與 2D 排料圖",
      "注目：カスタム収納・面積見積比較と 2D 板取り",
    ),
    action: {
      viewport: "design",
      activeTool: "cabinets",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-cabinets",
    },
  },
  {
    id: "lighting-mep",
    stepNumber: 6,
    durationMs: 7000,
    badge: tr("Lighting & MEP", "光影与水电剖视", "光影與水電剖視", "照明・設備透視"),
    title: tr(
      "Lighting, Sun Study & Low-Wall MEP Cutaway",
      "光影日照与水电低墙剖视",
      "光影日照與水電低牆剖視",
      "照明・日照シミュレーションと配管透視",
    ),
    narration: tr(
      "Simulate warm 3000K ambience, seasonal sun penetration, and Lux health while turning on 3D low-wall cutaway + MEP X-ray pipes & wiring.",
      "实时切换 3000K 温馨光影与全年日照热力图，同时开启 3D 低墙剖视与水电透视，冷热水管、强弱电回路一目了然。",
      "即時切換 3000K 溫馨光影與全年日照熱力圖，同時開啟 3D 低牆剖視與水電透視，冷熱水管、強弱電迴路一目了然。",
      "3000K 暖色照明と年間日照・照度マップを再現しつつ、低壁カット＋配管配線 X-Ray 透視で設備ルートを可視化します。",
    ),
    spotlightHint: tr(
      "Active: 3D Low-Wall Cutaway + MEP X-Ray + Warm 3000K",
      "已联动开启：低墙剖视 + 水电透视 + 3000K 光影热力图",
      "已聯動開啟：低牆剖視 + 水電透視 + 3000K 光影熱力圖",
      "連動中：低壁カット＋設備 X-Ray＋3000K 照度マップ",
    ),
    action: {
      viewport: "design",
      activeTool: "lighting",
      cutaway: true,
      xray: true,
      copilotOpen: false,
      lightingMood: "warm_home",
      highlightTarget: "controls-mep-cutaway",
    },
  },
  {
    id: "tour-copilot",
    stepNumber: 7,
    durationMs: 7000,
    badge: tr("720° & AI Copilot", "720° 漫游与 AI", "720° 漫遊與 AI", "720°・AI 副操縦"),
    title: tr(
      "720° Room Tour & Kanshan AI Copilot",
      "720° 沉浸漫游 & 看山 AI 副驾",
      "720° 沉浸漫遊 & 看山 AI 副駕",
      "720° パノラマ散策＆看山 AI コパイロット",
    ),
    narration: tr(
      "Walk room-to-room via interactive 720° hotspots and radar minimap, with Kanshan AI Copilot ready for plain-language redesign prompts.",
      "进入 720° 跨房热点漫游与小地图雷达沉浸看房，同时呼出看山 AI 副驾预览业主自然语言改方案提示词（演示不消耗额度）。",
      "進入 720° 跨房熱點漫遊與小地圖雷達沉浸睇樓，同時呼出看山 AI 副駕預覽業主自然語言改方案提示詞（演示唔消耗額度）。",
      "720° ホットスポット移動とミニマップで室内を散策。AI コパイロットには自然な要望プロンプト例を表示（自動課金なし）。",
    ),
    spotlightHint: tr(
      "720° Hotspots + Minimap · AI Sample Prompt Preview",
      "当前焦点：720° 热点漫游 · AI 副驾示例提问预览",
      "目前焦點：720° 熱點漫遊 · AI 副駕示例提問預覽",
      "注目：720° 散策・AI プロンプトプレビュー",
    ),
    action: {
      viewport: "panorama",
      activeTool: null,
      tour3d: false,
      cutaway: false,
      xray: false,
      copilotOpen: true,
      copilotSamplePrompt: tr(
        "Restyle the living room in Cream Wood with a 3m floating TV wall, 3000K warm cove lights, and keep total budget under 80k.",
        "把客厅改成原木奶油风，配 3 米悬浮电视背景墙和 3000K 暖光灯槽，整屋预算控制在 8 万以内。",
        "把客廳改成原木奶油風，配 3 米懸浮電視背景牆同 3000K 暖光燈槽，整屋預算控制在 8 萬以內。",
        "リビングをクリームウッド調にして、3m フロート TV 壁と 3000K 間接照明を追加し、予算内で最適化してください。",
      ),
      highlightTarget: "copilot-720",
    },
  },
  {
    id: "budget-export",
    stepNumber: 8,
    durationMs: 7500,
    badge: tr("Budget & Delivery", "账本与 6 联图交付", "賬本與 6 聯圖交付", "予算・6枚図面"),
    title: tr(
      "Unified Budget Ledger, Quote Audit & 6-Sheet Pack",
      "全屋统一账本、报价避坑与 6 联施工图交付",
      "全屋統一賬本、報價避坑與 6 聯施工圖交付",
      "統合予算台帳・見積監査と 6 枚施工図パック",
    ),
    narration: tr(
      "Review whole-home costs across hard decor, tiling, cabinets & furniture, audit contractor quotes/contracts, and export the 6-sheet PDF/DXF pack.",
      "回到 3D 实景并核对全屋四大分类统一账本、装修报价/合同避坑审核与 7 阶段验收清单，点击右上角一键交付 6 联施工图与私密分享页。",
      "回到 3D 實景並核對全屋四大分類統一賬本、裝修報價/合約避坑審核與 7 階段驗收清單，點擊右上角一鍵交付 6 聯施工圖與私密分享頁。",
      "内装・タイル・収納・家具の統合予算と見積リスク監査を確認し、右上の出力ボタンから 6 枚施工図 PDF/DXF と共有リンクを出力できます。",
    ),
    spotlightHint: tr(
      "Spotlight: Top-Right Export & Deliver (6-Sheet PDF/DXF + Share)",
      "右上角亮点：交付与导出（6 联施工图 PDF/DXF 与私密分享）",
      "右上角亮點：交付與匯出（6 聯施工圖 PDF/DXF 與私密分享）",
      "注目：右上の「出力・納品」（6枚施工図 PDF/DXF・共有）",
    ),
    action: {
      viewport: "design",
      activeTool: "budget",
      budgetTab: "check",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "topbar-export",
    },
  },
];

export function createInitialDemoState(active = false): DemoPlaybackState {
  return {
    active,
    stepIndex: 0,
    playing: false,
  };
}

export function getDemoStep(index: number): DemoStep {
  const safe = Math.max(0, Math.min(DEMO_STEPS.length - 1, Math.trunc(index)));
  return DEMO_STEPS[safe];
}

export function nextDemoStep(
  state: DemoPlaybackState,
  opts: { wrap?: boolean } = {},
): DemoPlaybackState {
  if (!state.active) return state;
  if (state.stepIndex >= DEMO_STEPS.length - 1) {
    if (opts.wrap) {
      return { ...state, stepIndex: 0 };
    }
    return { ...state, stepIndex: DEMO_STEPS.length - 1, playing: false };
  }
  return { ...state, stepIndex: state.stepIndex + 1 };
}

export function prevDemoStep(state: DemoPlaybackState): DemoPlaybackState {
  if (!state.active) return state;
  return { ...state, stepIndex: Math.max(0, state.stepIndex - 1) };
}

export function jumpToDemoStep(state: DemoPlaybackState, index: number): DemoPlaybackState {
  if (!state.active) return state;
  const clamped = Math.max(0, Math.min(DEMO_STEPS.length - 1, Math.trunc(index)));
  return { ...state, stepIndex: clamped };
}

export function toggleDemoPlay(state: DemoPlaybackState): DemoPlaybackState {
  if (!state.active) return state;
  if (state.playing) {
    return { ...state, playing: false };
  }
  // If already sitting on the final step, pressing Play restarts smoothly from Step 1
  const restartFromZero = state.stepIndex >= DEMO_STEPS.length - 1;
  return {
    ...state,
    stepIndex: restartFromZero ? 0 : state.stepIndex,
    playing: true,
  };
}

export function shouldAutoStartDemo(search: string): boolean {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const v = params.get("demo")?.trim().toLowerCase();
  return v === "1" || v === "true";
}

export function appendDemoQuery(url: string): string {
  const [base, hash] = url.split("#", 2);
  const qIdx = base.indexOf("?");
  const pathname = qIdx >= 0 ? base.slice(0, qIdx) : base;
  const params = new URLSearchParams(qIdx >= 0 ? base.slice(qIdx + 1) : "");
  params.set("demo", "1");
  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ""}${hash !== undefined ? `#${hash}` : ""}`;
}

export function stripDemoQuery(url: string): string {
  const [base, hash] = url.split("#", 2);
  const qIdx = base.indexOf("?");
  if (qIdx < 0) return url;
  const pathname = base.slice(0, qIdx);
  const params = new URLSearchParams(base.slice(qIdx + 1));
  params.delete("demo");
  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ""}${hash !== undefined ? `#${hash}` : ""}`;
}

/**
 * Deterministically builds rich non-destructive in-memory preview presets for tiling, custom cabinets,
 * ceiling/feature walls, and lighting so every single step of Demo Mode renders a vivid, populated 3D/2D scene
 * even on a brand-new or minimally configured design.
 */
export function buildDemoPreviewOverlays(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
): DemoPreviewOverlays {
  const ceilingH = design.ceilingWall?.ceilingHeightM ?? design.electric?.ceilingH ?? 2.6;

  // 1. Tiling: reuse existing if populated, else apply Cream Wood theme tiling + origin optimization
  const hasTiling = Boolean(design.tiling?.rooms && Object.keys(design.tiling.rooms).length > 0);
  let tiling: TilingSettings;
  if (hasTiling && design.tiling) {
    tiling = design.tiling;
  } else {
    const rawTiling = buildThemeTilingSettings(fp, getStyleTheme("cream_wood"));
    tiling = optimizeAllOrigins(fp, rawTiling).settings;
  }

  // 2. Custom Cabinets: reuse existing if populated, else suggest furniture-aware whole-home cabinets
  const hasCabinets = Boolean(design.cabinets?.items && design.cabinets.items.length > 0);
  const cabinets: CabinetSettings =
    hasCabinets && design.cabinets
      ? design.cabinets
      : suggestCabinetsForFloorplan(fp, ceilingH, { placements: design.placements });

  // 3. Ceiling & Feature Walls: reuse existing if both rooms & featureWalls populated, else build furniture/cabinet-aware defaults
  const hasCeilingWall = Boolean(
    design.ceilingWall &&
      Object.keys(design.ceilingWall.rooms ?? {}).length > 0 &&
      (design.ceilingWall.featureWalls?.length ?? 0) > 0,
  );
  const ceilingWall: CeilingWallSettings =
    hasCeilingWall && design.ceilingWall
      ? design.ceilingWall
      : defaultCeilingWallSettings(fp, ceilingH, { placements: design.placements, cabinets });

  // 4. Lighting: showcase warm 3000K golden-hour + heatmap on Step 6, else reuse existing or default warm_home
  const baseLighting: LightingSettings = design.lighting ?? {
    mood: "warm_home",
    season: "equinox",
    hour: 15.5,
    showHeatmap: false,
  };
  const lighting: LightingSettings = step?.action.lightingMood
    ? {
        ...baseLighting,
        mood: step.action.lightingMood,
        season: "summer",
        hour: 16.5,
        showHeatmap: true,
      }
    : baseLighting;

  return { tiling, cabinets, ceilingWall, lighting };
}

/** Non-destructively returns a shallow enriched Design copy for live Demo Mode rendering (never mutates input). */
export function enrichDesignForDemo(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
): Design {
  const overlays = buildDemoPreviewOverlays(fp, design, step);
  return {
    ...design,
    tiling: overlays.tiling,
    cabinets: overlays.cabinets,
    ceilingWall: overlays.ceilingWall,
    lighting: overlays.lighting,
  };
}
