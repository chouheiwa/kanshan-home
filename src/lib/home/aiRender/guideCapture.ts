// Stage 10: Pure client-side WebGL/Canvas snapshot & Sobel edge/lineart + luminance-depth guide map extractor,
// interior architectural camera calculator, plus deterministic room preview fallback when WebGL is unavailable.
import { WALL_H, photoCamera, roomInterior, windowFor } from "../geometry";
import { footprint, pointInPolygon } from "../layout";
import type { CatalogItem, Design, Floorplan, Placement, Pt, Room } from "../types";

export type RoomPhotoCameraSpec = {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  roomId: string;
  fallbackToCurrentView: boolean;
};

function pointToSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function minWallDistance(p: Pt, poly: Pt[]): number {
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegDist(p, poly[i], poly[(i + 1) % poly.length]);
    if (d < minD) minD = d;
  }
  return minD;
}

function polygonArea(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.abs(sum) / 2;
}

function segmentStaysInsidePolygon(a: Pt, b: Pt, poly: Pt[]): boolean {
  const steps = 12;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const pt = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (!pointInPolygon(pt, poly)) return false;
  }
  return true;
}

/**
 * Compute an authentic interior architectural photography camera inside the requested room:
 * - 1.45m eye height, 62°–66° wide-angle lens (~24mm architectural feel)
 * - Positioned near a clean corner / doorway with wall-clearance guard (>=0.20–0.32m),
 *   framing the room's primary furniture group and exterior window without piercing walls.
 * - Flags `fallbackToCurrentView: true` when a room is too cramped (<1.3m² or <0.85m wide).
 */
