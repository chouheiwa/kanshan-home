// Engine A: Multimodal Vision LLM floorplan recognition + Geometric Orthogonal Snap Stitcher.
// Uses dedicated FLOORPLAN_VISION_* env vars when set, or transparently reuses LLM_* when configured.
// Automatically falls back to Engine B (local CV rasterPlan) whenever vision is unconfigured,
// unsupported by the configured model, timed out, or returns unusable geometry.

import { jsonrepair } from "jsonrepair";
import sharp from "sharp";
import { llmConfig } from "../agent/llm";
import { roomInterior } from "./geometry";
import type { RasterPlanFormat } from "./imageFormats";
import {
  buildRoomLabelName,
  distanceToEdge,
  evaluateFloorplanQuality,
  isOutdoorRoom,
  polygonArea,
  ROOM_KINDS,
  roomKind,
  validateImportedPlan,
} from "./importPlan";
import { pointInPolygon } from "./layout";
import type { RasterStructureAnalysis } from "./rasterPlan";
import type {
  ExcludedOutdoorZone,
  FloorplanZone,
  ImportedFloorplan,
  Pt,
  RoomKind,
  WallClue,
} from "./types";

export type VisionProviderConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  source: "floorplan_vision" | "llm_fallback";
};

export type NormalizedCropBox = { x: number; y: number; w: number; h: number };

export type RawVisionRoom = {
  kind?: string;
  zone?: FloorplanZone | string;
  label?: string;
  polygon?: Array<{ x: number; z?: number; y?: number }>;
  bbox?: [number, number, number, number] | { x1: number; z1?: number; y1?: number; x2: number; z2?: number; y2?: number };
};

export type RawVisionDoor = {
  x: number;
  z?: number;
  y?: number;
  kind?: string;
};

export type RawVisionWallClue = {
  a: { x: number; z?: number; y?: number };
  b: { x: number; z?: number; y?: number };
  reason?: string;
};

export type RawVisionResponse = {
  totalAreaM2?: number | string | null;
  areaKind?: "gross" | "net" | string | null;
  printedWidthM?: number | string | null;
  envelope?: [number, number, number, number] | null;
  rooms: RawVisionRoom[];
  doors?: RawVisionDoor[];
  wallClues?: RawVisionWallClue[];
};

export type StitchVisionOptions = {
  /** Image height / width ratio of the image coordinates supplied to the VLM */
  aspect: number;
  /** Fallback width in metres when neither explicit width nor area is provided */
  fallbackWidthMetres: number;
  /** User-provided explicit width in metres (takes top priority if set) */
  explicitWidthMetres?: number;
  /** User-provided target floor area in m² */
  targetAreaM2?: number;
  format: RasterPlanFormat;
  /** Trim box mapping the VLM image [0..1] back into the original uploaded image [0..1] */
  trimBox?: NormalizedCropBox;
  model?: string;
  /** When true, keep outdoor zones (courtyard/garden/terrace) inside plan.rooms instead of auto-filtering them */
  includeOutdoor?: boolean;
  /** Strong CV Manhattan wall peaks in VLM 0..1000 space for snapping drifted coordinates onto real pixel walls */
  cvWallPeaks?: { xs: number[]; zs: number[] };
  /** Main building wall bounding box in original image [0..1] space from deterministic CV backbone */
  cvMainBounds?: NormalizedCropBox | null;
  /** Optional collector for dropped unsnapped wall clues (used for self-check retry prompts) */
  orphanCluesOut?: Array<{ a: Pt; b: Pt }>;
};

// Negative cache for models that explicitly reject multimodal image_url payloads (10 min TTL)
const unsupportedModels = new Map<string, number>();
const UNSUPPORTED_TTL_MS = 10 * 60 * 1000;

export const DEFAULT_FLOORPLAN_VISION_MAX_TOKENS = 24_576;
export const MAX_FLOORPLAN_VISION_MAX_TOKENS = 65_536;
export const DEFAULT_FLOORPLAN_VISION_TIMEOUT_MS = 150_000;

export function resolveFloorplanVisionMaxTokens(): number {
  const raw = process.env.FLOORPLAN_VISION_MAX_TOKENS?.trim();
  if (!raw) return DEFAULT_FLOORPLAN_VISION_MAX_TOKENS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1024) return DEFAULT_FLOORPLAN_VISION_MAX_TOKENS;
  return Math.min(MAX_FLOORPLAN_VISION_MAX_TOKENS, Math.round(parsed));
}

export function resolveFloorplanVisionReasoningEffort(): "low" | "medium" | "high" | null {
  const raw = process.env.FLOORPLAN_VISION_REASONING_EFFORT;
  if (raw === undefined) return "medium";
  const norm = raw.trim().toLowerCase();
  if (norm === "" || norm === "none" || norm === "off" || norm === "disabled") return null;
  if (norm === "low" || norm === "medium" || norm === "high") return norm;
  return "medium";
}

function resolveFloorplanVisionTimeoutMs(explicitMs?: number): number {
  const raw = explicitMs ?? (Number(process.env.FLOORPLAN_VISION_TIMEOUT_MS) || DEFAULT_FLOORPLAN_VISION_TIMEOUT_MS);
  if (!Number.isFinite(raw)) return DEFAULT_FLOORPLAN_VISION_TIMEOUT_MS;
  return Math.max(5_000, Math.min(175_000, Math.round(raw)));
}

function logVisionEvent(data: Record<string, unknown>): void {
  try {
    console.info(`[floorplan.vision] ${JSON.stringify(data)}`);
  } catch {
    // Never let diagnostics disrupt recognition flow
  }
}

export function resolveFloorplanVisionConfig(): VisionProviderConfig | null {
  if (process.env.FLOORPLAN_VISION_DISABLED === "1") return null;
  const explicitBaseRaw = process.env.FLOORPLAN_VISION_BASE_URL;
  const explicitModelRaw = process.env.FLOORPLAN_VISION_MODEL;
  // Explicit empty string or "off"/"none" disables vision (used by offline unit tests & opt-out)
  if (
    explicitBaseRaw !== undefined &&
    (explicitBaseRaw.trim() === "" || /^(off|none|disabled)$/i.test(explicitBaseRaw.trim()))
  ) {
    return null;
  }
  const explicitBase = explicitBaseRaw?.trim().replace(/\/+$/, "");
  const explicitModel = explicitModelRaw?.trim();
  if (explicitBase && explicitModel) {
    return {
      baseUrl: explicitBase,
      apiKey: process.env.FLOORPLAN_VISION_API_KEY?.trim() ?? "",
      model: explicitModel,
      source: "floorplan_vision",
    };
  }
  // Transparently reuse main LLM_* when an API key is configured
  const main = llmConfig();
  if (main.apiKey && main.baseUrl && main.model) {
    return {
      baseUrl: main.baseUrl.replace(/\/+$/, ""),
      apiKey: main.apiKey,
      model: main.model,
      source: "llm_fallback",
    };
  }
  return null;
}

function isModelMarkedUnsupported(cfg: VisionProviderConfig): boolean {
  const key = `${cfg.baseUrl}|${cfg.model}`;
  const until = unsupportedModels.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    unsupportedModels.delete(key);
    return false;
  }
  return true;
}

function markModelUnsupported(cfg: VisionProviderConfig): void {
  unsupportedModels.set(`${cfg.baseUrl}|${cfg.model}`, Date.now() + UNSUPPORTED_TTL_MS);
}

const VISION_USER_PROMPT = `Extract the outer building envelope, every individual room/zone, doorway centers, load-bearing structural wall clues, and printed total area (if shown) from this floor plan as strict JSON only:
{"envelope":[minX,minZ,maxX,maxZ],"totalAreaM2":null,"areaKind":null,"rooms":[{"kind":"living|dining|bedroom|kitchen|bathroom|balcony|study|genkan|laundry|courtyard|terrace|other","zone":"indoor|outdoor","label":"中文房间名","bbox":[x1,z1,x2,z2]}],"doors":[{"x":500,"z":420,"kind":"entry|interior"}],"wallClues":[{"a":{"x":120,"z":450},"b":{"x":420,"z":450},"reason":"solid_fill|label|thick|shelter|counterweight"}]}
Strict Rules:
1. Coordinates x (left->right) and z (top->bottom) are integers in 0..1000 across the full image. First anchor "envelope" to the exact outer walls of the apartment, then fill every room strictly inside it.
2. Topology MUST be continuous and airtight: EVERY indoor room must share at least one wall edge with another indoor room (NO floating/detached island rooms and NO unexplained blank voids between rooms). Include transitional hallways, dining areas, foyers, or L-shaped living rooms ("polygon":[{"x":0,"z":0},...]) so all rooms connect seamlessly.
3. Transcribe printed room labels verbatim from the drawing (e.g. "主卧", "次卧", "卧室B", "客厅", "厨房", "卫生间"). Unless explicitly printed as dual kitchens ("中厨"/"西厨"), a residential apartment normally has AT MOST 1 kitchen — NEVER mislabel a bedroom or dining area as a second kitchen.
4. Always classify "zone": mark sunken courtyards (下沉庭院), courtyards/gardens (庭院/私家花园/花园/院子/草坪), outdoor/rooftop/large terraces (室外露台/屋顶露台/大露台), exterior corridors/public lobbies/elevator halls (外廊/架空层/公共走道/公摊/电梯厅) as "zone":"outdoor" (kind "courtyard" or "terrace"). Mark all interior rooms AND attached residential balconies (阳台/开敞阳台/景观阳台/生活阳台, kind "balcony") as "zone":"indoor".
5. Structural walls ("wallClues") follow architectural drawing standards:
   * Solid pure-black filled thick walls / solid black structural columns -> "reason":"solid_fill".
   * White hollow double-line walls / thin light-gray partition walls -> non-load-bearing, DO NOT include in "wallClues".
   * Walls labelled "承重墙/剪力墙/load-bearing" -> "label"; "配重墙" -> "counterweight"; "防空壕/Household Shelter/HS" -> "shelter".
6. Ignore furniture/watermarks/titles. Set totalAreaM2 to any printed area number ("gross" for 建面, "net" for 套内). Return valid JSON only.`;

