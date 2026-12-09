// Engine B: Enhanced zero-dependency local CV floorplan recognizer.
// Handles colored developer/Beike plans with furniture & watermarks, CAD double-line hollow walls,
// low-contrast phone photos, and wide/corner doorway openings without leaking flood-fill.

import {
  buildRoomLabelName,
  distanceToEdge,
  evaluateFloorplanQuality,
  polygonArea,
  remapSourceCropForBounds,
  validateImportedPlan,
} from "./importPlan";
import { pointInPolygon } from "./layout";
import { boundsOf, splitTJunctions } from "./presets";
import type { ExcludedOutdoorZone, ImportedFloorplan, Pt, Room, RoomKind, WallClue } from "./types";

export type RasterStructureAnalysis = {
  /** Normalized [0..1] bounding box of the detected main architectural wall backbone */
  mainBounds: { x: number; y: number; w: number; h: number } | null;
  /** Strong vertical wall X coordinates normalized to [0..1] of image width */
  vPeaks: number[];
  /** Strong horizontal wall Y coordinates normalized to [0..1] of image height */
  hPeaks: number[];
  wallPixelCount: number;
  /** Number of interior enclosed rooms found inside mainBounds by local CV */
  enclosedRoomCount?: number;
  /** Connected components count across those enclosed rooms (1 = fully connected) */
  connectedComponents?: number;
  /** Ratio of enclosed room area to mainBounds pixel area (0..1) */
  bboxFillRatio?: number;
  /** True only when CV extracted >= 3 connected rooms with strong footprint fill, safe for VLM pre-crop/peak-snap */
  cvCropReliable?: boolean;
};

export type Raster = {
  pixels: Uint8Array;
  width: number;
  height: number;
  /** Optional packed RGB buffer (width * height * 3) for color/saturation-aware wall extraction */
  rgb?: Uint8Array;
};

type Region = {
  boundary: Pt[];
  cellsCount: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  /** Fraction of pixels in this region matching rich outdoor lawn/foliage colors (0..1) */
  greenLawnRatio: number;
};

/**
 * Coarse-block 85th-percentile background illumination normalization.
 * Flattens uneven lighting & gray paper backgrounds on phone-captured floorplans
 * while leaving clean white-background drawings untouched.
 */
function normalizeIllumination(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const total = width * height;
  const gHist = new Uint32Array(256);
  const gStep = Math.max(1, Math.floor(total / 25_000));
  let gCount = 0;
  for (let i = 0; i < total; i += gStep) {
    gHist[pixels[i]]++;
    gCount++;
  }
  const percentile = (hist: Uint32Array, count: number, q: number): number => {
    const target = Math.floor(count * q);
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target) return v;
    }
    return 255;
  };
  const globalWhite = Math.max(150, percentile(gHist, gCount, 0.9));

  // Fast path: clean white background drawings need no illumination warping
  if (globalWhite >= 248) {
    const p15 = percentile(gHist, gCount, 0.15);
    if (p15 >= 200) return pixels;
  }

  const cols = 8;
  const rows = 8;
  const blockWhite = new Float32Array(cols * rows);
  const bHist = new Uint32Array(256);

  for (let by = 0; by < rows; by++) {
    const y0 = Math.floor((by * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((by + 1) * height) / rows));
    for (let bx = 0; bx < cols; bx++) {
      const x0 = Math.floor((bx * width) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((bx + 1) * width) / cols));
      bHist.fill(0);
      let cnt = 0;
      const stepY = Math.max(1, Math.floor((y1 - y0) / 16));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 16));
      for (let y = y0; y < y1; y += stepY) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x += stepX) {
          bHist[pixels[rowOff + x]]++;
          cnt++;
        }
      }
      const bw = cnt > 0 ? percentile(bHist, cnt, 0.85) : globalWhite;
      blockWhite[by * cols + bx] = Math.max(130, bw);
    }
  }

  const out = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const fy = ((y + 0.5) * rows) / height - 0.5;
    const by0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const by1 = Math.max(0, Math.min(rows - 1, by0 + 1));
    const ty = Math.max(0, Math.min(1, fy - by0));
    const rowOff = y * width;

    for (let x = 0; x < width; x++) {
      const fx = ((x + 0.5) * cols) / width - 0.5;
      const bx0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const bx1 = Math.max(0, Math.min(cols - 1, bx0 + 1));
      const tx = Math.max(0, Math.min(1, fx - bx0));

      const w00 = blockWhite[by0 * cols + bx0];
      const w10 = blockWhite[by0 * cols + bx1];
      const w01 = blockWhite[by1 * cols + bx0];
      const w11 = blockWhite[by1 * cols + bx1];
      const localW = (w00 * (1 - tx) + w10 * tx) * (1 - ty) + (w01 * (1 - tx) + w11 * tx) * ty;
      const refW = 0.65 * localW + 0.35 * globalWhite;
      const v = Math.round((pixels[rowOff + x] * 255) / refW);
      out[rowOff + x] = v > 255 ? 255 : v < 0 ? 0 : v;
    }
  }
  return out;
}

function isGreenFoliage(r: number, g: number, b: number, lum: number): boolean {
  if (g > r + 4 && g > b + 4) return true;
  if (g > r + 2 && g > b + 2 && g - Math.min(r, b) > Math.max(6, lum * 0.14)) return true;
  return false;
}

/**
 * Stricter outdoor lawn/garden/shrub pixel detector used for classifying enclosed regions.
 * Distinguishes rich outdoor grass & foliage from light pastel indoor/balcony floor tints (e.g. #d8ecd8).
 */
function isOutdoorLawnPixel(r: number, g: number, b: number, lum: number): boolean {
  if (g <= r + 8 || g <= b + 8) return false;
  const greenExcess = g - Math.max(r, b);
  if (lum < 195 && (greenExcess >= 10 || (g - Math.min(r, b)) / Math.max(1, g) >= 0.16)) return true;
  if (greenExcess >= 24) return true;
  return false;
}

/**
 * Multi-feature wall candidate mask combining low-saturation + anti-foliage filtering
 * (eliminates colored floors, pastel tiles, dark green garden/courtyard tree shadows, and colored furniture)
 * with adaptive Otsu/percentile dark-neutral thresholding.
 */
function extractWallCandidates(normLum: Uint8Array, rgb: Uint8Array | undefined, width: number, height: number, relax = false): Uint8Array {
  const total = width * height;
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor(total / 35_000));
  let sampleCount = 0;
  let pureBlackSamples = 0;
  const maxSatForHist = relax ? 68 : 48;

  for (let i = 0; i < total; i += step) {
    if (rgb) {
      const o = i * 3;
      const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      if (isGreenFoliage(r, g, b, normLum[i])) continue;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (sat > maxSatForHist) continue;
      if (normLum[i] < 60 && sat <= 20) pureBlackSamples++;
    } else if (normLum[i] < 60) {
      pureBlackSamples++;
    }
    hist[normLum[i]]++;
    sampleCount++;
  }

  // Detect crisp solid-black architectural wall drawings (typical of developer color brochures & CAD exports)
  // vs low-contrast gray phone photos (which have virtually no pure-black < 60 neutral pixels).
  const crispBlackWalls = Boolean(rgb) && sampleCount > 200 && pureBlackSamples / sampleCount >= 0.004;

  let wallThresh = 128;
  if (sampleCount > 100) {
    // Otsu threshold on neutral pixels
    let sumAll = 0;
    for (let t = 0; t < 256; t++) sumAll += t * hist[t];
    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let otsu = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = sampleCount - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        otsu = t;
      }
    }
    const pct = (q: number) => {
      const target = Math.floor(sampleCount * q);
      let acc = 0;
      for (let t = 0; t < 256; t++) {
        acc += hist[t];
        if (acc >= target) return t;
      }
      return 255;
    };
    const p02 = pct(0.02);
    const p50 = pct(0.5);
    if (p50 - p02 >= 25) {
      const midpoint = p02 + (p50 - p02) * (relax ? 0.62 : 0.52);
      wallThresh = Math.max(105, Math.min(relax ? 185 : 168, Math.round(Math.min(otsu, midpoint))));
    } else {
      wallThresh = relax ? 165 : 128;
    }
  }

  if (crispBlackWalls) {
    // Tight threshold keeps solid black walls crisp while stripping medium-gray furniture, shadows & courtyard foliage
    wallThresh = Math.min(wallThresh, relax ? 122 : 94);
  }

  const mask = new Uint8Array(total);
  const satLimit = crispBlackWalls ? (relax ? 36 : 26) : relax ? 68 : 46;
  const darkLum = crispBlackWalls ? 65 : Math.min(92, wallThresh - 22);

  if (rgb) {
    for (let i = 0; i < total; i++) {
      const lum = normLum[i];
      if (lum >= wallThresh) continue;
      const o = i * 3;
      const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      if (isGreenFoliage(r, g, b, lum)) continue;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (sat <= satLimit || (lum < darkLum && sat <= (crispBlackWalls ? 34 : 74))) {
        mask[i] = 1;
      }
    }
  } else {
    for (let i = 0; i < total; i++) {
      if (normLum[i] < wallThresh) mask[i] = 1;
    }
  }
  return mask;
}

/**
 * Close 1px horizontal and vertical pinholes caused by JPEG compression artifacts on wall strokes.
 */