export function computeInteriorPhotoCamera(opts: {
  floorplan: Floorplan;
  roomId?: string;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  levelOffsetY?: number;
  ceilingH?: number;
}): RoomPhotoCameraSpec | null {
  const { floorplan: fp, roomId, placements, catalog, levelOffsetY = 0, ceilingH = WALL_H } = opts;
  const room: Room | undefined = roomId
    ? fp.rooms.find((r) => r.id === roomId)
    : fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];

  if (!room || room.polygon.length < 3) return null;

  const poly = room.polygon;
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanZ = Math.max(...zs) - Math.min(...zs);
  const minSpan = Math.min(spanX, spanZ);
  const area = room.area > 0 ? room.area : polygonArea(poly);
  const center = roomInterior(poly);
  const eyeY = levelOffsetY + Math.min(1.45, Math.max(1.2, ceilingH * 0.55));
  const targetY = levelOffsetY + Math.min(1.12, Math.max(0.88, ceilingH * 0.42));
  const fov = area < 7.5 ? 66 : area < 14 ? 64 : 62;

  if (area < 1.3 || minSpan < 0.85) {
    return {
      pos: [center.x, eyeY, center.z],
      target: [center.x, targetY, center.z + 0.5],
      fov,
      roomId: room.id,
      fallbackToCurrentView: true,
    };
  }

  const roomPlacements = placements.filter((p) => p.roomId === room.id || pointInPolygon(p, poly));
  const weightedItems: Array<Pt & { area?: number }> = [];
  const avoidPolys: Pt[][] = [];
  const tallPolys: Pt[][] = [];

  for (const p of roomPlacements) {
    const item = catalog.get(p.itemId);
    if (!item) continue;
    const fpBox = footprint(item, p.x, p.z, p.rot, p.customSize);
    const pad = 0.12;
    const polyBox: Pt[] = [
      { x: fpBox.minX - pad, z: fpBox.minZ - pad },
      { x: fpBox.maxX + pad, z: fpBox.minZ - pad },
      { x: fpBox.maxX + pad, z: fpBox.maxZ + pad },
      { x: fpBox.minX - pad, z: fpBox.maxZ + pad },
    ];
    if (item.shape !== "rug") {
      const boxArea = Math.max(0.25, (fpBox.maxX - fpBox.minX) * (fpBox.maxZ - fpBox.minZ));
      const isPrimary = /sofa|bed|dining|table|tv|kitchen|counter|vanity|island/i.test(`${item.id} ${item.shape} ${item.category}`);
      weightedItems.push({ x: p.x, z: p.z, area: boxArea * (isPrimary ? 1.85 : 1) });
      avoidPolys.push(polyBox);
      const effH = p.customSize?.h ?? item.h;
      if (effH >= 1.35) tallPolys.push(polyBox);
    }
  }

  // Primary focal target: weighted furniture center blended gently toward exterior window
  const wSum = weightedItems.reduce((s, it) => s + (it.area ?? 1), 0);
  let target: Pt =
    weightedItems.length > 0 && wSum > 0
      ? {
          x: weightedItems.reduce((s, it) => s + it.x * (it.area ?? 1), 0) / wSum,
          z: weightedItems.reduce((s, it) => s + it.z * (it.area ?? 1), 0) / wSum,
        }
      : center;
  if (!pointInPolygon(target, poly)) target = center;

  const win = windowFor(room, fp);
  const winFocus: Pt | null = win
    ? {
        x: (win.a.x + win.b.x) / 2 + win.inward.x * 0.28,
        z: (win.a.z + win.b.z) / 2 + win.inward.z * 0.28,
      }
    : null;
  if (winFocus) {
    const blended = {
      x: target.x * 0.78 + winFocus.x * 0.22,
      z: target.z * 0.78 + winFocus.z * 0.22,
    };
    if (pointInPolygon(blended, poly) && segmentStaysInsidePolygon(center, blended, poly)) {
      target = blended;
    }
  }

  const baseCam = photoCamera(
    room,
    weightedItems,
    fp.rooms.map((r) => r.polygon),
    avoidPolys,
    tallPolys,
    fp.doors,
  );

  // Collect candidate interior camera positions
  type Cand = { pt: Pt; isDoor: boolean; isCorner: boolean };
  const rawCands: Cand[] = [
    { pt: { x: baseCam.pos[0], z: baseCam.pos[2] }, isDoor: false, isCorner: true },
    { pt: center, isDoor: false, isCorner: false },
  ];

  for (const v of poly) {
    const d = Math.hypot(center.x - v.x, center.z - v.z) || 1;
    for (const inset of [0.38, 0.58, 0.85, 1.15]) {
      if (inset >= d) continue;
      rawCands.push({
        pt: { x: v.x + ((center.x - v.x) / d) * inset, z: v.z + ((center.z - v.z) / d) * inset },
        isDoor: false,
        isCorner: true,
      });
    }
  }

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1.1) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let n = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
    if (!pointInPolygon({ x: mid.x + n.x * 0.1, z: mid.z + n.z * 0.1 }, poly)) n = { x: -n.x, z: -n.z };
    for (const inset of [0.36, 0.52]) {
      rawCands.push({ pt: { x: mid.x + n.x * inset, z: mid.z + n.z * inset }, isDoor: false, isCorner: false });
    }
  }

  for (const door of fp.doors) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (pointToSegDist(door, a, b) > 0.22) continue;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      let n = { x: -(b.z - a.z) / len, z: (b.x - a.x) / len };
      if (!pointInPolygon({ x: door.x + n.x * 0.1, z: door.z + n.z * 0.1 }, poly)) n = { x: -n.x, z: -n.z };
      for (const inset of [0.36, 0.56]) {
        rawCands.push({ pt: { x: door.x + n.x * inset, z: door.z + n.z * inset }, isDoor: true, isCorner: false });
      }
    }
  }

  const desiredWallClearance = minSpan < 1.8 ? 0.2 : 0.3;
  const insideCands = rawCands.filter((c) => pointInPolygon(c.pt, poly));
  const safeCands = insideCands.filter(
    (c) => minWallDistance(c.pt, poly) >= desiredWallClearance && segmentStaysInsidePolygon(c.pt, target, poly),
  );
  const relaxedCands = safeCands.length
    ? safeCands
    : insideCands.filter((c) => minWallDistance(c.pt, poly) >= 0.18 && segmentStaysInsidePolygon(c.pt, target, poly));
  const pool = relaxedCands.length ? relaxedCands : insideCands.length ? insideCands : [{ pt: center, isDoor: false, isCorner: false }];

  const scoreCand = (c: Cand): number => {
    const p = c.pt;
    const fx = target.x - p.x;
    const fz = target.z - p.z;
    const dist = Math.hypot(fx, fz);
    if (dist < 0.25) return -100;

    // Wide architectural distance, gently diminishing beyond 5m
    let score = Math.min(dist, 5.2) * 1.15;

    // Clear wall margin bonus / penalty
    const wallD = minWallDistance(p, poly);
    if (wallD < 0.32) score -= (0.32 - wallD) * 6.0;
    else score += Math.min(0.4, (wallD - 0.32) * 0.35);

    // Avoid sitting inside furniture footprint
    const insideFurniture = avoidPolys.some((box) => pointInPolygon(p, box));
    if (insideFurniture) score -= 4.2;

    // Penalize tall furniture close in front of camera lens (wardrobe / fridge side-blocking)
    const dirX = fx / dist;
    const dirZ = fz / dist;
    for (const box of tallPolys) {
      const bx = (box[0].x + box[2].x) / 2 - p.x;
      const bz = (box[0].z + box[2].z) / 2 - p.z;
      const bd = Math.hypot(bx, bz);
      if (bd > 0.05 && bd < 1.35) {
        const align = (bx * dirX + bz * dirZ) / bd;
        if (align > 0.55) score -= (1.35 - bd) * 2.4;
      }
    }

    // Bonus for framing exterior daylight window ahead of camera (instead of back-to-window)
    if (winFocus) {
      const wx = winFocus.x - p.x;
      const wz = winFocus.z - p.z;
      const wd = Math.hypot(wx, wz) || 1;
      const winDot = (wx * dirX + wz * dirZ) / wd;
      if (winDot > 0.2) score += 0.9 * winDot;
    }

    if (c.isDoor) score += 0.55;
    else if (c.isCorner) score += 0.25;

    return score;
  };

  let best = pool[0];
  let bestScore = scoreCand(best);
  for (let i = 1; i < pool.length; i++) {
    const s = scoreCand(pool[i]);
    if (s > bestScore) {
      bestScore = s;
      best = pool[i];
    }
  }

  // Ensure look direction isn't degenerate if camera landed right on target
  let lookX = target.x;
  let lookZ = target.z;
  if (Math.hypot(lookX - best.pt.x, lookZ - best.pt.z) < 0.25) {
    lookX = winFocus ? winFocus.x : best.pt.x + 0.6;
    lookZ = winFocus ? winFocus.z : best.pt.z + 0.6;
  }

  return {
    pos: [best.pt.x, eyeY, best.pt.z],
    target: [lookX, targetY, lookZ],
    fov,
    roomId: room.id,
    fallbackToCurrentView: false,
  };
}