/**
 * Extract JSON payload from a VLM response, safely stripping closed `<think>...</think>` blocks.
 * If an opening `<think>` has no closing `</think>` (truncated reasoning), refuses to pluck `{...}`
 * from inside the incomplete thought trace and reports `truncatedThink: true`.
 */
export function extractVisionJsonText(raw: string): { json: string; truncatedThink: boolean } {
  // Remove complete <think>...</think> blocks first
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Detect unclosed <think> (reasoning truncated before closing tag)
  if (/<think\b/i.test(cleaned)) {
    return { json: "", truncatedThink: true };
  }
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) cleaned = fence[1].trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return { json: cleaned, truncatedThink: false };
}

function extractJsonText(raw: string): string {
  return extractVisionJsonText(raw).json;
}

function parseFiniteNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const m = v.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function parseNormPt(v: unknown): Pt | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const x = parseFiniteNum(o.x);
  const z = parseFiniteNum(o.z ?? o.y);
  if (x === null || z === null) return null;
  if (x < -20 || x > 1020 || z < -20 || z > 1020) return null;
  return { x: Math.max(0, Math.min(1000, x)), z: Math.max(0, Math.min(1000, z)) };
}

type ParsedRoom = {
  kind: RoomKind;
  label: string;
  isOutdoor: boolean;
  polygon: Pt[];
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number };
  area: number;
};

function removeCollinearPts(pts: Pt[], eps = 1e-4): Pt[] {
  if (pts.length < 3) return pts;
  const dedup: Pt[] = [];
  for (const p of pts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) > eps) dedup.push(p);
  }
  if (dedup.length > 1 && Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].z - dedup[dedup.length - 1].z) <= eps) {
    dedup.pop();
  }
  if (dedup.length < 3) return dedup;
  return dedup.filter((p, i, all) => {
    const a = all[(i + all.length - 1) % all.length];
    const b = all[(i + 1) % all.length];
    const cross = (p.x - a.x) * (b.z - p.z) - (p.z - a.z) * (b.x - p.x);
    return Math.abs(cross) > eps * Math.max(1, Math.hypot(b.x - a.x, b.z - a.z));
  });
}

function bboxOfPoly(poly: Pt[]): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.x > maxX) maxX = p.x;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, minZ, maxX, maxZ };
}

function parseRawRoom(raw: RawVisionRoom): ParsedRoom | null {
  if (!raw || typeof raw !== "object") return null;
  let poly: Pt[] = [];
  if (Array.isArray(raw.polygon) && raw.polygon.length >= 3) {
    poly = raw.polygon.map(parseNormPt).filter((p): p is Pt => p !== null);
  }
  if (poly.length < 3 && raw.bbox) {
    let x1: number | null = null, z1: number | null = null, x2: number | null = null, z2: number | null = null;
    if (Array.isArray(raw.bbox) && raw.bbox.length >= 4) {
      x1 = parseFiniteNum(raw.bbox[0]);
      z1 = parseFiniteNum(raw.bbox[1]);
      x2 = parseFiniteNum(raw.bbox[2]);
      z2 = parseFiniteNum(raw.bbox[3]);
    } else if (typeof raw.bbox === "object") {
      const b = raw.bbox as Record<string, unknown>;
      x1 = parseFiniteNum(b.x1 ?? b.x);
      z1 = parseFiniteNum(b.z1 ?? b.y1 ?? b.y);
      x2 = parseFiniteNum(b.x2 ?? (x1 !== null && b.w !== undefined ? x1 + Number(b.w) : null));
      z2 = parseFiniteNum(b.z2 ?? b.y2 ?? (z1 !== null && b.h !== undefined ? z1 + Number(b.h) : null));
    }
    if (x1 !== null && z1 !== null && x2 !== null && z2 !== null) {
      const a = Math.max(0, Math.min(1000, Math.min(x1, x2)));
      const b = Math.max(0, Math.min(1000, Math.max(x1, x2)));
      const c = Math.max(0, Math.min(1000, Math.min(z1, z2)));
      const d = Math.max(0, Math.min(1000, Math.max(z1, z2)));
      if (b - a >= 10 && d - c >= 10) {
        poly = [
          { x: a, z: c },
          { x: b, z: c },
          { x: b, z: d },
          { x: a, z: d },
        ];
      }
    }
  }
  poly = removeCollinearPts(poly, 0.5);
  if (poly.length < 3) return null;
  const area = polygonArea(poly);
  if (area < 120) return null; // tiny sliver < ~11x11 in 0..1000 space
  const label = typeof raw.label === "string" ? raw.label.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 50) : "";
  const rawKind = typeof raw.kind === "string" ? raw.kind.trim().toLowerCase() : "";
  const rawZone = typeof raw.zone === "string" ? raw.zone.trim().toLowerCase() : undefined;
  let kind: RoomKind = ROOM_KINDS.find((k) => k === rawKind) ?? "other";
  if (kind === "other" && label) {
    kind = roomKind(label);
  }
  const isOutdoor = isOutdoorRoom({ kind, label, zone: rawZone });
  if (isOutdoor && label && (kind === "other" || kind === "balcony")) {
    const inferred = roomKind(label);
    if (inferred === "courtyard" || inferred === "terrace") {
      kind = inferred;
    }
  }
  return { kind, label, isOutdoor, polygon: poly, bbox: bboxOfPoly(poly), area };
}

/**
 * 1D clustering with capped diameter so adjacent wall lines within `tol` snap together
 * without chain-collapsing narrow hallways.
 */
function cluster1D(values: number[], tol: number): Map<number, number> {
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [];
  const maxSpread = tol * 1.65;

  for (const v of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && v - last[last.length - 1] <= tol && v - last[0] <= maxSpread) {
      last.push(v);
    } else {
      clusters.push([v]);
    }
  }

  const mapping = new Map<number, number>();
  for (const c of clusters) {
    // Use median / mean rounded to 0.5 in 0..1000 space
    const avg = c.reduce((s, x) => s + x, 0) / c.length;
    const rep = Math.round(avg * 2) / 2;
    for (const v of c) mapping.set(v, rep);
  }
  return mapping;
}

/**
 * Trace outer boundary polygon(s) of a set of occupied cells on a rectilinear grid (xs[0..nx], zs[0..nz]).
 * Returns the largest connected orthogonal boundary loop in normalized coordinates.
 */
function traceGridCellsBoundary(
  cells: Array<[number, number]>,
  nx: number,
  nz: number,
  xs: number[],
  zs: number[],
): Pt[] {
  if (!cells.length) return [];
  const occ = new Uint8Array(nx * nz);
  for (const [ix, iz] of cells) occ[iz * nx + ix] = 1;

  // Keep only the largest 4-connected component so a room never fragments into disconnected pieces
  const seen = new Uint8Array(nx * nz);
  let bestComp: number[] = [];
  let bestArea = 0;
  for (const [ix, iz] of cells) {
    const start = iz * nx + ix;
    if (seen[start]) continue;
    const q = [start];
    seen[start] = 1;
    let compArea = 0;
    for (let head = 0; head < q.length; head++) {
      const cur = q[head];
      const cx = cur % nx;
      const cz = (cur - cx) / nx;
      compArea += (xs[cx + 1] - xs[cx]) * (zs[cz + 1] - zs[cz]);
      const nbs: number[] = [];
      if (cx > 0) nbs.push(cur - 1);
      if (cx + 1 < nx) nbs.push(cur + 1);
      if (cz > 0) nbs.push(cur - nx);
      if (cz + 1 < nz) nbs.push(cur + nx);
      for (const n of nbs) {
        if (occ[n] && !seen[n]) {
          seen[n] = 1;
          q.push(n);
        }
      }
    }
    if (compArea > bestArea) {
      bestArea = compArea;
      bestComp = q;
    }
  }

  const mask = new Uint8Array(nx * nz);
  for (const idx of bestComp) mask[idx] = 1;

  const stride = nx + 1;
  const edges = new Map<number, number[]>();
  const addEdge = (from: number, to: number) => {
    const list = edges.get(from);
    if (list) list.push(to);
    else edges.set(from, [to]);
  };

  for (const idx of bestComp) {
    const ix = idx % nx;
    const iz = (idx - ix) / nx;
    const v = iz * stride + ix;
    if (iz === 0 || !mask[idx - nx]) addEdge(v, v + 1);
    if (ix + 1 >= nx || !mask[idx + 1]) addEdge(v + 1, v + 1 + stride);
    if (iz + 1 >= nz || !mask[idx + nx]) addEdge(v + 1 + stride, v + stride);
    if (ix === 0 || !mask[idx - 1]) addEdge(v + stride, v);
  }

  let largest: Pt[] = [];
  let maxLoopArea = 0;
  while (edges.size > 0) {
    const first = edges.keys().next().value!;
    const loop: Pt[] = [];
    let cur = first;
    let guard = 0;
    do {
      const vx = cur % stride;
      const vz = (cur - vx) / stride;
      loop.push({ x: xs[vx], z: zs[vz] });
      const nexts = edges.get(cur);
      if (!nexts || !nexts.length) break;
      // Prefer right-turn / clean non-crossing continuation at pinch vertices (degree 2)
      const next = nexts.pop()!;
      if (!nexts.length) edges.delete(cur);
      cur = next;
      guard++;
    } while (cur !== first && guard < 1000);
    if (cur === first && loop.length >= 3) {
      const a = polygonArea(loop);
      if (a > maxLoopArea) {
        maxLoopArea = a;
        largest = loop;
      }
    }
  }

  return removeCollinearPts(largest, 0.25);
}