function close1PxPinholes(mask: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(mask);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (mask[idx]) continue;
      if ((mask[idx - 1] && mask[idx + 1]) || (mask[idx - width] && mask[idx + width])) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

/**
 * Detect CAD-style double-line hollow walls (pairs of parallel thin dark lines separated by a
 * 3..maxCavityPx light gap) and fill their cores solid so wall cavities never leak or spawn micro-rooms.
 * Also preserves `hollowDoubleLineMask` so downstream load-bearing wall detection never mislabels
 * hollow double-line partition walls as solid-filled structural walls.
 */
function fillDoubleLineWalls(
  mask: Uint8Array,
  width: number,
  height: number,
): { filled: Uint8Array; hollowDoubleLineMask: Uint8Array } {
  const out = new Uint8Array(mask);
  const hollowDoubleLineMask = new Uint8Array(mask.length);
  const minDim = Math.min(width, height);
  const minRun = Math.max(22, Math.round(minDim * 0.055));
  const maxCavity = Math.min(20, Math.max(8, Math.round(minDim * 0.036)));
  const minCavity = 3;

  type Seg = { pos: number; start: number; end: number };

  const extractAxisSegs = (horizontal: boolean): Seg[] => {
    const lines = horizontal ? height : width;
    const span = horizontal ? width : height;
    const at = (l: number, p: number) => (horizontal ? mask[l * width + p] : mask[p * width + l]);
    const raw: Seg[] = [];

    for (let l = 0; l < lines; l++) {
      let p = 0;
      while (p < span) {
        while (p < span && !at(l, p)) p++;
        const start = p;
        let gap = 0;
        while (p < span) {
          if (at(l, p)) {
            gap = 0;
            p++;
          } else if (gap < 1 && p + 1 < span && at(l, p + 1)) {
            gap++;
            p++;
          } else {
            break;
          }
        }
        const end = p - 1;
        if (end - start + 1 >= minRun) {
          // Verify this is a thin line stroke (<= 4px thick), not already a thick filled wall
          let thinSamples = 0;
          const samples = 5;
          for (let s = 0; s < samples; s++) {
            const sp = start + Math.floor(((end - start) * (s + 0.5)) / samples);
            let thick = 1;
            for (let d = 1; d <= 5 && l - d >= 0 && at(l - d, sp); d++) thick++;
            for (let d = 1; d <= 5 && l + d < lines && at(l + d, sp); d++) thick++;
            if (thick <= 4) thinSamples++;
          }
          if (thinSamples >= 3) {
            raw.push({ pos: l, start, end });
          }
        }
      }
    }

    // Merge consecutive lines belonging to the same 1–4px thin stroke
    const merged: Seg[] = [];
    for (const s of raw) {
      const prev = merged.find(
        (m) => Math.abs(m.pos - s.pos) <= 2 && Math.min(m.end, s.end) - Math.max(m.start, s.start) >= minRun * 0.7,
      );
      if (prev) {
        prev.start = Math.min(prev.start, s.start);
        prev.end = Math.max(prev.end, s.end);
      } else {
        merged.push({ ...s });
      }
    }
    return merged;
  };

  const fillAxisPairs = (segs: Seg[], horizontal: boolean) => {
    const filledSpans: Array<{ p0: number; p1: number; a: number; b: number }> = [];
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const d = Math.abs(segs[j].pos - segs[i].pos);
        if (d < minCavity || d > maxCavity) continue;
        const a = Math.max(segs[i].start, segs[j].start);
        const b = Math.min(segs[i].end, segs[j].end);
        if (b - a + 1 < minRun) continue;
        const p0 = Math.min(segs[i].pos, segs[j].pos);
        const p1 = Math.max(segs[i].pos, segs[j].pos);

        // Verify interior cavity is genuinely light/hollow (not two edges of an already solid block)
        let interiorInk = 0;
        let interiorTotal = 0;
        for (let l = p0 + 1; l < p1; l++) {
          for (let p = a; p <= b; p += 2) {
            interiorTotal++;
            if (horizontal ? mask[l * width + p] : mask[p * width + l]) interiorInk++;
          }
        }
        if (interiorTotal > 0 && interiorInk / interiorTotal > 0.55) continue;

        filledSpans.push({ p0, p1, a, b });
        const padLo = Math.max(0, p0 - 1);
        const padHi = Math.min((horizontal ? height : width) - 1, p1 + 1);
        for (let l = p0; l <= p1; l++) {
          for (let p = a; p <= b; p++) {
            if (horizontal) out[l * width + p] = 1;
            else out[p * width + l] = 1;
          }
        }
        for (let l = padLo; l <= padHi; l++) {
          for (let p = a; p <= b; p++) {
            if (horizontal) hollowDoubleLineMask[l * width + p] = 1;
            else hollowDoubleLineMask[p * width + l] = 1;
          }
        }
      }
    }
    return filledSpans;
  };

  const hFilled = fillAxisPairs(extractAxisSegs(true), true);
  const vFilled = fillAxisPairs(extractAxisSegs(false), false);

  // Close L/T-junction corner pockets where a horizontal and vertical double-wall meet
  for (const h of hFilled) {
    for (const v of vFilled) {
      const hNearV =
        h.a - maxCavity <= v.p1 &&
        h.b + maxCavity >= v.p0 &&
        v.a - maxCavity <= h.p1 &&
        v.b + maxCavity >= h.p0;
      if (!hNearV) continue;
      for (let y = h.p0; y <= h.p1; y++) {
        for (let x = v.p0; x <= v.p1; x++) {
          if (x >= 0 && x < width && y >= 0 && y < height) {
            out[y * width + x] = 1;
            hollowDoubleLineMask[y * width + x] = 1;
          }
        }
      }
    }
  }

  return { filled: out, hollowDoubleLineMask };
}

/**
 * Compute per-pixel horizontal and vertical continuous run lengths in O(W * H).
 */
function computeAxisRuns(mask: Uint8Array, width: number, height: number): { hRun: Uint16Array; vRun: Uint16Array } {
  const total = width * height;
  const hRun = new Uint16Array(total);
  const vRun = new Uint16Array(total);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    let x = 0;
    while (x < width) {
      if (!mask[row + x]) { x++; continue; }
      const s = x;
      while (x < width && mask[row + x]) x++;
      const len = Math.min(65535, x - s);
      for (let k = s; k < x; k++) hRun[row + k] = len;
    }
  }

  for (let x = 0; x < width; x++) {
    let y = 0;
    while (y < height) {
      if (!mask[y * width + x]) { y++; continue; }
      const s = y;
      while (y < height && mask[y * width + x]) y++;
      const len = Math.min(65535, y - s);
      for (let k = s; k < y; k++) vRun[k * width + x] = len;
    }
  }

  return { hRun, vRun };
}

/**
 * Extract the architectural wall backbone via Manhattan long-axis + thickness filtering.
 * Erases 90%+ of furniture drawings, text labels, door swing arcs, dimension lines, and watermarks
 * while preserving both thick solid walls and 2px single-line CAD wireframes.
 */
function extractWallBackbone(mask: Uint8Array, width: number, height: number, relax = false): {
  backbone: Uint8Array;
  thickRegime: boolean;
} {
  const total = width * height;
  const cleaned = close1PxPinholes(mask, width, height);
  const { hRun, vRun } = computeAxisRuns(cleaned, width, height);
  const minDim = Math.min(width, height);
  const minWallLen = Math.max(10, Math.round(minDim * (relax ? 0.022 : 0.028)));

  let thickLongPx = 0;
  let anyLongPx = 0;
  for (let i = 0; i < total; i++) {
    if (!cleaned[i]) continue;
    const hr = hRun[i], vr = vRun[i];
    if (hr >= minWallLen || vr >= minWallLen) {
      anyLongPx++;
      if ((hr >= minWallLen && vr >= 3) || (vr >= minWallLen && hr >= 3)) {
        thickLongPx++;
      }
    }
  }

  // Detect whether walls are thick (>=3px solid or filled double-line) vs thin wireframe (e.g. cad.ts 2px)
  const thickRegime = !relax && thickLongPx >= Math.max(220, Math.round(minDim * 0.9)) && thickLongPx >= anyLongPx * 0.28;
  const backbone = new Uint8Array(total);

  if (thickRegime) {
    // Keep thick long horizontal/vertical walls
    for (let i = 0; i < total; i++) {
      if (!cleaned[i]) continue;
      const hr = hRun[i], vr = vRun[i];
      if ((hr >= minWallLen && vr >= 3) || (vr >= minWallLen && hr >= 3)) {
        backbone[i] = 1;
      }
    }
    // Preserve short thick wall corners/stubs directly attached to long thick walls
    const queue = new Int32Array(total);
    let head = 0, tail = 0;
    for (let i = 0; i < total; i++) {
      if (backbone[i]) queue[tail++] = i;
    }
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % width;
      const y = (cur - x) / width;
      const tryAdd = (n: number) => {
        if (!backbone[n] && cleaned[n] && hRun[n] >= 3 && vRun[n] >= 3) {
          backbone[n] = 1;
          queue[tail++] = n;
        }
      };
      if (x > 0) tryAdd(cur - 1);
      if (x + 1 < width) tryAdd(cur + 1);
      if (y > 0) tryAdd(cur - width);
      if (y + 1 < height) tryAdd(cur + width);
    }
  } else {
    // Thin wireframe or relaxed pass: keep any long orthogonal strokes
    for (let i = 0; i < total; i++) {
      if (!cleaned[i]) continue;
      if (hRun[i] >= minWallLen || vRun[i] >= minWallLen) {
        backbone[i] = 1;
      }
    }
  }

  // Remove isolated tiny furniture/symbol blocks that don't span a real wall length
  const visited = new Uint8Array(total);
  const q = new Int32Array(total);
  const minCompSpan = Math.max(14, Math.round(minWallLen * 0.95));
  const minCompPx = thickRegime ? Math.max(45, minWallLen * 2) : Math.max(20, minWallLen);

  for (let i = 0; i < total; i++) {
    if (!backbone[i] || visited[i]) continue;
    let h = 0, t = 0;
    q[t++] = i;
    visited[i] = 1;
    let cMinX = width, cMaxX = 0, cMinY = height, cMaxY = 0;
    while (h < t) {
      const cur = q[h++];
      const x = cur % width;
      const y = (cur - x) / width;
      if (x < cMinX) cMinX = x;
      if (x > cMaxX) cMaxX = x;
      if (y < cMinY) cMinY = y;
      if (y > cMaxY) cMaxY = y;
      if (x > 0 && backbone[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; q[t++] = cur - 1; }
      if (x + 1 < width && backbone[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; q[t++] = cur + 1; }
      if (y > 0 && backbone[cur - width] && !visited[cur - width]) { visited[cur - width] = 1; q[t++] = cur - width; }
      if (y + 1 < height && backbone[cur + width] && !visited[cur + width]) { visited[cur + width] = 1; q[t++] = cur + width; }
    }
    const span = Math.max(cMaxX - cMinX + 1, cMaxY - cMinY + 1);
    if (t < minCompPx || span < minCompSpan) {
      for (let k = 0; k < t; k++) backbone[q[k]] = 0;
    }
  }

  return { backbone, thickRegime };
}

/**
 * Find the main apartment bounding box from the wall backbone, ignoring detached logos/compasses/title bars.
 */
function findMainWallBounds(backbone: Uint8Array, width: number, height: number): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  pixelCount: number;
} {
  const total = width * height;
  const visited = new Uint8Array(total);
  const q = new Int32Array(total);
  type Comp = { minX: number; maxX: number; minY: number; maxY: number; size: number };
  const comps: Comp[] = [];

  for (let i = 0; i < total; i++) {
    if (!backbone[i] || visited[i]) continue;
    let h = 0, t = 0;
    q[t++] = i;
    visited[i] = 1;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    while (h < t) {
      const cur = q[h++];
      const x = cur % width;
      const y = (cur - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && backbone[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; q[t++] = cur - 1; }
      if (x + 1 < width && backbone[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; q[t++] = cur + 1; }
      if (y > 0 && backbone[cur - width] && !visited[cur - width]) { visited[cur - width] = 1; q[t++] = cur - width; }
      if (y + 1 < height && backbone[cur + width] && !visited[cur + width]) { visited[cur + width] = 1; q[t++] = cur + width; }
    }
    comps.push({ minX, maxX, minY, maxY, size: t });
  }

  if (!comps.length) {
    return { minX: width, maxX: 0, minY: height, maxY: 0, pixelCount: 0 };
  }

  comps.sort((a, b) => b.size - a.size);
  const main = comps[0];
  let minX = main.minX, maxX = main.maxX, minY = main.minY, maxY = main.maxY;
  let pixelCount = main.size;

  // Iteratively merge nearby major wall components (e.g. separated by entry doors or balcony openings)
  const margin = Math.max(36, Math.round(Math.max(width, height) * 0.14));
  const used = new Uint8Array(comps.length);
  used[0] = 1;
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < comps.length; i++) {
      if (used[i]) continue;
      const c = comps[i];
      if (c.size < main.size * 0.015) continue;
      const near =
        c.maxX >= minX - margin &&
        c.minX <= maxX + margin &&
        c.maxY >= minY - margin &&
        c.minY <= maxY + margin;
      if (near) {
        used[i] = 1;
        minX = Math.min(minX, c.minX);
        maxX = Math.max(maxX, c.maxX);
        minY = Math.min(minY, c.minY);
        maxY = Math.max(maxY, c.maxY);
        pixelCount += c.size;
        changed = true;
      }
    }
  }

  return { minX, maxX, minY, maxY, pixelCount };
}

