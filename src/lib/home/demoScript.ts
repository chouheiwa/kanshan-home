// Pure-TS 6-Turn Conversational AI Build-from-Bare-Shell Demo Engine (?demo=1):
// Transforms a bare shell empty apartment (Stage 0) step-by-step across 6 authentic
// Homeowner × AI Agent dialogue turns into a magazine-grade furnished showroom home
// plus open-source MiniMax-H3-Image photoreal rendering & MiniMax-H3 5.17s room walkthrough video,
// with 100% real deterministic engine math (ZERO DB mutations, ZERO external LLM calls,
// ZERO hardcoded fake prices or Zhihu counts).
import {
  DEFAULT_VIDEO_CHAIN_MODE,
  WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL,
  WHOLE_HOUSE_SHOWCASE_CHAPTERS,
  WHOLE_HOUSE_SHOWCASE_DURATION_SEC,
  WHOLE_HOUSE_SHOWCASE_POSTER_URL,
  WHOLE_HOUSE_SHOWCASE_VIDEO_URL,
} from "./aiVideoRenderTypes";
import { checkAccess, checkCompliance, computeBudget } from "./budget";
import { buildCabinetBom } from "./cabinet";
import { suggestCabinetsForFloorplan } from "./cabinet/presets";
import type { CabinetSettings } from "./cabinet/types";
import { findItem } from "./catalog";
import { ceilingWallPlan } from "./ceilingWall";
import { defaultCeilingWallSettings } from "./ceilingWall/presets";
import type { CeilingWallSettings, RoomCeilingConfig } from "./ceilingWall/types";
import { tr } from "./electric/labels";
import { electricalPlan } from "./electric/plan";
import { defaultElectric } from "./electric/settings";
import { analyzeFengshui, applyFengshuiRemedy, type FengshuiReport } from "./fengshui";
import { autoPlace, validate } from "./layout";
import type { LightingMood, LightingSettings } from "./lighting/types";
import { detectMepCrossings } from "./mep/crossings";
import { plumbingPlan } from "./plumbing/plan";
import { checkRules } from "./rules";
import { applyStyleTheme, buildThemeTilingSettings, computeThemeCostBreakdown } from "./themes/apply";
import { getStyleTheme } from "./themes/presets";
import type { StyleThemeId } from "./themes/types";
import { tilingPlan } from "./tiling";
import { optimizeAllOrigins } from "./tiling/optimize";
import type { RoomFloorTiling, TilingSettings } from "./tiling/types";
import type { Design, ElectricSettings, Floorplan, I18n, Lang, Placement } from "./types";

export type DemoViewport = "design" | "plan" | "panorama" | "photo";
export type DemoRailTool = "home" | "style" | "decor" | "cabinets" | "lighting" | "fengshui" | "budget";
export type DemoHomeSubTab = "walls" | "utilities" | "electrical" | "delivery";
export type DemoStyleSubTab = "themes" | "finishes" | "furniture";
export type DemoDecorSubTab = "tiling" | "ceiling_wall" | "openings";
export type DemoBudgetTab = "plan" | "check" | "order" | "tools";

export type DemoDomTarget =
  | "floorplan-panel"
  | "theme-panel"
  | "cabinet-panel"
  | "hardfinish-panel"
  | "lighting-panel"
  | "mep-panel"
  | "fengshui-panel"
  | "trust-ai-panel"
  | "factory-sync-panel"
  | "h3-showcase-stage";

export type DemoHighlightTarget =
  | "viewport-2d"
  | "drawer-style"
  | "drawer-tiling"
  | "drawer-ceiling"
  | "drawer-cabinets"
  | "controls-mep-cutaway"
  | "copilot-720"
  | "topbar-export";

export type DemoAnimationKind =
  | "wall_rise"
  | "style_cycle"
  | "cabinet_doors"
  | "hardfinish_pulse"
  | "sun_sweep"
  | "mep_circuits"
  | "trusted_ai_walkthrough"
  | "hero_orbit"
  | "minimax_h3_showcase";

export type DemoCameraTarget = {
  /** Normalized offset from home center (cx, cy, cz) scaled by home bounding span */
  pos: [number, number, number];
  /** Normalized look-at offset from home center (cx, cy, cz) scaled by home bounding span */
  lookAt: [number, number, number];
  /** Optional starting pose for an opening reveal glide */
  introPos?: [number, number, number];
  introLookAt?: [number, number, number];
  /** Gentle continuous showcase orbit around lookAt in degrees/second (pauses if user drags) */
  slowOrbitDegPerSec?: number;
  /** Fly-to transition duration in ms (default ~1100ms) */
  transitionMs?: number;
  /** Optional smart focus hint for framing specific 3D features cleanly on any floorplan */
  focusHint?: "center" | "living" | "cabinet" | "window";
};

export type DemoStepAction = {
  viewport: DemoViewport;
  activeTool: DemoRailTool | null;
  homeSub?: DemoHomeSubTab;
  styleSub?: DemoStyleSubTab;
  decorSub?: DemoDecorSubTab;
  budgetTab?: DemoBudgetTab;
  cutaway: boolean;
  xray: boolean;
  fengshuiOverlay?: boolean;
  cabinetDoorsOpen?: boolean;
  tour3d?: boolean;
  copilotOpen: boolean;
  /** Sample homeowner prompt — NEVER auto-sent to external LLMs during scripted demo. */
  copilotSamplePrompt?: I18n;
  /** Optional showcase lighting mood applied as a non-destructive preview. */
  lightingMood?: LightingMood;
  highlightTarget: DemoHighlightTarget;
  domTarget: DemoDomTarget;
  animation: DemoAnimationKind;
  drawerWide?: boolean;
};

export type DemoPacingSpeed = "1x" | "2x" | "instant";

export type DemoTurnPhase = "typing" | "thinking" | "tools" | "replying" | "done";

export type DemoH3ShowcaseStage = "none" | "h3_image" | "h3_video";

export type DemoVisualStage = {
  /** Which turn (0..6) the 3D scene represents */
  turn: DemoTurnNumber;
  /** Number of tools completed inside `turn` (0..N; >= N means full turn applied) */
  completedTools: number;
  /** Whether 3D MEP glass X-Ray should be active at this sub-stage */
  xray: boolean;
  /** Whether 3D Spatial Fengshui overlay should be active at this sub-stage */
  fengshuiOverlay: boolean;
  /** Whether 3D custom cabinet doors should animate open at this sub-stage */
  cabinetDoorsOpen: boolean;
  /** Sub-stage for Turn 6 MiniMax-H3 cinema showcase ("none" | "h3_image" | "h3_video") */
  h3ShowcaseStage: DemoH3ShowcaseStage;
};

/** Pre-rendered authentic open-source MiniMax-H3-Image & MiniMax-H3 FL2VA Whole-House assets bundled in public/demos/. */
export const DEMO_H3_SHOWCASE_ASSETS = {
  input3dUrl: WHOLE_HOUSE_SHOWCASE_3D_INPUT_URL,
  h3ImageUrl: WHOLE_HOUSE_SHOWCASE_POSTER_URL,
  h3VideoUrl: WHOLE_HOUSE_SHOWCASE_VIDEO_URL,
  videoDurationSec: WHOLE_HOUSE_SHOWCASE_DURATION_SEC,
  chainMode: DEFAULT_VIDEO_CHAIN_MODE,
  chapters: WHOLE_HOUSE_SHOWCASE_CHAPTERS,
  imageResolution: "1536×896",
  videoResolution: "960×544",
  videoFps: 24,
  audioSampleRateKhz: 32,
} as const;

export type DemoToolCallPill = {
  id: string;
  /** Exact deterministic tool call signature displayed in the AI tool pill (e.g. `set_style("cream_wood")`). */
  code: string;
  label: I18n;
  /** Concise live status subtext displayed while this tool is actively executing */
  runningHint: I18n;
  /** Authentic execution duration at 1x speed (~800-950ms) */
  durationMs: number;
};

export type DemoTurnNumber = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DemoStep = {
  id: string;
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
  durationMs: number;
  /** Compact pill label in the 6-turn stepper bar */
  turnLabel: I18n;
  /** Visual state transition tag (e.g. "毛坯 → 精装硬装") */
  stageTransition: I18n;
  badge: I18n;
  title: I18n;
  narration: I18n;
  liveActionPill: I18n;
  spotlightCallout: I18n;
  spotlightHint: I18n;
  /** Authentic homeowner prompt bubble for this conversational turn */
  userPrompt: I18n;
  /** Authentic spatial & engineering reasoning lines streamed during Phase 2 ("thinking") */
  thinkingSteps: readonly I18n[];
  /** Thinking duration at 1x speed (~1500-2000ms) */
  thinkingDurationMs: number;
  /** Real deterministic tool calls executed sequentially by the AI agent on this turn */
  toolCalls: readonly DemoToolCallPill[];
  /** Concise AI reply template interpolated strictly with real deterministic engine metrics */
  aiReplyTemplate: I18n;
  /** Honest Trusted AI deterministic audit line */
  auditNote: I18n;
  cameraTarget: DemoCameraTarget;
  action: DemoStepAction;
};

export type DemoAct = DemoStep;

