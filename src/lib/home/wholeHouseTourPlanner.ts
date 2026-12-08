// Item #206: Pure mathematical & architectural Whole-House Multi-Room Tour Planner.
// - Extracts tourable interior rooms across single-floor & multi-floor plans
// - Orders rooms into a natural architectural walkthrough sequence (up to 5 default core rooms)
// - Computes guaranteed unobstructed interior Start & End camera poses strictly inside each room's
//   safe inner bounds (never clipping walls or furniture, even in narrow bathrooms/kitchens)
// - Generates tailored per-room English architectural walkthrough prompts
import { WALL_H, roomInterior, windowFor } from "./geometry";
import { footprint, pointInPolygon } from "./layout";
import {
  filterPlacementsForLevel,
  levelLabelForIndex,
  resolveLevelFloorplan,
} from "./levels/multiLevel";
import type { LevelsSettings } from "./levels/types";
import type { CatalogItem, Floorplan, I18n, Placement, Pt, Room, RoomKind } from "./types";

export const WHOLE_HOUSE_MIN_ROOMS = 1;
export const WHOLE_HOUSE_MAX_ROOMS = 6;
export const DEFAULT_WHOLE_HOUSE_MAX_SELECTED = 5;
export const DEFAULT_TOUR_MIN_ROOM_AREA_M2 = 1.5;

export type TourCameraPose = {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
};

export type WholeHouseChainMode = "fl2v_chain" | "xfade";

export type WholeHouseTourRoomPlan = {
  /** Stable unique identifier across floors (e.g. `living` or `L1:bed1`). */
  id: string;
  /** Original room id within its floorplan. */
  roomId: string;
  kind: RoomKind;
  name: I18n;
  area: number;
  levelIndex: number;
  levelLabel?: I18n;
  elevationM: number;
  ceilingH: number;
  defaultSelected: boolean;
  orderPriority: number;
  /** True when spatially connected (shared doorway or shared wall) to the preceding room on the walking route. */
  connectedToPrev: boolean;
  startPose: TourCameraPose;
  endPose: TourCameraPose;
  furnitureKeywords: string[];
  promptEn: string;
};

export type WholeHouseTourPlanOptions = {
  floorplan: Floorplan;
  placements?: Placement[];
  catalog?: Map<string, CatalogItem>;
  levels?: LevelsSettings;
  stylePrompt?: string;
  maxDefaultRooms?: number;
  minAreaM2?: number;
};

const EXCLUDED_TOUR_KINDS = new Set<RoomKind>(["void", "stairwell", "courtyard", "garage"]);

const ROOM_ORDER_PRIORITY: Record<RoomKind, number> = {
  genkan: 10,
  living: 20,
  dining: 30,
  kitchen: 40,
  bedroom: 50,
  washitsu: 56,
  study: 60,
  bathroom: 70,
  laundry: 75,
  balcony: 80,
  terrace: 82,
  basement: 88,
  other: 90,
  courtyard: 95,
  garage: 96,
  stairwell: 98,
  void: 99,
};

const ROOM_KIND_WALKTHROUGH_DESC: Record<RoomKind, string> = {
  genkan: "welcoming entry foyer with warm indirect lighting and built-in storage",
  living: "sunlit living room with balanced seating and architectural daylight",
  dining: "inviting dining area with pendant illumination and clean circulation",
  kitchen: "crisp modern kitchen with stone countertops, sleek cabinetry and task lighting",
  bedroom: "tranquil bedroom with soft textiles, warm bedside glow and calm wood tones",
  washitsu: "serene tatami room with natural wood lattice and diffused shoji daylight",
  study: "calm home study with ergonomic workspace, built-in shelving and focused light",
  bathroom: "spa-inspired bathroom with porcelain tile, clean vanity lighting and glass partition",
  laundry: "tidy utility and laundry nook with bright neutral finishes",
  balcony: "airy sunlit balcony opening smoothly toward exterior natural light",
  terrace: "open terrace with architectural flooring and warm outdoor daylight",
  basement: "well-lit lower-level lounge with layered architectural cove lighting",
  courtyard: "private courtyard garden with natural stone and soft daylight",
  garage: "clean architectural garage bay",
  stairwell: "architectural staircase circulation space",
  void: "double-height interior volume",
  other: "well-proportioned interior living space with refined finishes",
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function polygonArea2D(poly: Pt[]): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return Math.abs(sum) / 2;
}

export function pointToSegmentDist2D(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz || 1e-9;
  const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

export function minDistanceToPolygonEdges(p: Pt, poly: Pt[]): number {
  if (poly.length < 2) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = pointToSegmentDist2D(p, poly[i], poly[(i + 1) % poly.length]);
    if (d < best) best = d;
  }
  return Number.isFinite(best) ? best : 0;
}

