// Stage 5 render-geometry guards: pure polygon math shared by CeilingWallMeshes.tsx (three.js extrusion)
// and the ceiling-render-fix regression suite. All constants are metric (metres).
import { offsetPolygonInward, polygonArea } from "../tiling/geometry";
import type { Pt } from "../types";
import type { RoomCeilingGeometry } from "./types";

/** Ceiling top faces stay 4 mm below the structural slab so they never sit coplanar with wall-top faces. */
export const CEILING_TOP_CLEARANCE_M = 0.004;
/** Outer ceiling polygons tuck 5 mm inside the room polygon (hidden inside the 120 mm wall box) so ceiling
 *  faces never overlap wall tops or inner wall surfaces along any wall crest. */
export const CEILING_WALL_INSET_M = 0.005;
/** Horizontal inset between double-eyelid outer & step tiers: their vertical faces are never coplanar. */
export const EYELID_STEP_INSET_M = 0.045;

export type CeilingSlabSpec = {
  key: "flat-drop" | "suspended-slab" | "eyelid-outer" | "eyelid-step" | "cove-ring";
  outer: Pt[];
  /** Inner hole (ring styles) or null for solid slabs. */
  hole: Pt[] | null;
  depthM: number;
  /** Extrusion base Y: geometry spans [y, y + depthM]; its top lands at slabH - CEILING_TOP_CLEARANCE_M. */
  y: number;
};

/** Inset a ceiling polygon from the wall faces; falls back to the raw polygon if the inset degenerates. */
function safeInset(poly: Pt[], insetM: number): Pt[] {
  if (poly.length < 3 || insetM <= 0) return poly;
  const candidate = offsetPolygonInward(poly, insetM);
  if (candidate.length >= 3 && polygonArea(candidate) > 0.01) return candidate;
  return poly;
}

/**
 * Deterministic per-room ceiling slab layout with zero coplanar faces:
 * - every top face sits CEILING_TOP_CLEARANCE_M below the slab height (no wall-crest Z-fighting),
 * - outer rings tuck CEILING_WALL_INSET_M inside the wall faces (hidden within the wall box),
 * - the double-eyelid step tier is EYELID_STEP_INSET_M narrower than the outer tier on both edges.
 */
export function computeCeilingSlabs(
  room: Pick<RoomCeilingGeometry, "config" | "polygon" | "innerPolygon" | "eyelidStepsMm">,
  slabH: number,
): CeilingSlabSpec[] {
  const { config, polygon, innerPolygon, eyelidStepsMm } = room;
  const out: CeilingSlabSpec[] = [];
  if (polygon.length < 3) return out;
  const topY = slabH - CEILING_TOP_CLEARANCE_M;
  const dropM = Math.max(0, config.dropMm / 1000);
  const outer = safeInset(polygon, CEILING_WALL_INSET_M);

  if (config.style === "flat") {
    if (dropM > 0.01) {
      out.push({ key: "flat-drop", outer, hole: null, depthM: dropM, y: topY - dropM });
    }
    return out;
  }

  if (config.style === "suspended") {
    const depth = Math.max(0.06, dropM);
    const target = innerPolygon.length >= 3 ? innerPolygon : outer;
    out.push({ key: "suspended-slab", outer: target, hole: null, depthM: depth, y: topY - depth });
    return out;
  }

  if (config.style === "double_eyelid" && innerPolygon.length >= 3) {
    const outerDrop = Math.max(0.05, (eyelidStepsMm?.[1] ?? config.dropMm) / 1000);
    const innerDrop = Math.max(0.03, (eyelidStepsMm?.[0] ?? Math.max(40, config.dropMm - 35)) / 1000);
    // Lower outer perimeter ring
    out.push({ key: "eyelid-outer", outer, hole: innerPolygon, depthM: outerDrop, y: topY - outerDrop });
    // Stepped upper lip: cleanly inset on BOTH edges so no vertical face is coplanar with the outer ring.
    out.push({
      key: "eyelid-step",
      outer: safeInset(polygon, EYELID_STEP_INSET_M),
      hole: safeInset(innerPolygon, EYELID_STEP_INSET_M),
      depthM: innerDrop,
      y: topY - 0.012 - innerDrop,
    });
    return out;
  }

  // Recessed cove perimeter ring
  if (innerPolygon.length >= 3) {
    const depth = Math.max(0.08, dropM);
    out.push({ key: "cove-ring", outer, hole: innerPolygon, depthM: depth, y: topY - depth });
  }
  return out;
}

export type CeilingVisibilityView = {
  /** 720° panorama / first-person interior mode. */
  eye: boolean;
  top: boolean;
  cutaway: boolean;
  /** Demo Mode Step 4 (hardfinish_pulse) explicitly inspects ceilings. */
  demoHardfinishPulse?: boolean;
};

/**
 * Kujiale / Coohom bird's-eye standard: opaque ceiling slabs only render in first-person / 720° panorama.
 * Outside panorama, ceilings render ONLY for the explicit Step 4 ceiling inspection — and then strictly as
 * an underside-only preview so an overhead camera never sees an opaque lid over the room interior.
 */
export function resolveCeilingVisibility(view: CeilingVisibilityView): { show: boolean; undersideOnly: boolean } {
  if (view.eye) return { show: true, undersideOnly: false };
  const preview = Boolean(view.demoHardfinishPulse) && !view.top && !view.cutaway;
  return { show: preview, undersideOnly: preview };
}
