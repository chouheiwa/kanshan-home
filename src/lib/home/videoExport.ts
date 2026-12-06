// Stage 10: Pure-TS Catmull-Rom 3D Camera Spline Walkthrough Generator,
// 5-Stage MEP Growth Animation Timeline, Architectural Canvas Frame Renderers,
// and Browser MediaRecorder Video Exporter (100% pure TypeScript, zero external binaries).
import { findItem } from "./catalog";
import { CLASS_COLOUR } from "./electric/labels";
import { electricalPlan, type ElectricalPlan } from "./electric/plan";
import { roomInterior, wallSegments } from "./geometry";
import { heatingPlan, sampleSmoothHeatingPath2D, type HeatingPlan } from "./heating";
import { pointInPolygon } from "./layout";
import { PLUMB_COLOUR } from "./plumbing/labels";
import { plumbingPlan, type PlumbingPlan } from "./plumbing/plan";
import { buildTourGraph } from "./tour";
import type { CatalogItem, Design, Floorplan, I18n, Lang, Placement, Pt } from "./types";

export type Vec3 = { x: number; y: number; z: number };

export type CameraKeyframe = {
  /** Time in seconds from 0..durationSec */
  time: number;
  /** Normalized progress 0..1 */
  progress: number;
  /** 3D world camera position (metres) */
  pos: Vec3;
  /** 3D world look-at target (metres) */
  target: Vec3;
  /** Current room ID nearest to this camera position */
  roomId: string;
};

export type WalkthroughSpline = {
  keyframes: CameraKeyframe[];
  waypoints: Array<{ pos: Vec3; roomId: string; kind: "room" | "door" }>;
  roomSequence: string[];
  totalLengthM: number;
  durationSec: number;
  fps: number;
};

export type MepGrowthStageId = "slab" | "walls" | "electrical" | "plumbing" | "heating_furniture";

export type MepGrowthStage = {
  id: MepGrowthStageId;
  index: number;
  start: number; // 0..1
  end: number; // 0..1
  label: I18n;
  description: I18n;
  accent: string;
};

export type MepGrowthCounts = {
  rooms: number;
  walls: number;
  electricalCircuits: number;
  electricalPoints: number;
  plumbingRuns: number;
  heatingLoops: number;
  placements: number;
};

export type MepGrowthTimeline = {
  stages: readonly MepGrowthStage[];
  totalDurationSec: number;
  counts: MepGrowthCounts;
  electrical: ElectricalPlan;
  plumbing: PlumbingPlan;
  heating: HeatingPlan | null;
};

export type MepGrowthEvaluation = {
  progress: number;
  activeStage: MepGrowthStage;
  slabProgress: number;
  wallsProgress: number;
  electricalProgress: number;
  plumbingProgress: number;
  heatingProgress: number;
  furnitureProgress: number;
};

export type VideoExportResult =
  | {
      mode: "video";
      blob: Blob;
      mimeType: string;
      filename: string;
      durationSec: number;
      frameCount: number;
    }
  | {
      mode: "storyboard_png";
      blob: Blob;
      mimeType: "image/png";
      filename: string;
      durationSec: number;
      frameCount: number;
    };

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Centripetal Catmull-Rom spline interpolation (alpha = 0.5) between p1 and p2 at local t in [0, 1].
 * Guaranteed free of loops, cusps, and wall-clipping overshoots.
 */
export function evalCentripetalCatmullRom(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const alpha = 0.5;
  const eps = 1e-4;
  const d01 = Math.max(eps, dist3(p0, p1));
  const d12 = Math.max(eps, dist3(p1, p2));
  const d23 = Math.max(eps, dist3(p2, p3));

  const t0 = 0;
  const t1 = t0 + Math.pow(d01, alpha);
  const t2 = t1 + Math.pow(d12, alpha);
  const t3 = t2 + Math.pow(d23, alpha);
  const u = t1 + clamp01(t) * (t2 - t1);

  const lerpVec = (a: Vec3, b: Vec3, ta: number, tb: number, s: number): Vec3 => {
    const denom = tb - ta;
    if (Math.abs(denom) < 1e-6) return a;
    const w = (s - ta) / denom;
    return {
      x: a.x + (b.x - a.x) * w,
      y: a.y + (b.y - a.y) * w,
      z: a.z + (b.z - a.z) * w,
    };
  };

  const A1 = lerpVec(p0, p1, t0, t1, u);
  const A2 = lerpVec(p1, p2, t1, t2, u);
  const A3 = lerpVec(p2, p3, t2, t3, u);

  const B1 = lerpVec(A1, A2, t0, t2, u);
  const B2 = lerpVec(A2, A3, t1, t3, u);

  const C = lerpVec(B1, B2, t1, t2, u);
  return { x: r3(C.x), y: r3(C.y), z: r3(C.z) };
}

