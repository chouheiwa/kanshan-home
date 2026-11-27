// Pure-TS Animated Interactive Guided Product Tour (?demo=1):
// 8-step Kujiale/Coohom-grade walkthrough with normalized 3D camera choreography,
// DOM spotlight anchors, deterministic live sub-animations, and strict read-only guarantees
// (ZERO DB mutations, ZERO external LLM calls).
import { suggestCabinetsForFloorplan } from "./cabinet/presets";
import type { CabinetSettings } from "./cabinet/types";
import { defaultCeilingWallSettings } from "./ceilingWall/presets";
import type { CeilingWallSettings } from "./ceilingWall/types";
import { tr } from "./electric/labels";
import { defaultElectric } from "./electric/settings";
import type { LightingMood, LightingSettings } from "./lighting/types";
import { applyStyleTheme, buildThemeTilingSettings } from "./themes/apply";
import { getStyleTheme } from "./themes/presets";
import type { StyleThemeId } from "./themes/types";
import { optimizeAllOrigins } from "./tiling/optimize";
import type { TilingSettings } from "./tiling/types";
import type { Design, ElectricSettings, Floorplan, I18n, Lang } from "./types";

export type DemoViewport = "design" | "plan" | "panorama" | "photo";
export type DemoRailTool = "home" | "style" | "decor" | "cabinets" | "lighting" | "budget";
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
  | "trust-ai-panel"
  | "factory-sync-panel";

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
  | "hero_orbit";

export type DemoCameraTarget = {
  /** Normalized offset from home center (cx, cy, cz) scaled by home bounding span */
  pos: [number, number, number];
  /** Normalized look-at offset from home center (cx, cy, cz) scaled by home bounding span */
  lookAt: [number, number, number];
  /** Optional starting pose for an opening reveal glide (e.g., Step 1 top-down -> 45° isometric) */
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
  tour3d?: boolean;
  copilotOpen: boolean;
  /** Sample homeowner prompt shown in the AI Copilot composer — NEVER auto-sent to external LLMs. */
  copilotSamplePrompt?: I18n;
  /** Optional showcase lighting mood applied as a non-destructive preview during the lighting step. */
  lightingMood?: LightingMood;
  highlightTarget: DemoHighlightTarget;
  domTarget: DemoDomTarget;
  animation: DemoAnimationKind;
  drawerWide?: boolean;
};

export type DemoStep = {
  id: string;
  stepNumber: number;
  durationMs: number;
  badge: I18n;
  title: I18n;
  narration: I18n;
  liveActionPill: I18n;
  spotlightCallout: I18n;
  spotlightHint: I18n;
  cameraTarget: DemoCameraTarget;
  action: DemoStepAction;
};

export type DemoAct = DemoStep;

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

export type DemoEnrichOverrides = {
  themeId?: StyleThemeId;
  lightingHour?: number;
  coveBoost?: boolean;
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
  /** Milliseconds from scenario start when this tool becomes active (⟳). */
  startMs: number;
  /** Milliseconds from scenario start when this tool finishes (✓). */
  doneMs: number;
};

