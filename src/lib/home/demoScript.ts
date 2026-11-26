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
import { defaultElectric } from "./electric/settings";
import type { Design, ElectricSettings, Floorplan, I18n } from "./types";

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
  electric?: ElectricSettings;
};

export const DEMO_BILATERAL_LINKS = {
  createHome: "/homes/new",
  factoryPortal: "/factory",
} as const;

export const DEMO_STEPS: readonly DemoStep[] = [
  {
    id: "floorplan-2d",
    stepNumber: 1,
    durationMs: 6500,
    badge: tr("2D HDB Plan", "2D 新加坡组屋户型", "2D 新加坡組屋戶型", "2D HDB 間取り"),
    title: tr(
      "Smart Floorplan & HDB Structural Guardrails",
      "智能户型精编与 HDB 结构规范守卫",
      "智能戶型精編與 HDB 結構規範守衛",
      "スマート間取りと HDB 構造ガイド",
    ),
    narration: tr(
      "Start with a Singapore HDB 4-Room (~90–97 m²) 2D plan: verify exact walls, compass orientation, and Bomb Shelter no-hack zones before importing PDF/CAD.",
      "从新加坡 HDB 四房式（约 90–97 m²）2D 平面起步：核对墙体尺寸、指北朝向与防空壕禁拆区，并支持一键上传 PDF/CAD 户型图建模。",
      "由新加坡 HDB 四房式（約 90–97 m²）2D 平面起步：核對牆體尺寸、指北朝向同防空壕禁拆區，並支援一鍵上傳 PDF/CAD 戶型圖建模。",
      "シンガポール HDB 4-Room（約90–97 m²）の 2D 平面から開始。壁寸法・方位・防空シェルター改修禁止域を確認し PDF/CAD 取込にも対応。",
    ),
    spotlightHint: tr(
      "SG HDB 2D Plan · Structural Check & PDF/CAD Import",
      "当前焦点：2D 户型精编 · HDB 防空壕核查与 CAD 上传",
      "目前焦點：2D 戶型精編 · HDB 防空壕核查與 CAD 上傳",
      "注目：2D 平面・HDB 構造確認と PDF/CAD 取込",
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
    badge: tr("3D Zero-Clipping", "3D 零穿模整屋换装", "3D 零穿模整屋換裝", "3D 干渉ゼロ着せ替え"),
    title: tr(
      "Live 3D Layout: AI Decides Style, Engine Guards Geometry",
      "3D 实景换装：AI 只能决策，引擎守住零穿模与真尺寸",
      "3D 實景換裝：AI 只能決策，引擎守住零穿模與真尺寸",
      "ライブ 3D：AI は提案、寸法と干渉ゼロはエンジンが保証",
    ),
    narration: tr(
      "Preview 5 curated whole-home themes in live 3D. AI proposes styles and furniture pairings while deterministic TypeScript geometry enforces zero wall/cabinet clipping and exact clearances.",
      "切换 3D 实景画布预览 5 套整屋风格主题。核心原则「AI 只能决策，不能算账」：AI 负责风格与搭配决策，确定性几何引擎强制保证零穿模与真实通道净距。",
      "切換 3D 實景畫布預覽 5 套整屋風格主題。核心原則「AI 只能決策，不能算賬」：AI 負責風格配搭，確定性幾何引擎強制保證零穿模與真實淨距。",
      "5 種の全体スタイルをライブ 3D で比較。「AI は判断のみ、計算はコード」の原則で、幾何エンジンが家具の壁干渉ゼロと通路幅を厳密検証します。",
    ),
    spotlightHint: tr(
      "Trusted 3D · AI Decides Style, Engine Enforces Zero-Clipping",
      "当前焦点：3D 实景 · AI 决策风格 + 确定性引擎零穿模校验",
      "目前焦點：3D 實景 · AI 決策風格 + 確定性引擎零穿模校驗",
      "注目：3D ライブ・AI 提案＋決定論エンジン干渉チェック",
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
    badge: tr("Smart Tiling", "精细排砖算料", "精細排磚算料", "タイル割付積算"),
    title: tr(
      "Precision Tiling & Anti-Sliver Deterministic BOM",
      "精细排砖、防废砖寻优与精确算料",
      "精細排磚、防廢磚尋優與精確算料",
      "精密タイル割付・端材再利用 BOM",
    ),
    narration: tr(
      "Inspect per-room tile patterns live in 3D, auto-optimize starting origins to eliminate narrow slivers, and reuse offcuts—every box count and grout tube is calculated by code.",
      "3D 实时渲染客餐厅通铺与厨卫砖缝，一键起铺点寻优消除窄条废砖；所有箱数、美缝组数与余料复用全由确定性算料引擎输出，杜绝拍脑袋估数。",
      "3D 即時渲染客飯廳通鋪與廚衛磚縫，一鍵起鋪點尋優消除窄條廢磚；所有箱數、美縫與餘料復用均由確定性算料引擎輸出。",
      "3D で床タイル割付を確認し起点を自動最適化。発注箱数・目地材・端材再利用まですべて決定論コードで厳密算出します。",
    ),
    spotlightHint: tr(
      "Hard Decor → Tiling · Origin Optimizer & Offcut BOM",
      "当前焦点：硬装门窗 → 铺砖 · 一键优排省砖与精确算料",
      "目前焦點：硬裝門窗 → 鋪磚 · 一鍵優排慳磚與精確算料",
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
    badge: tr("Ceiling & Wall", "顶墙硬装校核", "頂牆硬裝校核", "天井・壁面検証"),
    title: tr(
      "Architectural Ceilings & Fluted Feature Walls",
      "顶面吊顶、木格栅背景墙与净高校核",
      "頂面吊頂、木格柵背景牆與淨高校核",
      "折り上げ天井・木ルーバー壁とクリアランス検証",
    ),
    narration: tr(
      "Configure double-eyelid borders, warm LED coves, curtain boxes, and fluted wood-slat TV walls with automatic clear-height and socket-clearance checks.",
      "可视化搭配双眼皮边吊、暗藏线性灯带、双轨窗帘盒与木格栅悬浮电视墙，程序自动校核层高净距与强弱电插座避让。",
      "視覺化配搭雙眼皮邊吊、暗藏線性燈帶、雙軌窗簾盒與木格柵懸浮電視牆，程式自動校核層高淨距與插座避讓。",
      "二段ボーダー天井・間接 LED・木ルーバー壁を 3D 連動設計し、天井高とコンセント干渉を自動検証します。",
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
    badge: tr("Foshan Cutlist", "佛山定制拆单", "佛山訂造拆單", "仏山工場カット図"),
    title: tr(
      "Foshan 1220×2440 mm Custom Cabinets & 2D Cutlist",
      "全屋定制柜 × 佛山 1220×2440mm 开料拆单",
      "全屋訂造櫃 × 佛山 1220×2440mm 開料拆單",
      "カスタム収納 × 仏山 1220×2440mm 2D 板取り",
    ),
    narration: tr(
      "Compare projection vs. expanded-area quotes side by side, then run deterministic MaxRects/Guillotine 2D sheet nesting (1220×2440 mm, 4 mm saw kerf) ready for Foshan CNC factories.",
      "直连大湾区佛山供应链标准：按 1220×2440 mm 常规大板与 4 mm 锯路损耗运行 MaxRects/Guillotine 二维排料，自动产出用板张数、利用率与工厂 DXF 开料单。",
      "直連大灣區佛山供應鏈標準：按 1220×2440 mm 常規大板與 4 mm 鋸路損耗運行二維排料，自動產出用板張數、利用率與工廠 DXF 開料單。",
      "仏山工場の標準 1220×2440mm 原板・刃幅 4mm で MaxRects/Guillotine 2D ネスティングを実行し、工場向け DXF 加工図を直接出力します。",
    ),
    spotlightHint: tr(
      "Foshan CNC Standard · 1220×2440 mm Cutlist & Utilization %",
      "当前焦点：佛山直连拆单 · 1220×2440mm 排料利用率与 DXF",
      "目前焦點：佛山直連拆單 · 1220×2440mm 排料利用率與 DXF",
      "注目：仏山 CNC 基準・1220×2440mm 板取りと歩留まり",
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
      "光影日照模拟与 3D 水电低墙剖视",
      "光影日照模擬與 3D 水電低牆剖視",
      "照明・日照シミュレーションと配管透視",
    ),
    narration: tr(
      "Simulate warm 3000K ambience, seasonal sun penetration, and Lux health while turning on 3D low-wall cutaway + MEP X-ray pipes & wiring for Singapore 230V Type-G compliance.",
      "实时切换 3000K 温馨光影与全年日照热力图，同时开启 3D 低墙剖视与水电透视，结合新加坡 230V 供电与 HDB 规范核查冷热水管和强弱电回路。",
      "即時切換 3000K 溫馨光影與全年日照熱力圖，同時開啟 3D 低牆剖視與水電透視，核查冷熱水管同強弱電迴路。",
      "3000K 暖色照明・日照マップに加え、低壁カット＋設備 X-Ray 透視で給排水・230V 電気配線を一望できます。",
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
    badge: tr("Trusted AI Copilot", "可信 AI 副驾 · 720°", "可信 AI 副駕 · 720°", "信頼 AI・720°"),
    title: tr(
      "720° Tour & Trusted AI (AI Decides, Never Does Math)",
      "720° 沉浸漫游 & 可信 AI（AI 只能决策，不能算账）",
      "720° 沉浸漫遊 & 可信 AI（AI 只能決策，不能算賬）",
      "720° 散策＆信頼 AI（AI は判断のみ・計算はコード）",
    ),
    narration: tr(
      "Walk room-to-room via 720° hotspots while Kanshan AI Copilot previews plain-language redesign prompts—AI decides intent & tools, while deterministic code computes every dollar and millimetre.",
      "在 720° 跨房热点漫游中预览看山 AI 副驾：AI 负责读懂家庭需求并调用工具，所有尺寸、拆单与到岸价全由确定性代码算定，AI 零编造（演示不消耗额度）。",
      "喺 720° 跨房熱點漫遊中預覽看山 AI 副駕：AI 負責理解需求並呼叫工具，所有尺寸、拆單與到岸價全由確定性程式算定（演示唔消耗額度）。",
      "720° ホットスポット散策と AI コパイロットを同時体験。AI は意図理解とツール選択のみを担い、金額・寸法はすべて決定論コードが算出します。",
    ),
    spotlightHint: tr(
      "Trusted AI · Zero AI-Fabricated Money or Dimensions",
      "当前焦点：720° 漫游 · 可信 AI 分工（演示只读不计费）",
      "目前焦點：720° 漫遊 · 可信 AI 分工（演示唯讀不計費）",
      "注目：720° 散策・信頼 AI 役割分担（閲覧専用）",
    ),
    action: {
      viewport: "panorama",
      activeTool: null,
      tour3d: false,
      cutaway: false,
      xray: false,
      copilotOpen: true,
      copilotSamplePrompt: tr(
        "Restyle the SG 4-Room HDB living room in Cream Wood with a 3m TV wall, 3000K warm coves, and keep landed cost (with 9% GST) under SGD 18,000.",
        "把新加坡四房式客厅改成原木奶油风，配 3 米悬浮电视墙和 3000K 暖光灯槽，含 9% GST 到岸总预算控制在 18,000 新币以内。",
        "把新加坡四房式客廳改成原木奶油風，配 3 米懸浮電視牆同 3000K 暖光燈槽，連 9% GST 到岸總預算控制喺 18,000 新幣以內。",
        "シンガポール 4-Room のリビングをクリームウッド調にし、9% GST 込みの到着総額を SGD 18,000 以内で最適化してください。",
      ),
      highlightTarget: "copilot-720",
    },
  },
  {
    id: "budget-export",
    stepNumber: 8,
    durationMs: 7500,
    badge: tr("Zhihu Trust → Foshan", "知乎核对 → 佛山履约", "知乎核對 → 佛山履約", "知乎照合 → 仏山工場"),
    title: tr(
      "9% GST Landed Ledger, Zhihu Verbatim Gate & Foshan Factory Handoff",
      "9% GST 到岸账本、知乎原话逐字核对 → 直连佛山工厂履约",
      "9% GST 到岸賬本、知乎原話逐字核對 → 直連佛山工廠履約",
      "9% GST 到着台帳・知乎原文照合 → 仏山工場ポータル連携",
    ),
    narration: tr(
      "Verify deterministic landed cost (LCL/FCL + 9% SG GST), inspect the Zhihu verbatim citation gate (blocking hallucinations & ads), then jump straight to the Foshan Factory Portal (/factory) to see the bilateral supply-side fulfillment!",
      "确定性引擎核定海运与 9% 新加坡 GST 到岸账本，知乎信任层逐字核对并拦截未核实/软广引文；点击下方即可切换「佛山工厂工作台」(/factory)，体验出海双边履约闭环。",
      "確定性引擎核定海運與 9% 新加坡 GST 到岸賬本，知乎信任層逐字核對並攔截未核實/軟廣引文；點擊下方即可切換「佛山工廠工作台」(/factory) 體驗雙邊履約閉環。",
      "9% GST 込み到着予算と知乎原文照合ゲート（未検証・広告ブロック）を確認後、下部のボタンから仏山工場ポータル（/factory）へ直接切り替えて双方向フローを体験できます。",
    ),
    spotlightHint: tr(
      "Bilateral Going-Global · Export 6-Sheet Pack or Switch to /factory",
      "出海双边闭环 · 导出 6 联施工图或一键切换佛山工厂工作台 (/factory)",
      "出海雙邊閉環 · 匯出 6 聯施工圖或一鍵切換佛山工廠工作台 (/factory)",
      "越境双方向連携 · 6枚施工図出力または仏山工場（/factory）へ切替",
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

  // 5. MEP X-Ray Step 6 enrichment: guarantee rich strong/weak/AC/water orthogonal routing immediately in Demo Mode
  const electric: ElectricSettings | undefined = step?.action.xray
    ? {
        ...defaultElectric(design.market),
        ...design.electric,
        smartLevel: design.electric?.smartLevel && design.electric.smartLevel !== "none" ? design.electric.smartLevel : "wireless",
        routingMode: design.electric?.routingMode ?? "water_top_elec_floor",
        acType: design.electric?.acType ?? "multi",
      }
    : design.electric;

  return { tiling, cabinets, ceilingWall, lighting, electric };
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
    ...(overlays.electric ? { electric: overlays.electric } : {}),
  };
}