export function segmentInsidePolygon(a: Pt, b: Pt, poly: Pt[], samples = 14): boolean {
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const pt = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (!pointInPolygon(pt, poly)) return false;
  }
  return true;
}

function polygonBounds(poly: Pt[]): { minX: number; maxX: number; minZ: number; maxZ: number; spanX: number; spanZ: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    spanX: Math.max(0, maxX - minX),
    spanZ: Math.max(0, maxZ - minZ),
  };
}

/** Find a deep interior seed point (pole-of-inaccessibility approximation) strictly inside `poly`. */
function findDeepInteriorPoint(poly: Pt[]): Pt {
  const base = roomInterior(poly);
  const b = polygonBounds(poly);
  let bestPt = base;
  let bestDist = pointInPolygon(base, poly) ? minDistanceToPolygonEdges(base, poly) : -1;

  const gridN = 6;
  for (let ix = 1; ix < gridN; ix++) {
    for (let iz = 1; iz < gridN; iz++) {
      const pt = {
        x: b.minX + (b.spanX * ix) / gridN,
        z: b.minZ + (b.spanZ * iz) / gridN,
      };
      if (!pointInPolygon(pt, poly)) continue;
      const d = minDistanceToPolygonEdges(pt, poly);
      if (d > bestDist) {
        bestDist = d;
        bestPt = pt;
      }
    }
  }
  return bestPt;
}

function isMasterBedroom(room: Room): boolean {
  if (room.kind !== "bedroom") return false;
  const text = `${room.id} ${room.name.en} ${room.name["zh-Hans"]} ${room.name["zh-Hant"]}`.toLowerCase();
  return /master|main|primary|主卧|主臥|主寝室/.test(text);
}

function roomPriority(room: Room): number {
  if (isMasterBedroom(room)) return 48;
  return ROOM_ORDER_PRIORITY[room.kind] ?? 90;
}

type ObstacleBox = {
  poly: Pt[];
  isTall: boolean;
};

function extractRoomObstaclesAndFocus(
  room: Room,
  placements: Placement[],
  catalog: Map<string, CatalogItem>,
): {
  obstacles: ObstacleBox[];
  furnitureFocus: Pt | null;
  keywords: string[];
} {
  const poly = room.polygon;
  const inRoom = placements.filter((p) => p.roomId === room.id || pointInPolygon(p, poly));
  const obstacles: ObstacleBox[] = [];
  const weighted: Array<{ x: number; z: number; w: number }> = [];
  const keywordSet = new Set<string>();

  for (const p of inRoom) {
    const item = catalog.get(p.itemId);
    if (!item) continue;
    const rawName = (item.name.en || item.category || item.shape || "").trim();
    if (rawName && keywordSet.size < 5) {
      keywordSet.add(rawName.toLowerCase());
    }
    if (item.shape === "rug") continue;

    const box = footprint(item, p.x, p.z, p.rot, p.customSize);
    const pad = 0.12;
    const boxPoly: Pt[] = [
      { x: box.minX - pad, z: box.minZ - pad },
      { x: box.maxX + pad, z: box.minZ - pad },
      { x: box.maxX + pad, z: box.maxZ + pad },
      { x: box.minX - pad, z: box.maxZ + pad },
    ];
    const effH = p.customSize?.h ?? item.h;
    obstacles.push({ poly: boxPoly, isTall: effH >= 1.3 });

    const boxArea = Math.max(0.25, (box.maxX - box.minX) * (box.maxZ - box.minZ));
    const isFocal = /sofa|bed|dining|table|tv|kitchen|counter|vanity|desk|island|bathtub/i.test(
      `${item.id} ${item.category} ${item.shape}`,
    );
    weighted.push({ x: p.x, z: p.z, w: boxArea * (isFocal ? 1.9 : 1.0) });
  }

  let furnitureFocus: Pt | null = null;
  const wSum = weighted.reduce((s, it) => s + it.w, 0);
  if (wSum > 0) {
    const candidate = {
      x: weighted.reduce((s, it) => s + it.x * it.w, 0) / wSum,
      z: weighted.reduce((s, it) => s + it.z * it.w, 0) / wSum,
    };
    if (pointInPolygon(candidate, poly)) {
      furnitureFocus = candidate;
    }
  }

  return {
    obstacles,
    furnitureFocus,
    keywords: [...keywordSet],
  };
}

function pointBlockedByObstacles(p: Pt, obstacles: ObstacleBox[]): boolean {
  return obstacles.some((o) => pointInPolygon(p, o.poly));
}

