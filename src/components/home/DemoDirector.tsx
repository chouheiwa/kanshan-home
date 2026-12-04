"use client";

// Demo Mode: 5-Turn User × AI Agent Conversational Build-from-Bare-Shell Dock.
// Pure-white (#FFFFFF) Modern Kujiale/Coohom floating chat dock on desktop right,
// compact bottom drawer on mobile (390px) — zero clipping, zero overlap with 3D controls.
import { useEffect, useRef, useState } from "react";
import {
  DEMO_BARE_SHELL_META,
  DEMO_BILATERAL_LINKS,
  DEMO_STEPS,
  demoTurnFromStepIndex,
  getDemoStep,
  interpolateDemoTemplate,
  type DemoTurnMetrics,
  type DemoTurnNumber,
} from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";
import { T } from "./i18n";
import { KanshanMascot } from "./KanshanMascot";

export type DemoRevealPhase = "user" | "tools" | "applied" | "replied";

const HONEST_BADGE_COPY: Record<Lang, string> = {
  en: "AI Conversational Walkthrough · Deterministic engine drives 3D live (take over real AI anytime)",
  "zh-Hans": "AI 对话演练模式 · 确定性引擎实时驱动 3D（随时可点「接管真 AI」自由提问）",
  "zh-Hant": "AI 對話演練模式 · 確定性引擎即時驅動 3D（隨時可點「接管真 AI」自由提問）",
  ja: "AI対話デモモード · 決定論エンジンが3Dをリアルタイム駆動（いつでも実AIへ切替可）",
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
    aiRole: "Kanshan AI Agent",
    sixSheetPack: "6-Sheet Pack ↗",
    plazaPill: "Zhihu S3 Plaza ↗",
    foshanLabel: "Foshan Direct",
    localLabel: "Local Benchmark",
    savingsLabel: "Est. Savings",
    mepLabel: "3D MEP X-Ray",
    fengshuiLabel: "Spatial Fengshui",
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
    aiRole: "看山 AI 智能体",
    sixSheetPack: "6 联施工图 ↗",
    plazaPill: "知乎黑客松 S3 广场 ↗",
    foshanLabel: "佛山源头直采",
    localLabel: "本地总包参考",
    savingsLabel: "确定性核定省下",
    mepLabel: "3D 水电透视",
    fengshuiLabel: "格局风水化解",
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
    aiRole: "看山 AI 智能體",
    sixSheetPack: "6 聯施工圖 ↗",
    plazaPill: "知乎黑客松 S3 廣場 ↗",
    foshanLabel: "佛山源頭直採",
    localLabel: "本地總包參考",
    savingsLabel: "確定性核定慳下",
    mepLabel: "3D 水電透視",
    fengshuiLabel: "格局風水化解",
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
    aiRole: "Kanshan AI",
    sixSheetPack: "6枚施工図 ↗",
    plazaPill: "Zhihu S3 広場 ↗",
    foshanLabel: "仏山工場直採",
    localLabel: "現地相場目安",
    savingsLabel: "推定節約額",
    mepLabel: "3D設備X-Ray",
    fengshuiLabel: "空間風水改善",
  },
};

const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://hackathon-s3.event.zhihu.com/?utm_source=kanshan_home&utm_medium=demo_turn5";

type Props = {
  lang: Lang;
  /** -1 = Stage 0 Bare Shell Empty Apartment; 0..4 = Dialogue Turn 1..5 */
  stepIndex: number;
  playing: boolean;
  /** Staged reveal phase for the newest active turn ("user" -> "tools" -> "applied" -> "replied") */
  revealPhase?: DemoRevealPhase;
  /** Real deterministic metrics computed from the live floorplan & design */
  metrics: DemoTurnMetrics | null;
  /** Honest Zhihu audit variables (live telemetry or honest offline self-check — never fake counts) */
  zhihuVars: { zhihuGateSummary: string; zhihuGateShort: string };
  designId?: string;
  withCopilot?: boolean;
  /** Ready-gating flag: wait until canvas is ready before auto-advancing */
  isStepReady?: boolean;
  liveStatusText?: string;
  /** Take over real AI Copilot preserving the full constructed home state */
  onTakeOverRealAi: () => void;
  /** Legacy / top shortcut to skip tour & launch real AI */
  onSkipToRealAi?: () => void;
  launchingRealAi?: boolean;
  onOpenBudgetDrawer?: () => void;
  onEnterFirstPersonWalk?: () => void;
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

/** Lightweight inline markdown renderer for **bold** and bullet lines in AI dialogue bubbles. */
function renderReplyLines(text: string) {
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  const renderBold = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={idx}>{part.slice(2, -2)}</strong>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
  };
  return (
    <div className="demo-chat-reply-lines">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("- ")) {
          return (
            <div key={i} className="demo-chat-reply-bullet">
              <span className="demo-chat-bullet-dot" aria-hidden="true">•</span>
              <span>{renderBold(trimmed.slice(2))}</span>
            </div>
          );
        }
        return (
          <p key={i} className="demo-chat-reply-p">
            {renderBold(trimmed)}
          </p>
        );
      })}
    </div>
  );
}