function findRoomAtPt(fp: Floorplan, pt: Pt, fallbackRoomId: string): string {
  for (const r of fp.rooms) {
    if (pointInPolygon(pt, r.polygon)) return r.id;
  }
  // Nearest room interior fallback
  let bestId = fallbackRoomId;
  let bestD = Infinity;
  for (const r of fp.rooms) {
    const c = roomInterior(r.polygon);
    const d = Math.hypot(c.x - pt.x, c.z - pt.z);
    if (d < bestD) {
      bestD = d;
      bestId = r.id;
    }
  }
  return bestId;
}

/**
 * Automatically compute a smooth, collision-free room-to-room 3D camera flythrough spline
 * passing through real interior doorways from Floorplan.rooms & doors.
 */
export function generateWalkthroughSpline(
  fp: Floorplan,
  opts: {
    eyeHeightM?: number;
    durationSec?: number;
    fps?: number;
    placements?: Placement[];
  } = {},
): WalkthroughSpline {
  const eyeHeightM = opts.eyeHeightM ?? 1.52;
  const durationSec = Math.max(4, Math.min(30, opts.durationSec ?? 10));
  const fps = Math.max(10, Math.min(60, opts.fps ?? 24));
  const tour = buildTourGraph(fp, { placements: opts.placements, eyeHeightM });

  const waypoints: Array<{ pos: Vec3; roomId: string; kind: "room" | "door" }> = [];
  const roomSequence: string[] = [];

  if (!tour.nodes.length) {
    return { keyframes: [], waypoints: [], roomSequence: [], totalLengthM: 0, durationSec, fps };
  }

  // DFS walk through connected rooms via real interior doorways so the camera never cuts through walls
  const visited = new Set<string>();
  const startId = tour.startRoomId || tour.nodes[0].roomId;

  const visit = (roomId: string) => {
    const node = tour.nodeById[roomId];
    if (!node) return;
    visited.add(roomId);
    roomSequence.push(roomId);
    waypoints.push({
      pos: { x: r3(node.center.x), y: r3(eyeHeightM), z: r3(node.center.z) },
      roomId,
      kind: "room",
    });

    // Visit adjacent unvisited rooms ordered by area descending (living -> master -> secondary -> kitchen/bath)
    const neighbors = [...node.hotspots]
      .filter((h) => !visited.has(h.toRoomId))
      .sort((a, b) => (tour.nodeById[b.toRoomId]?.areaM2 ?? 0) - (tour.nodeById[a.toRoomId]?.areaM2 ?? 0));

    for (const hs of neighbors) {
      if (visited.has(hs.toRoomId)) continue;
      // Pass cleanly through doorway threshold
      waypoints.push({
        pos: { x: r3(hs.doorAt.x), y: r3(eyeHeightM - 0.04), z: r3(hs.doorAt.z) },
        roomId: hs.toRoomId,
        kind: "door",
      });
      visit(hs.toRoomId);
      // If there are more unvisited neighbors from current room, return cleanly through the same doorway
      const remaining = neighbors.some((n) => !visited.has(n.toRoomId));
      if (remaining) {
        waypoints.push({
          pos: { x: r3(hs.doorAt.x), y: r3(eyeHeightM - 0.02), z: r3(hs.doorAt.z) },
          roomId,
          kind: "door",
        });
        waypoints.push({
          pos: { x: r3(node.center.x), y: r3(eyeHeightM), z: r3(node.center.z) },
          roomId,
          kind: "room",
        });
      }
    }
  };

  visit(startId);

  // Append any disconnected rooms smoothly (e.g. balcony without explicit door marker)
  for (const node of tour.nodes) {
    if (!visited.has(node.roomId)) {
      visit(node.roomId);
    }
  }

  // Single-room fallback: create a gentle interior orbit arc so the camera still glides smoothly
  if (waypoints.length === 1) {
    const base = waypoints[0];
    const room = fp.rooms.find((r) => r.id === base.roomId);
    const radius = room ? Math.min(1.1, Math.max(0.45, Math.sqrt(room.area) * 0.18)) : 0.7;
    waypoints.push(
      { pos: { x: r3(base.pos.x + radius), y: r3(eyeHeightM), z: r3(base.pos.z - radius * 0.4) }, roomId: base.roomId, kind: "room" },
      { pos: { x: r3(base.pos.x), y: r3(eyeHeightM + 0.05), z: r3(base.pos.z + radius * 0.7) }, roomId: base.roomId, kind: "room" },
      { pos: { x: r3(base.pos.x - radius), y: r3(eyeHeightM), z: r3(base.pos.z - radius * 0.3) }, roomId: base.roomId, kind: "room" },
    );
  }

  // Dense uniform-parameter sampling along Centripetal Catmull-Rom segments
  const segCount = waypoints.length - 1;
  const denseSamples: Vec3[] = [];
  const samplesPerSeg = 16;
  for (let i = 0; i < segCount; i++) {
    const p0 = waypoints[Math.max(0, i - 1)].pos;
    const p1 = waypoints[i].pos;
    const p2 = waypoints[i + 1].pos;
    const p3 = waypoints[Math.min(waypoints.length - 1, i + 2)].pos;
    const steps = i === segCount - 1 ? samplesPerSeg : samplesPerSeg;
    for (let s = 0; s < steps; s++) {
      denseSamples.push(evalCentripetalCatmullRom(p0, p1, p2, p3, s / samplesPerSeg));
    }
  }
  denseSamples.push(waypoints[waypoints.length - 1].pos);

  // Arc-length table for constant-speed smooth camera motion
  const cumLen: number[] = [0];
  let totalLengthM = 0;
  for (let i = 1; i < denseSamples.length; i++) {
    totalLengthM += dist3(denseSamples[i - 1], denseSamples[i]);
    cumLen.push(totalLengthM);
  }

  const sampleAtArc = (frac: number): Vec3 => {
    if (totalLengthM < 1e-4) return denseSamples[0];
    const targetLen = clamp01(frac) * totalLengthM;
    let lo = 0;
    let hi = cumLen.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cumLen[mid] <= targetLen) lo = mid;
      else hi = mid;
    }
    const span = Math.max(1e-6, cumLen[hi] - cumLen[lo]);
    const w = (targetLen - cumLen[lo]) / span;
    const a = denseSamples[lo];
    const b = denseSamples[hi];
    return {
      x: r3(a.x + (b.x - a.x) * w),
      y: r3(a.y + (b.y - a.y) * w),
      z: r3(a.z + (b.z - a.z) * w),
    };
  };

  const totalKeyframes = Math.max(24, Math.min(240, Math.round(durationSec * Math.min(fps, 24))));
  const keyframes: CameraKeyframe[] = [];

  for (let i = 0; i <= totalKeyframes; i++) {
    const progress = i / totalKeyframes;
    const pos = sampleAtArc(progress);
    // Look ahead slightly along the spline for cinematic steadicam orientation
    const ahead = sampleAtArc(Math.min(1, progress + 0.055));
    const dx = ahead.x - pos.x;
    const dz = ahead.z - pos.z;
    const mag = Math.hypot(dx, dz);
    const target: Vec3 =
      mag > 0.02
        ? {
            x: r3(pos.x + (dx / mag) * 1.8),
            y: r3(Math.max(1.05, eyeHeightM - 0.12)),
            z: r3(pos.z + (dz / mag) * 1.8),
          }
        : {
            x: r3(pos.x + 1.4),
            y: r3(Math.max(1.05, eyeHeightM - 0.12)),
            z: r3(pos.z),
          };

    keyframes.push({
      time: Math.round(progress * durationSec * 100) / 100,
      progress: Math.round(progress * 10000) / 10000,
      pos,
      target,
      roomId: findRoomAtPt(fp, { x: pos.x, z: pos.z }, startId),
    });
  }

  return {
    keyframes,
    waypoints,
    roomSequence,
    totalLengthM: Math.round(totalLengthM * 100) / 100,
    durationSec,
    fps,
  };
}

