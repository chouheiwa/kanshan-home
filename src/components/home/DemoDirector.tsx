"use client";

// Demo Mode: Kujiale/Coohom-Grade Animated Interactive Guided Tour Director Overlay.
import { useEffect, useState } from "react";
import { DEMO_BILATERAL_LINKS, DEMO_STEPS, getDemoStep } from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";
import { T } from "./i18n";

const FACTORY_CTA_LABEL: Record<Lang, string> = {
  en: "Foshan Factory Portal /factory",
  "zh-Hans": "切换佛山工厂工作台 /factory",
  "zh-Hant": "切換佛山工廠工作台 /factory",
  ja: "仏山工場ポータル /factory",
};

const SKIP_TO_REAL_AI_LABEL: Record<Lang, { idle: string; busy: string }> = {
  en: { idle: "Skip Tour · Try Real AI", busy: "Cloning workspace…" },
  "zh-Hans": { idle: "跳过导览 · 直接用真实 AI 体验", busy: "正在启动真实 AI…" },
  "zh-Hant": { idle: "跳過導覽 · 直接用真實 AI 體驗", busy: "正在啟動真實 AI…" },
  ja: { idle: "ツアーをスキップ · 実AIを体験", busy: "実AIを起動中…" },
};

const STEP_COUNTER_LABEL: Record<Lang, (cur: number, total: number) => string> = {
  en: (c, t) => `Step ${c} / ${t} · Read-Only`,
  "zh-Hans": (c, t) => `第 ${c} / ${t} 步 · 只读演示`,
  "zh-Hant": (c, t) => `第 ${c} / ${t} 步 · 唯讀演示`,
  ja: (c, t) => `ステップ ${c} / ${t} · 閲覧専用`,
};

const AUTO_TOUR_LABEL: Record<Lang, { play: string; pause: string; replay: string; exit: string }> = {
  en: { play: "Auto-Tour", pause: "Pause", replay: "Replay Tour", exit: "Exit Tour" },
  "zh-Hans": { play: "自动导览", pause: "暂停", replay: "重播导览", exit: "退出引导" },
  "zh-Hant": { play: "自動導覽", pause: "暫停", replay: "重播導覽", exit: "退出引導" },
  ja: { play: "自動ツアー", pause: "一時停止", replay: "最初から再生", exit: "ガイド終了" },
};

