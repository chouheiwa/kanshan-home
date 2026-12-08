"use client";

// Demo Mode: 6-Turn User × Liu Kanshan AI Agent Conversational Build-from-Bare-Shell Dock
// (Turns 1-5: Bare Shell -> Finishes -> Furnish -> Cabinets -> MEP/Fengshui -> Zhihu/RFQ;
//  Turn 6 Finale: Open-Source MiniMax-H3-Image Photoreal Still + MiniMax-H3 5.17s Walkthrough Video).
// Authentic 4-phase choreography per turn:
//   1. typing   (~1.2–1.6s @1x) — Homeowner types in bottom composer with blinking caret & Send flash
//   2. thinking (~1.5–2.0s @1x) — Official 3D Liu Kanshan switches to `laptop`, streams spatial/engineering reasoning
//   3. tools    (~0.8–1.0s/tool) — Tools execute sequentially (⏳ -> ✓ 0.9s) driving progressive 3D scene mutations
//   4. replying (~1.6–2.2s @1x) -> done — Streamed reply with typing cursor, audit strip, Liu Kanshan switches to `greet`
// Direct deep-links (?demo=1&step=N), stepper jumps & prefers-reduced-motion settle immediately in "done" state.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DEMO_BARE_SHELL_META,
  DEMO_BILATERAL_LINKS,
  DEMO_STEPS,
  advanceDemoTypingTick,
  computeTypingDurationMs,
  demoSpeedMultiplier,
  demoTurnFromStepIndex,
  getDemoStep,
  interpolateDemoTemplate,
  resolveDemoVisualStage,
  type DemoPacingSpeed,
  type DemoTurnMetrics,
  type DemoTurnNumber,
  type DemoTurnPhase,
  type DemoTypingTickState,
  type DemoVisualStage,
} from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";
import { T } from "./i18n";
import { KanshanMascot, type KanshanAction } from "./KanshanMascot";

export type DemoRevealPhase = "user" | "tools" | "applied" | "replied";

const HONEST_BADGE_COPY: Record<Lang, string> = {
  en: "AI Conversational Demo · Real-time thinking & sequential tool execution driving 3D · Take over Real AI anytime",
  "zh-Hans": "AI 对话演练模式 · 按真实思考与工具执行节奏驱动 3D 引擎 · 随时可点「立即接管真 AI」自由提问",
  "zh-Hant": "AI 對話演練模式 · 按真實思考與工具執行節奏驅動 3D 引擎 · 隨時可點「立即接管真 AI」自由提問",
  ja: "AI対話デモ · 思考とツール順次実行のリアルなペースで3Dを駆動 · いつでも実AIへ引継可",
};

const TAKEOVER_CTA_SHORT: Record<Lang, { idle: string; busy: string }> = {
  en: { idle: "Take Over Real AI", busy: "Opening Real AI…" },
  "zh-Hans": { idle: "立即接管真 AI 副驾", busy: "正在接管真 AI…" },
  "zh-Hant": { idle: "立即接管真 AI 副駕", busy: "正在接管真 AI…" },
  ja: { idle: "実AIコパイロットへ引継", busy: "実AIを起動中…" },
};

const TAKEOVER_CTA_FULL: Record<Lang, { idle: string; busy: string }> = {
  en: {
    idle: "Take Over Real AI Copilot (keep this full showroom & keep chatting)",
    busy: "Preparing your live AI workspace…",
  },
  "zh-Hans": {
    idle: "立即接管真 AI 副驾（保留这套满配方案，继续自由对话改造）",
    busy: "正在准备真实 AI 对话空间…",
  },
  "zh-Hant": {
    idle: "立即接管真 AI 副駕（保留這套滿配方案，繼續自由對話改造）",
    busy: "正在準備真實 AI 對話空間…",
  },
  ja: {
    idle: "実AIコパイロットへ引継（完成プランを保持して自由にチャット編集）",
    busy: "実AIワークスペースを準備中…",
  },
};

const SKIP_TO_REAL_AI_LABEL: Record<Lang, { idle: string; busy: string }> = {
  en: { idle: "Skip Tour · Try Real AI", busy: "Cloning workspace…" },
  "zh-Hans": { idle: "跳过导览 · 直接用真实 AI 体验", busy: "正在启动真实 AI…" },
  "zh-Hant": { idle: "跳過導覽 · 直接用真實 AI 體驗", busy: "正在啟動真實 AI…" },
  ja: { idle: "ツアーをスキップ · 実AIを体験", busy: "実AIを起動中…" },
};

const STEP_COUNTER_LABEL: Record<Lang, (turn: DemoTurnNumber, total: number) => string> = {
  en: (turn, total) => (turn === 0 ? "Stage 0 · Bare Shell · Read-Only" : `Turn ${turn} / ${total} · Read-Only`),
  "zh-Hans": (turn, total) => (turn === 0 ? "第 0 幕 · 毛坯空房 · 只读" : `第 ${turn} / ${total} 轮 · 只读演练`),
  "zh-Hant": (turn, total) => (turn === 0 ? "第 0 幕 · 毛坯空房 · 唯讀" : `第 ${turn} / ${total} 輪 · 唯讀演練`),
  ja: (turn, total) => (turn === 0 ? "第0幕 · 空室 · 閲覧専用" : `ターン ${turn} / ${total} · 閲覧専用`),
};

const PACING_COPY: Record<
  Lang,
  {
    speedLabel: string;
    speed1x: string;
    speed2x: string;
    speedInstant: string;
    skipAnim: string;
    composerPlaceholder: string;
    composerWorking: string;
    composerFinished: string;
    composerTypingTag: (turn: number) => string;
    composerSendingTag: (turn: number) => string;
    composerWorkingTag: (turn: number) => string;
    composerReadyTag: string;
    composerFinishedTag: string;
    composerSend: string;
    thinkingActive: (sec: string) => string;
    thinkingDone: (sec: string, open: boolean) => string;
    phaseThinkingBadge: string;
    phaseToolsBadge: (done: number, total: number) => string;
    phaseReplyingBadge: string;
    phaseDoneBadge: string;
    toolRunningPrefix: string;
    statusTyping: (turn: number) => string;
    statusThinking: (turn: number) => string;
    statusReplying: string;
  }
> = {
  en: {
    speedLabel: "Pacing",
    speed1x: "1× Realistic",
    speed2x: "2× Fast",
    speedInstant: "Instant",
    skipAnim: "Skip Anim",
    composerPlaceholder: "Tell Liu Kanshan how you want to design your home…",
    composerWorking: "Liu Kanshan is thinking & driving the 3D engine…",
    composerFinished: "Walkthrough done · Click Take Over Real AI below to chat freely",
    composerTypingTag: (n) => `Homeowner typing Turn ${n} prompt…`,
    composerSendingTag: (n) => `Sending Turn ${n} prompt…`,
    composerWorkingTag: (n) => `Liu Kanshan is executing Turn ${n}…`,
    composerReadyTag: "Simulated homeowner input · Click Next or Send",
    composerFinishedTag: "6-turn demo complete · Take over Real AI anytime",
    composerSend: "Send",
    thinkingActive: (s) => `Liu Kanshan is thinking… (${s}s)`,
    thinkingDone: (s, open) => `Finished thinking (${s}s · click to ${open ? "collapse" : "expand"})`,
    phaseThinkingBadge: "Thinking…",
    phaseToolsBadge: (d, t) => `Running 3D tools (${d}/${t})`,
    phaseReplyingBadge: "Replying…",
    phaseDoneBadge: "3D Synced",
    toolRunningPrefix: "Running",
    statusTyping: (n) => `Simulating homeowner typing Turn ${n} request…`,
    statusThinking: (n) => `Liu Kanshan is analyzing Turn ${n} spatial & engineering constraints…`,
    statusReplying: "Streaming deterministic engine verification & summary…",
  },
  "zh-Hans": {
    speedLabel: "节奏",
    speed1x: "1× 真实节奏",
    speed2x: "2× 快进",
    speedInstant: "极速",
    skipAnim: "跳过动效",
    composerPlaceholder: "告诉刘看山你想怎么装...",
    composerWorking: "刘看山正在思考并分步执行 3D 任务…",
    composerFinished: "6 轮演练已完成 · 点下方「立即接管真 AI 副驾」自由提问",
    composerTypingTag: (n) => `正在模拟业主输入第 ${n} 轮需求…`,
    composerSendingTag: (n) => `正在发送第 ${n} 轮需求…`,
    composerWorkingTag: (n) => `刘看山正在执行第 ${n} 轮方案…`,
    composerReadyTag: "模拟业主输入框 · 点「下一步」或右侧发送",
    composerFinishedTag: "6 轮演练已完成 · 随时可接管真 AI 自由提问",
    composerSend: "发送",
    thinkingActive: (s) => `刘看山正在思考… (${s}s)`,
    thinkingDone: (s, open) => `已完成思考（耗时 ${s}s · 点击${open ? "收起" : "展开"}）`,
    phaseThinkingBadge: "深度思考中",
    phaseToolsBadge: (d, t) => `执行 3D 工具 (${d}/${t})`,
    phaseReplyingBadge: "正在回复",
    phaseDoneBadge: "3D 已同步",
    toolRunningPrefix: "正在执行",
    statusTyping: (n) => `业主正在输入第 ${n} 轮装修需求…`,
    statusThinking: (n) => `刘看山正在思考第 ${n} 轮空间约束与工程方案…`,
    statusReplying: "刘看山正在整理确定性引擎核定结果并逐字回复…",
  },
  "zh-Hant": {
    speedLabel: "節奏",
    speed1x: "1× 真實節奏",
    speed2x: "2× 快進",
    speedInstant: "極速",
    skipAnim: "跳過動效",
    composerPlaceholder: "告訴劉看山你想點裝修...",
    composerWorking: "劉看山正在思考並分步執行 3D 任務…",
    composerFinished: "6 輪演練已完成 · 點下方「立即接管真 AI 副駕」自由提問",
    composerTypingTag: (n) => `正在模擬業主輸入第 ${n} 輪需求…`,
    composerSendingTag: (n) => `正在發送第 ${n} 輪需求…`,
    composerWorkingTag: (n) => `劉看山正在執行第 ${n} 輪方案…`,
    composerReadyTag: "模擬業主輸入框 · 點「下一步」或右側發送",
    composerFinishedTag: "6 輪演練已完成 · 隨時可接管真 AI 自由提問",
    composerSend: "發送",
    thinkingActive: (s) => `劉看山正在思考… (${s}s)`,
    thinkingDone: (s, open) => `已完成思考（耗時 ${s}s · 點擊${open ? "收起" : "展開"}）`,
    phaseThinkingBadge: "深度思考中",
    phaseToolsBadge: (d, t) => `執行 3D 工具 (${d}/${t})`,
    phaseReplyingBadge: "正在回覆",
    phaseDoneBadge: "3D 已同步",
    toolRunningPrefix: "正在執行",
    statusTyping: (n) => `業主正在輸入第 ${n} 輪裝修需求…`,
    statusThinking: (n) => `劉看山正在思考第 ${n} 輪空間約束與工程方案…`,
    statusReplying: "劉看山正在整理確定性引擎核定結果並逐字回覆…",
  },
  ja: {
    speedLabel: "速度",
    speed1x: "1× リアル",
    speed2x: "2× 高速",
    speedInstant: "即時",
    skipAnim: "演出スキップ",
    composerPlaceholder: "劉看山に理想の住まいを伝えてみてください…",
    composerWorking: "劉看山が思考し、3Dエンジンを順次操作中…",
    composerFinished: "デモ完了 · 下の「実AIコパイロットへ引継」から自由に質問できます",
    composerTypingTag: (n) => `オーナーが第${n}ターンの要望を入力中…`,
    composerSendingTag: (n) => `第${n}ターンの要望を送信中…`,
    composerWorkingTag: (n) => `劉看山が第${n}ターンを実行中…`,
    composerReadyTag: "オーナー入力デモ ·「次へ」または送信をクリック",
    composerFinishedTag: "6ターン完了 · いつでも実AIへ引継ぎ可能",
    composerSend: "送信",
    thinkingActive: (s) => `劉看山が思考中… (${s}s)`,
    thinkingDone: (s, open) => `思考完了（${s}s · クリックで${open ? "閉じる" : "開く"}）`,
    phaseThinkingBadge: "思考中",
    phaseToolsBadge: (d, t) => `3Dツール実行 (${d}/${t})`,
    phaseReplyingBadge: "回答生成中",
    phaseDoneBadge: "3D同期済",
    toolRunningPrefix: "実行中",
    statusTyping: (n) => `オーナーが第${n}ターンの要望を入力しています…`,
    statusThinking: (n) => `劉看山が第${n}ターンの空間・施工条件を推論中…`,
    statusReplying: "決定論エンジンの検証結果をストリーミング回答中…",
  },
};