/**
 * Pure geometric orthogonal snap stitcher for VLM floorplan predictions.
 * - Eliminates wrapper/duplicate rooms
 * - 1D X/Z axis clustering snaps drifted edges to shared walls
 * - Rectilinear grid ownership guarantees zero overlaps & auto-carves L-shaped rooms
 * - Projects doors accurately onto shared interior walls or exterior entry walls
 * - Scales by explicit width, user target area, or printed drawing area
 */
export function stitchVisionFloorplan(
  raw: RawVisionResponse,
  opts: StitchVisionOptions,
): ImportedFloorplan {
  if (!raw || !Array.isArray(raw.rooms) || !raw.rooms.length) {
    throw new Error("No usable rooms in the vision response.");
  }

  let parsed = raw.rooms
    .slice(0, 48)
    .map(parseRawRoom)
    .filter((r): r is ParsedRoom => r !== null);
  if (!parsed.length) {
    throw new Error("No valid room outlines in the vision response.");
  }

  // Drop redundant whole-apartment wrapper boxes (a room that encloses >= 2 other rooms covering >= 65% of its area)
  if (parsed.length >= 3) {
    parsed = parsed.filter((cand, i) => {
      let coveredArea = 0;
      let enclosedCount = 0;
      for (let j = 0; j < parsed.length; j++) {
        if (i === j) continue;
        const other = parsed[j];
        const ox1 = Math.max(cand.bbox.minX, other.bbox.minX);
        const oz1 = Math.max(cand.bbox.minZ, other.bbox.minZ);
        const ox2 = Math.min(cand.bbox.maxX, other.bbox.maxX);
        const oz2 = Math.min(cand.bbox.maxZ, other.bbox.maxZ);
        if (ox2 > ox1 && oz2 > oz1) {
          const inter = (ox2 - ox1) * (oz2 - oz1);
          if (inter >= other.area * 0.78) {
            enclosedCount++;
            coveredArea += other.area;
          }
        }
      }
      return !(enclosedCount >= 2 && coveredArea >= cand.area * 0.65);
    });
  }

  // Compute overall span in normalized 0..1000 space
  const rawXs = parsed.flatMap((r) => r.polygon.map((p) => p.x));
  const rawZs = parsed.flatMap((r) => r.polygon.map((p) => p.z));
  const rawSpanX = Math.max(...rawXs) - Math.min(...rawXs);
  const rawSpanZ = Math.max(...rawZs) - Math.min(...rawZs);
  if (rawSpanX < 40 || rawSpanZ < 40) {
    throw new Error("Vision floorplan span is too small.");
  }

  // Optional CV Manhattan Wall Peak Snapping: pull drifted VLM edges onto real pixel wall lines first
  if (opts.cvWallPeaks && (opts.cvWallPeaks.xs.length > 0 || opts.cvWallPeaks.zs.length > 0)) {
    const peakTolX = Math.max(14, Math.min(34, rawSpanX * 0.032));
    const peakTolZ = Math.max(14, Math.min(34, rawSpanZ * 0.032));
    const snapValToPeaks = (v: number, peaks: number[], tol: number): number => {
      let best = v;
      let bestD = tol;
      for (const pk of peaks) {
        const d = Math.abs(v - pk);
        if (d < bestD) {
          bestD = d;
          best = pk;
        }
      }
      return best;
    };
    parsed = parsed
      .map((r) => {
        const snappedPoly = removeCollinearPts(
          r.polygon.map((p) => ({
            x: opts.cvWallPeaks!.xs.length ? snapValToPeaks(p.x, opts.cvWallPeaks!.xs, peakTolX) : p.x,
            z: opts.cvWallPeaks!.zs.length ? snapValToPeaks(p.z, opts.cvWallPeaks!.zs, peakTolZ) : p.z,
          })),
          0.5,
        );
        const area = polygonArea(snappedPoly);
        return snappedPoly.length >= 3 && area >= 120
          ? { ...r, polygon: snappedPoly, area, bbox: bboxOfPoly(snappedPoly) }
          : r;
      });
  }

  const allXs = parsed.flatMap((r) => r.polygon.map((p) => p.x));
  const allZs = parsed.flatMap((r) => r.polygon.map((p) => p.z));
  const spanX = Math.max(...allXs) - Math.min(...allXs);
  const spanZ = Math.max(...allZs) - Math.min(...allZs);
  if (spanX < 40 || spanZ < 40) {
    throw new Error("Vision floorplan span is too small.");
  }

  // 1D X/Z axis clustering (snaps 3%–5% drifted edges to exact shared wall coordinates)
  const tolX = Math.max(16, Math.min(52, spanX * 0.045));
  const tolZ = Math.max(16, Math.min(52, spanZ * 0.045));
  const snapX = cluster1D(allXs, tolX);
  const snapZ = cluster1D(allZs, tolZ);

  const snappedRooms = parsed
    .map((r) => {
      const poly = removeCollinearPts(
        r.polygon.map((p) => ({
          x: snapX.get(p.x) ?? p.x,
          z: snapZ.get(p.z) ?? p.z,
        })),
        0.5,
      );
      return { ...r, polygon: poly, area: polygonArea(poly), bbox: bboxOfPoly(poly) };
    })
    .filter((r) => r.polygon.length >= 3 && r.area >= 150);

  if (!snappedRooms.length) {
    throw new Error("All rooms collapsed during orthogonal snapping.");
  }

  // Deduplicate near-identical rooms (IoU > 0.75)
  const deduped: ParsedRoom[] = [];
  for (const room of snappedRooms) {
    const dupIdx = deduped.findIndex((existing) => {
      const ox1 = Math.max(existing.bbox.minX, room.bbox.minX);
      const oz1 = Math.max(existing.bbox.minZ, room.bbox.minZ);
      const ox2 = Math.min(existing.bbox.maxX, room.bbox.maxX);
      const oz2 = Math.min(existing.bbox.maxZ, room.bbox.maxZ);
      if (ox2 <= ox1 || oz2 <= oz1) return false;
      const inter = (ox2 - ox1) * (oz2 - oz1);
      const union = existing.area + room.area - inter;
      return union > 0 && inter / union > 0.75;
    });
    if (dupIdx < 0) {
      deduped.push(room);
    } else if (deduped[dupIdx].kind === "other" && room.kind !== "other") {
      deduped[dupIdx] = room;
    }
  }

  // Build rectilinear grid from unique snapped X and Z coordinates
  const uniqueSorted = (vals: number[]) =>
    [...new Set(vals)].sort((a, b) => a - b).filter((v, i, arr) => i === 0 || v - arr[i - 1] > 1);
  const xs = uniqueSorted(deduped.flatMap((r) => r.polygon.map((p) => p.x)));
  const zs = uniqueSorted(deduped.flatMap((r) => r.polygon.map((p) => p.z)));
  const nx = xs.length - 1;
  const nz = zs.length - 1;

  // Assign each grid cell to at most ONE room (smaller/more-specific room wins overlaps)
  const roomCells: Array<Array<[number, number]>> = deduped.map(() => []);
  const centroids = deduped.map((r) => ({
    x: (r.bbox.minX + r.bbox.maxX) / 2,
    z: (r.bbox.minZ + r.bbox.maxZ) / 2,
  }));

  if (nx >= 1 && nz >= 1 && nx <= 80 && nz <= 80) {
    for (let iz = 0; iz < nz; iz++) {
      const cz = (zs[iz] + zs[iz + 1]) / 2;
      for (let ix = 0; ix < nx; ix++) {
        const cx = (xs[ix] + xs[ix + 1]) / 2;
        let winner = -1;
        for (let rIdx = 0; rIdx < deduped.length; rIdx++) {
          const r = deduped[rIdx];
          if (cx < r.bbox.minX || cx > r.bbox.maxX || cz < r.bbox.minZ || cz > r.bbox.maxZ) continue;
          if (!pointInPolygon({ x: cx, z: cz }, r.polygon)) continue;
          if (winner < 0) {
            winner = rIdx;
          } else {
            // Indoor rooms strictly take precedence over outdoor zones (e.g. protruding balcony vs courtyard bbox)
            const winOut = deduped[winner].isOutdoor;
            const curOut = r.isOutdoor;
            if (winOut && !curOut) {
              winner = rIdx;
            } else if (!winOut && curOut) {
              // keep indoor winner
            } else {
              // Prefer smaller area room (e.g. bathroom tucked in L-shaped living corner);
              // if similar area, prefer room whose center is closer
              const aWin = deduped[winner].area;
              const aCur = r.area;
              if (aCur < aWin * 0.85) {
                winner = rIdx;
              } else if (aWin >= aCur * 0.85) {
                const dWin = Math.hypot(cx - centroids[winner].x, cz - centroids[winner].z);
                const dCur = Math.hypot(cx - centroids[rIdx].x, cz - centroids[rIdx].z);
                if (dCur < dWin) winner = rIdx;
              }
            }
          }
        }
        if (winner >= 0) roomCells[winner].push([ix, iz]);
      }
    }
  }

  // Reconstruct clean orthogonal non-overlapping room polygons from owned grid cells
  let stitchedRooms = deduped
    .map((r, idx) => {
      const poly = traceGridCellsBoundary(roomCells[idx], nx, nz, xs, zs);
      return {
        kind: r.kind,
        label: r.label,
        isOutdoor: r.isOutdoor,
        polygon: poly,
        area: polygonArea(poly),
      };
    })
    .filter((r) => r.polygon.length >= 3 && r.area >= 200);

  // Guard against rare hole-in-outer-loop overlap (an island room completely surrounded by another room)
  const isStrictInside = (p: Pt, poly: Pt[]) =>
    pointInPolygon(p, poly) &&
    poly.every((q, k) => distanceToEdge(p, q, poly[(k + 1) % poly.length]) > 0.5);
  stitchedRooms = stitchedRooms.filter((r, i) => {
    const center = {
      x: r.polygon.reduce((s, p) => s + p.x, 0) / r.polygon.length,
      z: r.polygon.reduce((s, p) => s + p.z, 0) / r.polygon.length,
    };
    const enclosedBy = stitchedRooms.findIndex((other, j) => j !== i && other.area > r.area && isStrictInside(center, other.polygon));
    return enclosedBy < 0;
  });

  if (!stitchedRooms.length) {
    throw new Error("No non-overlapping rooms survived stitching.");
  }

  // Partition indoor vs outdoor zones: exclude outdoor zones (courtyard, garden, lawn, terrace, public corridors)
  // from plan.rooms by default while keeping indoor rooms & attached balconies intact.
  const indoorStitched = stitchedRooms.filter((r) => !r.isOutdoor);
  const outdoorStitched = stitchedRooms.filter((r) => r.isOutdoor);
  const shouldFilterOutdoor = !opts.includeOutdoor && indoorStitched.length > 0;
  let keptStitched = shouldFilterOutdoor ? indoorStitched : stitchedRooms;
  const excludedStitched = shouldFilterOutdoor ? outdoorStitched : [];

  // Limit active rooms to 36 (sorted by area descending if ever exceeded)
  if (keptStitched.length > 36) {
    keptStitched = keptStitched.sort((a, b) => b.area - a.area).slice(0, 36);
  }

  // Compute normalized bounds strictly from active (pure indoor by default) stitched rooms
  // so 0-based coordinates and sourceCrop align 100% pixel-accurately with the original underlay image.
  const finalXs = keptStitched.flatMap((r) => r.polygon.map((p) => p.x));
  const finalZs = keptStitched.flatMap((r) => r.polygon.map((p) => p.z));
  const minX = Math.min(...finalXs);
  const maxX = Math.max(...finalXs);
  const minZ = Math.min(...finalZs);
  const maxZ = Math.max(...finalZs);
  const normW = Math.max(1, maxX - minX);
  const normH = Math.max(1, maxZ - minZ);

  // Base metric conversion using fallbackWidthMetres (will be refined by printed area or targetAreaM2 below)
  const baseWidthM = opts.explicitWidthMetres ?? opts.fallbackWidthMetres;
  let scale = baseWidthM / normW;
  const aspect = Number.isFinite(opts.aspect) && opts.aspect > 0.1 && opts.aspect < 10 ? opts.aspect : 1;

  // Check if VLM detected a printed total area on the drawing
  const rawPrintedArea = parseFiniteNum(raw.totalAreaM2);
  const detectedAreaM2 =
    rawPrintedArea !== null && rawPrintedArea >= 12 && rawPrintedArea <= 1200 ? rawPrintedArea : undefined;

  // Determine desired total interior area when no explicit width was given by user
  const desiredAreaM2 = opts.explicitWidthMetres
    ? undefined
    : opts.targetAreaM2 ??
      (detectedAreaM2
        ? raw.areaKind === "net"
          ? detectedAreaM2
          : Math.round(detectedAreaM2 * 0.85 * 10) / 10
        : undefined);

  if (desiredAreaM2 && desiredAreaM2 >= 10 && desiredAreaM2 <= 1500) {
    const totalMetricArea = keptStitched.reduce((sum, r) => sum + r.area * scale * (scale * aspect), 0);
    const indoorMetricArea = indoorStitched.reduce((sum, r) => sum + r.area * scale * (scale * aspect), 0);
    const rawMetricArea =
      indoorMetricArea > 0.5 && indoorMetricArea >= totalMetricArea * 0.25 ? indoorMetricArea : totalMetricArea;
    if (rawMetricArea > 0.5) {
      const k = Math.max(0.25, Math.min(4.5, Math.sqrt(desiredAreaM2 / rawMetricArea)));
      scale *= k;
    }
  }

  const toMetric = (p: Pt): Pt => ({
    x: Math.round((p.x - minX) * scale * 1000) / 1000,
    z: Math.round((p.z - minZ) * scale * aspect * 1000) / 1000,
  });

  const metricRooms = keptStitched.map((r) => ({
    kind: r.kind,
    label: r.label,
    polygon: r.polygon.map(toMetric),
  }));

  const excludedMetricRooms = excludedStitched.map((r) => ({
    kind: r.kind,
    label: r.label,
    polygon: r.polygon.map(toMetric),
  }));

  // Build wall edge catalog from active (indoor) rooms to classify shared interior vs exterior walls
  type EdgeInfo = { a: Pt; b: Pt; shared: boolean };
  const allEdges: EdgeInfo[] = [];
  for (let i = 0; i < metricRooms.length; i++) {
    const poly = metricRooms[i].polygon;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) continue;
      // Check if another room shares overlap along this collinear segment
      let shared = false;
      for (let j = 0; j < metricRooms.length && !shared; j++) {
        if (j === i) continue;
        const other = metricRooms[j].polygon;
        for (let m = 0; m < other.length; m++) {
          const c = other[m];
          const d = other[(m + 1) % other.length];
          const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
          if (distanceToEdge(mid, c, d) < 0.08) {
            shared = true;
            break;
          }
          const midO = { x: (c.x + d.x) / 2, z: (c.z + d.z) / 2 };
          if (distanceToEdge(midO, a, b) < 0.08) {
            shared = true;
            break;
          }
        }
      }
      allEdges.push({ a, b, shared });
    }
  }

  // Catalog exterior-only edges of excluded outdoor zones (edges NOT touching any indoor wall)
  const outdoorOnlyEdges: Array<{ a: Pt; b: Pt }> = [];
  for (const r of excludedMetricRooms) {
    const poly = r.polygon;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % poly.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) continue;
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const touchesIndoor = allEdges.some((e) => distanceToEdge(mid, e.a, e.b) < 0.16);
      if (!touchesIndoor) {
        outdoorOnlyEdges.push({ a, b });
      }
    }
  }

  const projectOntoEdges = (
    mp: Pt,
    edges: Array<{ a: Pt; b: Pt; shared?: boolean }>,
    maxDist: number,
    preferExterior?: boolean,
  ): { pt: Pt; rawDist: number } | null => {
    let bestPt: Pt | null = null;
    let bestRawDist = Infinity;
    let bestScore = Infinity;
    for (const edge of edges) {
      const dx = edge.b.x - edge.a.x;
      const dz = edge.b.z - edge.a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      let t = ((mp.x - edge.a.x) * dx + (mp.z - edge.a.z) * dz) / (len * len);
      const margin = Math.min(0.28 / len, 0.35);
      t = Math.max(margin, Math.min(1 - margin, t));
      const proj = { x: edge.a.x + dx * t, z: edge.a.z + dz * t };
      const dist = Math.hypot(mp.x - proj.x, mp.z - proj.z);
      if (dist > maxDist) continue;
      const bonus =
        preferExterior === undefined
          ? 0
          : preferExterior
            ? edge.shared
              ? 0.18
              : 0
            : edge.shared
              ? 0
              : 0.18;
      const score = dist + bonus;
      if (score < bestScore) {
        bestScore = score;
        bestRawDist = dist;
        bestPt = { x: Math.round(proj.x * 1000) / 1000, z: Math.round(proj.z * 1000) / 1000 };
      }
    }
    return bestPt ? { pt: bestPt, rawDist: bestRawDist } : null;
  };

  const snappedDoors: Pt[] = [];
  const excludedOutdoorDoors: Pt[] = [];
  if (Array.isArray(raw.doors)) {
    for (const d of raw.doors.slice(0, 72)) {
      const norm = parseNormPt(d);
      if (!norm) continue;
      const mp = toMetric(norm);
      const preferExterior = d.kind === "entry";
      const indoorHit = projectOntoEdges(mp, allEdges, 0.95, preferExterior);

      if (outdoorOnlyEdges.length > 0) {
        const outdoorHit = projectOntoEdges(mp, outdoorOnlyEdges, 0.95);
        // Drop doors that belong strictly to an outdoor perimeter (far from indoor walls / closer to garden fence)
        if (
          outdoorHit &&
          (!indoorHit || (indoorHit.rawDist > 0.25 && outdoorHit.rawDist + 0.15 < indoorHit.rawDist))
        ) {
          if (!excludedOutdoorDoors.some((p) => Math.hypot(p.x - outdoorHit.pt.x, p.z - outdoorHit.pt.z) < 0.45)) {
            excludedOutdoorDoors.push(outdoorHit.pt);
          }
          continue;
        }
      }

      if (indoorHit && !snappedDoors.some((p) => Math.hypot(p.x - indoorHit.pt.x, p.z - indoorHit.pt.z) < 0.45)) {
        snappedDoors.push(indoorHit.pt);
      }
    }
  }

  const normalizeClueReason = (rawReason: unknown): WallClue["reason"] | null => {
    if (typeof rawReason !== "string") return null;
    const norm = rawReason.trim().toLowerCase();
    if (norm === "solid_fill" || norm === "solid" || norm === "shear" || norm === "load_bearing" || norm === "bearing") {
      return "solid_fill";
    }
    if (norm === "shelter" || norm === "household_shelter" || norm === "bomb_shelter" || norm === "hs") {
      return "shelter";
    }
    if (norm === "counterweight" || norm === "balcony_counterweight" || norm === "parapet") {
      return "counterweight";
    }
    if (norm === "label") return "label";
    if (norm === "thick") return "thick";
    return null;
  };

  const snapClueToWallEdge = (a: Pt, b: Pt): { a: Pt; b: Pt } | null => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return null;
    const ux = dx / len;
    const uz = dz / len;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };

    let bestEdge: EdgeInfo | null = null;
    let bestScore = Infinity;
    for (const edge of allEdges) {
      const edx = edge.b.x - edge.a.x;
      const edz = edge.b.z - edge.a.z;
      const elen = Math.hypot(edx, edz);
      if (elen < 0.25) continue;
      const eux = edx / elen;
      const euz = edz / elen;
      const cos = Math.abs(ux * eux + uz * euz);
      if (cos < 0.85) continue;
      const dist = distanceToEdge(mid, edge.a, edge.b);
      if (dist > 0.65) continue;
      // Prefer shared interior edges slightly when equidistant so interior shear walls snap cleanly
      const score = dist + (edge.shared ? 0 : 0.04);
      if (score < bestScore) {
        bestScore = score;
        bestEdge = edge;
      }
    }
    // Never keep floating unsnapped structural clues in empty space — treat them as missed-room evidence!
    if (!bestEdge) return null;

    const edx = bestEdge.b.x - bestEdge.a.x;
    const edz = bestEdge.b.z - bestEdge.a.z;
    const elen = Math.hypot(edx, edz) || 1;
    const eux = edx / elen;
    const euz = edz / elen;
    const ta = Math.max(0, Math.min(elen, (a.x - bestEdge.a.x) * eux + (a.z - bestEdge.a.z) * euz));
    const tb = Math.max(0, Math.min(elen, (b.x - bestEdge.a.x) * eux + (b.z - bestEdge.a.z) * euz));
    const lo = Math.min(ta, tb);
    const hi = Math.max(ta, tb);
    if (hi - lo < 0.25) return { a: bestEdge.a, b: bestEdge.b };
    const snapA: Pt = {
      x: Math.round((bestEdge.a.x + eux * lo) * 1000) / 1000,
      z: Math.round((bestEdge.a.z + euz * lo) * 1000) / 1000,
    };
    const snapB: Pt = {
      x: Math.round((bestEdge.a.x + eux * hi) * 1000) / 1000,
      z: Math.round((bestEdge.a.z + euz * hi) * 1000) / 1000,
    };
    return { a: snapA, b: snapB };
  };

  const wallClues: WallClue[] = [];
  let orphanWallCluesCount = 0;
  if (Array.isArray(raw.wallClues)) {
    for (const entry of raw.wallClues.slice(0, 140)) {
      if (!entry || typeof entry !== "object") continue;
      const reason = normalizeClueReason(entry.reason);
      if (!reason) continue;
      const pa = parseNormPt(entry.a);
      const pb = parseNormPt(entry.b);
      if (!pa || !pb) continue;
      const a = toMetric(pa);
      const b = toMetric(pb);
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.25) continue;
      const snapped = snapClueToWallEdge(a, b);
      if (!snapped) {
        // Ignore clues strictly on excluded outdoor perimeters, count all others as orphan structural walls
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        const onOutdoor = outdoorOnlyEdges.some((e) => distanceToEdge(mid, e.a, e.b) < 0.65);
        if (!onOutdoor) {
          orphanWallCluesCount++;
          opts.orphanCluesOut?.push({ a, b });
        }
        continue;
      }
      if (Math.hypot(snapped.b.x - snapped.a.x, snapped.b.z - snapped.a.z) < 0.25) continue;
      const dup = wallClues.some(
        (c) =>
          c.reason === reason &&
          ((Math.hypot(c.a.x - snapped.a.x, c.a.z - snapped.a.z) < 0.2 &&
            Math.hypot(c.b.x - snapped.b.x, c.b.z - snapped.b.z) < 0.2) ||
            (Math.hypot(c.a.x - snapped.b.x, c.a.z - snapped.b.z) < 0.2 &&
              Math.hypot(c.b.x - snapped.a.x, c.b.z - snapped.a.z) < 0.2)),
      );
      if (!dup) {
        wallClues.push({ a: snapped.a, b: snapped.b, reason });
      }
    }
  }

  const excludedOutdoor: ExcludedOutdoorZone[] = excludedMetricRooms
    .map((r, i): ExcludedOutdoorZone | null => {
      const area = Math.round(polygonArea(r.polygon) * 10) / 10;
      if (area < 0.4 || area > 1000) return null;
      const idx = i + 1;
      const nameObj = buildRoomLabelName(r.kind, r.label, idx);
      return {
        name: r.label || nameObj["zh-Hans"],
        kind: r.kind,
        area,
        room: {
          id: `outdoor-${idx}`,
          kind: r.kind,
          area,
          polygon: r.polygon,
          importLabel: r.label || undefined,
          name: nameObj,
        },
      };
    })
    .filter((entry): entry is ExcludedOutdoorZone => entry !== null);

  // Compute sourceCrop back in original uploaded image [0..1] coords strictly for active rooms
  const trim = opts.trimBox ?? { x: 0, y: 0, w: 1, h: 1 };
  const sourceCrop: NormalizedCropBox = {
    x: trim.x + (minX / 1000) * trim.w,
    y: trim.y + (minZ / 1000) * trim.h,
    w: (normW / 1000) * trim.w,
    h: (normH / 1000) * trim.h,
  };

  // Compare full stitched bounding box (including excluded outdoor if any) against CV wall backbone bounds
  let cvBoundsMismatchRatio: number | undefined;
  if (opts.cvMainBounds && opts.cvMainBounds.w > 0.1 && opts.cvMainBounds.h > 0.1) {
    const allStitchedXs = stitchedRooms.flatMap((r) => r.polygon.map((p) => p.x));
    const allStitchedZs = stitchedRooms.flatMap((r) => r.polygon.map((p) => p.z));
    const allCrop: NormalizedCropBox = {
      x: trim.x + (Math.min(...allStitchedXs) / 1000) * trim.w,
      y: trim.y + (Math.min(...allStitchedZs) / 1000) * trim.h,
      w: ((Math.max(...allStitchedXs) - Math.min(...allStitchedXs)) / 1000) * trim.w,
      h: ((Math.max(...allStitchedZs) - Math.min(...allStitchedZs)) / 1000) * trim.h,
    };
    const cv = opts.cvMainBounds;
    const ox1 = Math.max(allCrop.x, cv.x);
    const oy1 = Math.max(allCrop.y, cv.y);
    const ox2 = Math.min(allCrop.x + allCrop.w, cv.x + cv.w);
    const oy2 = Math.min(allCrop.y + allCrop.h, cv.y + cv.h);
    const inter = ox2 > ox1 && oy2 > oy1 ? (ox2 - ox1) * (oy2 - oy1) : 0;
    const union = allCrop.w * allCrop.h + cv.w * cv.h - inter;
    const iou = union > 0 ? inter / union : 0;
    // Also compare indoor-only crop against CV in case CV excluded outdoor garden foliage
    const ix1 = Math.max(sourceCrop.x, cv.x);
    const iy1 = Math.max(sourceCrop.y, cv.y);
    const ix2 = Math.min(sourceCrop.x + sourceCrop.w, cv.x + cv.w);
    const iy2 = Math.min(sourceCrop.y + sourceCrop.h, cv.y + cv.h);
    const iInter = ix2 > ix1 && iy2 > iy1 ? (ix2 - ix1) * (iy2 - iy1) : 0;
    const iUnion = sourceCrop.w * sourceCrop.h + cv.w * cv.h - iInter;
    const iIou = iUnion > 0 ? iInter / iUnion : 0;
    const bestIou = Math.max(iou, iIou);
    cvBoundsMismatchRatio = Math.round((1 - bestIou) * 1000) / 1000;
  }

  const prelimPlan = validateImportedPlan({
    format: opts.format,
    rooms: metricRooms,
    doors: snappedDoors,
    wallClues,
    recognition: {
      engine: "vision_ai",
      confidence: "high",
      sourceCrop,
      ...(detectedAreaM2 ? { detectedAreaM2 } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(excludedOutdoor.length > 0 ? { excludedOutdoor } : {}),
      ...(excludedOutdoorDoors.length > 0 ? { excludedOutdoorDoors } : {}),
    },
  });

  const quality = evaluateFloorplanQuality(prelimPlan.rooms, prelimPlan.bounds, {
    adjacencyGapTolM: 0.08,
    minSharedEdgeM: 0.35,
    orphanWallCluesCount,
    cvBoundsMismatchRatio,
  });

  return {
    ...prelimPlan,
    recognition: {
      ...prelimPlan.recognition!,
      confidence: quality.confidence,
      connectedComponents: quality.connectedComponents,
      ...(quality.isolatedRoomIds.length > 0 ? { isolatedRoomIds: quality.isolatedRoomIds } : {}),
      ...(orphanWallCluesCount > 0 ? { orphanWallCluesCount } : {}),
      bboxFillRatio: quality.bboxFillRatio,
      ...(quality.issues.length > 0 ? { issues: quality.issues } : {}),
    },
  };
}

