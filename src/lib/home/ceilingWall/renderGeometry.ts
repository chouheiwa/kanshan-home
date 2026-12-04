// Stage 5 render-geometry guards: pure polygon math shared by CeilingWallMeshes.tsx (three.js extrusion)
// and the ceiling-render-fix regression suite. All constants are metric (metres).
import { ensureCCW, offsetPolygonInward, polygonArea, polygonBounds } from "../tiling/geometry";
import type { Pt } from "../types";
import type { AcSoffitGeometry, RoomCeilingGeometry } from "./types";

/** Ceiling top faces stay 4 mm below the structural slab so they never sit coplanar with wall-top faces. */
export const CEILING_TOP_CLEARANCE_M = 0.004;
/** Outer ceiling polygons tuck 5 mm inside the room polygon (hidden inside the 120 mm wall box) so ceiling
 *  faces never overlap wall tops or inner wall surfaces along any wall crest. */
export const CEILING_WALL_INSET_M = 0.005;
/** Horizontal inset between double-eyelid outer & step tiers: their vertical faces are never coplanar. */
export const EYELID_STEP_INSET_M = 0.045;

export type CeilingSlabSpec = {
  key: "flat-drop" | "suspended-slab" | "eyelid-outer" | "eyelid-step" | "cove-ring" | "ac-soffit";
  outer: Pt[];
  /** Inner hole (ring styles) or null for solid slabs. */
  hole: Pt[] | null;
  depthM: number;
  /** Extrusion base Y: geometry spans [y, y + depthM]; its top lands at slabH - CEILING_TOP_CLEARANCE_M. */
  y: number;
};

/** Build a clean CCW 4-point local perimeter AC soffit polygon tucked slightly clear of wall/ring faces. */
function buildAcSoffitPolygon(outer: Pt[], acSoffit?: AcSoffitGeometry | null): Pt[] | null {
  if (acSoffit && acSoffit.lengthM >= 0.4 && acSoffit.depthM >= 0.15) {
    const inset = CEILING_WALL_INSET_M + 0.008;
    const depth = Math.max(0.22, acSoffit.depthM - inset);
    const nx = acSoffit.inward.x;
    const nz = acSoffit.inward.z;
    const a0: Pt = { x: acSoffit.a.x + nx * inset, z: acSoffit.a.z + nz * inset };
    const b0: Pt = { x: acSoffit.b.x + nx * inset, z: acSoffit.b.z + nz * inset };
    const b1: Pt = { x: b0.x + nx * depth, z: b0.z + nz * depth };
    const a1: Pt = { x: a0.x + nx * depth, z: a0.z + nz * depth };
    const poly = ensureCCW([a0, b0, b1, a1]);
    return polygonArea(poly) > 0.05 ? poly : null;
  }

  // Deterministic fallback when computeCeilingSlabs is called directly with acSoffitMm >= 200 without precomputed acSoffit
  const ccw = ensureCCW(outer);
  if (ccw.length < 3) return null;
  const bounds = polygonBounds(ccw);
  const minSpan = Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
  if (minSpan < 0.8) return null;

  let bestIdx = 0;
  let bestLen = 0;
  for (let i = 0; i < ccw.length; i++) {
    const p0 = ccw[i];
    const p1 = ccw[(i + 1) % ccw.length];
    const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    if (len > bestLen) {
      bestLen = len;
      bestIdx = i;
    }
  }
  if (bestLen < 0.8) return null;
  const p0 = ccw[bestIdx];
  const p1 = ccw[(bestIdx + 1) % ccw.length];
  const ux = (p1.x - p0.x) / bestLen;
  const uz = (p1.z - p0.z) / bestLen;
  // Inward normal for CCW polygon in XZ plane (ensureCCW guarantees positive signed area in XZ -> inward is (-uz, ux))
  let nx = -uz;
  let nz = ux;
  const midX = (p0.x + p1.x) / 2;
  const midZ = (p0.z + p1.z) / 2;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  if ((cx - midX) * nx + (cz - midZ) * nz < 0) {
    nx = -nx;
    nz = -nz;
  }

  const spanLen = Math.min(bestLen - 0.16, Math.max(Math.min(bestLen - 0.16, 1.4), Math.min(3.2, bestLen * 0.68)));
  const startS = (bestLen - spanLen) / 2;
  const endS = startS + spanLen;
  const edgeGap = 0.008;
  const depth = Math.min(0.45, Math.max(0.24, minSpan * 0.24));

  const a0: Pt = { x: p0.x + ux * startS + nx * edgeGap, z: p0.z + uz * startS + nz * edgeGap };
  const b0: Pt = { x: p0.x + ux * endS + nx * edgeGap, z: p0.z + uz * endS + nz * edgeGap };
  const b1: Pt = { x: b0.x + nx * depth, z: b0.z + nz * depth };
  const a1: Pt = { x: a0.x + nx * depth, z: a0.z + nz * depth };
  const poly = ensureCCW([a0, b0, b1, a1]);
  return polygonArea(poly) > 0.05 ? poly : null;
}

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
  room: Pick<RoomCeilingGeometry, "config" | "polygon" | "innerPolygon" | "eyelidStepsMm"> & {
    acSoffit?: AcSoffitGeometry | null;
  },
  slabH: number,
): CeilingSlabSpec[] {
  const { config, polygon, innerPolygon, eyelidStepsMm, acSoffit } = room;
  const out: CeilingSlabSpec[] = [];
  if (polygon.length < 3) return out;
  const topY = slabH - CEILING_TOP_CLEARANCE_M;
  const dropM = Math.max(0, config.dropMm / 1000);
  const outer = safeInset(polygon, CEILING_WALL_INSET_M);

  const appendAcSoffit = () => {
    const effSoffitMm = Math.max(config.acSoffitMm ?? 0, acSoffit?.dropMm ?? 0);
    if (effSoffitMm < 200) return;
    const soffitPoly = buildAcSoffitPolygon(outer, acSoffit);
    if (!soffitPoly) return;
    const soffitDropM = effSoffitMm / 1000;
    out.push({
      key: "ac-soffit",
      outer: soffitPoly,
      hole: null,
      depthM: soffitDropM,
      y: topY - soffitDropM,
    });
  };

  if (config.style === "flat") {
    if (dropM > 0.01) {
      out.push({ key: "flat-drop", outer, hole: null, depthM: dropM, y: topY - dropM });
    }
    appendAcSoffit();
    return out;
  }

  if (config.style === "suspended") {
    const depth = Math.max(0.06, dropM);
    const target = innerPolygon.length >= 3 ? innerPolygon : outer;
    out.push({ key: "suspended-slab", outer: target, hole: null, depthM: depth, y: topY - depth });
    appendAcSoffit();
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
    appendAcSoffit();
    return out;
  }

  // Recessed cove perimeter ring
  if (innerPolygon.length >= 3) {
    const depth = Math.max(0.08, dropM);
    out.push({ key: "cove-ring", outer, hole: innerPolygon, depthM: depth, y: topY - depth });
  }
  appendAcSoffit();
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