const CONTROLS_LABEL: Record<
  Lang,
  {
    play: string;
    pause: string;
    replay: string;
    exit: string;
    exitFree3d: string;
    enterWalk: string;
    resetBare: string;
    bareTab: string;
    factoryPortal: string;
    openBudget: string;
    homeownerRole: string;
    aiRole: string;
    sixSheetPack: string;
    plazaPill: string;
    foshanLabel: string;
    localLabel: string;
    savingsLabel: string;
    mepLabel: string;
    fengshuiLabel: string;
    openRenderStudio: string;
    h3CardTitle: string;
    h3CardSub: string;
  }
> = {
  en: {
    play: "Auto-Play",
    pause: "Pause",
    replay: "Replay",
    exit: "Exit",
    exitFree3d: "Exit Guide · Edit 3D Freely",
    enterWalk: "Enter First-Person Walk",
    resetBare: "Reset Bare",
    bareTab: "0 Bare",
    factoryPortal: "Foshan Factory /factory",
    openBudget: "Open Budget Drawer ↗",
    homeownerRole: "Homeowner",
    aiRole: "Liu Kanshan · AI Agent",
    sixSheetPack: "6-Sheet Pack ↗",
    plazaPill: "Zhihu S3 Project ↗",
    foshanLabel: "Foshan Direct",
    localLabel: "Local Benchmark",
    savingsLabel: "Est. Savings",
    mepLabel: "3D MEP X-Ray",
    fengshuiLabel: "Spatial Fengshui",
    openRenderStudio: "Open Render Studio · Whole-House Video →",
    h3CardTitle: "MiniMax-H3-Image + FL2VA Whole-House Chain",
    h3CardSub: "100% open-source · 1536×896 still + seamless first-last-frame whole-house tour",
  },
  "zh-Hans": {
    play: "自动演练",
    pause: "暂停",
    replay: "重播",
    exit: "退出引导",
    exitFree3d: "退出引导 · 自由编辑 3D",
    enterWalk: "进入第一人称漫游",
    resetBare: "重置毛坯",
    bareTab: "0 毛坯",
    factoryPortal: "佛山工厂工作台 /factory",
    openBudget: "展开右侧预算抽屉 ↗",
    homeownerRole: "业主",
    aiRole: "刘看山 · AI 设计师",
    sixSheetPack: "6 联施工图 ↗",
    plazaPill: "知乎黑客松 S3 作品页 ↗",
    foshanLabel: "佛山源头直采",
    localLabel: "本地总包参考",
    savingsLabel: "确定性核定省下",
    mepLabel: "3D 水电透视",
    fengshuiLabel: "格局风水化解",
    openRenderStudio: "进入全屋实景视频工作台 →",
    h3CardTitle: "MiniMax-H3-Image + 全屋首尾帧漫游视频",
    h3CardSub: "100% 开源模型 · 1536×896 实景图 + FL2VA 首尾帧一镜到底全屋漫游",
  },
  "zh-Hant": {
    play: "自動演練",
    pause: "暫停",
    replay: "重播",
    exit: "退出引導",
    exitFree3d: "退出引導 · 自由編輯 3D",
    enterWalk: "進入第一人稱漫遊",
    resetBare: "重置毛坯",
    bareTab: "0 毛坯",
    factoryPortal: "佛山工廠工作台 /factory",
    openBudget: "展開預算抽屜 ↗",
    homeownerRole: "業主",
    aiRole: "劉看山 · AI 設計師",
    sixSheetPack: "6 聯施工圖 ↗",
    plazaPill: "知乎黑客松 S3 作品頁 ↗",
    foshanLabel: "佛山源頭直採",
    localLabel: "本地總包參考",
    savingsLabel: "確定性核定慳下",
    mepLabel: "3D 水電透視",
    fengshuiLabel: "格局風水化解",
    openRenderStudio: "進入全屋實景影片工作台 →",
    h3CardTitle: "MiniMax-H3-Image + 全屋首尾幀漫遊影片",
    h3CardSub: "100% 開源模型 · 1536×896 實景圖 + FL2VA 首尾幀一鏡到底全屋漫遊",
  },
  ja: {
    play: "自動再生",
    pause: "一時停止",
    replay: "最初から",
    exit: "終了",
    exitFree3d: "ガイド終了 · 3D自由編集",
    enterWalk: "一人称ウォークへ",
    resetBare: "空室へ戻す",
    bareTab: "0 空室",
    factoryPortal: "仏山工場 /factory",
    openBudget: "見積パネルを開く ↗",
    homeownerRole: "オーナー",
    aiRole: "劉看山 · AIデザイナー",
    sixSheetPack: "6枚施工図 ↗",
    plazaPill: "Zhihu S3 作品ページ ↗",
    foshanLabel: "仏山工場直採",
    localLabel: "現地相場目安",
    savingsLabel: "推定節約額",
    mepLabel: "3D設備X-Ray",
    fengshuiLabel: "空間風水改善",
    openRenderStudio: "全室実景動画スタジオで試す →",
    h3CardTitle: "MiniMax-H3-Image ＋ 全室FL2VA一鏡動画",
    h3CardSub: "100%オープンソース · 1536×896実写 ＋ 首尾フレーム無縫連結全室動画",
  },
};

const MOBILE_PEEK_COPY: Record<
  Lang,
  {
    stageTags: readonly [string, string, string, string, string, string, string];
    speedShort: Record<DemoPacingSpeed, string>;
    expand: string;
    collapse: string;
    barePrompt: string;
    startTurn1: string;
    nextTurn: (next: number, total: number) => string;
    pause: string;
    skip: string;
    resetBare: string;
    auto: string;
    replay: string;
    realAi: string;
    realAiBusy: string;
    typingLive: (turn: number) => string;
    thinkingLive: (sec: string) => string;
    toolLive: (fnName: string, detail: string) => string;
    replyingLive: string;
    speedCycleTitle: string;
  }
> = {
  en: {
    stageTags: ["Bare", "Finishes", "Furnish", "Cabinets", "MEP", "Audit", "H3 Video"],
    speedShort: { "1x": "1×", "2x": "2×", instant: "Max" },
    expand: "Expand",
    collapse: "Collapse",
    barePrompt: "Bare shell ready · Watch AI build this 3D home & H3 video in 6 turns",
    startTurn1: "Start Turn 1 AI Build",
    nextTurn: (n, tot) => `Next ${n}/${tot}`,
    pause: "Pause",
    skip: "Skip Anim",
    resetBare: "Replay Bare",
    auto: "Auto",
    replay: "Replay",
    realAi: "Real AI",
    realAiBusy: "Opening…",
    typingLive: (n) => `Homeowner typing Turn ${n}…`,
    thinkingLive: (s) => `Liu Kanshan thinking… (${s}s)`,
    toolLive: (fn, d) => `Running ${fn} · ${d}`,
    replyingLive: "Liu Kanshan replying · Syncing 3D & budget…",
    speedCycleTitle: "Switch pacing speed (1× / 2× / Instant)",
  },
  "zh-Hans": {
    stageTags: ["毛坯", "硬装", "软装", "定制柜", "水电", "避坑", "H3实景"],
    speedShort: { "1x": "1×", "2x": "2×", instant: "极速" },
    expand: "展开",
    collapse: "收起",
    barePrompt: "毛坯空房就绪 · 6 轮对话看 AI 装成精装并直出 H3 实景视频",
    startTurn1: "开始第 1 轮 AI 造家",
    nextTurn: (n, tot) => `下一步 ${n}/${tot}`,
    pause: "暂停",
    skip: "跳过动效",
    resetBare: "重看毛坯",
    auto: "自动",
    replay: "重播",
    realAi: "真 AI",
    realAiBusy: "启动中",
    typingLive: (n) => `业主输入中 · 第 ${n} 轮需求…`,
    thinkingLive: (s) => `刘看山思考中… (${s}s)`,
    toolLive: (fn, d) => `执行 ${fn} · ${d}`,
    replyingLive: "刘看山回复中 · 核定 3D 与预算…",
    speedCycleTitle: "切换演练节奏（1× / 2× / 极速）",
  },
  "zh-Hant": {
    stageTags: ["毛坯", "硬裝", "軟裝", "訂造櫃", "水電", "避坑", "H3實景"],
    speedShort: { "1x": "1×", "2x": "2×", instant: "極速" },
    expand: "展開",
    collapse: "收起",
    barePrompt: "毛坯空房就緒 · 6 輪對話看 AI 裝成精裝並直出 H3 實景影片",
    startTurn1: "開始第 1 輪 AI 造家",
    nextTurn: (n, tot) => `下一步 ${n}/${tot}`,
    pause: "暫停",
    skip: "跳過動效",
    resetBare: "重看毛坯",
    auto: "自動",
    replay: "重播",
    realAi: "真 AI",
    realAiBusy: "啟動中",
    typingLive: (n) => `業主輸入中 · 第 ${n} 輪需求…`,
    thinkingLive: (s) => `劉看山思考中… (${s}s)`,
    toolLive: (fn, d) => `執行 ${fn} · ${d}`,
    replyingLive: "劉看山回覆中 · 核定 3D 與預算…",
    speedCycleTitle: "切換演練節奏（1× / 2× / 極速）",
  },
  ja: {
    stageTags: ["空室", "内装", "家具", "収納", "設備", "監査", "H3動画"],
    speedShort: { "1x": "1×", "2x": "2×", instant: "即時" },
    expand: "展開",
    collapse: "閉じる",
    barePrompt: "空室スタンバイ · 6ターンのAI対話で3D＆実景動画まで完成",
    startTurn1: "第1ターン AI家づくり",
    nextTurn: (n, tot) => `次へ ${n}/${tot}`,
    pause: "一時停止",
    skip: "スキップ",
    resetBare: "空室へ",
    auto: "自動",
    replay: "再再生",
    realAi: "実AI",
    realAiBusy: "起動中",
    typingLive: (n) => `オーナー入力中 · 第${n}ターン…`,
    thinkingLive: (s) => `劉看山が思考中… (${s}s)`,
    toolLive: (fn, d) => `実行 ${fn} · ${d}`,
    replyingLive: "劉看山が回答中 · 3Dと見積を同期…",
    speedCycleTitle: "再生速度を切替（1× / 2× / 即時）",
  },
};