/**
 * Score a recognized plan so multi-attempt self-check retries and CV-VLM arbitration pick the highest quality topology.
 */
export function scoreRecognizedFloorplan(plan: ImportedFloorplan): number {
  const rec = plan.recognition;
  let score = 100;
  const comps = rec?.connectedComponents ?? 1;
  if (comps > 1) score -= 55 + (comps - 2) * 20;
  score -= (rec?.isolatedRoomIds?.length ?? 0) * 15;
  score -= (rec?.orphanWallCluesCount ?? 0) * 18;
  for (const issue of rec?.issues ?? []) {
    if (issue.code === "cv_fallback_used") continue;
    score -= issue.severity === "error" ? 25 : 10;
  }
  const fill = rec?.bboxFillRatio ?? 0.8;
  score += Math.min(20, Math.round(fill * 20));
  if (plan.rooms.length >= 3) score += 8;
  if (plan.rooms.length <= 1) score -= 35;
  return score;
}

/**
 * Fuse deterministic connected CV polygons (`cvPlan`) with semantic room labels from VLM (`vlmPlan`).
 * Transfers Chinese/English labels & room kinds via normalized original-image coordinates while preventing
 * accidental duplicate kitchen labels, preserving pixel-accurate CV geometry and doors.
 */
export function fuseCvGeometryWithVlmLabels(
  cvPlan: ImportedFloorplan,
  vlmPlan: ImportedFloorplan,
): ImportedFloorplan {
  const toOrigNorm = (
    p: Pt,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    crop?: NormalizedCropBox,
  ): Pt => {
    const bw = Math.max(0.5, bounds.maxX - bounds.minX);
    const bh = Math.max(0.5, bounds.maxZ - bounds.minZ);
    const nx = (p.x - bounds.minX) / bw;
    const nz = (p.z - bounds.minZ) / bh;
    if (!crop) return { x: nx, z: nz };
    return { x: crop.x + nx * crop.w, z: crop.y + nz * crop.h };
  };

  const vlmNormRooms = vlmPlan.rooms.map((r) => {
    const poly = r.polygon.map((p) => toOrigNorm(p, vlmPlan.bounds, vlmPlan.recognition?.sourceCrop));
    const center = toOrigNorm(roomInterior(r.polygon), vlmPlan.bounds, vlmPlan.recognition?.sourceCrop);
    return {
      room: r,
      poly,
      center,
      normArea: polygonArea(poly),
    };
  });

  let assignedKitchen = false;
  const dualKitchenRe = /中厨|西厨|中西厨|wet\s*kitchen|dry\s*kitchen/i;

  const fusedRooms = cvPlan.rooms.map((cvRoom) => {
    const cvCenter = toOrigNorm(roomInterior(cvRoom.polygon), cvPlan.bounds, cvPlan.recognition?.sourceCrop);
    // 1. Prefer VLM room whose normalized polygon strictly contains the CV room centroid (smallest area wins)
    const containing = vlmNormRooms
      .filter((v) => pointInPolygon(cvCenter, v.poly))
      .sort((a, b) => a.normArea - b.normArea);

    let matched = containing[0]?.room ?? null;

    // 2. Otherwise fall back to nearest VLM room centroid within 14% of image span
    if (!matched) {
      let bestDist = 0.14;
      for (const v of vlmNormRooms) {
        const d = Math.hypot(cvCenter.x - v.center.x, cvCenter.z - v.center.z);
        if (d < bestDist) {
          bestDist = d;
          matched = v.room;
        }
      }
    }

    let kind = matched?.kind ?? cvRoom.kind;
    let label = matched?.importLabel ?? (matched ? matched.name["zh-Hans"] : "");

    // Guard against transferring a duplicate hallucinated kitchen onto a second CV room
    if (kind === "kitchen") {
      if (assignedKitchen && !dualKitchenRe.test(label)) {
        kind = cvRoom.kind !== "kitchen" ? cvRoom.kind : cvRoom.area >= 9 ? "bedroom" : "other";
        label = "";
      } else {
        assignedKitchen = true;
      }
    }

    return {
      kind,
      label,
      polygon: cvRoom.polygon,
    };
  });

  const prelim = validateImportedPlan({
    format: cvPlan.format,
    rooms: fusedRooms,
    doors: cvPlan.doors.map((d) => ({ x: d.x, z: d.z })),
    wallClues: cvPlan.wallClues,
    scaleProvenance: cvPlan.scaleProvenance,
    recognition: {
      engine: "cv_vlm_hybrid",
      confidence: "medium",
      sourceCrop: cvPlan.recognition?.sourceCrop,
      ...(vlmPlan.recognition?.detectedAreaM2 ? { detectedAreaM2: vlmPlan.recognition.detectedAreaM2 } : {}),
      ...(vlmPlan.recognition?.model ? { model: vlmPlan.recognition.model } : {}),
      ...(cvPlan.recognition?.excludedOutdoor ? { excludedOutdoor: cvPlan.recognition.excludedOutdoor } : {}),
      ...(cvPlan.recognition?.excludedOutdoorDoors ? { excludedOutdoorDoors: cvPlan.recognition.excludedOutdoorDoors } : {}),
      note: "已结合本地墙体几何骨架与 AI 房间语义标签，确保户型连通不断裂。",
    },
  });

  const quality = evaluateFloorplanQuality(prelim.rooms, prelim.bounds, {
    adjacencyGapTolM: 0.45,
    minSharedEdgeM: 0.35,
    cvFallbackUsed: true,
  });

  return {
    ...prelim,
    recognition: {
      ...prelim.recognition!,
      confidence: quality.confidence,
      connectedComponents: quality.connectedComponents,
      ...(quality.isolatedRoomIds.length > 0 ? { isolatedRoomIds: quality.isolatedRoomIds } : {}),
      bboxFillRatio: quality.bboxFillRatio,
      issues: quality.issues,
    },
  };
}