/**
 * Directional morphological closing along horizontal & vertical wall axes.
 * Bridges both mid-wall doorways (0.45m..2.35m) AND corner doorways (wall running into a perpendicular wall)
 * without ever falsely closing across narrow hallways or bathrooms, and records exact door center candidates.
 */
function sealDoorGapsDirectional(
  backbone: Uint8Array,
  width: number,
  height: number,
  scale: number,
  ids: Int32Array,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  maxDoorMetres = 2.35,
): Pt[] {
  if (0.45 / scale < 4) return [];
  const { hRun, vRun } = computeAxisRuns(backbone, width, height);
  const candidates: Pt[] = [];

  const minGap = Math.max(4, Math.round(0.45 / scale));
  const maxDoorGap = Math.max(minGap + 6, Math.round(maxDoorMetres / scale));
  // Collinear wall piers flanking wide bay windows or balcony sliding doors can span up to ~3.6m
  const maxWindowGap = Math.max(maxDoorGap, Math.round(3.6 / scale));
  // Interior corner doors are typically 0.7m..1.45m; keep <= 1.55m so T-walls never bridge across narrow rooms
  const maxCornerGap = Math.max(minGap + 4, Math.round(1.55 / scale));
  const minPierRun = Math.max(4, Math.round(0.22 / scale));
  const minStrongRun = Math.max(7, Math.round(0.38 / scale));
  const minPerpWall = Math.max(8, Math.round(0.45 / scale));

  for (const across of [true, false]) {
    const length = across ? width : height;
    const count = across ? height : width;
    const pixel = (line: number, pos: number) => (across ? line * width + pos : pos * width + line);
    const perpRunAt = (line: number, pos: number) => (across ? vRun[pixel(line, pos)] : hRun[pixel(line, pos)]);
    // A genuine collinear pier has wall-thickness perpendicular run at one of its tips
    // (as opposed to a crossing perpendicular T-wall whose perpendicular run spans the whole room on both ends)
    const maxPierTipPerp = Math.max(8, Math.round(0.48 / scale));
    const isCollinearPier = (line: number, segStart: number, segEnd: number): boolean => {
      const segLen = segEnd - segStart;
      if (segLen < minPierRun) return false;
      const pA = perpRunAt(line, Math.min(segEnd - 1, segStart + 1));
      const pB = perpRunAt(line, Math.max(segStart, segEnd - 2));
      return Math.min(pA, pB) <= maxPierTipPerp;
    };

    const axisMin = across ? bounds.minY : bounds.minX;
    const axisMax = across ? bounds.maxY : bounds.maxX;
    const outerBand = Math.max(12, Math.round((axisMax - axisMin) * 0.12));
    // Check whether a gap [gStart, gEnd] on `line` sits on the building's exterior facade
    const isExteriorGap = (line: number, gStart: number, gEnd: number): boolean => {
      if (line <= axisMin + outerBand || line >= axisMax - outerBand) return true;
      const pad = Math.max(2, Math.floor((gEnd - gStart) * 0.2));
      const a = gStart + pad;
      const b = gEnd - pad;
      if (b <= a) return false;
      const step = Math.max(2, Math.floor((b - a) / 8));
      let clearNeg = true;
      for (let l = line - 6; l >= 0 && clearNeg; l -= 4) {
        for (let p = a; p <= b; p += step) {
          if (backbone[pixel(l, p)]) { clearNeg = false; break; }
        }
      }
      if (clearNeg) return true;
      let clearPos = true;
      for (let l = line + 6; l < count && clearPos; l += 4) {
        for (let p = a; p <= b; p += step) {
          if (backbone[pixel(l, p)]) { clearPos = false; break; }
        }
      }
      return clearPos;
    };

    let previous: Array<[number, number]> = [];
    for (let line = 0; line < count; line++) {
      const gaps: Array<[number, number]> = [];
      let lastStart = -1;
      let lastEnd = -1;
      let lastWidth = 0;

      for (let cursor = 0; cursor < length; ) {
        while (cursor < length && !backbone[pixel(line, cursor)]) cursor++;
        const start = cursor;
        while (cursor < length && backbone[pixel(line, cursor)]) cursor++;
        const curWidth = cursor - start;

        if (lastEnd >= 0 && start < length) {
          const gap = start - lastEnd;
          if (gap >= minGap && gap <= maxWindowGap) {
            const leftPier = isCollinearPier(line, lastStart, lastEnd);
            const rightPier = isCollinearPier(line, start, cursor);

            const bothCollinear =
              leftPier &&
              rightPier &&
              (Math.max(lastWidth, curWidth) >= minStrongRun || gap <= Math.round(1.25 / scale));

            const cornerAllowed = gap <= maxCornerGap || isExteriorGap(line, lastEnd, start);

            const leftCorner =
              cornerAllowed &&
              leftPier &&
              lastWidth >= minStrongRun &&
              curWidth >= 2 &&
              perpRunAt(line, Math.min(length - 1, start)) >= minPerpWall;

            const rightCorner =
              cornerAllowed &&
              rightPier &&
              curWidth >= minStrongRun &&
              lastWidth >= 2 &&
              perpRunAt(line, Math.max(0, lastEnd - 1)) >= minPerpWall;

            if (bothCollinear || leftCorner || rightCorner) {
              gaps.push([lastEnd, start]);
            }
          }
        }
        lastStart = start;
        lastEnd = cursor;
        lastWidth = curWidth;
      }

      for (const [start, end] of gaps) {
        if (!previous.some(([a, b]) => Math.abs(start - a) <= 3 && Math.abs(end - b) <= 3)) continue;
        for (let p = start; p < end; p++) {
          if (line > 0) ids[pixel(line - 1, p)] = -1;
          ids[pixel(line, p)] = -1;
        }
        // Only emit door markers for doorway-sized spans (<= maxDoorGap); wider spans are windows/glazing
        if (end - start <= maxDoorGap) {
          const mid = (start + end) / 2;
          const point = across ? { x: mid, z: line - 0.5 } : { x: line - 0.5, z: mid };
          if (
            candidates.length < 72 &&
            !candidates.some((p) => Math.hypot(p.x - point.x, p.z - point.z) * scale < 0.42)
          ) {
            candidates.push(point);
          }
        }
      }
      previous = gaps;
    }
  }
  return candidates;
}