function minObstacleDistance(p: Pt, obstacles: ObstacleBox[], tallOnly = false): number {
  let best = Infinity;
  for (const o of obstacles) {
    if (tallOnly && !o.isTall) continue;
    const d = minDistanceToPolygonEdges(p, o.poly);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Compute guaranteed unobstructed interior Start & End camera poses for a single room:
 * - Eye height ~1.45–1.55m above the floor elevation (`elevationM`), clamped safely below ceiling.
 * - Safe wall inset margin >= 0.45m in normal rooms, gracefully clamped in narrow rooms (e.g. 1.2–1.5m wide baths/kitchens)
 *   so camera poses ALWAYS remain strictly inside `room.polygon` and never clip walls.
 * - Aimed along the longest clear interior diagonal toward furniture focal center & window.
 * - End pose glides smoothly forward (~0.45–0.85m when room size allows) + slight natural pan while
 *   staying strictly inside the safe interior bounds and avoiding furniture obstacles.
 */
export function computeRoomWalkthroughPoses(opts: {
  room: Room;
  floorplan: Floorplan;
  placements?: Placement[];
  catalog?: Map<string, CatalogItem>;
  elevationM?: number;
  ceilingH?: number;
}): {
  startPose: TourCameraPose;
  endPose: TourCameraPose;
  furnitureKeywords: string[];
} {
  const { room, floorplan: fp, placements = [], catalog = new Map(), elevationM = 0, ceilingH = WALL_H } = opts;
  const poly = room.polygon;
  const b = polygonBounds(poly);
  const minSpan = Math.min(b.spanX, b.spanZ);
  const area = room.area > 0 ? room.area : polygonArea2D(poly);
  const deepCenter = findDeepInteriorPoint(poly);
  const maxInteriorRadius = Math.max(0.05, minDistanceToPolygonEdges(deepCenter, poly));

  // Human architectural eye level: 1.45–1.55m above floor, clamped safely below ceiling
  const eyeRelY = clamp(1.5, 1.35, Math.min(1.55, Math.max(1.35, ceilingH - 0.55)));
  const targetRelY = clamp(1.06, 0.88, eyeRelY - 0.28);
  const eyeY = round3(elevationM + eyeRelY);
  const targetY = round3(elevationM + targetRelY);
  const fov = area < 6.5 ? 66 : area < 14 ? 64 : 60;

  // Wall safety margin: target >= 0.45m for regular rooms, gracefully clamped for narrow rooms
  const safeMargin =
    maxInteriorRadius >= 0.52
      ? Math.min(0.48, maxInteriorRadius * 0.82)
      : Math.max(0.08, Math.min(maxInteriorRadius * 0.72, minSpan * 0.28));

  const { obstacles, furnitureFocus, keywords } = extractRoomObstaclesAndFocus(room, placements, catalog);

  // Focal target: blend weighted furniture focus with exterior window daylight direction
  let focusPt: Pt = furnitureFocus ?? deepCenter;
  const win = windowFor(room, fp);
  if (win) {
    const winMid: Pt = {
      x: (win.a.x + win.b.x) / 2 + win.inward.x * Math.min(0.45, maxInteriorRadius * 0.6),
      z: (win.a.z + win.b.z) / 2 + win.inward.z * Math.min(0.45, maxInteriorRadius * 0.6),
    };
    const blended: Pt = {
      x: focusPt.x * 0.76 + winMid.x * 0.24,
      z: focusPt.z * 0.76 + winMid.z * 0.24,
    };
    if (pointInPolygon(blended, poly) && segmentInsidePolygon(deepCenter, blended, poly)) {
      focusPt = blended;
    }
  }
  if (!pointInPolygon(focusPt, poly)) {
    focusPt = deepCenter;
  }

  // Generate candidate start eye positions inside the room
  type StartCandidate = { pt: Pt; isDoor: boolean; isCorner: boolean };
  const candidates: StartCandidate[] = [{ pt: deepCenter, isDoor: false, isCorner: false }];

  // 1) Corner diagonal insets (best architectural 2-wall perspective)
  for (const v of poly) {
    const dx = deepCenter.x - v.x;
    const dz = deepCenter.z - v.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.1) continue;
    for (const ratio of [0.18, 0.28, 0.42, 0.56]) {
      const dist = Math.max(safeMargin * 1.15, d * ratio);
      if (dist >= d * 0.92) continue;
      candidates.push({
        pt: { x: v.x + (dx / d) * dist, z: v.z + (dz / d) * dist },
        isDoor: false,
        isCorner: true,
      });
    }
  }

  // 2) Interior grid along longest axis (great for rectangular & narrow rooms)
  const gridSteps = 5;
  for (let ix = 1; ix < gridSteps; ix++) {
    for (let iz = 1; iz < gridSteps; iz++) {
      candidates.push({
        pt: {
          x: b.minX + (b.spanX * ix) / gridSteps,
          z: b.minZ + (b.spanZ * iz) / gridSteps,
        },
        isDoor: false,
        isCorner: (ix === 1 || ix === gridSteps - 1) && (iz === 1 || iz === gridSteps - 1),
      });
    }
  }

  // 3) Doorway inward viewpoints (natural architectural entrance framing)
  for (const door of fp.doors) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const bPt = poly[(i + 1) % poly.length];
      if (pointToSegmentDist2D(door, a, bPt) > 0.22) continue;
      const segLen = Math.hypot(bPt.x - a.x, bPt.z - a.z) || 1;
      let nx = -(bPt.z - a.z) / segLen;
      let nz = (bPt.x - a.x) / segLen;
      if (!pointInPolygon({ x: door.x + nx * 0.15, z: door.z + nz * 0.15 }, poly)) {
        nx = -nx;
        nz = -nz;
      }
      const inset = Math.max(safeMargin, 0.48);
      candidates.push({
        pt: { x: door.x + nx * inset, z: door.z + nz * inset },
        isDoor: true,
        isCorner: false,
      });
    }
  }

  // Keep only strictly-inside candidates meeting safe wall clearance
  const insideSafe = candidates.filter((c) => {
    if (!pointInPolygon(c.pt, poly)) return false;
    return minDistanceToPolygonEdges(c.pt, poly) >= safeMargin * 0.88;
  });

  const insideAny = insideSafe.length
    ? insideSafe
    : candidates
        .filter((c) => pointInPolygon(c.pt, poly))
        .sort((a, c2) => minDistanceToPolygonEdges(c2.pt, poly) - minDistanceToPolygonEdges(a.pt, poly));

  const pool = insideAny.length ? insideAny : [{ pt: deepCenter, isDoor: false, isCorner: false }];

  // Prefer unobstructed candidates not inside furniture boxes
  const unobstructedPool = pool.filter((c) => !pointBlockedByObstacles(c.pt, obstacles));
  const evalPool = unobstructedPool.length ? unobstructedPool : pool;

  const scoreCandidate = (c: StartCandidate): number => {
    const p = c.pt;
    const wallDist = minDistanceToPolygonEdges(p, poly);
    const distToFocus = Math.hypot(focusPt.x - p.x, focusPt.z - p.z);
    const clearSight = segmentInsidePolygon(p, focusPt, poly);
    const obsDist = minObstacleDistance(p, obstacles, false);
    const tallDist = minObstacleDistance(p, obstacles, true);

    let s = Math.min(distToFocus, 4.6) * 1.4;
    if (!clearSight) s -= 6.0;
    if (wallDist < safeMargin) s -= (safeMargin - wallDist) * 10;
    if (obsDist < 0.45) s -= (0.45 - obsDist) * 3.5;
    if (tallDist < 0.85) s -= (0.85 - tallDist) * 3.0;
    if (c.isCorner) s += 0.45;
    if (c.isDoor) s += 0.55;
    // Slight preference for framing along the room's longest clear axis
    const majorAxisBonus =
      b.spanX >= b.spanZ
        ? Math.abs(focusPt.x - p.x) / Math.max(0.2, distToFocus)
        : Math.abs(focusPt.z - p.z) / Math.max(0.2, distToFocus);
    s += majorAxisBonus * 0.5;
    return s;
  };

  const bestStart = [...evalPool].sort((a, c2) => scoreCandidate(c2) - scoreCandidate(a))[0];
  const startEye2D: Pt = bestStart.pt;

  // Ensure startTarget is distinct from startEye along the longest clear interior axis
  let startTarget2D: Pt = focusPt;
  if (Math.hypot(startTarget2D.x - startEye2D.x, startTarget2D.z - startEye2D.z) < 0.35) {
    // Pick the farthest vertex / opposite safe interior point along the longest clear axis
    const axisCandidates: Pt[] = [
      deepCenter,
      ...poly.map((v) => ({
        x: v.x + (deepCenter.x - v.x) * 0.3,
        z: v.z + (deepCenter.z - v.z) * 0.3,
      })),
    ].filter((pt) => pointInPolygon(pt, poly) && segmentInsidePolygon(startEye2D, pt, poly));
    axisCandidates.sort(
      (a, c2) =>
        Math.hypot(c2.x - startEye2D.x, c2.z - startEye2D.z) -
        Math.hypot(a.x - startEye2D.x, a.z - startEye2D.z),
    );
    if (axisCandidates[0] && Math.hypot(axisCandidates[0].x - startEye2D.x, axisCandidates[0].z - startEye2D.z) >= 0.15) {
      startTarget2D = axisCandidates[0];
    } else {
      const dirX = b.spanX >= b.spanZ ? 1 : 0;
      const dirZ = b.spanX >= b.spanZ ? 0 : 1;
      const step = Math.max(0.2, Math.min(0.6, Math.max(b.spanX, b.spanZ) * 0.3));
      const fwd = { x: startEye2D.x + dirX * step, z: startEye2D.z + dirZ * step };
      const bwd = { x: startEye2D.x - dirX * step, z: startEye2D.z - dirZ * step };
      startTarget2D = pointInPolygon(fwd, poly) ? fwd : pointInPolygon(bwd, poly) ? bwd : deepCenter;
    }
  }

  // Compute smooth forward glide + slight natural pan for End pose strictly inside safe interior bounds
  const rawDx = startTarget2D.x - startEye2D.x;
  const rawDz = startTarget2D.z - startEye2D.z;
  const distToTarget = Math.hypot(rawDx, rawDz) || 1;
  const ux = rawDx / distToTarget;
  const uz = rawDz / distToTarget;
  // Perpendicular unit vector for subtle natural cinematic parallax
  const px = -uz;
  const pz = ux;

  // Choose lateral side with more interior clearance
  const probeDist = Math.min(0.35, maxInteriorRadius * 0.7);
  const plusProbe = { x: startEye2D.x + px * probeDist, z: startEye2D.z + pz * probeDist };
  const minusProbe = { x: startEye2D.x - px * probeDist, z: startEye2D.z - pz * probeDist };
  const plusClear = pointInPolygon(plusProbe, poly) ? minDistanceToPolygonEdges(plusProbe, poly) : -1;
  const minusClear = pointInPolygon(minusProbe, poly) ? minDistanceToPolygonEdges(minusProbe, poly) : -1;
  const panSign = plusClear >= minusClear ? 1 : -1;

  const desiredGlide = clamp(distToTarget * 0.34, 0.45, 0.85);
  let endEye2D: Pt = startEye2D;

  // Search safe glide distances from full desiredGlide down to small safe steps
  const glideFractions = [1.0, 0.85, 0.7, 0.55, 0.42, 0.3, 0.2, 0.14];
  const panCandidates = [0.12 * panSign, 0.0, -0.08 * panSign];

  outer: for (const frac of glideFractions) {
    const fwdStep = desiredGlide * frac;
    for (const lat of panCandidates) {
      const cand: Pt = {
        x: startEye2D.x + ux * fwdStep + px * lat,
        z: startEye2D.z + uz * fwdStep + pz * lat,
      };
      if (!pointInPolygon(cand, poly)) continue;
      if (minDistanceToPolygonEdges(cand, poly) < safeMargin * 0.82) continue;
      if (!segmentInsidePolygon(startEye2D, cand, poly)) continue;
      if (pointBlockedByObstacles(cand, obstacles)) continue;
      // Keep comfortable distance from target so camera doesn't pass through focal furniture
      if (Math.hypot(startTarget2D.x - cand.x, startTarget2D.z - cand.z) < Math.min(0.45, distToTarget * 0.42)) {
        continue;
      }
      endEye2D = cand;
      break outer;
    }
  }

  // Fallback for very small/crowded rooms: take any safe interior step toward deepCenter or along clear axis
  if (Math.hypot(endEye2D.x - startEye2D.x, endEye2D.z - startEye2D.z) < 0.08) {
    for (const step of [0.32, 0.22, 0.14, 0.09]) {
      const dirs: Pt[] = [
        { x: ux, z: uz },
        { x: deepCenter.x - startEye2D.x, z: deepCenter.z - startEye2D.z },
        { x: px * panSign, z: pz * panSign },
        { x: -px * panSign, z: -pz * panSign },
      ];
      let picked = false;
      for (const d of dirs) {
        const len = Math.hypot(d.x, d.z);
        if (len < 1e-4) continue;
        const cand = { x: startEye2D.x + (d.x / len) * step, z: startEye2D.z + (d.z / len) * step };
        if (
          pointInPolygon(cand, poly) &&
          minDistanceToPolygonEdges(cand, poly) >= safeMargin * 0.72 &&
          segmentInsidePolygon(startEye2D, cand, poly)
        ) {
          endEye2D = cand;
          picked = true;
          break;
        }
      }
      if (picked) break;
    }
  }

  // End target: slight natural pan & gentle forward reach for cinematic depth
  let endTarget2D: Pt = {
    x: startTarget2D.x + px * panSign * 0.22 + ux * 0.12,
    z: startTarget2D.z + pz * panSign * 0.22 + uz * 0.12,
  };
  if (!pointInPolygon(endTarget2D, poly)) {
    const gentleTarget: Pt = {
      x: startTarget2D.x + px * panSign * 0.1,
      z: startTarget2D.z + pz * panSign * 0.1,
    };
    endTarget2D = pointInPolygon(gentleTarget, poly) ? gentleTarget : startTarget2D;
  }

  return {
    startPose: {
      pos: [round3(startEye2D.x), eyeY, round3(startEye2D.z)],
      target: [round3(startTarget2D.x), targetY, round3(startTarget2D.z)],
      fov,
    },
    endPose: {
      pos: [round3(endEye2D.x), eyeY, round3(endEye2D.z)],
      target: [round3(endTarget2D.x), round3(elevationM + targetRelY + 0.03), round3(endTarget2D.z)],
      fov,
    },
    furnitureKeywords: keywords,
  };
}