export type DemoPlaybackState = {
  active: boolean;
  /** -1 = Stage 0 Bare Shell Empty Apartment (毛坯空房); 0..5 = Dialogue Turn 1..6 */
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

export type DemoEnrichOverrides = {
  themeId?: StyleThemeId;
  lightingHour?: number;
  coveBoost?: boolean;
  /** Explicit conversational turn override (0 = bare shell, 1..6 = cumulative turn state). */
  conversationalTurn?: DemoTurnNumber;
};

export type DemoTrustedAiStage = {
  stepNum: 1 | 2 | 3;
  badge: I18n;
  title: I18n;
  detail: I18n;
  metric: I18n;
};

export type DemoAgentScenarioId = "intro_full" | "style_wabi" | "open_cabinets" | "mep_xray";

export type DemoAgentToolStep = {
  id: string;
  label: I18n;
  /** Deterministic 3D scene side-effect applied in-memory when this tool step fires (ZERO DB writes). */
  effect?: "none" | "theme_modern" | "theme_wabi" | "open_cabinets" | "enable_xray" | "focus_trust";
  startMs: number;
  doneMs: number;
};

export type DemoAgentScenario = {
  id: DemoAgentScenarioId;
  buttonLabel?: I18n;
  userPrompt: I18n;
  tools: readonly DemoAgentToolStep[];
  replyMs: number;
  assistantReply: I18n;
  auditDecision: I18n;
  auditEngine: I18n;
};

export type DemoHandoverSuggestion = {
  id: string;
  label: I18n;
  prompt: I18n;
};

/** Pre-populated follow-up chips shown when the judge clicks「立即接管真 AI 副驾」and takes over the live AI chat. */
export const DEMO_HANDOVER_SUGGESTIONS: readonly DemoHandoverSuggestion[] = [
  {
    id: "restyle-japandi",
    label: tr("Try Japandi Wabi-Sabi & compare budget", "换成「日式侘寂风」对比预算", "換成「日式侘寂風」對比預算", "ジャパンディ侘び寂びに変更して予算比較"),
    prompt: tr(
      "Keep all current furniture & cabinets, restyle this home into Japandi Wabi-Sabi and tell me the exact budget difference.",
      "保留现有家具和定制柜，帮我把这套方案换成「日式侘寂风」并告诉我精准预算差额。",
      "保留現有傢俬和訂造櫃，幫我把這套方案換成「日式侘寂風」並告訴我精準預算差額。",
      "現在の家具と造作収納を保ったまま「ジャパンディ侘び寂び」へ変更し、予算差額を教えてください。",
    ),
  },
  {
    id: "kids-room-study",
    label: tr("Convert Bed 2 into kids room + study desk", "把次卧改成儿童房 + 书桌", "把次臥改成兒童房 + 書桌", "セカンド寝室を子ども部屋＋書斎に"),
    prompt: tr(
      "Redesign the secondary bedroom into a kids study room with zero walkway clipping and recalculate the landed budget.",
      "帮我把次卧改造成带书桌的儿童学习房，保证过道零穿模并重新核定到岸总价。",
      "幫我把次臥改造成帶書桌的兒童學習房，保證過道零穿模並重新核定到岸總價。",
      "セカンド寝室をデスク付きの子ども部屋へ変更し、動線干渉ゼロで到着総額を再計算してください。",
    ),
  },
  {
    id: "trim-budget-15pct",
    label: tr("Trim 15% off Foshan direct budget", "总预算再压降 15%（保留核心柜）", "總預算再壓降 15%（保留核心櫃）", "仏山直採予算を15%圧縮（収納維持）"),
    prompt: tr(
      "Trim about 15% from the total landed budget while keeping custom cabinets and wet-zone fixtures intact.",
      "在不减配定制柜和厨卫洁具的前提下，帮我把总预算优化压降 15% 左右并列出替换清单。",
      "在不減配訂造櫃和廚衛潔具的前提下，幫我把總預算優化壓降 15% 左右並列出替換清單。",
      "造作収納と水回りを維持したまま総予算を約15%圧縮し、代替リストを提案してください。",
    ),
  },
] as const;

export const DEMO_BARE_SHELL_META = {
  id: "stage-0-bare-shell",
  stepNumber: 0 as const,
  badge: tr("Stage 0 · Bare Shell", "第 0 幕 · 毛坯空房", "第 0 幕 · 毛坯空房", "第0幕 · スケルトン空室"),
  title: tr(
    "Bare Shell Empty Apartment — Ready for 6-Turn AI Conversation",
    "毛坯空房初始态：准备通过 6 轮对话装成精装样板间并生成实景视频",
    "毛坯空房初始態：準備透過 6 輪對話裝成精裝樣板間並生成實景影片",
    "スケルトン空室：6ターンのAI対話でモデルルーム＆実景動画まで完成",
  ),
  summary: tr(
    "Raw concrete floor · unpainted plaster walls · no ceiling drop · 0 furniture · 0 custom cabinets. Watch the AI Agent build the whole home live in 3D, then render a MiniMax-H3-Image still & 5.17s walkthrough video.",
    "当前 3D 为真实毛坯空房（水泥灰地坪 · 原坯墙面 · 无吊顶 · 0 家具 · 0 定制柜）。点下方按钮，看业主与 AI 通过 6 轮对话一步步落地精装样板间、佛山算账并直出 MiniMax-H3 实景图与漫游视频。",
    "目前 3D 為真實毛坯空房（水泥灰地坪 · 原坯牆面 · 無假天花 · 0 傢俬 · 0 訂造櫃）。點下方按鈕，看業主與 AI 透過 6 輪對話一步步落地精裝樣板間並直出 MiniMax-H3 實景圖與漫遊影片。",
    "現在の3Dはコンクリート床・無塗装壁・天井造作なし・家具0点の空室状態です。6ターンのAI対話で精装3DからMiniMax-H3実写パース＆実景動画まで一気に完成させます。",
  ),
  startCta: tr(
    "Send Turn 1 Prompt · Hard Finishes & Ceiling",
    "发送第 1 轮对话 · 定硬装基调与悬浮吊顶",
    "發送第 1 輪對話 · 定硬裝基調與懸浮吊頂",
    "第1ターンを送信 · 内装ベースと天井を決定",
  ),
  cameraTarget: {
    introPos: [0.02, 1.54, 0.06] as [number, number, number],
    introLookAt: [0, 0, 0] as [number, number, number],
    pos: [0.64, 0.86, 0.86] as [number, number, number],
    lookAt: [0, 0.04, 0] as [number, number, number],
    slowOrbitDegPerSec: 2.2,
    transitionMs: 1200,
    focusHint: "center" as const,
  } satisfies DemoCameraTarget,
} as const;

export const DEMO_AGENT_SCENARIOS: readonly DemoAgentScenario[] = [
  {
    id: "intro_full",
    userPrompt: tr(
      "For our 3-generation 97m² HDB, restyle the home in Modern Minimalist, open the custom cabinets to check Foshan cutlists, and verify 9% GST landed cost with Zhihu pitfall checks.",
      "三代同堂入住，请帮我把全屋换成「现代极简」风、打开定制柜看看内部开料，并核定 9% GST 到岸价与知乎避坑",
      "三代同堂入住，請幫我把全屋換成「現代極簡」風、打開訂造櫃睇內部開料，並核定 9% GST 到岸價與知乎避坑",
      "三世代向けの住まいにモダンミニマルへ変更し、造作収納の扉を開けて仏山板取りを確認、9% GST込総額と知乎の注意点も検証してください",
    ),
    tools: [
      {
        id: "family-guard",
        label: tr("Read household & 0-clipping guardrails", "读取家庭画像与防穿模约束", "讀取家庭畫像與防穿模約束", "家族構成・干渉ゼロ制約を読込"),
        effect: "none",
        startMs: 400,
        doneMs: 900,
      },
      {
        id: "restyle-modern",
        label: tr("1-Click Restyle: Modern Minimalist", "一键整屋换装：现代极简", "一鍵整屋換裝：現代極簡", "全室着せ替え：モダンミニマル"),
        effect: "theme_modern",
        startMs: 900,
        doneMs: 1500,
      },
      {
        id: "cabinets-cnc",
        label: tr("Custom cabinets & 1220×2440 CNC cutlist", "定制柜方案与 1220×2440 开料核定", "訂造櫃方案與 1220×2440 開料核定", "造作収納＆1220×2440板取り検算"),
        effect: "open_cabinets",
        startMs: 1500,
        doneMs: 2100,
      },
      {
        id: "gst-zhihu",
        label: tr("Deterministic 9% GST + Zhihu verbatim gate", "确定性核算 9% GST 到岸价 + 知乎原话核对", "確定性核算 9% GST 到岸價 + 知乎原話核對", "9% GST確定計算＋知乎原文照合"),
        effect: "focus_trust",
        startMs: 2100,
        doneMs: 2600,
      },
    ],
    replyMs: 2800,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine (no live LLM) — switched 3D to **Modern Minimalist** and opened **{cabCount} custom cabinets**:\n- **Landed total (incl. 9% GST)**: **{total}** ({delta} vs baseline), **0 clipping** across every walkway\n- **Foshan CNC 1220×2440 mm**: **{boards} sheets** · **{yieldPct}% utilization**\n- **Zhihu Verbatim Gate**: {zhihuGateSummary}",
      "已按真实引擎计算并演示完成 **「现代极简」整屋换装**，并打开 **{cabCount} 组 3D 定制柜门** 方便检查内部格局（演示回放 · 数值来自真实确定性引擎，非实时大模型）：\n- **含 9% GST 到岸总价**：**{total}**（较原方案 {delta}），全屋通道 **0 穿模碰撞**\n- **佛山 1220×2440 开料**：确定性算法核定 **{boards} 张大板** · 利用率 **{yieldPct}%**\n- **知乎信任层逐字核对**：{zhihuGateSummary}",
      "已按真實引擎計算並演示完成 **「現代極簡」整屋換裝**，並打開 **{cabCount} 組 3D 訂造櫃門** 檢查內部格局（演示回放 · 數值來自真實確定性引擎，非即時大模型）：\n- **含 9% GST 到岸總價**：**{total}**（較原方案 {delta}），全屋通道 **0 穿模碰撞**\n- **佛山 1220×2440 開料**：確定性算法核定 **{boards} 張大板** · 利用率 **{yieldPct}%**\n- **知乎信任層逐字核對**：{zhihuGateSummary}",
      "実決定論エンジンによる計算・デモ再生を完了しました（ライブLLM未使用）— **モダンミニマル**へ切替え、**{cabCount}基の造作収納扉を開放**：\n- **9% GST込到着総額**：**{total}**（基準比 {delta}）・全通路**干渉0件**\n- **仏山1220×2440板取り**：**{boards}枚**・歩留まり**{yieldPct}%**\n- **知乎原文照合ゲート**：{zhihuGateSummary}",
    ),
    auditDecision: tr(
      "Demo Replay Script: Modern Minimalist + 3-gen layout (clone to run live AI)",
      "演示回放脚本：现代极简风格 + 三代同堂动线（克隆独立屋可用真实 AI 运行）",
      "演示回放腳本：現代極簡風格 + 三代同堂動線（複製獨立屋可用真實 AI 執行）",
      "デモ再生スクリプト：モダンミニマル＋三世代動線（複製して実AI実行可）",
    ),
    auditEngine: tr(
      "Deterministic Engine: {total} · {boards} sheets ({yieldPct}%) · 0 clipping · {zhihuGateShort}",
      "真实引擎核定：{total} · {boards} 张板 ({yieldPct}%) · 0 穿模 · {zhihuGateShort}",
      "真實引擎核定：{total} · {boards} 張板 ({yieldPct}%) · 0 穿模 · {zhihuGateShort}",
      "決定論エンジン検算：{total} · {boards}枚({yieldPct}%) · 干渉0 · {zhihuGateShort}",
    ),
  },
  {
    id: "style_wabi",
    buttonLabel: tr(
      "Restyle to Japandi Wabi-Sabi & compare cost",
      "帮我换成「日式侘寂风」并对比造价",
      "幫我換成「日式侘寂風」並對比造價",
      "「ジャパンディ侘び寂び」に変更して予算比較",
    ),
    userPrompt: tr(
      "Restyle the whole home to Japandi Wabi-Sabi and compare the exact budget difference.",
      "帮我换成「日式侘寂风」并对比造价",
      "幫我換成「日式侘寂風」並對比造價",
      "全室を「ジャパンディ侘び寂び」スタイルに変更して予算差額を比較してください",
    ),
    tools: [
      {
        id: "wabi-apply",
        label: tr("1-Click Restyle: Japandi Wabi-Sabi", "一键整屋换装：日式侘寂风", "一鍵整屋換裝：日式侘寂風", "全室着せ替え：ジャパンディ侘び寂び"),
        effect: "theme_wabi",
        startMs: 300,
        doneMs: 900,
      },
      {
        id: "wabi-cost",
        label: tr("Deterministic budget delta & 9% GST", "确定性对比整屋造价差额", "確定性對比整屋造價差額", "決定論エンジンで差額・9% GST検算"),
        effect: "none",
        startMs: 900,
        doneMs: 1450,
      },
    ],
    replyMs: 1650,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — switched 3D to **Japandi Wabi-Sabi**:\n- **New landed total**: **{total}** (**{delta}** vs baseline)\n- **Clearances**: All furniture & cabinet doors verified **0 clipping**",
      "已按真实引擎计算并演示完成 **「日式侘寂风」** 切换：\n- **换装后到岸总价**：**{total}**（较基准方案 **{delta}**）\n- **几何校验**：全屋软装与柜门动线 **0 穿模碰撞**",
      "已按真實引擎計算並演示完成 **「日式侘寂風」** 切換：\n- **換裝後到岸總價**：**{total}**（較基準方案 **{delta}**）\n- **幾何校驗**：全屋軟裝與櫃門動線 **0 穿模碰撞**",
      "実決定論エンジンによる計算・デモ再生を完了しました — **ジャパンディ侘び寂び**へ切替：\n- **変更後到着総額**：**{total}**（基準比 **{delta}**）\n- **干渉検証**：家具・収納扉のクリアランス **干渉0件**",
    ),
    auditDecision: tr(
      "Demo Replay Script: Japandi Wabi-Sabi PBR palette",
      "演示回放脚本：日式侘寂亚麻肌理 + 2700K 搭配",
      "演示回放腳本：日式侘寂亞麻肌理 + 2700K 配搭",
      "デモ再生スクリプト：侘び寂びリネン調＋2700K配色",
    ),
    auditEngine: tr(
      "Code Verified: {total} ({delta}) · 0 clipping",
      "程序核定：{total}（差额 {delta}）· 0 穿模",
      "程式核定：{total}（差額 {delta}）· 0 穿模",
      "コード検算：{total}（差額 {delta}）· 干渉0",
    ),
  },
  {
    id: "open_cabinets",
    buttonLabel: tr(
      "Open all 3D cabinet doors & check Foshan CNC cutlist",
      "打开全部 3D 定制柜门看内部结构和佛山开料",
      "打開全部 3D 訂造櫃門睇內部結構同佛山開料",
      "全3D収納扉を開けて内部と仏山CNC板取りを確認",
    ),
    userPrompt: tr(
      "Open all 3D custom cabinet doors to show internal layout and Foshan 1220×2440 CNC cutlist.",
      "打开全部 3D 定制柜门看内部结构和佛山开料",
      "打開全部 3D 訂造櫃門睇內部結構同佛山開料",
      "3D造作収納の扉をすべて開けて内部構造と仏山1220×2440板取りを教えてください",
    ),
    tools: [
      {
        id: "cab-open",
        label: tr("Animate 3D cabinet doors & drawers open", "联动打开全屋 3D 定制柜门与抽屉", "聯動打開全屋 3D 訂造櫃門與抽屜", "3D収納扉・引出しをアニメーション開放"),
        effect: "open_cabinets",
        startMs: 300,
        doneMs: 900,
      },
      {
        id: "cab-nest",
        label: tr("Run Foshan 1220×2440 MaxRects nesting", "运行佛山 1220×2440 二维开料排板", "運行佛山 1220×2440 二維開料排板", "仏山1220×2440 2Dネスティング実行"),
        effect: "none",
        startMs: 900,
        doneMs: 1450,
      },
    ],
    replyMs: 1650,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — opened **{cabCount} custom cabinets** in 3D:\n- **Foshan 1220×2440 mm boards (4 mm kerf)**: **{boards} sheets** · **{yieldPct}% utilization**\n- **Anti-pitfall check**: Auto straightener bars added for tall doors >2.2 m, 9 mm dado back panel locked",
      "已按真实引擎计算并演示完成：打开全屋 **{cabCount} 组 3D 定制柜门与抽屉**：\n- **佛山 1220×2440mm 大板（4mm 锯路）**：确定性排料 **{boards} 张板** · 板材利用率 **{yieldPct}%**\n- **防坑核验**：>2.2m 高门自动配拉直器，锁定 9mm 插槽背板杜绝偷工减料",
      "已按真實引擎計算並演示完成：打開全屋 **{cabCount} 組 3D 訂造櫃門與抽屜**：\n- **佛山 1220×2440mm 大板（4mm 鋸路）**：確定性排料 **{boards} 張板** · 利用率 **{yieldPct}%**\n- **防坑核驗**：>2.2m 高門自動配拉直器，鎖定 9mm 插槽背板",
      "実決定論エンジンによる計算・デモ再生を完了しました — **{cabCount}基の3D造作収納扉を開放**：\n- **仏山1220×2440mm原板（刃幅4mm）**：**{boards}枚**・歩留まり**{yieldPct}%**\n- **防坑チェック**：高さ2.2m超扉に反り止め金具自動追加・9mm溝入れ背板仕様",
    ),
    auditDecision: tr(
      "Demo Replay Script: Open doors & run CNC cutlist",
      "演示回放脚本：展开柜门 + 佛山开料拆单",
      "演示回放腳本：展開櫃門 + 佛山開料拆單",
      "デモ再生スクリプト：扉開放＋仏山CNC板取り実行",
    ),
    auditEngine: tr(
      "Code Verified: {cabCount} units · {boards} sheets · {yieldPct}% yield",
      "程序核定：{cabCount} 组柜 · {boards} 张 1220×2440 大板 · 利用率 {yieldPct}%",
      "程式核定：{cabCount} 組櫃 · {boards} 張 1220×2440 大板 · 利用率 {yieldPct}%",
      "コード検算：{cabCount}基 · {boards}枚 · 歩留まり{yieldPct}%",
    ),
  },
  {
    id: "mep_xray",
    buttonLabel: tr(
      "Switch to MEP X-Ray & inspect conduits/bridges",
      "切到水电透视检查强弱电走线和过桥弯",
      "切到水電透視檢查強弱電走線同過橋彎",
      "設備X-Ray透視へ切替えて配線と過橋を確認",
    ),
    userPrompt: tr(
      "Switch to 3D MEP X-Ray mode to inspect strong/weak power conduits and crossing bridges.",
      "切到水电透视检查强弱电走线和过桥弯",
      "切到水電透視檢查強弱電走線同過橋彎",
      "3D設備X-Ray透視に切替えて強弱電配線と過橋シールドを確認してください",
    ),
    tools: [
      {
        id: "mep-ghost",
        label: tr("Engage 3D glass X-Ray & orthogonal routing", "开启 3D 墙体玻璃透视与横平竖直走线", "開啟 3D 牆體玻璃透視與橫平豎直走線", "3Dガラス透過X-Ray＆直交ルーティング起動"),
        effect: "enable_xray",
        startMs: 300,
        doneMs: 900,
      },
      {
        id: "mep-audit",
        label: tr("Verify 300mm foil shields & sloped drainage", "核查 300mm 锡箔屏蔽过桥弯与排水坡度", "核查 300mm 錫箔屏蔽過橋彎與排水坡度", "300mmアルミ箔シールド過橋・排水勾配検証"),
        effect: "none",
        startMs: 900,
        doneMs: 1450,
      },
    ],
    replyMs: 1650,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — 3D **MEP X-Ray** active:\n- **Electrical circuits**: **{circuits} independent circuits** routed orthogonally from the DB panel\n- **Anti-interference audit**: **{bridges} strong/weak crossing bridges** wrapped with **300 mm silver aluminum foil shielding**",
      "已按真实引擎计算并演示完成：**3D 水电玻璃透视**：\n- **强弱电分路**：从 DB 配电箱出发横平竖直生成 **{circuits} 条独立回路**\n- **施工避坑核查**：自动识别 **{bridges} 处强弱电交叉** 并加装过桥弯 + **300mm 锡箔屏蔽**",
      "已按真實引擎計算並演示完成：**3D 水電玻璃透視**：\n- **強弱電分路**：從 DB 配電箱出發橫平豎直生成 **{circuits} 條獨立迴路**\n- **施工避坑核查**：自動識別 **{bridges} 處強弱電交叉** 並加裝過橋彎 + **300mm 錫箔屏蔽**",
      "実決定論エンジンによる計算・デモ再生を完了しました — **3D設備X-Ray透過**：\n- **独立回路**：分電盤から直交配線で**{circuits}回路**を自動生成\n- **干渉対策監査**：強弱電交差**{bridges}箇所**に過橋＋**300mmアルミ箔シールド**を自動適用",
    ),
    auditDecision: tr(
      "Demo Replay Script: Activate 3D MEP X-Ray inspection",
      "演示回放脚本：开启 3D 水电透视并执行工艺核查",
      "演示回放腳本：開啟 3D 水電透視並執行工藝核查",
      "デモ再生スクリプト：3D設備X-Ray透視・施工監査を起動",
    ),
    auditEngine: tr(
      "Code Verified: {circuits} circuits · {bridges} shielded bridges · 300mm foil",
      "程序核定：{circuits} 条回路 · {bridges} 处过桥弯 · 300mm 锡箔屏蔽",
      "程式核定：{circuits} 條迴路 · {bridges} 處過橋彎 · 300mm 錫箔屏蔽",
      "コード検算：{circuits}回路 · 過橋{bridges}箇所 · 300mmアルミ箔",
    ),
  },
] as const;

export const DEMO_INTERACTIVE_AGENT_COMMANDS: readonly DemoAgentScenario[] = DEMO_AGENT_SCENARIOS.filter(
  (s) => s.id !== "intro_full",
);

export function getDemoAgentScenario(id: DemoAgentScenarioId): DemoAgentScenario {
  return DEMO_AGENT_SCENARIOS.find((s) => s.id === id) ?? DEMO_AGENT_SCENARIOS[0];
}

const DEMO_TEMPLATE_FALLBACKS: Record<string, string> = {
  zhihuGateSummary: "离线核验闸门自检",
  zhihuGateShort: "离线核验闸门自检",
};

export function interpolateDemoTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (vars[k] !== undefined) return String(vars[k]);
    if (DEMO_TEMPLATE_FALLBACKS[k] !== undefined) return DEMO_TEMPLATE_FALLBACKS[k];
    return `{${k}}`;
  });
}

export const DEMO_BILATERAL_LINKS = {
  createHome: "/homes/new",
  factoryPortal: "/factory",
} as const;

export const DEMO_STYLE_CYCLE_IDS: readonly StyleThemeId[] = [
  "cream_wood",
  "modern_minimal",
  "japandi_wabi",
] as const;

export const DEMO_SUN_SWEEP_KEYFRAMES: readonly { hour: number; label: I18n }[] = [
  { hour: 9.0, label: tr("09:00 Morning Sun", "09:00 晨光入室", "09:00 晨光入室", "09:00 朝の光") },
  { hour: 13.5, label: tr("13:30 Midday Peak", "13:30 午后采光", "13:30 午後採光", "13:30 昼下がり") },
  { hour: 17.5, label: tr("17:30 Golden Sunset", "17:30 日落余晖", "17:30 日落餘暉", "17:30 夕暮れ") },
  { hour: 20.0, label: tr("20:00 Warm 3000K Home", "20:00 归家暖光", "20:00 歸家暖光", "20:00 帰宅3000K暖光") },
] as const;

export const DEMO_TRUSTED_AI_STAGES: readonly DemoTrustedAiStage[] = [
  {
    stepNum: 1,
    badge: tr("Step 1 · AI Intent", "① AI 理解需求", "① AI 理解需求", "① AI 意図理解"),
    title: tr(
      "AI parses family needs & spatial constraints",
      "三代同堂 + 新加坡 HDB 97㎡ + 防穿模",
      "三代同堂 + 新加坡 HDB 97㎡ + 防穿模",
      "三世代同居 + HDB 97㎡ + 干渉ゼロ制約",
    ),
    detail: tr(
      "AI translates natural-language lifestyle needs into structured tool calls — never guessing dimensions or prices.",
      "看山 AI 读懂家庭成员动线与风格偏好，仅做方案决策与工具调度，绝不拍脑袋估尺寸或报假价。",
      "看山 AI 讀懂家庭動線與風格偏好，僅作方案決策與工具調度，絕不憑空估尺寸或報價。",
      "自然言語の要望を構造化ツール呼出に変換。寸法や金額をAIが推測することは一切ありません。",
    ),
    metric: tr("Intent locked · 0 hallucinations", "需求已结构化 · 仅做决策", "需求已結構化 · 僅作決策", "意図抽出完了 · 判断専任"),
  },
  {
    stepNum: 2,
    badge: tr("Step 2 · Deterministic Engine", "② 确定性引擎核定", "② 確定性引擎核定", "② 決定論エンジン検算"),
    title: tr(
      "9% GST Landed Ledger + 0 Clipping + Foshan Cutlist",
      "9% GST 到岸价 + 0 碰撞 + 佛山 1220×2440 开料单",
      "9% GST 到岸價 + 0 碰撞 + 佛山 1220×2440 開料單",
      "9% GST到着総額 + 干渉0件 + 仏山1220×2440板取り",
    ),
    detail: tr(
      "TypeScript geometry & pricing engines compute every millimetre, LCL/FCL freight, 9% GST, and CNC board yield.",
      "金额、运费、9% GST 与 3D 零穿模净距 100% 由程序代码算定，AI 零编造任何金额与尺寸。",
      "金額、運費、9% GST 與 3D 零穿模淨距 100% 由程式算定，AI 零編造任何金額與尺寸。",
      "寸法・LCL海上輸送・9% GST・CNC板取り歩留まりまで全て決定論コードが厳密計算します。",
    ),
    metric: tr("0 collisions · 100% code-verified", "0 穿模 · AI 零编造金额尺寸", "0 穿模 · AI 零編造金額尺寸", "干渉0 · 100%コード検算"),
  },
  {
    stepNum: 3,
    badge: tr("Step 3 · Zhihu Trust Layer", "③ 知乎信任层核对", "③ 知乎信任層核對", "③ 知乎トラスト照合"),
    title: tr(
      "Verbatim Quote Gate · Unverified & Ad Claims Blocked",
      "离线核验闸门自检 / 实时知乎逐字原话核对",
      "離線核驗閘門自檢 / 即時知乎逐字原話核對",
      "原文完全一致照合ゲート · 未検証・広告を自動遮断",
    ),
    detail: tr(
      "Every homeowner pitfall warning is verified verbatim against original Zhihu answers; unverified claims & promo ads are dropped automatically.",
      "每条装修避坑经验必须与知乎原答逐字匹配方可展示，未核实引文与引流软广自动拦截并留痕审计。",
      "每條裝修避坑經驗必須與知乎原答逐字匹配方可展示，未核實引文與軟廣自動攔截並留痕。",
      "全ての体験談は知乎原文と逐語照合し、根拠のない引用や宣伝広告はゲートで自動遮断します。",
    ),
    metric: tr("Verbatim Gate · Active", "逐字核对闸门 · 已启用", "逐字核對閘門 · 已啟用", "原文照合ゲート稼働中"),
  },
] as const;