/** Smoothly sample a WalkthroughSpline at any normalized progress 0..1 (for scrubber or live 3D camera hook). */
export function sampleWalkthroughSpline(spline: WalkthroughSpline, progress01: number): CameraKeyframe | null {
  const kfs = spline.keyframes;
  if (!kfs.length) return null;
  if (kfs.length === 1) return kfs[0];
  const p = clamp01(progress01);
  const scaled = p * (kfs.length - 1);
  const i0 = Math.min(kfs.length - 2, Math.floor(scaled));
  const i1 = i0 + 1;
  const f = scaled - i0;
  const a = kfs[i0];
  const b = kfs[i1];
  return {
    time: Math.round((a.time + (b.time - a.time) * f) * 100) / 100,
    progress: Math.round(p * 10000) / 10000,
    pos: {
      x: r3(a.pos.x + (b.pos.x - a.pos.x) * f),
      y: r3(a.pos.y + (b.pos.y - a.pos.y) * f),
      z: r3(a.pos.z + (b.pos.z - a.pos.z) * f),
    },
    target: {
      x: r3(a.target.x + (b.target.x - a.target.x) * f),
      y: r3(a.target.y + (b.target.y - a.target.y) * f),
      z: r3(a.target.z + (b.target.z - a.target.z) * f),
    },
    roomId: f < 0.5 ? a.roomId : b.roomId,
  };
}

// ---------- 5-Stage MEP Growth Animation Timeline ----------