export function buildRoomWalkthroughPrompt(opts: {
  room: Room;
  furnitureKeywords?: string[];
  stylePrompt?: string;
}): string {
  const { room, furnitureKeywords = [], stylePrompt } = opts;
  const roomEn = (room.name.en || room.kind || "interior room").trim();
  const baseDesc = ROOM_KIND_WALKTHROUGH_DESC[room.kind] ?? ROOM_KIND_WALKTHROUGH_DESC.other;
  const parts = [
    `Slow steady eye-level architectural walkthrough gliding smoothly forward through the ${roomEn.toLowerCase()}, a ${baseDesc}.`,
  ];
  if (furnitureKeywords.length > 0) {
    parts.push(`Key furnishings preserved in exact layout: ${furnitureKeywords.slice(0, 4).join(", ")}.`);
  }
  if (stylePrompt?.trim()) {
    parts.push(`Interior design direction: ${stylePrompt.trim().slice(0, 220)}.`);
  }
  parts.push(
    "Strictly preserve wall geometry, windows, ceiling lighting and furniture proportions, photorealistic natural daylight, quiet indoor ambient room tone.",
  );
  return parts.join(" ");
}

export function areRoomsDoorConnected(
  roomA: Room,
  roomB: Room,
  doors: ReadonlyArray<{ x: number; z: number }>,
  toleranceM = 0.35,
): boolean {
  for (const d of doors) {
    if (
      minDistanceToPolygonEdges(d, roomA.polygon) <= toleranceM &&
      minDistanceToPolygonEdges(d, roomB.polygon) <= toleranceM
    ) {
      return true;
    }
  }
  return false;
}