export type SobelGuideOutput = {
  width: number;
  height: number;
  /** High-contrast architectural lineart RGBA buffer (white background, crisp slate structural lines) */
  lineart: Uint8ClampedArray;
  /** Smooth luminance + vertical perspective depth map RGBA buffer */
  depth: Uint8ClampedArray;
  /** Combined structural guide RGBA buffer (depth base + Sobel structural edges) */
  combinedGuide: Uint8ClampedArray;
  /** Fraction of pixels with strong architectural edges (0..1) */
  edgeDensity: number;
};

/**
 * Pure-TS Sobel edge/lineart + luminance-depth guide extractor on any RGBA buffer.
 * Works identically in browser Canvas ImageData and Node unit tests.
 */
export function computeSobelGuideFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  edgeThreshold = 34,
): SobelGuideOutput {
  const n = width * height;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    lum[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  }

  const lineart = new Uint8ClampedArray(n * 4);
  const depth = new Uint8ClampedArray(n * 4);
  const combinedGuide = new Uint8ClampedArray(n * 4);

  let strongEdges = 0;

  for (let y = 0; y < height; y++) {
    const verticalDepth = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;

      let mag = 0;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const tl = lum[(y - 1) * width + (x - 1)];
        const tc = lum[(y - 1) * width + x];
        const tr = lum[(y - 1) * width + (x + 1)];
        const ml = lum[y * width + (x - 1)];
        const mr = lum[y * width + (x + 1)];
        const bl = lum[(y + 1) * width + (x - 1)];
        const bc = lum[(y + 1) * width + x];
        const br = lum[(y + 1) * width + (x + 1)];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        mag = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.55);
      }

      if (mag >= edgeThreshold) strongEdges++;
      const edgeInv = Math.max(0, Math.min(255, Math.round(255 - mag * 1.4)));
      lineart[o] = edgeInv;
      lineart[o + 1] = edgeInv;
      lineart[o + 2] = Math.min(255, edgeInv + 8);
      lineart[o + 3] = 255;

      // Pseudo-depth map combining luminance cues and perspective floor-to-ceiling gradient
      const depthVal = Math.max(
        0,
        Math.min(255, Math.round(lum[idx] * 0.55 + (1 - Math.abs(verticalDepth - 0.45)) * 115)),
      );
      depth[o] = depthVal;
      depth[o + 1] = depthVal;
      depth[o + 2] = depthVal;
      depth[o + 3] = 255;

      // Combined structural guide: crisp architectural edges overlaid onto subtle depth map
      const edgeWeight = Math.min(1, mag / 120);
      const cr = Math.round(depthVal * (1 - edgeWeight) + 15 * edgeWeight);
      const cg = Math.round(depthVal * (1 - edgeWeight) + 23 * edgeWeight);
      const cb = Math.round(Math.min(255, depthVal * 1.04) * (1 - edgeWeight) + 42 * edgeWeight);
      combinedGuide[o] = cr;
      combinedGuide[o + 1] = cg;
      combinedGuide[o + 2] = cb;
      combinedGuide[o + 3] = 255;
    }
  }

  return {
    width,
    height,
    lineart,
    depth,
    combinedGuide,
    edgeDensity: n > 0 ? Math.round((strongEdges / n) * 10000) / 10000 : 0,
  };
}

