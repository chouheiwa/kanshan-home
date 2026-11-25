"use client";

// Demo Mode: Floating Demo Director Overlay — compact Coohom/Linear-grade step controller driving live Studio.
import { useEffect } from "react";
import { DEMO_BILATERAL_LINKS, DEMO_STEPS, getDemoStep } from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";
import { T } from "./i18n";

const FACTORY_CTA_LABEL: Record<Lang, string> = {
  en: "Foshan Factory Portal",
  "zh-Hans": "切换佛山工厂工作台视角",
  "zh-Hant": "切換佛山工廠工作台視角",
  ja: "仏山工場ポータルへ切替",
};

type Props = {
  lang: Lang;
  stepIndex: number;
  playing: boolean;
  withCopilot?: boolean;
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

  // Auto-play timer: cleanly advances through steps and stops on the final step
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (isLast) {
        onTogglePlay();
      } else {
        onNext();
      }
    }, step.durationMs);
    return () => clearTimeout(timer);
  }, [playing, stepIndex, isLast, step.durationMs, onNext, onTogglePlay]);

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
      aria-label={t("demoModeLabel")}
    >
      {/* Clickable 8-segment progress bar with subtle live countdown fill when playing */}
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

      {/* Top metadata row: step counter pill + stage badge + close */}
      <div className="demo-head">
        <div className="demo-head-left">
          <span className="demo-pill" data-testid="demo-step-indicator">
            <span className="demo-pill-dot" aria-hidden="true" />
            {t("demoModeLabel")} · {step.stepNumber} / {total}
          </span>
          <span className="demo-stage-chip">{step.badge[lang]}</span>
        </div>
        <button
          type="button"
          className="demo-exit-link"
          data-testid="demo-exit"
          onClick={onExit}
        >
          <span>{t("demoExit")}</span>
          <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
            <path d="M18 6L6 18" />
            <path d="M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Title & plain-language narration */}
      <div className="demo-copy">
        <h3 className="demo-title" data-testid="demo-step-title">{step.title[lang]}</h3>
        <p className="demo-narration">{step.narration[lang]}</p>
      </div>

      {/* Bottom bar: spotlight callout + Prev / Play-Pause / Next */}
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
            <span>{playing ? t("demoPause") : isLast ? t("demoReplay") : t("demoPlay")}</span>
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
                <span>{t("demoExit")}</span>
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