type Props = {
  lang: Lang;
  stepIndex: number;
  playing: boolean;
  withCopilot?: boolean;
  /** Ready-gating flag: wait until canvas/panel for the current step is mounted before advancing auto-tour */
  isStepReady?: boolean;
  /** Optional dynamic live-animation status line (e.g. current style delta, sun clock, active circuit). */
  liveStatusText?: string;
  /** Shortcut to skip guided tour and clone an editable workspace with real AI immediately */
  onSkipToRealAi?: () => void;
  launchingRealAi?: boolean;
  onPrev: () => void;
  onNext: () => void;
  onJump: (index: number) => void;
  onTogglePlay: () => void;
  onExit: () => void;
};

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function DemoDirector({
  lang,
  stepIndex,
  playing,
  withCopilot = false,
  isStepReady = true,
  liveStatusText,
  onSkipToRealAi,
  launchingRealAi = false,
  onPrev,
  onNext,
  onJump,
  onTogglePlay,
  onExit,
}: Props) {
  const step = getDemoStep(stepIndex);
  const total = DEMO_STEPS.length;
  const isFirst = stepIndex <= 0;
  const isLast = stepIndex >= total - 1;
  const t = (k: keyof typeof T) => T[k][lang];
  const labels = AUTO_TOUR_LABEL[lang];
  const skipLabels = SKIP_TO_REAL_AI_LABEL[lang];
  const liveText = liveStatusText && liveStatusText.trim().length > 0 ? liveStatusText : step.liveActionPill[lang];
  const [targetReady, setTargetReady] = useState(false);

  // Ready-gating: verify the canvas/panel target for this step has mounted before starting auto-advance countdown
  useEffect(() => {
    if (!isStepReady) {
      setTargetReady(false);
      return;
    }
    const domTarget = step.action.domTarget;
    if (!domTarget || typeof document === "undefined") {
      setTargetReady(true);
      return;
    }
    const isTargetMounted = () => {
      const el = document.querySelector(`[data-demo-target="${domTarget}"]`);
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    if (isTargetMounted()) {
      setTargetReady(true);
      return;
    }
    setTargetReady(false);
    let cancelled = false;
    const interval = window.setInterval(() => {
      if (cancelled) return;
      if (isTargetMounted()) {
        setTargetReady(true);
        window.clearInterval(interval);
      }
    }, 80);
    // Safety fallback so mobile/collapsed viewports never stall indefinitely
    const fallback = window.setTimeout(() => {
      if (cancelled) return;
      setTargetReady(true);
      window.clearInterval(interval);
    }, 2200);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(fallback);
    };
  }, [isStepReady, step.id, step.action.domTarget]);

  // Auto-play timer: waits for ready-gating (targetReady) before counting down step duration
  useEffect(() => {
    if (!playing || !targetReady) return;
    const timer = setTimeout(() => {
      if (isLast) {
        onTogglePlay();
      } else {
        onNext();
      }
    }, step.durationMs);
    return () => clearTimeout(timer);
  }, [playing, targetReady, stepIndex, isLast, step.durationMs, onNext, onTogglePlay]);

  // Keyboard shortcuts: ArrowRight / ArrowLeft, Space (ignored while typing), Escape to exit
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
        if (!isFirst) onPrev();
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFirst, isLast, onPrev, onNext, onTogglePlay, onExit]);

  return (
    <aside
      className={`demo-director${withCopilot ? " with-copilot" : ""}${playing ? " is-playing" : ""}`}
      data-testid="demo-director"
      data-step={step.stepNumber}
      data-step-id={step.id}
      data-step-ready={targetReady ? "true" : "false"}
      aria-label={t("demoModeLabel")}
    >
      {/* Clickable 8-segment animated progress bar */}
      <div className="demo-progress" role="tablist" aria-label={t("demoStepJump")}>
        {DEMO_STEPS.map((s, idx) => {
          const done = idx < stepIndex;
          const active = idx === stepIndex;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`demo-seg${done ? " done" : ""}${active ? " active" : ""}`}
              title={`${s.stepNumber}/${total} · ${s.title[lang]}`}
              aria-label={`${s.stepNumber}/${total} ${s.title[lang]}`}
              data-testid={`demo-step-dot-${s.stepNumber}`}
              onClick={() => onJump(idx)}
            >
              <span className="demo-seg-track">
                {active && playing ? (
                  <span
                    key={`${step.id}-play`}
                    className="demo-seg-fill animating"
                    style={{ animationDuration: `${step.durationMs}ms` }}
                  />
                ) : (
                  <span className="demo-seg-fill" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Top metadata row: step counter pill + feature badge + skip-to-AI + exit */}
      <div className="demo-head" style={{ flexWrap: "wrap", gap: "6px" }}>
        <div className="demo-head-left">
          <span className="demo-pill" data-testid="demo-step-indicator">
            <span className="demo-pill-dot" aria-hidden="true" />
            {STEP_COUNTER_LABEL[lang](step.stepNumber, total)}
          </span>
          <span className="demo-stage-chip">{step.badge[lang]}</span>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {onSkipToRealAi && (
            <button
              type="button"
              disabled={launchingRealAi}
              data-testid="demo-skip-real-ai"
              onClick={onSkipToRealAi}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "3px 9px",
                borderRadius: "999px",
                border: "1px solid #BFDBFE",
                background: "#EFF6FF",
                color: "#1D4ED8",
                fontSize: "11px",
                fontWeight: 700,
                cursor: launchingRealAi ? "wait" : "pointer",
                whiteSpace: "nowrap",
                maxWidth: "100%",
              }}
            >
              <span aria-hidden="true">⚡</span>
              <span>{launchingRealAi ? skipLabels.busy : skipLabels.idle}</span>
            </button>
          )}
          <button
            type="button"
            className="demo-exit-link"
            data-testid="demo-exit"
            onClick={onExit}
          >
            <span>{labels.exit}</span>
            <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18" />
              <path d="M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Animated step content block: crisp feature title + 1-sentence value + Live Action Pill */}
      <div key={step.id} className="demo-copy demo-step-enter">
        <h3 className="demo-title" data-testid="demo-step-title">{step.title[lang]}</h3>
        <p className="demo-narration">{step.narration[lang]}</p>
        <div className="demo-live-pill" data-testid="demo-live-status" role="status" aria-live="polite">
          <span className="demo-live-dot" aria-hidden="true" />
          <span className="demo-live-text">🎬 {liveText}</span>
        </div>
      </div>

      {/* Bottom controls bar: Prev / Auto-Tour / Next (or Step 8 bilateral CTAs) */}
      <div className={`demo-foot${isLast ? " is-final" : ""}`}>
        <span className="demo-spotlight-hint">{step.spotlightHint[lang]}</span>
        <div className="demo-controls">
          <button
            type="button"
            className="demo-btn ghost"
            disabled={isFirst}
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
              <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="5" y="4" width="5" height="16" rx="1.2" />
                <rect x="14" y="4" width="5" height="16" rx="1.2" />
              </svg>
            ) : (
              <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
              </svg>
            )}
            <span>{playing ? labels.pause : isLast ? labels.replay : labels.play}</span>
          </button>

          {isLast ? (
            <>
              <a
                className="demo-btn create-home"
                href={DEMO_BILATERAL_LINKS.createHome}
                data-testid="demo-create-home"
              >
                <span>{t("demoCreateMyHome")}</span>
              </a>
              <a
                className="demo-btn factory-portal"
                href={DEMO_BILATERAL_LINKS.factoryPortal}
                data-testid="demo-factory-portal"
              >
                <span>{FACTORY_CTA_LABEL[lang]}</span>
              </a>
              <button
                type="button"
                className="demo-btn primary"
                data-testid="demo-finish"
                onClick={onExit}
              >
                <span>{labels.exit}</span>
              </button>
            </>
          ) : (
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
          )}
        </div>
      </div>
    </aside>
  );
}