/** Check whether an RGBA pixel buffer has real visual variance (not blank/all-white/all-black WebGL failure). */
export function hasMeaningfulPixels(rgba: Uint8ClampedArray): boolean {
  if (rgba.length < 16) return false;
  let nonTransparent = 0;
  let minL = 255;
  let maxL = 0;
  const step = Math.max(4, Math.floor(rgba.length / 4 / 800) * 4);
  for (let i = 0; i < rgba.length; i += step) {
    if (rgba[i + 3] > 20) {
      nonTransparent++;
      const l = 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
    }
  }
  return nonTransparent > 25 && maxL - minL > 14;
}

/**
 * Attempt to capture the active WebGL/3D canvas inside a container element into a clean PNG data URL.
 * Returns null safely if no canvas is mounted or the WebGL buffer is empty/tainted.
 */
export function captureStageCanvasDataUrl(
  container: HTMLElement | null | undefined,
  maxWidth = 960,
): string | null {
  if (typeof document === "undefined" || !container) return null;
  const canvases = Array.from(container.querySelectorAll("canvas"));
  const src = canvases.find((c) => c.width > 64 && c.height > 64);
  if (!src) return null;

  try {
    const scale = Math.min(1, maxWidth / src.width);
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    if (!hasMeaningfulPixels(imgData.data)) return null;
    return off.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Deterministic architectural perspective room renderer onto an HTML5 Canvas.
 * Uses the real room's dimensions, wall color, floor finish/tiling, and placed furniture items
 * so AI Render always has a crisp, geometry-accurate 3D room guide even in headless mode or when switching rooms.
 */
export function renderArchitecturalRoomCanvas(
  fp: Floorplan,
  design: Design,
  roomId: string,
  catalog: Map<string, CatalogItem>,
  width = 880,
  height = 540,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const room: Room = fp.rooms.find((r) => r.id === roomId) ?? fp.rooms[0];
  const wallColor = design.finishes?.wallColor ?? "#F4F1EA";
  const floorType = design.finishes?.floor ?? "oak";
  const roomTile = room ? design.tiling?.rooms?.[room.id] : undefined;
  const floorBase = roomTile?.color ?? (floorType === "walnut" ? "#8A6242" : floorType === "tile" ? "#D6D8DC" : "#C9A679");

  // Perspective vanishing box (1-point architectural room interior)
  const backL = width * 0.19;
  const backR = width * 0.81;
  const backT = height * 0.18;
  const backB = height * 0.67;

  // Ceiling
  const ceilGrad = ctx.createLinearGradient(0, 0, 0, backT);
  ceilGrad.addColorStop(0, "#FFFFFF");
  ceilGrad.addColorStop(1, "#ECEEF2");
  ctx.fillStyle = ceilGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(backR, backT);
  ctx.lineTo(backL, backT);
  ctx.closePath();
  ctx.fill();

  // Ceiling cove recess strip
  ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(width * 0.08, height * 0.06);
  ctx.lineTo(width * 0.92, height * 0.06);
  ctx.lineTo(backR + 18, backT - 12);
  ctx.lineTo(backL - 18, backT - 12);
  ctx.closePath();
  ctx.stroke();

  // Left wall
  const leftGrad = ctx.createLinearGradient(0, 0, backL, 0);
  leftGrad.addColorStop(0, shadeHex(wallColor, -14));
  leftGrad.addColorStop(1, shadeHex(wallColor, -4));
  ctx.fillStyle = leftGrad;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(backL, backT);
  ctx.lineTo(backL, backB);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  // Right wall
  const rightGrad = ctx.createLinearGradient(width, 0, backR, 0);
  rightGrad.addColorStop(0, shadeHex(wallColor, -18));
  rightGrad.addColorStop(1, shadeHex(wallColor, -6));
  ctx.fillStyle = rightGrad;
  ctx.beginPath();
  ctx.moveTo(width, 0);
  ctx.lineTo(backR, backT);
  ctx.lineTo(backR, backB);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  // Back wall
  ctx.fillStyle = wallColor;
  ctx.fillRect(backL, backT, backR - backL, backB - backT);

  // Architectural window on back wall
  const winX = backL + (backR - backL) * 0.54;
  const winY = backT + (backB - backT) * 0.12;
  const winW = (backR - backL) * 0.36;
  const winH = (backB - backT) * 0.64;
  const skyGrad = ctx.createLinearGradient(winX, winY, winX, winY + winH);
  skyGrad.addColorStop(0, "#CFE4F9");
  skyGrad.addColorStop(1, "#F5F8FC");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(winX, winY, winW, winH);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 3;
  ctx.strokeRect(winX, winY, winW, winH);
  ctx.beginPath();
  ctx.moveTo(winX + winW * 0.5, winY);
  ctx.lineTo(winX + winW * 0.5, winY + winH);
  ctx.stroke();

  // Floor perspective trapezoid
  const floorGrad = ctx.createLinearGradient(0, backB, 0, height);
  floorGrad.addColorStop(0, shadeHex(floorBase, 8));
  floorGrad.addColorStop(1, shadeHex(floorBase, -12));
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.moveTo(backL, backB);
  ctx.lineTo(backR, backB);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  // Perspective floor plank / tile grid lines
  ctx.strokeStyle = "rgba(15, 23, 42, 0.12)";
  ctx.lineWidth = 1;
  const cols = 10;
  for (let i = 1; i < cols; i++) {
    const f = i / cols;
    ctx.beginPath();
    ctx.moveTo(backL + (backR - backL) * f, backB);
    ctx.lineTo(width * f, height);
    ctx.stroke();
  }
  const rows = 6;
  for (let j = 1; j < rows; j++) {
    const t = Math.pow(j / rows, 1.35);
    const y = backB + (height - backB) * t;
    const xl = backL * (1 - t);
    const xr = backR + (width - backR) * t;
    ctx.beginPath();
    ctx.moveTo(xl, y);
    ctx.lineTo(xr, y);
    ctx.stroke();
  }

  // Structural corner & baseboard lines
  ctx.strokeStyle = "rgba(15, 23, 42, 0.25)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(backL, backT, backR - backL, backB - backT);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(backL, backT);
  ctx.moveTo(width, 0);
  ctx.lineTo(backR, backT);
  ctx.moveTo(0, height);
  ctx.lineTo(backL, backB);
  ctx.moveTo(width, height);
  ctx.lineTo(backR, backB);
  ctx.stroke();

  // Draw placed furniture silhouettes from actual room placements (or clean architectural sofa/bed proxy if empty)
  const roomPlacements = room ? design.placements.filter((p) => p.roomId === room.id) : [];
  if (roomPlacements.length > 0 && room) {
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const minX = Math.min(...xs);
    const spanX = Math.max(1, Math.max(...xs) - minX);
    const minZ = Math.min(...zs);
    const spanZ = Math.max(1, Math.max(...zs) - minZ);

    const sorted = [...roomPlacements].sort((a, b) => a.z - b.z);
    for (const p of sorted.slice(0, 7)) {
      const it = catalog.get(p.itemId);
      if (!it) continue;
      const nx = Math.max(0.08, Math.min(0.92, (p.x - minX) / spanX));
      const nz = Math.max(0.1, Math.min(0.9, (p.z - minZ) / spanZ));
      const floorY = backB + (height - backB) * (0.12 + nz * 0.72);
      const rowLeft = backL * (1 - nz * 0.72);
      const rowRight = backR + (width - backR) * (nz * 0.72);
      const cx = rowLeft + (rowRight - rowLeft) * nx;
      const scale = 0.65 + nz * 0.55;
      const bw = Math.min(220, Math.max(38, it.w * 72 * scale));
      const bh = Math.min(180, Math.max(26, it.h * 84 * scale));

      drawIsometricFurnitureBlock(ctx, cx, floorY, bw, bh, it.color || "#94A3B8");
    }
  } else {
    // Representative architectural layout block matched to room kind
    drawIsometricFurnitureBlock(ctx, width * 0.36, backB + (height - backB) * 0.34, 196, 74, "#CBD5E1");
    drawIsometricFurnitureBlock(ctx, width * 0.62, backB + (height - backB) * 0.55, 112, 42, "#B08968");
  }

  // Sunlight pool on floor from window
  const sunGrad = ctx.createLinearGradient(winX, backB, winX - 90, height);
  sunGrad.addColorStop(0, "rgba(255, 250, 236, 0.34)");
  sunGrad.addColorStop(1, "rgba(255, 250, 236, 0.0)");
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.moveTo(winX, backB);
  ctx.lineTo(winX + winW, backB);
  ctx.lineTo(winX + winW - 40, height);
  ctx.lineTo(winX - 110, height);
  ctx.closePath();
  ctx.fill();

  return canvas;
}

function drawIsometricFurnitureBlock(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  w: number,
  h: number,
  color: string,
) {
  const x = cx - w / 2;
  const y = baseY - h;
  const topDepth = Math.min(26, h * 0.28);

  // Soft ground contact shadow
  ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 4, w * 0.54, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Front face
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);

  // Top face
  ctx.fillStyle = shadeHex(color, 18);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + topDepth * 0.7, y - topDepth * 0.65);
  ctx.lineTo(x + w + topDepth * 0.7, y - topDepth * 0.65);
  ctx.lineTo(x + w, y);
  ctx.closePath();
  ctx.fill();

  // Side face
  ctx.fillStyle = shadeHex(color, -18);
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w + topDepth * 0.7, y - topDepth * 0.65);
  ctx.lineTo(x + w + topDepth * 0.7, y + h - topDepth * 0.65);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
  ctx.lineWidth = 1.25;
  ctx.strokeRect(x, y, w, h);
}