export type DemoAgentScenario = {
  id: DemoAgentScenarioId;
  /** Short clickable chip label shown above the Demo Copilot input (for the 3 interactive commands). */
  buttonLabel?: I18n;
  userPrompt: I18n;
  tools: readonly DemoAgentToolStep[];
  replyMs: number;
  /** Template assistant reply (may include {total}, {delta}, {boards}, {yieldPct}, {cabCount}, {circuits}, {bridges}). */
  assistantReply: I18n;
  auditDecision: I18n;
  auditEngine: I18n;
};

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
        startMs: 900,
        doneMs: 1550,
      },
      {
        id: "restyle-modern",
        label: tr("1-Click Restyle: Modern Minimalist", "一键整屋换装：现代极简", "一鍵整屋換裝：現代極簡", "全室着せ替え：モダンミニマル"),
        effect: "theme_modern",
        startMs: 1550,
        doneMs: 2250,
      },
      {
        id: "cabinets-cnc",
        label: tr("Custom cabinets & 1220×2440 CNC cutlist", "定制柜方案与 1220×2440 开料核定", "訂造櫃方案與 1220×2440 開料核定", "造作収納＆1220×2440板取り検算"),
        effect: "open_cabinets",
        startMs: 2250,
        doneMs: 2950,
      },
      {
        id: "gst-zhihu",
        label: tr("Deterministic 9% GST + Zhihu verbatim gate", "确定性核算 9% GST 到岸价 + 知乎原话核对", "確定性核算 9% GST 到岸價 + 知乎原話核對", "9% GST確定計算＋知乎原文照合"),
        effect: "focus_trust",
        startMs: 2950,
        doneMs: 3600,
      },
    ],
    replyMs: 3900,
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
        startMs: 350,
        doneMs: 1050,
      },
      {
        id: "wabi-cost",
        label: tr("Deterministic budget delta & 9% GST", "确定性对比整屋造价差额", "確定性對比整屋造價差額", "決定論エンジンで差額・9% GST検算"),
        effect: "none",
        startMs: 1050,
        doneMs: 1650,
      },
    ],
    replyMs: 1850,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — switched 3D to **Japandi Wabi-Sabi** (linen micro-cement walls, warm sand terrazzo, walnut bedroom planks & 2700K amber warmth):\n- **New landed total**: **{total}** (**{delta}** vs baseline)\n- **Clearances**: All furniture & cabinet doors verified **0 clipping**",
      "已按真实引擎计算并演示完成 **「日式侘寂风」** 切换（亚麻肌理墙面 + 暖沙水磨石通铺 + 胡桃木纹定制柜 + 2700K 暖氛围）：\n- **换装后到岸总价**：**{total}**（较基准方案 **{delta}**）\n- **几何校验**：全屋软装与柜门动线 **0 穿模碰撞**",
      "已按真實引擎計算並演示完成 **「日式侘寂風」** 切換（亞麻肌理牆面 + 暖沙水磨石通鋪 + 胡桃木紋訂造櫃 + 2700K 暖氛圍）：\n- **換裝後到岸總價**：**{total}**（較基準方案 **{delta}**）\n- **幾何校驗**：全屋軟裝與櫃門動線 **0 穿模碰撞**",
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
        startMs: 350,
        doneMs: 1050,
      },
      {
        id: "cab-nest",
        label: tr("Run Foshan 1220×2440 MaxRects nesting", "运行佛山 1220×2440 二维开料排板", "運行佛山 1220×2440 二維開料排板", "仏山1220×2440 2Dネスティング実行"),
        effect: "none",
        startMs: 1050,
        doneMs: 1650,
      },
    ],
    replyMs: 1850,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — opened **{cabCount} custom cabinets** in 3D to inspect hanging rods, drawers, shelves & interior LEDs:\n- **Foshan 1220×2440 mm boards (4 mm kerf)**: **{boards} sheets** · **{yieldPct}% utilization**\n- **Anti-pitfall check**: Auto straightener bars added for tall doors >2.2 m, 9 mm dado back panel locked",
      "已按真实引擎计算并演示完成：打开全屋 **{cabCount} 组 3D 定制柜门与抽屉**，可直观查看挂衣区、叠放层板与感应灯带：\n- **佛山 1220×2440mm 大板（4mm 锯路）**：确定性排料 **{boards} 张板** · 板材利用率 **{yieldPct}%**\n- **防坑核验**：>2.2m 高门自动配拉直器，锁定 9mm 插槽背板杜绝偷工减料",
      "已按真實引擎計算並演示完成：打開全屋 **{cabCount} 組 3D 訂造櫃門與抽屜**，可直觀查看掛衣區、層板與感應燈帶：\n- **佛山 1220×2440mm 大板（4mm 鋸路）**：確定性排料 **{boards} 張板** · 利用率 **{yieldPct}%**\n- **防坑核驗**：>2.2m 高門自動配拉直器，鎖定 9mm 插槽背板",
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
        startMs: 350,
        doneMs: 1050,
      },
      {
        id: "mep-audit",
        label: tr("Verify 300mm foil shields & sloped drainage", "核查 300mm 锡箔屏蔽过桥弯与排水坡度", "核查 300mm 錫箔屏蔽過橋彎與排水坡度", "300mmアルミ箔シールド過橋・排水勾配検証"),
        effect: "none",
        startMs: 1050,
        doneMs: 1650,
      },
    ],
    replyMs: 1850,
    assistantReply: tr(
      "Demo replay computed by the real deterministic engine — 3D **MEP X-Ray** active with translucent glass walls:\n- **Electrical circuits**: **{circuits} independent circuits** routed orthogonally from the DB panel\n- **Anti-interference audit**: **{bridges} strong/weak crossing bridges** wrapped with **300 mm silver aluminum foil shielding**, plus sloped gravity drainage",
      "已按真实引擎计算并演示完成：**3D 水电玻璃透视**，墙体与家具自动半透明化，管线路径一目了然：\n- **强弱电分路**：从 DB 配电箱出发横平竖直生成 **{circuits} 条独立回路**\n- **施工避坑核查**：自动识别 **{bridges} 处强弱电交叉** 并加装过桥弯 + **300mm 锡箔屏蔽**，冷热水与坡度排水同步校验",
      "已按真實引擎計算並演示完成：**3D 水電玻璃透視**，牆體與傢俬自動半透明化，管線一目了然：\n- **強弱電分路**：從 DB 配電箱出發橫平豎直生成 **{circuits} 條獨立迴路**\n- **施工避坑核查**：自動識別 **{bridges} 處強弱電交叉** 並加裝過橋彎 + **300mm 錫箔屏蔽**，冷熱水與坡度排水同步校驗",
      "実決定論エンジンによる計算・デモ再生を完了しました — **3D設備X-Ray透過**：\n- **独立回路**：分電盤から直交配線で**{circuits}回路**を自動生成\n- **干渉対策監査**：強弱電交差**{bridges}箇所**に過橋＋**300mmアルミ箔シールド**を自動適用、勾配排水も検証済",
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

export const DEMO_STEPS: readonly DemoStep[] = [
  {
    id: "floorplan-3d-reveal",
    stepNumber: 1,
    durationMs: 7500,
    badge: tr("2D → 3D Modeling", "智能户型 · 2D→3D", "智能戶型 · 2D→3D", "2D→3D 間取り生成"),
    title: tr(
      "Smart Floorplan Recognition & 2D/3D Modeling",
      "智能户型识别与 2D/3D 空间建模",
      "智能戶型識別與 2D/3D 空間建模",
      "スマート間取り認識＆2D/3D モデリング",
    ),
    narration: tr(
      "Upload any floorplan image/CAD or pick built-in apartment, villa, or Japanese home templates to generate an exact-scale 3D house in 10 seconds.",
      "上传任意户型图或选内置平层/别墅/日本一户建样板，10 秒生成带精准尺寸的 3D 房屋。",
      "上傳任意戶型圖或揀內置平層/別墅/日本一戶建樣板，10 秒生成帶精準尺寸嘅 3D 房屋。",
      "間取り図のアップロードやマンション・戸建テンプレートから、10秒で実寸3D住宅を自動生成します。",
    ),
    liveActionPill: tr(
      "Live Demo: Smoothly rising from 2D blueprint into a 45° isometric 3D structure",
      "正在演示：从 2D 户型图纸平滑展开 3D 立体空间结构",
      "正在演示：由 2D 戶型圖紙平滑展開 3D 立體空間結構",
      "デモ中：2D平面図から3D立体空間へ滑らかに展開中",
    ),
    spotlightCallout: tr(
      "Look here: Upload floorplan or switch templates",
      "看这里：右侧户型尺寸、朝向与 2D/3D 建模",
      "睇呢度：右側戶型尺寸、朝向與 2D/3D 建模",
      "注目：右側で間取り取込・方位・2D/3D確認",
    ),
    spotlightHint: tr(
      "Right drawer · Floorplan Walls, Compass & CAD Upload",
      "右侧抽屉 · 户型和墙体 / 2D 平面切换与 CAD 上传",
      "右側抽屜 · 戶型和牆體 / 2D 平面切換與 CAD 上傳",
      "右パネル · 間取り・壁寸法・PDF/CAD取込",
    ),
    cameraTarget: {
      introPos: [0.02, 1.56, 0.06],
      introLookAt: [0, 0, 0],
      pos: [0.62, 0.84, 0.84],
      lookAt: [0, 0.05, 0],
      slowOrbitDegPerSec: 3.4,
      transitionMs: 1450,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: "home",
      homeSub: "walls",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "viewport-2d",
      domTarget: "floorplan-panel",
      animation: "wall_rise",
    },
  },
  {
    id: "style-live-cycle",
    stepNumber: 2,
    durationMs: 8800,
    badge: tr("1-Click Restyle", "一键换装 · 实时算价", "一鍵換裝 · 即時算價", "ワンクリック着せ替え"),
    title: tr(
      "One-Click Whole-Home Restyle & Live Cost Sync",
      "一键整屋风格换装 & 实时联动算价（AI 只能决策风格）",
      "一鍵整屋風格換裝 & 即時聯動算價（AI 只能決策風格）",
      "全室ワンクリック着せ替え＆リアルタイム見積連動",
    ),
    narration: tr(
      "Swap wall/floor PBR finishes, custom cabinets, and furniture together in one click and instantly see exact budget deltas for every style.",
      "墙地材质、全屋定制柜与软装家具一键联动换装，每换一种风格立刻看到增减预算。",
      "牆地材質、全屋訂造櫃與軟裝傢俬一鍵聯動換裝，每換一種風格即刻睇到增減預算。",
      "壁・床PBR素材、造作収納、家具を一括切替し、スタイルごとの増減予算を即座に比較できます。",
    ),
    liveActionPill: tr(
      "Live Demo: Cycling whole-home PBR materials & comparing real-time cost deltas",
      "正在演示：实时切换整屋风格材质，同步对比造价差额",
      "正在演示：即時切換整屋風格材質，同步對比造價差額",
      "デモ中：全室スタイルとPBR素材を自動切替・予算差額を比較中",
    ),
    spotlightCallout: tr(
      "Look here: One-click style themes & cost deltas",
      "看这里：右侧实时切换整屋风格与造价差额",
      "睇呢度：右側即時切換整屋風格與造價差額",
      "注目：右側で全室スタイルと差額見積を比較",
    ),
    spotlightHint: tr(
      "Right drawer · Live Style Theme Cards & Budget Delta",
      "右侧抽屉 · 一键整屋风格换装与实时造价差额",
      "右側抽屜 · 一鍵整屋風格換裝與即時造價差額",
      "右パネル · スタイルカードとリアルタイム差額",
    ),
    cameraTarget: {
      pos: [0.48, 0.64, 0.72],
      lookAt: [-0.04, 0.08, -0.02],
      slowOrbitDegPerSec: 4.8,
      transitionMs: 1100,
      focusHint: "living",
    },
    action: {
      viewport: "design",
      activeTool: "style",
      styleSub: "themes",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-style",
      domTarget: "theme-panel",
      animation: "style_cycle",
    },
  },
  {
    id: "cabinets-open-demo",
    stepNumber: 3,
    durationMs: 8200,
    badge: tr("3D Cabinets & CNC", "全屋定制柜 · 佛山开料", "全屋訂造櫃 · 佛山開料", "3D収納＆仏山CNC"),
    title: tr(
      "3D Custom Cabinet Studio & Foshan CNC Cutlist",
      "3D 全屋定制柜工坊 & 佛山 CNC 开料",
      "3D 全屋訂造櫃工坊 & 佛山 CNC 開料",
      "3D 造作収納スタジオ＆仏山 CNC 板取り",
    ),
    narration: tr(
      "Design parametric wardrobes, kitchens & TV walls while deterministic nesting computes Foshan 1220×2440 mm board counts, yield %, and CNC cutlists.",
      "参数化定制衣柜/橱柜/电视柜，确定性算法按佛山 1220×2440mm 大板自动算出板材张数、利用率与 CNC 开料清单。",
      "參數化訂造衣櫃/廚櫃/電視櫃，確定性算法按佛山 1220×2440mm 大板自動算出板材張數、利用率與 CNC 開料清單。",
      "衣類収納・キッチンをパラメトリック設計し、仏山標準1220×2440mm原板の枚数・歩留まり・CNC加工図を自動算出。",
    ),
    liveActionPill: tr(
      "Live Demo: Opening 3D cabinet doors & drawers to inspect interior bays & 1220×2440 cutlist",
      "正在演示：自动打开 3D 定制柜门，展示内部结构与 1220×2440 开料排板",
      "正在演示：自動打開 3D 訂造櫃門，展示內部結構與 1220×2440 開料排板",
      "デモ中：3D収納扉を自動開閉し内部構造と1220×2440板取りを表示中",
    ),
    spotlightCallout: tr(
      "Look here: Parametric cabinets & Foshan 1220×2440 cutlist",
      "看这里：定制柜立面、内部格局与佛山开料排板",
      "睇呢度：訂造櫃立面、內部格局與佛山開料排板",
      "注目：造作収納の立面と仏山1220×2440板取り",
    ),
    spotlightHint: tr(
      "Right drawer · Custom Cabinet Studio & 1220×2440 CNC Nesting",
      "右侧抽屉 · 全屋定制柜工坊与佛山 CNC 排料利用率",
      "右側抽屜 · 全屋訂造櫃工坊與佛山 CNC 排料利用率",
      "右パネル · カスタム収納とCNC板取り",
    ),
    cameraTarget: {
      pos: [-0.46, 0.56, 0.62],
      lookAt: [0.04, 0.14, -0.08],
      slowOrbitDegPerSec: 3.2,
      transitionMs: 1100,
      focusHint: "cabinet",
    },
    action: {
      viewport: "design",
      activeTool: "cabinets",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-cabinets",
      domTarget: "cabinet-panel",
      animation: "cabinet_doors",
    },
  },
  {
    id: "hardfinish-ceiling-tiling",
    stepNumber: 4,
    durationMs: 7600,
    badge: tr("Ceiling & Tiling", "硬装铺砖 · 吊顶无主灯", "硬裝鋪磚 · 假天花無主燈", "内装・天井・タイル"),
    title: tr(
      "Precision Tiling, Ceilings & Trimless Lighting",
      "硬装铺砖、吊顶造型与无主灯设计",
      "硬裝鋪磚、假天花造型與無主燈設計",
      "床タイル割付・折り上げ天井・間接照明設計",
    ),
    narration: tr(
      "Configure double-eyelid ceilings, fluted feature walls, windows & room tiling visually with exact waste calculation so contractors can't inflate add-ons.",
      "可视化配置双眼皮吊顶、背景墙、门窗封阳台与瓷砖排砖，精准算清损耗面积不踩增项坑。",
      "視覺化配置雙眼皮假天花、背景牆、門窗封露台與瓷磚排磚，精準算清損耗面積唔踩增項坑。",
      "二段天井・木ルーバー壁・サッシ・タイル割付を可視化し、正確なロス計算で追加請求を防ぎます。",
    ),
    liveActionPill: tr(
      "Live Demo: Sweeping ceiling recessed LED coves, feature walls & floor tile joints",
      "正在演示：全景巡航检查吊顶灯带、背景墙与地面铺砖损耗",
      "正在演示：全景巡航檢查假天花燈帶、背景牆與地面鋪磚損耗",
      "デモ中：間接LED天井・アクセント壁・床タイル割付を巡回確認中",
    ),
    spotlightCallout: tr(
      "Look here: Ceilings, feature walls & tiling waste BOM",
      "看这里：吊顶灯带、背景墙与铺砖排砖配置",
      "睇呢度：假天花燈帶、背景牆與鋪磚排磚配置",
      "注目：天井LED・壁面・タイル割付の積算設定",
    ),
    spotlightHint: tr(
      "Right drawer · Hard Decor: Ceilings, Feature Walls & Tiling",
      "右侧抽屉 · 硬装门窗：吊顶灯槽、背景墙与铺砖",
      "右側抽屜 · 硬裝門窗：假天花燈槽、背景牆與鋪磚",
      "右パネル · 内装建具：天井・壁面・タイル",
    ),
    cameraTarget: {
      pos: [-0.52, 0.44, -0.58],
      lookAt: [0.04, 0.16, 0.04],
      slowOrbitDegPerSec: -4.2,
      transitionMs: 1100,
      focusHint: "living",
    },
    action: {
      viewport: "design",
      activeTool: "decor",
      decorSub: "ceiling_wall",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "drawer-ceiling",
      domTarget: "hardfinish-panel",
      animation: "hardfinish_pulse",
    },
  },
  {
    id: "lighting-sun-sweep",
    stepNumber: 5,
    durationMs: 8800,
    badge: tr("Sun & Night Study", "全天日照 · 归家夜景", "全天日照 · 歸家夜景", "日照・夜景照明"),
    title: tr(
      "Full-Day Sun Simulation & Warm Evening Lighting",
      "全天真实日照模拟 & 归家夜景光影",
      "全天真實日照模擬 & 歸家夜景光影",
      "一日リアル日照シミュレーション＆夜間照明",
    ),
    narration: tr(
      "Simulate real sun angles and indoor Lux across the entire day and year to catch dark corners and harsh west-sun glare before renovating.",
      "模拟全年不同时刻的真实日照角度与室内照度，提前发现采光暗区和过亮眩光。",
      "模擬全年不同時刻嘅真實日照角度與室內照度，提前發現採光暗區同過亮眩光。",
      "年間・時間帯別の太陽高度と室内照度をシミュレートし、暗い角や西日グレアを着工前に発見します。",
    ),
    liveActionPill: tr(
      "Live Demo: Sweeping 09:00 → 20:00 daylight shadows & 3000K warm evening lamps",
      "正在演示：09:00 → 20:00 昼夜光影流转，实测采光与无主灯照度",
      "正在演示：09:00 → 20:00 晝夜光影流轉，實測採光與無主燈照度",
      "デモ中：09:00→20:00の太陽影と3000K暖色照明の移ろいを実演中",
    ),
    spotlightCallout: tr(
      "Look here: Live solar time slider & Lux health",
      "看这里：日照时段滑块实时联动 3D 光影与照度",
      "睇呢度：日照時段滑桿即時聯動 3D 光影與照度",
      "注目：太陽時スライダーと部屋別照度診断",
    ),
    spotlightHint: tr(
      "Right drawer · Lighting & Year-Round Sun Study Controls",
      "右侧抽屉 · 光影日照时段滑块与分房照度体检",
      "右側抽屜 · 光影日照時段滑桿與分房照度體檢",
      "右パネル · 照明モード・太陽時・照度チェック",
    ),
    cameraTarget: {
      pos: [0.54, 0.56, 0.6],
      lookAt: [-0.04, 0.1, -0.02],
      slowOrbitDegPerSec: 2.4,
      transitionMs: 1100,
      focusHint: "window",
    },
    action: {
      viewport: "design",
      activeTool: "lighting",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      lightingMood: "warm_home",
      highlightTarget: "drawer-style",
      domTarget: "lighting-panel",
      animation: "sun_sweep",
    },
  },
  {
    id: "mep-xray-circuit-pulse",
    stepNumber: 6,
    durationMs: 9200,
    badge: tr("3D MEP X-Ray", "3D 水电透视走线", "3D 水電透視走線", "3D 設備 X-Ray 配管"),
    title: tr(
      "3D MEP X-Ray Routing (Power, Data, Plumbing & Bridges)",
      "3D 水电透视走线（强弱电 / 给排水 / 过桥弯）",
      "3D 水電透視走線（強弱電 / 給排水 / 過橋彎）",
      "3D 電気・給排水 X-Ray ルーティング透視",
    ),
    narration: tr(
      "Auto-generate orthogonal 3D conduits, 300 mm foil-shielded crossing bridges, and sloped drainage so you see every pipe and wire before construction.",
      "零配置自动生成横平竖直 3D 管线、300mm 强弱电过桥弯锡箔屏蔽与坡度排水，施工前一眼看懂怎么走线。",
      "零配置自動生成橫平豎直 3D 管線、300mm 強弱電過橋彎錫箔屏蔽與坡度排水，施工前一眼睇清點走線。",
      "直交3D配線・300mmアルミ箔シールド過橋・勾配排水を自動生成し、施工前に配管ルートを一望。",
    ),
    liveActionPill: tr(
      "Live Demo: Glass X-Ray walls + spotlighting each 3D power, socket & water circuit",
      "正在演示：墙体玻璃透视 + 依次高亮强弱电与冷热水真实走线路径",
      "正在演示：牆體玻璃透視 + 依次高亮強弱電與冷熱水真實走線路徑",
      "デモ中：壁透過X-Ray＋照明・コンセント・給排水ルートを順次強調中",
    ),
    spotlightCallout: tr(
      "Look here: Click any circuit to trace its 3D route",
      "看这里：点击单回路高亮 3D 强弱电与给排水走线",
      "睇呢度：點擊單迴路高亮 3D 強弱電與給排水走線",
      "注目：回路をクリックして3D配管ルートを強調表示",
    ),
    spotlightHint: tr(
      "Active: 3D MEP X-Ray Legend + Right Drawer Electrical & Plumbing",
      "已开启：顶部水电透视图例 + 右侧水电电路单回路高亮",
      "已開啟：頂部水電透視圖例 + 右側水電電路單迴路高亮",
      "稼働中：X-Ray凡例＋右パネル電気・給排水回路",
    ),
    cameraTarget: {
      pos: [0.64, 0.88, 0.74],
      lookAt: [0, 0.08, 0],
      slowOrbitDegPerSec: 3.8,
      transitionMs: 1100,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: "home",
      homeSub: "electrical",
      cutaway: false,
      xray: true,
      copilotOpen: false,
      highlightTarget: "controls-mep-cutaway",
      domTarget: "mep-panel",
      animation: "mep_circuits",
    },
  },
  {
    id: "trusted-ai-zhihu",
    stepNumber: 7,
    durationMs: 8800,
    badge: tr("Trusted AI + Zhihu", "可信 AI · 知乎逐字核对", "可信 AI · 知乎逐字核對", "信頼AI＋知乎照合"),
    title: tr(
      "Trusted AI Copilot (AI Decides, Never Does Math) + Zhihu Trust Gate",
      "「可信 AI」副驾决策（AI 只能决策，不能算账）+ 知乎原话逐字核对避坑",
      "「可信 AI」副駕決策（AI 只能決策，不能算賬）+ 知乎原話逐字核對避坑",
      "信頼AIコパイロット（判断専任・計算はコード）＋知乎原文照合",
    ),
    narration: tr(
      "Whenever real money or dimensions are at stake, AI only decides intent while deterministic code verifies every dollar, millimetre, and verbatim Zhihu citation.",
      "在涉及真金白银的场景「AI 只能决策，不能算账」，所有金额、尺寸与知乎避坑引文均由程序严格核定。",
      "喺涉及真金白銀嘅場景「AI 只能決策，不能算賬」，所有金額、尺寸與知乎避坑引文均由程式嚴格核定。",
      "お金と寸法に関わる場面では「AIは判断のみ、計算はコード」。金額・寸法・知乎引用を全て厳密検証します。",
    ),
    liveActionPill: tr(
      "Demo Replay: Numbers computed by real deterministic engine (no live LLM) + Zhihu verbatim gate",
      "演示回放 · 数值来自真实确定性引擎（非实时大模型）+ 知乎逐字核对闸门",
      "演示回放 · 數值來自真實確定性引擎（非即時大模型）+ 知乎逐字核對閘門",
      "デモ再生 · 数値は実決定論エンジンで算出（ライブLLM未使用）＋知乎原文照合ゲート",
    ),
    spotlightCallout: tr(
      "Look here: 9% GST Audit & Zhihu Verbatim Citation Gate",
      "看这里：右侧预算核查与知乎原话逐字核对审计",
      "睇呢度：右側預算核查與知乎原話逐字核對審計",
      "注目：右側で予算監査と知乎原文照合ゲートを確認",
    ),
    spotlightHint: tr(
      "Left Copilot 3-Step Walkthrough + Right Budget & Zhihu Trust Layer",
      "左侧看山 AI 3步链路演示 + 右侧 9% GST 预算与知乎信任层",
      "左側看山 AI 3步鏈路演示 + 右側 9% GST 預算與知乎信任層",
      "左AIコパイロット3段階デモ＋右予算・知乎トラスト層",
    ),
    cameraTarget: {
      pos: [0.58, 0.72, 0.78],
      lookAt: [0.06, 0.08, 0],
      slowOrbitDegPerSec: 2.6,
      transitionMs: 1100,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: "budget",
      budgetTab: "check",
      cutaway: false,
      xray: false,
      copilotOpen: true,
      copilotSamplePrompt: tr(
        "Restyle our 97m² SG 4-Room HDB for 3 generations in Cream Wood with 0 clipping, 9% GST landed cost under SGD 18,000, and Zhihu-verified pitfall checks.",
        "三代同堂入住新加坡 HDB 97㎡，改成原木奶油风并保证零穿模，含 9% GST 到岸预算控制在 18,000 新币内，并附知乎原话避坑核对。",
        "三代同堂入住新加坡 HDB 97㎡，改成原木奶油風並保證零穿模，連 9% GST 到岸預算控制喺 18,000 新幣內，並附知乎原話避坑核對。",
        "三世代向け97㎡ HDBをクリームウッド調・干渉ゼロで設計し、9% GST込SGD 18,000以内と知乎検証済みの注意点を確認してください。",
      ),
      highlightTarget: "copilot-720",
      domTarget: "trust-ai-panel",
      animation: "trusted_ai_walkthrough",
    },
  },
  {
    id: "export-factory-bilateral",
    stepNumber: 8,
    durationMs: 8500,
    badge: tr("6-Sheet Export → /factory", "6 联施工图 → 佛山履约", "6 聯施工圖 → 佛山履約", "施工図出力 → 仏山工場"),
    title: tr(
      "6-Sheet Construction Pack & Foshan Factory Bilateral Sync",
      "6 联施工套图导出 & 佛山工厂工作台双边闭环",
      "6 聯施工套圖匯出 & 佛山工廠工作台雙邊閉環",
      "6枚施工図エクスポート＆仏山工場リアルタイム双方向連携",
    ),
    narration: tr(
      "Export a 6-sheet PDF/DXF construction pack & Foshan CNC cutlist verified with Zhihu pitfall checks, then switch to /factory so local workshops fulfill overseas orders without needing English.",
      "一键导出 6 联施工套图（PDF/DXF）与佛山 CNC 开料清单，结合知乎避坑核验直连 /factory，让佛山小厂不懂英文也能接下海外整屋订单。",
      "一鍵匯出 6 聯施工套圖（PDF/DXF）與佛山 CNC 開料清單，結合知乎避坑核驗直連 /factory，讓佛山小廠唔識英文都可以接海外整屋訂單。",
      "知乎検証済みの6枚施工図（PDF/DXF）と仏山CNC加工図を一括出力し、/factory ポータルと双方向同期して越境発注を完結します。",
    ),
    liveActionPill: tr(
      "Live Demo: Hero 360° home orbit — click below to open Foshan Factory Portal (/factory)",
      "正在演示：整屋全景巡礼，点击下方直达「佛山工厂工作台 /factory」",
      "正在演示：整屋全景巡禮，點擊下方直達「佛山工廠工作台 /factory」",
      "デモ中：完成3D住宅を360°巡回中 — 下部から仏山工場ポータル（/factory）へ切替可能",
    ),
    spotlightCallout: tr(
      "Look here: Live Foshan 6-stage fulfillment & 6-sheet export",
      "看这里：佛山工厂 6 工序实时履约与右上角导出施工图",
      "睇呢度：佛山工廠 6 工序即時履約與右上角匯出施工圖",
      "注目：仏山工場の6工程リアルタイム進捗と右上エクスポート",
    ),
    spotlightHint: tr(
      "Top-right Export 6-Sheet Pack + Right Drawer Foshan Factory Sync (/factory)",
      "右上角导出 6 联施工图 + 右侧佛山工厂实时履约进度 (/factory)",
      "右上角匯出 6 聯施工圖 + 右側佛山工廠即時履約進度 (/factory)",
      "右上6枚施工図出力＋右パネル仏山工場リアルタイム進捗（/factory）",
    ),
    cameraTarget: {
      pos: [0.76, 0.94, 0.94],
      lookAt: [0, 0.06, 0],
      slowOrbitDegPerSec: 6.2,
      transitionMs: 1200,
      focusHint: "center",
    },
    action: {
      viewport: "design",
      activeTool: "budget",
      budgetTab: "order",
      cutaway: false,
      xray: false,
      copilotOpen: false,
      highlightTarget: "topbar-export",
      domTarget: "factory-sync-panel",
      animation: "hero_orbit",
    },
  },
];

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
    // Place camera angled slightly to the front-right of the cabinet so swinging doors are clearly visible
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
 * ceiling/feature walls, lighting, and MEP so every single step of Demo Mode renders a vivid, populated 3D scene
 * even on a brand-new or minimally configured design.
 */
export function buildDemoPreviewOverlays(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
  overrides?: DemoEnrichOverrides,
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

  // 3. Ceiling & Feature Walls: reuse existing if both rooms & featureWalls populated, else build defaults
  const hasCeilingWall = Boolean(
    design.ceilingWall &&
      Object.keys(design.ceilingWall.rooms ?? {}).length > 0 &&
      (design.ceilingWall.featureWalls?.length ?? 0) > 0,
  );
  const ceilingWall: CeilingWallSettings =
    hasCeilingWall && design.ceilingWall
      ? design.ceilingWall
      : defaultCeilingWallSettings(fp, ceilingH, { placements: design.placements, cabinets });

  // 4. Lighting: support dynamic live sun-hour sweep on Step 5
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

  // 5. MEP X-Ray Step 6 enrichment: guarantee rich strong/weak/AC/water orthogonal routing immediately in Demo Mode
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

/** Non-destructively returns a shallow enriched Design copy for live Demo Mode rendering (never mutates input). */
export function enrichDesignForDemo(
  fp: Floorplan,
  design: Design,
  step?: DemoStep,
  overrides?: DemoEnrichOverrides,
): Design {
  const overlays = buildDemoPreviewOverlays(fp, design, step, overrides);
  const enriched: Design = {
    ...design,
    tiling: overlays.tiling,
    cabinets: overlays.cabinets,
    ceilingWall: overlays.ceilingWall,
    lighting: overlays.lighting,
    ...(overlays.electric ? { electric: overlays.electric } : {}),
  };

  // Step 2 live whole-home style preview cycling (100% in-memory, zero DB writes!)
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