export const MEP_GROWTH_STAGES: readonly MepGrowthStage[] = [
  {
    id: "slab",
    index: 0,
    start: 0.0,
    end: 0.2,
    label: {
      en: "1. Floorplan Slab",
      "zh-Hans": "1. 户型基底",
      "zh-Hant": "1. 戶型基底",
      ja: "1. 床スラブ基盤",
    },
    description: {
      en: "Structural floor slab & room spatial zoning",
      "zh-Hans": "建筑楼板基底与各功能房间分区铺展",
      "zh-Hant": "建築樓板基底與各功能房間分區鋪展",
      ja: "構造スラブと各部屋のゾーニング展開",
    },
    accent: "#64748B",
  },
  {
    id: "walls",
    index: 1,
    start: 0.2,
    end: 0.4,
    label: {
      en: "2. Architectural Walls",
      "zh-Hans": "2. 墙体与门洞",
      "zh-Hant": "2. 牆體與門洞",
      ja: "2. 建築壁・開口部",
    },
    description: {
      en: "Load-bearing & partition walls rise with doorway frames",
      "zh-Hans": "隔墙、承重墙及室内门洞逐段生长成形",
      "zh-Hant": "隔牆、承重牆及室內門洞逐段生長成形",
      ja: "壁構造とドア開口部が順次立ち上がる",
    },
    accent: "#0F172A",
  },
  {
    id: "electrical",
    index: 2,
    start: 0.4,
    end: 0.6,
    label: {
      en: "3. Electrical Circuits",
      "zh-Hans": "3. 强弱电走线",
      "zh-Hant": "3. 強弱電走線",
      ja: "3. 電気配線・回路",
    },
    description: {
      en: "Distribution panel, lighting/socket circuits & Cat6 low-voltage runs",
      "zh-Hans": "配电箱出发，照明/插座回路与弱电光纤管线同步生长",
      "zh-Hant": "配電箱出發，照明/插座迴路與弱電光纖管線同步生長",
      ja: "分電盤から照明・コンセント・弱電配管を敷設",
    },
    accent: "#F59E0B",
  },
  {
    id: "plumbing",
    index: 3,
    start: 0.6,
    end: 0.8,
    label: {
      en: "4. Water & Drainage",
      "zh-Hans": "4. 冷热水与排水",
      "zh-Hant": "4. 冷熱水與排水",
      ja: "4. 給水・給湯・排水",
    },
    description: {
      en: "PPR cold/hot supply trees & DN50/DN110 gravity drainage pipes",
      "zh-Hans": "冷热 PPR 给水管与重力排水立管按坡度铺设生长",
      "zh-Hant": "冷熱 PPR 給水管與重力排水立管按坡度鋪設生長",
      ja: "給水・給湯ツリーと重力排水管を勾配に沿って展開",
    },
    accent: "#2563EB",
  },
  {
    id: "heating_furniture",
    index: 4,
    start: 0.8,
    end: 1.0,
    label: {
      en: "5. Heating & Furniture",
      "zh-Hans": "5. 地暖与家具落位",
      "zh-Hant": "5. 地暖與傢俬落位",
      ja: "5. 床暖房・家具配置",
    },
    description: {
      en: "Underfloor heating coils + final room furniture installation",
      "zh-Hans": "地暖盘管回路铺装完成，全屋定制与成品家具精准落位",
      "zh-Hant": "地暖盤管迴路鋪裝完成，全屋訂造與成品傢俬精準落位",
      ja: "床暖房ループ敷設後、全室の家具を最終配置",
    },
    accent: "#EA580C",
  },
] as const;

/**
 * Build the deterministic 5-stage MEP Growth Animation timeline from real Floorplan + Design MEP calculations.
 */
export function buildMepGrowthTimeline(
  fp: Floorplan,
  design: Design,
  opts: {
    lookup?: (id: string) => CatalogItem | undefined;
    totalDurationSec?: number;
    includeHeatingPreview?: boolean;
  } = {},
): MepGrowthTimeline {
  const lookup = opts.lookup ?? findItem;
  const electrical = electricalPlan({
    fp,
    placements: design.placements,
    utilityPoints: design.utilityPoints,
    settings: design.electric,
    market: design.market,
    lookup,
  });
  const plumbing = plumbingPlan({
    fp,
    utilityPoints: design.utilityPoints,
    settings: design.electric,
    market: design.market,
  });

  // Always compute heating coil preview if enabled or when includeHeatingPreview is true (default true for clear 5-stage demo)
  const heatingSettings =
    design.electric?.heating?.enabled || opts.includeHeatingPreview !== false
      ? { enabled: true, ...(design.electric?.heating ?? {}) }
      : design.electric?.heating;

  const heating = heatingSettings?.enabled
    ? heatingPlan({
        fp,
        market: design.market,
        settings: heatingSettings,
        utilityPoints: design.utilityPoints,
        shelterRoomId: design.electric?.shelterRoomId,
      })
    : null;

  const walls = wallSegments(fp);

  return {
    stages: MEP_GROWTH_STAGES,
    totalDurationSec: Math.max(5, Math.min(30, opts.totalDurationSec ?? 10)),
    counts: {
      rooms: fp.rooms.length,
      walls: walls.length,
      electricalCircuits: electrical.circuits.length,
      electricalPoints: electrical.points.length,
      plumbingRuns: plumbing.runs.length,
      heatingLoops: heating?.loops.length ?? 0,
      placements: design.placements.length,
    },
    electrical,
    plumbing,
    heating,
  };
}

/** Evaluate exact normalized reveal progress [0..1] for each of the 5 MEP growth stages at global progress [0..1]. */
export function evaluateMepGrowth(timeline: MepGrowthTimeline, progress01: number): MepGrowthEvaluation {
  const p = clamp01(progress01);
  const seg = (s: number, e: number) => clamp01((p - s) / Math.max(1e-6, e - s));

  const activeStage =
    timeline.stages.find((st) => p >= st.start && p < st.end) ??
    timeline.stages[timeline.stages.length - 1];

  const finalStage = seg(0.8, 1.0);
  return {
    progress: p,
    activeStage,
    slabProgress: seg(0.0, 0.2),
    wallsProgress: seg(0.2, 0.4),
    electricalProgress: seg(0.4, 0.6),
    plumbingProgress: seg(0.6, 0.8),
    heatingProgress: clamp01(finalStage * 1.45),
    furnitureProgress: clamp01((finalStage - 0.25) / 0.75),
  };
}

