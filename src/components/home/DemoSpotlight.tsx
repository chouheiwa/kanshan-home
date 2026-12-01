"use client";

// Demo Mode: Real DOM-Anchored Animated Spotlight Ring & Floating Pointer Coachmark.
// Non-blocking (`pointer-events: none`), viewport-clamped (zero clipping on all 4 edges at any
// viewport size), smoothly tracks `[data-demo-target="..."]` via ResizeObserver + rAF across steps.
// The callout pill is measured off-screen, then placed with computeCalloutPlacement() so its rect
// always stays inside [12, vw-12] × [12, vh-12].
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  computeCalloutPlacement,
  type CalloutSide,
  type SpotlightBox,
} from "@/lib/home/demoSpotlightPlacement";
import type { DemoDomTarget } from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";

type Props = {
  active: boolean;
  targetKey: DemoDomTarget | null;
  callout: string;
  stepNumber: number;
  lang: Lang;
};

const PAD = 5;

function measureTarget(targetKey: DemoDomTarget): SpotlightBox | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // On compact mobile viewports (<= 860px), desktop right drawer is hidden; skip spotlight if target is not on screen
  const el = document.querySelector<HTMLElement>(`[data-demo-target="${targetKey}"]`);
  if (!el) return null;
  let rect = el.getBoundingClientRect();
  if ((rect.width < 24 || rect.height < 24) && el.firstElementChild instanceof HTMLElement) {
    rect = el.firstElementChild.getBoundingClientRect();
  }
  if (rect.width < 24 || rect.height < 24) return null;
  // Ignore targets clipped entirely outside viewport
  if (rect.right <= 4 || rect.left >= vw - 4 || rect.bottom <= 4 || rect.top >= vh - 4) return null;

  // Clamp spotlight frame cleanly inside viewport bounds so it never causes overflow or clips past edges
  const left = Math.max(4, Math.min(vw - 28, rect.left - PAD));
  const top = Math.max(4, Math.min(vh - 28, rect.top - PAD));
  const right = Math.min(vw - 4, rect.right + PAD);
  const bottom = Math.min(vh - 4, rect.bottom + PAD);
  const width = Math.max(24, right - left);
  const height = Math.max(24, bottom - top);

  return { top, left, width, height };
}

export function DemoSpotlight({ active, targetKey, callout, stepNumber }: Props) {
  const [box, setBox] = useState<SpotlightBox | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active || !targetKey) {
      setBox(null);
      return;
    }

    let rafId = 0;
    let ro: ResizeObserver | null = null;
    let observedEl: HTMLElement | null = null;

    const sync = () => {
      const el = document.querySelector<HTMLElement>(`[data-demo-target="${targetKey}"]`);
      if (el !== observedEl) {
        if (ro) ro.disconnect();
        observedEl = el;
        if (el && typeof ResizeObserver !== "undefined") {
          ro = new ResizeObserver(() => schedule());
          ro.observe(el);
        }
      }
      const next = measureTarget(targetKey);
      setBox((prev) => {
        if (!next && !prev) return prev;
        if (
          next &&
          prev &&
          Math.abs(next.top - prev.top) < 1 &&
          Math.abs(next.left - prev.left) < 1 &&
          Math.abs(next.width - prev.width) < 1 &&
          Math.abs(next.height - prev.height) < 1
        ) {
          return prev;
        }
        return next;
      });
    };

    const schedule = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(sync);
    };

    // Measure immediately + retry after drawer layout transitions settle
    sync();
    const t1 = setTimeout(schedule, 80);
    const t2 = setTimeout(schedule, 260);
    const t3 = setTimeout(schedule, 520);

    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true, capture: true });

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      if (ro) ro.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [active, targetKey, stepNumber]);

  // Measure the real callout pill (hidden off-screen) before positioning it.
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!box || !el) {
      setSize(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    setSize((prev) =>
      prev && Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h },
    );
  }, [box, callout, targetKey]);

  if (!active || !targetKey || !box) return null;

  const placement = size
    ? computeCalloutPlacement(box, size.w, size.h, window.innerWidth, window.innerHeight)
    : null;
  const side: CalloutSide = placement?.side ?? "bottom";
  const arrow = side === "left" ? "👉" : side === "top" ? "👇" : "👆";
  const calloutBody = (
    <>
      <span className="demo-spotlight-callout-dot" />
      <span className="demo-spotlight-callout-arrow">{arrow}</span>
      <span className="demo-spotlight-callout-text">{callout}</span>
    </>
  );

  return (
    <div
      className="demo-spotlight-layer"
      data-testid="demo-spotlight"
      data-target={targetKey}
      aria-hidden="true"
    >
      <div
        className={`demo-spotlight-ring side-${side}`}
        style={{
          top: `${box.top}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          ...(placement
            ? ({
                "--callout-left": `${placement.relLeft}px`,
                "--callout-top": `${placement.relTop}px`,
              } as CSSProperties)
            : {}),
        }}
      >
        {/* Hidden measurer: identical content/styles, measured in useLayoutEffect before positioning */}
        <div
          ref={measureRef}
          className="demo-spotlight-callout demo-spotlight-callout-measure"
          aria-hidden="true"
        >
          {calloutBody}
        </div>
        {size && (
          <div
            key={`${targetKey}-${stepNumber}`}
            className={`demo-spotlight-callout side-${side}`}
            data-testid="demo-spotlight-callout"
          >
            {calloutBody}
          </div>
        )}
      </div>
    </div>
  );
}