function outline(cells: number[], ids: Int32Array, region: number, width: number): Pt[] {
  const stride = width + 1;
  const edges = new Map<number, number[]>();
  function edge(from: number, to: number) {
    const ends = edges.get(from);
    if (ends) ends.push(to);
    else edges.set(from, [to]);
  }
  for (const cell of cells) {
    const x = cell % width, y = Math.floor(cell / width), v = y * stride + x;
    if (ids[cell - width] !== region) edge(v, v + 1);
    if (ids[cell + 1] !== region) edge(v + 1, v + 1 + stride);
    if (ids[cell + width] !== region) edge(v + 1 + stride, v + stride);
    if (ids[cell - 1] !== region) edge(v + stride, v);
  }
  let largest: Pt[] = [];
  let area = 0;
  while (edges.size) {
    const first = edges.keys().next().value!;
    const loop: Pt[] = [];
    let at = first;
    do {
      loop.push({ x: at % stride, z: Math.floor(at / stride) });
      const ends = edges.get(at);
      if (!ends) break;
      const next = ends.pop()!;
      if (!ends.length) edges.delete(at);
      at = next;
    } while (at !== first);
    const size = at === first ? polygonArea(loop) : 0;
    if (size > area) {
      largest = loop;
      area = size;
    }
  }
  const line = largest.filter((p, i, all) => {
    const a = all[(i + all.length - 1) % all.length], b = all[(i + 1) % all.length];
    return (a.x - p.x) * (b.z - p.z) !== (a.z - p.z) * (b.x - p.x);
  });
  function simplify(points: Pt[], epsilon: number): Pt[] {
    if (points.length < 3) return points;
    let split = 0, farthest = epsilon;
    for (let i = 1; i < points.length - 1; i++) {
      const d = distanceToEdge(points[i], points[0], points[points.length - 1]);
      if (d > farthest) { split = i; farthest = d; }
    }
    if (!split) return [points[0], points[points.length - 1]];
    return [...simplify(points.slice(0, split + 1), epsilon).slice(0, -1), ...simplify(points.slice(split), epsilon)];
  }
  const end = Math.floor(line.length / 2);
  const simplified =
    line.length < 5
      ? line
      : [...simplify(line.slice(0, end + 1), 2.2).slice(0, -1), ...simplify([...line.slice(end), line[0]], 2.2).slice(0, -1)];

  // Gently snap nearly horizontal/vertical edges (<= 3.5 deg, max 2px vertex shift)
  if (simplified.length >= 4) {
    const tanMax = Math.tan((3.5 * Math.PI) / 180);
    const reg = simplified.map((p) => ({ ...p }));
    for (let i = 0; i < reg.length; i++) {
      const a = reg[i], b = reg[(i + 1) % reg.length];
      const dx = Math.abs(b.x - a.x), dz = Math.abs(b.z - a.z);
      if (dx > 6 && dz > 0 && dz <= 4 && dz / dx <= tanMax) {
        const midZ = Math.round(((a.z + b.z) / 2) * 2) / 2;
        a.z = midZ; b.z = midZ;
      } else if (dz > 6 && dx > 0 && dx <= 4 && dx / dz <= tanMax) {
        const midX = Math.round(((a.x + b.x) / 2) * 2) / 2;
        a.x = midX; b.x = midX;
      }
    }
    const clean = reg.filter((p, i, all) => {
      const a = all[(i + all.length - 1) % all.length], b = all[(i + 1) % all.length];
      if (Math.hypot(p.x - a.x, p.z - a.z) < 0.5) return false;
      const cross = (a.x - p.x) * (b.z - p.z) - (a.z - p.z) * (b.x - p.x);
      return Math.abs(cross) > 0.5;
    });
    if (clean.length >= 3 && polygonArea(clean) >= polygonArea(simplified) * 0.85) {
      return clean;
    }
  }
  return simplified;
}

function hasSelfIntersection(poly: Pt[]): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  const segInter = (a: Pt, b: Pt, c: Pt, d: Pt) => {
    if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return true;
    return (
      distanceToEdge(a, c, d) < 0.001 ||
      distanceToEdge(b, c, d) < 0.001 ||
      distanceToEdge(c, a, b) < 0.001 ||
      distanceToEdge(d, a, b) < 0.001
    );
  };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.01) return true;
    for (let j = i + 2; j < poly.length; j++) {
      if (i === 0 && j === poly.length - 1) continue;
      if (segInter(a, b, poly[j], poly[(j + 1) % poly.length])) return true;
    }
  }
  return false;
}

/**
 * Heuristic room classification based on area, aspect ratio, and exterior perimeter contact.
 */
function inferRoomKinds(
  rooms: Array<{ polygon: Pt[]; area: number }>,
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): RoomKind[] {
  const n = rooms.length;
  const kinds: RoomKind[] = new Array(n).fill("other");
  if (n === 0) return kinds;

  const meta = rooms.map((r, idx) => {
    const xs = r.polygon.map((p) => p.x);
    const zs = r.polygon.map((p) => p.z);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const w = Math.max(0.1, maxX - minX);
    const h = Math.max(0.1, maxZ - minZ);
    const aspect = Math.max(w / h, h / w);
    const eps = 0.55;
    const onOuter =
      minX <= bounds.minX + eps ||
      maxX >= bounds.maxX - eps ||
      minZ <= bounds.minZ + eps ||
      maxZ >= bounds.maxZ - eps;
    return { idx, area: r.area, aspect, onOuter };
  });

  const byAreaDesc = [...meta].sort((a, b) => b.area - a.area);
  if (n === 1) {
    kinds[0] = "living";
    return kinds;
  }
  if (n === 2) {
    kinds[byAreaDesc[0].idx] = "living";
    kinds[byAreaDesc[1].idx] = byAreaDesc[1].area < 6.5 ? "bathroom" : "bedroom";
    return kinds;
  }

  // Largest room is almost always living/dining
  kinds[byAreaDesc[0].idx] = "living";

  let hasKitchen = false;
  let bedroomCount = 0;

  // Identify balconies first (narrow rooms on exterior boundary)
  for (const m of meta) {
    if (kinds[m.idx] !== "other") continue;
    if (m.onOuter && m.aspect >= 2.25 && m.area <= 14.5) {
      kinds[m.idx] = "balcony";
    }
  }

  // Classify small rooms (<= 5.8 m²) as bathroom / kitchen / storage
  const smalls = meta.filter((m) => kinds[m.idx] === "other" && m.area <= 5.8).sort((a, b) => a.area - b.area);
  for (let i = 0; i < smalls.length; i++) {
    const m = smalls[i];
    if (i === 0) {
      kinds[m.idx] = "bathroom";
    } else if (!hasKitchen && m.area >= 3.2) {
      kinds[m.idx] = "kitchen";
      hasKitchen = true;
    } else {
      kinds[m.idx] = "bathroom";
    }
  }

  // Classify medium/large rooms as bedrooms / study / kitchen
  const mediums = meta.filter((m) => kinds[m.idx] === "other").sort((a, b) => b.area - a.area);
  for (const m of mediums) {
    if (m.aspect >= 2.5 && !m.onOuter && m.area < 10) {
      kinds[m.idx] = "other"; // interior hallway
    } else if (!hasKitchen && m.area <= 10.5 && mediums.length >= 3 && m === mediums[mediums.length - 1]) {
      kinds[m.idx] = "kitchen";
      hasKitchen = true;
    } else if (bedroomCount >= 2 && m.area <= 9.5) {
      kinds[m.idx] = "study";
    } else {
      kinds[m.idx] = "bedroom";
      bedroomCount++;
    }
  }

  return kinds;
}

function runExtractionPass(
  normLum: Uint8Array,
  rgb: Uint8Array | undefined,
  width: number,
  height: number,
  widthMetres: number,
  relax: boolean,
): {
  regions: Region[];
  doorCandidates: Pt[];
  backbone: Uint8Array;
  rawMask: Uint8Array;
  hollowDoubleLineMask: Uint8Array;
  bounds: { minX: number; maxX: number; minY: number; maxY: number; pixelCount: number };
  scale: number;
} | null {
  const rawMask = extractWallCandidates(normLum, rgb, width, height, relax);
  const { filled: doubleFilled, hollowDoubleLineMask } = fillDoubleLineWalls(rawMask, width, height);
  const { backbone } = extractWallBackbone(doubleFilled, width, height, relax);

  // In relaxed pass, gently dilate wall backbone by 1px to bridge faint hairlines
  let working = backbone;
  if (relax) {
    const dil = new Uint8Array(backbone);
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (backbone[idx]) {
          dil[idx - 1] = 1;
          dil[idx + 1] = 1;
          dil[idx - width] = 1;
          dil[idx + width] = 1;
        }
      }
    }
    working = dil;
  }

  const bounds = findMainWallBounds(working, width, height);
  const spanX = bounds.maxX - bounds.minX + 1;
  const scale = spanX > 0 ? widthMetres / spanX : 0;
  if (!Number.isFinite(scale) || scale <= 0 || spanX < 8) return null;

  const ids = new Int32Array(width * height);
  for (let i = 0; i < working.length; i++) {
    if (working[i]) ids[i] = -1;
  }

  const doorCandidates = sealDoorGapsDirectional(working, width, height, scale, ids, bounds, relax ? 2.85 : 2.35);

  const regions: Region[] = [];
  let id = 0;
  const minCells = Math.max(60, Math.round(0.75 / (scale * scale)));
  const margin = Math.max(24, Math.round(spanX * 0.12));

  for (let i = 0; i < ids.length; i++) {
    if (ids[i]) continue;
    const cells = [i];
    const region = ++id;
    ids[i] = region;
    let outside = false;
    let rMinX = width, rMaxX = 0, rMinY = height, rMaxY = 0;
    let lawnPx = 0;

    for (let j = 0; j < cells.length; j++) {
      const cell = cells[j];
      const x = cell % width;
      const y = (cell - x) / width;
      if (x < rMinX) rMinX = x;
      if (x > rMaxX) rMaxX = x;
      if (y < rMinY) rMinY = y;
      if (y > rMaxY) rMaxY = y;
      if (rgb) {
        const o = cell * 3;
        if (isOutdoorLawnPixel(rgb[o], rgb[o + 1], rgb[o + 2], normLum[cell])) lawnPx++;
      }
      if (x === 0 || x === width - 1 || y === 0 || y === height - 1) outside = true;
      const nUp = cell - width;
      const nDown = cell + width;
      if (y > 0 && ids[nUp] === 0) { ids[nUp] = region; cells.push(nUp); }
      if (y + 1 < height && ids[nDown] === 0) { ids[nDown] = region; cells.push(nDown); }
      if (x > 0 && ids[cell - 1] === 0) { ids[cell - 1] = region; cells.push(cell - 1); }
      if (x + 1 < width && ids[cell + 1] === 0) { ids[cell + 1] = region; cells.push(cell + 1); }
    }

    if (!outside && cells.length >= minCells) {
      // Discard regions outside the main apartment cluster (e.g. title blocks or legend frames)
      const insideCluster =
        rMaxX >= bounds.minX - margin &&
        rMinX <= bounds.maxX + margin &&
        rMaxY >= bounds.minY - margin &&
        rMinY <= bounds.maxY + margin;
      if (!insideCluster) continue;
      regions.push({
        boundary: outline(cells, ids, region, width),
        cellsCount: cells.length,
        bbox: { minX: rMinX, maxX: rMaxX, minY: rMinY, maxY: rMaxY },
        greenLawnRatio: cells.length > 0 ? lawnPx / cells.length : 0,
      });
    }
  }

  // Keep top 30 largest genuine rooms if a noisy image spawned extra fragments
  if (regions.length > 30) {
    regions.sort((a, b) => b.cellsCount - a.cellsCount);
    regions.length = 30;
  }

  return { regions, doorCandidates, backbone: working, rawMask, hollowDoubleLineMask, bounds, scale };
}