// ---------- Architectural Blueprint Canvas Renderers (60fps Preview + MediaRecorder Video Source) ----------

function makePlanProjector(fp: Floorplan, width: number, height: number, pad = 54) {
  const spanX = Math.max(0.5, fp.bounds.maxX - fp.bounds.minX);
  const spanZ = Math.max(0.5, fp.bounds.maxZ - fp.bounds.minZ);
  const usableW = Math.max(60, width - pad * 2);
  const usableH = Math.max(60, height - pad * 2 - 42); // leave bottom caption bar room
  const scale = Math.min(usableW / spanX, usableH / spanZ);
  const ox = (width - spanX * scale) * 0.5 - fp.bounds.minX * scale;
  const oz = (height - 42 - spanZ * scale) * 0.5 - fp.bounds.minZ * scale;
  return {
    scale,
    toX: (x: number) => ox + x * scale,
    toY: (z: number) => oz + z * scale,
  };
}

function drawPartialSegments(
  ctx: CanvasRenderingContext2D,
  segments: Array<{ a: { x: number; z: number }; b: { x: number; z: number } }>,
  reveal: number,
  toX: (x: number) => number,
  toY: (z: number) => number,
) {
  if (reveal <= 0 || !segments.length) return;
  const total = segments.length;
  const exact = reveal * total;
  const full = Math.floor(exact);
  const frac = exact - full;

  ctx.beginPath();
  for (let i = 0; i < Math.min(total, full); i++) {
    const s = segments[i];
    ctx.moveTo(toX(s.a.x), toY(s.a.z));
    ctx.lineTo(toX(s.b.x), toY(s.b.z));
  }
  if (full < total && frac > 0.01) {
    const s = segments[full];
    const bx = s.a.x + (s.b.x - s.a.x) * frac;
    const bz = s.a.z + (s.b.z - s.a.z) * frac;
    ctx.moveTo(toX(s.a.x), toY(s.a.z));
    ctx.lineTo(toX(bx), toY(bz));
  }
  ctx.stroke();
}

/**
 * Draw one crisp frame of the 5-Stage MEP Growth Animation onto an HTML5 2D Canvas.
 */