/**
 * Prepare a clean, EXIF-oriented, CV-pre-cropped <=1536px JPEG for VLM consumption,
 * preserving the exact trim crop mapping back to the original uploaded image and
 * projecting CV Manhattan wall peaks into the cropped VLM 0..1000 space.
 */
export async function prepareImageForVision(
  bytes: Buffer,
  cvStructure?: RasterStructureAnalysis | null,
): Promise<{
  jpeg: Buffer;
  aspect: number;
  trimBox: NormalizedCropBox;
  cvWallPeaks?: { xs: number[]; zs: number[] };
  appliedCvCrop: boolean;
}> {
  const base = sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" });
  const { data: orientedPng, info: origInfo } = await base.clone().png().toBuffer({ resolveWithObject: true });
  const origW = Math.max(1, origInfo.width);
  const origH = Math.max(1, origInfo.height);

  let working = sharp(orientedPng);
  let croppedW = origW;
  let croppedH = origH;
  let trimBox: NormalizedCropBox = { x: 0, y: 0, w: 1, h: 1 };
  let appliedCvCrop = false;

  // Gate CV main-wall pre-crop strictly on verified topology quality (>= 3 connected enclosed rooms,
  // >= 45% footprint fill, 0.35..0.85 image area) with generous 15% padding so outer mm dimension chains stay intact.
  const mb = cvStructure?.mainBounds;
  const cvReliable =
    Boolean(cvStructure?.cvCropReliable) &&
    Boolean(mb) &&
    mb!.w >= 0.18 &&
    mb!.h >= 0.18 &&
    mb!.w * mb!.h >= 0.35 &&
    mb!.w * mb!.h <= 0.85;

  if (cvReliable && mb) {
    const padX = Math.max(0.08, mb.w * 0.15);
    const padY = Math.max(0.08, mb.h * 0.15);
    const x0 = Math.max(0, mb.x - padX);
    const y0 = Math.max(0, mb.y - padY);
    const x1 = Math.min(1, mb.x + mb.w + padX);
    const y1 = Math.min(1, mb.y + mb.h + padY);
    const left = Math.max(0, Math.floor(x0 * origW));
    const top = Math.max(0, Math.floor(y0 * origH));
    const width = Math.min(origW - left, Math.max(1, Math.ceil((x1 - x0) * origW)));
    const height = Math.min(origH - top, Math.max(1, Math.ceil((y1 - y0) * origH)));
    if (width >= 120 && height >= 120) {
      working = sharp(orientedPng).extract({ left, top, width, height });
      croppedW = width;
      croppedH = height;
      trimBox = {
        x: left / origW,
        y: top / origH,
        w: width / origW,
        h: height / origH,
      };
      appliedCvCrop = true;
    }
  }

  if (!appliedCvCrop) {
    try {
      const trimmed = await sharp(orientedPng)
        .trim({ background: "#ffffff", threshold: 16 })
        .toBuffer({ resolveWithObject: true });
      const tw = trimmed.info.width;
      const th = trimmed.info.height;
      const dx = Math.max(0, -(trimmed.info.trimOffsetLeft ?? 0));
      const dy = Math.max(0, -(trimmed.info.trimOffsetTop ?? 0));
      // Only apply trim if it preserves a meaningful floor plan (>= 120px and >= 20% of area)
      if (tw >= 120 && th >= 120 && tw * th >= origW * origH * 0.2) {
        working = sharp(trimmed.data);
        croppedW = tw;
        croppedH = th;
        trimBox = {
          x: dx / origW,
          y: dy / origH,
          w: tw / origW,
          h: th / origH,
        };
      }
    } catch {
      // Ignore trim errors on uniform/borderless images
    }
  }

  // Keep VLM input at high resolution (1536..1600px) and gently upscale low-res brochure drawings
  // (e.g. 533x399 -> ~1419x1536px) so small room labels & mm dimensions stay sharp for OCR accuracy.
  const maxCropDim = Math.max(croppedW, croppedH);
  let pipeline = working;
  if (maxCropDim > 1600) {
    pipeline = pipeline.resize(1600, 1600, { fit: "inside", withoutEnlargement: true });
  } else if (maxCropDim < 1536) {
    const targetMax = Math.min(1600, Math.max(1536, Math.round(maxCropDim * 2)));
    const targetW = croppedW >= croppedH ? targetMax : Math.max(1, Math.round((croppedW / maxCropDim) * targetMax));
    const targetH = croppedH > croppedW ? targetMax : Math.max(1, Math.round((croppedH / maxCropDim) * targetMax));
    pipeline = pipeline.resize(targetW, targetH, { kernel: sharp.kernel.lanczos3 });
  }

  const { data: jpeg, info } = await pipeline
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  // Only project CV Manhattan wall peaks when CV geometry itself passed the reliability gate
  let cvWallPeaks: { xs: number[]; zs: number[] } | undefined;
  if (appliedCvCrop && cvStructure && (cvStructure.vPeaks.length > 0 || cvStructure.hPeaks.length > 0)) {
    const xs = cvStructure.vPeaks
      .map((px) => ((px - trimBox.x) / Math.max(1e-4, trimBox.w)) * 1000)
      .filter((v) => v >= 0 && v <= 1000);
    const zs = cvStructure.hPeaks
      .map((py) => ((py - trimBox.y) / Math.max(1e-4, trimBox.h)) * 1000)
      .filter((v) => v >= 0 && v <= 1000);
    if (xs.length || zs.length) {
      cvWallPeaks = { xs, zs };
    }
  }

  return {
    jpeg,
    aspect: info.height / Math.max(1, info.width),
    trimBox,
    cvWallPeaks,
    appliedCvCrop,
  };
}