/**
 * Extract normalized main wall bounding box and Manhattan horizontal/vertical wall projection peaks
 * from a raster floorplan. Used both for high-res VLM pre-cropping and VLM-to-CV wall peak snapping.
 */
export function analyzeRasterStructure({ pixels, width, height, rgb }: Raster): RasterStructureAnalysis {
  if (!width || !height || pixels.length < width * height) {
    return {
      mainBounds: null,
      vPeaks: [],
      hPeaks: [],
      wallPixelCount: 0,
      enclosedRoomCount: 0,
      connectedComponents: 0,
      bboxFillRatio: 0,
      cvCropReliable: false,
    };
  }
  const normLum = normalizeIllumination(pixels, width, height);
  let rawMask = extractWallCandidates(normLum, rgb, width, height, false);
  let { filled } = fillDoubleLineWalls(rawMask, width, height);
  let { backbone } = extractWallBackbone(filled, width, height, false);
  let bounds = findMainWallBounds(backbone, width, height);

  if (bounds.pixelCount < Math.max(80, Math.round(Math.min(width, height) * 0.25))) {
    rawMask = extractWallCandidates(normLum, rgb, width, height, true);
    ({ filled } = fillDoubleLineWalls(rawMask, width, height));
    ({ backbone } = extractWallBackbone(filled, width, height, true));
    bounds = findMainWallBounds(backbone, width, height);
  }

  const spanX = bounds.maxX - bounds.minX + 1;
  const spanY = bounds.maxY - bounds.minY + 1;
  if (bounds.pixelCount < 40 || spanX < 24 || spanY < 24) {
    return {
      mainBounds: null,
      vPeaks: [],
      hPeaks: [],
      wallPixelCount: bounds.pixelCount,
      enclosedRoomCount: 0,
      connectedComponents: 0,
      bboxFillRatio: 0,
      cvCropReliable: false,
    };
  }

  const colCounts = new Float32Array(width);
  const rowCounts = new Float32Array(height);
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    const rowOff = y * width;
    let rSum = 0;
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      if (backbone[rowOff + x]) {
        colCounts[x]++;
        rSum++;
      }
    }
    rowCounts[y] = rSum;
  }

  const extractPeaks = (counts: Float32Array, start: number, end: number, minHeight: number, totalDim: number): number[] => {
    const raw: Array<{ pos: number; val: number }> = [];
    let i = start;
    while (i <= end) {
      if (counts[i] < minHeight) {
        i++;
        continue;
      }
      let wSum = 0;
      let pSum = 0;
      let maxV = 0;
      while (i <= end && counts[i] >= minHeight * 0.65) {
        wSum += counts[i];
        pSum += i * counts[i];
        if (counts[i] > maxV) maxV = counts[i];
        i++;
      }
      if (wSum > 0 && maxV >= minHeight) {
        raw.push({ pos: pSum / wSum, val: maxV });
      }
    }
    // Merge peaks closer than ~1.5% of span
    const minSep = Math.max(4, Math.round((end - start + 1) * 0.015));
    const merged: Array<{ pos: number; val: number }> = [];
    for (const pk of raw) {
      const prev = merged[merged.length - 1];
      if (prev && pk.pos - prev.pos <= minSep) {
        if (pk.val > prev.val) {
          prev.pos = pk.pos;
          prev.val = pk.val;
        }
      } else {
        merged.push({ ...pk });
      }
    }
    return merged.map((m) => Math.max(0, Math.min(1, m.pos / Math.max(1, totalDim))));
  };

  const vPeaks = extractPeaks(colCounts, bounds.minX, bounds.maxX, Math.max(10, spanY * 0.14), width);
  const hPeaks = extractPeaks(rowCounts, bounds.minY, bounds.maxY, Math.max(10, spanX * 0.14), height);

  // Fast enclosed-room topology reliability probe so noisy colored brochures never blind-crop VLM input
  const nominalScale = 10 / Math.max(1, spanX);
  const probeIds = new Int32Array(width * height);
  for (let i = 0; i < backbone.length; i++) {
    if (backbone[i]) probeIds[i] = -1;
  }
  sealDoorGapsDirectional(backbone, width, height, nominalScale, probeIds, bounds, 2.35);

  const minProbeCells = Math.max(60, Math.round(0.75 / (nominalScale * nominalScale)));
  const probeMargin = Math.max(24, Math.round(spanX * 0.12));
  const probeRegions: Array<{ cells: number; minX: number; maxX: number; minY: number; maxY: number }> = [];
  let probeId = 0;
  for (let i = 0; i < probeIds.length; i++) {
    if (probeIds[i]) continue;
    const region = ++probeId;
    probeIds[i] = region;
    const stack = [i];
    let outside = false;
    let rMinX = width, rMaxX = 0, rMinY = height, rMaxY = 0;
    for (let head = 0; head < stack.length; head++) {
      const cell = stack[head];
      const cx = cell % width;
      const cy = (cell - cx) / width;
      if (cx < rMinX) rMinX = cx;
      if (cx > rMaxX) rMaxX = cx;
      if (cy < rMinY) rMinY = cy;
      if (cy > rMaxY) rMaxY = cy;
      if (cx === 0 || cx === width - 1 || cy === 0 || cy === height - 1) outside = true;
      if (cy > 0 && probeIds[cell - width] === 0) { probeIds[cell - width] = region; stack.push(cell - width); }
      if (cy + 1 < height && probeIds[cell + width] === 0) { probeIds[cell + width] = region; stack.push(cell + width); }
      if (cx > 0 && probeIds[cell - 1] === 0) { probeIds[cell - 1] = region; stack.push(cell - 1); }
      if (cx + 1 < width && probeIds[cell + 1] === 0) { probeIds[cell + 1] = region; stack.push(cell + 1); }
    }
    if (
      !outside &&
      stack.length >= minProbeCells &&
      rMaxX >= bounds.minX - probeMargin &&
      rMinX <= bounds.maxX + probeMargin &&
      rMaxY >= bounds.minY - probeMargin &&
      rMinY <= bounds.maxY + probeMargin
    ) {
      probeRegions.push({ cells: stack.length, minX: rMinX, maxX: rMaxX, minY: rMinY, maxY: rMaxY });
    }
  }

  const enclosedRoomCount = probeRegions.length;
  const totalEnclosedCells = probeRegions.reduce((s, r) => s + r.cells, 0);
  const bboxFillRatio = Math.round(Math.min(1, totalEnclosedCells / Math.max(1, spanX * spanY)) * 1000) / 1000;

  let connectedComponents = 0;
  if (enclosedRoomCount > 0) {
    const gapPx = Math.max(8, Math.round(0.48 / nominalScale));
    const minOverlapPx = Math.max(6, Math.round(0.35 / nominalScale));
    const seen = new Uint8Array(enclosedRoomCount);
    const touches = (
      a: { minX: number; maxX: number; minY: number; maxY: number },
      b: { minX: number; maxX: number; minY: number; maxY: number },
    ) => {
      const ovX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      const ovY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
      const gapX = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
      const gapY = Math.max(0, Math.max(a.minY - b.maxY, b.minY - a.maxY));
      return (gapX <= gapPx && ovY >= minOverlapPx) || (gapY <= gapPx && ovX >= minOverlapPx);
    };
    for (let i = 0; i < enclosedRoomCount; i++) {
      if (seen[i]) continue;
      connectedComponents++;
      seen[i] = 1;
      const q = [i];
      for (let h = 0; h < q.length; h++) {
        const cur = q[h];
        for (let j = 0; j < enclosedRoomCount; j++) {
          if (!seen[j] && touches(probeRegions[cur], probeRegions[j])) {
            seen[j] = 1;
            q.push(j);
          }
        }
      }
    }
  }

  const normW = spanX / Math.max(1, width);
  const normH = spanY / Math.max(1, height);
  const normAreaFrac = normW * normH;
  const cvCropReliable =
    enclosedRoomCount >= 3 &&
    connectedComponents === 1 &&
    bboxFillRatio >= 0.45 &&
    normW >= 0.18 &&
    normH >= 0.18 &&
    normAreaFrac >= 0.35 &&
    normAreaFrac <= 0.85;

  return {
    mainBounds: {
      x: bounds.minX / Math.max(1, width),
      y: bounds.minY / Math.max(1, height),
      w: normW,
      h: normH,
    },
    vPeaks,
    hPeaks,
    wallPixelCount: bounds.pixelCount,
    enclosedRoomCount,
    connectedComponents,
    bboxFillRatio,
    cvCropReliable,
  };
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function cleanOrthoPolygon(poly: Pt[]): Pt[] {
  let pts = poly.map((p) => ({ x: r3(p.x), z: r3(p.z) }));
  for (let pass = 0; pass < 3 && pts.length >= 3; pass++) {
    const dedup: Pt[] = [];
    for (const p of pts) {
      const prev = dedup[dedup.length - 1];
      if (!prev || Math.hypot(p.x - prev.x, p.z - prev.z) >= 0.008) {
        dedup.push(p);
      }
    }
    while (dedup.length >= 2 && Math.hypot(dedup[0].x - dedup[dedup.length - 1].x, dedup[0].z - dedup[dedup.length - 1].z) < 0.008) {
      dedup.pop();
    }
    if (dedup.length < 3) return dedup;
    const pruned: Pt[] = [];
    for (let i = 0; i < dedup.length; i++) {
      const prev = dedup[(i + dedup.length - 1) % dedup.length];
      const cur = dedup[i];
      const next = dedup[(i + 1) % dedup.length];
      const dx1 = cur.x - prev.x;
      const dz1 = cur.z - prev.z;
      const dx2 = next.x - cur.x;
      const dz2 = next.z - cur.z;
      const len1 = Math.hypot(dx1, dz1);
      const len2 = Math.hypot(dx2, dz2);
      if (len1 < 0.008 || len2 < 0.008) continue;
      const cross = Math.abs(dx1 * dz2 - dz1 * dx2);
      const span = Math.hypot(next.x - prev.x, next.z - prev.z);
      if (cross <= 0.002 * Math.max(0.5, span)) continue;
      pruned.push(cur);
    }
    if (pruned.length === pts.length) break;
    pts = pruned;
  }
  return pts;
}

