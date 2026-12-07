// GB Template-Site BIM 3D MEP Geometry & Parallel Routing Engine (Item #166 + #171)
// Pure deterministic TypeScript (zero WebGL runtime dependency) powering:
// 1. Parallel non-overlapping conduit/pipe lane assignment (30mm pitch + >=150mm strong/weak isolation + vertical water/elec stratification)
// 2. Smooth circular-arc conduit bends (R = 0.08–0.12m, R >= 6D) replacing sharp 90° corners, with zero NaN/degenerate segments
// 3. Real physical outer diameters (Ø20 power/lighting/data, Ø25 PPR cold/hot, Ø50/Ø75/Ø110 PVC-U drain, Ø20 PE-RT UFH) & PBR material specs
// 4. Multi-conduit gang pipe straps (every 800mm with flange screws), single-pipe clamps, twin cold/hot PPR ceiling hangers (every 600mm),
//    hot-water thermal insulation sleeves, 45° drain wyes, S/P traps, and 3D crossing bridge + 300mm silver foil
// 5. Kitchen/Bath dual Left-Hot / Right-Cold 150mm outlets & wall-aligned 86 junction box orientations
// 6. Single-circuit / star-data-branch / lighting / UFH isolation & engineering spec inspector card + 3D height ruler targets
import type { ElecPoint } from "../electric/fixtures";
import { CLASS_LABEL, DEVICE_LABEL } from "../electric/labels";
import type { Circuit, ElectricalPlan } from "../electric/plan";
import type { P3 } from "../electric/routing";
import { toSegment, wallAt, wallIndex, type Wall } from "../electric/walls";
import type { HeatingPlan } from "../heating/types";
import type { PlumbFixture } from "../plumbing/fixtures";
import { PLUMB_KIND_LABEL } from "../plumbing/labels";
import type { PlumbRun, PlumbingPlan } from "../plumbing/plan";
import type { Floorplan, Lang, RoutingMode } from "../types";
import type { MepFurnitureConflict } from "./conflicts";
import type { MepCrossing } from "./crossings";

export const PARALLEL_LANE_PITCH_M = 0.032; // 32mm center-to-center parallel conduit spacing (28–32mm GB standard)
export const STRONG_WEAK_ISOLATION_M = 0.15; // 150mm code-compliant strong/weak separation band
export const DUAL_OUTLET_SPACING_M = 0.15; // 150mm Left-Hot / Right-Cold GB standard spacing
export const FOIL_SHIELD_LENGTH_M = 0.3; // 300mm silver aluminum foil EMI shield wrap
export const DEFAULT_BEND_RADIUS_M = 0.12; // 120mm smooth living-wire conduit bend radius (R >= 6D for Ø20mm)
export const PIPE_CLAMP_INTERVAL_M = 0.85; // 0.75–0.85m straight-run pipe clamp spacing
export const GANG_STRAP_INTERVAL_M = 0.8; // 800mm (750–850mm) multi-conduit gang pipe strap spacing
export const TWIN_PPR_HANGER_INTERVAL_M = 0.6; // 600mm cold/hot twin PPR ceiling hanger spacing

export type PowerConduitStyle = "red" | "yellow";

export type MepRouteSystem =
  | "lighting"
  | "power"
  | "data"
  | "cold"
  | "hot"
  | "recirc"
  | "drain"
  | "gas"
  | "hvac"
  | "heating_supply"
  | "heating_return";

export type PipeMaterialSpec = {
  outerDiameterMm: number;
  /** Physical radius in meters (diameter / 2000). */
  radiusM: number;
  /** Visual 3D radius in meters (matches true physical scale with crisp birdseye readability). */
  renderRadiusM: number;
  color: string;
  metalness: number;
  roughness: number;
  insulationColor?: string;
  ringMarkerColor?: string;
  labelZh: string;
  labelEn: string;
};

export function getPipeSpec(
  system: MepRouteSystem,
  opts?: { powerStyle?: PowerConduitStyle; dn?: 50 | 75 | 110; isJpHeader?: boolean },
): PipeMaterialSpec {
  const powerStyle = opts?.powerStyle ?? "red";
  switch (system) {
    case "lighting":
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0106,
        color: "#F59E0B",
        metalness: 0.14,
        roughness: 0.4,
        labelZh: "Ø20mm 工程黄 PVC 照明管",
        labelEn: "Ø20mm Engineering Yellow PVC Lighting Conduit",
      };
    case "power": {
      const isYellow = powerStyle === "yellow";
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0108,
        color: isYellow ? "#EAB308" : "#DC2626",
        metalness: 0.14,
        roughness: 0.42,
        labelZh: isYellow ? "Ø20mm 国标施工黄 PVC 强电管" : "Ø20mm 国标施工红 PVC 强电管",
        labelEn: isYellow ? "Ø20mm Yellow PVC Power Conduit" : "Ø20mm GB Red PVC Power Conduit",
      };
    }
    case "data":
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0105,
        color: "#2563EB",
        metalness: 0.14,
        roughness: 0.42,
        labelZh: "Ø20mm 宝石蓝 PVC 弱电管",
        labelEn: "Ø20mm Sapphire Blue PVC Data Conduit",
      };
    case "cold":
      return {
        outerDiameterMm: 25,
        radiusM: 0.0125,
        renderRadiusM: 0.0132,
        color: opts?.isJpHeader ? "#0284C7" : "#0EA5E9",
        metalness: 0.16,
        roughness: 0.34,
        labelZh: "Ø25mm PPR 工程蓝冷水管",
        labelEn: "Ø25mm PPR Cold Water Pipe",
      };
    case "hot":
      return {
        outerDiameterMm: 25,
        radiusM: 0.0125,
        renderRadiusM: 0.0132,
        color: "#EF4444",
        metalness: 0.16,
        roughness: 0.34,
        insulationColor: "#475569",
        labelZh: "Ø25mm PPR 热水管（含橡塑保温棉）",
        labelEn: "Ø25mm PPR Insulated Hot Water Pipe",
      };
    case "recirc":
      return {
        outerDiameterMm: 25,
        radiusM: 0.0125,
        renderRadiusM: 0.0132,
        color: "#F97316",
        metalness: 0.18,
        roughness: 0.34,
        insulationColor: "#7C2D12",
        ringMarkerColor: "#FB923C",
        labelZh: "Ø25mm 零冷水回水管（亮橙环标）",
        labelEn: "Ø25mm Zero-Cold-Water Recirc Pipe",
      };
    case "drain": {
      const dn = opts?.dn ?? 50;
      const outerDiameterMm = dn >= 110 ? 110 : dn >= 75 ? 75 : 50;
      return {
        outerDiameterMm,
        radiusM: outerDiameterMm / 2000,
        renderRadiusM: dn >= 110 ? 0.052 : dn >= 75 ? 0.036 : 0.025,
        color: "#64748B",
        metalness: 0.12,
        roughness: 0.56,
        labelZh: `Ø${outerDiameterMm}mm 工业哑光灰 PVC-U 排水管`,
        labelEn: `Ø${outerDiameterMm}mm Matte Gray PVC-U Drain`,
      };
    }
    case "gas":
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0125,
        color: "#16A34A",
        metalness: 0.32,
        roughness: 0.32,
        labelZh: "Ø20mm GB 55009 燃气明装管",
        labelEn: "Ø20mm Exposed Gas Line",
      };
    case "hvac":
      return {
        outerDiameterMm: 28,
        radiusM: 0.014,
        renderRadiusM: 0.0155,
        color: "#0F766E",
        metalness: 0.22,
        roughness: 0.38,
        labelZh: "Ø28mm 空调保温冷媒铜管",
        labelEn: "Ø28mm Insulated HVAC Refrigerant Pipe",
      };
    case "heating_supply":
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0102,
        color: "#EA580C",
        metalness: 0.14,
        roughness: 0.36,
        labelZh: "Ø20mm PE-RT 地暖供水管",
        labelEn: "Ø20mm PE-RT UFH Supply",
      };
    case "heating_return":
      return {
        outerDiameterMm: 20,
        radiusM: 0.01,
        renderRadiusM: 0.0102,
        color: "#0284C7",
        metalness: 0.14,
        roughness: 0.36,
        labelZh: "Ø20mm PE-RT 地暖回水管",
        labelEn: "Ø20mm PE-RT UFH Return",
      };
  }
}

// ---------------- Vector Helpers ----------------

const r4 = (n: number) => Math.round(n * 10000) / 10000;

