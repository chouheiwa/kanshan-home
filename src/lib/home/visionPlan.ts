// Engine A: Multimodal Vision LLM floorplan recognition + Geometric Orthogonal Snap Stitcher.
// Uses dedicated FLOORPLAN_VISION_* env vars when set, or transparently reuses LLM_* when configured.
// Automatically falls back to Engine B (local CV rasterPlan) whenever vision is unconfigured,
// unsupported by the configured model, timed out, or returns unusable geometry.

import { jsonrepair } from "jsonrepair";
import sharp from "sharp";
import { llmConfig } from "../agent/llm";
import type { RasterPlanFormat } from "./imageFormats";
import {
  buildRoomLabelName,
  distanceToEdge,
  isOutdoorRoom,
  polygonArea,
  ROOM_KINDS,
  roomKind,
  validateImportedPlan,
} from "./importPlan";
import { pointInPolygon } from "./layout";
import type {
  ExcludedOutdoorZone,
  FloorplanZone,
  ImportedFloorplan,
  Pt,
  RecognitionConfidence,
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
};

// Negative cache for models that explicitly reject multimodal image_url payloads (10 min TTL)
const unsupportedModels = new Map<string, number>();
const UNSUPPORTED_TTL_MS = 10 * 60 * 1000;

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

const VISION_USER_PROMPT = `Extract every individual room/zone, doorway center, load-bearing structural wall clues, and printed total area (if shown) from this floor plan as strict JSON only:
{"totalAreaM2":null,"areaKind":null,"rooms":[{"kind":"living|dining|bedroom|kitchen|bathroom|balcony|study|genkan|laundry|courtyard|terrace|other","zone":"indoor|outdoor","label":"中文房间名","bbox":[x1,z1,x2,z2]}],"doors":[{"x":500,"z":420,"kind":"entry|interior"}],"wallClues":[{"a":{"x":120,"z":450},"b":{"x":420,"z":450},"reason":"solid_fill|label|thick|shelter|counterweight"}]}
Rules:
- Coordinates x (left->right) and z (top->bottom) are integers in 0..1000 across the full image.
- Always classify "zone": mark sunken courtyards (下沉庭院), courtyards/gardens (庭院/私家花园/花园/院子/草坪), outdoor/rooftop/large terraces (室外露台/屋顶露台/大露台), exterior corridors/public lobbies/elevator halls (外廊/架空层/公共走道/公摊/电梯厅) as "zone":"outdoor" (kind "courtyard" or "terrace").
- Mark all interior rooms (客厅/餐厅/主卧/次卧/儿童房/书房/厨房/卫生间/玄关/储藏间/衣帽间/走廊) AND attached residential balconies (阳台/开敞阳台/景观阳台/生活阳台, kind "balcony") as "zone":"indoor".
- Structural walls ("wallClues") follow architectural sales-office drawing standards:
  * Solid pure-black filled thick walls / solid black square structural columns -> output in "wallClues" with "reason":"solid_fill".
  * White hollow double-line walls / thin light-gray partition walls -> non-load-bearing partitions, DO NOT put them in "wallClues".
  * Walls with text annotations such as "承重墙 / 剪力墙 / load-bearing" -> "reason":"label"; "配重墙 / balcony counterweight" -> "reason":"counterweight"; "防空壕 / 防空洞 / Household Shelter / HS / Bomb Shelter" -> "reason":"shelter".
- Ignore furniture/watermarks/titles; adjacent rooms share wall edges. For an L-shaped room use "polygon":[{"x":0,"z":0},...] instead of bbox.
- Set totalAreaM2 to any printed area number ("gross" for 建面, "net" for 套内). Return JSON only.`;