export function formatDemoClock(hour: number): string {
  const clamped = ((hour % 24) + 24) % 24;
  const h = Math.floor(clamped);
  const m = Math.round((clamped - h) * 60) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function describeDemoSunHour(hour: number, lang: Lang): string {
  const clock = formatDemoClock(hour);
  if (hour < 11.25) {
    return tr(`${clock} Morning Sun`, `${clock} 晨光入室`, `${clock} 晨光入室`, `${clock} 朝の光`)[lang];
  }
  if (hour < 15.75) {
    return tr(`${clock} Midday Sun`, `${clock} 午后采光`, `${clock} 午後採光`, `${clock} 午後の日照`)[lang];
  }
  if (hour < 18.75) {
    return tr(`${clock} Golden Sunset`, `${clock} 日落余晖`, `${clock} 日落餘暉`, `${clock} 夕暮れ`)[lang];
  }
  return tr(`${clock} Warm 3000K Home`, `${clock} 归家暖光`, `${clock} 歸家暖光`, `${clock} 帰宅3000K暖光`)[lang];
}

// ── 6 Authentic Homeowner × AI Agent Dialogue Turns ──
export const DEMO_STEPS: readonly DemoStep[] = [
  {
    id: "turn-1-hard-decor",
    stepNumber: 1,
    durationMs: 6500,
    turnLabel: tr("1 Hard Finishes", "1 硬装定调", "1 硬裝定調", "1 内装ベース"),
    stageTransition: tr("Bare Shell → Cream Wood Hard Finishes", "毛坯 → 精装硬装", "毛坯 → 精裝硬裝", "スケルトン → 内装仕上"),
    badge: tr("Turn 1 · Hard Finishes & Ceiling", "第 1 轮 · 硬装基调与吊顶定调", "第 1 輪 · 硬裝基調與吊頂定調", "第1ターン · 内装＆天井"),
    title: tr(
      "Hard Finishes & Floating No-Main-Light Ceiling (AI Decides Style)",
      "硬装基调与吊顶定调（AI 只能决策风格，引擎实算面积与造价）",
      "硬裝基調與吊頂定調（AI 只能決策風格，引擎實算面積與造價）",
      "内装ベース＆フローティング天井（AIはスタイル判断・計算はコード）",
    ),
    narration: tr(
      "From raw concrete floor and unpainted walls, the AI applies Modern Cream Wood finishes, continuous wood-grain planks, and a floating recessed-LED ceiling.",
      "从毛坯水泥地坪与原坯墙面出发，AI 一键定调现代奶油原木硬装、柔光人字拼木纹砖与客厅悬浮无主灯吊顶。",
      "由毛坯水泥地坪與原坯牆面出發，AI 一鍵定調現代奶油原木硬裝、柔光人字拼木紋磚與客廳懸浮無主燈吊頂。",
      "コンクリート床の空室から、クリームウッド内装・木目タイル・リビングのフローティング天井をリアルタイム適用。",
    ),
    liveActionPill: tr(
      "Bare Shell → Modern Cream Wood plaster walls, wood-grain flooring & floating ceiling applied in 3D",
      "毛坯 → 精装硬装：奶油原木墙面、全屋柔光木纹砖与客厅悬浮无主灯吊顶已实时落地 3D",
      "毛坯 → 精裝硬裝：奶油原木牆面、全屋柔光木紋磚與客廳懸浮無主燈吊頂已即時落地 3D",
      "空室 → クリームウッド内装・木目床・フローティング天井を3Dへ即時反映",
    ),
    spotlightCallout: tr(
      "Turn 1 applied: Cream Wood finishes & floating ceiling",
      "第 1 轮落地：奶油原木硬装与客厅悬浮吊顶",
      "第 1 輪落地：奶油原木硬裝與客廳懸浮吊頂",
      "第1ターン適用：クリームウッド内装＆天井",
    ),
    spotlightHint: tr(
      "Stage 1 / 6 · Bare Shell → Hard Finishes & Floating Ceiling",
      "第 1 / 6 轮 · 毛坯空房 → 奶油原木硬装与悬浮吊顶",
      "第 1 / 6 輪 · 毛坯空房 → 奶油原木硬裝與懸浮吊頂",
      "第1 / 6ターン · 空室 → 内装＆フローティング天井",
    ),
    userPrompt: tr(
      "For this 95m² 3-bed 2-bath apartment, I want a Modern Cream Wood vibe with a floating no-main-light ceiling in the living room and soft-matte herringbone wood-grain tile throughout. Set the hard-finish baseline first.",
      "这套 95㎡ 三房两卫我想装成现代奶油原木风，客厅做悬浮无主灯吊顶、全屋通铺柔光人字拼木纹砖，先帮我定硬装基调。",
      "這套 95㎡ 三房兩衛我想裝成現代奶油原木風，客廳做懸浮無主燈吊頂、全屋通鋪柔光人字拼木紋磚，先幫我定硬裝基調。",
      "この95㎡ 3LDKをモダンクリームウッド調にしたいです。リビングにフローティング間接照明天井、全室にマット木目タイルを敷いて内装ベースを決めてください。",
    ),
    thinkingDurationMs: 1800,
    thinkingSteps: [
      tr(
        "Parsed floorplan geometry: ~95 m² 3-bed 2-bath bare shell at 2.60 m raw slab height, 0 furniture & 0 ceiling drops.",
        "识别户型结构：约 95㎡ 格局、原始层高 2.60m，当前水泥毛坯空房（0 家具、无吊顶造型）。",
        "識別戶型結構：約 95㎡ 格局、原始層高 2.60m，目前水泥毛坯空房（0 傢俬、無假天花）。",
        "間取り解析：約95㎡・スラブ高2.60mのスケルトン空室（家具0点・天井造作なし）を確認。",
      ),
      tr(
        "Selected Modern Cream Wood PBR palette: warm matte plaster walls + staggered soft-matte wood-grain floor tiles with origin optimization.",
        "锁定现代奶油原木材质：暖奶油艺术漆墙面 + 客卧柔光木纹砖通铺，并自动优化起铺原点降低裁砖损耗。",
        "鎖定現代奶油原木材質：暖奶油藝術漆牆面 + 客臥柔光木紋磚通鋪，並自動優化起鋪原點降損耗。",
        "モダンクリームウッド仕様を選定：クリーム漆喰調壁＋木目マットタイルの起舗最適化を計画。",
      ),
      tr(
        "Verified living-room floating ceiling clearance: 160 mm drop leaves 2.44 m clear height (compliant) with 3000K hidden cove LED & recessed downlights.",
        "校核客厅悬浮无主灯吊顶参数：下吊 160mm 后净高 2.44m 符合舒适净高规范，预埋 3000K 暗藏灯带与防眩射灯。",
        "校核客廳懸浮無主燈吊頂參數：下吊 160mm 後淨高 2.44m 合規，預埋 3000K 暗藏燈帶與防眩射燈。",
        "リビングのフローティング天井を検算：下がり160mmで有効高2.44mを確保、3000K間接LEDとダウンライトを配置。",
      ),
      tr(
        "Sequencing deterministic tools: wall/floor finishes → floating ceiling build → hard-finish cost takeoff.",
        "编排工具调用顺序：先落地奶油原木墙地材质 → 再生成悬浮吊顶结构 → 最后由确定性引擎核定硬装造价。",
        "編排工具調用順序：先落地奶油原木牆地材質 → 再生成懸浮吊頂結構 → 最後由確定性引擎核定硬裝造價。",
        "ツール実行順序を決定：壁床仕上適用 → フローティング天井生成 → 決定論コスト積算。",
      ),
    ],
    toolCalls: [
      {
        id: "t1-style",
        code: 'set_style("cream_wood")',
        label: tr("Apply Cream Wood walls & wood-grain floor", "奶油原木墙地材质落地", "奶油原木牆地材質落地", "クリームウッド壁床適用"),
        runningHint: tr(
          "Applying warm cream plaster walls & optimizing wood-grain tile layout across rooms…",
          "正在为全屋墙面上暖奶油艺术漆，并优化通铺柔光木纹砖起铺原点…",
          "正在為全屋牆面上暖奶油藝術漆，並優化通鋪柔光木紋磚起鋪原點…",
          "クリーム壁塗装と全室木目タイルの割付最適化を3Dへ反映中…",
        ),
        durationMs: 900,
      },
      {
        id: "t1-ceiling",
        code: 'set_ceiling("floating")',
        label: tr("Build floating no-main-light ceiling + cove LED", "生成悬浮无主灯吊顶与暗藏灯带", "生成懸浮無主燈吊頂與暗藏燈帶", "フローティング天井＋間接LED生成"),
        runningHint: tr(
          "Constructing 160mm floating ceiling drop, 3000K recessed cove LED & downlight grid…",
          "正在客厅构建 160mm 悬浮无主灯吊顶、3000K 暗藏灯槽与防眩射灯矩阵…",
          "正在客廳構建 160mm 懸浮無主燈吊頂、3000K 暗藏燈槽與防眩射燈矩陣…",
          "160mmフローティング天井・3000K間接照明・ダウンライト配置を生成中…",
        ),
        durationMs: 900,
      },
      {
        id: "t1-budget",
        code: "recalc_budget()",
        label: tr("Compute deterministic hard-decor & tiling takeoff", "确定性核定硬装与铺砖造价", "確定性核定硬裝與鋪磚造價", "内装・タイル見積を決定論算出"),
        runningHint: tr(
          "Computing deterministic tiling area, cut wastage & hard-finish bill of quantities…",
          "正在按实测净面积确定性核算铺砖采购面积、裁切损耗与硬装造价…",
          "正在按實測淨面積確定性核算鋪磚採購面積、裁切損耗與硬裝造價…",
          "決定論エンジンでタイル必要面積・ロス率・内装見積を算出中…",
        ),
        durationMs: 800,
      },
    ],
    aiReplyTemplate: tr(
      "Hard finishes are live in 3D — transformed the bare shell into **Modern Cream Wood**:\n- **Walls & Flooring**: Warm cream plaster walls + **{tilingAreaM2} m²** soft-matte wood-grain & wet-zone tiles (optimized origin cuts)\n- **Ceiling**: Living room **floating no-main-light ceiling** (clear height **{clearHeightM} m**, **{downlightCount} recessed downlights** + hidden cove LED)\n- **Hard-finish + tiling estimate**: **{hardDecorTotal}** (computed deterministically by engine)",
      "已按真实引擎计算并演示完成 **现代奶油原木硬装与吊顶落地**，毛坯空房瞬间有了温润质感：\n- **墙地基调**：暖奶油艺术漆墙面 + 全屋通铺 **{tilingAreaM2}㎡** 柔光木纹砖与厨卫防滑砖（自动起铺优化降损耗）\n- **客厅悬浮吊顶**：悬浮无主灯造型 + 暗藏暖光灯带，实测净高 **{clearHeightM}m**、全屋 **{downlightCount} 盏防眩射灯**\n- **硬装与铺砖实时核价**：**{hardDecorTotal}**（AI 仅定风格，金额由引擎实算）",
      "已按真實引擎計算並演示完成 **現代奶油原木硬裝與吊頂落地**：\n- **牆地基調**：暖奶油藝術漆牆面 + 全屋通鋪 **{tilingAreaM2}㎡** 柔光木紋磚與廚衛防滑磚\n- **客廳懸浮吊頂**：懸浮無主燈造型 + 暗藏暖光燈帶，實測淨高 **{clearHeightM}m**、全屋 **{downlightCount} 盞防眩射燈**\n- **硬裝與鋪磚即時核價**：**{hardDecorTotal}**",
      "実決定論エンジンで**クリームウッド内装＆フローティング天井**を3Dに即時反映しました：\n- **壁・床**：クリーム漆喰調壁＋**{tilingAreaM2}㎡**の柔光木目タイル＆水回りタイル\n- **天井**：リビングに**フローティング間接照明天井**（有効天井高 **{clearHeightM}m**・ダウンライト **{downlightCount}灯**）\n- **内装・タイル概算**：**{hardDecorTotal}**（決定論エンジン算出）",
    ),
    auditNote: tr(
      "Deterministic Engine: {tilingAreaM2} m² tiling · {clearHeightM} m clear height · {hardDecorTotal}",
      "确定性引擎核定：{tilingAreaM2}㎡ 铺砖 · 净高 {clearHeightM}m · 硬装 {hardDecorTotal}",
      "確定性引擎核定：{tilingAreaM2}㎡ 鋪磚 · 淨高 {clearHeightM}m · 硬裝 {hardDecorTotal}",
      "決定論エンジン検算：{tilingAreaM2}㎡ · 天井高{clearHeightM}m · {hardDecorTotal}",
    ),
    cameraTarget: {
      pos: [0.48, 0.58, 0.7],
      lookAt: [-0.04, 0.12, -0.02],
      slowOrbitDegPerSec: 3.0,
      transitionMs: 1050,
      focusHint: "living",
    },
    action: {
      viewport: "design",
      activeTool: null,
      decorSub: "ceiling_wall",
      cutaway: false,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      copilotOpen: false,
      highlightTarget: "drawer-ceiling",
      domTarget: "hardfinish-panel",
      animation: "hardfinish_pulse",
    },
  },
  {
    id: "turn-2-showroom-furnish",
    stepNumber: 2,
    durationMs: 7000,
    turnLabel: tr("2 Full Showroom", "2 软装满配", "2 軟裝滿配", "2 家具＆水回り"),
    stageTransition: tr("Empty Rooms → Magazine Showroom", "空房 → 拎包入住精装样板间", "空房 → 拎包入住精裝樣板間", "空室 → モデルルーム完成"),
    badge: tr("Turn 2 · Soft Furnishing & Wet Zones", "第 2 轮 · 全屋软装 + 厨卫满配", "第 2 輪 · 全屋軟裝 + 廚衛滿配", "第2ターン · 全室家具＆水回り"),
    title: tr(
      "Full-Home Soft Furnishings + Kitchen & Dual-Bathroom Showroom Fixtures",
      "全屋软装 + 双卫厨房满配落地（0 穿模校验）",
      "全屋軟裝 + 雙衛廚房滿配落地（0 穿模校驗）",
      "全室家具＋キッチン＆2バスルーム一括配置（干渉0件）",
    ),
    narration: tr(
      "Populates living room, dining, all bedrooms, balcony, kitchen appliances, and BOTH bathrooms (floating LED vanity, frameless shower, ceramic toilet) with 0 clipping.",
      "一键配齐客厅沙发茶几、餐厅、主次卧床品、阳台休闲区，以及双卫生间（悬浮灯镜浴室柜/无框淋浴房/马桶）与厨房双开门冰箱备餐台。",
      "一鍵配齊客廳梳化茶几、餐廳、主次臥床品、露台休閒區，以及雙洗手間（懸浮燈鏡浴室櫃/無框淋浴房/座廁）與廚房雙門雪櫃。",
      "リビング・ダイニング・寝室・バルコニーに加え、キッチン家電と2つのバスルーム（LED鏡洗面台・ガラスシャワー・トイレ）まで干渉ゼロで一括配置。",
    ),
    liveActionPill: tr(
      "Empty Rooms → Magazine Showroom: All rooms, kitchen & dual bathrooms furnished with 0 clipping",
      "空房 → 精装样板间：客厅、主次卧、阳台、厨房及双卫已满配落地，全屋 0 穿模",
      "空房 → 精裝樣板間：客廳、主次臥、露台、廚房及雙衛已滿配落地，全屋 0 穿模",
      "空室 → モデルルーム：全室・キッチン・2バスルームを干渉ゼロで配置完了",
    ),
    spotlightCallout: tr(
      "Turn 2 applied: Full showroom furniture & wet zones",
      "第 2 轮落地：全屋软装与厨卫洁具满配",
      "第 2 輪落地：全屋軟裝與廚衛潔具滿配",
      "第2ターン適用：全室家具＆水回り完了",
    ),
    spotlightHint: tr(
      "Stage 2 / 6 · Empty Rooms → Magazine-Grade Furnished Showroom",
      "第 2 / 6 轮 · 空房 → 拎包入住精装样板间",
      "第 2 / 6 輪 · 空房 → 拎包入住精裝樣板間",
      "第2 / 6ターン · 空室 → フル装備モデルルーム",
    ),
    userPrompt: tr(
      "The hard finishes look great! Now furnish the living room, dining area, master & secondary bedrooms, balcony, kitchen, and BOTH bathrooms to magazine showroom standards.",
      "硬装质感有了！现在帮我把客厅、餐厅、主次卧、阳台，还有两间卫生间和厨房全部配齐，要真正精装样板间的效果。",
      "硬裝質感有了！現在幫我把客廳、餐廳、主次臥、露台，還有兩間洗手間和廚房全部配齊，要真正精裝樣板間的效果。",
      "内装の質感が出ましたね！リビング・ダイニング・各寝室・バルコニーに加え、キッチンと2つの浴室もモデルルーム水準で揃えてください。",
    ),
    thinkingDurationMs: 1900,
    thinkingSteps: [
      tr(
        "Applying active/quiet zoning across all 8 functional rooms: Living/Dining social axis anchored first, followed by Master & Secondary Bedrooms, Kitchen & dual ~3.2 m² Bathrooms.",
        "按「动静分区、先大件后小件」规划全屋 8 大功能区：先锚定客餐厅公共动线，再依次推进主卧、次卧、厨房与双 3.2㎡ 卫浴湿区。",
        "按「動靜分區、先大件後小件」規劃全屋 8 大功能區：先錨定客餐廳公共動線，再依次推進主臥、次臥、廚房與雙 3.2㎡ 衛浴濕區。",
        "動静分離と大型家具アンカー優先で全8ゾーンを計画：リビング・ダイニングを起点に主寝室・個室・キッチン・2浴室へ順次展開。",
      ),
      tr(
        "Living & Dining anchor geometry: main sofa backed on solid load-bearing wall (~3.2 m viewing distance to TV console, ≥45 cm coffee-table legroom); dining table centered with ≥85 cm chair pull-out & primary corridor clearance.",
        "客餐厅核心锚定：主沙发背靠承重实墙，与电视墙保持约 3.2m 黄金观影距、茶几前留足 45cm 腿部动线；餐桌居中落位，四周保留 ≥85cm 拉椅与主通道净距。",
        "客餐廳核心錨定：主梳化背靠承重實牆，與電視牆保持約 3.2m 黃金觀影距、茶几前留足 45cm 腿部動線；餐桌居中落位，四周保留 ≥85cm 拉椅與主通道淨距。",
        "LDKアンカー計算：主ソファを耐力壁へ背付けし視聴距離約3.2m・ローテーブル前45cmを確保、ダイニング周囲に≥85cmの通路・椅子引き余白を確保。",
      ),
      tr(
        "Bedrooms & cross-border sizing: 152×190 cm SG standard Queen bed backed on solid wall avoiding bathroom/door sightlines with 55 cm bilateral bedside walkways; wardrobes flush on windowless side walls clear of 86 switches & door arcs.",
        "卧室与跨国尺寸校准：主卧按 152×190cm 新加坡标准 Queen 床背靠实墙、避开卫浴与房门直冲，双侧留足 55cm 落脚区；衣柜与书桌避让 86 开关插座、门扇开启扇与自然采光窗。",
        "臥室與跨國尺寸校準：主臥按 152×190cm 新加坡標準 Queen 床背靠實牆、避開衛浴與房門直沖，雙側留足 55cm 落腳區；衣櫃與書桌避讓 86 開關插座、門扇與自然採光窗。",
        "寝室と地域規格校正：SG標準152×190cmクイーンベッドを実壁へ背付けしドア直線を回避（両側55cm確保）、収納は無窓側壁へ配置し86スイッチと採光を保護。",
      ),
      tr(
        "Kitchen & dual-bath engineering: kitchen appliances aligned to Wash→Prep→Cook work triangle; both bathrooms strictly dry/wet separated aligned to plumbing stacks, verified 0 clipping.",
        "厨卫工程落位：厨房按「取→洗→切→炒」黄金三角落位冰箱与备餐台；双卫悬浮浴室柜、无框淋浴房与马桶严格干湿分离并精准对齐原给排水位，全屋校验 0 穿模。",
        "廚衛工程落位：廚房按「取→洗→切→炒」黃金三角落位雪櫃與備餐台；雙衛懸浮浴室櫃、無框淋浴房與座廁嚴格乾濕分離並精準對齊給排水位，全屋 0 穿模。",
        "水回り配置：キッチンは「冷蔵→洗→切→炒」の黄金三角、2浴室はLED洗面台・ガラスシャワー・トイレを乾湿分離し給排水立管へ整合（干渉0件）。",
      ),
    ],
    toolCalls: [
      {
        id: "t2-furnish",
        code: "auto_furnish(full_showroom)",
        label: tr("Furnish living, dining, bedrooms & balcony", "配齐客餐厅、主次卧软装与阳台", "配齊客餐廳、主次臥軟裝與露台", "リビング・寝室・バルコニー配置"),
        runningHint: tr(
          "Placing sofa, rug, dining set, layered beds, lamps & balcony seating with 0 clipping…",
          "正在按 0 穿模约束依次落位沙发茶几、餐桌椅、主次卧床品与阳台休闲区…",
          "正在按 0 穿模約束依次落位梳化茶几、餐桌椅、主次臥床品與露台休閒區…",
          "ソファ・ラグ・ダイニング・寝室・バルコニー家具を干渉ゼロで配置中…",
        ),
        durationMs: 950,
      },
      {
        id: "t2-wet",
        code: "equip_wet_zones(bath×2, kitchen)",
        label: tr("Equip dual bathrooms & kitchen appliances", "落位双卫洁具与厨房冰箱备餐台", "落位雙衛潔具與廚房雪櫃備餐台", "2浴室設備＆キッチン家電を配置"),
        runningHint: tr(
          "Installing floating LED vanities, frameless showers, toilets in BOTH baths + kitchen fridge…",
          "正在为双卫生间安装悬浮灯镜浴室柜、无框淋浴房、马桶，并落位厨房双开门冰箱…",
          "正在為雙洗手間安裝懸浮燈鏡浴室櫃、無框淋浴房、座廁，並落位廚房雙門雪櫃…",
          "2浴室へ洗面台・シャワー・トイレ、キッチンへ両開き冷蔵庫と調理台を配置中…",
        ),
        durationMs: 900,
      },
    ],
    aiReplyTemplate: tr(
      "Full magazine showroom is live in 3D — **{furnitureCount} pieces** placed zone-by-zone across **{furnishedRooms}/{totalRooms} rooms** with **0 clipping**:\n- **Spatial Layout Rationale (Active/Quiet Zoning)**: Main sofa anchored to solid wall (~3.2 m viewing distance, 45 cm legroom), dining table centered with ≥85 cm chair & corridor clearance; bedrooms use SG Queen **152×190 cm** sizing backed on solid walls away from door sightlines (55 cm bedside walkways) while keeping 86 switches & windows clear\n- **Kitchen & Dual Bathrooms ({wetZoneCount} wet-zone fixtures)**: Wash→Prep→Cook kitchen triangle + BOTH bathrooms strictly dry/wet separated (floating LED vanity, frameless glass shower, ceramic toilet) aligned to plumbing stacks\n- **Loose furnishing landed subtotal**: **{furnitureSubtotal}**",
      "全屋软装与厨卫洁具已按分区先大件后小件逐件丝滑落位（共 **{furnitureCount} 件**，覆盖 **{furnishedRooms}/{totalRooms} 间功能区**，**0 穿模碰撞**）：\n- **全屋排布逻辑摘要（动静分离 · 尺寸校准）**：客餐厅主沙发贴承重实墙（约 3.2m 观影距 + 45cm 茶几腿部动线）、餐桌居中留足 **≥85cm** 拉椅与主通道；主次卧按新加坡标准 Queen **152×190cm** 床背靠实墙避门冲（双侧 55cm 落脚区），全屋避让 86 开关插座、门扇开启扇与采光窗\n- **厨房 & 双卫满配（{wetZoneCount} 件厨卫设备）**：厨房按「取→洗→切→炒」三角落位双开门冰箱与备餐台；双卫均配悬浮灯镜浴室柜、无框玻璃淋浴房与马桶，严格干湿分离并对齐给排水位\n- **活动软装与洁具到岸小计**：**{furnitureSubtotal}**",
      "全屋軟裝與廚衛潔具已按分區逐件落位（共 **{furnitureCount} 件**，覆蓋 **{furnishedRooms}/{totalRooms} 間功能區**，**0 穿模碰撞**）：\n- **全屋排布邏輯摘要（動靜分離）**：客餐廳主梳化貼實牆（約 3.2m 觀影距 + 45cm 茶几動線）、餐桌居中留足 **≥85cm** 主通道；主次臥按新加坡標準 Queen **152×190cm** 床靠實牆避門沖（雙側 55cm 落腳區），全程避讓 86 開關與門扇\n- **廚房 & 雙衛滿配（{wetZoneCount} 件設備）**：廚房按黃金三角落位，雙衛嚴格乾濕分離並對齊給排水位\n- **活動軟裝與潔具到岸小計**：**{furnitureSubtotal}**",
      "全室の家具・水回りをゾーン別に順次配置しました（計 **{furnitureCount}点**・**{furnishedRooms}/{totalRooms}室**・**干渉0件**）：\n- **配置ロジック要約（動静分離・寸法校正）**：主ソファを耐力壁へ配置（視聴距離約3.2m・45cm動線）、ダイニング周囲 **≥85cm** 確保；寝室はSG標準 **152×190cm** クイーンベッドを実壁背付け・ドア直線回避（両側55cm）、86スイッチと採光を保護\n- **キッチン＆2浴室（{wetZoneCount}点）**：黄金三角のキッチン動線＋2浴室とも乾湿分離で給排水立管へ整合\n- **家具・設備到着小計**：**{furnitureSubtotal}**",
    ),
    auditNote: tr(
      "Deterministic Engine: {furnitureCount} items · {wetZoneCount} wet-zone fixtures · 0 clipping",
      "确定性引擎核定：{furnitureCount} 件全屋落位 · {wetZoneCount} 件厨卫设备 · 0 穿模",
      "確定性引擎核定：{furnitureCount} 件全屋落位 · {wetZoneCount} 件廚衛設備 · 0 穿模",
      "決定論エンジン検算：{furnitureCount}点配置 · 水回り{wetZoneCount}点 · 干渉0",
    ),
    cameraTarget: {
      pos: [0.62, 0.78, 0.82],
      lookAt: [0, 0.06, 0],
      slowOrbitDegPerSec: 3.4,
      transitionMs: 1100,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: null,
      styleSub: "furniture",
      cutaway: false,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      copilotOpen: false,
      highlightTarget: "drawer-style",
      domTarget: "theme-panel",
      animation: "trusted_ai_walkthrough",
    },
  },
  {
    id: "turn-3-cabinets-budget",
    stepNumber: 3,
    durationMs: 7500,
    turnLabel: tr("3 Cabinets & Savings", "3 定制柜核价", "3 訂造櫃核價", "3 収納＆仏山見積"),
    stageTransition: tr("Layout → Foshan Direct Savings", "方案 → 省钱核价", "方案 → 慳錢核價", "プラン → 仏山直採見積"),
    badge: tr("Turn 3 · Custom Cabinets & Foshan Pricing", "第 3 轮 · 全屋定制柜 + 佛山源头算账", "第 3 輪 · 全屋訂造櫃 + 佛山源頭算賬", "第3ターン · 造作収納＆仏山直採"),
    title: tr(
      "4-Zone Custom Cabinets & Foshan Direct vs Local Contractor Savings",
      "全屋定制柜 + 佛山源头工厂算账（AI 只能决策，不能算账）",
      "全屋訂造櫃 + 佛山源頭工廠算賬（AI 只能決策，不能算賬）",
      "全室造作収納＋仏山工場直採 vs 現地見積比較（計算は決定論コード）",
    ),
    narration: tr(
      "Generates parametric entry, TV wall, master wardrobe & kitchen cabinets with Foshan 1220×2440 mm CNC nesting and live landed cost vs local retail savings.",
      "自动生成玄关柜、电视墙柜、主卧衣柜与厨房橱柜，按佛山 1220×2440mm 大板排料并实时对比本地总包/零售价差。",
      "自動生成玄關櫃、電視牆櫃、主臥衣櫃與廚房櫥櫃，按佛山 1220×2440mm 大板排料並即時對比本地總包價差。",
      "玄関・TV壁面・主寝室・キッチンの造作収納を生成し、仏山1220×2440mm CNC板取りと現地見積との差額を厳密算出。",
    ),
    liveActionPill: tr(
      "Custom cabinets live in 3D with doors opening — Foshan 1220×2440 CNC cutlist & savings calculated",
      "定制柜已落位 3D 并展开柜门预览 — 佛山 1220×2440 开料与省钱核价已实时算定",
      "訂造櫃已落位 3D 並展開櫃門預覽 — 佛山 1220×2440 開料與慳錢核價已即時算定",
      "3D造作収納を配置・扉開放プレビュー中 — 仏山1220×2440板取り＆節約額を算出完了",
    ),
    spotlightCallout: tr(
      "Turn 3 applied: Custom cabinets & Foshan direct pricing",
      "第 3 轮落地：全屋定制柜与佛山直采省钱核价",
      "第 3 輪落地：全屋訂造櫃與佛山直採慳錢核價",
      "第3ターン適用：造作収納＆仏山直採見積",
    ),
    spotlightHint: tr(
      "Stage 3 / 6 · Parametric Custom Cabinets + Foshan Factory Costing",
      "第 3 / 6 轮 · 方案 → 全屋定制柜与佛山源头工厂省钱核价",
      "第 3 / 6 輪 · 方案 → 全屋訂造櫃與佛山源頭工廠慳錢核價",
      "第3 / 6ターン · 造作収納＆仏山工場直採コスト比較",
    ),
    userPrompt: tr(
      "I want to source the entry shoe cabinet, TV wall unit, master wardrobe, and kitchen cabinets direct from a Foshan factory. Generate the custom cabinets and show how much I save vs local contractors.",
      "玄关鞋柜、电视墙柜、主卧衣柜和厨房橱柜我想走佛山源头工厂直采，帮我生成定制柜并对比本地总包能省多少钱？",
      "玄關鞋櫃、電視牆櫃、主臥衣櫃和廚房櫥櫃我想走佛山源頭工廠直採，幫我生成訂造櫃並對比本地總包能省多少錢？",
      "玄関収納・TV壁面収納・主寝室ワードローブ・キッチン収納を仏山工場直採にしたいです。造作収納を生成して現地施工との節約額を比較してください。",
    ),
    thinkingDurationMs: 1700,
    thinkingSteps: [
      tr(
        "Cabinet placement logic: full-height wardrobes flush on windowless side walls (zero daylight blockage, clear of 86 switches & door swing arcs); L-shaped kitchen cabinetry aligned to Wash→Prep→Cook work triangle & plumbing points.",
        "定制柜排布逻辑：通顶衣柜与玄关柜紧贴无窗侧墙落位，不遮挡自然采光并避让 86 开关插座与门扇开启扇；L 型厨房橱柜按「洗→切→炒」黄金三角落位并精准对齐给排水位。",
        "訂造櫃排布邏輯：通頂衣櫃與玄關櫃緊貼無窗側牆落位，不遮擋自然採光並避讓 86 開關與門扇；L 型廚房櫥櫃按「洗→切→炒」黃金三角對齊給排水位。",
        "造作収納の配置ロジック：天井高ワードローブは無窓側壁へ収め採光・86スイッチ・ドア開閉を回避、L型キッチンは「洗→切→炒」黄金三角と給排水へ整合。",
      ),
      tr(
        "Configuring parametric carcass specs: 9 mm dado back panels, anti-warp straighteners on >2.2 m tall doors, harmonized with Cream Wood finish.",
        "设定参数化工艺标准：锁定 9mm 插槽背板、>2.2m 一门到顶高门自动配拉直器，并同步奶油原木肤感门板色号。",
        "設定參數化工藝標準：鎖定 9mm 插槽背板、>2.2m 高門自動配拉直器，同步奶油原木門板色號。",
        "造作仕様を固定：9mm溝入れ背板・高さ2.2m超扉に反り止め金具を追加し、クリームウッド調へ統一。",
      ),
      tr(
        "Running Foshan 1220×2440 mm 2D MaxRects CNC board nesting (4 mm kerf) to compute exact sheet count & utilization.",
        "运行佛山标准 1220×2440mm 大板二维排料算法（4mm 锯路），精准核算大板张数与板材利用率。",
        "運行佛山標準 1220×2440mm 大板二維排料演算法（4mm 鋸路），精準核算大板張數與利用率。",
        "仏山標準1220×2440mm原板の2D板取りネスティング（刃幅4mm）で必要枚数と歩留まりを計算。",
      ),
      tr(
        "Cross-checking deterministic Foshan direct landed cost (incl. freight & tax) against local contractor benchmark to quantify real savings.",
        "由确定性计价引擎汇总佛山源头直采含税海运到岸总价，与本地总包参考价区间对比核定省钱金额（AI 绝不手算报价）。",
        "由確定性計價引擎匯總佛山直採到岸總價，與本地總包參考價對比核定慳錢金額（AI 絕不手算報價）。",
        "決定論コストエンジンで仏山直採の到着総額（輸送・税込）と現地相場を比較し節約額を確定。",
      ),
    ],
    toolCalls: [
      {
        id: "t3-cabs",
        code: "generate_cabinets(4 zones)",
        label: tr("Generate parametric cabinets & 1220×2440 CNC cutlist", "生成全屋定制柜与 1220×2440 开料单", "生成全屋訂造櫃與 1220×2440 開料單", "造作収納＆1220×2440板取り生成"),
        runningHint: tr(
          "Generating parametric entry, TV, wardrobe & kitchen cabinets in 3D and opening doors…",
          "正在 3D 中生成玄关/电视墙/主卧/厨房定制柜体，同步展开柜门展示内部挂衣与抽屉…",
          "正在 3D 中生成玄關/電視牆/主臥/廚房訂造櫃體，同步展開櫃門展示內部結構…",
          "4ゾーンのパラメトリック造作収納を3D生成し、扉を開放して内部構成を表示中…",
        ),
        durationMs: 950,
      },
      {
        id: "t3-cost",
        code: "cost_estimate(local_vs_foshan_40HQ)",
        label: tr("Deterministic landed budget vs local benchmark", "确定性核算佛山直采到岸价 vs 本地总包", "確定性核算佛山直採到岸價 vs 本地總包", "仏山直採到着総額 vs 現地相場を算出"),
        runningHint: tr(
          "Nesting 1220×2440 CNC sheets & computing landed Foshan direct vs local contractor savings…",
          "正在执行 1220×2440 排板开料，并核算佛山直采含税海运到岸价与本地总包差额…",
          "正在執行 1220×2440 排板開料，並核算佛山直採到岸價與本地總包差額…",
          "1220×2440板取りと仏山工場直採 vs 現地見積の節約差額を決定論算出中…",
        ),
        durationMs: 900,
      },
    ],
    aiReplyTemplate: tr(
      "Generated **{cabinetCount} parametric custom cabinets** in 3D (doors opened for inspection) and computed the exact Foshan direct ledger:\n- **Foshan CNC 1220×2440 mm**: **{boards} sheets** · **{yieldPct}% board yield** (4 mm kerf, 9 mm dado back panel)\n- **Foshan Direct Landed Total**: **{foshanTotal}** ({cbm} CBM · {freightMode})\n- **Local Retail / Contractor Benchmark**: **{localRetailRange}** → **Est. Savings {savingAmount} (~{savingPct}%)**",
      "已按真实引擎生成 **{cabinetCount} 组 3D 全屋定制柜**（同步展开柜门便于检查内部挂衣与抽屉），并完成确定性核价（AI 只能决策，不能算账）：\n- **佛山 1220×2440mm 大板排料**：**{boards} 张大板** · 利用率 **{yieldPct}%**（4mm 锯路 · 9mm 插槽背板）\n- **佛山源头直采含税运费到岸总价**：**{foshanTotal}**（合计 {cbm} CBM · {freightMode} 方案）\n- **对比本地总包/品牌参考价 {localRetailRange}**：预计可省 **{savingAmount}（约省 {savingPct}%）**",
      "已按真實引擎生成 **{cabinetCount} 組 3D 全屋訂造櫃**（同步展開櫃門檢查內部結構），並完成確定性核價：\n- **佛山 1220×2440mm 大板排料**：**{boards} 張大板** · 利用率 **{yieldPct}%**\n- **佛山源頭直採到岸總價**：**{foshanTotal}**（{cbm} CBM · {freightMode}）\n- **對比本地總包參考價 {localRetailRange}**：預計可省 **{savingAmount}（約省 {savingPct}%）**",
      "実決定論エンジンで **{cabinetCount}基の3D造作収納** を生成（扉開放中）し、仏山工場直採コストを厳密算出しました：\n- **仏山 1220×2440mm CNC板取り**：**{boards}枚**・歩留まり **{yieldPct}%**\n- **仏山直採 到着総額**：**{foshanTotal}**（{cbm} CBM・{freightMode}）\n- **現地相場 {localRetailRange} と比較**：推定節約額 **{savingAmount}（約{savingPct}%削減）**",
    ),
    auditNote: tr(
      "Code Verified: {cabinetCount} cabinets · {boards} sheets ({yieldPct}%) · Save {savingAmount} ({savingPct}%)",
      "程序核定：{cabinetCount} 组定制柜 · {boards} 张板 ({yieldPct}%) · 省 {savingAmount} ({savingPct}%)",
      "程式核定：{cabinetCount} 組訂造櫃 · {boards} 張板 ({yieldPct}%) · 省 {savingAmount} ({savingPct}%)",
      "コード検算：{cabinetCount}基 · {boards}枚({yieldPct}%) · {savingAmount}節約",
    ),
    cameraTarget: {
      pos: [-0.46, 0.56, 0.64],
      lookAt: [0.04, 0.14, -0.06],
      slowOrbitDegPerSec: 2.8,
      transitionMs: 1100,
      focusHint: "cabinet",
    },
    action: {
      viewport: "design",
      activeTool: null,
      budgetTab: "plan",
      cutaway: false,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: true,
      copilotOpen: false,
      highlightTarget: "drawer-cabinets",
      domTarget: "cabinet-panel",
      animation: "cabinet_doors",
    },
  },
  {
    id: "turn-4-mep-fengshui",
    stepNumber: 4,
    durationMs: 7500,
    turnLabel: tr("4 MEP & Fengshui", "4 水电风水", "4 水電風水", "4 設備＆風水"),
    stageTransition: tr("Hidden MEP + Spatial Fengshui Remedy", "隐蔽工程 + 堪舆合规", "隱蔽工程 + 堪輿合規", "配管X-Ray＋空間風水"),
    badge: tr("Turn 4 · 3D MEP X-Ray & Fengshui Harmony", "第 4 轮 · 自动水电排布 + 格局风水化解", "第 4 輪 · 自動水電排布 + 格局風水化解", "第4ターン · 3D配管＆風水"),
    title: tr(
      "3D MEP X-Ray Routing + Deterministic Spatial Fengshui Audit & One-Click Remedy",
      "自动水电 3D 透视排布 + 格局风水一键空间化解",
      "自動水電 3D 透視排布 + 格局風水一鍵空間化解",
      "3D設備X-Ray配管＋決定論空間風水チェック＆自動改善",
    ),
    narration: tr(
      "Activates glass-wall 3D MEP X-Ray (orthogonal conduits + 300mm foil crossing bridges) and runs deterministic spatial Fengshui analysis with one-click wealth-corner / sightline remedies.",
      "一键开启 3D 玻璃水电透视（强弱电回路 + 300mm 锡箔过桥弯），并运行确定性格局风水引擎，在 3D 中标出「明财位」与冲线并自动化解。",
      "一鍵開啟 3D 玻璃水電透視（強弱電迴路 + 300mm 錫箔過橋彎），並執行確定性格局風水引擎，於 3D 標出「明財位」並自動化解。",
      "壁透過3D配管X-Ray（独立回路・300mmアルミ箔過橋）と決定論空間風水を同時起動し、明財位と動線改善を3Dで可視化・自動適用。",
    ),
    liveActionPill: tr(
      "3D MEP X-Ray + Fengshui Overlay active: conduits, shielded bridges & wealth corner live in 3D",
      "已开启 3D 水电透视 + 格局风水叠层：管线过桥弯、明财位与冲煞化解实时可见",
      "已開啟 3D 水電透視 + 格局風水疊層：管線過橋彎、明財位與沖煞化解即時可見",
      "3D設備X-Ray＋風水オーバーレイ稼働中：配線・過橋・明財位を即時表示",
    ),
    spotlightCallout: tr(
      "Turn 4 active: 3D MEP X-Ray + Fengshui spatial remedy",
      "第 4 轮落地：3D 水电透视与格局风水一键化解",
      "第 4 輪落地：3D 水電透視與格局風水一鍵化解",
      "第4ターン適用：3D配管＆風水改善",
    ),
    spotlightHint: tr(
      "Stage 4 / 6 · Hidden MEP X-Ray + Deterministic Fengshui Remedy",
      "第 4 / 6 轮 · 隐蔽工程 3D 水电透视 + 格局风水一键化解",
      "第 4 / 6 輪 · 隱蔽工程 3D 水電透視 + 格局風水一鍵化解",
      "第4 / 6ターン · 3D設備X-Ray＋空間風水改善",
    ),
    userPrompt: tr(
      "How should the electrical and plumbing lines run safely without pitfalls? Also check our floorplan Fengshui harmony and apply remedies directly if there are any clashes.",
      "这套房的水电管线怎么走才合规不踩坑？顺便帮我查一下户型格局风水，有冲煞直接帮我化解。",
      "這套房的水電管線怎麼走才合規不踩坑？順便幫我查一下戶型格局風水，有沖煞直接幫我化解。",
      "電気・給排水の配管はどう通せば安全ですか？間取りの風水バランスもチェックし、気になる点があればそのまま改善してください。",
    ),
    thinkingDurationMs: 2000,
    thinkingSteps: [
      tr(
        "Applying regional MEP standards (SG HDB / 5-market electrical & plumbing codes): routing independent orthogonal circuits from the DB panel + hot/cold/drain runs.",
        "依据新加坡 HDB / 五地水电规范，从配电箱出发规划横平竖直独立强弱电回路与冷热水给排水走管。",
        "依據新加坡 HDB / 五地水電規範，從配電箱出發規劃橫平豎直獨立強弱電迴路與冷熱水給排水走管。",
        "地域設備規格に基づき、分電盤からの直交独立回路と給水・給湯・排水ルートを計画。",
      ),
      tr(
        "Detecting 3D strong/weak conduit intersections to place crossing bridges with mandatory 300 mm aluminum foil shielding.",
        "扫描全屋强弱电立体交叉点位，自动生成过桥弯并标注 300mm 锡箔纸防电磁干扰屏蔽工艺。",
        "掃描全屋強弱電立體交叉點位，自動生成過橋彎並標註 300mm 錫箔紙防干擾屏蔽工藝。",
        "強弱電配線の立体交差点を検出し、過橋と300mmアルミ箔シールドの施工仕様を自動付与。",
      ),
      tr(
        "Evaluating 11 deterministic spatial Fengshui geometry rules: locating the diagonal living-room Wealth Corner (明财位) and checking bed-door / entry-balcony sightlines.",
        "叠加 11 条确定性格局风水几何规则：定位客厅入户对角「明财位」，筛查穿堂风、门冲床头与沙发靠背支撑。",
        "疊加 11 條確定性格局風水幾何規則：定位客廳入戶對角「明財位」，篩查穿堂風與門沖床頭。",
        "11項目の決定論空間風水ルールを実行：対角の明財位を特定し、ドア・ベッド・視線軸の干渉を診断。",
      ),
      tr(
        "Staging 3 sequential tools: enable 3D MEP X-Ray → project Fengshui geometry overlay → apply 0-clipping spatial remedy live.",
        "按序执行 3 个 3D 工具：开启墙体玻璃水电透视 → 叠加格局风水诊断层 → 实时落位 0 穿模化解动作。",
        "按序執行 3 個 3D 工具：開啟牆體玻璃水電透視 → 疊加格局風水診斷層 → 即時落位 0 穿模化解動作。",
        "3ツールを順次実行：3D配管X-Ray起動 → 風水オーバーレイ投影 → 干渉ゼロの空間改善を即時適用。",
      ),
    ],
    toolCalls: [
      {
        id: "t4-mep",
        code: "generate_mep_plan()",
        label: tr("Generate 3D orthogonal conduits, plumbing & bridges", "生成横平竖直 3D 水电管线与过桥弯", "生成橫平豎直 3D 水電管線與過橋彎", "3D直交配管・給排水・過橋を生成"),
        runningHint: tr(
          "Switching walls to glass X-Ray & routing orthogonal circuits, plumbing & 300mm foil bridges…",
          "正在开启 3D 墙体玻璃透视，排布强弱电独立回路、冷热水管与 300mm 锡箔过桥弯…",
          "正在開啟 3D 牆體玻璃透視，排布強弱電獨立迴路、冷熱水管與 300mm 錫箔過橋彎…",
          "3Dガラス透過X-Rayを起動し、直交回路・給排水・300mmアルミ箔過橋を生成中…",
        ),
        durationMs: 900,
      },
      {
        id: "t4-fs-check",
        code: "check_fengshui()",
        label: tr("Locate wealth corner & sightline clashes", "确定性几何定位「明财位」与动线冲煞", "確定性幾何定位「明財位」與動線沖煞", "明財位・視線軸を幾何学判定"),
        runningHint: tr(
          "Running 11 spatial geometry rules to pinpoint Wealth Corner (明财位) & sightline clashes…",
          "正在运行 11 条确定性格局风水几何规则，标出客厅「明财位」并定位冲煞线…",
          "正在運行 11 條確定性格局風水幾何規則，標出客廳「明財位」並定位沖煞線…",
          "11の幾何学ルールで明財位と視線・動線の干渉ラインを3D投影中…",
        ),
        durationMs: 850,
      },
      {
        id: "t4-fs-remedy",
        code: "apply_fengshui_remedy()",
        label: tr("Apply 0-clipping spatial remedy live in 3D", "3D 实时一键落位空间化解方案", "3D 即時一鍵落位空間化解方案", "干渉ゼロで空間改善を3D自動配置"),
        runningHint: tr(
          "Applying 0-clipping spatial remedy live in 3D and recalculating harmony score…",
          "正在 3D 中实时执行 0 穿模空间化解动作，并重算格局和谐评分…",
          "正在 3D 中即時執行 0 穿模空間化解動作，並重算格局和諧評分…",
          "干渉ゼロの空間改善を3Dへ即時反映し、風水調和スコアを再計算中…",
        ),
        durationMs: 850,
      },
    ],
    aiReplyTemplate: tr(
      "3D **MEP X-Ray** and **Spatial Fengshui Overlay** are both active:\n- **MEP Compliance**: **{circuits} independent circuits** + **{plumbingRuns} hot/cold/drain runs**, with **{bridges} crossing bridges** auto-shielded using **300 mm aluminum foil**\n- **Spatial Fengshui Harmony**: Score improved **{fengshuiBeforeScore} → {fengshuiAfterScore}** · **Wealth Corner (明财位)** marked in 3D · **{fengshuiRemedySummary}**",
      "已同步开启 **3D 水电玻璃透视** 与 **格局风水叠层（明财位 + 冲线）**：\n- **水电合规排布**：从配电箱横平竖直生成 **{circuits} 条独立回路**、**{plumbingRuns} 条给排水管线**，自动识别 **{bridges} 处强弱电交叉** 加装过桥弯 + **300mm 锡箔屏蔽**\n- **格局风水一键化解**：格局评分 **{fengshuiBeforeScore} → {fengshuiAfterScore} 分**，已在 3D 标出客厅 **「明财位」**，执行：**{fengshuiRemedySummary}**",
      "已同步開啟 **3D 水電玻璃透視** 與 **格局風水疊層（明財位 + 沖線）**：\n- **水電合規排布**：生成 **{circuits} 條獨立迴路**、**{plumbingRuns} 條給排水管線**，自動識別 **{bridges} 處交叉** 加裝 **300mm 錫箔過橋彎**\n- **格局風水一鍵化解**：評分 **{fengshuiBeforeScore} → {fengshuiAfterScore} 分**，3D 標出 **「明財位」**，執行：**{fengshuiRemedySummary}**",
      "**3D設備X-Ray**と**空間風水オーバーレイ（明財位）**を起動しました：\n- **設備ルーティング**：独立回路 **{circuits}系統**・給排水 **{plumbingRuns}本**、強弱電交差 **{bridges}箇所** に300mmアルミ箔過橋シールドを自動適用\n- **空間風水改善**：スコア **{fengshuiBeforeScore} → {fengshuiAfterScore}点**・3D上に**明財位**を表示・**{fengshuiRemedySummary}**",
    ),
    auditNote: tr(
      "Code Verified: {circuits} circuits · {bridges} bridges · Fengshui {fengshuiBeforeScore}→{fengshuiAfterScore}",
      "程序核定：{circuits} 条回路 · {bridges} 处过桥弯 · 格局评分 {fengshuiBeforeScore}→{fengshuiAfterScore}",
      "程式核定：{circuits} 條迴路 · {bridges} 處過橋彎 · 格局評分 {fengshuiBeforeScore}→{fengshuiAfterScore}",
      "コード検算：{circuits}回路 · 過橋{bridges}箇所 · 風水{fengshuiBeforeScore}→{fengshuiAfterScore}",
    ),
    cameraTarget: {
      pos: [0.64, 0.88, 0.74],
      lookAt: [0, 0.08, 0],
      slowOrbitDegPerSec: 3.4,
      transitionMs: 1100,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: null,
      homeSub: "electrical",
      cutaway: false,
      xray: true,
      fengshuiOverlay: true,
      cabinetDoorsOpen: false,
      copilotOpen: false,
      highlightTarget: "controls-mep-cutaway",
      domTarget: "mep-panel",
      animation: "mep_circuits",
    },
  },
  {
    id: "turn-5-zhihu-rfq",
    stepNumber: 5,
    durationMs: 8500,
    turnLabel: tr("5 Zhihu & RFQ", "5 避坑下单", "5 避坑落單", "5 知乎監査＆発注"),
    stageTransition: tr("Pitfall Closed-Loop → Take Over Real AI", "避坑闭环 → 接管真 AI", "避坑閉環 → 接管真 AI", "検証完了 → 実AIへ引継"),
    badge: tr("Turn 5 · Zhihu Audit & Foshan Factory RFQ", "第 5 轮 · 知乎避坑复核 + 佛山工厂直连下单", "第 5 輪 · 知乎避坑覆核 + 佛山工廠直連落單", "第5ターン · 知乎検証＆仏山発注"),
    title: tr(
      "Zhihu Verbatim Pitfall Audit + Foshan Factory RFQ & Real AI Handover",
      "知乎避坑复核 + 佛山工厂拆单询价包（直连 /factory · 一键接管真 AI）",
      "知乎避坑覆核 + 佛山工廠拆單詢價包（直連 /factory · 一鍵接管真 AI）",
      "知乎原文照合チェック＋仏山工場見積パック（/factory連携・実AI引継）",
    ),
    narration: tr(
      "Returns to clean finished showroom lighting, runs the Zhihu verbatim pitfall gate, packages the Foshan 1220×2440 CNC RFQ pack for /factory, and hands the completed home over to the live AI Copilot.",
      "关闭透视回归温馨精装光影，完成知乎避坑逐字核对与合规复检，打包佛山工厂可报价拆单包直连 /factory，并随时交由你接管真实 AI 副驾继续改造。",
      "關閉透視回歸溫馨精裝光影，完成知乎避坑逐字核對與合規複檢，打包佛山工廠可報價拆單包直連 /factory，隨時接管真實 AI 副駕繼續改造。",
      "X-Rayを閉じて完成モデルルーム照明へ戻り、知乎原文照合チェックと仏山工場見積パック（/factory連携）を準備。このまま実AIコパイロットへ引き継げます。",
    ),
    liveActionPill: tr(
      "Finished Showroom Ready: Zhihu audit + Foshan Factory RFQ prepared — take over live AI anytime",
      "精装样板间已完工：知乎避坑复核与佛山拆单询价包已就绪，点击「立即接管真 AI 副驾」自由对话",
      "精裝樣板間已完工：知乎避坑覆核與佛山拆單詢價包已就緒，點擊「立即接管真 AI 副駕」自由對話",
      "モデルルーム完成：知乎検証と仏山見積パック準備完了 — 実AIへ引き継いで自由に編集可能",
    ),
    spotlightCallout: tr(
      "Turn 5 complete: Zhihu audit, Foshan RFQ & Real AI takeover",
      "第 5 轮闭环：知乎避坑核验、佛山拆单与接管真 AI",
      "第 5 輪閉環：知乎避坑核驗、佛山拆單與接管真 AI",
      "第5ターン完了：知乎検証・仏山発注・実AI引継",
    ),
    spotlightHint: tr(
      "Stage 5 / 6 · Zhihu Pitfall Audit & Foshan Factory /factory RFQ",
      "第 5 / 6 轮 · 知乎避坑复核 + 直连佛山工厂 /factory",
      "第 5 / 6 輪 · 知乎避坑覆核 + 直連佛山工廠 /factory",
      "第5 / 6ターン · 知乎検証＆仏山工場 /factory 連携",
    ),
    userPrompt: tr(
      "Run a final pitfall review against Zhihu renovation lessons, and if everything checks out, prepare a quotable Foshan factory CNC & furniture RFQ pack!",
      "对照知乎装修翻车帖做最后一道避坑复核，没问题的话帮我准备佛山工厂可报价的拆单询价包！",
      "對照知乎裝修翻車帖做最後一道避坑覆核，沒問題的話幫我準備佛山工廠可報價的拆單詢價包！",
      "知乎のリフォーム失敗談と照合して最終チェックし、問題なければ仏山工場へ見積依頼できる加工・家具RFQパックを用意してください！",
    ),
    thinkingDurationMs: 1600,
    thinkingSteps: [
      tr(
        "Querying Zhihu homeowner renovation pitfall lessons through the Verbatim Quote Gate (blocking unverified claims & promo ads).",
        "检索知乎真实装修翻车原话核验高频避坑点，启用逐字核对闸门自动拦截未核实引文与软广。",
        "檢索知乎真實裝修翻車原話核驗高頻避坑點，啟用逐字核對閘門自動攔截未核實引文與軟廣。",
        "知乎の実体験リフォーム失敗談を原文一致ゲートで照合（未検証引用・宣伝を自動遮断）。",
      ),
      tr(
        "Auditing cross-border compliance: target-market voltage/plug standards, lift/doorway delivery clearances & ceiling height checks.",
        "自动复检出海合规项：核对目标市场电压/插头制式、大件沙发/定制柜电梯门宽搬运净距与全屋净高。",
        "自動複檢出海合規項：核對目標市場電壓/插頭制式、大件傢俬電梯門寬搬運淨距與全屋淨高。",
        "越境コンプライアンスを監査：仕向地の電圧・プラグ規格、エレベーター搬入寸法・天井高を最終確認。",
      ),
      tr(
        "Switching 3D back to warm 3000K showroom lighting and packaging a quotable Chinese CNC 1220×2440 & furniture RFQ bundle for /factory.",
        "关闭透视切回温馨 3000K 精装光影，整理佛山合作工厂可直接报价的中文 1220×2440 生产拆单包（直连 /factory）。",
        "關閉透視切回溫馨 3000K 精裝光影，整理佛山合作工廠可直接報價的中文 1220×2440 生產拆單包。",
        "3000Kの完成モデルルーム照明へ戻し、/factoryで即見積できる仏山工場向け中国語CNC・家具RFQパックを作成。",
      ),
    ],
    toolCalls: [
      {
        id: "t5-zhihu",
        code: "zhihu_pitfall_audit()",
        label: tr("Run Zhihu verbatim pitfall & compliance audit", "知乎原话逐字核对 + 电压/搬运/净高复检", "知乎原話逐字核對 + 電壓/搬運/淨高覆檢", "知乎原文照合＆電圧・搬入監査"),
        runningHint: tr(
          "Verifying Zhihu renovation warnings verbatim & returning 3D to warm showroom lighting…",
          "正在逐字核对知乎高频避坑经验与搬运合规项，并切回温馨精装实景光影…",
          "正在逐字核對知乎高頻避坑經驗與搬運合規項，並切回溫馨精裝實景光影…",
          "知乎原文ゲート検証・搬入チェックを実行し、完成モデルルーム照明へ復帰中…",
        ),
        durationMs: 900,
      },
      {
        id: "t5-rfq",
        code: "prepare_factory_rfq()",
        label: tr("Package Foshan 1220×2440 CNC & furniture RFQ", "打包佛山工厂 1220×2440 拆单与询价包", "打包佛山工廠 1220×2440 拆單與詢價包", "仏山工場1220×2440加工＆見積パック作成"),
        runningHint: tr(
          "Packaging Foshan 1220×2440 CNC cutlist, hardware BOM & furniture RFQ for /factory…",
          "正在生成佛山合作工厂可直接报价的中文 1220×2440 拆单清单与整屋询价包…",
          "正在生成佛山合作工廠可直接報價的中文 1220×2440 拆單清單與整屋詢價包…",
          "仏山工場向け1220×2440 CNC板取り・金物BOM・家具RFQパックを出力中…",
        ),
        durationMs: 850,
      },
    ],
    aiReplyTemplate: tr(
      "Final showroom check complete — returned to warm finished lighting and packed your Foshan Factory RFQ:\n- **Zhihu Verbatim Trust Gate**: {zhihuGateSummary}\n- **Engineering & Access Audit**: **{complianceCount} items flagged for factory confirmation** (voltage/plug/lift dimensions checked automatically)\n- **Foshan Factory RFQ Pack Ready**: **{furnitureCount} furniture items + {cabinetCount} cabinets ({boards} CNC sheets · {yieldPct}% yield)** · Est. landed **{foshanTotal}** (est. save ~**{savingPct}%**), synced for **/factory** direct quoting!",
      "已按真实引擎完成最终复核并切回温馨精装光影，佛山工厂拆单询价包已就绪：\n- **知乎信任层逐字核对**：{zhihuGateSummary}（未核实引文与软广自动拦截）\n- **合规与搬运复检**：自动筛查电压/插头/电梯门宽，列出 **{complianceCount} 条下单前确认提醒**\n- **佛山工厂直连拆单包（/factory）**：含 **{furnitureCount} 件软装洁具 + {cabinetCount} 组定制柜（{boards} 张 1220×2440 大板 · 利用率 {yieldPct}%）**，含税运费到岸估价 **{foshanTotal}**（对比本地约省 **{savingPct}%**）",
      "已完成最終覆核並切回溫馨精裝光影，佛山工廠拆單詢價包已就緒：\n- **知乎信任層逐字核對**：{zhihuGateSummary}\n- **合規與搬運複檢**：列出 **{complianceCount} 條落單前確認提醒**\n- **佛山工廠直連拆單包（/factory）**：含 **{furnitureCount} 件軟裝潔具 + {cabinetCount} 組訂造櫃（{boards} 張 1220×2440 大板 · 利用率 {yieldPct}%）**，到岸估價 **{foshanTotal}**（約省 **{savingPct}%**）",
      "最終チェック完了・完成照明へ復帰し、仏山工場RFQパックを作成しました：\n- **知乎原文照合ゲート**：{zhihuGateSummary}\n- **法規・搬入チェック**：発注前確認項目 **{complianceCount}件** を自動抽出\n- **仏山工場見積パック（/factory）**：家具 **{furnitureCount}点**＋造作収納 **{cabinetCount}基（{boards}枚・歩留まり{yieldPct}%）**・到着総額 **{foshanTotal}**（約**{savingPct}%**節約）",
    ),
    auditNote: tr(
      "Trusted AI · AI Decides, Never Does Math · {zhihuGateShort} · Ready for /factory",
      "可信 AI · AI 只能决策，不能算账 · {zhihuGateShort} · 直连 /factory",
      "可信 AI · AI 只能決策，不能算賬 · {zhihuGateShort} · 直連 /factory",
      "信頼AI · AIは判断のみ・計算はコード · {zhihuGateShort} · /factory連携",
    ),
    cameraTarget: {
      pos: [0.74, 0.9, 0.9],
      lookAt: [0, 0.06, 0],
      slowOrbitDegPerSec: 5.2,
      transitionMs: 1200,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: null,
      budgetTab: "order",
      cutaway: false,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      copilotOpen: false,
      copilotSamplePrompt: tr(
        "Keep this full showroom setup and adjust the master bedroom or budget to fit our family.",
        "保留这套满配精装方案，帮我继续微调主卧布局或对比日式侘寂风造价。",
        "保留這套滿配精裝方案，幫我繼續微調主臥佈局或對比日式侘寂風造價。",
        "この完成モデルルームを保ったまま、主寝室のレイアウトや予算を微調整してください。",
      ),
      lightingMood: "warm_home",
      highlightTarget: "topbar-export",
      domTarget: "factory-sync-panel",
      animation: "hero_orbit",
    },
  },
  {
    id: "turn-6-minimax-h3",
    stepNumber: 6,
    durationMs: 11000,
    turnLabel: tr("6 Whole-House H3", "6 全屋实景视频", "6 全屋實景影片", "6 全室H3動画"),
    stageTransition: tr(
      "3D → MiniMax-H3-Image → Whole-House Tour",
      "3D → 电影实景图 → 全屋实景漫游视频",
      "3D → 電影實景圖 → 全屋實景漫遊影片",
      "3D → H3実写 → 全室実景漫遊動画",
    ),
    badge: tr(
      "Turn 6 · MiniMax-H3 Whole-House Cinema & Video",
      "第 6 轮 · MiniMax-H3 电影实景图 + 全屋漫游视频",
      "第 6 輪 · MiniMax-H3 電影實景圖 + 全屋漫遊影片",
      "第6ターン · MiniMax-H3 実写＆全室動画",
    ),
    title: tr(
      "Open-Source MiniMax-H3-Image Photoreal Render + MiniMax-H3 Whole-House Walkthrough Video",
      "开源 MiniMax-H3-Image 电影级实景图 + MiniMax-H3 全屋多空间实景漫游视频",
      "開源 MiniMax-H3-Image 電影級實景圖 + MiniMax-H3 全屋多空間實景漫遊影片",
      "オープンソース MiniMax-H3-Image 実写レンダリング ＋ MiniMax-H3 全室実景動画",
    ),
    narration: tr(
      "Plans a spatially adjacent walking route across the home, runs open-source MiniMax-H3-Image (1536×896) for architectural photography realism, then chains every room via MiniMax-H3 FL2VA First-Last-Frame continuity into one seamless whole-house walkthrough video with clickable room chapters and 32kHz stereo ambience.",
      "按户型真实邻接行走动线自动规划全屋无遮挡 3D 机位，先以开源 MiniMax-H3-Image 6 步渲出电影级写实实景图（1536×896），再由 MiniMax-H3 FL2VA 首尾帧无缝串联（一镜到底）合成整套带空间章节跳转与 32kHz 立体声的全屋实景视频。",
      "按戶型真實鄰接行走動線自動規劃全屋無遮擋 3D 機位，先以開源 MiniMax-H3-Image 6 步渲出電影級寫實實景圖（1536×896），再由 MiniMax-H3 FL2VA 首尾幀無縫串聯（一鏡到底）合成整套帶空間章節跳轉與 32kHz 立體聲的全屋實景影片。",
      "実際の隣接歩行ルートに沿って全室の無障害3Dカメラ視点を設計し、MiniMax-H3-Image（1536×896）で映画品質の実写化を行った後、MiniMax-H3 FL2VA 首尾フレーム無縫連結（一鏡通し）で全室を1本の連続動画へ統合します。",
    ),
    liveActionPill: tr(
      "MiniMax-H3 Cinema Live: 3D → MiniMax-H3-Image Photoreal Still → Whole-House Walkthrough Video",
      "MiniMax-H3 实景压轴：3D 原图 → MiniMax-H3-Image 电影级实景图 → 全屋实景漫游视频",
      "MiniMax-H3 實景壓軸：3D 原圖 → MiniMax-H3-Image 電影級實景圖 → 全屋實景漫遊影片",
      "MiniMax-H3 圧巻フィナーレ：3D原図 → MiniMax-H3-Image 実写 → 全室実景ウォーク動画",
    ),
    spotlightCallout: tr(
      "Turn 6 finale: MiniMax-H3-Image photoreal still + MiniMax-H3 whole-house walkthrough video",
      "第 6 轮压轴：MiniMax-H3-Image 电影级实景图 + MiniMax-H3 全屋实景漫游视频",
      "第 6 輪壓軸：MiniMax-H3-Image 電影級實景圖 + MiniMax-H3 全屋實景漫遊影片",
      "第6ターン圧巻：MiniMax-H3-Image 実写パース ＋ MiniMax-H3 全室実景動画",
    ),
    spotlightHint: tr(
      "Stage 6 / 6 · MiniMax-H3-Image Photoreal Render + MiniMax-H3 Whole-House Walkthrough Video",
      "第 6 / 6 轮 · MiniMax-H3-Image 写实图 + MiniMax-H3 全屋实景漫游视频",
      "第 6 / 6 輪 · MiniMax-H3-Image 寫實圖 + MiniMax-H3 全屋實景漫遊影片",
      "第6 / 6ターン · MiniMax-H3-Image 実写＋MiniMax-H3 全室実景動画",
    ),
    userPrompt: tr(
      "Finally, render our home into a cinematic photoreal still with MiniMax-H3-Image, then generate a whole-house multi-room MiniMax-H3 walkthrough video!",
      "最后用 MiniMax-H3-Image 把客厅渲成电影级实景图，再用 MiniMax-H3 一键生成全屋多空间实景漫游视频看看！",
      "最後用 MiniMax-H3-Image 把客廳渲成電影級實景圖，再用 MiniMax-H3 一鍵生成全屋多空間實景漫遊影片睇睇！",
      "仕上げに MiniMax-H3-Image で映画品質の実写パースにし、MiniMax-H3 で全室マルチ空間の実景ウォークスルー動画も生成してください！",
    ),
    thinkingDurationMs: 1900,
    thinkingSteps: [
      tr(
        "① Plan unobstructed 3D multi-room cameras: compute safe eye-level Start→End trajectories inside each room, preserving every wall, window & furniture item with zero distortion.",
        "① 自动规划全屋 3D 无遮挡机位：按户型真实几何计算各空间人眼高度起止轨迹，严格守住墙体门窗与家具位置，零穿墙、零畸变。",
        "① 自動規劃全屋 3D 無遮擋機位：按戶型真實幾何計算各空間人眼高度起止軌跡，嚴格守住牆體門窗與傢俬位置，零穿牆、零畸變。",
        "① 全室無障害3Dカメラ軌道を自動設計：各部屋の安全領域内でアイレベル開始→終了視点を算出し、壁・窓・家具配置を100%保持。",
      ),
      tr(
        "② Run open-source MiniMax-H3-Image 6-step photoreal re-rendering (1536×896): synthesize natural window daylight, oak grain, woven upholstery & architectural shadow depth.",
        "② MiniMax-H3-Image 6 步写实重渲染（1536×896）：注入自然窗光漫反射、实木纹理、织物褶皱与建筑摄影景深，彻底告别 3D 塑料感。",
        "② MiniMax-H3-Image 6 步寫實重渲染（1536×896）：注入自然窗光漫反射、實木紋理、織物褶皺與建築攝影景深，徹底告別 3D 塑膠感。",
        "② オープンソース MiniMax-H3-Image 6ステップ実写再レンダリング（1536×896）：自然光・木目・ファブリック質感を映画品質で再現。",
      ),
      tr(
        "③ Run open-source MiniMax-H3 FL2VA First-Last-Frame Chaining (`fl2v_chain`): feed each rendered segment's final frame seamlessly into the next room's anchor frame — zero hard cuts, zero fade blurs — producing one continuous whole-house video with clickable room chapters & 32kHz stereo ambience.",
        "③ MiniMax-H3 FL2VA 首尾帧无缝串联引擎（fl2v_chain 一镜到底）：将上一段实景尾帧像素级无损衔接至下一空间锚点帧，零硬切零淡出，合成一整套带空间章节与 32kHz 立体声的全屋漫游视频。",
        "③ MiniMax-H3 FL2VA 首尾幀無縫串聯引擎（fl2v_chain 一鏡到底）：將上一段實景尾幀像素級無損銜接至下一空間錨點幀，零硬切零淡出，合成一整套帶空間章節與 32kHz 立體聲的全屋漫遊影片。",
        "③ MiniMax-H3 FL2VA 首尾フレーム無縫連結（fl2v_chain）：各空間の最終フレームを次の空間アンカーへピクセル連続で接続し、カット・フェードなしの1本の全室ウォーク動画とチャプター・32kHzステレオ音声を生成。",
      ),
    ],
    toolCalls: [
      {
        id: "t6-lock-camera",
        code: 'plan_3d_tour_cameras("whole_house")',
        label: tr(
          "① Plan unobstructed 3D multi-room cameras & geometry lock",
          "① 自动规划全屋 3D 房间机位与几何锁定",
          "① 自動規劃全屋 3D 房間機位與幾何鎖定",
          "① 全室3D無障害カメラ軌道＆ジオメトリ固定",
        ),
        runningHint: tr(
          "Computing unobstructed eye-level Start→End camera paths across core rooms…",
          "正在计算全屋核心空间人眼高度无遮挡起止机位与采光轴线…",
          "正在計算全屋核心空間人眼高度無遮擋起止機位與採光軸線…",
          "主要空間の無障害アイレベル開始→終了カメラ軌道を自動算出中…",
        ),
        durationMs: 850,
      },
      {
        id: "t6-h3-image",
        code: 'minimax_h3_image("1536×896", steps=6)',
        label: tr(
          "② MiniMax-H3-Image 6-step photoreal render (1536×896)",
          "② MiniMax-H3-Image 6 步写实重渲染（1536×896）",
          "② MiniMax-H3-Image 6 步寫實重渲染（1536×896）",
          "② MiniMax-H3-Image 6ステップ実写化（1536×896）",
        ),
        runningHint: tr(
          "Rendering architectural photography still via open-source MiniMax-H3-Image (1536×896)…",
          "正在由开源 MiniMax-H3-Image 进行 6 步电影级写实重渲染（1536×896）…",
          "正在由開源 MiniMax-H3-Image 進行 6 步電影級寫實重渲染（1536×896）…",
          "MiniMax-H3-Image（1536×896）で建築写真クオリティの実写パースを生成中…",
        ),
        durationMs: 1100,
      },
      {
        id: "t6-h3-video",
        code: 'minimax_h3_tour("FL2VA-Chain", "fl2v_chain")',
        label: tr(
          "③ MiniMax-H3 FL2VA First-Last-Frame Seamless Chain (chapters + 32kHz stereo)",
          "③ MiniMax-H3 FL2VA 首尾帧无缝串联一整套全屋视频（空间章节 + 32kHz 立体声）",
          "③ MiniMax-H3 FL2VA 首尾幀無縫串聯一整套全屋影片（空間章節 + 32kHz 立體聲）",
          "③ MiniMax-H3 FL2VA 首尾フレーム無縫連結 全室動画（チャプター＋32kHzステレオ）",
        ),
        runningHint: tr(
          "Chaining whole-house rooms via FL2VA first-last-frame continuity into one seamless video with chapters…",
          "正在通过 MiniMax-H3 FL2VA 首尾帧无缝串联（一镜到底）合成整套全屋实景视频与交互章节…",
          "正在透過 MiniMax-H3 FL2VA 首尾幀無縫串聯（一鏡到底）合成整套全屋實景影片與互動章節…",
          "MiniMax-H3 FL2VA 首尾フレーム無縫連結で全室を1本の連続動画とチャプターへ統合中…",
        ),
        durationMs: 1150,
      },
    ],
    aiReplyTemplate: tr(
      "Cinematic photoreal render & whole-house walkthrough video are live on stage — **100% generated by open-source MiniMax-H3-Image + MiniMax-H3** directly from this showroom's 3D geometry:\n- **MiniMax-H3-Image (1536×896 · 6-step)**: Strictly locks every original 3D wall, window, curtain, sofa, lamp & dining table — **zero geometric distortion, zero plastic CGI feel**\n- **MiniMax-H3 FL2VA Seamless First-Last-Frame Chain (`fl2v_chain` · 24fps · 32kHz Stereo)**: Connects adjacent rooms along a real walking route into **one continuous video with zero hard cuts**, complete with **synced clickable room chapter pills** and native **32kHz stereo ambience**\n- **Generate Your Own Home Tour**: Open **Render Studio → Whole-House AI Video** anytime to pick and order rooms (1–6 spaces) and auto-capture unobstructed 3D anchors!",
      "电影级实景图与全屋实景漫游视频已在左侧画布呈现——本画面 **100% 由开源模型 MiniMax-H3-Image + MiniMax-H3** 基于当前示范屋 3D 几何真实生成：\n- **MiniMax-H3-Image 写实图（1536×896 · 6 步）**：严守原 3D 墙体门窗、窗帘、沙发、茶几、落地灯与餐桌全部几何位置，**零畸变、零塑料感**\n- **MiniMax-H3 FL2VA 首尾帧无缝串联（一镜到底 · 24fps）**：按真实邻接行走动线将全屋各空间首尾帧像素级无缝串联为**一整套连贯漫游视频（零硬切零淡出）**，支持**空间章节胶囊秒切**与原生 **32kHz 立体声环境音**\n- **一键生成你家的全屋漫游**：可点击 **「效果图 → 全屋实景视频」**，自由勾选排序 1–6 个空间，自动采集无遮挡 3D 机位直出全屋一镜到底大片！",
      "電影級實景圖與全屋實景漫遊影片已在左側畫布呈現——本畫面 **100% 由開源模型 MiniMax-H3-Image + MiniMax-H3** 基於目前示範屋 3D 幾何真實生成：\n- **MiniMax-H3-Image 寫實圖（1536×896 · 6 步）**：嚴守原 3D 牆體門窗、窗簾、梳化、茶几與餐桌全部幾何位置，**零畸變、零塑膠感**\n- **MiniMax-H3 FL2VA 首尾幀無縫串聯（一鏡到底 · 24fps）**：按真實鄰接行走動線將全屋各空間首尾幀無縫串聯為**一整套連貫漫遊影片**，支援**空間章節膠囊秒切**與 **32kHz 立體聲環境音**\n- **一鍵生成你家的全屋漫遊**：可點擊 **「效果圖 → 全屋實景影片」**，自由勾選排序 1–6 個空間，自動採集無遮擋 3D 機位直出全屋一鏡到底大片！",
      "映画品質の実写パースと全室実景ウォークスルー動画をステージに表示しました — 本映像は現在のモデルルーム3Dから **オープンソース MiniMax-H3-Image ＋ MiniMax-H3 で100%リアル生成** したものです：\n- **MiniMax-H3-Image（1536×896 · 6ステップ）**：元の3D壁・窓・家具配置を厳密にロックし、**歪みゼロ・プラスチック感ゼロ**\n- **MiniMax-H3 FL2VA 首尾フレーム無縫連結（一鏡通し · 24fps）**：隣接動線に沿って全室を**カット・フェードなしの1本の連続動画**へ統合し、**空間チャプター切替**と **32kHzステレオ環境音** を搭載\n- **自宅で全室漫遊を生成**：**「レンダリング → 全室AI実景動画」** から1〜6空間を選び、無障害3D自動撮影でいつでも生成できます！",
    ),
    auditNote: tr(
      "100% Open-Source MiniMax-H3-Image + MiniMax-H3 FL2VA Chain · 3D Geometry Locked · Whole-House Chapters · 32kHz Stereo",
      "100% 开源模型 MiniMax-H3-Image + MiniMax-H3 首尾帧无缝串联（一镜到底）· 锁定 3D 几何 · 空间章节 · 32kHz 立体声",
      "100% 開源模型 MiniMax-H3-Image + MiniMax-H3 首尾幀無縫串聯（一鏡到底）· 鎖定 3D 幾何 · 空間章節 · 32kHz 立體聲",
      "100% オープンソース MiniMax-H3-Image ＋ MiniMax-H3 FL2VA無縫連結 · 3D幾何ロック · 空間チャプター · 32kHzステレオ",
    ),
    cameraTarget: {
      pos: [0.46, 0.42, 0.56],
      lookAt: [-0.08, 0.16, -0.1],
      slowOrbitDegPerSec: 1.8,
      transitionMs: 1100,
      focusHint: "living",
    },
    action: {
      viewport: "design",
      activeTool: null,
      cutaway: false,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      copilotOpen: false,
      copilotSamplePrompt: tr(
        "Keep this full showroom setup and render the master bedroom or restyle into Japandi Wabi-Sabi.",
        "保留这套满配精装方案，帮我继续调整主卧格局或切换日式侘寂风再渲实景图。",
        "保留這套滿配精裝方案，幫我繼續調整主臥格局或切換日式侘寂風再渲實景圖。",
        "この完成モデルルームを保ったまま、主寝室を調整するかジャパンディ侘び寂びへ変更してください。",
      ),
      lightingMood: "warm_home",
      highlightTarget: "topbar-export",
      domTarget: "h3-showcase-stage",
      animation: "minimax_h3_showcase",
    },
  },
];

// ── Deterministic Cumulative 3D State & Metrics Engine (Stage 0 → Turn 1..5) ──

export type DemoTurnMetrics = {
  areaM2: number;
  // Turn 1
  tilingAreaM2: number;
  clearHeightM: string;
  downlightCount: number;
  hardDecorTotal: string;
  // Turn 2
  furnitureCount: number;
  wetZoneCount: number;
  furnishedRooms: number;
  totalRooms: number;
  furnitureSubtotal: string;
  // Turn 3
  cabinetCount: number;
  boards: string | number;
  yieldPct: string | number;
  foshanTotal: string;
  foshanTotalLocal: number;
  localRetailRange: string;
  localMidLocal: number;
  savingAmount: string;
  savingPct: number;
  cbm: number;
  freightMode: "LCL" | "FCL";
  currency: string;
  // Turn 4
  circuits: number;
  plumbingRuns: number;
  bridges: number;
  fengshuiBeforeScore: number;
  fengshuiAfterScore: number;
  fengshuiRemedySummary: I18n;
  wealthCornerStatus: "adorned" | "empty" | "blocked" | "none";
  remedyApplied: boolean;
  // Turn 5
  complianceCount: number;
};

export type ConversationalDemoState = {
  turn: DemoTurnNumber;
  design: Design;
  fengshuiBefore: FengshuiReport | null;
  fengshuiAfter: FengshuiReport | null;
  metrics: DemoTurnMetrics;
};

export type ConversationalDemoBundle = {
  bareDesign: Design;
  turn1StyleOnlyDesign: Design;
  turn1Design: Design;
  turn2SoftOnlyDesign: Design;
  turn2Design: Design;
  turn3Design: Design;
  preRemedyDesign: Design;
  turn4Design: Design;
  turn5Design: Design;
  fengshuiBefore: FengshuiReport;
  fengshuiAfter: FengshuiReport;
  metricsByTurn: Record<DemoTurnNumber, DemoTurnMetrics>;
};

export function demoSpeedMultiplier(speed: DemoPacingSpeed): number {
  if (speed === "instant") return 0;
  if (speed === "2x") return 0.5;
  return 1;
}

export function computeTypingDurationMs(prompt: string, speed: DemoPacingSpeed): number {
  const mult = demoSpeedMultiplier(speed);
  if (mult === 0) return 0;
  const raw = Math.max(1200, Math.min(1550, Math.round(prompt.length * 24)));
  return Math.max(200, Math.round(raw * mult));
}

export type DemoTypingTickState = {
  virtualElapsedMs: number;
  typedChars: number;
  isSendingFlash: boolean;
  finished: boolean;
};

/**
 * Pure monotonic step function for DemoDirector Phase 1 typing choreography.
 * Advances a virtual clock scaled by the live pacing speed (`1x` / `2x`) so:
 * - Parent re-renders never reset or truncate progress
 * - Mid-turn speed switches dynamically scale the remaining time without rewinding text
 */
export function advanceDemoTypingTick(params: {
  prev: DemoTypingTickState;
  deltaMs: number;
  promptLength: number;
  baseTypingMs: number;
  baseSendFlashMs?: number;
  speed: DemoPacingSpeed;
}): DemoTypingTickState {
  const { prev, promptLength, baseTypingMs, speed } = params;
  const baseSendFlashMs = params.baseSendFlashMs ?? 190;
  const safePromptLen = Math.max(0, Math.trunc(promptLength));

  if (prev.finished || speed === "instant" || safePromptLen === 0) {
    return {
      virtualElapsedMs: Math.max(prev.virtualElapsedMs, baseTypingMs + baseSendFlashMs),
      typedChars: safePromptLen,
      isSendingFlash: false,
      finished: true,
    };
  }

  const mult = demoSpeedMultiplier(speed);
  const rate = mult > 0 ? 1 / mult : 1;
  const clampedDt = Math.max(0, Math.min(250, Number.isFinite(params.deltaMs) ? params.deltaMs : 0));
  const nextVirtual = prev.virtualElapsedMs + clampedDt * rate;
  const safeBaseTyping = Math.max(1, baseTypingMs);

  if (nextVirtual < safeBaseTyping) {
    const rawChars = Math.min(
      safePromptLen,
      Math.max(1, Math.ceil((nextVirtual / safeBaseTyping) * safePromptLen)),
    );
    return {
      virtualElapsedMs: nextVirtual,
      typedChars: Math.max(prev.typedChars, rawChars),
      isSendingFlash: false,
      finished: false,
    };
  }

  if (nextVirtual < safeBaseTyping + baseSendFlashMs) {
    return {
      virtualElapsedMs: nextVirtual,
      typedChars: safePromptLen,
      isSendingFlash: true,
      finished: false,
    };
  }

  return {
    virtualElapsedMs: nextVirtual,
    typedChars: safePromptLen,
    isSendingFlash: false,
    finished: true,
  };
}

/**
 * Resolves the exact 3D visual sub-stage for a given turn, choreography phase, and completed tool count.
 * Guarantees lockstep 3D scene progression as each tool flips from running -> done.
 */
export function resolveDemoVisualStage(
  turn: DemoTurnNumber,
  phase: DemoTurnPhase,
  completedTools: number,
): DemoVisualStage {
  if (turn === 0) {
    return {
      turn: 0,
      completedTools: 0,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      h3ShowcaseStage: "none",
    };
  }
  const step = getDemoStep(turn - 1);
  const totalTools = step.toolCalls.length;
  const effectiveCompleted =
    phase === "typing" || phase === "thinking"
      ? 0
      : phase === "replying" || phase === "done"
        ? totalTools
        : Math.max(0, Math.min(totalTools, Math.trunc(completedTools)));

  // Progressive 3D overlay flags per turn & completed tool index
  if (turn === 3) {
    return {
      turn,
      completedTools: effectiveCompleted,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: effectiveCompleted >= 1,
      h3ShowcaseStage: "none",
    };
  }
  if (turn === 4) {
    return {
      turn,
      completedTools: effectiveCompleted,
      xray: effectiveCompleted >= 1,
      fengshuiOverlay: effectiveCompleted >= 2,
      cabinetDoorsOpen: false,
      h3ShowcaseStage: "none",
    };
  }
  if (turn === 5) {
    // Before tool 1 completes, still displaying Turn 4's X-Ray & Fengshui until audit flips back to warm showroom
    const stillOnTurn4 = effectiveCompleted === 0;
    return {
      turn,
      completedTools: effectiveCompleted,
      xray: stillOnTurn4,
      fengshuiOverlay: stillOnTurn4,
      cabinetDoorsOpen: false,
      h3ShowcaseStage: "none",
    };
  }
  if (turn === 6) {
    // Turn 6 MiniMax-H3 Cinema Showcase:
    // - Tool 0 (typing/thinking/locking camera): live 3D living room
    // - Tool 1..2 (h3_image): 3D ⇄ MiniMax-H3-Image photoreal reveal
    // - Tool 3+ (replying/done): MiniMax-H3 5.17s walkthrough video
    const h3ShowcaseStage: DemoH3ShowcaseStage =
      effectiveCompleted <= 0
        ? "none"
        : effectiveCompleted < totalTools
          ? "h3_image"
          : "h3_video";
    return {
      turn,
      completedTools: effectiveCompleted,
      xray: false,
      fengshuiOverlay: false,
      cabinetDoorsOpen: false,
      h3ShowcaseStage,
    };
  }
  return {
    turn,
    completedTools: effectiveCompleted,
    xray: false,
    fengshuiOverlay: false,
    cabinetDoorsOpen: false,
    h3ShowcaseStage: "none",
  };
}

const fmtMoney = (currency: string, amount: number): string =>
  `${currency} ${Math.round(amount).toLocaleString("en")}`;

/** Pure Stage 0: Bare Shell Empty Apartment (raw concrete floor, unpainted plaster walls, no ceiling drop, 0 furniture, 0 cabinets). */
export function buildBareShellDesign(fp: Floorplan, baseDesign: Design): Design {
  const ceilingH = baseDesign.ceilingWall?.ceilingHeightM ?? baseDesign.electric?.ceilingH ?? 2.6;
  const bareRooms: Record<string, RoomFloorTiling> = {};
  for (const r of fp.rooms) {
    bareRooms[r.id] = {
      material: "stone",
      presetId: "bare-concrete",
      tileW: 1200,
      tileH: 1200,
      pattern: "straight",
      groutMm: 1,
      groutColor: "#a6a9ac",
      color: "#b8babd",
      skirting: false,
      wastagePct: 0,
    };
  }
  return {
    ...baseDesign,
    placements: [],
    finishes: { wallColor: "#dcdcd8", wallpaper: "plain", floor: "tile" },
    tiling: { rooms: bareRooms, walls: {}, doors: {}, kerfMm: 3, minOffcutMm: 40 },
    cabinets: {
      items: [],
      boardFormatId: "std_1220x2440",
      kerfMm: 4,
      minOffcutMm: 150,
    },
    ceilingWall: {
      ceilingHeightM: ceilingH,
      rooms: {},
      featureWalls: [],
    },
    lighting: {
      mood: "daylight",
      season: "equinox",
      hour: 11.5,
      showHeatmap: false,
    },
    themeMeta: undefined,
  };
}

/** Pure Turn 1: Cream Wood wall/floor finishes + floating no-main-light living ceiling (still 0 furniture, 0 cabinets). */
function buildTurn1HardDecorDesign(fp: Floorplan, baseDesign: Design): Design {
  const ceilingH = baseDesign.ceilingWall?.ceilingHeightM ?? baseDesign.electric?.ceilingH ?? 2.6;
  const creamTheme = getStyleTheme("cream_wood");
  const rawTiling = buildThemeTilingSettings(fp, creamTheme);
  // Enhance living & bedroom rooms with warm soft-matte herringbone/stagger wood-grain planks
  const enhancedRooms: Record<string, RoomFloorTiling> = { ...(rawTiling.rooms ?? {}) };
  for (const room of fp.rooms) {
    if (room.kind === "living" || room.kind === "dining" || room.kind === "bedroom" || room.kind === "study") {
      const existing = enhancedRooms[room.id];
      enhancedRooms[room.id] = {
        ...(existing ?? {
          material: "wood",
          tileW: 200,
          tileH: 1000,
          pattern: "stagger_369",
          groutMm: 2,
          groutColor: "#cdb89c",
          color: "#d7be9b",
          skirting: true,
        }),
        material: "wood",
        tileW: 200,
        tileH: 1000,
        pattern: "stagger_369",
        color: room.kind === "bedroom" ? "#d4b690" : "#dcc4a2",
        groutColor: "#c9b394",
        skirting: true,
      };
    }
  }
  const optimizedTiling = optimizeAllOrigins(fp, { ...rawTiling, rooms: enhancedRooms }).settings;

  // Build ceiling settings with living room upgraded to floating (suspended) no-main-light ceiling
  const baseCw = defaultCeilingWallSettings(fp, ceilingH);
  const roomsCw: Record<string, RoomCeilingConfig> = { ...baseCw.rooms };
  for (const room of fp.rooms) {
    if (room.kind === "living" && roomsCw[room.id]) {
      roomsCw[room.id] = {
        ...roomsCw[room.id],
        style: "suspended",
        dropMm: 160,
        coveLed: true,
        downlightCount: Math.max(6, roomsCw[room.id].downlightCount),
        borderWidthMm: 260,
        accentColor: "#f7f3ec",
      };
    }
  }

  return {
    ...baseDesign,
    placements: [],
    finishes: { ...creamTheme.finishes },
    tiling: optimizedTiling,
    cabinets: {
      items: [],
      boardFormatId: "std_1220x2440",
      kerfMm: 4,
      minOffcutMm: 150,
    },
    ceilingWall: {
      ...baseCw,
      rooms: roomsCw,
    },
    lighting: {
      mood: "warm_home",
      season: "equinox",
      hour: 15.5,
      showHeatmap: false,
    },
    themeMeta: {
      themeId: "cream_wood",
      appliedAt: baseDesign.themeMeta?.appliedAt ?? 1,
    },
  };
}

/**
 * Pure Turn 2: Ensures a magazine-grade showroom furniture + wet-zone fixture set across ALL rooms
 * (reusing valid baseDesign placements and deterministically filling any missing living/bedroom/kitchen/dual-bath/balcony fixtures with 0 clipping).
 */
export function buildShowroomPlacements(fp: Floorplan, baseDesign: Design): Placement[] {
  const existing = (baseDesign.placements ?? [])
    .filter((p) => Boolean(findItem(p.itemId)) && (p.levelIndex ?? 0) === 0)
    .map((p) => ({ ...p }));

  const baseCabOpts = baseDesign.cabinets?.items?.length ? { cabinets: baseDesign.cabinets } : undefined;
  const placements: Placement[] = [];
  // Keep valid non-overlapping base placements first
  for (const p of existing) {
    if (validate(fp, placements, p, { checkDoorSwing: false, ...baseCabOpts }).ok) {
      placements.push(p);
    }
  }

  let seq = 1;
  const nextUid = (prefix: string) => {
    let uid = `demo_${prefix}_${seq++}`;
    while (placements.some((p) => p.uid === uid)) uid = `demo_${prefix}_${seq++}`;
    return uid;
  };

  const tryPlace = (
    primaryId: string,
    roomId: string,
    fallbackId?: string,
    nearUid?: string,
    facingUid?: string,
  ): Placement | null => {
    const attempt = (itemId: string) => {
      if (!findItem(itemId)) return null;
      const p = autoPlace(fp, placements, nextUid("sh"), itemId, roomId, nearUid, facingUid, {
        checkDoorSwing: true,
        ...baseCabOpts,
      });
      if (p) placements.push(p);
      return p;
    };
    return attempt(primaryId) ?? (fallbackId ? attempt(fallbackId) : null);
  };

  const roomItems = (roomId: string) => placements.filter((p) => p.roomId === roomId);
  const roomHasCat = (roomId: string, cat: string) =>
    roomItems(roomId).some((p) => findItem(p.itemId)?.category === cat);

  const hasSeparateDining = fp.rooms.some((r) => r.kind === "dining");

  for (const room of fp.rooms) {
    if (room.kind === "living") {
      if (roomItems(room.id).length === 0) {
        const sofa = tryPlace("SOF-JP-3", room.id);
        const hasCustomTvWall = (baseDesign.cabinets?.items ?? []).some(
          (c) => c.kind === "tv_wall" && c.roomId === room.id && (c.levelIndex ?? 0) === 0,
        );
        if (sofa) {
          tryPlace("RUG-WOOL-2x3", room.id, undefined, sofa.uid);
          tryPlace("TBL-COF-OAK", room.id, undefined, sofa.uid);
          const tv = hasCustomTvWall ? null : tryPlace("CAB-TV-OAK", room.id, undefined, undefined, sofa.uid);
          tryPlace("LMP-FLR-PAPER", room.id, undefined, sofa.uid);
          tryPlace("PLT-OLIVE-150", room.id, undefined, tv?.uid ?? sofa.uid);
        }
        if (!hasSeparateDining && room.area >= 16) {
          const tbl = tryPlace("TBL-DIN-4", room.id);
          if (tbl) {
            for (let i = 0; i < 4; i++) tryPlace("CHR-DIN-WD", room.id, undefined, tbl.uid);
          }
        }
      }
    } else if (room.kind === "dining") {
      if (roomItems(room.id).length === 0) {
        const tbl = tryPlace(room.area >= 12 ? "TBL-DIN-4" : "TBL-DIN-PINE", room.id);
        if (tbl) {
          const cnt = room.area >= 12 ? 4 : 2;
          for (let i = 0; i < cnt; i++) tryPlace("CHR-DIN-WD", room.id, undefined, tbl.uid);
        }
      }
    } else if (room.kind === "bedroom") {
      if (roomItems(room.id).length === 0) {
        const bedChain =
          room.area >= 14
            ? ["BED-Q-OAK", "BED-Q-PINE", "BED-D-MT", "BED-S-90"]
            : room.area >= 10.5
              ? ["BED-Q-PINE", "BED-D-MT", "BED-S-90"]
              : ["BED-S-90"];
        let bed: Placement | null = null;
        for (const bedId of bedChain) {
          bed = tryPlace(bedId, room.id);
          if (bed) break;
        }
        if (bed) {
          tryPlace("RUG-BED-12x18", room.id, undefined, bed.uid);
          tryPlace("NS-OAK", room.id, "NS-PINE", bed.uid);
          if (room.area >= 13) tryPlace("NS-OAK", room.id, "NS-PINE", bed.uid);
          const hasCustomWardrobe = (baseDesign.cabinets?.items ?? []).some(
            (c) => c.kind === "wardrobe" && c.roomId === room.id && (c.levelIndex ?? 0) === 0,
          );
          if (room.area >= 12 && !hasCustomWardrobe) {
            tryPlace("WDR-2D-OAK", room.id);
          } else if (room.area < 12) {
            const desk = tryPlace("DSK-OAK-12", room.id, "DSK-PINE");
            if (desk) tryPlace("CHR-OFF", room.id, undefined, desk.uid);
          }
        }
      }
    } else if (room.kind === "kitchen") {
      if (!roomHasCat(room.id, "fridge")) {
        tryPlace("APP-FRIDGE-2D", room.id, "APP-FRIDGE-SLIM");
      }
      if (!roomHasCat(room.id, "kitchen_counter")) {
        tryPlace("KIT-PREP-120", room.id);
      }
    } else if (room.kind === "bathroom") {
      if (!roomHasCat(room.id, "shower_enclosure")) {
        tryPlace("BTH-SHW-90", room.id, "BTH-SHW-80");
      }
      if (!roomHasCat(room.id, "bath_vanity")) {
        tryPlace("BTH-VAN-80", room.id, "BTH-VAN-65");
      }
      if (!roomHasCat(room.id, "toilet")) {
        tryPlace("BTH-WC-01", room.id, "BTH-WC-SLIM");
      }
    } else if (room.kind === "balcony") {
      if (roomItems(room.id).length === 0) {
        const tbl = tryPlace("OUT-TBL-RD", room.id);
        tryPlace("OUT-CHR-RAT", room.id, "OUT-CHR-FOLD", tbl?.uid);
        tryPlace("OUT-PLT-BOX", room.id);
      }
    } else if (room.kind === "genkan" || room.kind === "other") {
      if (roomItems(room.id).length === 0) {
        tryPlace("SHO-SLIM", room.id, "SHO-BENCH");
      }
    }
  }

  return placements;
}

const WET_ZONE_CATS = new Set(["bath_vanity", "toilet", "shower_enclosure", "fridge", "kitchen_counter"]);
const FURNISHABLE_KINDS = new Set(["living", "dining", "bedroom", "kitchen", "bathroom", "balcony"]);

/**
 * Precomputes all cumulative conversational demo designs (including progressive per-tool intermediate stages)
 * and real deterministic engine metrics ONCE per (floorplan, baseDesign) for O(1) 60fps tool-step transitions.
 */
export function buildConversationalDemoBundle(
  fp: Floorplan,
  baseDesign: Design,
): ConversationalDemoBundle {
  const ceilingH = baseDesign.ceilingWall?.ceilingHeightM ?? baseDesign.electric?.ceilingH ?? 2.6;
  const totalAreaM2 = Math.round(fp.rooms.reduce((s, r) => s + r.area, 0) * 10) / 10;

  // Stage 0: Bare Shell Empty Apartment
  const bareDesign = buildBareShellDesign(fp, baseDesign);

  // Stage 1: Cream Wood Hard Finishes + Floating Ceiling (0 furniture, 0 cabinets)
  const turn1Design = buildTurn1HardDecorDesign(fp, baseDesign);
  const turn1StyleOnlyDesign: Design = {
    ...turn1Design,
    ceilingWall: bareDesign.ceilingWall,
  };
  const t1Cost = computeThemeCostBreakdown(turn1Design, turn1Design.market, undefined, fp);
  const t1Tiling = tilingPlan({
    fp,
    settings: turn1Design.tiling,
    placements: [],
    lookup: findItem,
    ceilingH,
  });
  const t1Cw = ceilingWallPlan({
    fp,
    settings: turn1Design.ceilingWall,
    market: turn1Design.market,
    ceilingH,
  });
  const livingCw = t1Cw.rooms.find((r) => fp.rooms.find((rm) => rm.id === r.roomId)?.kind === "living") ?? t1Cw.rooms[0];
  const clearHeightM = livingCw ? livingCw.clearHeight.mainClearHeightM.toFixed(2) : (ceilingH - 0.16).toFixed(2);
  const downlightCount = t1Cw.rooms.reduce((s, r) => s + r.config.downlightCount, 0);
  const tilingAreaM2 = Math.round(t1Tiling.bom.lines.reduce((s, l) => s + l.buyAreaM2, 0) * 10) / 10;
  const hardDecorTotal = fmtMoney(t1Cost.currency, t1Cost.hardDecorLocal + t1Cost.tilingLocal);

  // Stage 2: Full Showroom Soft Furnishings + Kitchen & Dual Bathrooms (0 cabinets yet)
  const showroomPlacements = buildShowroomPlacements(fp, baseDesign);
  const dryShowroomPlacements = showroomPlacements.filter(
    (p) => !WET_ZONE_CATS.has(findItem(p.itemId)?.category ?? ""),
  );
  const turn2SoftOnlyDesign: Design = {
    ...turn1Design,
    placements: dryShowroomPlacements,
  };
  const turn2Design: Design = {
    ...turn1Design,
    placements: showroomPlacements,
  };
  const turn2Budget = computeBudget(turn2Design.placements, turn2Design.market, turn2Design.quotes);
  const wetZoneCount = showroomPlacements.filter((p) => WET_ZONE_CATS.has(findItem(p.itemId)?.category ?? "")).length;
  const furnishableRooms = fp.rooms.filter((r) => FURNISHABLE_KINDS.has(r.kind));
  const furnishedRooms = furnishableRooms.filter((r) => showroomPlacements.some((p) => p.roomId === r.id)).length;

  // Stage 3: 4-Zone Parametric Custom Cabinets + Foshan Factory Direct Savings
  const hasBaseCabs = Boolean(baseDesign.cabinets?.items && baseDesign.cabinets.items.length > 0);
  const suggestedCabinets: CabinetSettings =
    hasBaseCabs && baseDesign.cabinets
      ? { ...baseDesign.cabinets, boardFormatId: "std_1220x2440", kerfMm: 4 }
      : {
          ...suggestCabinetsForFloorplan(fp, ceilingH, { placements: showroomPlacements }),
          boardFormatId: "std_1220x2440",
          kerfMm: 4,
        };
  // Harmonize cabinet colors to cream_wood theme cleanly
  const creamApplied = applyStyleTheme(
    { ...turn2Design, cabinets: suggestedCabinets },
    "cream_wood",
    { ensureCabinets: true, includeComparison: false, fp },
  );
  const turn3Cabinets: CabinetSettings = {
    ...(creamApplied.design.cabinets ?? suggestedCabinets),
    boardFormatId: "std_1220x2440",
    kerfMm: 4,
  };
  const turn3Design: Design = {
    ...turn2Design,
    cabinets: turn3Cabinets,
  };
  const cabBom = turn3Cabinets.items.length > 0 ? buildCabinetBom(turn3Cabinets, turn3Design.market) : null;
  const turn3Budget = computeBudget(
    turn3Design.placements,
    turn3Design.market,
    turn3Design.quotes,
    turn3Design.cabinets,
    turn3Design.levels,
    fp,
  );

  // Stage 4: MEP X-Ray Routing + Deterministic Spatial Fengshui Audit & One-Click Remedy
  const enrichedElectric: ElectricSettings = {
    ...defaultElectric(turn3Design.market),
    ...turn3Design.electric,
    smartLevel:
      turn3Design.electric?.smartLevel && turn3Design.electric.smartLevel !== "none"
        ? turn3Design.electric.smartLevel
        : "wireless",
    routingMode: turn3Design.electric?.routingMode ?? "water_top_elec_floor",
    acType: turn3Design.electric?.acType ?? "multi",
  };
  const preRemedyDesign: Design = {
    ...turn3Design,
    electric: enrichedElectric,
  };
  const fsBefore = analyzeFengshui(null, preRemedyDesign, 0, fp);
  let turn4Design: Design = preRemedyDesign;
  const appliedMessages: I18n[] = [];
  const actionable = [
    ...fsBefore.findings.filter((f) => f.action && f.severity === "warning"),
    ...fsBefore.findings.filter((f) => f.action && f.severity === "advisory"),
    ...fsBefore.findings.filter((f) => f.action && f.severity === "good"),
  ];
  for (const finding of actionable) {
    if (appliedMessages.length >= 2) break;
    const res = applyFengshuiRemedy(null, turn4Design, finding.id, fp);
    if (res.ok) {
      turn4Design = res.design;
      appliedMessages.push(res.message);
    }
  }
  const fsAfter = analyzeFengshui(null, turn4Design, 0, fp);
  const fengshuiRemedySummary: I18n =
    appliedMessages.length > 0
      ? appliedMessages[0]
      : tr(
          "Layout passed primary sightline & backing checks — wealth corner marked in 3D",
          "户型主轴与靠墙格局均已达标，已在 3D 标出客厅「明财位」",
          "戶型主軸與靠牆格局均已達標，已在 3D 標出客廳「明財位」",
          "主要な動線・背壁チェックを通過し、3D上に明財位をマーキングしました",
        );

  const elecPlan = electricalPlan({
    fp,
    placements: turn4Design.placements,
    utilityPoints: turn4Design.utilityPoints,
    settings: enrichedElectric,
    market: turn4Design.market,
    lookup: findItem,
    levels: turn4Design.levels,
  });
  const plumbPlan = plumbingPlan({
    fp,
    utilityPoints: turn4Design.utilityPoints,
    settings: enrichedElectric,
    market: turn4Design.market,
    levels: turn4Design.levels,
  });
  const crossings = detectMepCrossings({
    circuits: elecPlan.circuits,
    dataRoute: elecPlan.dataRoute,
    plumbingRuns: plumbPlan.runs,
  });

  // Stage 5: Final Finished Showroom (clean warm lighting, X-Ray OFF, remediated full home!)
  const turn5Design: Design = {
    ...turn4Design,
    lighting: {
      mood: "warm_home",
      season: "summer",
      hour: 16.5,
      showHeatmap: false,
    },
  };
  const complianceCount =
    checkCompliance(turn5Design.placements, turn5Design.market).length +
    checkAccess(turn5Design.placements).length +
    checkRules(turn5Design).length;

  const finalBudget = computeBudget(
    turn5Design.placements,
    turn5Design.market,
    turn5Design.quotes,
    turn5Design.cabinets,
    turn5Design.levels,
    fp,
  );

  const makeMetrics = (activeBudget: typeof turn3Budget): DemoTurnMetrics => {
    const localMidLocal = Math.round((activeBudget.retailLowLocal + activeBudget.retailHighLocal) / 2);
    return {
      areaM2: totalAreaM2,
      tilingAreaM2,
      clearHeightM,
      downlightCount,
      hardDecorTotal,
      furnitureCount: turn2Design.placements.length,
      wetZoneCount,
      furnishedRooms,
      totalRooms: Math.max(1, furnishableRooms.length),
      furnitureSubtotal: fmtMoney(turn2Budget.currency, turn2Budget.totalLocal),
      cabinetCount: turn3Cabinets.items.length,
      boards: cabBom ? cabBom.layout.totalSheets : "—",
      yieldPct: cabBom ? Math.round(cabBom.layout.overallUtilizationPct) : "—",
      foshanTotal: fmtMoney(activeBudget.currency, activeBudget.totalLocal),
      foshanTotalLocal: Math.round(activeBudget.totalLocal),
      localRetailRange: `${fmtMoney(activeBudget.currency, activeBudget.retailLowLocal)}–${fmtMoney(activeBudget.currency, activeBudget.retailHighLocal)}`,
      localMidLocal,
      savingAmount: fmtMoney(activeBudget.currency, Math.max(0, activeBudget.savingLocal)),
      savingPct: Math.max(0, activeBudget.savingPct),
      cbm: activeBudget.cbm,
      freightMode: activeBudget.freightMode,
      currency: activeBudget.currency,
      circuits: elecPlan.circuits.length,
      plumbingRuns: plumbPlan.runs.length,
      bridges: crossings.length,
      fengshuiBeforeScore: fsBefore.score,
      fengshuiAfterScore: fsAfter.score,
      fengshuiRemedySummary,
      wealthCornerStatus: fsAfter.wealthCorner?.status ?? "none",
      remedyApplied: appliedMessages.length > 0,
      complianceCount,
    };
  };

  const preTurn4Metrics = makeMetrics(turn3Budget);
  const postTurn4Metrics = makeMetrics(finalBudget);
  const metricsByTurn: Record<DemoTurnNumber, DemoTurnMetrics> = {
    0: preTurn4Metrics,
    1: preTurn4Metrics,
    2: preTurn4Metrics,
    3: preTurn4Metrics,
    4: postTurn4Metrics,
    5: postTurn4Metrics,
    6: postTurn4Metrics,
  };

  return {
    bareDesign,
    turn1StyleOnlyDesign,
    turn1Design,
    turn2SoftOnlyDesign,
    turn2Design,
    turn3Design,
    preRemedyDesign,
    turn4Design,
    turn5Design,
    fengshuiBefore: fsBefore,
    fengshuiAfter: fsAfter,
    metricsByTurn,
  };
}

/** O(1) selector returning the progressive 3D design snapshot for `(turn, completedTools)`. */
export function selectConversationalDemoState(
  bundle: ConversationalDemoBundle,
  turn: DemoTurnNumber,
  completedTools = Number.POSITIVE_INFINITY,
): ConversationalDemoState {
  let design: Design;
  if (turn === 0) {
    design = bundle.bareDesign;
  } else if (turn === 1) {
    if (completedTools <= 0) design = bundle.bareDesign;
    else if (completedTools === 1) design = bundle.turn1StyleOnlyDesign;
    else design = bundle.turn1Design;
  } else if (turn === 2) {
    if (completedTools <= 0) design = bundle.turn1Design;
    else if (completedTools === 1) design = bundle.turn2SoftOnlyDesign;
    else design = bundle.turn2Design;
  } else if (turn === 3) {
    if (completedTools <= 0) design = bundle.turn2Design;
    else design = bundle.turn3Design;
  } else if (turn === 4) {
    if (completedTools <= 0) design = bundle.turn3Design;
    else if (completedTools < 3) design = bundle.preRemedyDesign;
    else design = bundle.turn4Design;
  } else if (turn === 5) {
    if (completedTools <= 0) design = bundle.turn4Design;
    else design = bundle.turn5Design;
  } else {
    // Turn 6 (MiniMax-H3 Showcase): full warm finished showroom underneath the cinema showcase stage
    design = bundle.turn5Design;
  }

  return {
    turn,
    design,
    fengshuiBefore: bundle.fengshuiBefore,
    fengshuiAfter: bundle.fengshuiAfter,
    metrics: bundle.metricsByTurn[turn],
  };
}

/**
 * Pure, 100% deterministic cumulative builder for the 5-turn conversational demo (Stage 0 → Turn 1..5).
 * Jumping directly to ANY turn computes the exact cumulative 3D design and real engine metrics without drift.
 * Optional `completedTools` returns the progressive per-tool sub-stage design inside `turn`.
 */
export function buildConversationalDemoState(
  fp: Floorplan,
  baseDesign: Design,
  turn: DemoTurnNumber,
  completedTools = Number.POSITIVE_INFINITY,
): ConversationalDemoState {
  const bundle = buildConversationalDemoBundle(fp, baseDesign);
  return selectConversationalDemoState(bundle, turn, completedTools);
}

/** Converts a normalized DemoCameraTarget into world-space camera position & lookAt for any apartment or villa size. */
export function resolveDemoCameraWorld(
  target: DemoCameraTarget,
  bounds: { cx: number; cy: number; cz: number; span: number },
  opts?: { useIntro?: boolean; cabinetFocus?: { x: number; y: number; z: number; rotY?: number } | null },
): { pos: [number, number, number]; lookAt: [number, number, number] } {
  const { cx, cy, cz } = bounds;
  const span = Math.max(4, bounds.span);

  if (!opts?.useIntro && target.focusHint === "cabinet" && opts?.cabinetFocus) {
    const cf = opts.cabinetFocus;
    const dist = Math.max(3.4, Math.min(5.8, span * 0.48));
    const ang = (cf.rotY ?? 0) + 0.35;
    const camX = cf.x + Math.sin(ang) * dist;
    const camZ = cf.z + Math.cos(ang) * dist;
    const camY = Math.max(2.35, Math.min(4.6, cf.y + span * 0.28));
    return {
      pos: [camX, camY, camZ],
      lookAt: [cf.x, Math.max(0.85, cf.y + 0.95), cf.z],
    };
  }

  const p = opts?.useIntro && target.introPos ? target.introPos : target.pos;
  const l = opts?.useIntro && target.introLookAt ? target.introLookAt : target.lookAt;
  return {
    pos: [cx + p[0] * span, Math.max(1.4, cy + p[1] * span), cz + p[2] * span],
    lookAt: [cx + l[0] * span, cy + l[1] * span, cz + l[2] * span],
  };
}

/**
 * Creates demo playback state.
 * Default initialStepIndex is -1 (Stage 0: Bare Shell Empty Apartment) when starting `?demo=1`.
 */
export function createInitialDemoState(active = false, initialStepIndex = -1): DemoPlaybackState {
  const clamped = Math.max(-1, Math.min(DEMO_STEPS.length - 1, Math.trunc(initialStepIndex)));
  return {
    active,
    stepIndex: clamped,
    playing: false,
  };
}

export function getDemoStep(index: number): DemoStep {
  const safe = Math.max(0, Math.min(DEMO_STEPS.length - 1, Math.trunc(index)));
  return DEMO_STEPS[safe];
}

/** Returns the active DemoTurnNumber (0 for Bare Shell, 1..5 for Turn 1..5). */
export function demoTurnFromStepIndex(stepIndex: number): DemoTurnNumber {
  if (stepIndex < 0) return 0;
  return Math.max(1, Math.min(DEMO_STEPS.length, Math.trunc(stepIndex) + 1)) as DemoTurnNumber;
}

export function nextDemoStep(
  state: DemoPlaybackState,
  opts: { wrap?: boolean } = {},
): DemoPlaybackState {
  if (!state.active) return state;
  if (state.stepIndex >= DEMO_STEPS.length - 1) {
    if (opts.wrap) {
      return { ...state, stepIndex: -1 };
    }
    return { ...state, stepIndex: DEMO_STEPS.length - 1, playing: false };
  }
  return { ...state, stepIndex: state.stepIndex + 1 };
}

export function prevDemoStep(state: DemoPlaybackState): DemoPlaybackState {
  if (!state.active) return state;
  return { ...state, stepIndex: Math.max(-1, state.stepIndex - 1) };
}

export function jumpToDemoStep(state: DemoPlaybackState, index: number): DemoPlaybackState {
  if (!state.active) return state;
  const clamped = Math.max(-1, Math.min(DEMO_STEPS.length - 1, Math.trunc(index)));
  return { ...state, stepIndex: clamped };
}

export function resetDemoToBareShell(state: DemoPlaybackState): DemoPlaybackState {
  if (!state.active) return state;
  return { ...state, stepIndex: -1, playing: false };
}

export function toggleDemoPlay(state: DemoPlaybackState): DemoPlaybackState {
  if (!state.active) return state;
  if (state.playing) {
    return { ...state, playing: false };
  }
  // If already at Turn 5, pressing Play restarts smoothly from Bare Shell (Stage 0)
  const restartFromBare = state.stepIndex >= DEMO_STEPS.length - 1;
  return {
    ...state,
    stepIndex: restartFromBare ? -1 : state.stepIndex,
    playing: true,
  };
}

export function shouldAutoStartDemo(search: string): boolean {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const v = params.get("demo")?.trim().toLowerCase();
  return v === "1" || v === "true";
}

/**
 * Parses optional `?step=N` query param for `?demo=1&step=N`:
 * - `step=0` -> `-1` (Bare Shell)
 * - `step=1..5` -> `0..4` (Turn 1..5)
 * - omitted or invalid -> `-1` (Bare Shell)
 */
export function parseDemoStepParam(search: string): number {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const raw = params.get("step")?.trim();
  if (!raw) return -1;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num)) return -1;
  if (num <= 0) return -1;
  return Math.min(DEMO_STEPS.length - 1, num - 1);
}