type VisionCallContext = {
  pass: "initial" | "retry";
  appliedCvCrop: boolean;
  trimBox: NormalizedCropBox;
};

async function callVisionCompletion(
  cfg: VisionProviderConfig,
  endpoint: string,
  prompt: string,
  dataUrl: string,
  deadlineAt: number,
  maxCallTimeoutMs: number,
  ctx: VisionCallContext,
): Promise<RawVisionResponse | null> {
  const messages = [
    {
      role: "user",
      content: [
        { type: "text", text: prompt },
        { type: "image_url", image_url: { url: dataUrl } },
      ],
    },
  ];

  const maxTokens = resolveFloorplanVisionMaxTokens();
  const midMaxTokens = Math.min(16_384, maxTokens);
  const lowMaxTokens = Math.min(8_192, maxTokens);
  const effort = resolveFloorplanVisionReasoningEffort();

  // Accuracy-first 5-step compatibility fallback chain (24576 -> 24576 no-json_object -> 16384 -> 8192 -> omit):
  // - Defaults to reasoning_effort="medium" & max_tokens=24576 so thinking models never truncate <think> or JSON
  // - Never pairs extreme top_p with temperature, and never sends temperature: 0 (invalid on gateways requiring (0, 1])
  const variants: Array<{ body: Record<string, unknown>; maxTokens: number | null; reasoningEffort: string | null }> = [
    {
      body: {
        model: cfg.model,
        ...(effort ? { reasoning_effort: effort } : {}),
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
        messages,
      },
      maxTokens,
      reasoningEffort: effort,
    },
    {
      body: {
        model: cfg.model,
        ...(effort ? { reasoning_effort: effort } : {}),
        temperature: 0.1,
        max_tokens: maxTokens,
        messages,
      },
      maxTokens,
      reasoningEffort: effort,
    },
    {
      body: {
        model: cfg.model,
        ...(effort ? { reasoning_effort: effort } : {}),
        temperature: 0.1,
        max_tokens: midMaxTokens,
        messages,
      },
      maxTokens: midMaxTokens,
      reasoningEffort: effort,
    },
    {
      body: {
        model: cfg.model,
        temperature: 0.1,
        max_tokens: lowMaxTokens,
        messages,
      },
      maxTokens: lowMaxTokens,
      reasoningEffort: null,
    },
    {
      body: {
        model: cfg.model,
        messages,
      },
      maxTokens: null,
      reasoningEffort: null,
    },
  ];

  for (let i = 0; i < variants.length; i++) {
    const remainingBudget = deadlineAt - Date.now();
    if (remainingBudget < 1_500) {
      logVisionEvent({
        event: "budget_exhausted",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
      });
      return null;
    }

    const v = variants[i];
    const callTimeoutMs = Math.max(1_500, Math.min(maxCallTimeoutMs, remainingBudget));
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        signal: AbortSignal.timeout(callTimeoutMs),
        body: JSON.stringify(v.body),
      });
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      const errMsg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      logVisionEvent({
        event: "fetch_error",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: null,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        errSnippet: errMsg.slice(0, 240),
      });
      throw err;
    }

    const elapsedMs = Date.now() - t0;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      const errSnippet = errText.replace(/\s+/g, " ").trim().slice(0, 240);
      logVisionEvent({
        event: "http_error",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        errSnippet,
      });
      if (
        (res.status === 400 || res.status === 422) &&
        /image_url|vision|multimodal|not support.*image|unsupported.*content|invalid.*type/i.test(errText)
      ) {
        markModelUnsupported(cfg);
        return null;
      }
      // On any 400/422 (English or localized provider messages), step down to the next compatible variant
      if ((res.status === 400 || res.status === 422) && i < variants.length - 1) {
        continue;
      }
      return null;
    }

    let payload: {
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ type?: string; text?: string }> | null;
          reasoning_content?: string | null;
        };
      }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
      base_resp?: { status_code?: number; status_msg?: string };
      error?: { message?: string; code?: string | number };
    };
    try {
      payload = (await res.json()) as typeof payload;
    } catch (err) {
      logVisionEvent({
        event: "invalid_http_json",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        errSnippet: (err instanceof Error ? err.message : String(err)).slice(0, 240),
      });
      return null;
    }

    const choice = payload.choices?.[0];
    const finishReason = choice?.finish_reason ?? null;
    const msgContent = choice?.message?.content;
    const reasoningStr = typeof choice?.message?.reasoning_content === "string" ? choice.message.reasoning_content : "";
    const contentStr =
      typeof msgContent === "string"
        ? msgContent
        : Array.isArray(msgContent)
          ? msgContent.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
          : "";
    const promptTokens = payload.usage?.prompt_tokens ?? null;
    const completionTokens = payload.usage?.completion_tokens ?? null;

    // Handle gateways that return HTTP 200 with a provider-level error envelope (e.g. base_resp.status_code !== 0)
    const providerErrCode =
      payload.base_resp && typeof payload.base_resp.status_code === "number" && payload.base_resp.status_code !== 0
        ? payload.base_resp.status_code
        : payload.error?.code ?? null;
    const providerErrMsg =
      (payload.base_resp?.status_msg || payload.error?.message || "").replace(/\s+/g, " ").trim().slice(0, 240);

    if (!contentStr && (providerErrCode !== null || providerErrMsg)) {
      logVisionEvent({
        event: "provider_error_200",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        finishReason,
        promptTokens,
        completionTokens,
        reasoningLen: reasoningStr.length,
        contentLen: 0,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        errSnippet: `${providerErrCode ?? ""} ${providerErrMsg}`.trim().slice(0, 240),
      });
      if (i < variants.length - 1) {
        continue;
      }
      return null;
    }

    if (!contentStr || contentStr.length > 150_000) {
      logVisionEvent({
        event: "empty_content",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        finishReason,
        promptTokens,
        completionTokens,
        reasoningLen: reasoningStr.length,
        contentLen: contentStr.length,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
      });
      if (i < variants.length - 1 && deadlineAt - Date.now() >= 15_000) {
        continue;
      }
      return null;
    }

    const extracted = extractVisionJsonText(contentStr);
    if (extracted.truncatedThink || !extracted.json) {
      logVisionEvent({
        event: extracted.truncatedThink ? "truncated_think" : "empty_json",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        finishReason,
        promptTokens,
        completionTokens,
        reasoningLen: reasoningStr.length,
        contentLen: contentStr.length,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
      });
      if (i < variants.length - 1 && deadlineAt - Date.now() >= 15_000) {
        continue;
      }
      return null;
    }

    try {
      const parsed = JSON.parse(jsonrepair(extracted.json)) as RawVisionResponse;
      logVisionEvent({
        event: "ok",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        finishReason,
        promptTokens,
        completionTokens,
        reasoningLen: reasoningStr.length,
        contentLen: contentStr.length,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        retryTriggered: ctx.pass === "retry",
        rawRooms: Array.isArray(parsed?.rooms) ? parsed.rooms.length : 0,
      });
      return parsed;
    } catch (err) {
      logVisionEvent({
        event: "json_parse_error",
        pass: ctx.pass,
        model: cfg.model,
        variantIdx: i,
        maxTokens: v.maxTokens,
        reasoningEffort: v.reasoningEffort,
        httpStatus: res.status,
        finishReason,
        promptTokens,
        completionTokens,
        reasoningLen: reasoningStr.length,
        contentLen: contentStr.length,
        elapsedMs,
        appliedCvCrop: ctx.appliedCvCrop,
        trimBox: ctx.trimBox,
        errSnippet: (err instanceof Error ? err.message : String(err)).slice(0, 240),
      });
      if (i < variants.length - 1 && deadlineAt - Date.now() >= 15_000) {
        continue;
      }
      throw err;
    }
  }

  return null;
}