function shadeHex(hex: string, delta: number): string {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex;
  const r = Math.max(0, Math.min(255, parseInt(clean.slice(0, 2), 16) + delta));
  const g = Math.max(0, Math.min(255, parseInt(clean.slice(2, 4), 16) + delta));
  const b = Math.max(0, Math.min(255, parseInt(clean.slice(4, 6), 16) + delta));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/**
 * Convert an HTMLCanvasElement (or data URL via loaded image) into beforeDataUrl + Sobel guideDataUrl.
 */
export function extractGuideFromCanvas(sourceCanvas: HTMLCanvasElement): {
  beforeDataUrl: string;
  guideDataUrl: string;
  edgeDensity: number;
} {
  const beforeDataUrl = sourceCanvas.toDataURL("image/png");
  const maxGuideW = 512;
  const scale = Math.min(1, maxGuideW / Math.max(1, sourceCanvas.width));
  const gw = Math.max(1, Math.round(sourceCanvas.width * scale));
  const gh = Math.max(1, Math.round(sourceCanvas.height * scale));

  const work = document.createElement("canvas");
  work.width = gw;
  work.height = gh;
  const ctx = work.getContext("2d");
  if (!ctx) {
    return { beforeDataUrl, guideDataUrl: beforeDataUrl, edgeDensity: 0 };
  }
  ctx.drawImage(sourceCanvas, 0, 0, gw, gh);
  const srcData = ctx.getImageData(0, 0, gw, gh);
  const guide = computeSobelGuideFromRgba(srcData.data, gw, gh);

  const outImg = ctx.createImageData(gw, gh);
  outImg.data.set(guide.combinedGuide);
  ctx.putImageData(outImg, 0, 0);

  return {
    beforeDataUrl,
    guideDataUrl: work.toDataURL("image/png"),
    edgeDensity: guide.edgeDensity,
  };
}