export function appendDemoQuery(url: string, step?: number): string {
  const [base, hash] = url.split("#", 2);
  const qIdx = base.indexOf("?");
  const pathname = qIdx >= 0 ? base.slice(0, qIdx) : base;
  const params = new URLSearchParams(qIdx >= 0 ? base.slice(qIdx + 1) : "");
  params.set("demo", "1");
  if (typeof step === "number" && Number.isFinite(step) && step >= 0 && step <= DEMO_STEPS.length) {
    params.set("step", String(Math.trunc(step)));
  }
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
  params.delete("step");
  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ""}${hash !== undefined ? `#${hash}` : ""}`;
}

/**
 * Deterministically builds rich non-destructive in-memory preview presets for tiling, custom cabinets,
 * ceiling/feature walls, lighting, and MEP so full-showroom previews render cleanly even on minimal designs.
 */
export function buildDemoPreviewOverlays(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
  overrides?: DemoEnrichOverrides,
): DemoPreviewOverlays {
  const ceilingH = design.ceilingWall?.ceilingHeightM ?? design.electric?.ceilingH ?? 2.6;

  const hasTiling = Boolean(design.tiling?.rooms && Object.keys(design.tiling.rooms).length > 0);
  let tiling: TilingSettings;
  if (hasTiling && design.tiling) {
    tiling = design.tiling;
  } else {
    const rawTiling = buildThemeTilingSettings(fp, getStyleTheme("cream_wood"));
    tiling = optimizeAllOrigins(fp, rawTiling).settings;
  }

  const hasCabinets = Boolean(design.cabinets?.items && design.cabinets.items.length > 0);
  const cabinets: CabinetSettings =
    hasCabinets && design.cabinets
      ? design.cabinets
      : suggestCabinetsForFloorplan(fp, ceilingH, { placements: design.placements });

  const hasCeilingWall = Boolean(
    design.ceilingWall &&
      Object.keys(design.ceilingWall.rooms ?? {}).length > 0 &&
      (design.ceilingWall.featureWalls?.length ?? 0) > 0,
  );
  const ceilingWall: CeilingWallSettings =
    hasCeilingWall && design.ceilingWall
      ? design.ceilingWall
      : defaultCeilingWallSettings(fp, ceilingH, { placements: design.placements, cabinets });

  const baseLighting: LightingSettings = design.lighting ?? {
    mood: "warm_home",
    season: "equinox",
    hour: 15.5,
    showHeatmap: false,
  };
  const lighting: LightingSettings =
    typeof overrides?.lightingHour === "number"
      ? {
          ...baseLighting,
          mood: overrides.lightingHour >= 18.25 ? "warm_home" : step?.action.lightingMood ?? "warm_home",
          season: "summer",
          hour: overrides.lightingHour,
          showHeatmap: false,
        }
      : step?.action.lightingMood
        ? {
            ...baseLighting,
            mood: step.action.lightingMood,
            season: "summer",
            hour: 16.5,
            showHeatmap: false,
          }
        : baseLighting;

  const electric: ElectricSettings | undefined = step?.action.xray
    ? {
        ...defaultElectric(design.market),
        ...design.electric,
        smartLevel:
          design.electric?.smartLevel && design.electric.smartLevel !== "none"
            ? design.electric.smartLevel
            : "wireless",
        routingMode: design.electric?.routingMode ?? "water_top_elec_floor",
        acType: design.electric?.acType ?? "multi",
      }
    : design.electric;

  return { tiling, cabinets, ceilingWall, lighting, electric };
}

/**
 * Non-destructively returns a shallow enriched Design copy for Demo Mode rendering (never mutates input).
 * - When `overrides?.conversationalTurn` is provided, returns the exact cumulative state for Stage 0..5.
 * - When called with no `step` (e.g. showroom & clipping regression tests), returns the fully populated showroom design.
 */
export function enrichDesignForDemo(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
  overrides?: DemoEnrichOverrides,
): Design {
  if (overrides?.conversationalTurn !== undefined) {
    const conv = buildConversationalDemoState(fp, design, overrides.conversationalTurn);
    if (overrides.themeId) {
      const applied = applyStyleTheme(conv.design, overrides.themeId, {
        ensureCabinets: overrides.conversationalTurn >= 3,
        includeComparison: false,
        fp,
      });
      return applied.design;
    }
    return conv.design;
  }

  const overlays = buildDemoPreviewOverlays(fp, design, step, overrides);
  const enriched: Design = {
    ...design,
    tiling: overlays.tiling,
    cabinets: overlays.cabinets,
    ceilingWall: overlays.ceilingWall,
    lighting: overlays.lighting,
    ...(overlays.electric ? { electric: overlays.electric } : {}),
  };

  if (overrides?.themeId) {
    const applied = applyStyleTheme(enriched, overrides.themeId, {
      ensureCabinets: true,
      includeComparison: false,
      fp,
    });
    return {
      ...applied.design,
      lighting: overlays.lighting,
      ...(overlays.electric ? { electric: overlays.electric } : {}),
    };
  }

  return enriched;
}