const DEMO_COMPLETE_CTA_COPY: Record<
  Lang,
  {
    badge: string;
    headline: string;
    subtitle: string;
    guestPrimary: string;
    authedPrimary: string;
    replayBtn: string;
  }
> = {
  "zh-Hans": {
    badge: "AI 60 秒演练完成",
    headline: "这套 3D 精装方案就是 AI 60 秒生成的",
    subtitle: "现在上传你家户型图或挑一套相似房型，免费生成专属方案与预算",
    guestPrimary: "知乎一键登录 · 免费设计我家",
    authedPrimary: "立即为我家新建 3D 方案",
    replayBtn: "再看一遍演示",
  },
  "zh-Hant": {
    badge: "AI 60 秒演練完成",
    headline: "這套 3D 精裝方案就是 AI 60 秒生成的",
    subtitle: "現在上傳你家戶型圖或挑一套相似房型，免費生成專屬方案與預算",
    guestPrimary: "知乎一鍵登入 · 免費設計我家",
    authedPrimary: "立即為我家新建 3D 方案",
    replayBtn: "再看一遍演示",
  },
  en: {
    badge: "60s AI Demo Complete",
    headline: "This entire 3D showroom was generated by AI in 60 seconds",
    subtitle: "Upload your own floorplan or pick a matching layout now to get your custom 3D plan & transparent budget for free.",
    guestPrimary: "Sign in with Zhihu · Design My Home Free",
    authedPrimary: "Create My Own 3D Home Plan Now",
    replayBtn: "Replay Demo",
  },
  ja: {
    badge: "60秒 AI デモ完了",
    headline: "この 3D 精装プランは AI がわずか 60 秒で生成しました",
    subtitle: "ご自宅の間取り図を送信するか近い間取りを選んで、専用 3D プランと透明見積を無料で作成できます。",
    guestPrimary: "知乎ログイン・無料で自宅を設計",
    authedPrimary: "今すぐ自宅の 3D プランを作成",
    replayBtn: "もう一度デモを見る",
  },
};

const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://www.zhihu.com/hackathon/project/30210?activity_code=zhihu_hackathon_2026_p3";

type Props = {
  lang: Lang;
  /** -1 = Stage 0 Bare Shell Empty Apartment; 0..5 = Dialogue Turn 1..6 */
  stepIndex: number;
  playing: boolean;
  /** Legacy prop kept optional for compatibility */
  revealPhase?: DemoRevealPhase;
  /** Real deterministic metrics computed from the live floorplan & design */
  metrics: DemoTurnMetrics | null;
  /** Honest Zhihu audit variables (live telemetry or honest offline self-check — never fake counts) */
  zhihuVars: { zhihuGateSummary: string; zhihuGateShort: string };
  designId?: string;
  withCopilot?: boolean;
  /** Whether the visitor is signed in as an owner (controls Turn 5 completion conversion CTA). */
  isAuthenticated?: boolean;
  /** Open contextual Zhihu OAuth modal for unauthenticated demo completion CTA. */
  onOpenZhihuLogin?: () => void;
  /** Ready-gating flag: wait until canvas is ready before auto-advancing */
  isStepReady?: boolean;
  /** True while Studio's staggered 3D placement choreography is still landing items; auto-play waits cleanly */
  isPlacementChoreographyActive?: boolean;
  liveStatusText?: string;
  /** Synchronized real-metric spatial layout narration from unified 3D placement choreography */
  placementNarration?: string | null;
  /** Notify Studio when pacing speed changes so 3D staggered arrival matches 1x/2x/instant */
  onSpeedChange?: (speed: DemoPacingSpeed) => void;
  /** Notify Studio to immediately settle any in-flight 3D placement choreography on skip/jump (`skipNextDiff=true`) or clear stale narration on sequential advance (`skipNextDiff=false`) */
  onSettlePlacementChoreography?: (skipNextDiff?: boolean) => void;
  /** Called whenever progressive 3D sub-stage advances (in lockstep with each tool completion) */
  onVisualStageChange?: (stage: DemoVisualStage) => void;
  /** Take over real AI Copilot preserving the full constructed home state */
  onTakeOverRealAi: () => void;
  /** Legacy / top shortcut to skip tour & launch real AI */
  onSkipToRealAi?: () => void;
  launchingRealAi?: boolean;
  onOpenBudgetDrawer?: () => void;
  onEnterFirstPersonWalk?: () => void;
  onOpenRenderStudio?: () => void;
  onPrev: () => void;
  onNext: () => void;
  onJump: (index: number) => void;
  onResetBare: () => void;
  onTogglePlay: () => void;
  onExit: () => void;
};

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

type ParsedReplyLine = {
  isBullet: boolean;
  segments: { text: string; bold: boolean }[];
};

function parseReplyLines(text: string): { lines: ParsedReplyLine[]; totalChars: number } {
  const rawLines = text.split("\n").filter((l) => l.trim().length > 0);
  let totalChars = 0;
  const lines: ParsedReplyLine[] = rawLines.map((raw) => {
    const trimmed = raw.trim();
    const isBullet = trimmed.startsWith("- ");
    const body = isBullet ? trimmed.slice(2) : trimmed;
    const parts = body.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    const segments = parts.map((part) => {
      if (part.startsWith("**") && part.endsWith("**")) {
        const inner = part.slice(2, -2);
        totalChars += inner.length;
        return { text: inner, bold: true };
      }
      totalChars += part.length;
      return { text: part, bold: false };
    });
    return { isBullet, segments };
  });
  return { lines, totalChars };
}

/** Token-safe inline markdown renderer supporting smooth character-by-character streaming without flashing raw `**`. */
function renderReplyLines(text: string, visibleChars?: number, showCursor = false) {
  const { lines } = parseReplyLines(text);
  const full = visibleChars === undefined || visibleChars >= Number.MAX_SAFE_INTEGER;
  let remaining = full ? Number.MAX_SAFE_INTEGER : Math.max(0, visibleChars);
  const rendered: { isBullet: boolean; segments: { text: string; bold: boolean }[] }[] = [];

  for (const line of lines) {
    if (!full && remaining <= 0) break;
    const segs: { text: string; bold: boolean }[] = [];
    for (const seg of line.segments) {
      if (full) {
        segs.push(seg);
      } else if (remaining > 0) {
        const take = seg.text.slice(0, remaining);
        if (take.length > 0) segs.push({ text: take, bold: seg.bold });
        remaining -= take.length;
      }
    }
    if (segs.length > 0 || full) {
      rendered.push({ isBullet: line.isBullet, segments: segs });
    }
  }

  return (
    <div className="demo-chat-reply-lines">
      {rendered.map((line, i) => {
        const isLastLine = i === rendered.length - 1;
        const content = (
          <>
            {line.segments.map((seg, idx) =>
              seg.bold ? <strong key={idx}>{seg.text}</strong> : <span key={idx}>{seg.text}</span>,
            )}
            {showCursor && isLastLine && <span className="demo-stream-caret" aria-hidden="true" />}
          </>
        );
        if (line.isBullet) {
          return (
            <div key={i} className="demo-chat-reply-bullet">
              <span className="demo-chat-bullet-dot" aria-hidden="true">•</span>
              <span>{content}</span>
            </div>
          );
        }
        return (
          <p key={i} className="demo-chat-reply-p">
            {content}
          </p>
        );
      })}
      {showCursor && rendered.length === 0 && (
        <p className="demo-chat-reply-p">
          <span className="demo-stream-caret" aria-hidden="true" />
        </p>
      )}
    </div>
  );
}