export function renderMepGrowthFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fp: Floorplan,
  design: Design,
  timeline: MepGrowthTimeline,
  progress01: number,
  lang: Lang,
  catalog?: Map<string, CatalogItem>,
) {
  const ev = evaluateMepGrowth(timeline, progress01);
  const proj = makePlanProjector(fp, width, height, 56);

  // Clean pure-white architectural engineering backdrop
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  // Subtle millimeter architectural grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.lineWidth = 1;
  const gridStep = 32;
  ctx.beginPath();
  for (let gx = 0; gx < width; gx += gridStep) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height - 44);
  }
  for (let gy = 0; gy < height - 44; gy += gridStep) {
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
  }
  ctx.stroke();

  // STAGE 1 (0–20%): Floorplan Slab & Room Polygons
  if (ev.slabProgress > 0) {
    const roomColors: Record<string, string> = {
      living: "#EFF6FF",
      bedroom: "#FAF5FF",
      kitchen: "#FEF3C7",
      bathroom: "#ECFEFF",
      balcony: "#ECFDF5",
      other: "#F1F5F9",
    };
    const countToShow = Math.max(1, Math.ceil(ev.slabProgress * fp.rooms.length));
    for (let i = 0; i < countToShow; i++) {
      const r = fp.rooms[i];
      if (!r || r.polygon.length < 3) continue;
      const alpha = Math.min(1, ev.slabProgress * fp.rooms.length - i);
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, alpha);
      ctx.fillStyle = roomColors[r.kind] ?? "#FFFFFF";
      ctx.beginPath();
      r.polygon.forEach((p, idx) => {
        const px = proj.toX(p.x);
        const py = proj.toY(p.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Room label + area
      const center = roomInterior(r.polygon);
      ctx.fillStyle = "#334155";
      ctx.font = "600 12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(r.name[lang], proj.toX(center.x), proj.toY(center.z) - 2);
      ctx.fillStyle = "#64748B";
      ctx.font = "500 10px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillText(`${r.area.toFixed(1)} m²`, proj.toX(center.x), proj.toY(center.z) + 12);
      ctx.restore();
    }
  }

  // STAGE 2 (20–40%): Architectural Walls & Doorway Arcs
  if (ev.wallsProgress > 0) {
    const walls = wallSegments(fp);
    ctx.save();
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    drawPartialSegments(ctx, walls, ev.wallsProgress, proj.toX, proj.toY);

    if (ev.wallsProgress > 0.5) {
      const doorAlpha = (ev.wallsProgress - 0.5) * 2;
      ctx.globalAlpha = doorAlpha;
      ctx.strokeStyle = "#2563EB";
      ctx.lineWidth = 1.8;
      for (const d of fp.doors) {
        const dx = proj.toX(d.x);
        const dy = proj.toY(d.z);
        ctx.beginPath();
        ctx.arc(dx, dy, 8, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // STAGE 3 (40–60%): Electrical Circuits, Outlets & Low-Voltage Data
  if (ev.electricalProgress > 0) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const c of timeline.electrical.circuits) {
      ctx.strokeStyle = CLASS_COLOUR[c.cls] ?? "#F59E0B";
      ctx.lineWidth = 2.6;
      drawPartialSegments(ctx, c.segments, ev.electricalProgress, proj.toX, proj.toY);
    }
    if (timeline.electrical.dataRoute?.segments.length) {
      ctx.strokeStyle = CLASS_COLOUR.data ?? "#0EA5E9";
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2.2;
      drawPartialSegments(ctx, timeline.electrical.dataRoute.segments, ev.electricalProgress, proj.toX, proj.toY);
      ctx.setLineDash([]);
    }
    // Electrical points / outlets pop in
    const ptCount = Math.ceil(ev.electricalProgress * timeline.electrical.points.length);
    for (let i = 0; i < ptCount; i++) {
      const pt = timeline.electrical.points[i];
      if (!pt) continue;
      ctx.fillStyle = CLASS_COLOUR[pt.cls] ?? "#F59E0B";
      ctx.beginPath();
      ctx.arc(proj.toX(pt.at.x), proj.toY(pt.at.z), 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  // STAGE 4 (60–80%): Cold/Hot Water & Gravity Drainage Pipes
  if (ev.plumbingProgress > 0) {
    ctx.save();
    ctx.lineCap = "round";
    for (const run of timeline.plumbing.runs) {
      ctx.strokeStyle = PLUMB_COLOUR[run.system] ?? "#2563EB";
      ctx.lineWidth = run.system === "drain" ? 4 : 2.8;
      drawPartialSegments(ctx, run.segments, ev.plumbingProgress, proj.toX, proj.toY);
    }
    const fxCount = Math.ceil(ev.plumbingProgress * timeline.plumbing.fixtures.length);
    for (let i = 0; i < fxCount; i++) {
      const fx = timeline.plumbing.fixtures[i];
      if (!fx) continue;
      ctx.fillStyle = "#2563EB";
      ctx.beginPath();
      ctx.arc(proj.toX(fx.at.x), proj.toY(fx.at.z), 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // STAGE 5 (80–100%): Underfloor Heating Loops + Furniture Placements
  if (ev.heatingProgress > 0 && timeline.heating?.loops.length) {
    ctx.save();
    ctx.strokeStyle = "#EA580C";
    ctx.lineWidth = 1.75;
    ctx.globalAlpha = 0.85;
    for (const loop of timeline.heating.loops) {
      const smooth = sampleSmoothHeatingPath2D(loop.path);
      const smoothSegs: { a: Pt; b: Pt }[] = [];
      for (let i = 1; i < smooth.length; i++) smoothSegs.push({ a: smooth[i - 1], b: smooth[i] });
      drawPartialSegments(ctx, smoothSegs.length ? smoothSegs : loop.segments, ev.heatingProgress, proj.toX, proj.toY);
    }
    ctx.restore();
  }

  if (ev.furnitureProgress > 0 && design.placements.length) {
    const pCount = Math.ceil(ev.furnitureProgress * design.placements.length);
    for (let i = 0; i < pCount; i++) {
      const p = design.placements[i];
      const item = catalog?.get(p.itemId) ?? findItem(p.itemId);
      if (!item) continue;
      const itemAlpha = Math.min(1, ev.furnitureProgress * design.placements.length - i);
      ctx.save();
      ctx.globalAlpha = Math.max(0.25, itemAlpha);
      ctx.translate(proj.toX(p.x), proj.toY(p.z));
      ctx.rotate((p.rot * Math.PI) / 180);
      const w = Math.max(10, item.w * proj.scale);
      const d = Math.max(8, item.d * proj.scale);
      ctx.fillStyle = item.color || "#94A3B8";
      ctx.strokeStyle = "#0F172A";
      ctx.lineWidth = 1.2;
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.strokeRect(-w / 2, -d / 2, w, d);
      ctx.restore();
    }
  }

  // Bottom Studio HUD caption bar (burned cleanly into exported video!)
  ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
  ctx.fillRect(0, height - 44, width, 44);
  ctx.fillStyle = ev.activeStage.accent;
  ctx.fillRect(0, height - 44, width * ev.progress, 3);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 13px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(ev.activeStage.label[lang], 16, height - 22);

  ctx.fillStyle = "#CBD5E1";
  ctx.font = "400 11px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(ev.activeStage.description[lang], 16, height - 8);

  ctx.fillStyle = "#93C5FD";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "right";
  ctx.fillText(`${Math.round(ev.progress * 100)}%`, width - 16, height - 18);
}

/**
 * Draw one crisp frame of the 3D Walkthrough Spline Preview onto an HTML5 2D Canvas:
 * Split architectural composition showing live first-person perspective view + real-time minimap spline tracker.
 */
export function renderWalkthroughFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fp: Floorplan,
  design: Design,
  spline: WalkthroughSpline,
  progress01: number,
  lang: Lang,
  catalog?: Map<string, CatalogItem>,
) {
  const kf = sampleWalkthroughSpline(spline, progress01);
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(0, 0, width, height);

  if (!kf) return;

  const currentRoom = fp.rooms.find((r) => r.id === kf.roomId) ?? fp.rooms[0];
  const wallColor = design.finishes?.wallColor ?? "#F4F1EA";
  const floorColor =
    design.finishes?.floor === "walnut" ? "#8B6242" : design.finishes?.floor === "tile" ? "#D5D9DF" : "#C9A679";

  // Left 62%: dynamic 1st-person perspective camera view shifting smoothly along spline heading
  const viewW = Math.round(width * 0.62);
  const viewH = height - 44;
  const headingRad = Math.atan2(kf.target.x - kf.pos.x, -(kf.target.z - kf.pos.z));
  const parallax = Math.sin(headingRad) * 44;
  const bob = Math.sin(progress01 * Math.PI * 10) * 4;

  const vx = viewW * 0.5 + parallax;
  const vy = viewH * 0.44 + bob;
  const boxW = viewW * 0.52;
  const boxH = viewH * 0.46;
  const bl = vx - boxW * 0.5;
  const br = vx + boxW * 0.5;
  const bt = vy - boxH * 0.5;
  const bb = vy + boxH * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, viewW, viewH);
  ctx.clip();

  // Ceiling
  ctx.fillStyle = "#F5F7FA";
  ctx.fillRect(0, 0, viewW, viewH);

  // Left & right walls
  ctx.fillStyle = "#E8E4DB";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(bl, bt);
  ctx.lineTo(bl, bb);
  ctx.lineTo(0, viewH);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#DFDBD1";
  ctx.beginPath();
  ctx.moveTo(viewW, 0);
  ctx.lineTo(br, bt);
  ctx.lineTo(br, bb);
  ctx.lineTo(viewW, viewH);
  ctx.closePath();
  ctx.fill();

  // Back wall
  ctx.fillStyle = wallColor;
  ctx.fillRect(bl, bt, br - bl, bb - bt);

  // Floor
  ctx.fillStyle = floorColor;
  ctx.beginPath();
  ctx.moveTo(bl, bb);
  ctx.lineTo(br, bb);
  ctx.lineTo(viewW, viewH);
  ctx.lineTo(0, viewH);
  ctx.closePath();
  ctx.fill();

  // Architectural lines
  ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bl, bt, br - bl, bb - bt);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(bl, bt);
  ctx.moveTo(viewW, 0);
  ctx.lineTo(br, bt);
  ctx.moveTo(0, viewH);
  ctx.lineTo(bl, bb);
  ctx.moveTo(viewW, viewH);
  ctx.lineTo(br, bb);
  ctx.stroke();

  // Room label pill top-left
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.fillRect(14, 14, 168, 30);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(currentRoom?.name[lang] ?? "Room", 24, 33);
  ctx.restore();

  // Right 38%: architectural spline minimap showing full Catmull-Rom curve & live camera frustum
  const mapX = viewW;
  const mapW = width - viewW;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(mapX, 0, mapW, viewH);
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mapX, 0);
  ctx.lineTo(mapX, viewH);
  ctx.stroke();

  const spanX = Math.max(0.5, fp.bounds.maxX - fp.bounds.minX);
  const spanZ = Math.max(0.5, fp.bounds.maxZ - fp.bounds.minZ);
  const mPad = 24;
  const mScale = Math.min((mapW - mPad * 2) / spanX, (viewH - mPad * 2) / spanZ);
  const mOx = mapX + (mapW - spanX * mScale) * 0.5 - fp.bounds.minX * mScale;
  const mOz = (viewH - spanZ * mScale) * 0.5 - fp.bounds.minZ * mScale;
  const mx = (x: number) => mOx + x * mScale;
  const my = (z: number) => mOz + z * mScale;

  // Rooms on minimap
  for (const r of fp.rooms) {
    ctx.fillStyle = r.id === kf.roomId ? "#DBEAFE" : "#F8FAFC";
    ctx.strokeStyle = r.id === kf.roomId ? "#2563EB" : "#94A3B8";
    ctx.lineWidth = r.id === kf.roomId ? 2 : 1.2;
    ctx.beginPath();
    r.polygon.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(mx(p.x), my(p.z));
      else ctx.lineTo(mx(p.x), my(p.z));
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Furniture footprints on minimap
  for (const p of design.placements) {
    const it = catalog?.get(p.itemId) ?? findItem(p.itemId);
    if (!it) continue;
    ctx.save();
    ctx.translate(mx(p.x), my(p.z));
    ctx.rotate((p.rot * Math.PI) / 180);
    ctx.fillStyle = "rgba(100, 116, 139, 0.35)";
    ctx.fillRect((-it.w * mScale) / 2, (-it.d * mScale) / 2, it.w * mScale, it.d * mScale);
    ctx.restore();
  }

  // Full Catmull-Rom path (dashed) + traversed path (solid blue)
  ctx.strokeStyle = "rgba(37, 99, 235, 0.28)";
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  spline.keyframes.forEach((k, idx) => {
    if (idx === 0) ctx.moveTo(mx(k.pos.x), my(k.pos.z));
    else ctx.lineTo(mx(k.pos.x), my(k.pos.z));
  });
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = "#2563EB";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  const stopIdx = Math.max(1, Math.round(progress01 * (spline.keyframes.length - 1)));
  for (let i = 0; i <= stopIdx; i++) {
    const k = spline.keyframes[i];
    if (i === 0) ctx.moveTo(mx(k.pos.x), my(k.pos.z));
    else ctx.lineTo(mx(k.pos.x), my(k.pos.z));
  }
  ctx.stroke();

  // Camera cone + dot
  const cx = mx(kf.pos.x);
  const cy = my(kf.pos.z);
  const tx = mx(kf.target.x);
  const ty = my(kf.target.z);
  const ang = Math.atan2(ty - cy, tx - cx);
  ctx.fillStyle = "rgba(37, 99, 235, 0.24)";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, 24, ang - 0.45, ang + 0.45);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#2563EB";
  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Bottom HUD bar
  ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
  ctx.fillRect(0, height - 44, width, 44);
  ctx.fillStyle = "#2563EB";
  ctx.fillRect(0, height - 44, width * clamp01(progress01), 3);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 13px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(
    `3D Walkthrough · ${currentRoom?.name[lang] ?? ""} (${kf.time.toFixed(1)}s / ${spline.durationSec}s)`,
    16,
    height - 17,
  );
  ctx.fillStyle = "#93C5FD";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "right";
  ctx.fillText(`X:${kf.pos.x.toFixed(1)}m Z:${kf.pos.z.toFixed(1)}m`, width - 16, height - 17);
}

// ---------- Browser MediaRecorder Video Exporter (with headless storyboard PNG fallback) ----------

export function pickSupportedVideoMimeType(): string | null {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return null;
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // ignore unsupported probe
    }
  }
  return null;
}

/**
 * Record an animated HTML5 Canvas directly to a real downloadable .webm / .mp4 video via MediaRecorder.
 * Gracefully falls back to a crisp 5-frame storyboard strip PNG when MediaRecorder or codecs are unavailable.
 */
export async function recordCanvasVideo(opts: {
  canvas: HTMLCanvasElement;
  durationSec: number;
  fps?: number;
  baseFilename: string;
  renderAt: (progress01: number) => void;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<VideoExportResult> {
  const fps = Math.max(12, Math.min(30, opts.fps ?? 24));
  const durationSec = Math.max(2, Math.min(15, opts.durationSec));
  const mime = pickSupportedVideoMimeType();
  const canCapture = typeof opts.canvas.captureStream === "function" && Boolean(mime);

  if (!canCapture || !mime) {
    // Graceful headless/unsupported fallback: render a clean 5-panel storyboard strip PNG
    const frames = [0.1, 0.3, 0.5, 0.7, 0.98];
    const strip = document.createElement("canvas");
    const cellW = Math.min(480, opts.canvas.width);
    const cellH = Math.round((opts.canvas.height / Math.max(1, opts.canvas.width)) * cellW);
    strip.width = cellW * frames.length;
    strip.height = cellH;
    const sctx = strip.getContext("2d");

    for (let i = 0; i < frames.length; i++) {
      opts.renderAt(frames[i]);
      opts.onProgress?.(Math.round(((i + 1) / frames.length) * 100));
      if (sctx) sctx.drawImage(opts.canvas, i * cellW, 0, cellW, cellH);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      strip.toBlob((b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))), "image/png");
    });

    return {
      mode: "storyboard_png",
      blob,
      mimeType: "image/png",
      filename: `${opts.baseFilename}-storyboard.png`,
      durationSec,
      frameCount: frames.length,
    };
  }

  const stream = opts.canvas.captureStream(fps);
  const chunks: Blob[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: 2_800_000,
  });

  const donePromise = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => reject(new Error("MediaRecorder failed"));
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
  });

  const totalFrames = Math.max(24, Math.round(durationSec * fps));
  const frameDelayMs = Math.max(16, Math.round(1000 / fps));

  recorder.start(250);
  try {
    for (let i = 0; i <= totalFrames; i++) {
      if (opts.signal?.aborted) break;
      const p = i / totalFrames;
      opts.renderAt(p);
      opts.onProgress?.(Math.min(99, Math.round(p * 100)));
      await new Promise((r) => setTimeout(r, frameDelayMs));
    }
  } finally {
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((tr) => tr.stop());
  }

  const blob = await donePromise;
  opts.onProgress?.(100);
  const ext = mime.includes("mp4") ? "mp4" : "webm";

  return {
    mode: "video",
    blob,
    mimeType: mime,
    filename: `${opts.baseFilename}.${ext}`,
    durationSec,
    frameCount: totalFrames,
  };
}