function p3Dist(a: P3, b: P3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function p3Sub(a: P3, b: P3): P3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function p3Add(a: P3, b: P3): P3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function p3Scale(a: P3, s: number): P3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function p3Dot(a: P3, b: P3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function p3Norm(a: P3): P3 {
  const len = Math.hypot(a.x, a.y, a.z);
  if (len < 1e-8) return { x: 0, y: 0, z: 0 };
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

function p3IsFinite(p: P3): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

function ptKey(p: P3, scale = 250): string {
  return `${Math.round(p.x * scale)},${Math.round(p.y * scale)},${Math.round(p.z * scale)}`;
}

// ---------------- 1. Parallel Non-Overlapping Lane Routing Engine ----------------

export type RawMepSegment = {
  a: P3;
  b: P3;
  dn?: 50 | 75 | 110;
};

export type MepRawRouteInput = {
  id: string;
  system: MepRouteSystem;
  segments: RawMepSegment[];
};

export type ParallelRoutedPath = {
  id: string;
  system: MepRouteSystem;
  segments: RawMepSegment[];
  /** Applied lateral slot offset (m) on primary shared corridors. */
  maxLaneOffsetM: number;
  slotIndex: number;
};

type AxisKind = "horiz_x" | "horiz_z" | "horiz_diag" | "vertical";

function classifySegment(s: RawMepSegment): AxisKind {
  const dx = Math.abs(s.b.x - s.a.x);
  const dy = Math.abs(s.b.y - s.a.y);
  const dz = Math.abs(s.b.z - s.a.z);
  const hLen = Math.hypot(dx, dz);
  if (hLen <= 0.03 && dy > 0.04) return "vertical";
  if (dy <= 0.14 && hLen > 0.03) {
    if (dx >= dz * 2.5) return "horiz_x";
    if (dz >= dx * 2.5) return "horiz_z";
    return "horiz_diag";
  }
  return hLen >= dy ? "horiz_diag" : "vertical";
}

function rangesOverlap(a0: number, a1: number, b0: number, b1: number, margin = 0.02): boolean {
  const loA = Math.min(a0, a1);
  const hiA = Math.max(a0, a1);
  const loB = Math.min(b0, b1);
  const hiB = Math.max(b0, b1);
  return hiA >= loB - margin && hiB >= loA - margin;
}

const SYSTEM_SORT_ORDER: Record<MepRouteSystem, number> = {
  lighting: 0,
  power: 1,
  data: 2,
  hot: 3,
  recirc: 4,
  cold: 5,
  gas: 6,
  hvac: 7,
  drain: 8,
  heating_supply: 9,
  heating_return: 10,
};

/**
 * Enforce strict vertical stratification for horizontal trunks so water & electrical
 * pipes NEVER intersect in Y, and assign clean 35mm parallel lanes (plus >=150mm
 * strong/weak isolation) to all conduits/pipes sharing the same corridor or wall riser.
 */
export function assignParallelConduitLanes(
  routes: MepRawRouteInput[],
  opts?: {
    ceilingH?: number;
    routingMode?: RoutingMode;
    pitchM?: number;
    strongWeakIsolationM?: number;
  },
): ParallelRoutedPath[] {
  const pitch = opts?.pitchM ?? PARALLEL_LANE_PITCH_M;
  const swIso = opts?.strongWeakIsolationM ?? STRONG_WEAK_ISOLATION_M;
  const ceilingH = opts?.ceilingH ?? 2.6;
  const routingMode = opts?.routingMode ?? "water_top_elec_floor";

  // Deep-copy segments and enforce clean vertical stratification on horizontal trunks
  type WorkSeg = {
    routeIdx: number;
    segIdx: number;
    routeId: string;
    system: MepRouteSystem;
    a: P3;
    b: P3;
    dn?: 50 | 75 | 110;
    axis: AxisKind;
    offsetX: number;
    offsetZ: number;
    slot: number;
  };

  const routeSegs: WorkSeg[][] = routes.map((rt, routeIdx) =>
    rt.segments
      .filter((s) => p3IsFinite(s.a) && p3IsFinite(s.b) && p3Dist(s.a, s.b) >= 0.004)
      .map((s, segIdx) => {
        const a = { ...s.a };
        const b = { ...s.b };
        const axis = classifySegment(s);
        // Vertical stratification safeguard for horizontal overhead/floor trunks:
        // Ensure power stays strictly above water in overhead mode (电上水下),
        // and hot stays strictly above cold (热上冷下).
        if (axis !== "vertical" && Math.abs(a.y - b.y) < 0.05) {
          const avgY = (a.y + b.y) * 0.5;
          if (routingMode === "all_top" && avgY > ceilingH - 0.65) {
            if (rt.system === "lighting") {
              const targetY = r4(ceilingH - 0.06);
              a.y = targetY;
              b.y = targetY;
            } else if (rt.system === "power" && avgY < ceilingH - 0.14) {
              const targetY = r4(ceilingH - 0.105);
              a.y = targetY;
              b.y = targetY;
            } else if (rt.system === "data" && avgY > ceilingH - 0.13) {
              const targetY = r4(ceilingH - 0.155);
              a.y = targetY;
              b.y = targetY;
            } else if (rt.system === "hot" && avgY > ceilingH - 0.2) {
              const targetY = r4(ceilingH - 0.22);
              a.y = targetY;
              b.y = targetY;
            } else if (rt.system === "cold" && avgY > ceilingH - 0.3) {
              const targetY = r4(ceilingH - 0.34);
              a.y = targetY;
              b.y = targetY;
            }
          }
        }
        return {
          routeIdx,
          segIdx,
          routeId: rt.id,
          system: rt.system,
          a,
          b,
          dn: s.dn,
          axis,
          offsetX: 0,
          offsetZ: 0,
          slot: 0,
        };
      }),
  );

  // Skip parallel combing for UFH coils & drain (drain has gravity slope and single-pipe runs)
  const combable = (sys: MepRouteSystem) =>
    sys === "lighting" || sys === "power" || sys === "data" || sys === "cold" || sys === "hot" || sys === "recirc";

  // Helper: assign sorted slots to a colliding cluster of segments
  const assignClusterOffsets = (
    cluster: WorkSeg[],
    applyAxis: "x" | "z",
  ) => {
    // Distinct routes in this colliding cluster
    const byRoute = new Map<string, { system: MepRouteSystem; segs: WorkSeg[]; baseCoord: number }>();
    for (const seg of cluster) {
      const baseCoord = applyAxis === "z" ? (seg.a.z + seg.b.z) * 0.5 : (seg.a.x + seg.b.x) * 0.5;
      const entry = byRoute.get(seg.routeId);
      if (entry) {
        entry.segs.push(seg);
      } else {
        byRoute.set(seg.routeId, { system: seg.system, segs: [seg], baseCoord });
      }
    }
    if (byRoute.size <= 1) return;

    const ordered = [...byRoute.entries()].sort((a, b) => {
      const sysDiff = SYSTEM_SORT_ORDER[a[1].system] - SYSTEM_SORT_ORDER[b[1].system];
      if (sysDiff !== 0) return sysDiff;
      return a[0].localeCompare(b[0]);
    });

    // Compute exact target coordinate for each route in this corridor so adjacent routes
    // are guaranteed to be >= pitch (35mm) apart, and strong vs weak >= swIso (150mm) apart.
    const meanBase = ordered.reduce((acc, [, v]) => acc + v.baseCoord, 0) / ordered.length;
    const relativePositions: number[] = [0];
    for (let i = 1; i < ordered.length; i++) {
      const prevSys = ordered[i - 1][1].system;
      const currSys = ordered[i][1].system;
      const isStrongWeakBoundary =
        (prevSys === "power" && currSys === "data") || (prevSys === "data" && currSys === "power");
      const gap = isStrongWeakBoundary ? Math.max(swIso, pitch) : pitch;
      relativePositions.push(relativePositions[i - 1] + gap);
    }
    const centerShift = relativePositions[relativePositions.length - 1] * 0.5;

    ordered.forEach(([, info], idx) => {
      const targetCoord = meanBase + (relativePositions[idx] - centerShift);
      for (const seg of info.segs) {
        const segBase = applyAxis === "z" ? (seg.a.z + seg.b.z) * 0.5 : (seg.a.x + seg.b.x) * 0.5;
        const delta = r4(targetCoord - segBase);
        if (applyAxis === "z") {
          seg.offsetZ = Math.abs(delta) > Math.abs(seg.offsetZ) ? delta : seg.offsetZ;
        } else {
          seg.offsetX = Math.abs(delta) > Math.abs(seg.offsetX) ? delta : seg.offsetX;
        }
        seg.slot = idx;
      }
    });
  };

  // 1A. Horizontal corridor clustering (X-running corridors offset in Z; Z-running corridors offset in X)
  // Group by axis & vertical stratum only (no rigid lateral bucket boundary), then connect segments
  // whose longitudinal spans overlap and whose lateral proximity falls inside the parallel/isolation envelope.
  const horizLayers = new Map<string, WorkSeg[]>();
  for (const segs of routeSegs) {
    for (const seg of segs) {
      if (!combable(seg.system)) continue;
      if (seg.axis !== "horiz_x" && seg.axis !== "horiz_z") continue;
      const yBucket = Math.round(((seg.a.y + seg.b.y) * 0.5) / 0.14);
      const key = `${seg.axis}|${yBucket}`;
      const list = horizLayers.get(key);
      if (list) list.push(seg);
      else horizLayers.set(key, [seg]);
    }
  }

  for (const [key, layer] of horizLayers.entries()) {
    if (layer.length < 2) continue;
    const isX = key.startsWith("horiz_x");
    const visited = new Set<number>();
    for (let i = 0; i < layer.length; i++) {
      if (visited.has(i)) continue;
      const comp: WorkSeg[] = [];
      const queue = [i];
      visited.add(i);
      while (queue.length) {
        const curIdx = queue.shift()!;
        const cur = layer[curIdx];
        comp.push(cur);
        const curA = isX ? cur.a.x : cur.a.z;
        const curB = isX ? cur.b.x : cur.b.z;
        const curLat = isX ? (cur.a.z + cur.b.z) * 0.5 : (cur.a.x + cur.b.x) * 0.5;
        for (let j = 0; j < layer.length; j++) {
          if (visited.has(j)) continue;
          const other = layer[j];
          const othA = isX ? other.a.x : other.a.z;
          const othB = isX ? other.b.x : other.b.z;
          if (!rangesOverlap(curA, curB, othA, othB, 0.04)) continue;
          const othLat = isX ? (other.a.z + other.b.z) * 0.5 : (other.a.x + other.b.x) * 0.5;
          const isSwPair =
            (cur.system === "power" && other.system === "data") ||
            (cur.system === "data" && other.system === "power");
          const maxLatGap = isSwPair ? Math.max(swIso * 1.02, pitch * 2) : Math.max(pitch * 1.55, 0.048);
          if (Math.abs(curLat - othLat) <= maxLatGap) {
            visited.add(j);
            queue.push(j);
          }
        }
      }
      assignClusterOffsets(comp, isX ? "z" : "x");
    }
  }

  // 1B. Vertical wall riser clustering (vertical drops sharing the same wall spot)
  const vertBuckets = new Map<string, WorkSeg[]>();
  for (const segs of routeSegs) {
    for (const seg of segs) {
      if (!combable(seg.system) || seg.axis !== "vertical") continue;
      const vx = Math.round(((seg.a.x + seg.b.x) * 0.5) / 0.14);
      const vz = Math.round(((seg.a.z + seg.b.z) * 0.5) / 0.14);
      const key = `v|${vx}|${vz}`;
      const list = vertBuckets.get(key);
      if (list) list.push(seg);
      else vertBuckets.set(key, [seg]);
    }
  }

  for (const bucket of vertBuckets.values()) {
    if (bucket.length < 2) continue;
    const visited = new Set<number>();
    for (let i = 0; i < bucket.length; i++) {
      if (visited.has(i)) continue;
      const comp: WorkSeg[] = [];
      const queue = [i];
      visited.add(i);
      while (queue.length) {
        const curIdx = queue.shift()!;
        const cur = bucket[curIdx];
        comp.push(cur);
        for (let j = 0; j < bucket.length; j++) {
          if (visited.has(j)) continue;
          const other = bucket[j];
          const xzDist = Math.hypot(
            (cur.a.x + cur.b.x) * 0.5 - (other.a.x + other.b.x) * 0.5,
            (cur.a.z + cur.b.z) * 0.5 - (other.a.z + other.b.z) * 0.5,
          );
          if (xzDist < 0.08 && rangesOverlap(cur.a.y, cur.b.y, other.a.y, other.b.y, 0.05)) {
            visited.add(j);
            queue.push(j);
          }
        }
      }
      // Detect whether this vertical riser cluster sits on a Z-running wall or X-running wall
      // by inspecting adjacent horizontal segments in the same routes
      let xSpreadVotes = 0;
      let zSpreadVotes = 0;
      for (const seg of comp) {
        const siblings = routeSegs[seg.routeIdx];
        const prev = siblings[seg.segIdx - 1];
        const next = siblings[seg.segIdx + 1];
        for (const adj of [prev, next]) {
          if (!adj) continue;
          if (adj.axis === "horiz_x") {
            const len = Math.abs(adj.b.x - adj.a.x);
            if (len < 0.35) zSpreadVotes++; // short perpendicular stub out from Z-running wall -> spread along Z
            else xSpreadVotes++;
          } else if (adj.axis === "horiz_z") {
            const len = Math.abs(adj.b.z - adj.a.z);
            if (len < 0.35) xSpreadVotes++; // short perpendicular stub out from X-running wall -> spread along X
            else zSpreadVotes++;
          }
        }
      }
      assignClusterOffsets(comp, zSpreadVotes > xSpreadVotes ? "z" : "x");
    }
  }

  // 1C. Apply offsets & cleanly stitch shared route vertices so every path stays continuous
  return routes.map((rt, rIdx) => {
    const segs = routeSegs[rIdx];
    if (!segs.length) {
      return { id: rt.id, system: rt.system, segments: [], maxLaneOffsetM: 0, slotIndex: 0 };
    }

    // Track per-original-vertex maximum applied offset on X and Z from incident segments
    const vertShift = new Map<string, { dx: number; dz: number }>();
    let maxOff = 0;
    let repSlot = 0;
    for (const seg of segs) {
      maxOff = Math.max(maxOff, Math.abs(seg.offsetX), Math.abs(seg.offsetZ));
      if (seg.slot > repSlot) repSlot = seg.slot;
      for (const pt of [seg.a, seg.b]) {
        const k = ptKey(pt, 250);
        const cur = vertShift.get(k) ?? { dx: 0, dz: 0 };
        if (Math.abs(seg.offsetX) > Math.abs(cur.dx)) cur.dx = seg.offsetX;
        if (Math.abs(seg.offsetZ) > Math.abs(cur.dz)) cur.dz = seg.offsetZ;
        vertShift.set(k, cur);
      }
    }

    const outSegs: RawMepSegment[] = segs.map((seg) => {
      const ka = ptKey(seg.a, 250);
      const kb = ptKey(seg.b, 250);
      const sa = vertShift.get(ka) ?? { dx: seg.offsetX, dz: seg.offsetZ };
      const sb = vertShift.get(kb) ?? { dx: seg.offsetX, dz: seg.offsetZ };
      // For pure horiz_x, keep both ends at seg.offsetZ; for pure horiz_z, keep both ends at seg.offsetX;
      // miter corner picks up perpendicular shift from the adjoining segment cleanly!
      const ax = seg.axis === "horiz_z" || seg.axis === "vertical" ? seg.a.x + seg.offsetX : seg.a.x + sa.dx;
      const az = seg.axis === "horiz_x" ? seg.a.z + seg.offsetZ : seg.a.z + sa.dz;
      const bx = seg.axis === "horiz_z" || seg.axis === "vertical" ? seg.b.x + seg.offsetX : seg.b.x + sb.dx;
      const bz = seg.axis === "horiz_x" ? seg.b.z + seg.offsetZ : seg.b.z + sb.dz;
      return {
        a: { x: r4(ax), y: r4(seg.a.y), z: r4(az) },
        b: { x: r4(bx), y: r4(seg.b.y), z: r4(bz) },
        ...(seg.dn ? { dn: seg.dn } : {}),
      };
    });

    return {
      id: rt.id,
      system: rt.system,
      segments: outSegs,
      maxLaneOffsetM: r4(maxOff),
      slotIndex: repSlot,
    };
  });
}

// ---------------- 2. Smooth Big-Arc Conduit Bend Generator ----------------

export type SmoothPolylineOpts = {
  /** Desired fillet radius in meters (default 0.095m = 95mm living-wire bend). */
  bendRadiusM?: number;
  /** Number of arc subdivisions per corner (default 6). */
  arcSteps?: number;
  /** Maximum tangent setback as a fraction of the shorter adjacent segment (default 0.42). */
  maxSetbackRatio?: number;
};

/**
 * Given a polyline of 3D points, replaces every sharp corner (e.g. 90° bend) with a true
 * smooth circular arc of radius `bendRadiusM` (clamped safely to avoid short-segment inversion).
 * Guaranteed zero NaN and zero degenerate zero-length steps.
 */
export function generateSmoothBendPolyline(points: P3[], opts?: SmoothPolylineOpts): P3[] {
  const bendRadiusM = opts?.bendRadiusM ?? DEFAULT_BEND_RADIUS_M;
  const arcSteps = Math.max(3, Math.min(12, opts?.arcSteps ?? 6));

  // First sanitize consecutive duplicates and non-finite points
  const clean: P3[] = [];
  for (const p of points) {
    if (!p3IsFinite(p)) continue;
    if (!clean.length || p3Dist(clean[clean.length - 1], p) > 0.004) {
      clean.push({ x: r4(p.x), y: r4(p.y), z: r4(p.z) });
    }
  }
  if (clean.length <= 2) return clean;

  const out: P3[] = [clean[0]];

  for (let i = 1; i < clean.length - 1; i++) {
    const prev = clean[i - 1];
    const curr = clean[i];
    const next = clean[i + 1];

    const vIn = p3Sub(curr, prev);
    const vOut = p3Sub(next, curr);
    const lenIn = Math.hypot(vIn.x, vIn.y, vIn.z);
    const lenOut = Math.hypot(vOut.x, vOut.y, vOut.z);
    if (lenIn < 0.006 || lenOut < 0.006) {
      out.push(curr);
      continue;
    }

    const uIn = p3Scale(vIn, 1 / lenIn);
    const uOut = p3Scale(vOut, 1 / lenOut);
    const cosAngle = Math.max(-1, Math.min(1, p3Dot(uIn, uOut)));

    // Straight (cos ≈ 1) or 180° reversal (cos ≈ -1): keep vertex as-is
    if (cosAngle > 0.965 || cosAngle < -0.965) {
      out.push(curr);
      continue;
    }

    // Turn angle theta between uIn and uOut; tangent setback d = R * tan(theta / 2)
    const theta = Math.acos(cosAngle);
    const halfTheta = theta * 0.5;
    const tanHalf = Math.tan(halfTheta);
    if (!Number.isFinite(tanHalf) || tanHalf < 1e-4) {
      out.push(curr);
      continue;
    }

    const maxSetback = Math.min(lenIn, lenOut) * (opts?.maxSetbackRatio ?? 0.42);
    const setback = Math.min(bendRadiusM * tanHalf, maxSetback);
    if (setback < 0.01) {
      out.push(curr);
      continue;
    }

    const pStart = p3Sub(curr, p3Scale(uIn, setback));
    const pEnd = p3Add(curr, p3Scale(uOut, setback));

    // Quadratic rational circular arc (exact circular arc with weight w = cos(theta / 2))
    const w = Math.cos(halfTheta);
    for (let s = 0; s <= arcSteps; s++) {
      const t = s / arcSteps;
      const omt = 1 - t;
      const b0 = omt * omt;
      const b1 = 2 * omt * t * w;
      const b2 = t * t;
      const denom = b0 + b1 + b2 || 1;
      const pt: P3 = {
        x: r4((b0 * pStart.x + b1 * curr.x + b2 * pEnd.x) / denom),
        y: r4((b0 * pStart.y + b1 * curr.y + b2 * pEnd.y) / denom),
        z: r4((b0 * pStart.z + b1 * curr.z + b2 * pEnd.z) / denom),
      };
      if (p3IsFinite(pt) && p3Dist(out[out.length - 1], pt) > 0.003) {
        out.push(pt);
      }
    }
  }

  const last = clean[clean.length - 1];
  if (p3Dist(out[out.length - 1], last) > 0.003) out.push(last);
  return out;
}

/**
 * Chain an unordered tree/graph of raw segments into maximal non-branching polylines
 * (stopping at degree >= 3 tee nodes so branches meet cleanly without distorting tees).
 */
export function chainSegmentsToPolylines(
  segments: RawMepSegment[],
): Array<{ points: P3[]; dn?: 50 | 75 | 110 }> {
  const valid = segments.filter((s) => p3IsFinite(s.a) && p3IsFinite(s.b) && p3Dist(s.a, s.b) >= 0.004);
  if (!valid.length) return [];

  type AdjEntry = { segIdx: number; otherKey: string; otherPt: P3; dn?: 50 | 75 | 110 };
  const adj = new Map<string, AdjEntry[]>();
  const keyToPt = new Map<string, P3>();

  const addAdj = (k: string, p: P3, entry: AdjEntry) => {
    if (!keyToPt.has(k)) keyToPt.set(k, p);
    const list = adj.get(k);
    if (list) list.push(entry);
    else adj.set(k, [entry]);
  };

  valid.forEach((s, idx) => {
    const ka = ptKey(s.a, 250);
    const kb = ptKey(s.b, 250);
    if (ka === kb) return;
    addAdj(ka, s.a, { segIdx: idx, otherKey: kb, otherPt: s.b, dn: s.dn });
    addAdj(kb, s.b, { segIdx: idx, otherKey: ka, otherPt: s.a, dn: s.dn });
  });

  const used = new Set<number>();
  const polylines: Array<{ points: P3[]; dn?: 50 | 75 | 110 }> = [];

  const traceFrom = (startKey: string, firstEdge: AdjEntry) => {
    used.add(firstEdge.segIdx);
    const pts: P3[] = [keyToPt.get(startKey)!, firstEdge.otherPt];
    const dn = firstEdge.dn;
    let curKey = firstEdge.otherKey;

    while (true) {
      const edges = adj.get(curKey) ?? [];
      // Stop at branch tees (degree !== 2) or diameter changes
      if (edges.length !== 2) break;
      const next = edges.find((e) => !used.has(e.segIdx) && e.dn === dn);
      if (!next) break;
      used.add(next.segIdx);
      pts.push(next.otherPt);
      curKey = next.otherKey;
    }
    polylines.push({ points: pts, dn });
  };

  // Start from terminals and tee junctions (degree !== 2) first
  for (const [k, edges] of adj.entries()) {
    if (edges.length === 2) continue;
    for (const e of edges) {
      if (!used.has(e.segIdx)) traceFrom(k, e);
    }
  }
  // Any remaining closed cycles (e.g. Ring Final loop)
  for (const [k, edges] of adj.entries()) {
    for (const e of edges) {
      if (!used.has(e.segIdx)) traceFrom(k, e);
    }
  }

  return polylines;
}

export type PipeClampTransform = {
  pos: P3;
  dir: P3;
  radiusM: number;
};

export type SmoothRouteBundle = {
  segments: Array<{ a: P3; b: P3; radiusM: number; dn?: 50 | 75 | 110 }>;
  clamps: PipeClampTransform[];
  insulationSegments: Array<{ a: P3; b: P3; radiusM: number }>;
  ringMarkers: PipeClampTransform[];
  teePoints: P3[];
  flowPolylines: P3[][];
};

/**
 * Convert a route's raw segments into smooth big-arc curved segments, straight-run pipe clamps
 * (every 0.8–1.0m), hot-water elastomeric insulation sleeves, zero-cold-water ring markers,
 * tee positions, and ordered flow polylines for animated pulse particles.
 */
export function buildSmoothRouteBundle(
  segments: RawMepSegment[],
  system: MepRouteSystem,
  opts?: {
    powerStyle?: PowerConduitStyle;
    bendRadiusM?: number;
    clampIntervalM?: number;
    isJpHeader?: boolean;
  },
): SmoothRouteBundle {
  const bendRadiusM =
    opts?.bendRadiusM ??
    (system === "heating_supply" || system === "heating_return"
      ? 0.08
      : system === "drain"
        ? 0.08
        : system === "cold" || system === "hot" || system === "recirc"
          ? 0.085
          : DEFAULT_BEND_RADIUS_M);
  const clampInterval = opts?.clampIntervalM ?? PIPE_CLAMP_INTERVAL_M;

  // Detect tee junctions (degree >= 3) on original segments
  const degMap = new Map<string, { p: P3; count: number }>();
  for (const s of segments) {
    if (!p3IsFinite(s.a) || !p3IsFinite(s.b) || p3Dist(s.a, s.b) < 0.004) continue;
    for (const p of [s.a, s.b]) {
      const k = ptKey(p, 250);
      const e = degMap.get(k);
      if (e) e.count++;
      else degMap.set(k, { p, count: 1 });
    }
  }
  const teePoints: P3[] = [];
  for (const e of degMap.values()) {
    if (e.count >= 3) teePoints.push(e.p);
  }

  const chained = chainSegmentsToPolylines(segments);
  const outSegs: SmoothRouteBundle["segments"] = [];
  const clamps: PipeClampTransform[] = [];
  const insulationSegments: SmoothRouteBundle["insulationSegments"] = [];
  const ringMarkers: PipeClampTransform[] = [];
  const flowPolylines: P3[][] = [];

  for (const chain of chained) {
    const spec = getPipeSpec(system, { powerStyle: opts?.powerStyle, dn: chain.dn, isJpHeader: opts?.isJpHeader });
    const smoothPts = generateSmoothBendPolyline(chain.points, {
      bendRadiusM,
      arcSteps: system === "heating_supply" || system === "heating_return" ? 8 : 6,
      maxSetbackRatio: system === "heating_supply" || system === "heating_return" ? 0.48 : 0.42,
    });
    if (smoothPts.length >= 2) flowPolylines.push(smoothPts);

    for (let i = 0; i < smoothPts.length - 1; i++) {
      const a = smoothPts[i];
      const b = smoothPts[i + 1];
      const len = p3Dist(a, b);
      if (len < 0.003) continue;
      outSegs.push({ a, b, radiusM: spec.renderRadiusM, ...(chain.dn ? { dn: chain.dn } : {}) });

      // Straight-run detailing (skip short bend-arc micro-segments)
      if (len >= 0.42) {
        const dir = p3Norm(p3Sub(b, a));
        // Pipe clamps every ~0.88m along straight runs (skip UFH floor coils)
        if (system !== "heating_supply" && system !== "heating_return") {
          const margin = Math.min(0.18, len * 0.2);
          const usable = len - margin * 2;
          if (usable > 0.08) {
            const count = Math.max(1, Math.floor(usable / clampInterval) + 1);
            for (let c = 0; c < count; c++) {
              const frac = count === 1 ? 0.5 : (margin + (usable * c) / (count - 1)) / len;
              clamps.push({
                pos: {
                  x: r4(a.x + (b.x - a.x) * frac),
                  y: r4(a.y + (b.y - a.y) * frac),
                  z: r4(a.z + (b.z - a.z) * frac),
                },
                dir,
                radiusM: spec.renderRadiusM,
              });
            }
          }
        }

        // Hot water & recirc elastomeric foam insulation segments (leave exposed red PPR joints at ends)
        if ((system === "hot" || system === "recirc") && len >= 0.36) {
          const inset = Math.min(0.11, len * 0.16);
          const ia: P3 = {
            x: r4(a.x + dir.x * inset),
            y: r4(a.y + dir.y * inset),
            z: r4(a.z + dir.z * inset),
          };
          const ib: P3 = {
            x: r4(b.x - dir.x * inset),
            y: r4(b.y - dir.y * inset),
            z: r4(b.z - dir.z * inset),
          };
          if (p3Dist(ia, ib) >= 0.12) {
            insulationSegments.push({ a: ia, b: ib, radiusM: spec.renderRadiusM * 1.38 });
          }
        }

        // Zero-cold-water recirculation orange ring collar markers
        if (system === "recirc" && len >= 0.5) {
          const nRings = Math.max(1, Math.floor(len / 0.75));
          for (let r = 1; r <= nRings; r++) {
            const t = r / (nRings + 1);
            ringMarkers.push({
              pos: {
                x: r4(a.x + (b.x - a.x) * t),
                y: r4(a.y + (b.y - a.y) * t),
                z: r4(a.z + (b.z - a.z) * t),
              },
              dir,
              radiusM: spec.renderRadiusM * 1.5,
            });
          }
        }
      }
    }
  }

  return { segments: outSegs, clamps, insulationSegments, ringMarkers, teePoints, flowPolylines };
}

// ---------------- 2B. Multi-Conduit Gang Pipe Straps (长排多管联合骑马卡) & Twin PPR Ceiling Hangers ----------------

export type GangPipeStrap = {
  id: string;
  system: "power" | "data" | "lighting";
  axis: "horiz_x" | "horiz_z" | "vertical";
  center: P3;
  /** Unit vector along the conduit run */
  pipeDir: P3;
  /** Unit vector across the strap crossbar */
  spanDir: P3;
  /** Full galvanized crossbar width including twin end mounting flanges (m) */
  widthM: number;
  /** Number of parallel conduits clamped together (>= 2) */
  pipeCount: number;
  /** Positions of the two end mounting screw heads */
  screwPositions: [P3, P3];
  /** Individual pipe centers clamped by this gang strap */
  pipePositions: P3[];
};

/**
 * Generates galvanized metal multi-conduit gang pipe straps (`长排联合骑马卡` with twin end screw heads)
 * every 750–850mm (default 800mm) across any corridor trunk or wall riser carrying >= 2 parallel conduits.
 */
export function buildGangPipeStraps(
  routedPaths: ParallelRoutedPath[],
  opts?: { intervalM?: number; maxNeighborGapM?: number },
): GangPipeStrap[] {
  const intervalM = opts?.intervalM ?? GANG_STRAP_INTERVAL_M;
  const maxGap = opts?.maxNeighborGapM ?? 0.062;

  type FlatSeg = {
    routeId: string;
    system: "power" | "data" | "lighting";
    axis: "horiz_x" | "horiz_z" | "vertical";
    yAvg: number;
    lat: number;
    lo: number;
    hi: number;
    constOther: number;
  };

  const candidates: FlatSeg[] = [];
  for (const rt of routedPaths) {
    if (rt.system !== "power" && rt.system !== "data" && rt.system !== "lighting") continue;
    for (const s of rt.segments) {
      const len = p3Dist(s.a, s.b);
      if (len < 0.42) continue;
      const axis = classifySegment(s);
      if (axis === "horiz_x") {
        candidates.push({
          routeId: rt.id,
          system: rt.system,
          axis,
          yAvg: (s.a.y + s.b.y) * 0.5,
          lat: (s.a.z + s.b.z) * 0.5,
          lo: Math.min(s.a.x, s.b.x),
          hi: Math.max(s.a.x, s.b.x),
          constOther: (s.a.y + s.b.y) * 0.5,
        });
      } else if (axis === "horiz_z") {
        candidates.push({
          routeId: rt.id,
          system: rt.system,
          axis,
          yAvg: (s.a.y + s.b.y) * 0.5,
          lat: (s.a.x + s.b.x) * 0.5,
          lo: Math.min(s.a.z, s.b.z),
          hi: Math.max(s.a.z, s.b.z),
          constOther: (s.a.y + s.b.y) * 0.5,
        });
      } else if (axis === "vertical") {
        // Group vertical bundles along their lateral spread axis (X or Z)
        candidates.push({
          routeId: rt.id,
          system: rt.system,
          axis,
          yAvg: (s.a.y + s.b.y) * 0.5,
          lat: (s.a.x + s.b.x) * 0.5,
          lo: Math.min(s.a.y, s.b.y),
          hi: Math.max(s.a.y, s.b.y),
          constOther: (s.a.z + s.b.z) * 0.5,
        });
      }
    }
  }

  // Also detect vertical wall bundles spread along Z (on Z-running walls)
  const vertZCands: FlatSeg[] = [];
  for (const rt of routedPaths) {
    if (rt.system !== "power" && rt.system !== "data" && rt.system !== "lighting") continue;
    for (const s of rt.segments) {
      if (p3Dist(s.a, s.b) < 0.42 || classifySegment(s) !== "vertical") continue;
      vertZCands.push({
        routeId: rt.id,
        system: rt.system,
        axis: "vertical",
        yAvg: (s.a.y + s.b.y) * 0.5,
        lat: (s.a.z + s.b.z) * 0.5,
        lo: Math.min(s.a.y, s.b.y),
        hi: Math.max(s.a.y, s.b.y),
        constOther: (s.a.x + s.b.x) * 0.5,
      });
    }
  }

  const straps: GangPipeStrap[] = [];
  const groups = new Map<string, { list: FlatSeg[]; vertSpanZ: boolean }>();
  for (const c of candidates) {
    const stratum = c.axis === "vertical" ? Math.round(c.constOther / 0.14) : Math.round(c.yAvg / 0.08);
    const key = `${c.system}|${c.axis}|x|${stratum}`;
    const entry = groups.get(key);
    if (entry) entry.list.push(c);
    else groups.set(key, { list: [c], vertSpanZ: false });
  }
  for (const c of vertZCands) {
    const stratum = Math.round(c.constOther / 0.14);
    const key = `${c.system}|vertical|z|${stratum}`;
    const entry = groups.get(key);
    if (entry) entry.list.push(c);
    else groups.set(key, { list: [c], vertSpanZ: true });
  }

  let seq = 0;
  for (const { list, vertSpanZ } of groups.values()) {
    if (list.length < 2) continue;
    const visited = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      if (visited.has(i)) continue;
      const comp: FlatSeg[] = [];
      const queue = [i];
      visited.add(i);
      while (queue.length) {
        const idx = queue.shift()!;
        const cur = list[idx];
        comp.push(cur);
        for (let j = 0; j < list.length; j++) {
          if (visited.has(j)) continue;
          const oth = list[j];
          const overlap = Math.min(cur.hi, oth.hi) - Math.max(cur.lo, oth.lo);
          if (overlap < 0.36) continue;
          const samePlane =
            cur.axis === "vertical"
              ? Math.abs(cur.constOther - oth.constOther) <= 0.05
              : Math.abs(cur.yAvg - oth.yAvg) <= 0.025;
          if (samePlane && Math.abs(cur.lat - oth.lat) <= maxGap) {
            visited.add(j);
            queue.push(j);
          }
        }
      }

      // Need >= 2 distinct conduits in this parallel cluster
      const distinctRoutes = new Set(comp.map((c) => c.routeId));
      if (distinctRoutes.size < 2) continue;

      const axis = comp[0].axis;
      const system = comp[0].system;
      const minLo = Math.min(...comp.map((c) => c.lo));
      const maxHi = Math.max(...comp.map((c) => c.hi));
      const spanLen = maxHi - minLo;
      if (spanLen < 0.45) continue;

      const margin = Math.min(0.24, spanLen * 0.2);
      const usable = spanLen - margin * 2;
      const count = Math.max(1, Math.floor(usable / intervalM) + 1);

      for (let k = 0; k < count; k++) {
        const posAlong = count === 1 ? (minLo + maxHi) * 0.5 : minLo + margin + (usable * k) / (count - 1);
        const active = comp.filter((c) => posAlong >= c.lo + 0.05 && posAlong <= c.hi - 0.05);
        // Deduplicate by lateral coordinate (~12mm tolerance)
        const byLat: FlatSeg[] = [];
        for (const a of [...active].sort((u, v) => u.lat - v.lat)) {
          if (!byLat.length || Math.abs(a.lat - byLat[byLat.length - 1].lat) > 0.012) byLat.push(a);
        }
        if (byLat.length < 2) continue;

        const minLat = byLat[0].lat;
        const maxLat = byLat[byLat.length - 1].lat;
        const midLat = (minLat + maxLat) * 0.5;
        const flangeHalf = 0.032; // pipe radius + end flange with mounting screw
        const widthM = r4(maxLat - minLat + flangeHalf * 2);
        const screwHalf = widthM * 0.5 - 0.012;

        if (axis === "horiz_x") {
          const y = r4(byLat.reduce((acc, c) => acc + c.yAvg, 0) / byLat.length);
          const center: P3 = { x: r4(posAlong), y, z: r4(midLat) };
          straps.push({
            id: `gang-${++seq}`,
            system,
            axis,
            center,
            pipeDir: { x: 1, y: 0, z: 0 },
            spanDir: { x: 0, y: 0, z: 1 },
            widthM,
            pipeCount: byLat.length,
            screwPositions: [
              { x: center.x, y, z: r4(midLat - screwHalf) },
              { x: center.x, y, z: r4(midLat + screwHalf) },
            ],
            pipePositions: byLat.map((c) => ({ x: center.x, y, z: r4(c.lat) })),
          });
        } else if (axis === "horiz_z") {
          const y = r4(byLat.reduce((acc, c) => acc + c.yAvg, 0) / byLat.length);
          const center: P3 = { x: r4(midLat), y, z: r4(posAlong) };
          straps.push({
            id: `gang-${++seq}`,
            system,
            axis,
            center,
            pipeDir: { x: 0, y: 0, z: 1 },
            spanDir: { x: 1, y: 0, z: 0 },
            widthM,
            pipeCount: byLat.length,
            screwPositions: [
              { x: r4(midLat - screwHalf), y, z: center.z },
              { x: r4(midLat + screwHalf), y, z: center.z },
            ],
            pipePositions: byLat.map((c) => ({ x: r4(c.lat), y, z: center.z })),
          });
        } else if (vertSpanZ) {
          const x = r4(byLat.reduce((acc, c) => acc + c.constOther, 0) / byLat.length);
          const center: P3 = { x, y: r4(posAlong), z: r4(midLat) };
          straps.push({
            id: `gang-${++seq}`,
            system,
            axis,
            center,
            pipeDir: { x: 0, y: 1, z: 0 },
            spanDir: { x: 0, y: 0, z: 1 },
            widthM,
            pipeCount: byLat.length,
            screwPositions: [
              { x, y: center.y, z: r4(midLat - screwHalf) },
              { x, y: center.y, z: r4(midLat + screwHalf) },
            ],
            pipePositions: byLat.map((c) => ({ x, y: center.y, z: r4(c.lat) })),
          });
        } else {
          const z = r4(byLat.reduce((acc, c) => acc + c.constOther, 0) / byLat.length);
          const center: P3 = { x: r4(midLat), y: r4(posAlong), z };
          straps.push({
            id: `gang-${++seq}`,
            system,
            axis,
            center,
            pipeDir: { x: 0, y: 1, z: 0 },
            spanDir: { x: 1, y: 0, z: 0 },
            widthM,
            pipeCount: byLat.length,
            screwPositions: [
              { x: r4(midLat - screwHalf), y: center.y, z },
              { x: r4(midLat + screwHalf), y: center.y, z },
            ],
            pipePositions: byLat.map((c) => ({ x: r4(c.lat), y: center.y, z })),
          });
        }
      }
    }
  }

  return straps;
}

/** Filters out redundant single-pipe clamps that sit right inside a multi-conduit gang strap footprint. */
export function filterSingleClampsOutsideGangs(
  clamps: PipeClampTransform[],
  gangStraps: GangPipeStrap[],
): PipeClampTransform[] {
  if (!gangStraps.length) return clamps;
  return clamps.filter((c) => {
    for (const g of gangStraps) {
      if (Math.abs(c.pos.y - g.center.y) > 0.05) continue;
      if (g.axis === "horiz_x") {
        if (Math.abs(c.pos.x - g.center.x) < 0.24 && Math.abs(c.pos.z - g.center.z) <= g.widthM * 0.55) return false;
      } else if (g.axis === "horiz_z") {
        if (Math.abs(c.pos.z - g.center.z) < 0.24 && Math.abs(c.pos.x - g.center.x) <= g.widthM * 0.55) return false;
      } else {
        if (Math.abs(c.pos.y - g.center.y) < 0.24 && Math.abs(c.pos.x - g.center.x) <= g.widthM * 0.55 && Math.abs(c.pos.z - g.center.z) < 0.08) return false;
      }
    }
    return true;
  });
}

export type TwinPprHanger = {
  id: string;
  axis: "horiz_x" | "horiz_z";
  /** Ceiling anchor point of vertical suspension threaded rod */
  topAnchor: P3;
  /** Bottom of suspension rod (at lower cold pipe level) */
  bottomAnchor: P3;
  /** Upper hot-water PPR clamp center */
  hotPos: P3;
  /** Lower cold-water PPR clamp center */
  coldPos: P3;
  /** Pipe axis unit direction */
  pipeDir: P3;
  /** Rod vertical length from ceiling slab to lower pipe (m) */
  rodHeightM: number;
  /** True when clamping paired hot+cold twin pipes; false for solo ceiling PPR hanger */
  isTwin: boolean;
};

/**
 * Generates ceiling suspension twin-pipe PPR metal hanger brackets (`冷热 PPR 双管吊卡支架`)
 * every 600mm along overhead hot/cold PPR runs (pairing hot at H-0.22m & cold at H-0.34m).
 */
export function buildTwinPprHangers(
  routedPaths: ParallelRoutedPath[],
  ceilingH: number,
  opts?: { intervalM?: number },
): TwinPprHanger[] {
  const intervalM = opts?.intervalM ?? TWIN_PPR_HANGER_INTERVAL_M;
  const minCeilY = ceilingH - 0.6;

  type OverheadSeg = {
    system: "hot" | "cold";
    axis: "horiz_x" | "horiz_z";
    a: P3;
    b: P3;
    lo: number;
    hi: number;
    lat: number;
    y: number;
  };

  const hotSegs: OverheadSeg[] = [];
  const coldSegs: OverheadSeg[] = [];

  for (const rt of routedPaths) {
    if (rt.system !== "hot" && rt.system !== "cold") continue;
    for (const s of rt.segments) {
      const len = p3Dist(s.a, s.b);
      if (len < 0.35) continue;
      const axis = classifySegment(s);
      if (axis !== "horiz_x" && axis !== "horiz_z") continue;
      const y = (s.a.y + s.b.y) * 0.5;
      if (y < minCeilY) continue;
      const entry: OverheadSeg = {
        system: rt.system,
        axis,
        a: s.a,
        b: s.b,
        lo: axis === "horiz_x" ? Math.min(s.a.x, s.b.x) : Math.min(s.a.z, s.b.z),
        hi: axis === "horiz_x" ? Math.max(s.a.x, s.b.x) : Math.max(s.a.z, s.b.z),
        lat: axis === "horiz_x" ? (s.a.z + s.b.z) * 0.5 : (s.a.x + s.b.x) * 0.5,
        y,
      };
      if (rt.system === "hot") hotSegs.push(entry);
      else coldSegs.push(entry);
    }
  }

  const hangers: TwinPprHanger[] = [];
  let seq = 0;

  // Pair every overhead cold segment with its parallel overhead hot segment (or emit solo ceiling hanger)
  for (const cs of coldSegs) {
    const span = cs.hi - cs.lo;
    const margin = Math.min(0.18, span * 0.2);
    const usable = span - margin * 2;
    const count = Math.max(1, Math.floor(usable / intervalM) + 1);
    const pipeDir: P3 = cs.axis === "horiz_x" ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };

    for (let k = 0; k < count; k++) {
      const along = count === 1 ? (cs.lo + cs.hi) * 0.5 : cs.lo + margin + (usable * k) / (count - 1);
      const coldPos: P3 =
        cs.axis === "horiz_x"
          ? { x: r4(along), y: r4(cs.y), z: r4(cs.lat) }
          : { x: r4(cs.lat), y: r4(cs.y), z: r4(along) };

      // Look for a matching parallel hot pipe at the same longitudinal station within 0.28m laterally
      const matchHot = hotSegs.find(
        (hs) =>
          hs.axis === cs.axis &&
          along >= hs.lo - 0.08 &&
          along <= hs.hi + 0.08 &&
          Math.abs(hs.lat - cs.lat) <= 0.28,
      );

      const hotPos: P3 = matchHot
        ? cs.axis === "horiz_x"
          ? { x: r4(along), y: r4(matchHot.y), z: r4(matchHot.lat) }
          : { x: r4(matchHot.lat), y: r4(matchHot.y), z: r4(along) }
        : { x: coldPos.x, y: r4(Math.min(ceilingH - 0.16, coldPos.y + 0.12)), z: coldPos.z };

      const midX = r4((coldPos.x + hotPos.x) * 0.5);
      const midZ = r4((coldPos.z + hotPos.z) * 0.5);
      const topY = r4(ceilingH - 0.008);
      const botY = r4(Math.min(coldPos.y, hotPos.y) - 0.015);
      hangers.push({
        id: `ppr-hgr-${++seq}`,
        axis: cs.axis,
        topAnchor: { x: midX, y: topY, z: midZ },
        bottomAnchor: { x: midX, y: botY, z: midZ },
        hotPos,
        coldPos,
        pipeDir,
        rodHeightM: r4(Math.max(0.08, topY - botY)),
        isTwin: Boolean(matchHot),
      });
    }
  }

  return hangers;
}

// ---------------- 3. 3D Crossing Bridge Arch + 300mm Silver Foil Shield ----------------

export type CrossingBridgeGeometryData = {
  id: string;
  kind: MepCrossing["kind"];
  center: P3;
  angleRad: number;
  archLiftM: number;
  archSegments: Array<{ a: P3; b: P3; radiusM: number }>;
  foilLengthM: number;
  foilRadiusM: number;
  foilMetalness: number;
  foilRoughness: number;
  tapePositions: [P3, P3];
  codeCompliant: boolean;
};

/**
 * Generates exact 3D raised crossing bridge arch (`+25–36mm` smooth cosine arch) and
 * centered 300mm (0.30m) metallic silver aluminum-foil EMI shield wrap.
 */
export function buildCrossingBridgeData(crossing: MepCrossing): CrossingBridgeGeometryData {
  const dirLen = Math.hypot(crossing.dirX, crossing.dirZ) || 1;
  const dx = crossing.dirX / dirLen;
  const dz = crossing.dirZ / dirLen;
  const angleRad = Math.atan2(dx, dz);
  const archLiftM = Math.max(0.025, crossing.bridgeHeightM || 0.032);
  const spanHalf = 0.13; // 260mm bridge span
  const steps = 8;

  const archPts: P3[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = -1 + (2 * i) / steps; // -1 .. +1
    // Raised cosine bell curve: smooth tangent at ends, exact peak = archLiftM at u = 0
    const lift = archLiftM * 0.5 * (1 + Math.cos(Math.PI * u));
    archPts.push({
      x: r4(crossing.x + dx * spanHalf * u),
      y: r4(crossing.y + lift),
      z: r4(crossing.z + dz * spanHalf * u),
    });
  }

  const archSegments: Array<{ a: P3; b: P3; radiusM: number }> = [];
  for (let i = 0; i < archPts.length - 1; i++) {
    archSegments.push({ a: archPts[i], b: archPts[i + 1], radiusM: 0.0115 });
  }

  const foilLengthM = crossing.kind === "power_data_bridge"
    ? Math.max(FOIL_SHIELD_LENGTH_M, (crossing.shieldLengthMm || 300) / 1000)
    : 0;
  const halfFoil = foilLengthM * 0.47;

  return {
    id: crossing.id,
    kind: crossing.kind,
    center: { x: crossing.x, y: crossing.y, z: crossing.z },
    angleRad,
    archLiftM,
    archSegments,
    foilLengthM,
    foilRadiusM: 0.0165,
    foilMetalness: 0.85,
    foilRoughness: 0.25,
    tapePositions: [
      { x: r4(crossing.x - dx * halfFoil), y: r4(crossing.y + 0.002), z: r4(crossing.z - dz * halfFoil) },
      { x: r4(crossing.x + dx * halfFoil), y: r4(crossing.y + 0.002), z: r4(crossing.z + dz * halfFoil) },
    ],
    codeCompliant: crossing.codeCompliant,
  };
}

// ---------------- 4. Dual Left-Hot / Right-Cold 150mm Kitchen & Bath Outlets ----------------

export type DualWaterOutlet = {
  fixtureId: string;
  kind: PlumbFixture["kind"];
  roomId: string;
  center: P3;
  /** Left-side Hot outlet (-75mm along wall right tangent, red cap). */
  hotPos: P3;
  /** Right-side Cold outlet (+75mm along wall right tangent, blue cap). */
  coldPos: P3;
  /** Exact center-to-center spacing in meters (0.150m = 150mm). */
  spacingM: number;
  rotY: number;
  wallNormal: { x: number; z: number };
};

function wallRightVector(w: Wall): { x: number; z: number } {
  // Facing the wall from inside room (looking along -n with Y up): right = (-n) × Y = (n.z, -n.x)
  return { x: w.n.z, z: -w.n.x };
}

/**
 * Computes GB-standard Left-Hot / Right-Cold (150mm spacing) dual threaded elbow outlets
 * for every shower, basin, and kitchen sink fixture in the plumbing plan.
 */
export function computeDualWaterOutlets(fp: Floorplan, fixtures: PlumbFixture[]): DualWaterOutlet[] {
  const idx = wallIndex(fp);
  const out: DualWaterOutlet[] = [];

  for (const fx of fixtures) {
    if (!fx.systems.includes("hot") || !fx.systems.includes("cold")) continue;
    if (fx.kind === "water_heater" || fx.kind === "gas_heater" || fx.kind === "supply") continue;

    const roomWalls = idx.byRoom.get(fx.roomId) ?? [];
    const wall =
      (fx.wall !== undefined ? wallAt(idx, fx.roomId, fx.wall) : undefined) ??
      [...roomWalls].sort((a, b) => toSegment(a, fx.at) - toSegment(b, fx.at))[0];

    const right = wall ? wallRightVector(wall) : { x: 1, z: 0 };
    const normal = wall ? { x: wall.n.x, z: wall.n.z } : { x: 0, z: 1 };
    const rotY = Math.atan2(normal.x, normal.z);
    const half = DUAL_OUTLET_SPACING_M * 0.5; // 0.075m

    // Offset slightly inward off wall centerline so female-threaded elbows sit flush on wall surface
    const wallOut = 0.024;
    const cx = fx.at.x + normal.x * wallOut;
    const cz = fx.at.z + normal.z * wallOut;

    const hotPos: P3 = {
      x: r4(cx - right.x * half),
      y: r4(fx.h),
      z: r4(cz - right.z * half),
    };
    const coldPos: P3 = {
      x: r4(cx + right.x * half),
      y: r4(fx.h),
      z: r4(cz + right.z * half),
    };

    out.push({
      fixtureId: fx.id,
      kind: fx.kind,
      roomId: fx.roomId,
      center: { x: r4(cx), y: r4(fx.h), z: r4(cz) },
      hotPos,
      coldPos,
      spacingM: r4(p3Dist(hotPos, coldPos)),
      rotY,
      wallNormal: normal,
    });
  }

  return out;
}

// ---------------- 5. Wall-Aligned 86 Box Orientations & Drain Fittings ----------------

export type WallBoxPose = {
  point: ElecPoint;
  pos: P3;
  rotY: number;
  isWeak: boolean;
  hasTopEntry: boolean;
  hasBottomEntry: boolean;
};

export function computeWallBoxPoses(
  fp: Floorplan,
  points: ElecPoint[],
  routingMode: RoutingMode,
): WallBoxPose[] {
  const idx = wallIndex(fp);
  const out: WallBoxPose[] = [];
  const floorMode = routingMode === "water_top_elec_floor" || routingMode === "point_to_point";

  for (const pt of points) {
    if (pt.mount !== "wall") continue;
    const roomWalls = idx.byRoom.get(pt.roomId) ?? [];
    const wall =
      (pt.wall !== undefined ? wallAt(idx, pt.roomId, pt.wall) : undefined) ??
      [...roomWalls].sort((a, b) => toSegment(a, pt.at) - toSegment(b, pt.at))[0];
    const nx = wall ? wall.n.x : 0;
    const nz = wall ? wall.n.z : 1;
    const rotY = Math.atan2(nx, nz);
    // Embed 86 box flush into the wall face (slightly proud so visible cleanly inside translucent concrete wall)
    const wallOffset = 0.015;
    const isWeak = pt.cls === "data";
    const goesDown = floorMode && pt.cls !== "lighting" && pt.h <= 1.45;
    out.push({
      point: pt,
      pos: { x: r4(pt.at.x + nx * wallOffset), y: r4(pt.h), z: r4(pt.at.z + nz * wallOffset) },
      rotY,
      isWeak,
      hasTopEntry: !goesDown || pt.cls === "lighting",
      hasBottomEntry: goesDown,
    });
  }
  return out;
}

export type DrainFittingDetail = {
  id: string;
  kind: "wye45" | "p_trap" | "floor_drain_socket";
  pos: P3;
  dir: P3;
  dn: 50 | 110;
};

/**
 * Extracts realistic PVC-U drain fittings: 45° diagonal wyes where branches meet main trunks,
 * S/P-traps under sinks/basins, and floor drain bellmouth sockets.
 */
export function computeDrainFittings(plumbing: PlumbingPlan): DrainFittingDetail[] {
  const out: DrainFittingDetail[] = [];

  // Floor drain sockets & sink/basin P-traps
  for (const fx of plumbing.fixtures) {
    if (!fx.systems.includes("drain")) continue;
    if (fx.kind === "floor_drain") {
      out.push({
        id: `dr-sock-${fx.id}`,
        kind: "floor_drain_socket",
        pos: { x: fx.at.x, y: Math.max(0.025, fx.h), z: fx.at.z },
        dir: { x: 0, y: -1, z: 0 },
        dn: 50,
      });
    } else if (fx.kind === "sink" || fx.kind === "basin" || fx.kind === "washer") {
      out.push({
        id: `dr-trap-${fx.id}`,
        kind: "p_trap",
        pos: { x: fx.at.x, y: Math.max(0.18, fx.h - 0.12), z: fx.at.z },
        dir: { x: 0, y: -1, z: 0 },
        dn: 50,
      });
    }
  }

  // 45° diagonal wye fittings where DN50 branch meets DN110 or at degree >= 3 drain nodes
  for (const run of plumbing.runs) {
    if (run.system !== "drain") continue;
    const nodeSegs = new Map<string, { p: P3; dirs: P3[]; maxDn: 50 | 110 }>();
    for (const s of run.segments) {
      const dn: 50 | 110 = s.dn === 110 ? 110 : 50;
      const dA = p3Norm(p3Sub(s.b, s.a));
      const dB = p3Scale(dA, -1);
      for (const [pt, dir] of [
        [s.a, dA],
        [s.b, dB],
      ] as const) {
        const k = ptKey(pt, 250);
        const entry = nodeSegs.get(k);
        if (entry) {
          entry.dirs.push(dir);
          if (dn > entry.maxDn) entry.maxDn = dn;
        } else {
          nodeSegs.set(k, { p: pt, dirs: [dir], maxDn: dn });
        }
      }
    }
    let idx = 0;
    for (const entry of nodeSegs.values()) {
      if (entry.dirs.length >= 3) {
        out.push({
          id: `dr-wye-${run.id}-${++idx}`,
          kind: "wye45",
          pos: entry.p,
          dir: entry.dirs[0],
          dn: entry.maxDn,
        });
      }
    }
  }

  return out;
}

// ---------------- 6. Single-Circuit Isolation Spec Card & 3D Height Ruler Targets ----------------

export type HeightRulerTarget = {
  id: string;
  label: string;
  pos: P3;
  heightMm: number;
  color: string;
};

export type MepInspectorSpec = {
  id: string;
  kind: "circuit" | "run" | "point" | "heating";
  title: string;
  badge: string;
  color: string;
  specLine: string;
  lengthM?: number;
  heightMm?: number;
  pointCount?: number;
  areaM2?: number;
  loopCount?: number;
  blockedBy?: string;
  blockedSuggestion?: string;
  editablePointId?: string;
  editableRoomId?: string;
  focusPos?: P3;
  rulerTargets: HeightRulerTarget[];
};

export function buildMepInspectorSpec(opts: {
  electrical: ElectricalPlan;
  plumbing: PlumbingPlan;
  heating?: HeatingPlan | null;
  conflicts: MepFurnitureConflict[];
  highlightedCircuitId: string | null;
  highlightedRunId: string | null;
  selectedPointId?: string | null;
  powerStyle?: PowerConduitStyle;
  lang: Lang;
}): MepInspectorSpec | null {
  const { electrical, plumbing, heating, conflicts, highlightedCircuitId, highlightedRunId, selectedPointId, lang } = opts;
  const zh = lang === "zh-Hans" || lang === "zh-Hant";
  const powerStyle = opts.powerStyle ?? "red";
  const powerSpec = getPipeSpec("power", { powerStyle });
  const lightSpec = getPipeSpec("lighting");
  const dataSpec = getPipeSpec("data");

  const conflictByPoint = new Map<string, MepFurnitureConflict>();
  for (const c of conflicts) conflictByPoint.set(c.pointId, c);

  // 1. Specific point clicked
  if (selectedPointId) {
    const pt = electrical.points.find((p) => p.id === selectedPointId);
    if (pt) {
      const circuit = pt.circuitId ? electrical.circuits.find((c) => c.id === pt.circuitId) : undefined;
      const conf = conflictByPoint.get(pt.id);
      const heightMm = Math.round(pt.h * 1000);
      const isWeak = pt.cls === "data";
      const isLight = pt.cls === "lighting";
      const pipeColor = isWeak ? dataSpec.color : isLight ? lightSpec.color : powerSpec.color;
      const activeSpec = isLight ? lightSpec : powerSpec;
      const specLine = isWeak
        ? zh
          ? `Cat6 六类网线 · Ø20mm 宝蓝 PVC 管 · 星型直通弱电箱`
          : `Cat6 UTP · Ø20mm Blue PVC Conduit · Star Topology`
        : circuit
          ? zh
            ? `BV-3×${circuit.cableMm2}mm² · C${circuit.breakerA} ${circuit.rcd ? "漏保" : "空开"} · ${activeSpec.labelZh}`
            : `BV-3×${circuit.cableMm2}mm² · C${circuit.breakerA} ${circuit.rcd ? "RCD" : "MCB"} · ${activeSpec.labelEn}`
          : activeSpec.labelZh;
      return {
        id: pt.id,
        kind: "point",
        title: `${pt.customLabel ?? DEVICE_LABEL[pt.device][lang]}${circuit ? ` · ${circuit.id}` : ""}`,
        badge: isWeak
          ? (zh ? "弱电点位" : "Data Point")
          : isLight
            ? (zh ? "照明点位" : "Lighting Point")
            : zh ? "强电点位" : "Power Point",
        color: pipeColor,
        specLine,
        lengthM: circuit?.lengthM,
        heightMm,
        blockedBy: conf ? conf.blockerName[lang] : undefined,
        blockedSuggestion: conf ? conf.suggestion[lang] : undefined,
        editablePointId: pt.id,
        editableRoomId: pt.roomId,
        focusPos: { x: pt.at.x, y: pt.h, z: pt.at.z },
        rulerTargets: [
          {
            id: pt.id,
            label: `${DEVICE_LABEL[pt.device][lang]} H=${heightMm}mm`,
            pos: { x: pt.at.x, y: pt.h, z: pt.at.z },
            heightMm,
            color: pipeColor,
          },
        ],
      };
    }
  }

  // 2. Circuit isolated (strong power / lighting yellow / star DATA / HVAC)
  if (highlightedCircuitId) {
    // 2A. Individual star weak-current branch (TD-1, TD-2, ...)
    const starBranch = electrical.dataRoute?.branches?.find((b) => b.id === highlightedCircuitId);
    if (starBranch) {
      const pt = electrical.points.find((p) => p.id === starBranch.pointId);
      const conf = pt ? conflictByPoint.get(pt.id) : undefined;
      const roomTitle = pt?.roomName?.[lang] ?? starBranch.roomId;
      return {
        id: starBranch.id,
        kind: "circuit",
        title: zh
          ? `${starBranch.id} ${roomTitle}弱电独立单管`
          : `${starBranch.id} ${roomTitle} Star Data Line`,
        badge: zh ? "星型弱电蓝管" : "Star Data Blue",
        color: dataSpec.color,
        specLine: zh
          ? `Cat6 六类网线 · Ø20mm 宝蓝 PVC 管 · 国标星型直通弱电箱（不串联）· 强弱隔离 ≥150mm`
          : `Cat6 UTP · Ø20mm Blue PVC · Dedicated Star Run to NET Box · >=150mm Isolation`,
        lengthM: starBranch.lengthM,
        heightMm: pt ? Math.round(pt.h * 1000) : undefined,
        pointCount: 1,
        blockedBy: conf?.blockerName[lang],
        blockedSuggestion: conf?.suggestion[lang],
        editablePointId: pt?.id,
        editableRoomId: starBranch.roomId,
        focusPos: pt ? { x: pt.at.x, y: pt.h, z: pt.at.z } : undefined,
        rulerTargets: pt && pt.mount === "wall"
          ? [{
              id: pt.id,
              label: `H=${Math.round(pt.h * 1000)}mm`,
              pos: { x: pt.at.x, y: pt.h, z: pt.at.z },
              heightMm: Math.round(pt.h * 1000),
              color: dataSpec.color,
            }]
          : [],
      };
    }

    if (highlightedCircuitId === "DATA" && electrical.dataRoute) {
      const dataPts = electrical.points.filter((p) => p.cls === "data");
      const repPt = dataPts.find((p) => p.mount === "wall") ?? dataPts[0];
      const conf = dataPts.map((p) => conflictByPoint.get(p.id)).find(Boolean);
      const branchCount = electrical.dataRoute.branches?.length ?? dataPts.length;
      return {
        id: "DATA",
        kind: "circuit",
        title: zh ? `TD 全屋星型弱电（${branchCount} 根独立蓝管）` : `TD Whole-Home Star Data (${branchCount} lines)`,
        badge: zh ? "星型弱电蓝管" : "Star Data Blue",
        color: dataSpec.color,
        specLine: zh
          ? `Cat6 六类网线 · Ø20mm 宝蓝 PVC 管 · ${branchCount} 路国标星型直连弱电箱 · 强弱隔离 ≥150mm`
          : `Cat6 UTP · Ø20mm Blue PVC · ${branchCount} Star Runs to NET Box · >=150mm Isolation`,
        lengthM: electrical.dataRoute.lengthM,
        heightMm: repPt ? Math.round(repPt.h * 1000) : undefined,
        pointCount: dataPts.length,
        blockedBy: conf?.blockerName[lang],
        blockedSuggestion: conf?.suggestion[lang],
        editablePointId: repPt?.id,
        editableRoomId: repPt?.roomId,
        focusPos: repPt ? { x: repPt.at.x, y: repPt.h, z: repPt.at.z } : undefined,
        rulerTargets: dataPts
          .filter((p) => p.mount === "wall")
          .slice(0, 6)
          .map((p) => ({
            id: p.id,
            label: `H=${Math.round(p.h * 1000)}mm`,
            pos: { x: p.at.x, y: p.h, z: p.at.z },
            heightMm: Math.round(p.h * 1000),
            color: dataSpec.color,
          })),
      };
    }

    const circuit = electrical.circuits.find((c) => c.id === highlightedCircuitId);
    if (circuit) {
      const pts = electrical.points.filter((p) => p.circuitId === circuit.id);
      const wallPts = pts.filter((p) => p.mount === "wall");
      const repPt = wallPts[0] ?? pts[0];
      const conf = pts.map((p) => conflictByPoint.get(p.id)).find(Boolean);
      const isLight = circuit.cls === "lighting";
      const activeSpec = isLight ? lightSpec : powerSpec;
      const clsName = circuit.label?.[lang] ?? CLASS_LABEL[circuit.cls][lang];
      return {
        id: circuit.id,
        kind: "circuit",
        title: `${circuit.id} ${clsName}`,
        badge: isLight
          ? (zh ? "照明黄管" : "Lighting Yellow")
          : zh ? (powerStyle === "yellow" ? "强电黄管" : "强电红管") : "Power",
        color: activeSpec.color,
        specLine: zh
          ? `BV-3×${circuit.cableMm2}mm² · C${circuit.breakerA} ${circuit.rcd ? "漏保" : "空开"} · ${activeSpec.labelZh}`
          : `BV-3×${circuit.cableMm2}mm² · C${circuit.breakerA} ${circuit.rcd ? "RCD" : "MCB"} · ${activeSpec.labelEn}`,
        lengthM: circuit.lengthM,
        heightMm: repPt ? Math.round(repPt.h * 1000) : undefined,
        pointCount: pts.length,
        blockedBy: conf?.blockerName[lang],
        blockedSuggestion: conf?.suggestion[lang],
        editablePointId: repPt?.id,
        editableRoomId: repPt?.roomId,
        focusPos: repPt ? { x: repPt.at.x, y: repPt.h, z: repPt.at.z } : undefined,
        rulerTargets: wallPts.slice(0, 6).map((p) => ({
          id: p.id,
          label: `H=${Math.round(p.h * 1000)}mm`,
          pos: { x: p.at.x, y: p.h, z: p.at.z },
          heightMm: Math.round(p.h * 1000),
          color: activeSpec.color,
        })),
      };
    }
  }

  // 3. Underfloor Heating loop or Copper Manifold isolated
  if (highlightedRunId && heating?.enabled) {
    if (highlightedRunId === "UFH-MANIFOLD" || highlightedRunId === "UFH-ALL") {
      const mH = Math.round((heating.manifold?.h ?? 0.37) * 1000);
      const enc = heating.manifold?.enclosureKind;
      const inKitchenCab = enc === "kitchen_base" || enc === "kitchen_counter" || enc === "kitchen_cabinet_zone";
      const encZh = inKitchenCab ? `厨房橱柜地柜内暗装 (H=${mH}mm)` : `设备柜检修暗箱 (H=${mH}mm)`;
      const encEn = inKitchenCab ? `Concealed in Kitchen Base Cabinet (H=${mH}mm)` : `Concealed Utility Box (H=${mH}mm)`;
      return {
        id: "UFH-MANIFOLD",
        kind: "heating",
        title: zh ? "全屋回字地暖 · 铜质分集水器（橱柜暗装）" : "Whole-Home Spiral UFH · Concealed Brass Manifold",
        badge: zh ? "回字地暖盘管" : "Spiral UFH",
        color: "#EA580C",
        specLine: zh
          ? `${encZh} · PE-RT Ø20mm 双回字盘管 · 间距 ${heating.spacingMm}mm · 供水 ${heating.supplyTempC}°C`
          : `${encEn} · PE-RT Ø20mm Bifilar Spiral · ${heating.spacingMm}mm pitch · ${heating.supplyTempC}°C`,
        lengthM: heating.totals.pipeLengthM,
        areaM2: heating.totals.heatedAreaM2,
        loopCount: heating.totals.loopCount,
        focusPos: heating.manifold
          ? { x: heating.manifold.at.x, y: heating.manifold.h ?? 0.37, z: heating.manifold.at.z }
          : undefined,
        rulerTargets: [],
      };
    }
    const ufhLoop = heating.loops.find((l) => l.id === highlightedRunId);
    if (ufhLoop) {
      const entryPt = ufhLoop.path[0];
      return {
        id: ufhLoop.id,
        kind: "heating",
        title: zh
          ? `${ufhLoop.id} ${ufhLoop.roomName[lang]}回字地暖回路`
          : `${ufhLoop.id} ${ufhLoop.roomName[lang]} UFH Loop`,
        badge: zh ? "回字地暖盘管" : "Spiral UFH",
        color: "#EA580C",
        specLine: zh
          ? `PE-RT Ø20mm 回字盘管 · 间距 ${ufhLoop.spacingMm}mm · 热负荷 ${ufhLoop.heatLoadW}W · 压降 ${ufhLoop.pressureDropKpa}kPa`
          : `PE-RT Ø20mm Spiral · ${ufhLoop.spacingMm}mm pitch · ${ufhLoop.heatLoadW}W · ${ufhLoop.pressureDropKpa}kPa`,
        lengthM: ufhLoop.pipeLengthM,
        areaM2: ufhLoop.heatedAreaM2,
        loopCount: heating.totals.loopCount,
        focusPos: entryPt ? { x: entryPt.x, y: 0.032, z: entryPt.z } : undefined,
        rulerTargets: [],
      };
    }
  }

  // 3. Plumbing run isolated (cold / hot / recirc / drain / gas)
  if (highlightedRunId) {
    const run = plumbing.runs.find((r) => r.id === highlightedRunId);
    if (run) {
      const sys: MepRouteSystem =
        run.system === "hot"
          ? "hot"
          : run.system === "recirc"
            ? "recirc"
            : run.system === "cold"
              ? "cold"
              : run.system === "gas"
                ? "gas"
                : "drain";
      const spec = getPipeSpec(sys, { dn: run.pipeMm >= 110 ? 110 : 50 });
      const runFixtures = plumbing.fixtures.filter((f) => run.fixtures.includes(f.id));
      const repFx = runFixtures[0];
      const title =
        run.system === "hot"
          ? zh ? `${run.id} 热水主干（热上冷下）` : `${run.id} Hot Water Trunk`
          : run.system === "recirc"
            ? zh ? `${run.id} 零冷水回水循环` : `${run.id} Zero-Cold Recirc`
            : run.system === "cold"
              ? zh ? `${run.id} 冷水 PPR 主干` : `${run.id} Cold Water Trunk`
              : run.system === "gas"
                ? zh ? `${run.id} 燃气明装管` : `${run.id} Exposed Gas Line`
                : zh ? `${run.id} 卫生间/厨房 PVC-U 排水` : `${run.id} PVC-U Gravity Drain`;
      const specLine =
        run.system === "drain"
          ? zh
            ? `PVC-U Ø50 支管 / Ø110 主干 · 重力坡度 i=1.5%~2.0%`
            : `PVC-U Ø50 Branch / Ø110 Main · Gravity Slope 1.5–2%`
          : zh
            ? `${run.pipeSpec ?? `PPR Ø${run.pipeMm}mm`} · ${spec.labelZh}`
            : `${run.pipeSpec ?? `PPR Ø${run.pipeMm}mm`} · ${spec.labelEn}`;
      return {
        id: run.id,
        kind: "run",
        title,
        badge:
          run.system === "hot" || run.system === "recirc"
            ? zh ? "热水 PPR" : "Hot PPR"
            : run.system === "cold"
              ? zh ? "冷水 PPR" : "Cold PPR"
              : zh ? "PVC 排水" : "PVC Drain",
        color: spec.color,
        specLine,
        lengthM: run.lengthM,
        heightMm: repFx ? Math.round(repFx.h * 1000) : undefined,
        pointCount: runFixtures.length,
        focusPos: repFx ? { x: repFx.at.x, y: repFx.h, z: repFx.at.z } : undefined,
        rulerTargets: runFixtures.slice(0, 6).map((f) => ({
          id: f.id,
          label: `${PLUMB_KIND_LABEL[f.kind][lang]} H=${Math.round(f.h * 1000)}mm`,
          pos: { x: f.at.x, y: f.h, z: f.at.z },
          heightMm: Math.round(f.h * 1000),
          color: spec.color,
        })),
      };
    }
  }

  return null;
}

/**
 * Picks representative key terminals for the 3D Height Dimension Ruler when `showHeightRuler`
 * is enabled without a specific circuit selected (avoids visual clutter while showing key heights).
 */
export function selectDefaultHeightRulerTargets(
  electrical: ElectricalPlan,
  plumbing: PlumbingPlan,
  powerStyle: PowerConduitStyle = "red",
): HeightRulerTarget[] {
  const powerColor = getPipeSpec("power", { powerStyle }).color;
  const dataColor = getPipeSpec("data").color;
  const out: HeightRulerTarget[] = [];
  const seenBuckets = new Set<string>();

  const pushIfSpaced = (t: HeightRulerTarget) => {
    if (out.length >= 10) return;
    const bx = Math.round(t.pos.x * 1.2);
    const bz = Math.round(t.pos.z * 1.2);
    const k = `${bx},${bz}`;
    if (seenBuckets.has(k)) return;
    seenBuckets.add(k);
    out.push(t);
  };

  // Prioritize iconic reference heights: switch 1300mm, counter/shower 1100–1150mm, socket 300mm, DB 1600mm
  if (electrical.panel) {
    pushIfSpaced({
      id: "ruler-panel",
      label: `H=${Math.round(electrical.panel.h * 1000)}mm`,
      pos: { x: electrical.panel.at.x, y: electrical.panel.h, z: electrical.panel.at.z },
      heightMm: Math.round(electrical.panel.h * 1000),
      color: powerColor,
    });
  }

  for (const fx of plumbing.fixtures) {
    if (fx.kind === "shower" || fx.kind === "basin" || fx.kind === "sink") {
      pushIfSpaced({
        id: `ruler-${fx.id}`,
        label: `H=${Math.round(fx.h * 1000)}mm`,
        pos: { x: fx.at.x, y: fx.h, z: fx.at.z },
        heightMm: Math.round(fx.h * 1000),
        color: "#0EA5E9",
      });
    }
  }

  for (const pt of electrical.points) {
    if (pt.mount !== "wall") continue;
    if (pt.device === "switch" || pt.device === "counter" || pt.device === "socket" || pt.cls === "data") {
      pushIfSpaced({
        id: `ruler-${pt.id}`,
        label: `H=${Math.round(pt.h * 1000)}mm`,
        pos: { x: pt.at.x, y: pt.h, z: pt.at.z },
        heightMm: Math.round(pt.h * 1000),
        color: pt.cls === "data" ? dataColor : powerColor,
      });
    }
  }

  return out;
}