function extractJsonText(raw: string): string {
  // Remove reasoning blocks like <think>...</think>
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) cleaned = fence[1].trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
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
    if (!bestEdge) return { a, b };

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
      const snapped = snapClueToWallEdge(a, b);
      if (!snapped || Math.hypot(snapped.b.x - snapped.a.x, snapped.b.z - snapped.a.z) < 0.25) continue;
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

  const confidence: RecognitionConfidence =
    metricRooms.length >= 3 ? "high" : metricRooms.length >= 2 ? "medium" : "low";

  return validateImportedPlan({
    format: opts.format,
    rooms: metricRooms,
    doors: snappedDoors,
    wallClues,
    recognition: {
      engine: "vision_ai",
      confidence,
      sourceCrop,
      ...(detectedAreaM2 ? { detectedAreaM2 } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(excludedOutdoor.length > 0 ? { excludedOutdoor } : {}),
      ...(excludedOutdoorDoors.length > 0 ? { excludedOutdoorDoors } : {}),
    },
  });
}

/**
 * Prepare a clean, EXIF-oriented, auto-trimmed <=1280px JPEG for VLM consumption,
 * preserving the exact trim crop mapping back to the original uploaded image.
 */
async function prepareImageForVision(bytes: Buffer): Promise<{
  jpeg: Buffer;
  aspect: number;
  trimBox: NormalizedCropBox;
}> {
  const base = sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: "#ffffff" });
  const { data: orientedPng, info: origInfo } = await base.clone().png().toBuffer({ resolveWithObject: true });
  const origW = Math.max(1, origInfo.width);
  const origH = Math.max(1, origInfo.height);

  let working = sharp(orientedPng);
  let trimBox: NormalizedCropBox = { x: 0, y: 0, w: 1, h: 1 };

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

  const { data: jpeg, info } = await working
    .resize(960, 960, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  return {
    jpeg,
    aspect: info.height / Math.max(1, info.width),
    trimBox,
  };
}

/**
 * Attempt multimodal Vision LLM floorplan recognition.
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
  },
): Promise<ImportedFloorplan | null> {
  const cfg = resolveFloorplanVisionConfig();
  if (!cfg || isModelMarkedUnsupported(cfg)) return null;

  const { jpeg, aspect, trimBox } = await prepareImageForVision(bytes);
  const dataUrl = `data:image/jpeg;base64,${jpeg.toString("base64")}`;

  const endpoint =
    /\/v\d+$/.test(cfg.baseUrl) || cfg.baseUrl.endsWith("/compatible-mode/v1")
      ? `${cfg.baseUrl}/chat/completions`
      : `${cfg.baseUrl}/v1/chat/completions`;
  const baseBody = {
    model: cfg.model,
    temperature: 0,
    max_tokens: 4096,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: VISION_USER_PROMPT },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
  };

  const sendRequest = (includeReasoningEffort: boolean) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      body: JSON.stringify(includeReasoningEffort ? { ...baseBody, reasoning_effort: "low" } : baseBody),
    });

  let res = await sendRequest(true);
  if (!res.ok && res.status === 400) {
    const errText = await res.text().catch(() => "");
    if (/reasoning_effort/i.test(errText)) {
      res = await sendRequest(false);
    } else {
      if (
        /image_url|vision|multimodal|not support.*image|unsupported.*content|invalid.*type/i.test(errText)
      ) {
        markModelUnsupported(cfg);
      }
      return null;
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (
      res.status === 400 &&
      /image_url|vision|multimodal|not support.*image|unsupported.*content|invalid.*type/i.test(errText)
    ) {
      markModelUnsupported(cfg);
    }
    return null;
  }

  const payload = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const msgContent = payload.choices?.[0]?.message?.content;
  const contentStr =
    typeof msgContent === "string"
      ? msgContent
      : Array.isArray(msgContent)
        ? msgContent.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
        : "";
  if (!contentStr || contentStr.length > 150_000) return null;

  const jsonStr = extractJsonText(contentStr);
  const parsed = JSON.parse(jsonrepair(jsonStr)) as RawVisionResponse;
  return stitchVisionFloorplan(parsed, {
    aspect,
    fallbackWidthMetres: opts.fallbackWidthMetres,
    explicitWidthMetres: opts.explicitWidthMetres,
    targetAreaM2: opts.targetAreaM2,
    format: opts.format,
    trimBox,
    model: cfg.model,
    includeOutdoor: opts.includeOutdoor,
  });
}