function buildSelfCheckCorrectionPrompt(
  plan: ImportedFloorplan,
  orphanClues: Array<{ a: Pt; b: Pt }>,
): string {
  const notes: string[] = [];
  const rec = plan.recognition;
  if ((rec?.connectedComponents ?? 1) > 1) {
    const detached = (rec?.isolatedRoomIds ?? [])
      .map((id) => plan.rooms.find((r) => r.id === id)?.name["zh-Hans"] ?? id)
      .join(", ");
    notes.push(`- CRITICAL TOPOLOGY ERROR: Room(s) [${detached}] were detached/floating with empty gaps separating them from the main apartment. You missed a connecting hallway, dining area, or shrank the living room boundary.`);
  }
  for (const issue of rec?.issues ?? []) {
    if (issue.code === "duplicate_kitchen") {
      notes.push(`- SEMANTIC ERROR: Multiple rooms were labeled as kitchen (${issue.message.en}). Re-read the printed room labels carefully — bedrooms/dining rooms must NOT be labeled as kitchen.`);
    } else if (issue.code === "oversized_bathroom") {
      notes.push(`- BOUNDARY ERROR: ${issue.message.en}`);
    } else if (issue.code === "low_bbox_fill") {
      notes.push(`- MISSING SPACE: ${issue.message.en}`);
    } else if (issue.code === "cv_bounds_mismatch") {
      notes.push(`- ALIGNMENT ERROR: Your outer room bounds did not align with the main black wall frame on the drawing.`);
    }
  }
  if (orphanClues.length > 0) {
    const sample = orphanClues
      .slice(0, 3)
      .map((c) => `(${c.a.x.toFixed(1)},${c.a.z.toFixed(1)})-(${c.b.x.toFixed(1)},${c.b.z.toFixed(1)})`)
      .join("; ");
    notes.push(`- MISSED ROOMS NEAR SOLID WALLS: Solid load-bearing walls were detected in empty voids at ${sample} with no rooms attached.`);
  }

  return `${VISION_USER_PROMPT}

CORRECTION PASS — your previous extraction had these defects that MUST be fixed:
${notes.join("\n")}
Re-inspect the floor plan carefully from scratch and output a single fully-connected, accurately-labeled JSON with zero floating rooms.`;
}