function isValidSnappedPolygon(poly: Pt[]): boolean {
  if (poly.length < 3 || polygonArea(poly) < 0.45) return false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.006) return false;
  }
  return !hasSelfIntersection(poly);
}

function polygonsOverlapStrict(polys: Pt[][]): boolean {
  const inside = (p: Pt, poly: Pt[]) =>
    pointInPolygon(p, poly) &&
    poly.every((q, k) => distanceToEdge(p, q, poly[(k + 1) % poly.length]) > 0.025);
  const samples = (poly: Pt[]) => {
    const pts = poly.flatMap((p, k) => {
      const q = poly[(k + 1) % poly.length];
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }];
    });
    const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    const cz = poly.reduce((s, p) => s + p.z, 0) / poly.length;
    pts.push({ x: cx, z: cz });
    return pts;
  };
  for (let i = 0; i < polys.length; i++) {
    const a = polys[i];
    const sA = samples(a);
    for (let j = i + 1; j < polys.length; j++) {
      const b = polys[j];
      if (sA.some((p) => inside(p, b)) || samples(b).some((p) => inside(p, a))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Snap opposing parallel interior room walls separated by physical wall thickness (0.002m < gap <= 0.45m)
 * onto their shared wall centerline so CV-traced rooms achieve the same zero-gap shared-wall topology as
 * VLM & DXF floorplans. Gaps > 0.45m (true floating island rooms) are NEVER bridged.
 */
export function snapAdjacentRoomWallsToCenterline(
  polygons: Pt[][],
  opts?: { maxGapM?: number; minOverlapM?: number },
): Pt[][] {
  if (polygons.length < 2) return polygons.map((poly) => poly.map((p) => ({ ...p })));
  const maxGapM = opts?.maxGapM ?? 0.45;
  const minOverlapM = opts?.minOverlapM ?? 0.35;

  type AxisEdge = {
    rIdx: number;
    eIdx: number;
    coord: number;
    sMin: number;
    sMax: number;
    len: number;
    outward: 1 | -1;
  };
  type FacingPair = {
    e1: AxisEdge;
    e2: AxisEdge;
    mid: number;
    gap: number;
    oMin: number;
    oMax: number;
    overlap: number;
  };

  let working = polygons.map((poly) => poly.map((p) => ({ x: r3(p.x), z: r3(p.z) })));

  for (const axis of ["x", "z"] as const) {
    const edges: AxisEdge[] = [];
    for (let rIdx = 0; rIdx < working.length; rIdx++) {
      const poly = working[rIdx];
      for (let eIdx = 0; eIdx < poly.length; eIdx++) {
        const a = poly[eIdx];
        const b = poly[(eIdx + 1) % poly.length];
        const isAligned =
          axis === "x"
            ? Math.abs(b.x - a.x) <= 0.045 && Math.abs(b.z - a.z) >= 0.2
            : Math.abs(b.z - a.z) <= 0.045 && Math.abs(b.x - a.x) >= 0.2;
        if (!isAligned) continue;
        const coord = axis === "x" ? (a.x + b.x) / 2 : (a.z + b.z) / 2;
        const sMin = axis === "x" ? Math.min(a.z, b.z) : Math.min(a.x, b.x);
        const sMax = axis === "x" ? Math.max(a.z, b.z) : Math.max(a.x, b.x);
        const len = sMax - sMin;
        const midS = (sMin + sMax) / 2;
        const probeNeg = axis === "x" ? { x: coord - 0.03, z: midS } : { x: midS, z: coord - 0.03 };
        const probePos = axis === "x" ? { x: coord + 0.03, z: midS } : { x: midS, z: coord + 0.03 };
        const inNeg = pointInPolygon(probeNeg, poly);
        const inPos = pointInPolygon(probePos, poly);
        if (inNeg === inPos) continue;
        edges.push({
          rIdx,
          eIdx,
          coord,
          sMin,
          sMax,
          len,
          outward: inNeg ? 1 : -1,
        });
      }
    }

    const rawPairs: FacingPair[] = [];
    for (const e1 of edges) {
      if (e1.outward !== 1) continue;
      for (const e2 of edges) {
        if (e2.outward !== -1 || e2.rIdx === e1.rIdx) continue;
        const gap = e2.coord - e1.coord;
        if (gap <= 0.002 || gap > maxGapM) continue;
        const oMin = Math.max(e1.sMin, e2.sMin);
        const oMax = Math.min(e1.sMax, e2.sMax);
        const overlap = oMax - oMin;
        const reqOverlap = Math.max(0.2, Math.min(minOverlapM, Math.min(e1.len, e2.len) * 0.5));
        if (overlap < reqOverlap) continue;
        const mid = (e1.coord + e2.coord) / 2;
        // Ensure no third room occupies the gap between e1 and e2
        let blocked = false;
        for (const t of [0.25, 0.5, 0.75]) {
          const s = oMin + overlap * t;
          const pt = axis === "x" ? { x: mid, z: s } : { x: s, z: mid };
          for (let k = 0; k < working.length; k++) {
            if (k === e1.rIdx || k === e2.rIdx) continue;
            if (pointInPolygon(pt, working[k])) {
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
        if (blocked) continue;
        rawPairs.push({ e1, e2, mid, gap, oMin, oMax, overlap });
      }
    }

    if (!rawPairs.length) continue;

    // Discard shadowed farther pairs when a closer opposing neighbor already covers >= 50% of the span
    const pairs = rawPairs.filter((p) => {
      for (const other of rawPairs) {
        if (other === p) continue;
        const sameFace =
          (other.e1.rIdx === p.e1.rIdx && other.e1.eIdx === p.e1.eIdx) ||
          (other.e2.rIdx === p.e2.rIdx && other.e2.eIdx === p.e2.eIdx);
        if (!sameFace || other.gap + 0.05 >= p.gap) continue;
        const cov = Math.min(p.oMax, other.oMax) - Math.max(p.oMin, other.oMin);
        if (cov >= p.overlap * 0.5) return false;
      }
      return true;
    });

    // Cluster collinearly aligned facing pairs into unified wall planes (gives crisp 4-way T/cross junctions)
    const visited = new Uint8Array(pairs.length);
    const clusters: Array<{ pairs: FacingPair[]; target: number; totalOverlap: number }> = [];
    for (let i = 0; i < pairs.length; i++) {
      if (visited[i]) continue;
      visited[i] = 1;
      const queue = [i];
      const members: FacingPair[] = [];
      let minMid = pairs[i].mid;
      let maxMid = pairs[i].mid;
      for (let head = 0; head < queue.length; head++) {
        const cur = pairs[queue[head]];
        members.push(cur);
        for (let j = 0; j < pairs.length; j++) {
          if (visited[j]) continue;
          const cand = pairs[j];
          const nextMin = Math.min(minMid, cand.mid);
          const nextMax = Math.max(maxMid, cand.mid);
          if (Math.abs(cur.mid - cand.mid) > 0.12 || nextMax - nextMin > 0.18) continue;
          const spanTouch = Math.max(cur.oMin, cand.oMin) <= Math.min(cur.oMax, cand.oMax) + maxGapM + 0.12;
          if (!spanTouch) continue;
          visited[j] = 1;
          minMid = nextMin;
          maxMid = nextMax;
          queue.push(j);
        }
      }
      const totalOverlap = members.reduce((s, m) => s + m.overlap, 0);
      const target = r3(members.reduce((s, m) => s + m.mid * m.overlap, 0) / Math.max(1e-6, totalOverlap));
      clusters.push({ pairs: members, target, totalOverlap });
    }

    clusters.sort((a, b) => b.totalOverlap - a.totalOverlap);

    // Apply each wall-plane cluster monotonically with strict per-cluster validity & non-overlap guard
    for (const cluster of clusters) {
      const touched = new Map<number, Array<{ eIdx: number; origCoord: number }>>();
      const addTouch = (e: AxisEdge) => {
        const list = touched.get(e.rIdx) ?? [];
        if (!list.some((x) => x.eIdx === e.eIdx)) {
          list.push({ eIdx: e.eIdx, origCoord: e.coord });
          touched.set(e.rIdx, list);
        }
      };
      for (const p of cluster.pairs) {
        addTouch(p.e1);
        addTouch(p.e2);
      }

      const cand = working.map((poly) => poly.map((pt) => ({ ...pt })));
      let valid = true;

      for (const [rIdx, edgeRefs] of touched.entries()) {
        const poly = cand[rIdx];
        const n = poly.length;
        const vertexMask = new Uint8Array(n);
        for (const { eIdx, origCoord } of edgeRefs) {
          const i1 = eIdx;
          const i2 = (eIdx + 1) % n;
          vertexMask[i1] = 1;
          vertexMask[i2] = 1;
          // Propagate across any contiguous collinear vertices along the same wall face so edges never tilt
          let prev = (i1 + n - 1) % n;
          let steps = 0;
          while (steps < n && !vertexMask[prev]) {
            const v = axis === "x" ? poly[prev].x : poly[prev].z;
            if (Math.abs(v - origCoord) <= 0.03) {
              vertexMask[prev] = 1;
              prev = (prev + n - 1) % n;
              steps++;
            } else {
              break;
            }
          }
          let next = (i2 + 1) % n;
          steps = 0;
          while (steps < n && !vertexMask[next]) {
            const v = axis === "x" ? poly[next].x : poly[next].z;
            if (Math.abs(v - origCoord) <= 0.03) {
              vertexMask[next] = 1;
              next = (next + 1) % n;
              steps++;
            } else {
              break;
            }
          }
        }

        for (let k = 0; k < n; k++) {
          if (!vertexMask[k]) continue;
          if (axis === "x") poly[k].x = cluster.target;
          else poly[k].z = cluster.target;
        }
        const cleaned = cleanOrthoPolygon(poly);
        if (!isValidSnappedPolygon(cleaned)) {
          valid = false;
          break;
        }
        cand[rIdx] = cleaned;
      }

      if (valid && !polygonsOverlapStrict(cand)) {
        working = cand;
      }
    }
  }

  // Insert explicit T-junction vertices where snapped walls meet perpendicular shared walls
  const dummyRooms: Room[] = working.map((polygon, i) => ({
    id: `snap-${i}`,
    kind: "other",
    name: { en: "", "zh-Hans": "", "zh-Hant": "", ja: "" },
    polygon,
    area: polygonArea(polygon),
  }));
  const withT = splitTJunctions(dummyRooms).map((r) => r.polygon);
  if (withT.every(isValidSnappedPolygon) && !polygonsOverlapStrict(withT)) {
    return withT;
  }
  return working;
}

function snapRasterWallCluesToRooms(wallClues: WallClue[], polygons: Pt[][]): WallClue[] {
  if (!wallClues.length || !polygons.length) return wallClues;
  const edges: Array<{ a: Pt; b: Pt; ux: number; uz: number; len: number }> = [];
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      edges.push({ a, b, ux: dx / len, uz: dz / len, len });
    }
  }

  const out: WallClue[] = [];
  for (const clue of wallClues) {
    const dx = clue.b.x - clue.a.x;
    const dz = clue.b.z - clue.a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;
    const ux = dx / len;
    const uz = dz / len;
    const mid = { x: (clue.a.x + clue.b.x) / 2, z: (clue.a.z + clue.b.z) / 2 };

    let best: (typeof edges)[number] | null = null;
    let bestDist = 0.35;
    for (const edge of edges) {
      const cos = Math.abs(ux * edge.ux + uz * edge.uz);
      if (cos < 0.88) continue;
      const d = distanceToEdge(mid, edge.a, edge.b);
      if (d < bestDist) {
        bestDist = d;
        best = edge;
      }
    }

    let snapA = clue.a;
    let snapB = clue.b;
    if (best) {
      const ta = Math.max(0, Math.min(best.len, (clue.a.x - best.a.x) * best.ux + (clue.a.z - best.a.z) * best.uz));
      const tb = Math.max(0, Math.min(best.len, (clue.b.x - best.a.x) * best.ux + (clue.b.z - best.a.z) * best.uz));
      const lo = Math.min(ta, tb);
      const hi = Math.max(ta, tb);
      if (hi - lo >= 0.25) {
        snapA = { x: r3(best.a.x + best.ux * lo), z: r3(best.a.z + best.uz * lo) };
        snapB = { x: r3(best.a.x + best.ux * hi), z: r3(best.a.z + best.uz * hi) };
      } else {
        snapA = { x: r3(best.a.x), z: r3(best.a.z) };
        snapB = { x: r3(best.b.x), z: r3(best.b.z) };
      }
    }

    const dup = out.some(
      (c) =>
        c.reason === clue.reason &&
        ((Math.hypot(c.a.x - snapA.x, c.a.z - snapA.z) < 0.2 &&
          Math.hypot(c.b.x - snapB.x, c.b.z - snapB.z) < 0.2) ||
          (Math.hypot(c.a.x - snapB.x, c.a.z - snapB.z) < 0.2 &&
            Math.hypot(c.b.x - snapA.x, c.b.z - snapA.z) < 0.2)),
    );
    if (!dup) out.push({ a: snapA, b: snapB, reason: clue.reason });
  }
  return out;
}

export function planFromRaster(
  { pixels, width, height, rgb }: Raster,
  widthMetres: number,
  format: "png" | "jpg" | "webp" = "png",
  options?: { includeOutdoor?: boolean },
): ImportedFloorplan {
  const normLum = normalizeIllumination(pixels, width, height);

  // Primary pass (strict furniture/text/watermark suppression + double-line wall fill)
  let result = runExtractionPass(normLum, rgb, width, height, widthMetres, false);
  let usedRelaxed = false;

  // Retry pass if primary pass found 0 rooms (e.g. faint scan, thin lines, wide open doorways)
  if (!result || result.regions.length === 0) {
    const relaxed = runExtractionPass(normLum, rgb, width, height, widthMetres, true);
    if (relaxed && (!result || relaxed.regions.length > result.regions.length)) {
      result = relaxed;
      usedRelaxed = true;
    }
  }

  if (!result) {
    throw new Error("No wall strokes found in the image.");
  }

  const { bounds, scale, backbone, rawMask, hollowDoubleLineMask } = result;
  const sourceCrop = {
    x: bounds.minX / Math.max(1, width),
    y: bounds.minY / Math.max(1, height),
    w: (bounds.maxX - bounds.minX + 1) / Math.max(1, width),
    h: (bounds.maxY - bounds.minY + 1) / Math.max(1, height),
  };

  // Never dead-end with 0 rooms on extreme blurry/hand-drawn sketches that still have visible walls:
  // return an editable low-confidence outer-bound starter room aligned to the underlay image.
  if (!result.regions.length) {
    const spanX = bounds.maxX - bounds.minX + 1;
    const spanY = bounds.maxY - bounds.minY + 1;
    if (spanX < 28 || spanY < 28) {
      throw new Error("No enclosed rooms found. Use a clean, cropped plan or configure a vision model.");
    }
    const wM = Math.max(2, Math.min(35, Math.round(spanX * scale * 100) / 100));
    const hM = Math.max(2, Math.min(35, Math.round(spanY * scale * 100) / 100));
    return validateImportedPlan({
      format,
      rooms: [
        {
          kind: "living",
          polygon: [
            { x: 0, z: 0 },
            { x: wM, z: 0 },
            { x: wM, z: hM },
            { x: 0, z: hM },
          ],
        },
      ],
      doors: [],
      wallClues: [],
      recognition: {
        engine: "cv_enhanced",
        confidence: "low",
        sourceCrop,
        note: "Low contrast or open walls detected; use the overlay box tool to outline rooms quickly.",
      },
    });
  }

  const convert = (p: Pt): Pt => ({
    x: Math.round((p.x - bounds.minX) * scale * 1000) / 1000,
    z: Math.round((p.z - bounds.minY) * scale * 1000) / 1000,
  });

  // Convert regions safely (falling back to region bbox if simplification ever created a degenerate loop)
  type ExtractedItem = {
    pxPoly: Pt[];
    rawBoundary: Pt[];
    area: number;
    greenLawnRatio: number;
    isOutdoor: boolean;
    kind: RoomKind;
  };
  const extractedItems: ExtractedItem[] = [];
  for (const reg of result.regions) {
    let pxPoly = reg.boundary;
    let poly = pxPoly.map(convert);
    if (poly.length < 3 || polygonArea(poly) < 0.45 || hasSelfIntersection(poly)) {
      pxPoly = [
        { x: reg.bbox.minX, z: reg.bbox.minY },
        { x: reg.bbox.maxX + 1, z: reg.bbox.minY },
        { x: reg.bbox.maxX + 1, z: reg.bbox.maxY + 1 },
        { x: reg.bbox.minX, z: reg.bbox.maxY + 1 },
      ];
      poly = pxPoly.map(convert);
    }
    const area = polygonArea(poly);
    if (area >= 0.45 && area <= 900) {
      const isOutdoorLawn =
        (reg.greenLawnRatio >= 0.22 && area >= 4.0) ||
        (reg.greenLawnRatio >= 0.38 && area >= 2.0);
      extractedItems.push({
        pxPoly,
        rawBoundary: reg.boundary,
        area,
        greenLawnRatio: reg.greenLawnRatio,
        isOutdoor: isOutdoorLawn,
        kind: isOutdoorLawn ? "courtyard" : "other",
      });
    }
  }

  // Discard tiny wardrobe/shaft slivers (< 1.5 m²) when >= 5 substantial rooms already exist
  const substantialCount = extractedItems.filter((r) => r.area >= 1.5).length;
  if (substantialCount >= 5) {
    const filteredRooms = extractedItems.filter((r) => r.area >= 1.5);
    extractedItems.length = 0;
    extractedItems.push(...filteredRooms);
  }

  if (!extractedItems.length) {
    throw new Error("No enclosed rooms found. Use a clean, cropped plan or configure a vision model.");
  }

  // Classify indoor rooms first so outdoor greenery never steals the "living" classification
  const indoorItems = extractedItems.filter((r) => !r.isOutdoor);
  const outdoorItems = extractedItems.filter((r) => r.isOutdoor);

  const shouldFilterOutdoor = !options?.includeOutdoor && indoorItems.length > 0;
  const keptItems = shouldFilterOutdoor ? indoorItems : extractedItems;
  const excludedItems = shouldFilterOutdoor ? outdoorItems : [];

  // Re-anchor 0-based coordinates when outdoor zones are excluded, and align sourceCrop strictly to kept room polygons
  const keptPxPts = keptItems.flatMap((r) => r.pxPoly);
  const keptPxMinX = Math.min(...keptPxPts.map((p) => p.x));
  const keptPxMaxX = Math.max(...keptPxPts.map((p) => p.x));
  const keptPxMinY = Math.min(...keptPxPts.map((p) => p.z));
  const keptPxMaxY = Math.max(...keptPxPts.map((p) => p.z));

  const originPxX = excludedItems.length > 0 ? keptPxMinX : bounds.minX;
  const originPxY = excludedItems.length > 0 ? keptPxMinY : bounds.minY;

  const alignedConvert = (p: Pt): Pt => ({
    x: Math.round((p.x - originPxX) * scale * 1000) / 1000,
    z: Math.round((p.z - originPxY) * scale * 1000) / 1000,
  });

  const alignedSourceCrop = {
    x: keptPxMinX / Math.max(1, width),
    y: keptPxMinY / Math.max(1, height),
    w: Math.max(1, keptPxMaxX - keptPxMinX) / Math.max(1, width),
    h: Math.max(1, keptPxMaxY - keptPxMinY) / Math.max(1, height),
  };

  const keptMetricRaw = keptItems.map((it) => {
    const polygon = it.pxPoly.map(alignedConvert);
    return { ...it, polygon, area: polygonArea(polygon) };
  });
  // Snap adjacent parallel interior walls across physical wall thickness (<= 0.45m) onto their shared centerline
  // so CV floorplans share exact zero-gap topology with VLM & DXF plans without bridging real island voids (> 0.45m).
  const preSnapBounds = boundsOf(keptMetricRaw.map((r) => ({ polygon: r.polygon }) as Room));
  const snappedPolys = snapAdjacentRoomWallsToCenterline(
    keptMetricRaw.map((r) => r.polygon),
    { maxGapM: 0.45, minOverlapM: 0.35 },
  );
  const keptMetric = keptMetricRaw.map((it, idx) => {
    const polygon = snappedPolys[idx] ?? it.polygon;
    return { ...it, polygon, area: polygonArea(polygon) };
  });
  const postSnapBounds = boundsOf(keptMetric.map((r) => ({ polygon: r.polygon }) as Room));
  const finalSourceCrop =
    remapSourceCropForBounds(preSnapBounds, alignedSourceCrop, postSnapBounds) ?? alignedSourceCrop;
  const excludedMetric = excludedItems.map((it) => {
    const polygon = it.pxPoly.map(alignedConvert);
    return { ...it, polygon, area: polygonArea(polygon) };
  });

  // Infer kinds for indoor rooms only (courtyard/terrace outdoor items keep their outdoor kind)
  const indoorKeptIdx = keptMetric
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => !r.isOutdoor);
  if (indoorKeptIdx.length > 0) {
    const indoorPts = indoorKeptIdx.flatMap(({ r }) => r.polygon);
    const mBounds = {
      minX: Math.min(...indoorPts.map((p) => p.x)),
      maxX: Math.max(...indoorPts.map((p) => p.x)),
      minZ: Math.min(...indoorPts.map((p) => p.z)),
      maxZ: Math.max(...indoorPts.map((p) => p.z)),
    };
    const inferredKinds = inferRoomKinds(
      indoorKeptIdx.map(({ r }) => ({ polygon: r.polygon, area: r.area })),
      mBounds,
    );
    indoorKeptIdx.forEach(({ i }, idx) => {
      keptMetric[i].kind = inferredKinds[idx];
    });
  }

  // Compute solid-filled load-bearing structural clues along active (indoor) room boundaries:
  // Explicitly excludes walls covered by `hollowDoubleLineMask` so CAD hollow double-line partition walls
  // are NEVER misclassified as solid load-bearing walls!
  const wallClues: WallClue[] = [];
  for (const { rawBoundary } of keptMetric) {
    rawBoundary.forEach((a, i) => {
      const b = rawBoundary[(i + 1) % rawBoundary.length];
      const len = Math.hypot(a.x - b.x, a.z - b.z);
      if (len * scale < 0.85) return;
      const samples = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const dx = (b.z - a.z) / len, dz = (a.x - b.x) / len;
        let run = 0;
        let hollowHits = 0;
        let rawSolidHits = 0;
        for (let k = 0.5; k * scale <= 0.65; k += 1) {
          const px = Math.floor(x + dx * k), pz = Math.floor(z + dz * k);
          if (px < 0 || px >= width || pz < 0 || pz >= height) break;
          const idx = pz * width + px;
          if (!backbone[idx]) break;
          run++;
          if (hollowDoubleLineMask[idx]) hollowHits++;
          if (rawMask[idx]) rawSolidHits++;
        }
        return {
          thickM: run * scale,
          run,
          hollowHits,
          rawSolidHits,
        };
      });
      const totalRun = samples.reduce((s, r) => s + r.run, 0);
      if (totalRun < 5) return;
      const hollowRatio = samples.reduce((s, r) => s + r.hollowHits, 0) / totalRun;
      if (hollowRatio >= 0.3) return; // Hollow double-line partition wall -> non-load-bearing
      const solidInkRatio = samples.reduce((s, r) => s + r.rawSolidHits, 0) / totalRun;
      const thickSamples = samples.filter((s) => s.thickM >= 0.2 && s.thickM < 0.64).length;
      if (thickSamples >= 4 && solidInkRatio >= 0.72) {
        wallClues.push({ a: alignedConvert(a), b: alignedConvert(b), reason: "solid_fill" });
      }
    });
  }

  const snappedWallClues = snapRasterWallCluesToRooms(
    wallClues,
    keptMetric.map((r) => r.polygon),
  );

  // Project door candidates cleanly onto nearest active room edge, excluding strictly outdoor-perimeter doors
  const keptEdges: Array<{ a: Pt; b: Pt }> = [];
  for (const r of keptMetric) {
    for (let i = 0; i < r.polygon.length; i++) {
      keptEdges.push({ a: r.polygon[i], b: r.polygon[(i + 1) % r.polygon.length] });
    }
  }
  const outdoorOnlyEdges: Array<{ a: Pt; b: Pt }> = [];
  for (const r of excludedMetric) {
    for (let i = 0; i < r.polygon.length; i++) {
      const a = r.polygon[i], b = r.polygon[(i + 1) % r.polygon.length];
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      if (!keptEdges.some((e) => distanceToEdge(mid, e.a, e.b) < 0.16)) {
        outdoorOnlyEdges.push({ a, b });
      }
    }
  }

  const projectDoor = (md: Pt, edges: Array<{ a: Pt; b: Pt }>, maxDist: number): { pt: Pt; dist: number } | null => {
    let bestPt: Pt | null = null;
    let bestDist = maxDist;
    for (const { a, b } of edges) {
      const dist = distanceToEdge(md, a, b);
      if (dist < bestDist) {
        const dx = b.x - a.x, dz = b.z - a.z;
        const len2 = dx * dx + dz * dz || 1;
        const t = Math.max(0.08, Math.min(0.92, ((md.x - a.x) * dx + (md.z - a.z) * dz) / len2));
        bestDist = dist;
        bestPt = { x: a.x + dx * t, z: a.z + dz * t };
      }
    }
    return bestPt ? { pt: bestPt, dist: bestDist } : null;
  };

  const snappedDoors: Pt[] = [];
  const excludedOutdoorDoors: Pt[] = [];
  for (const rawDoor of result.doorCandidates) {
    const md = alignedConvert(rawDoor);
    const indoorHit = projectDoor(md, keptEdges, 0.45);
    if (outdoorOnlyEdges.length > 0) {
      const outdoorHit = projectDoor(md, outdoorOnlyEdges, 0.45);
      if (outdoorHit && (!indoorHit || (indoorHit.dist > 0.2 && outdoorHit.dist + 0.12 < indoorHit.dist))) {
        if (!excludedOutdoorDoors.some((p) => Math.hypot(p.x - outdoorHit.pt.x, p.z - outdoorHit.pt.z) < 0.35)) {
          excludedOutdoorDoors.push(outdoorHit.pt);
        }
        continue;
      }
    }
    if (indoorHit && !snappedDoors.some((p) => Math.hypot(p.x - indoorHit.pt.x, p.z - indoorHit.pt.z) < 0.35)) {
      snappedDoors.push(indoorHit.pt);
    }
  }

  const excludedOutdoor: ExcludedOutdoorZone[] = excludedMetric
    .map((r, i): ExcludedOutdoorZone | null => {
      const area = Math.round(r.area * 10) / 10;
      if (area < 0.4 || area > 1000) return null;
      const idx = i + 1;
      const kind: RoomKind = r.kind === "terrace" ? "terrace" : "courtyard";
      const nameObj = buildRoomLabelName(kind, "", idx);
      return {
        name: nameObj["zh-Hans"],
        kind,
        area,
        room: {
          id: `outdoor-${idx}`,
          kind,
          area,
          polygon: r.polygon,
          name: nameObj,
        },
      };
    })
    .filter((entry): entry is ExcludedOutdoorZone => entry !== null);

  const prelimPlan = validateImportedPlan({
    format,
    rooms: keptMetric.map((r) => ({
      kind: r.kind,
      polygon: r.polygon,
    })),
    doors: snappedDoors,
    wallClues: snappedWallClues,
    recognition: {
      engine: "cv_enhanced",
      confidence: !usedRelaxed && keptMetric.length >= 2 ? "high" : keptMetric.length >= 2 ? "medium" : "low",
      sourceCrop: finalSourceCrop,
      ...(excludedOutdoor.length > 0 ? { excludedOutdoor } : {}),
      ...(excludedOutdoorDoors.length > 0 ? { excludedOutdoorDoors } : {}),
    },
  });

  // After centerline snapping, adjacent CV rooms touch at 0.00m (<= 0.14m); keep 0.42m fallback only for rare oblique walls
  // while strictly rejecting real floating islands (>= 0.55m).
  const quality = evaluateFloorplanQuality(prelimPlan.rooms, prelimPlan.bounds, {
    adjacencyGapTolM: 0.42,
    minSharedEdgeM: 0.35,
    usedRelaxedCv: usedRelaxed,
  });

  return {
    ...prelimPlan,
    recognition: {
      ...prelimPlan.recognition!,
      confidence: quality.confidence,
      connectedComponents: quality.connectedComponents,
      ...(quality.isolatedRoomIds.length > 0 ? { isolatedRoomIds: quality.isolatedRoomIds } : {}),
      bboxFillRatio: quality.bboxFillRatio,
      ...(quality.issues.length > 0 ? { issues: quality.issues } : {}),
    },
  };
}
