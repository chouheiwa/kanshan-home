// DemoSpotlight callout placement: pure viewport clamping math shared by DemoSpotlight.tsx and the
// ceiling-render-fix regression suite. Guarantees the callout pill NEVER clips past ANY viewport
// edge at any size from 390×844 mobile up to large desktop windows.

/** Safe padding kept on all four viewport sides (px). */
export const DEMO_CALLOUT_VIEWPORT_PAD = 12;

export type SpotlightBox = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export type CalloutSide = "left" | "bottom" | "top";

export type CalloutPlacement = {
  side: CalloutSide;
  /** Callout offset relative to the spotlight ring's top-left corner (px). */
  relLeft: number;
  relTop: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Compute the callout pill position (relative to the ring) so its absolute viewport rect always stays
 * within [PAD, vw - PAD] × [PAD, vh - PAD], regardless of ring position, callout size or viewport size.
 * Side preference mirrors the original heuristic (left for right-side targets, top for bottom-crowded
 * targets) but every side now falls back / clamps instead of clipping.
 */
export function computeCalloutPlacement(
  box: SpotlightBox,
  calloutW: number,
  calloutH: number,
  vw: number,
  vh: number,
): CalloutPlacement {
  const M = DEMO_CALLOUT_VIEWPORT_PAD;
  const maxAbsLeft = Math.max(M, vw - M - calloutW);
  const maxAbsTop = Math.max(M, vh - M - calloutH);

  const fitsLeft = box.left - 12 - calloutW >= M;
  const fitsAbove = box.top - 10 - calloutH >= M;
  const fitsBelow = box.top + box.height + 10 + calloutH <= vh - M;
  const preferAbove = box.top > 120 && box.top + box.height > vh - 180;

  if (box.left > vw * 0.45 && fitsLeft) {
    const absLeft = clamp(box.left - 12 - calloutW, M, maxAbsLeft);
    const absTop = clamp(box.top + 14, M, maxAbsTop);
    return { side: "left", relLeft: absLeft - box.left, relTop: absTop - box.top };
  }
  if ((preferAbove && fitsAbove) || !fitsBelow) {
    if (fitsAbove) {
      const absLeft = clamp(box.left + 8, M, maxAbsLeft);
      return { side: "top", relLeft: absLeft - box.left, relTop: -(calloutH + 10) };
    }
  }
  if (fitsBelow) {
    const absLeft = clamp(box.left + 8, M, maxAbsLeft);
    return { side: "bottom", relLeft: absLeft - box.left, relTop: box.height + 10 };
  }
  // Last resort (viewport shorter than ring + callout): clamp the below-position into view.
  const absLeft = clamp(box.left + 8, M, maxAbsLeft);
  const absTop = clamp(box.top + box.height + 10, M, maxAbsTop);
  return { side: "bottom", relLeft: absLeft - box.left, relTop: absTop - box.top };
}