/**
 * Attempt multimodal Vision LLM floorplan recognition with reliability-gated CV pre-crop,
 * Manhattan wall peak snapping, and automatic 1x defect-feedback self-check retry whenever
 * severe topology or semantic defects are detected within the total request budget.
 * Returns null cleanly (never crashes upload) if unconfigured, unsupported, timed out, or unparseable.
 */
export async function recognizeFloorplanWithVision(
  bytes: Buffer,
  opts: {
    format: RasterPlanFormat;
    fallbackWidthMetres: number;
    explicitWidthMetres?: number;
    targetAreaM2?: number;
    timeoutMs?: number;
    includeOutdoor?: boolean;
    cvStructure?: RasterStructureAnalysis | null;
  },
): Promise<ImportedFloorplan | null> {
  const cfg = resolveFloorplanVisionConfig();
  if (!cfg || isModelMarkedUnsupported(cfg)) return null;

  const { jpeg, aspect, trimBox, cvWallPeaks, appliedCvCrop } = await prepareImageForVision(bytes, opts.cvStructure);
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;

  const endpoint =
    /\/v\d+$/.test(cfg.baseUrl) || cfg.baseUrl.endsWith("/compatible-mode/v1")
      ? `${cfg.baseUrl}/chat/completions`
      : `${cfg.baseUrl}/v1/chat/completions`;
  const totalBudgetMs = resolveFloorplanVisionTimeoutMs(opts.timeoutMs);
  const deadlineAt = Date.now() + totalBudgetMs;
  const firstCallMaxMs = Math.min(90_000, totalBudgetMs);
  const trustedCvBounds = appliedCvCrop ? (opts.cvStructure?.mainBounds ?? null) : null;

  const parsed1 = await callVisionCompletion(
    cfg,
    endpoint,
    VISION_USER_PROMPT,
    dataUrl,
    deadlineAt,
    firstCallMaxMs,
    { pass: "initial", appliedCvCrop, trimBox },
  );
  if (!parsed1) return null;

  const orphanClues1: Array<{ a: Pt; b: Pt }> = [];
  const plan1 = stitchVisionFloorplan(parsed1, {
    aspect,
    fallbackWidthMetres: opts.fallbackWidthMetres,
    explicitWidthMetres: opts.explicitWidthMetres,
    targetAreaM2: opts.targetAreaM2,
    format: opts.format,
    trimBox,
    model: cfg.model,
    includeOutdoor: opts.includeOutdoor,
    cvWallPeaks,
    cvMainBounds: trustedCvBounds,
    orphanCluesOut: orphanClues1,
  });

  // Only spend a 1x self-check retry on real topology breaks or severe semantic defects (NEVER solely cv_bounds_mismatch)
  const hasRealDefect =
    plan1.rooms.length < 2 ||
    (plan1.recognition?.connectedComponents ?? 1) > 1 ||
    (plan1.recognition?.orphanWallCluesCount ?? 0) >= 2 ||
    Boolean(plan1.recognition?.issues?.some((it) => it.code === "duplicate_kitchen" || it.code === "oversized_bathroom"));

  const remainingForRetry = deadlineAt - Date.now();
  if (!hasRealDefect || remainingForRetry < 25_000) return plan1;

  try {
    const retryPrompt = buildSelfCheckCorrectionPrompt(plan1, orphanClues1);
    const parsed2 = await callVisionCompletion(
      cfg,
      endpoint,
      retryPrompt,
      dataUrl,
      deadlineAt,
      Math.min(55_000, remainingForRetry),
      { pass: "retry", appliedCvCrop, trimBox },
    );
    if (!parsed2) return plan1;
    const plan2 = stitchVisionFloorplan(parsed2, {
      aspect,
      fallbackWidthMetres: opts.fallbackWidthMetres,
      explicitWidthMetres: opts.explicitWidthMetres,
      targetAreaM2: opts.targetAreaM2,
      format: opts.format,
      trimBox,
      model: cfg.model,
      includeOutdoor: opts.includeOutdoor,
      cvWallPeaks,
      cvMainBounds: trustedCvBounds,
    });
    return scoreRecognizedFloorplan(plan2) > scoreRecognizedFloorplan(plan1) ? plan2 : plan1;
  } catch (err) {
    logVisionEvent({
      event: "retry_error",
      pass: "retry",
      model: cfg.model,
      appliedCvCrop,
      trimBox,
      retryTriggered: true,
      errSnippet: (err instanceof Error ? err.message : String(err)).slice(0, 240),
    });
    return plan1;
  }
}