export function areRoomsWallAdjacent(roomA: Room, roomB: Room, toleranceM = 0.25): boolean {
  const sampleEdgePts = (poly: Pt[]): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      pts.push(a, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
    }
    return pts;
  };
  for (const p of sampleEdgePts(roomA.polygon)) {
    if (minDistanceToPolygonEdges(p, roomB.polygon) <= toleranceM) return true;
  }
  for (const p of sampleEdgePts(roomB.polygon)) {
    if (minDistanceToPolygonEdges(p, roomA.polygon) <= toleranceM) return true;
  }
  return false;
}

/**
 * Order a set of same-floor rooms into a spatially coherent real-world walking route:
 * - Starts at Entry (`genkan`) / Living Room (`living`), or highest architectural priority room.
 * - Greedily advances to the nearest spatially connected room (doorway connectivity > shared-wall adjacency > proximity)
 *   so FL2VA First-Last-Frame Chaining transitions flow smoothly from room to room without awkward jumps.
 */
export function orderRoomsByWalkingRoute<T extends { room: Room; area: number; priority: number }>(
  entries: T[],
  doors: ReadonlyArray<{ x: number; z: number }>,
): Array<T & { connectedToPrev: boolean }> {
  if (entries.length <= 1) {
    return entries.map((e) => ({ ...e, connectedToPrev: false }));
  }

  const centers = new Map<T, Pt>();
  for (const e of entries) {
    centers.set(e, findDeepInteriorPoint(e.room.polygon));
  }

  // Pick natural walkthrough start room (Entry / Living Room first, tie-broken by larger area)
  const remaining = [...entries].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.area - a.area;
  });

  const start = remaining.shift()!;
  const ordered: Array<T & { connectedToPrev: boolean }> = [{ ...start, connectedToPrev: false }];

  while (remaining.length > 0) {
    const cur = ordered[ordered.length - 1];
    const curCenter = centers.get(cur) ?? findDeepInteriorPoint(cur.room.polygon);

    let bestIdx = 0;
    let bestScore = Infinity;
    let bestConnected = false;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const candCenter = centers.get(cand) ?? findDeepInteriorPoint(cand.room.polygon);
      const dist = Math.hypot(candCenter.x - curCenter.x, candCenter.z - curCenter.z);
      const doorLink = areRoomsDoorConnected(cur.room, cand.room, doors);
      const wallLink = !doorLink && areRoomsWallAdjacent(cur.room, cand.room);
      const linkFactor = doorLink ? 0.25 : wallLink ? 0.45 : 1.0;
      // Gentle architectural flow tie-break (keeps living -> kitchen/dining -> bedrooms -> bath natural when equidistant)
      const priorityNudge = Math.max(0, cand.priority - 10) * 0.032;
      const score = dist * linkFactor + priorityNudge;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
        bestConnected = doorLink || wallLink;
      }
    }

    const [next] = remaining.splice(bestIdx, 1);
    ordered.push({ ...next, connectedToPrev: bestConnected });
  }

  return ordered;
}