export function DemoDirector({
  lang,
  stepIndex,
  playing,
  metrics,
  zhihuVars,
  designId,
  withCopilot = false,
  isAuthenticated = false,
  onOpenZhihuLogin,
  isStepReady = true,
  isPlacementChoreographyActive = false,
  liveStatusText,
  placementNarration,
  onSpeedChange,
  onSettlePlacementChoreography,
  onVisualStageChange,
  onTakeOverRealAi,
  onSkipToRealAi,
  launchingRealAi = false,
  onOpenBudgetDrawer,
  onEnterFirstPersonWalk,
  onOpenRenderStudio,
  onPrev,
  onNext,
  onJump,
  onResetBare,
  onTogglePlay,
  onExit,
}: Props) {
  const activeTurn = demoTurnFromStepIndex(stepIndex);
  const activeStep = activeTurn > 0 ? getDemoStep(activeTurn - 1) : null;
  const total = DEMO_STEPS.length;
  const isBare = activeTurn === 0;
  const isLast = activeTurn >= total;
  const t = (k: keyof typeof T) => T[k][lang];
  const labels = CONTROLS_LABEL[lang];
  const pacing = PACING_COPY[lang];
  const mobileCopy = MOBILE_PEEK_COPY[lang];
  const takeoverShort = TAKEOVER_CTA_SHORT[lang];
  const takeoverFull = TAKEOVER_CTA_FULL[lang];
  const skipLabels = SKIP_TO_REAL_AI_LABEL[lang];
  const completeCopy = DEMO_COMPLETE_CTA_COPY[lang];
  const timelineRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLDivElement>(null);
  const [targetReady, setTargetReady] = useState(false);
  // Mobile (<= 768px) defaults to Ultra-Compact Peek Dock; expands smoothly on demand to <= 44dvh
  const [mobileExpanded, setMobileExpanded] = useState(false);

  // 4-Phase Choreography State (mounts settled in "done" for direct ?demo=1&step=N deep-links!)
  // `syncedTurn` + `pendingSequentialTurn` ensure zero 1-frame flash when transitioning sequentially into "typing".
  // `runId` increments monotonically for each turn execution so phase timers are keyed strictly by scalars.
  const [speed, setSpeed] = useState<DemoPacingSpeed>("1x");
  const [syncedTurn, setSyncedTurn] = useState<DemoTurnNumber>(activeTurn);
  const [pendingSequentialTurn, setPendingSequentialTurn] = useState<DemoTurnNumber | null>(null);
  const [runId, setRunId] = useState(0);
  const [phase, setPhase] = useState<DemoTurnPhase>("done");
  const [typedChars, setTypedChars] = useState(0);
  const [isSendingFlash, setIsSendingFlash] = useState(false);
  const [thinkingVisibleCount, setThinkingVisibleCount] = useState<number>(() =>
    activeStep ? activeStep.thinkingSteps.length : 0,
  );
  const [thinkingElapsedMs, setThinkingElapsedMs] = useState<number>(() =>
    activeStep ? activeStep.thinkingDurationMs : 0,
  );
  const [completedTools, setCompletedTools] = useState<number>(() =>
    activeStep ? activeStep.toolCalls.length : 0,
  );
  const [replyVisibleChars, setReplyVisibleChars] = useState<number>(Number.MAX_SAFE_INTEGER);
  const [thinkingOverrideMap, setThinkingOverrideMap] = useState<Record<number, boolean>>({});

  // Synchronously derive effective phase/counters during a turn-change render BEFORE useLayoutEffect commits,
  // eliminating any single-frame "completed turn flash" before Phase 1 typing starts.
  const isTurnTransition = activeTurn !== syncedTurn;
  const willStartSequentialTyping =
    isTurnTransition &&
    activeTurn > 0 &&
    pendingSequentialTurn === activeTurn &&
    speed !== "instant" &&
    !prefersReducedMotion();

  const effectivePhase: DemoTurnPhase = isTurnTransition
    ? willStartSequentialTyping
      ? "typing"
      : "done"
    : phase;
  const effectiveTypedChars = isTurnTransition ? 0 : typedChars;
  const effectiveIsSendingFlash = isTurnTransition ? false : isSendingFlash;
  const effectiveThinkingVisibleCount = isTurnTransition
    ? willStartSequentialTyping
      ? 0
      : (activeStep?.thinkingSteps.length ?? 0)
    : thinkingVisibleCount;
  const effectiveThinkingElapsedMs = isTurnTransition
    ? willStartSequentialTyping
      ? 0
      : (activeStep?.thinkingDurationMs ?? 0)
    : thinkingElapsedMs;
  const effectiveCompletedTools = isTurnTransition
    ? willStartSequentialTyping
      ? 0
      : (activeStep?.toolCalls.length ?? 0)
    : completedTools;
  const effectiveReplyVisibleChars = isTurnTransition
    ? willStartSequentialTyping
      ? 0
      : Number.MAX_SAFE_INTEGER
    : replyVisibleChars;

  const isAnimating = activeTurn > 0 && effectivePhase !== "done";

  const templateVars = useMemo<Record<string, string | number>>(
    () => ({
      tilingAreaM2: metrics?.tilingAreaM2 ?? "—",
      clearHeightM: metrics?.clearHeightM ?? "—",
      downlightCount: metrics?.downlightCount ?? "—",
      hardDecorTotal: metrics?.hardDecorTotal ?? "—",
      furnitureCount: metrics?.furnitureCount ?? "—",
      wetZoneCount: metrics?.wetZoneCount ?? "—",
      furnishedRooms: metrics?.furnishedRooms ?? "—",
      totalRooms: metrics?.totalRooms ?? "—",
      furnitureSubtotal: metrics?.furnitureSubtotal ?? "—",
      cabinetCount: metrics?.cabinetCount ?? "—",
      boards: metrics?.boards ?? "—",
      yieldPct: metrics?.yieldPct ?? "—",
      foshanTotal: metrics?.foshanTotal ?? "—",
      localRetailRange: metrics?.localRetailRange ?? "—",
      savingAmount: metrics?.savingAmount ?? "—",
      savingPct: metrics?.savingPct ?? "—",
      cbm: metrics?.cbm ?? "—",
      freightMode: metrics?.freightMode ?? "LCL",
      circuits: metrics?.circuits ?? "—",
      plumbingRuns: metrics?.plumbingRuns ?? "—",
      bridges: metrics?.bridges ?? "—",
      fengshuiBeforeScore: metrics?.fengshuiBeforeScore ?? "—",
      fengshuiAfterScore: metrics?.fengshuiAfterScore ?? "—",
      fengshuiRemedySummary: metrics ? metrics.fengshuiRemedySummary[lang] : "—",
      complianceCount: metrics?.complianceCount ?? "—",
      zhihuGateSummary: zhihuVars.zhihuGateSummary,
      zhihuGateShort: zhihuVars.zhihuGateShort,
    }),
    [metrics, lang, zhihuVars.zhihuGateShort, zhihuVars.zhihuGateSummary],
  );

  const activeReplyPlainLen = useMemo(() => {
    if (!activeStep) return 0;
    const text = interpolateDemoTemplate(activeStep.aiReplyTemplate[lang], templateVars);
    return parseReplyLines(text).totalChars;
  }, [activeStep, lang, templateVars]);

  // Ref-backed latest callbacks & read-only config: NEVER put unstable parent callbacks or object props
  // into timer/animation useEffect dependency arrays (prevents Studio re-renders from cancelling typing!).
  const callbacksRef = useRef({
    onSpeedChange,
    onSettlePlacementChoreography,
    onVisualStageChange,
    onTakeOverRealAi,
    onSkipToRealAi,
    onOpenBudgetDrawer,
    onEnterFirstPersonWalk,
    onPrev,
    onNext,
    onJump,
    onResetBare,
    onTogglePlay,
    onExit,
  });
  callbacksRef.current = {
    onSpeedChange,
    onSettlePlacementChoreography,
    onVisualStageChange,
    onTakeOverRealAi,
    onSkipToRealAi,
    onOpenBudgetDrawer,
    onEnterFirstPersonWalk,
    onPrev,
    onNext,
    onJump,
    onResetBare,
    onTogglePlay,
    onExit,
  };

  const latestRef = useRef({
    lang,
    activeTurn,
    activeStep,
    activeReplyPlainLen,
    effectivePhase,
    isBare,
    isLast,
    playing,
  });
  latestRef.current = {
    lang,
    activeTurn,
    activeStep,
    activeReplyPlainLen,
    effectivePhase,
    isBare,
    isLast,
    playing,
  };

  const speedRef = useRef<DemoPacingSpeed>(speed);
  speedRef.current = speed;
  const lastEmittedStageKeyRef = useRef<string>("");

  // Immediately complete the current turn cleanly to "done" (skip animation).
  // Stable zero-dep callback backed by refs so it NEVER triggers phase effect cleanups.
  const finishCurrentTurnNow = useCallback(() => {
    callbacksRef.current.onSettlePlacementChoreography?.(true);
    const step = latestRef.current.activeStep;
    setPendingSequentialTurn(null);
    if (!step) {
      setPhase("done");
      setTypedChars(0);
      setIsSendingFlash(false);
      setCompletedTools(0);
      return;
    }
    setTypedChars(0);
    setIsSendingFlash(false);
    setThinkingVisibleCount(step.thinkingSteps.length);
    setThinkingElapsedMs(step.thinkingDurationMs);
    setCompletedTools(step.toolCalls.length);
    setReplyVisibleChars(Number.MAX_SAFE_INTEGER);
    setPhase("done");
  }, []);

  // Trigger a sequential advance (runs full 4-phase choreography unless instant/reduced-motion)
  // Auto-collapses expanded mobile sheet so the user watches the live 3D transformation unobstructed.
  const handleSequentialAdvance = useCallback(() => {
    setMobileExpanded(false);
    if (latestRef.current.activeTurn > 0 && latestRef.current.effectivePhase !== "done") {
      finishCurrentTurnNow();
      return;
    }
    if (latestRef.current.isLast) return;
    callbacksRef.current.onSettlePlacementChoreography?.(false);
    const targetTurn = Math.min(DEMO_STEPS.length, latestRef.current.activeTurn + 1) as DemoTurnNumber;
    setPendingSequentialTurn(targetTurn);
    callbacksRef.current.onNext();
  }, [finishCurrentTurnNow]);

  const handleTogglePlay = useCallback(() => {
    if (!latestRef.current.playing) {
      setMobileExpanded(false);
    }
    callbacksRef.current.onTogglePlay();
  }, []);

  const handleJump = useCallback(
    (idx: number) => {
      setPendingSequentialTurn(null);
      callbacksRef.current.onSettlePlacementChoreography?.(true);
      if (demoTurnFromStepIndex(idx) === latestRef.current.activeTurn) {
        finishCurrentTurnNow();
        return;
      }
      callbacksRef.current.onJump(idx);
    },
    [finishCurrentTurnNow],
  );

  const handlePrev = useCallback(() => {
    setPendingSequentialTurn(null);
    callbacksRef.current.onSettlePlacementChoreography?.(true);
    callbacksRef.current.onPrev();
  }, []);

  const handleResetBare = useCallback(() => {
    setPendingSequentialTurn(null);
    callbacksRef.current.onSettlePlacementChoreography?.(true);
    callbacksRef.current.onResetBare();
  }, []);

  // Mid-turn 1x <-> 2x switching updates speedRef.current dynamically without resetting typed text or restarting the turn!
  const handleSpeedSelect = useCallback(
    (nextSpeed: DemoPacingSpeed) => {
      speedRef.current = nextSpeed;
      setSpeed(nextSpeed);
      callbacksRef.current.onSpeedChange?.(nextSpeed);
      if (nextSpeed === "instant" && latestRef.current.activeTurn > 0 && latestRef.current.effectivePhase !== "done") {
        finishCurrentTurnNow();
      }
    },
    [finishCurrentTurnNow],
  );

  const handleCycleSpeed = useCallback(() => {
    const cur = speedRef.current;
    const next: DemoPacingSpeed = cur === "1x" ? "2x" : cur === "2x" ? "instant" : "1x";
    handleSpeedSelect(next);
  }, [handleSpeedSelect]);

  // Commit turn transitions synchronously before paint: sequential +1 runs 4-phase pacing; jumps/deep-links settle immediately.
  useLayoutEffect(() => {
    if (activeTurn === syncedTurn) return;
    const step = activeTurn > 0 ? getDemoStep(activeTurn - 1) : null;
    const startTyping =
      activeTurn > 0 &&
      step !== null &&
      pendingSequentialTurn === activeTurn &&
      speedRef.current !== "instant" &&
      !prefersReducedMotion();

    setSyncedTurn(activeTurn);
    setPendingSequentialTurn(null);
    setRunId((id) => id + 1);

    if (!step) {
      setPhase("done");
      setTypedChars(0);
      setIsSendingFlash(false);
      setThinkingVisibleCount(0);
      setThinkingElapsedMs(0);
      setCompletedTools(0);
      setReplyVisibleChars(Number.MAX_SAFE_INTEGER);
      return;
    }

    if (!startTyping) {
      setPhase("done");
      setTypedChars(0);
      setIsSendingFlash(false);
      setThinkingVisibleCount(step.thinkingSteps.length);
      setThinkingElapsedMs(step.thinkingDurationMs);
      setCompletedTools(step.toolCalls.length);
      setReplyVisibleChars(Number.MAX_SAFE_INTEGER);
      return;
    }

    // Begin Phase 1: Homeowner typing in the bottom composer
    setThinkingOverrideMap((prev) => {
      if (!(activeTurn in prev)) return prev;
      const copy = { ...prev };
      delete copy[activeTurn];
      return copy;
    });
    setTypedChars(0);
    setIsSendingFlash(false);
    setThinkingVisibleCount(0);
    setThinkingElapsedMs(0);
    setCompletedTools(0);
    setReplyVisibleChars(0);
    setPhase("typing");
  }, [activeTurn, syncedTurn, pendingSequentialTurn]);

  // Phase 1 Runner: Strictly scalar-keyed virtual-clock typing -> Send flash -> atomic commit into Phase 2 ("thinking").
  // Immune to parent re-renders and mid-turn 1x <-> 2x pacing changes (never clears or rewinds typed text).
  useEffect(() => {
    if (phase !== "typing" || activeTurn === 0 || activeTurn !== syncedTurn) return;
    const step = getDemoStep(activeTurn - 1);
    if (speedRef.current === "instant" || prefersReducedMotion()) {
      finishCurrentTurnNow();
      return;
    }

    const initialPrompt = step.userPrompt[latestRef.current.lang];
    const baseTypingMs = computeTypingDurationMs(initialPrompt, "1x");
    let tickState: DemoTypingTickState = {
      virtualElapsedMs: 0,
      typedChars: 0,
      isSendingFlash: false,
      finished: false,
    };
    let lastTs = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const deltaMs = now - lastTs;
      lastTs = now;

      const curSpeed = speedRef.current;
      if (curSpeed === "instant" || prefersReducedMotion()) {
        window.clearInterval(interval);
        finishCurrentTurnNow();
        return;
      }

      const curPrompt = step.userPrompt[latestRef.current.lang];
      tickState = advanceDemoTypingTick({
        prev: tickState,
        deltaMs,
        promptLength: curPrompt.length,
        baseTypingMs,
        baseSendFlashMs: 190,
        speed: curSpeed,
      });

      if (!tickState.finished) {
        setTypedChars(tickState.typedChars);
        setIsSendingFlash(tickState.isSendingFlash);
      } else {
        window.clearInterval(interval);
        // Atomic single-commit transition: composer switches to stable placeholder on the EXACT same frame
        // the complete homeowner bubble mounts in visibleTurns above.
        setTypedChars(0);
        setIsSendingFlash(false);
        setThinkingVisibleCount(1);
        setThinkingElapsedMs(100);
        setPhase("thinking");
      }
    }, 28);

    return () => window.clearInterval(interval);
  }, [phase, activeTurn, syncedTurn, runId, finishCurrentTurnNow]);

  // Phase 2 Runner: Liu Kanshan `laptop` deep thinking — virtual-clock streaming -> Phase 3 ("tools")
  useEffect(() => {
    if (phase !== "thinking" || activeTurn === 0 || activeTurn !== syncedTurn) return;
    const step = getDemoStep(activeTurn - 1);
    if (speedRef.current === "instant" || prefersReducedMotion()) {
      finishCurrentTurnNow();
      return;
    }

    const baseTargetMs = Math.max(350, step.thinkingDurationMs);
    const stepCount = step.thinkingSteps.length;
    let virtualElapsedMs = 0;
    let maxVisible = 1;
    let maxElapsedMs = 100;
    let lastTs = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const deltaMs = Math.max(0, Math.min(250, now - lastTs));
      lastTs = now;

      const curSpeed = speedRef.current;
      const mult = demoSpeedMultiplier(curSpeed);
      if (mult === 0 || prefersReducedMotion()) {
        window.clearInterval(interval);
        finishCurrentTurnNow();
        return;
      }

      virtualElapsedMs += deltaMs * (1 / mult);
      const ratio = Math.min(1, virtualElapsedMs / baseTargetMs);
      maxVisible = Math.max(maxVisible, Math.min(stepCount, Math.max(1, Math.floor(ratio * stepCount) + 1)));
      maxElapsedMs = Math.max(maxElapsedMs, Math.round(ratio * step.thinkingDurationMs));
      setThinkingVisibleCount(maxVisible);
      setThinkingElapsedMs(maxElapsedMs);

      if (virtualElapsedMs >= baseTargetMs) {
        window.clearInterval(interval);
        setThinkingVisibleCount(stepCount);
        setThinkingElapsedMs(step.thinkingDurationMs);
        setCompletedTools(0);
        setPhase("tools");
      }
    }, 75);

    return () => window.clearInterval(interval);
  }, [phase, activeTurn, syncedTurn, runId, finishCurrentTurnNow]);

  // Phase 3 Runner: Sequential tool execution (~0.8–1.0s/tool @1x) with live speed adaptation & zero parent-render resets
  useEffect(() => {
    if (phase !== "tools" || activeTurn === 0 || activeTurn !== syncedTurn) return;
    const step = getDemoStep(activeTurn - 1);
    if (speedRef.current === "instant" || prefersReducedMotion()) {
      finishCurrentTurnNow();
      return;
    }
    const currentTool = step.toolCalls[completedTools];
    if (!currentTool) {
      setReplyVisibleChars(0);
      setPhase("replying");
      return;
    }

    const baseToolMs = Math.max(200, currentTool.durationMs);
    let virtualElapsedMs = 0;
    let lastTs = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const deltaMs = Math.max(0, Math.min(250, now - lastTs));
      lastTs = now;

      const curSpeed = speedRef.current;
      const mult = demoSpeedMultiplier(curSpeed);
      if (mult === 0 || prefersReducedMotion()) {
        window.clearInterval(interval);
        finishCurrentTurnNow();
        return;
      }

      virtualElapsedMs += deltaMs * (1 / mult);
      if (virtualElapsedMs >= baseToolMs) {
        window.clearInterval(interval);
        setCompletedTools((c) => c + 1);
      }
    }, 40);

    return () => window.clearInterval(interval);
  }, [phase, activeTurn, syncedTurn, runId, completedTools, finishCurrentTurnNow]);

  // Phase 4 Runner: Streamed assistant reply (~1.6–2.2s @1x) -> "done" (immune to async metric updates & speed toggles)
  useEffect(() => {
    if (phase !== "replying" || activeTurn === 0 || activeTurn !== syncedTurn) return;
    if (speedRef.current === "instant" || prefersReducedMotion()) {
      finishCurrentTurnNow();
      return;
    }

    const baseReplyMs = 1850;
    let virtualElapsedMs = 0;
    let maxChars = 0;
    let lastTs = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const deltaMs = Math.max(0, Math.min(250, now - lastTs));
      lastTs = now;

      const curSpeed = speedRef.current;
      const mult = demoSpeedMultiplier(curSpeed);
      if (mult === 0 || prefersReducedMotion()) {
        window.clearInterval(interval);
        finishCurrentTurnNow();
        return;
      }

      virtualElapsedMs += deltaMs * (1 / mult);
      const totalChars = Math.max(1, latestRef.current.activeReplyPlainLen);
      const ratio = Math.min(1, virtualElapsedMs / baseReplyMs);
      const nextChars = Math.min(totalChars, Math.max(2, Math.ceil(ratio * totalChars)));
      maxChars = Math.max(maxChars, nextChars);
      setReplyVisibleChars(maxChars);

      if (virtualElapsedMs >= baseReplyMs) {
        window.clearInterval(interval);
        setReplyVisibleChars(Number.MAX_SAFE_INTEGER);
        setPhase("done");
      }
    }, 30);

    return () => window.clearInterval(interval);
  }, [phase, activeTurn, syncedTurn, runId, finishCurrentTurnNow]);

  // Notify Studio.tsx whenever the progressive 3D visual stage changes (ref-backed callback, scalar deps only)
  useEffect(() => {
    const onVisualStage = callbacksRef.current.onVisualStageChange;
    if (!onVisualStage) return;
    const stage = resolveDemoVisualStage(activeTurn, effectivePhase, effectiveCompletedTools);
    const key = `${stage.turn}:${stage.completedTools}:${stage.xray ? 1 : 0}:${stage.fengshuiOverlay ? 1 : 0}:${stage.cabinetDoorsOpen ? 1 : 0}:${stage.h3ShowcaseStage}`;
    if (lastEmittedStageKeyRef.current === key) return;
    lastEmittedStageKeyRef.current = key;
    onVisualStage(stage);
  }, [activeTurn, effectivePhase, effectiveCompletedTools]);

  // Ready-gating: wait until 3D canvas / stage is mounted before starting auto-play countdown
  useEffect(() => {
    if (!isStepReady) {
      setTargetReady(false);
      return;
    }
    if (typeof document === "undefined") {
      setTargetReady(true);
      return;
    }
    const isCanvasReady = () => {
      const stage = document.querySelector(".scene-surface, .stage-body");
      if (!stage) return false;
      const rect = stage.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    if (isCanvasReady()) {
      setTargetReady(true);
      return;
    }
    setTargetReady(false);
    let cancelled = false;
    const interval = window.setInterval(() => {
      if (cancelled) return;
      if (isCanvasReady()) {
        setTargetReady(true);
        window.clearInterval(interval);
      }
    }, 80);
    const fallback = window.setTimeout(() => {
      if (cancelled) return;
      setTargetReady(true);
      window.clearInterval(interval);
    }, 1800);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(fallback);
    };
  }, [isStepReady, stepIndex]);

  // Auto-play timer: waits for ready-gating, turn completion ("done") AND 3D placement choreography completion,
  // then leaves a natural pause before advancing to the next turn (never spawns competing timers).
  const autoPlayPauseMs = isBare
    ? speed === "instant"
      ? 300
      : speed === "2x"
        ? 550
        : 1000
    : isLast
      ? speed === "instant"
        ? 1400
        : speed === "2x"
          ? 3600
          : 6500
      : speed === "instant"
        ? 950
        : speed === "2x"
          ? 1150
          : 2200;

  useEffect(() => {
    if (!playing || !targetReady) return;
    if (activeTurn > 0 && effectivePhase !== "done") return;
    if (isPlacementChoreographyActive) return;

    const timer = window.setTimeout(() => {
      if (latestRef.current.isLast) {
        callbacksRef.current.onTogglePlay();
      } else {
        callbacksRef.current.onSettlePlacementChoreography?.(false);
        const targetTurn = Math.min(DEMO_STEPS.length, latestRef.current.activeTurn + 1) as DemoTurnNumber;
        setPendingSequentialTurn(targetTurn);
        callbacksRef.current.onNext();
      }
    }, autoPlayPauseMs);
    return () => window.clearTimeout(timer);
  }, [playing, targetReady, activeTurn, effectivePhase, isPlacementChoreographyActive, autoPlayPauseMs]);

  // Keep the fixed-height composer input scrolled to the active typing caret if text exceeds visible lines
  useLayoutEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    if (effectivePhase === "typing") {
      el.scrollTop = el.scrollHeight;
    } else if (el.scrollTop !== 0) {
      el.scrollTop = 0;
    }
  }, [effectivePhase, effectiveTypedChars]);

  // Immediately scroll the newly committed homeowner bubble into view on the exact Send frame (typing -> thinking),
  // eliminating any delayed scroll lag while the composer clears.
  useLayoutEffect(() => {
    if (effectivePhase !== "thinking") return;
    const el = timelineRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeTurn, effectivePhase]);

  // Smoothly scroll chat timeline to the latest reasoning line / tool pill / streamed reply (and on mobile expand).
  // On the finale turn (Turn 6) once settled in "done", anchor at the Turn 6 header so the homeowner prompt,
  // MiniMax-H3 tool badges & reply stay prominently visible instead of being pushed above the fold by the handover card.
  const replyScrollBucket = effectivePhase === "replying" ? Math.floor(effectiveReplyVisibleChars / 28) : 0;
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      if (activeTurn === total && effectivePhase === "done") {
        const finaleEl = el.querySelector<HTMLElement>(`[data-testid="demo-turn-${total}"]`);
        if (finaleEl) {
          el.scrollTo({ top: Math.max(0, finaleEl.offsetTop - 8), behavior: mobileExpanded ? "auto" : "smooth" });
          return;
        }
      }
      el.scrollTo({ top: el.scrollHeight, behavior: mobileExpanded ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeTurn, total, effectivePhase, effectiveThinkingVisibleCount, effectiveCompletedTools, replyScrollBucket, mobileExpanded]);

  // Keyboard shortcuts: ArrowRight / ArrowLeft, Space, Escape to exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        callbacksRef.current.onExit();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSequentialAdvance();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (!latestRef.current.isBare) handlePrev();
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSequentialAdvance, handlePrev, handleTogglePlay]);

  // Live 3D status bar text reflects the exact running phase, tool & synchronized layout narration
  // Prioritize active typing/thinking over any stale previous-turn placement narration!
  const liveText = (() => {
    if (activeStep && effectivePhase === "typing") return pacing.statusTyping(activeTurn);
    if (activeStep && effectivePhase === "thinking") return pacing.statusThinking(activeTurn);
    if (placementNarration && placementNarration.trim().length > 0) return placementNarration;
    if (activeStep && effectivePhase === "tools") {
      const runningTool = activeStep.toolCalls[effectiveCompletedTools];
      if (runningTool) return runningTool.runningHint[lang];
    }
    if (activeStep && effectivePhase === "replying") return pacing.statusReplying;
    if (liveStatusText && liveStatusText.trim().length > 0) return liveStatusText;
    if (activeStep) return activeStep.liveActionPill[lang];
    return DEMO_BARE_SHELL_META.summary[lang];
  })();

  // Concise mobile peek status broadcast (max 1–2 lines, real-time tool/thinking & spatial layout narration while watching 3D)
  const mobilePeekStatus = (() => {
    if (activeStep && effectivePhase === "typing") return mobileCopy.typingLive(activeTurn);
    if (activeStep && effectivePhase === "thinking") {
      return mobileCopy.thinkingLive((effectiveThinkingElapsedMs / 1000).toFixed(1));
    }
    if (placementNarration && placementNarration.trim().length > 0) return placementNarration;
    if (activeStep && effectivePhase === "tools") {
      const runningTool = activeStep.toolCalls[effectiveCompletedTools];
      if (runningTool) {
        const fnName = runningTool.code.split("(")[0] || runningTool.code;
        const extraCount =
          runningTool.id === "t2-furnish" && metrics?.furnitureCount
            ? lang === "en"
              ? `${metrics.furnitureCount} showroom items placed`
              : lang === "ja"
                ? `${metrics.furnitureCount}点の家具を配置`
                : `${metrics.furnitureCount} 件软装落地`
            : runningTool.label[lang];
        return mobileCopy.toolLive(fnName, extraCount);
      }
    }
    if (activeStep && effectivePhase === "replying") return mobileCopy.replyingLive;
    if (activeStep) return activeStep.spotlightCallout[lang];
    return mobileCopy.barePrompt;
  })();

  const mobileStagePillText = `${activeTurn}/${total} ${mobileCopy.stageTags[activeTurn]}`;

  // Header Liu Kanshan mascot reflects real-time state (`laptop` while thinking/running tools, `greet` when done/idle welcome)
  const headerMascotAction: KanshanAction =
    activeTurn === 0
      ? "greet"
      : effectivePhase === "typing"
        ? "idle"
        : effectivePhase === "done"
          ? "greet"
          : "laptop";

  // During Phase 1 ("typing"), the new turn's prompt is still being typed in the bottom composer —
  // only show turns 1..(activeTurn - 1) in the timeline until Send clicks!
  const visibleTurns =
    activeTurn === 0
      ? []
      : effectivePhase === "typing"
        ? DEMO_STEPS.slice(0, activeTurn - 1)
        : DEMO_STEPS.slice(0, activeTurn);

  const composerText =
    effectivePhase === "typing" && activeStep ? activeStep.userPrompt[lang].slice(0, effectiveTypedChars) : "";

  const composerState: "typing" | "sending" | "busy" | "ready" | "finished" =
    effectivePhase === "typing"
      ? effectiveIsSendingFlash
        ? "sending"
        : "typing"
      : isAnimating
        ? "busy"
        : isLast
          ? "finished"
          : "ready";

  const composerTagText =
    composerState === "sending"
      ? pacing.composerSendingTag(activeTurn)
      : composerState === "typing"
        ? pacing.composerTypingTag(activeTurn)
        : composerState === "busy"
          ? pacing.composerWorkingTag(activeTurn)
          : composerState === "finished"
            ? pacing.composerFinishedTag
            : pacing.composerReadyTag;

  const handleMobilePrimaryClick = () => {
    if (playing) {
      handleTogglePlay();
      return;
    }
    if (isAnimating) {
      finishCurrentTurnNow();
      return;
    }
    if (isLast) {
      handleResetBare();
      return;
    }
    handleSequentialAdvance();
  };

  const mobilePrimaryLabel = playing
    ? `⏸ ${mobileCopy.pause}`
    : isAnimating
      ? `⏭ ${mobileCopy.skip}`
      : isBare
        ? `▶ ${mobileCopy.startTurn1}`
        : !isLast
          ? `${mobileCopy.nextTurn(activeTurn + 1, total)} ›`
          : `↺ ${mobileCopy.resetBare}`;

  return (
    <aside
      className={`demo-director demo-chat-dock${withCopilot ? " with-copilot" : ""}${playing ? " is-playing" : ""}${mobileExpanded ? " is-mobile-expanded" : ""}`}
      data-testid="demo-director"
      data-step={activeTurn}
      data-step-id={activeStep ? activeStep.id : DEMO_BARE_SHELL_META.id}
      data-turn-phase={effectivePhase}
      data-demo-speed={speed}
      data-step-ready={targetReady ? "true" : "false"}
      data-mobile-expanded={mobileExpanded ? "true" : "false"}
      aria-label={t("demoModeLabel")}
    >
      {/* Mobile (<= 768px) Row 1: Ultra-Compact Peek Header (single line, ~32px) */}
      <div className="demo-mobile-peek-head">
        <div className="demo-mobile-peek-id">
          <KanshanMascot
            variant="avatar"
            action={headerMascotAction}
            size={24}
            className="demo-mobile-avatar"
            alt="刘看山 AI 顾问"
          />
          <span className="demo-mobile-stage-pill" data-testid="demo-mobile-stage-pill">
            <span className={`demo-pill-dot${isAnimating ? " is-busy" : ""}`} aria-hidden="true" />
            <span>{mobileStagePillText}</span>
          </span>
        </div>

        <div className="demo-mobile-progress" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <span
              key={idx}
              className={`demo-mobile-dot${idx === activeTurn ? " active" : idx < activeTurn ? " done" : ""}`}
            />
          ))}
        </div>

        <div className="demo-mobile-head-btns">
          <button
            type="button"
            className={`demo-mobile-chip-btn${speed !== "1x" ? " is-fast" : ""}`}
            data-testid="demo-mobile-speed-cycle"
            title={mobileCopy.speedCycleTitle}
            aria-label={`${pacing.speedLabel}: ${mobileCopy.speedShort[speed]}`}
            onClick={handleCycleSpeed}
          >
            {mobileCopy.speedShort[speed]}
          </button>
          <button
            type="button"
            className={`demo-mobile-chip-btn demo-mobile-expand-btn${mobileExpanded ? " is-open" : ""}`}
            data-testid="demo-mobile-expand-toggle"
            aria-expanded={mobileExpanded}
            onClick={() => setMobileExpanded((v) => !v)}
          >
            <span>{mobileExpanded ? mobileCopy.collapse : mobileCopy.expand}</span>
            <svg
              className={`demo-mobile-chev${mobileExpanded ? " is-open" : ""}`}
              width={11}
              height={11}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 15l-6-6-6 6" />
            </svg>
          </button>
          <button
            type="button"
            className="demo-mobile-close-btn"
            data-testid="demo-mobile-exit"
            aria-label={labels.exit}
            title={labels.exit}
            onClick={onExit}
          >
            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18" />
              <path d="M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile (<= 768px) Row 2: Live Concise Status / Broadcast Line (hidden when expanded) */}
      <div
        className={`demo-mobile-peek-status${isAnimating ? " is-busy" : ""}`}
        data-testid="demo-mobile-status"
        role="status"
        aria-live="polite"
      >
        <span className={`demo-live-dot${isAnimating ? " is-busy" : ""}`} aria-hidden="true" />
        <span className="demo-mobile-status-text">{mobilePeekStatus}</span>
      </div>
      {/* Top Honest Demo Badge + Quick Actions + Speed Control Strip */}
      <div className="demo-dock-top">
        <div className="demo-honest-badge" data-testid="demo-honest-badge" role="status">
          <KanshanMascot
            variant="avatar"
            action={headerMascotAction}
            size={36}
            className="demo-mascot-badge-icon"
            alt="刘看山 AI 顾问"
          />
          <span>{HONEST_BADGE_COPY[lang]}</span>
        </div>

        <div className="demo-dock-head-row">
          <span className="demo-pill" data-testid="demo-step-indicator">
            <span className="demo-pill-dot" aria-hidden="true" />
            {STEP_COUNTER_LABEL[lang](activeTurn, total)}
          </span>

          <div className="demo-dock-head-actions">
            <button
              type="button"
              className="demo-mini-btn"
              data-testid="demo-reset-bare"
              disabled={isBare}
              onClick={handleResetBare}
              title={labels.resetBare}
            >
              ↺ {labels.resetBare}
            </button>
            <button
              type="button"
              className="demo-mini-btn accent"
              disabled={launchingRealAi}
              data-testid="demo-skip-real-ai"
              onClick={onSkipToRealAi ?? onTakeOverRealAi}
              title={skipLabels.idle}
            >
              ⚡ {launchingRealAi ? skipLabels.busy : skipLabels.idle}
            </button>
            <button
              type="button"
              className="demo-exit-link"
              data-testid="demo-exit"
              onClick={onExit}
            >
              <span>{labels.exit}</span>
              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
                <path d="M18 6L6 18" />
                <path d="M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Speed Toggle (1x / 2x / Instant) + Subtle Skip Animation Button */}
        <div className="demo-speed-bar">
          <div className="demo-speed-group" role="radiogroup" aria-label={pacing.speedLabel} data-testid="demo-speed-toggle">
            <span className="demo-speed-label">{pacing.speedLabel}</span>
            {(
              [
                { id: "1x", label: pacing.speed1x },
                { id: "2x", label: pacing.speed2x },
                { id: "instant", label: pacing.speedInstant },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={speed === opt.id}
                className={`demo-speed-pill${speed === opt.id ? " active" : ""}`}
                data-testid={`demo-speed-${opt.id}`}
                onClick={() => handleSpeedSelect(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {isAnimating && (
            <button
              type="button"
              className="demo-skip-anim-btn"
              data-testid="demo-skip-turn-anim"
              onClick={finishCurrentTurnNow}
            >
              ⏭ {pacing.skipAnim}
            </button>
          )}
        </div>

        {/* Clickable Bare Shell (0) + 6-Turn Stepper Bar */}
        <div className="demo-turn-stepper" role="tablist" aria-label={t("demoStepJump")}>
          <button
            type="button"
            role="tab"
            aria-selected={isBare}
            className={`demo-turn-pill${isBare ? " active" : " done"}`}
            data-testid="demo-step-dot-0"
            onClick={() => handleJump(-1)}
          >
            {labels.bareTab}
          </button>
          {DEMO_STEPS.map((s, idx) => {
            const done = activeTurn > s.stepNumber;
            const active = activeTurn === s.stepNumber;
            const isFinale = s.stepNumber === total;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`demo-turn-pill${done ? " done" : ""}${active ? " active" : ""}${isFinale ? " is-finale" : ""}`}
                title={`${s.stepNumber}/${total} · ${s.title[lang]}`}
                aria-label={`${s.stepNumber}/${total} ${s.title[lang]}`}
                data-testid={`demo-step-dot-${s.stepNumber}`}
                onClick={() => handleJump(idx)}
              >
                {isFinale ? `🎬 ${s.turnLabel[lang]}` : s.turnLabel[lang]}
              </button>
            );
          })}
          <button
            type="button"
            className="demo-turn-pill demo-mobile-reset-pill"
            data-testid="demo-mobile-reset-bare"
            disabled={isBare}
            onClick={handleResetBare}
            title={labels.resetBare}
          >
            ↺ {labels.resetBare}
          </button>
        </div>
      </div>

      {/* Live 3D State Delta Strip */}
      <div className="demo-live-pill demo-dock-status" data-testid="demo-live-status" role="status" aria-live="polite">
        <span className={`demo-live-dot${isAnimating ? " is-busy" : ""}`} aria-hidden="true" />
        <span className="demo-live-text">{liveText}</span>
      </div>

      {/* Scrollable Cumulative Homeowner × Liu Kanshan AI Agent Chat Timeline */}
      <div className="demo-chat-timeline" ref={timelineRef} data-testid="demo-chat-timeline">
        {/* Stage 0: Bare Shell Opening Card */}
        <div
          className={`demo-bare-card${isBare ? " is-current" : ""}`}
          data-testid="demo-bare-shell-card"
        >
          <div className="demo-bare-card-head">
            <span className="demo-bare-badge">🏠 {DEMO_BARE_SHELL_META.badge[lang]}</span>
            <span className="demo-bare-specs">
              {metrics ? `${metrics.areaM2}㎡ · ` : ""}0 家具 · 0 定制柜
            </span>
          </div>
          <p className="demo-bare-desc">{DEMO_BARE_SHELL_META.summary[lang]}</p>

          {isBare && (
            <div className="demo-bare-cta-wrap">
              <div className="demo-bare-next-preview">
                <span className="demo-bare-next-label">💬 Turn 1:</span>
                <span>“{DEMO_STEPS[0].userPrompt[lang]}”</span>
              </div>
              <button
                type="button"
                className="demo-start-turn1-btn"
                data-testid="demo-start-turn-1"
                onClick={handleSequentialAdvance}
              >
                <span>▶ {DEMO_BARE_SHELL_META.startCta[lang]}</span>
              </button>
            </div>
          )}
        </div>

        {/* Cumulative Dialogue Turns */}
        {visibleTurns.map((step) => {
          const isCurrentTurn = step.stepNumber === activeTurn;
          const turnPhase: DemoTurnPhase = isCurrentTurn ? effectivePhase : "done";
          const isThinkingActive = isCurrentTurn && turnPhase === "thinking";
          const showTools = turnPhase === "tools" || turnPhase === "replying" || turnPhase === "done";
          const showReply = turnPhase === "replying" || turnPhase === "done";
          const isReplyingNow = isCurrentTurn && turnPhase === "replying";
          const isDone = turnPhase === "done";

          const turnCompletedTools = isCurrentTurn
            ? turnPhase === "tools"
              ? effectiveCompletedTools
              : turnPhase === "replying" || turnPhase === "done"
                ? step.toolCalls.length
                : 0
            : step.toolCalls.length;

          const thinkingLinesShown = isThinkingActive
            ? Math.max(1, effectiveThinkingVisibleCount)
            : step.thinkingSteps.length;

          const thinkingSecStr = (
            (isThinkingActive ? effectiveThinkingElapsedMs : step.thinkingDurationMs) / 1000
          ).toFixed(1);

          const defaultThinkingOpen = isCurrentTurn && turnPhase !== "done";
          const isThinkingOpen =
            step.stepNumber in thinkingOverrideMap
              ? thinkingOverrideMap[step.stepNumber]
              : defaultThinkingOpen;

          const turnMascotAction: KanshanAction = isCurrentTurn
            ? isDone
              ? "greet"
              : "laptop"
            : "idle";

          const replyText = interpolateDemoTemplate(step.aiReplyTemplate[lang], templateVars);
          const auditText = interpolateDemoTemplate(step.auditNote[lang], templateVars);

          const phaseBadgeText =
            turnPhase === "thinking"
              ? pacing.phaseThinkingBadge
              : turnPhase === "tools"
                ? pacing.phaseToolsBadge(turnCompletedTools, step.toolCalls.length)
                : turnPhase === "replying"
                  ? pacing.phaseReplyingBadge
                  : pacing.phaseDoneBadge;

          return (
            <article
              key={step.id}
              className={`demo-chat-turn${isCurrentTurn ? " is-current" : ""}`}
              data-testid={`demo-turn-${step.stepNumber}`}
              data-turn-phase={turnPhase}
            >
              {/* Turn Divider Badge */}
              <div className="demo-turn-divider">
                <span>{step.badge[lang]}</span>
                <em>{step.stageTransition[lang]}</em>
              </div>

              {/* (a) Homeowner Chat Bubble — visible immediately at Send commit (no opacity:0 flash frame) */}
              <div className="demo-bubble-user demo-bubble-enter" data-testid={`demo-turn-${step.stepNumber}-user`}>
                <div className="demo-bubble-meta">{labels.homeownerRole}</div>
                <p>{step.userPrompt[lang]}</p>
              </div>

              {/* (b) Liu Kanshan AI Turn Card: Mascot Header + Collapsible Thinking + Sequential Tools + Streamed Reply */}
              <div className={`demo-bubble-ai demo-step-enter${isCurrentTurn && !isDone ? " is-working" : ""}`}>
                <div className="demo-ai-turn-head">
                  <div className="demo-bubble-meta ai" data-testid={`demo-turn-${step.stepNumber}-mascot`}>
                    <KanshanMascot
                      variant="avatar"
                      action={turnMascotAction}
                      size={30}
                      className="demo-mascot-inline-icon"
                    />
                    <span>{labels.aiRole}</span>
                  </div>
                  <span className={`demo-phase-badge${isDone ? " is-done" : " is-active"}`}>
                    {!isDone && <span className="demo-phase-dot" aria-hidden="true" />}
                    {phaseBadgeText}
                  </span>
                </div>

                {/* Phase 2: Collapsible Spatial & Engineering Reasoning Accordion */}
                <div
                  className={`demo-thinking-box${isThinkingActive ? " is-thinking" : ""}${isThinkingOpen ? " is-open" : ""}`}
                  data-testid={`demo-turn-${step.stepNumber}-thinking`}
                  data-thinking-state={isThinkingActive ? "active" : "done"}
                  data-expanded={isThinkingOpen ? "true" : "false"}
                >
                  <button
                    type="button"
                    className="demo-thinking-toggle"
                    data-testid={`demo-turn-${step.stepNumber}-thinking-toggle`}
                    aria-expanded={isThinkingOpen}
                    onClick={() =>
                      setThinkingOverrideMap((prev) => ({
                        ...prev,
                        [step.stepNumber]: !isThinkingOpen,
                      }))
                    }
                  >
                    <span className="demo-thinking-title">
                      {isThinkingActive ? (
                        <span className="demo-thinking-pulse" aria-hidden="true" />
                      ) : (
                        <span className="demo-thinking-check" aria-hidden="true">💭</span>
                      )}
                      <span>
                        {isThinkingActive
                          ? `💭 ${pacing.thinkingActive(thinkingSecStr)}`
                          : pacing.thinkingDone(thinkingSecStr, isThinkingOpen)}
                      </span>
                    </span>
                    <svg
                      className={`demo-thinking-chevron${isThinkingOpen ? " open" : ""}`}
                      width={13}
                      height={13}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>

                  {isThinkingOpen && (
                    <ol className="demo-thinking-steps">
                      {step.thinkingSteps.slice(0, thinkingLinesShown).map((line, idx) => (
                        <li key={idx} className="demo-thinking-step demo-step-enter">
                          <span className="demo-thinking-idx" aria-hidden="true">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span>{line[lang]}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {/* Phase 3: Sequential Tool Execution Pills (⏳ running -> ✓ 0.9s done) */}
                {showTools && (
                  <div
                    className="demo-tool-list demo-step-enter"
                    data-testid={`demo-turn-${step.stepNumber}-tools`}
                    role="status"
                  >
                    {step.toolCalls.map((tool, idx) => {
                      const toolState: "done" | "running" | "pending" =
                        idx < turnCompletedTools
                          ? "done"
                          : idx === turnCompletedTools && turnPhase === "tools"
                            ? "running"
                            : "pending";
                      const secLabel = `${(tool.durationMs / 1000).toFixed(1)}s`;
                      return (
                        <div
                          key={tool.id}
                          className={`demo-tool-row ${toolState}`}
                          data-tool-code={tool.code}
                          data-tool-state={toolState}
                        >
                          <div className="demo-tool-row-main">
                            <span
                              className={toolState === "running" ? "demo-tool-icon s3-copilot-spin" : "demo-tool-icon"}
                              aria-hidden="true"
                            >
                              {toolState === "done" ? "✓" : toolState === "running" ? "⏳" : "○"}
                            </span>
                            <code className="demo-tool-code">
                              {toolState === "running"
                                ? `${pacing.toolRunningPrefix} ${tool.code}...`
                                : tool.code}
                            </code>
                            {toolState === "done" && (
                              <span className="demo-tool-dur">· {secLabel}</span>
                            )}
                          </div>
                          {toolState === "running" && (
                            <div className="demo-tool-subtext">{tool.runningHint[lang]}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Phase 4: Streamed Reply + Live Deterministic Engine Cards */}
                {showReply && (
                  <div
                    className="demo-reply-body demo-step-enter"
                    data-testid={`demo-turn-${step.stepNumber}-reply`}
                    data-reply-streaming={isReplyingNow ? "true" : "false"}
                  >
                    {renderReplyLines(
                      replyText,
                      isReplyingNow ? effectiveReplyVisibleChars : undefined,
                      isReplyingNow,
                    )}

                    {/* Reveal deterministic metric cards & audit strip cleanly once reply finishes streaming */}
                    {isDone && (
                      <>
                        {/* Turn 3 Special: Live Deterministic Foshan Direct vs Local Contractor Savings Card */}
                        {step.stepNumber === 3 && metrics && (
                          <div className="demo-metric-card savings" data-testid="demo-turn3-savings-card">
                            <div className="demo-metric-grid">
                              <div className="demo-metric-cell">
                                <small>{labels.foshanLabel}</small>
                                <strong>{metrics.foshanTotal}</strong>
                              </div>
                              <div className="demo-metric-cell">
                                <small>{labels.localLabel}</small>
                                <span>{metrics.localRetailRange}</span>
                              </div>
                              <div className="demo-metric-cell highlight">
                                <small>{labels.savingsLabel}</small>
                                <strong>
                                  {metrics.savingAmount} ({metrics.savingPct}%)
                                </strong>
                              </div>
                            </div>
                            <div className="demo-metric-foot">
                              <span>
                                CNC 1220×2440: {metrics.boards} 板 · {metrics.yieldPct}% · {metrics.cbm} CBM ({metrics.freightMode})
                              </span>
                              {onOpenBudgetDrawer && (
                                <button type="button" className="demo-inline-link" onClick={onOpenBudgetDrawer}>
                                  {labels.openBudget}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Turn 4 Special: Live MEP X-Ray + Fengshui Harmony Card */}
                        {step.stepNumber === 4 && metrics && (
                          <div className="demo-metric-card mep-fs" data-testid="demo-turn4-mep-fengshui-card">
                            <div className="demo-metric-grid two-col">
                              <div className="demo-metric-cell">
                                <small>⚡ {labels.mepLabel}</small>
                                <strong>
                                  {metrics.circuits} 回路 · {metrics.bridges} 过桥弯
                                </strong>
                                <span>300mm 锡箔屏蔽 + {metrics.plumbingRuns} 管路</span>
                              </div>
                              <div className="demo-metric-cell highlight">
                                <small>🧭 {labels.fengshuiLabel}</small>
                                <strong>
                                  {metrics.fengshuiBeforeScore} → {metrics.fengshuiAfterScore} 分
                                </strong>
                                <span>明财位已标出 · 3D 实时化解</span>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Deterministic Audit Strip */}
                        <div className="demo-turn-audit">{auditText}</div>

                        {/* Turn 5 Inline Factory RFQ Shortcut Strip */}
                        {step.stepNumber === 5 && (
                          <div className="demo-handover-links" data-testid="demo-turn5-rfq-links" style={{ marginTop: 6 }}>
                            <a
                              href={DEMO_BILATERAL_LINKS.factoryPortal}
                              className="demo-handover-chip primary-chip"
                              data-testid="demo-turn5-factory-portal"
                            >
                              🏭 {labels.factoryPortal}
                            </a>
                            {designId && (
                              <a
                                href={`/d/${designId}`}
                                target="_blank"
                                rel="noreferrer"
                                className="demo-handover-chip"
                              >
                                📐 {labels.sixSheetPack}
                              </a>
                            )}
                          </div>
                        )}

                        {/* Turn 6 Finale: MiniMax-H3 Render Studio CTA + Strong Conversion Card + Bilateral Links */}
                        {step.stepNumber === 6 && (
                          <div className="demo-handover-card" data-testid="demo-turn6-handover-card">
                            {onOpenRenderStudio && (
                              <div className="demo-h3-dock-card" data-testid="demo-turn6-h3-card">
                                <div className="demo-h3-dock-card-meta">
                                  <strong>🎬 {labels.h3CardTitle}</strong>
                                  <span>{labels.h3CardSub}</span>
                                </div>
                                <button
                                  type="button"
                                  className="demo-h3-dock-cta"
                                  data-testid="demo-dock-open-render-studio"
                                  onClick={onOpenRenderStudio}
                                >
                                  {labels.openRenderStudio}
                                </button>
                              </div>
                            )}

                            <div className="demo-complete-cta-card" data-testid="demo-complete-conversion-card">
                              <span className="demo-complete-badge">✦ {completeCopy.badge}</span>
                              <h4 className="demo-complete-headline">{completeCopy.headline}</h4>
                              <p className="demo-complete-sub">{completeCopy.subtitle}</p>
                              <div className="demo-complete-actions">
                                {isAuthenticated ? (
                                  <a
                                    href={DEMO_BILATERAL_LINKS.createHome}
                                    className="demo-complete-primary-btn"
                                    data-testid="demo-complete-primary-cta"
                                  >
                                    <span>🏠 {completeCopy.authedPrimary}</span>
                                    <span aria-hidden="true">→</span>
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    className="demo-complete-primary-btn"
                                    data-testid="demo-complete-primary-cta"
                                    onClick={() => (onOpenZhihuLogin ? onOpenZhihuLogin() : onTakeOverRealAi())}
                                  >
                                    <span className="zhihu-icon inverted" aria-hidden="true">知</span>
                                    <span>{completeCopy.guestPrimary}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="demo-complete-replay-btn"
                                  data-testid="demo-complete-replay-btn"
                                  onClick={() => {
                                    handleResetBare();
                                    if (!playing) handleTogglePlay();
                                  }}
                                >
                                  <span>↺ {completeCopy.replayBtn}</span>
                                </button>
                              </div>
                            </div>

                            <div className="demo-handover-links">
                              <a
                                href={DEMO_BILATERAL_LINKS.factoryPortal}
                                className="demo-handover-chip primary-chip"
                                data-testid="demo-factory-portal"
                              >
                                🏭 {labels.factoryPortal}
                              </a>
                              {designId && (
                                <a
                                  href={`/d/${designId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="demo-handover-chip"
                                  data-testid="demo-six-sheet-link"
                                >
                                  📐 {labels.sixSheetPack}
                                </a>
                              )}
                              <a
                                href={DEMO_BILATERAL_LINKS.createHome}
                                className="demo-handover-chip"
                                data-testid="demo-create-home"
                              >
                                🏠 {t("demoCreateMyHome")}
                              </a>
                              <a
                                href={HACKATHON_S3_PLAZA_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="demo-handover-chip"
                                data-testid="demo-hackathon-s3-plaza-pill"
                              >
                                ★ {labels.plazaPill}
                              </a>
                            </div>

                            <div className="demo-handover-ctas">
                              <button
                                type="button"
                                disabled={launchingRealAi}
                                className="demo-takeover-hero-btn"
                                data-testid="demo-takeover-real-ai"
                                onClick={onTakeOverRealAi}
                              >
                                ✨ {launchingRealAi ? takeoverFull.busy : takeoverFull.idle}
                              </button>
                              {onEnterFirstPersonWalk && (
                                <button
                                  type="button"
                                  className="demo-exit-free-btn"
                                  data-testid="demo-enter-walk"
                                  onClick={onEnterFirstPersonWalk}
                                >
                                  🚶 {labels.enterWalk}
                                </button>
                              )}
                              <button
                                type="button"
                                className="demo-exit-free-btn"
                                data-testid="demo-finish"
                                onClick={onExit}
                              >
                                {labels.exitFree3d}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Phase 1 Realistic Demo Composer Input Box — fixed-height stable DOM across all phases (0px jump/flicker) */}
      <div
        className={`demo-composer is-${composerState}`}
        data-testid="demo-composer"
        data-composer-state={composerState}
      >
        <div className="demo-composer-tag" data-testid="demo-composer-tag">
          <span
            className={`demo-composer-tag-dot${composerState === "typing" || composerState === "sending" || composerState === "busy" ? " is-active" : ""}`}
            aria-hidden="true"
          />
          <span className="demo-composer-tag-text">{composerTagText}</span>
        </div>
        <div className="demo-composer-row">
          <div
            ref={composerInputRef}
            className={`demo-composer-input${effectivePhase === "typing" ? " is-typing" : ""}`}
            data-testid="demo-composer-input"
            aria-readonly="true"
          >
            {effectivePhase === "typing" ? (
              <>
                <span className="demo-composer-typed" data-testid="demo-composer-typed">{composerText}</span>
                <span className="demo-typing-caret" aria-hidden="true" />
              </>
            ) : (
              <span className="demo-composer-placeholder" data-testid="demo-composer-placeholder">
                {isAnimating
                  ? pacing.composerWorking
                  : isLast
                    ? pacing.composerFinished
                    : pacing.composerPlaceholder}
              </span>
            )}
          </div>
          <button
            type="button"
            className={`demo-composer-send${effectiveIsSendingFlash ? " is-flashing" : ""}${composerState === "ready" ? " is-ready" : ""}`}
            data-testid="demo-composer-send"
            disabled={isAnimating && effectivePhase !== "typing"}
            aria-label={pacing.composerSend}
            onClick={() => {
              if (effectivePhase === "typing") {
                finishCurrentTurnNow();
              } else if (!isAnimating) {
                if (isLast) callbacksRef.current.onTakeOverRealAi();
                else handleSequentialAdvance();
              }
            }}
          >
            <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>

      {/* Sticky Footer: Prev / Auto-Play / Next (or Skip) + Always-Visible Take Over Real AI CTA */}
      <div className="demo-dock-foot">
        <div className="demo-dock-nav-row">
          <button
            type="button"
            className="demo-btn ghost"
            disabled={isBare}
            data-testid="demo-prev"
            onClick={handlePrev}
          >
            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <span>{t("demoPrev")}</span>
          </button>

          <button
            type="button"
            className={`demo-btn play${playing ? " active" : ""}`}
            aria-pressed={playing}
            data-testid="demo-play"
            onClick={handleTogglePlay}
          >
            {playing ? (
              <svg width={11} height={11} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="5" y="4" width="5" height="16" rx="1.2" />
                <rect x="14" y="4" width="5" height="16" rx="1.2" />
              </svg>
            ) : (
              <svg width={11} height={11} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
              </svg>
            )}
            <span>{playing ? labels.pause : isLast ? labels.replay : labels.play}</span>
          </button>

          {!isLast || isAnimating ? (
            <button
              type="button"
              className="demo-btn primary"
              data-testid="demo-next"
              onClick={handleSequentialAdvance}
            >
              <span>{isAnimating ? pacing.skipAnim : t("demoNext")}</span>
              <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className="demo-btn ghost"
              data-testid="demo-next-reset"
              onClick={handleResetBare}
            >
              <span>↺ {labels.resetBare}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={launchingRealAi}
          className="demo-takeover-bar-btn"
          data-testid="demo-takeover-cta"
          onClick={onTakeOverRealAi}
        >
          <span>✨ {launchingRealAi ? takeoverShort.busy : takeoverShort.idle}</span>
        </button>
      </div>

      {/* Mobile (<= 768px) Row 3: Deduplicated Compact Action Bar (~38px, 1 row) */}
      <div className="demo-mobile-peek-actions">
        <button
          type="button"
          className="demo-mobile-icon-btn"
          disabled={isBare}
          data-testid="demo-mobile-prev"
          aria-label={t("demoPrev")}
          title={t("demoPrev")}
          onClick={handlePrev}
        >
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>

        <button
          type="button"
          className={`demo-mobile-primary-btn${playing ? " is-playing" : ""}`}
          data-testid="demo-mobile-primary"
          onClick={handleMobilePrimaryClick}
        >
          <span>{mobilePrimaryLabel}</span>
        </button>

        <button
          type="button"
          className={`demo-mobile-sec-btn${playing ? " is-active" : ""}`}
          aria-pressed={playing}
          data-testid="demo-mobile-auto"
          onClick={handleTogglePlay}
        >
          <span>{playing ? mobileCopy.pause : isLast ? mobileCopy.replay : mobileCopy.auto}</span>
        </button>

        <button
          type="button"
          disabled={launchingRealAi}
          className="demo-mobile-ai-btn"
          data-testid="demo-mobile-real-ai"
          onClick={onTakeOverRealAi}
        >
          <span>✨ {launchingRealAi ? mobileCopy.realAiBusy : mobileCopy.realAi}</span>
        </button>
      </div>
    </aside>
  );
}