export function DemoDirector({
  lang,
  stepIndex,
  playing,
  revealPhase = "replied",
  metrics,
  zhihuVars,
  designId,
  withCopilot = false,
  isStepReady = true,
  liveStatusText,
  onTakeOverRealAi,
  onSkipToRealAi,
  launchingRealAi = false,
  onOpenBudgetDrawer,
  onEnterFirstPersonWalk,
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
  const takeoverShort = TAKEOVER_CTA_SHORT[lang];
  const takeoverFull = TAKEOVER_CTA_FULL[lang];
  const skipLabels = SKIP_TO_REAL_AI_LABEL[lang];
  const timelineRef = useRef<HTMLDivElement>(null);
  const [targetReady, setTargetReady] = useState(false);

  const liveText =
    liveStatusText && liveStatusText.trim().length > 0
      ? liveStatusText
      : activeStep
        ? activeStep.liveActionPill[lang]
        : DEMO_BARE_SHELL_META.summary[lang];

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

  // Auto-play timer: waits for ready-gating (targetReady) before advancing to the next turn
  const stepDurationMs = activeStep ? activeStep.durationMs : 2200;
  useEffect(() => {
    if (!playing || !targetReady) return;
    const timer = setTimeout(() => {
      if (isLast) {
        onTogglePlay();
      } else {
        onNext();
      }
    }, stepDurationMs);
    return () => clearTimeout(timer);
  }, [playing, targetReady, stepIndex, isLast, stepDurationMs, onNext, onTogglePlay]);

  // Smoothly scroll chat timeline to the latest dialogue turn whenever turn or reveal phase advances
  useEffect(() => {
    const el = timelineRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [activeTurn, revealPhase]);

  // Keyboard shortcuts: ArrowRight / ArrowLeft, Space, Escape to exit
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onExit();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (!isLast) onNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (!isBare) onPrev();
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBare, isLast, onPrev, onNext, onTogglePlay, onExit]);

  const templateVars: Record<string, string | number> = {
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
  };

  const visibleTurns = activeTurn > 0 ? DEMO_STEPS.slice(0, activeTurn) : [];

  return (
    <aside
      className={`demo-director demo-chat-dock${withCopilot ? " with-copilot" : ""}${playing ? " is-playing" : ""}`}
      data-testid="demo-director"
      data-step={activeTurn}
      data-step-id={activeStep ? activeStep.id : DEMO_BARE_SHELL_META.id}
      data-step-ready={targetReady ? "true" : "false"}
      aria-label={t("demoModeLabel")}
    >
      {/* Top Honest Demo Badge + Quick Actions */}
      <div className="demo-dock-top">
        <div className="demo-honest-badge" data-testid="demo-honest-badge" role="status">
          <KanshanMascot variant="avatar" mood={playing ? "working" : "wave"} size={24} className="demo-mascot-badge-icon" />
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
              onClick={onResetBare}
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

        {/* Clickable Bare Shell (0) + 5-Turn Stepper Bar */}
        <div className="demo-turn-stepper" role="tablist" aria-label={t("demoStepJump")}>
          <button
            type="button"
            role="tab"
            aria-selected={isBare}
            className={`demo-turn-pill${isBare ? " active" : " done"}`}
            data-testid="demo-step-dot-0"
            onClick={() => onJump(-1)}
          >
            {labels.bareTab}
          </button>
          {DEMO_STEPS.map((s, idx) => {
            const done = activeTurn > s.stepNumber;
            const active = activeTurn === s.stepNumber;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`demo-turn-pill${done ? " done" : ""}${active ? " active" : ""}`}
                title={`${s.stepNumber}/${total} · ${s.title[lang]}`}
                aria-label={`${s.stepNumber}/${total} ${s.title[lang]}`}
                data-testid={`demo-step-dot-${s.stepNumber}`}
                onClick={() => onJump(idx)}
              >
                {s.turnLabel[lang]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live 3D State Delta Strip */}
      <div className="demo-live-pill demo-dock-status" data-testid="demo-live-status" role="status" aria-live="polite">
        <span className="demo-live-dot" aria-hidden="true" />
        <span className="demo-live-text">{liveText}</span>
      </div>

      {/* Scrollable Cumulative Homeowner × AI Agent Chat Timeline */}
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
                onClick={() => onJump(0)}
              >
                <span>▶ {DEMO_BARE_SHELL_META.startCta[lang]}</span>
              </button>
            </div>
          )}
        </div>

        {/* Cumulative Dialogue Turns (1..activeTurn) */}
        {visibleTurns.map((step) => {
          const isCurrentTurn = step.stepNumber === activeTurn;
          const phase: DemoRevealPhase = isCurrentTurn ? revealPhase : "replied";
          const showTools = phase !== "user";
          const toolsDone = phase === "applied" || phase === "replied";
          const showReply = phase === "replied";
          const replyText = interpolateDemoTemplate(step.aiReplyTemplate[lang], templateVars);
          const auditText = interpolateDemoTemplate(step.auditNote[lang], templateVars);

          return (
            <article
              key={step.id}
              className={`demo-chat-turn${isCurrentTurn ? " is-current" : ""}`}
              data-testid={`demo-turn-${step.stepNumber}`}
              data-turn-phase={phase}
            >
              {/* Turn Divider Badge */}
              <div className="demo-turn-divider">
                <span>{step.badge[lang]}</span>
                <em>{step.stageTransition[lang]}</em>
              </div>

              {/* (a) Homeowner Chat Bubble */}
              <div className="demo-bubble-user demo-step-enter" data-testid={`demo-turn-${step.stepNumber}-user`}>
                <div className="demo-bubble-meta">{labels.homeownerRole}</div>
                <p>{step.userPrompt[lang]}</p>
              </div>

              {/* (b) AI Tool Execution Pills */}
              {showTools && (
                <div
                  className="demo-tool-pills-wrap demo-step-enter"
                  data-testid={`demo-turn-${step.stepNumber}-tools`}
                  role="status"
                >
                  {step.toolCalls.map((tool) => (
                    <span
                      key={tool.id}
                      className={`demo-tool-pill ${toolsDone ? "done" : "running"}`}
                      data-tool-code={tool.code}
                      data-tool-state={toolsDone ? "done" : "running"}
                    >
                      <span className={toolsDone ? undefined : "s3-copilot-spin"} aria-hidden="true">
                        {toolsDone ? "✓" : "⟳"}
                      </span>
                      <code>{tool.code}</code>
                    </span>
                  ))}
                </div>
              )}

              {/* (c) AI Concise Reply Bubble + Live Deterministic Engine Cards */}
              {showReply && (
                <div className="demo-bubble-ai demo-step-enter" data-testid={`demo-turn-${step.stepNumber}-reply`}>
                  <div className="demo-bubble-meta ai">
                    <KanshanMascot variant="avatar" mood="idle" size={18} className="demo-mascot-inline-icon" />
                    <span>{labels.aiRole}</span>
                  </div>
                  {renderReplyLines(replyText)}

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

                  {/* Turn 5 Final Handover Card: Zhihu Audit + Foshan RFQ + Take Over Real AI */}
                  {step.stepNumber === 5 && (
                    <div className="demo-handover-card" data-testid="demo-turn5-handover-card">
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
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Sticky Footer: Prev / Auto-Play / Next + Always-Visible Take Over Real AI CTA */}
      <div className="demo-dock-foot">
        <div className="demo-dock-nav-row">
          <button
            type="button"
            className="demo-btn ghost"
            disabled={isBare}
            data-testid="demo-prev"
            onClick={onPrev}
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
            onClick={onTogglePlay}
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

          {!isLast ? (
            <button
              type="button"
              className="demo-btn primary"
              data-testid="demo-next"
              onClick={onNext}
            >
              <span>{t("demoNext")}</span>
              <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className="demo-btn ghost"
              data-testid="demo-next-reset"
              onClick={onResetBare}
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
    </aside>
  );
}
