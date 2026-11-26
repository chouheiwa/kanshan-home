"use client";

// Demo Mode: Real DOM-Anchored Animated Spotlight Ring & Floating Pointer Coachmark.
// Non-blocking (`pointer-events: none`), viewport-clamped (zero horizontal overflow),
// smoothly tracks `[data-demo-target="..."]` via ResizeObserver + rAF across step changes.
import { useEffect, useState } from "react";
import type { DemoDomTarget } from "@/lib/home/demoScript";
import type { Lang } from "@/lib/home/types";

type SpotlightRect = {
  top: number;
  left: number;
  width: number;
  height: number;
  calloutSide: "left" | "bottom" | "top";
};

type Props = {
  active: boolean;
  targetKey: DemoDomTarget | null;
  callout: string;
  stepNumber: number;
  lang: Lang;
};

const PAD = 5;

function measureTarget(targetKey: DemoDomTarget): SpotlightRect | null {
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

  // Pick optimal callout edge so it never overlaps DemoDirector or clips past viewport edges
  let calloutSide: "left" | "bottom" | "top" = "bottom";
  if (left > vw * 0.45 && left > 240) {
    calloutSide = "left";
  } else if (top > 120 && bottom > vh - 180) {
    calloutSide = "top";
  } else {
    calloutSide = "bottom";
  }

  return { top, left, width, height, calloutSide };
}

export function DemoSpotlight({ active, targetKey, callout, stepNumber }: Props) {
  const [box, setBox] = useState<SpotlightRect | null>(null);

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
          Math.abs(next.height - prev.height) < 1 &&
          next.calloutSide === prev.calloutSide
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

  if (!active || !targetKey || !box) return null;

  const arrow = box.calloutSide === "left" ? "👉" : box.calloutSide === "top" ? "👇" : "👆";

  return (
    <div
      className="demo-spotlight-layer"
      data-testid="demo-spotlight"
      data-target={targetKey}
      aria-hidden="true"
    >
      <div
        className={`demo-spotlight-ring side-${box.calloutSide}`}
        style={{
          top: `${box.top}px`,
          left: `${box.left}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
        }}
      >
        <div
          key={`${targetKey}-${stepNumber}`}
          className={`demo-spotlight-callout side-${box.calloutSide}`}
          data-testid="demo-spotlight-callout"
        >
          <span className="demo-spotlight-callout-dot" />
          <span className="demo-spotlight-callout-arrow">{arrow}</span>
          <span className="demo-spotlight-callout-text">{callout}</span>
        </div>
      </div>
    </div>
  );
}