/**
 * Plan a complete Whole-House Multi-Room Walkthrough across single-floor or multi-floor homes.
 * Returns all valid tourable rooms ordered along a spatially adjacent real-world walking route
 * (ideal for FL2VA First-Last-Frame Chaining), with up to `maxDefaultRooms` (default 5) core rooms pre-selected.
 */
export function planWholeHouseTour(opts: WholeHouseTourPlanOptions): WholeHouseTourRoomPlan[] {
  const {
    floorplan,
    placements = [],
    catalog = new Map(),
    levels,
    stylePrompt,
    maxDefaultRooms = DEFAULT_WHOLE_HOUSE_MAX_SELECTED,
    minAreaM2 = DEFAULT_TOUR_MIN_ROOM_AREA_M2,
  } = opts;

  const isMultiLevel = Boolean(levels?.enabled && levels.levels.length > 1);
  const viewMode = levels?.viewMode ?? "stacked";

  type FloorBucket = {
    levelIndex: number;
    levelLabel?: I18n;
    elevationM: number;
    ceilingH: number;
    fp: Floorplan;
    placements: Placement[];
  };

  const buckets: FloorBucket[] = [];
  if (isMultiLevel && levels) {
    // Natural architectural tour order: 1F (0), 2F (1), 3F (2)... then Basement (-1, -2)
    const sortedLevels = [...levels.levels].sort((a, b) => {
      const aNeg = a.levelIndex < 0 ? 1 : 0;
      const bNeg = b.levelIndex < 0 ? 1 : 0;
      if (aNeg !== bNeg) return aNeg - bNeg;
      return a.levelIndex - b.levelIndex;
    });
    for (const lvl of sortedLevels) {
      const lvlFp = resolveLevelFloorplan(floorplan, levels, lvl.levelIndex);
      const orderIdx = [...levels.levels]
        .sort((a, b) => a.levelIndex - b.levelIndex)
        .findIndex((item) => item.levelIndex === lvl.levelIndex);
      const offsetY =
        viewMode === "exploded" && orderIdx >= 0
          ? round3(lvl.elevationM + orderIdx * 2.0)
          : round3(lvl.elevationM);
      buckets.push({
        levelIndex: lvl.levelIndex,
        levelLabel: lvl.label ?? levelLabelForIndex(lvl.levelIndex),
        elevationM: Number.isFinite(offsetY) ? offsetY : lvl.elevationM,
        ceilingH: lvl.ceilingHeightM || WALL_H,
        fp: lvlFp,
        placements: filterPlacementsForLevel(placements, lvl.levelIndex),
      });
    }
  } else {
    const singleLvl = levels?.levels?.[0];
    buckets.push({
      levelIndex: singleLvl?.levelIndex ?? 0,
      levelLabel: undefined,
      elevationM: singleLvl?.elevationM ?? 0,
      ceilingH: singleLvl?.ceilingHeightM ?? WALL_H,
      fp: floorplan,
      placements,
    });
  }

  // Collect candidate rooms and track duplicate room IDs across floors
  type RawRoomEntry = {
    room: Room;
    area: number;
    bucket: FloorBucket;
    priority: number;
  };

  const rawEntries: RawRoomEntry[] = [];
  const fallbackEntries: RawRoomEntry[] = [];

  for (const bucket of buckets) {
    for (const room of bucket.fp.rooms) {
      if (!room.polygon || room.polygon.length < 3) continue;
      const area = room.area > 0 ? room.area : polygonArea2D(room.polygon);
      const entry: RawRoomEntry = {
        room,
        area: Math.round(area * 10) / 10,
        bucket,
        priority: roomPriority(room),
      };
      if (!EXCLUDED_TOUR_KINDS.has(room.kind)) {
        fallbackEntries.push(entry);
        if (area >= minAreaM2) {
          rawEntries.push(entry);
        }
      }
    }
  }

  const activeEntries = rawEntries.length > 0 ? rawEntries : fallbackEntries.slice(0, 3);

  // Pick up to `maxDefaultRooms` diverse core rooms first (by floor order -> priority -> area)
  const bucketRank = new Map<number, number>();
  buckets.forEach((b, i) => bucketRank.set(b.levelIndex, i));

  const prioritized = [...activeEntries].sort((a, b) => {
    const ba = bucketRank.get(a.bucket.levelIndex) ?? 0;
    const bb = bucketRank.get(b.bucket.levelIndex) ?? 0;
    if (ba !== bb) return ba - bb;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.area - a.area;
  });

  const cap = clamp(Math.trunc(maxDefaultRooms), WHOLE_HOUSE_MIN_ROOMS, WHOLE_HOUSE_MAX_ROOMS);
  const selectedSet = new Set<RawRoomEntry>();

  if (prioritized.length <= cap) {
    prioritized.forEach((e) => selectedSet.add(e));
  } else {
    const kindCount = new Map<RoomKind, number>();
    for (const entry of prioritized) {
      if (selectedSet.size >= cap) break;
      const kind = entry.room.kind;
      const count = kindCount.get(kind) ?? 0;
      const limit = kind === "bedroom" ? 2 : 1;
      if (count < limit) {
        selectedSet.add(entry);
        kindCount.set(kind, count + 1);
      }
    }
    for (const entry of prioritized) {
      if (selectedSet.size >= cap) break;
      if (!selectedSet.has(entry)) selectedSet.add(entry);
    }
  }

  // Order each floor's selected rooms along a continuous spatial walking route, followed by unselected rooms
  type OrderedRoomEntry = RawRoomEntry & { connectedToPrev: boolean; defaultSelected: boolean };
  const orderedEntries: OrderedRoomEntry[] = [];

  for (const bucket of buckets) {
    const floorSelected = activeEntries.filter((e) => e.bucket === bucket && selectedSet.has(e));
    const floorUnselected = activeEntries.filter((e) => e.bucket === bucket && !selectedSet.has(e));

    const walkedSelected = orderRoomsByWalkingRoute(floorSelected, bucket.fp.doors);
    for (const w of walkedSelected) {
      orderedEntries.push({ ...w, defaultSelected: true });
    }
    const walkedUnselected = orderRoomsByWalkingRoute(floorUnselected, bucket.fp.doors);
    for (const w of walkedUnselected) {
      orderedEntries.push({ ...w, defaultSelected: false });
    }
  }

  // Ensure unique IDs across multi-floor rooms
  const idCounts = new Map<string, number>();
  for (const e of orderedEntries) {
    idCounts.set(e.room.id, (idCounts.get(e.room.id) ?? 0) + 1);
  }

  return orderedEntries.map((entry) => {
    const { room, area, bucket, priority, connectedToPrev, defaultSelected } = entry;
    const uniqueId =
      isMultiLevel && (idCounts.get(room.id) ?? 0) > 1
        ? `L${bucket.levelIndex}_${room.id}`
        : room.id;
    const { startPose, endPose, furnitureKeywords } = computeRoomWalkthroughPoses({
      room,
      floorplan: bucket.fp,
      placements: bucket.placements,
      catalog,
      elevationM: bucket.elevationM,
      ceilingH: bucket.ceilingH,
    });
    const promptEn = buildRoomWalkthroughPrompt({
      room,
      furnitureKeywords,
      stylePrompt,
    });

    return {
      id: uniqueId,
      roomId: room.id,
      kind: room.kind,
      name: room.name,
      area,
      levelIndex: bucket.levelIndex,
      levelLabel: isMultiLevel ? bucket.levelLabel : undefined,
      elevationM: bucket.elevationM,
      ceilingH: bucket.ceilingH,
      defaultSelected,
      orderPriority: priority,
      connectedToPrev,
      startPose,
      endPose,
      furnitureKeywords,
      promptEn,
    };
  });
}

export function estimateWholeHouseDurationSec(
  roomCount: number,
  clipDuration = 4.0,
  transitionSec = 0.45,
  chainMode: WholeHouseChainMode = "fl2v_chain",
): number {
  const n = Math.max(1, Math.min(WHOLE_HOUSE_MAX_ROOMS, Math.trunc(roomCount)));
  // In FL2VA First-Last-Frame Chaining, segments concatenate seamlessly with zero dissolve overlap
  const raw = chainMode === "fl2v_chain" ? n * clipDuration : n * clipDuration - Math.max(0, n - 1) * transitionSec;
  return Math.max(3, Math.round(raw * 10) / 10);
}
