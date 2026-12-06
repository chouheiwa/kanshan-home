// Item #165: 3D Pet-Friendly Home Engine (Powered ⚡ / Unpowered dual mode + MEP linkage + 6-point 3D fly-to audit).
// Pure deterministic layout & audit engine: zero random drift, shared validate() collision safety, strict ≥1.5m litter-to-feed separation.
import type { CabinetSettings } from "./cabinet/types";
import { findItem } from "./catalog";
import { tr } from "./electric/labels";
import type { ElectricalPlan } from "./electric/plan";
import { along, wallIndex, type Wall } from "./electric/walls";
import { roomInterior, windowFor } from "./geometry";
import type { KidsRoomSettings } from "./kidsRoom";
import { pointInPolygon, validate } from "./layout";
import type { LevelsSettings } from "./levels/types";
import type { Finishes, Floorplan, Household, I18n, Placement, Pt, Room } from "./types";

export const PET_TYPES = ["cat", "dog", "both"] as const;
export type PetType = (typeof PET_TYPES)[number];

export const LITTER_LOCATIONS = ["balcony", "bathroom", "living", "hallway", "cabinet_embedded"] as const;
export type LitterBoxLocation = (typeof LITTER_LOCATIONS)[number];

export const PET_AUDIT_CHECK_IDS = [
  "zone_separation",
  "power_cord_safety",
  "odor_ventilation",
  "scratch_resistant_materials",
  "high_rise_and_hazards",
  "kid_pet_coexistence",
] as const;
export type PetAuditCheckId = (typeof PET_AUDIT_CHECK_IDS)[number];

export type PetAuditStatus = "pass" | "warn" | "risk";

/** Persisted per-design Pet-Friendly Home settings (Design.petHome). */
export type PetHomeSettings = {
  enabled: boolean;
  petType: PetType;
  petCount: number; // 1–5
  hasKids: boolean;
  litterBox: {
    enabled: boolean;
    powered: boolean;
    location: LitterBoxLocation;
  };
  waterFountain: {
    enabled: boolean;
    powered: boolean;
  };
  autoFeeder: {
    enabled: boolean;
    powered: boolean;
  };
  catTreeOrWallRun: boolean;
  petDryerOrPurifier: boolean;
  pawWashStation: boolean;
  updatedAt?: number;
};

export const PET_ITEM_IDS = [
  "PET-LITTER-AUTO",
  "PET-LITTER-BASIC",
  "PET-WATER-AUTO",
  "PET-FEEDER-AUTO",
  "PET-BOWL-BASIC",
  "PET-CAT-TREE",
  "PET-BED-COZY",
] as const;
export type PetItemId = (typeof PET_ITEM_IDS)[number];

export const POWERED_PET_ITEM_IDS = new Set<string>([
  "PET-LITTER-AUTO",
  "PET-WATER-AUTO",
  "PET-FEEDER-AUTO",
]);
export const LITTER_ITEM_IDS = new Set<string>(["PET-LITTER-AUTO", "PET-LITTER-BASIC"]);
export const FEED_WATER_ITEM_IDS = new Set<string>(["PET-WATER-AUTO", "PET-FEEDER-AUTO", "PET-BOWL-BASIC"]);
export const ALL_PET_ITEM_SET = new Set<string>(PET_ITEM_IDS);

export const MIN_LITTER_TO_FEED_DISTANCE_M = 1.5;

export function isPetItemId(itemId: string): boolean {
  return ALL_PET_ITEM_SET.has(itemId);
}

export function isPoweredPetItemId(itemId: string): boolean {
  return POWERED_PET_ITEM_IDS.has(itemId);
}

export function hasAnyPoweredPetFeature(settings?: PetHomeSettings | null, placements: Placement[] = []): boolean {
  if (placements.some((p) => POWERED_PET_ITEM_IDS.has(p.itemId))) return true;
  if (!settings) return false;
  if (settings.petDryerOrPurifier) return true;
  if (!settings.enabled) return false;
  return Boolean(
    (settings.litterBox.enabled && settings.litterBox.powered) ||
      (settings.waterFountain.enabled && settings.waterFountain.powered) ||
      (settings.autoFeeder.enabled && settings.autoFeeder.powered),
  );
}

export function inferHasKids(opts?: { household?: Household; kidsRoom?: KidsRoomSettings; placements?: Placement[] }): boolean {
  if (opts?.kidsRoom?.enabled) return true;
  if (opts?.household?.members?.some((m) => m.age === "infant" || m.age === "child")) return true;
  if (opts?.placements?.some((p) => p.itemId.startsWith("KID-") || p.itemId === "CRIB-WD")) return true;
  return false;
}

export function recommendedLitterBoxCount(settings: Pick<PetHomeSettings, "petType" | "petCount" | "litterBox">): number {
  if (!settings.litterBox.enabled || settings.petType === "dog") return 0;
  const count = Math.max(1, Math.min(5, Math.round(settings.petCount || 1)));
  return count + 1; // Feline N+1 golden rule
}

function bestDefaultLitterLocation(fp?: Floorplan): LitterBoxLocation {
  if (!fp) return "balcony";
  if (fp.rooms.some((r) => r.kind === "balcony")) return "balcony";
  if (fp.rooms.some((r) => r.kind === "bathroom")) return "bathroom";
  return "living";
}

export function defaultPetHomeSettings(opts?: {
  household?: Household;
  kidsRoom?: KidsRoomSettings;
  placements?: Placement[];
  fp?: Floorplan;
}): PetHomeSettings {
  const cats = opts?.household?.cats ?? 0;
  const dogs = opts?.household?.dogs ?? 0;
  const petType: PetType = cats > 0 && dogs > 0 ? "both" : dogs > 0 ? "dog" : "cat";
  const petCount = Math.max(1, Math.min(5, cats + dogs || 1));
  const hasKids = inferHasKids(opts);
  return {
    enabled: false,
    petType,
    petCount,
    hasKids,
    litterBox: {
      enabled: petType !== "dog",
      powered: true,
      location: bestDefaultLitterLocation(opts?.fp),
    },
    waterFountain: {
      enabled: true,
      powered: true,
    },
    autoFeeder: {
      enabled: true,
      powered: true,
    },
    catTreeOrWallRun: petType !== "dog",
    petDryerOrPurifier: false,
    pawWashStation: petType !== "cat",
  };
}

export function mergePetHomeSettings(
  existing: PetHomeSettings | undefined,
  raw: unknown,
  opts?: { household?: Household; kidsRoom?: KidsRoomSettings; placements?: Placement[]; fp?: Floorplan },
): PetHomeSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid pet-friendly home configuration.");
  }
  const base = existing ?? defaultPetHomeSettings(opts);
  const o = raw as Record<string, unknown>;
  const petType: PetType =
    typeof o.petType === "string" && (PET_TYPES as readonly string[]).includes(o.petType)
      ? (o.petType as PetType)
      : base.petType;
  const petCountRaw = typeof o.petCount === "number" && Number.isFinite(o.petCount) ? Math.round(o.petCount) : base.petCount;
  const petCount = Math.max(1, Math.min(5, petCountRaw));
  const hasKids = typeof o.hasKids === "boolean" ? o.hasKids : base.hasKids;
  const enabled = typeof o.enabled === "boolean" ? o.enabled : base.enabled;

  const rawLitter = o.litterBox && typeof o.litterBox === "object" && !Array.isArray(o.litterBox)
    ? (o.litterBox as Record<string, unknown>)
    : null;
  const litterLoc: LitterBoxLocation =
    rawLitter && typeof rawLitter.location === "string" && (LITTER_LOCATIONS as readonly string[]).includes(rawLitter.location)
      ? (rawLitter.location as LitterBoxLocation)
      : base.litterBox.location;
  const litterBox = {
    enabled: rawLitter && typeof rawLitter.enabled === "boolean" ? rawLitter.enabled : base.litterBox.enabled,
    powered: rawLitter && typeof rawLitter.powered === "boolean" ? rawLitter.powered : base.litterBox.powered,
    location: litterLoc,
  };

  const rawWater = o.waterFountain && typeof o.waterFountain === "object" && !Array.isArray(o.waterFountain)
    ? (o.waterFountain as Record<string, unknown>)
    : null;
  const waterFountain = {
    enabled: rawWater && typeof rawWater.enabled === "boolean" ? rawWater.enabled : base.waterFountain.enabled,
    powered: rawWater && typeof rawWater.powered === "boolean" ? rawWater.powered : base.waterFountain.powered,
  };

  const rawFeeder = o.autoFeeder && typeof o.autoFeeder === "object" && !Array.isArray(o.autoFeeder)
    ? (o.autoFeeder as Record<string, unknown>)
    : null;
  const autoFeeder = {
    enabled: rawFeeder && typeof rawFeeder.enabled === "boolean" ? rawFeeder.enabled : base.autoFeeder.enabled,
    powered: rawFeeder && typeof rawFeeder.powered === "boolean" ? rawFeeder.powered : base.autoFeeder.powered,
  };

  return {
    enabled,
    petType,
    petCount,
    hasKids,
    litterBox,
    waterFountain,
    autoFeeder,
    catTreeOrWallRun: typeof o.catTreeOrWallRun === "boolean" ? o.catTreeOrWallRun : base.catTreeOrWallRun,
    petDryerOrPurifier: typeof o.petDryerOrPurifier === "boolean" ? o.petDryerOrPurifier : base.petDryerOrPurifier,
    pawWashStation: typeof o.pawWashStation === "boolean" ? o.pawWashStation : base.pawWashStation,
    updatedAt: Date.now(),
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const dist2D = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

function roomCenter(room: Room | undefined, fp: Floorplan): Pt {
  const target = room ?? fp.rooms[0];
  if (!target) return { x: 0, z: 0 };
  const c = roomInterior(target.polygon);
  return { x: r3(c.x), z: r3(c.z) };
}

/** Identify kids room IDs and bedroom/bedhead points to keep litter box far away. */
function detectProtectedZones(fp: Floorplan, placements: Placement[], kidsRoom?: KidsRoomSettings) {
  const kidsRoomIds = new Set<string>();
  if (kidsRoom?.roomId) kidsRoomIds.add(kidsRoom.roomId);
  for (const p of placements) {
    if (p.itemId.startsWith("KID-") || p.itemId === "CRIB-WD") kidsRoomIds.add(p.roomId);
  }
  const bedroomIds = new Set<string>(fp.rooms.filter((r) => r.kind === "bedroom").map((r) => r.id));
  const bedPoints: Pt[] = [];
  for (const p of placements) {
    const it = findItem(p.itemId);
    if (it?.shape === "bed" || it?.category === "crib" || it?.category === "kids_bed") {
      bedPoints.push({ x: p.x, z: p.z });
    }
  }
  const kidsCenters: Pt[] = [...kidsRoomIds]
    .map((id) => fp.rooms.find((r) => r.id === id))
    .filter((r): r is Room => Boolean(r))
    .map((r) => roomInterior(r.polygon));
  return { kidsRoomIds, bedroomIds, bedPoints, kidsCenters };
}

/** Compute inward-facing normal for a wall segment of a room polygon. */
function inwardNormal(w: Wall, room: Room): { nx: number; nz: number; rotDeg: number } {
  const mid = along(w, w.len / 2);
  const c1 = { nx: -w.u.z, nz: w.u.x };
  const c2 = { nx: w.u.z, nz: -w.u.x };
  const probe1 = { x: mid.x + c1.nx * 0.12, z: mid.z + c1.nz * 0.12 };
  const chosen = pointInPolygon(probe1, room.polygon) ? c1 : c2;
  // Furniture local +z is front; world front is (sin(rot), cos(rot)).
  const rotDeg = ((Math.atan2(chosen.nx, chosen.nz) * 180) / Math.PI + 360) % 360;
  return { nx: chosen.nx, nz: chosen.nz, rotDeg: Math.round(rotDeg * 10) / 10 };
}

type CandidateScoreFn = (pt: Pt, wall: Wall, room: Room) => number;

/**
 * Deterministic collision-free placement finder along room walls (with room-interior fallback for rugs/beds).
 * Runs every candidate through shared validate() so placements never block doors, clip walls, or overlap cabinets/furniture.
 */
function findBestSpotInRooms(opts: {
  fp: Floorplan;
  rooms: Room[];
  itemId: PetItemId;
  uid: string;
  currentPlacements: Placement[];
  cabinets?: CabinetSettings;
  levels?: LevelsSettings;
  levelIndex: number;
  minDistFrom?: { pt: Pt; minM: number }[];
  scoreFn?: CandidateScoreFn;
  preferWall?: boolean;
}): Placement | null {
  const { fp, rooms, itemId, uid, currentPlacements, cabinets, levels, levelIndex, minDistFrom = [], scoreFn, preferWall = true } = opts;
  const item = findItem(itemId);
  if (!item) return null;
  const idx = wallIndex(fp);
  const wallGap = 0.085; // Half wall thickness (6cm) + 2.5cm breathing clearance

  const passesMinDist = (pt: Pt) => minDistFrom.every((c) => dist2D(pt, c.pt) >= c.minM);

  for (const checkDoorSwing of [true, false]) {
    let best: { cand: Placement; score: number } | null = null;

    for (let rIdx = 0; rIdx < rooms.length; rIdx++) {
      const room = rooms[rIdx];
      const roomPriorityBonus = (rooms.length - rIdx) * 12;
      const walls = idx.byRoom.get(room.id) ?? [];

      // 1. Wall-hugging candidates along every edge
      if (preferWall || item.wallAligned) {
        for (const w of walls) {
          if (w.len < Math.min(item.w, item.d) + 0.12) continue;
          const { nx, nz, rotDeg } = inwardNormal(w, room);
          const margin = item.w / 2 + 0.12;
          const start = Math.min(w.len / 2, margin);
          const end = Math.max(w.len / 2, w.len - margin);
          const step = 0.18;
          for (let s = start; s <= end + 1e-4; s += step) {
            const clampedS = Math.min(end, s);
            const wallPt = along(w, clampedS);
            const cx = r3(wallPt.x + nx * (item.d / 2 + wallGap));
            const cz = r3(wallPt.z + nz * (item.d / 2 + wallGap));
            if (!passesMinDist({ x: cx, z: cz })) continue;
            const cand: Placement = { uid, itemId, roomId: room.id, x: cx, z: cz, rot: rotDeg, levelIndex };
            const res = validate(fp, currentPlacements, cand, { cabinets, levels, levelIndex, checkDoorSwing });
            if (!res.ok) continue;
            const score = roomPriorityBonus + (scoreFn ? scoreFn({ x: cx, z: cz }, w, room) : 0);
            if (!best || score > best.score) best = { cand, score };
          }
        }
      }

      // 2. Interior grid fallback (for non-wall items like pet bed, or very compact balconies/bathrooms)
      if (!best || !preferWall) {
        const xs = room.polygon.map((p) => p.x);
        const zs = room.polygon.map((p) => p.z);
        const minX = Math.min(...xs) + 0.2;
        const maxX = Math.max(...xs) - 0.2;
        const minZ = Math.min(...zs) + 0.2;
        const maxZ = Math.max(...zs) - 0.2;
        const dummyWall: Wall = walls[0] ?? {
          roomId: room.id,
          index: 0,
          a: { x: minX, z: minZ },
          b: { x: maxX, z: minZ },
          len: Math.max(0.5, maxX - minX),
          u: { x: 1, z: 0 },
          exterior: 0,
        };
        for (let x = minX; x <= maxX; x += 0.3) {
          for (let z = minZ; z <= maxZ; z += 0.3) {
            const pt = { x: r3(x), z: r3(z) };
            if (!pointInPolygon(pt, room.polygon)) continue;
            if (!passesMinDist(pt)) continue;
            for (const rot of [0, 90, 180, 270]) {
              const cand: Placement = { uid, itemId, roomId: room.id, x: pt.x, z: pt.z, rot, levelIndex };
              const res = validate(fp, currentPlacements, cand, { cabinets, levels, levelIndex, checkDoorSwing });
              if (!res.ok) continue;
              const score = roomPriorityBonus - 2 + (scoreFn ? scoreFn(pt, dummyWall, room) : 0);
              if (!best || score > best.score) best = { cand, score };
            }
          }
        }
      }

      if (best) return best.cand;
    }
  }
  return null;
}

export type PetLayoutResult = {
  ok: boolean;
  placements: Placement[];
  placed: Placement[];
  litterToFeedDistanceM: number | null;
  notes: I18n[];
  reason?: string;
};

/**
 * One-click scientific 3D pet-friendly layout engine:
 * 1. Selects ventilated litter zone (balcony -> dry bathroom -> living corner), strictly excluding kids' rooms & bedrooms.
 * 2. Places water & feeder stations in living/dining, HARD-ENFORCING >= 1.5m separation from litter box.
 * 3. Places solid-oak cat tree near living window/wall and cozy pet bed / paw-wash station as configured.
 * 4. Every placement passes shared validate() collision & door-clearance checks.
 */
export function applyPetFriendlyLayout(input: {
  fp: Floorplan;
  placements: Placement[];
  settings: PetHomeSettings;
  cabinets?: CabinetSettings;
  levels?: LevelsSettings;
  kidsRoom?: KidsRoomSettings;
  levelIndex?: number;
}): PetLayoutResult {
  const { fp, settings, cabinets, levels, kidsRoom } = input;
  const levelIndex = input.levelIndex ?? levels?.activeLevelIndex ?? 0;
  // Remove existing pet placements on this floor level before placing updated dual-mode items
  const kept = input.placements.filter((p) => !((p.levelIndex ?? 0) === levelIndex && isPetItemId(p.itemId)));
  const current = [...kept];
  const placed: Placement[] = [];
  const notes: I18n[] = [];

  if (!fp.rooms.length) {
    return { ok: false, placements: kept, placed: [], litterToFeedDistanceM: null, notes, reason: "Floorplan has no rooms." };
  }

  const { kidsRoomIds, bedroomIds, bedPoints, kidsCenters } = detectProtectedZones(fp, kept, kidsRoom);
  const nonBedroomRooms = fp.rooms.filter(
    (r) => !kidsRoomIds.has(r.id) && !bedroomIds.has(r.id) && r.kind !== "void" && r.kind !== "stairwell" && r.kind !== "garage",
  );
  const balconies = nonBedroomRooms.filter((r) => r.kind === "balcony" || r.kind === "laundry");
  const bathrooms = [...nonBedroomRooms.filter((r) => r.kind === "bathroom")].sort((a, b) => a.area - b.area); // secondary bath first
  const livings = nonBedroomRooms.filter((r) => r.kind === "living");
  const dinings = nonBedroomRooms.filter((r) => r.kind === "dining");
  const hallways = nonBedroomRooms.filter((r) => r.kind === "genkan" || r.kind === "other");
  const studies = nonBedroomRooms.filter((r) => r.kind === "study");
  const kitchens = nonBedroomRooms.filter((r) => r.kind === "kitchen");

  const dedupeRooms = (list: Room[]): Room[] => {
    const seen = new Set<string>();
    const out: Room[] = [];
    for (const r of list) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        out.push(r);
      }
    }
    return out;
  };

  // Distance score away from kids rooms & bedheads
  const awayFromSensitiveScore = (pt: Pt) => {
    let s = 0;
    for (const kc of kidsCenters) s += Math.min(4, dist2D(pt, kc)) * 1.4;
    for (const bp of bedPoints) s += Math.min(4, dist2D(pt, bp)) * 0.8;
    return s;
  };

  let litterPlacement: Placement | null = null;

  // 1. Litter Box (Powered auto drum ⚡ vs Unpowered classic hood)
  if (settings.litterBox.enabled) {
    const litterItemId: PetItemId = settings.litterBox.powered ? "PET-LITTER-AUTO" : "PET-LITTER-BASIC";
    const loc = settings.litterBox.location;
    let litterCandidates: Room[];
    if (loc === "bathroom") {
      litterCandidates = dedupeRooms([...bathrooms, ...balconies, ...hallways, ...livings]);
    } else if (loc === "living") {
      litterCandidates = dedupeRooms([...livings, ...balconies, ...bathrooms, ...hallways]);
    } else if (loc === "hallway") {
      litterCandidates = dedupeRooms([...hallways, ...balconies, ...bathrooms, ...livings]);
    } else if (loc === "cabinet_embedded") {
      litterCandidates = dedupeRooms([...balconies, ...livings, ...bathrooms, ...hallways]);
    } else {
      // default "balcony": balcony -> secondary bathroom -> living corner
      litterCandidates = dedupeRooms([...balconies, ...bathrooms, ...hallways, ...livings]);
    }
    // Strictly avoid bedrooms & kids' rooms even in fallback unless literally no other room exists
    if (!litterCandidates.length) {
      litterCandidates = fp.rooms.filter((r) => !kidsRoomIds.has(r.id) && r.kind !== "void" && r.kind !== "stairwell");
    }

    litterPlacement = findBestSpotInRooms({
      fp,
      rooms: litterCandidates,
      itemId: litterItemId,
      uid: `pet-litter-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      scoreFn: (pt, wall) => awayFromSensitiveScore(pt) + wall.exterior * 1.8,
      preferWall: true,
    });
    if (litterPlacement) {
      current.push(litterPlacement);
      placed.push(litterPlacement);
    }
  }

  // 2. Feeding & Water Zone (HARD-ENFORCED >= 1.5m from litter box)
  const feedRooms = dedupeRooms([...livings, ...dinings, ...hallways, ...kitchens, ...studies]);
  const feedMinDist = litterPlacement ? [{ pt: { x: litterPlacement.x, z: litterPlacement.z }, minM: MIN_LITTER_TO_FEED_DISTANCE_M }] : [];
  const feedScore: CandidateScoreFn = (pt, wall, room) => {
    let sc = 0;
    if (litterPlacement) {
      // Reward strong separation (>= 2.2m ideal), capped at 6m so it still stays convenient
      sc += Math.min(6, dist2D(pt, litterPlacement)) * 2.5;
    }
    // Prefer living/dining interior walls (easy access, out of direct balcony sun)
    if (room.kind === "living" || room.kind === "dining") sc += 2;
    if (wall.exterior < 0.5) sc += 0.6;
    return sc;
  };

  const feedPlaced: Placement[] = [];
  const wantWaterPowered = settings.waterFountain.enabled && settings.waterFountain.powered;
  const wantFeederPowered = settings.autoFeeder.enabled && settings.autoFeeder.powered;
  const wantBasicBowl =
    (settings.waterFountain.enabled && !settings.waterFountain.powered) ||
    (settings.autoFeeder.enabled && !settings.autoFeeder.powered);

  let waterPlacement: Placement | null = null;
  if (wantWaterPowered) {
    waterPlacement = findBestSpotInRooms({
      fp,
      rooms: feedRooms,
      itemId: "PET-WATER-AUTO",
      uid: `pet-water-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      minDistFrom: feedMinDist,
      scoreFn: feedScore,
      preferWall: true,
    });
    if (waterPlacement) {
      current.push(waterPlacement);
      placed.push(waterPlacement);
      feedPlaced.push(waterPlacement);
    }
  }

  if (wantFeederPowered) {
    const feederPlacement = findBestSpotInRooms({
      fp,
      rooms: waterPlacement
        ? dedupeRooms([fp.rooms.find((r) => r.id === waterPlacement!.roomId)!, ...feedRooms].filter(Boolean))
        : feedRooms,
      itemId: "PET-FEEDER-AUTO",
      uid: `pet-feeder-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      minDistFrom: feedMinDist,
      scoreFn: (pt, wall, room) => {
        let sc = feedScore(pt, wall, room);
        // Keep feeder neatly grouped near water fountain (0.35m–1.2m) so both can share one low anti-chew dual socket
        if (waterPlacement) {
          const dW = dist2D(pt, waterPlacement);
          sc += dW <= 1.2 ? 4 - dW : -dW * 0.4;
        }
        return sc;
      },
      preferWall: true,
    });
    if (feederPlacement) {
      current.push(feederPlacement);
      placed.push(feederPlacement);
      feedPlaced.push(feederPlacement);
    }
  }

  if (wantBasicBowl) {
    const bowlPlacement = findBestSpotInRooms({
      fp,
      rooms: feedRooms,
      itemId: "PET-BOWL-BASIC",
      uid: `pet-bowl-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      minDistFrom: feedMinDist,
      scoreFn: feedScore,
      preferWall: true,
    });
    if (bowlPlacement) {
      current.push(bowlPlacement);
      placed.push(bowlPlacement);
      feedPlaced.push(bowlPlacement);
    }
  }

  // 3. Solid-Oak Cat Tree & Space Capsule (prefers sunlit window corner in living room)
  if (settings.catTreeOrWallRun) {
    const treeRooms = dedupeRooms([...livings, ...balconies, ...studies]);
    const treePlacement = findBestSpotInRooms({
      fp,
      rooms: treeRooms,
      itemId: "PET-CAT-TREE",
      uid: `pet-tree-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      scoreFn: (pt, wall, room) => {
        let sc = wall.exterior * 2.5;
        const win = windowFor(room, fp);
        if (win) {
          const wMid = { x: (win.a.x + win.b.x) / 2, z: (win.a.z + win.b.z) / 2 };
          // Close to window for sunbathing, but not directly blocking center of window
          sc += Math.max(0, 3 - dist2D(pt, wMid));
        }
        if (litterPlacement) sc += Math.min(3, dist2D(pt, litterPlacement)) * 0.5;
        return sc;
      },
      preferWall: true,
    });
    if (treePlacement) {
      current.push(treePlacement);
      placed.push(treePlacement);
    }
  }

  // 4. Cozy Non-Slip Pet Bed / Paw-Wash Zone (dogs, cat+dog, or pawWashStation)
  if (settings.petType === "dog" || settings.petType === "both" || settings.pawWashStation) {
    const bedRooms = settings.pawWashStation
      ? dedupeRooms([...hallways, ...balconies, ...livings, ...studies])
      : dedupeRooms([...livings, ...studies, ...hallways, ...balconies]);
    const bedPlacement = findBestSpotInRooms({
      fp,
      rooms: bedRooms,
      itemId: "PET-BED-COZY",
      uid: `pet-bed-${levelIndex}`,
      currentPlacements: current,
      cabinets,
      levels,
      levelIndex,
      minDistFrom: litterPlacement ? [{ pt: litterPlacement, minM: 1.0 }] : [],
      scoreFn: (pt, _wall, room) => {
        let sc = room.kind === "living" ? 1.5 : 0.8;
        if (litterPlacement) sc += Math.min(3, dist2D(pt, litterPlacement)) * 0.6;
        return sc;
      },
      preferWall: false,
    });
    if (bedPlacement) {
      current.push(bedPlacement);
      placed.push(bedPlacement);
    }
  }

  let litterToFeedDistanceM: number | null = null;
  if (litterPlacement && feedPlaced.length) {
    litterToFeedDistanceM = r3(Math.min(...feedPlaced.map((f) => dist2D(litterPlacement!, f))));
  }

  if (placed.length) {
    notes.push(
      tr(
        `Placed ${placed.length} pet-friendly item(s) with zero collisions${litterToFeedDistanceM !== null ? ` · Litter-to-feed distance ${litterToFeedDistanceM.toFixed(2)}m` : ""}.`,
        `已零碰撞科学落位 ${placed.length} 件宠物设施${litterToFeedDistanceM !== null ? ` · 如厕区与食水区实测距离 ${litterToFeedDistanceM.toFixed(2)}m` : ""}。`,
        `已零碰撞科學落位 ${placed.length} 件寵物設施${litterToFeedDistanceM !== null ? ` · 如廁區與食水區實測距離 ${litterToFeedDistanceM.toFixed(2)}m` : ""}。`,
        `ペット設備 ${placed.length} 点を衝突なしで配置しました${litterToFeedDistanceM !== null ? `（トイレ〜給餌距離 ${litterToFeedDistanceM.toFixed(2)}m）` : ""}。`,
      ),
    );
  }

  return {
    ok: placed.length > 0 || (!settings.litterBox.enabled && !settings.waterFountain.enabled && !settings.autoFeeder.enabled && !settings.catTreeOrWallRun && !settings.pawWashStation),
    placements: current,
    placed,
    litterToFeedDistanceM,
    notes,
  };
}

export type PetAuditCheck = {
  id: PetAuditCheckId;
  roomId: string;
  roomName: I18n;
  status: PetAuditStatus;
  title: I18n;
  summary: I18n;
  detail: I18n;
  standardRef: string;
  canAutoFix?: boolean;
  actionLabel?: I18n;
  focus3D: { x: number; y: number; z: number; distance: number; radius: number };
};

export type PetAuditReport = {
  score: number;
  gradeLabel: I18n;
  counts: { pass: number; warn: number; risk: number };
  litterToFeedDistanceM: number | null;
  hasPoweredDevices: boolean;
  poweredPetSocketCount: number;
  recommendedLitterBoxes: number;
  checks: PetAuditCheck[];
};

const PET_SOCKET_DEVICES = new Set(["pet_litter_socket", "pet_feed_socket", "pet_dryer_socket"]);

/**
 * 6-Point Pet-Friendly & Kid-Pet Coexistence 3D Fly-To Audit Engine.
 * Every check carries exact 3D world coordinates (`focus3D`) for smooth camera fly-to + pulsing 3D marker beacons.
 */
export function auditPetFriendlyHome(input: {
  fp: Floorplan;
  placements: Placement[];
  settings: PetHomeSettings;
  electrical?: ElectricalPlan | null;
  finishes?: Finishes;
  cabinets?: CabinetSettings;
  kidsRoom?: KidsRoomSettings;
  household?: Household;
}): PetAuditReport {
  const { fp, placements, settings, electrical, finishes, kidsRoom } = input;
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const balcony = fp.rooms.find((r) => r.kind === "balcony");
  const bathroom = fp.rooms.find((r) => r.kind === "bathroom");
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen");

  const litterPlacements = placements.filter((p) => LITTER_ITEM_IDS.has(p.itemId));
  const feedPlacements = placements.filter((p) => FEED_WATER_ITEM_IDS.has(p.itemId));
  const poweredPlacements = placements.filter((p) => POWERED_PET_ITEM_IDS.has(p.itemId));
  const petSockets = (electrical?.points ?? []).filter((pt) => PET_SOCKET_DEVICES.has(pt.device));
  const hasPowered = hasAnyPoweredPetFeature(settings, placements);
  const recBoxes = recommendedLitterBoxCount(settings);
  const { kidsRoomIds, bedroomIds, bedPoints, kidsCenters } = detectProtectedZones(fp, placements, kidsRoom);

  const checks: PetAuditCheck[] = [];

  // =========================================================================
  // Check 1: 食水区 ↔ 如厕区黄金分离距离 (≥ 1.5m)
  // =========================================================================
  let minDistM: number | null = null;
  let closestLitter: Placement | null = litterPlacements[0] ?? null;
  let closestFeed: Placement | null = feedPlacements[0] ?? null;
  for (const lp of litterPlacements) {
    for (const fpItem of feedPlacements) {
      const d = dist2D(lp, fpItem);
      if (minDistM === null || d < minDistM) {
        minDistM = r3(d);
        closestLitter = lp;
        closestFeed = fpItem;
      }
    }
  }

  {
    const sepRoom = (closestLitter && roomById.get(closestLitter.roomId)) ?? living ?? fp.rooms[0];
    const focusPt: Pt =
      closestLitter && closestFeed
        ? { x: r3((closestLitter.x + closestFeed.x) / 2), z: r3((closestLitter.z + closestFeed.z) / 2) }
        : closestLitter
          ? { x: r3(closestLitter.x), z: r3(closestLitter.z) }
          : roomCenter(sepRoom, fp);

    if (!settings.litterBox.enabled && settings.petType === "dog") {
      checks.push({
        id: "zone_separation",
        roomId: sepRoom?.id ?? "living",
        roomName: sepRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "pass",
        title: tr("Feeding ↔ Litter Zone Separation", "食水区 ↔ 如厕区黄金分离距离", "食水區 ↔ 如廁區黃金分離距離", "給餌エリア↔トイレ距離（1.5m以上）"),
        summary: tr("Outdoor-walk dog profile: indoor feeding station isolated cleanly.", "养犬户外排泄模式：室内食水区独立洁净，无异味交叉。", "養犬戶外排泄模式：室內食水區獨立潔淨。", "屋外散歩の愛犬モード：室内給餌エリアは清潔に分離。"),
        detail: tr("Keep dog bowls away from shoe entry dust and balcony trash bins.", "建议将犬类食水架远离玄关鞋底灰尘与垃圾桶，保持饮水洁净。", "建議犬類食水架遠離玄關灰塵與垃圾桶。", "靴のホコリやゴミ箱から離して清潔に保ちましょう。"),
        standardRef: "AAHA Feline/Canine Hygiene ≥ 1.5m",
        focus3D: { x: focusPt.x, y: 0.45, z: focusPt.z, distance: 4.0, radius: 0.55 },
      });
    } else if (minDistM !== null && minDistM < MIN_LITTER_TO_FEED_DISTANCE_M) {
      checks.push({
        id: "zone_separation",
        roomId: sepRoom?.id ?? "living",
        roomName: sepRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "risk",
        title: tr("Feeding ↔ Litter Too Close (< 1.5m)", "食水区 ↔ 如厕区距离不足（< 1.5m 告警）", "食水區 ↔ 如廁區距離不足（< 1.5m 告警）", "給餌エリア↔トイレ近接警告（1.5m未満）"),
        summary: tr(
          `Measured ${minDistM.toFixed(2)}m (< 1.5m limit) — cats may refuse water or urinate outside.`,
          `实测直线距离仅 ${minDistM.toFixed(2)}m（低于 1.5m 红线），猫科动物易拒喝水或乱尿！`,
          `實測直線距離僅 ${minDistM.toFixed(2)}m（低於 1.5m 紅線），貓咪易拒飲或亂尿！`,
          `実測 ${minDistM.toFixed(2)}m（基準1.5m未満）。飲水拒否や粗相の原因になります！`,
        ),
        detail: tr(
          "Click One-Click Separate to relocate the litter box to the balcony/dry bath and move water & feeder ≥ 1.5m away.",
          "点击「一键拉开间距」自动将猫砂盆移至阳台/干区，并将饮水/喂食区移至客餐厅 ≥ 1.5m 净位。",
          "點擊「一鍵拉開間距」自動將貓砂盆移至露台/乾區，食水區拉開 ≥ 1.5m。",
          "ワンクリック再配置でトイレをバルコニー側へ、給水・給餌器を1.5m以上離して配置します。",
        ),
        standardRef: "AAHA Feline Behavior ≥ 1.5m",
        canAutoFix: true,
        actionLabel: tr("Auto-Separate ≥ 1.5m", "一键拉开间距", "一鍵拉開間距", "1.5m以上へ自動分離"),
        focus3D: { x: focusPt.x, y: 0.55, z: focusPt.z, distance: 3.6, radius: 0.7 },
      });
    } else if (minDistM !== null) {
      checks.push({
        id: "zone_separation",
        roomId: sepRoom?.id ?? "living",
        roomName: sepRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "pass",
        title: tr("Feeding ↔ Litter Separation ≥ 1.5m", "食水区 ↔ 如厕区黄金分离距离达标", "食水區 ↔ 如廁區黃金分離距離達標", "給餌エリア↔トイレ距離 合格（1.5m以上）"),
        summary: tr(
          `Verified ${minDistM.toFixed(2)}m 3D separation (≥ 1.5m feline golden rule).`,
          `3D 实测间距 ${minDistM.toFixed(2)}m（≥ 1.5m 黄金标准），食水与排泄完全分区。`,
          `3D 實測間距 ${minDistM.toFixed(2)}m（≥ 1.5m 黃金標準），食水與排泄完全分區。`,
          `3D実測距離 ${minDistM.toFixed(2)}m（1.5m以上の黄金基準クリア）。`,
        ),
        detail: tr(
          "Clean sensory separation encourages hydration and reduces urinary stress.",
          "气味与动线分离顺应猫科动物天性，可显著提升日均饮水量并降低泌尿应激。",
          "氣味與動線分離順應貓科天性，提升飲水量並降低泌尿應激。",
          "嗅覚と動線の分離により飲水量アップと泌尿器ストレス軽減につながります。",
        ),
        standardRef: "AAHA Feline Behavior ≥ 1.5m",
        focus3D: { x: focusPt.x, y: 0.55, z: focusPt.z, distance: 4.2, radius: 0.6 },
      });
    } else {
      checks.push({
        id: "zone_separation",
        roomId: sepRoom?.id ?? "living",
        roomName: sepRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "warn",
        title: tr("Feeding ↔ Litter Separation Pending", "食水区 ↔ 如厕区尚未 3D 落位", "食水區 ↔ 如廁區尚未 3D 落位", "給餌・トイレ配置 未完了"),
        summary: tr(
          "Run One-Click 3D Pet Layout to place litter & feeding stations ≥ 1.5m apart.",
          "尚未落位猫砂盆或食水区，点击一键落位即可按 ≥ 1.5m 标准自动分房定位。",
          "尚未落位貓砂盆或食水區，點擊一鍵落位按 ≥ 1.5m 自動分房定位。",
          "ワンクリック3D配置でトイレと給餌エリアを1.5m以上離して自動配置できます。",
        ),
        detail: tr(
          "Cats naturally avoid drinking or eating next to their litter box.",
          "猫砂盆应独立设在通风阳台或干区，与饮水机/食盆直线距离 ≥ 1.5m。",
          "貓砂盆應獨立設於通風露台或乾區，與食水區保持 ≥ 1.5m。",
          "トイレは換気の良いバルコニー等に置き、給水・給餌器から1.5m以上離してください。",
        ),
        standardRef: "AAHA Feline Behavior ≥ 1.5m",
        canAutoFix: true,
        actionLabel: tr("One-Click 3D Layout", "一键科学落位", "一鍵科學落位", "ワンクリック配置"),
        focus3D: { x: focusPt.x, y: 0.5, z: focusPt.z, distance: 4.5, radius: 0.6 },
      });
    }
  }

  // =========================================================================
  // Check 2: 插电宠物设备供电与防咬线安全 (Powered ⚡ vs Full Unpowered)
  // =========================================================================
  {
    const firstPetSocket = petSockets[0];
    const firstPowered = poweredPlacements[0];
    const pRoom = (firstPetSocket && roomById.get(firstPetSocket.roomId))
      ?? (firstPowered && roomById.get(firstPowered.roomId))
      ?? balcony ?? living ?? fp.rooms[0];
    const focusPt: Pt = firstPetSocket
      ? { x: r3(firstPetSocket.at.x), z: r3(firstPetSocket.at.z) }
      : firstPowered
        ? { x: r3(firstPowered.x), z: r3(firstPowered.z) }
        : roomCenter(pRoom, fp);

    if (!hasPowered && petSockets.length === 0) {
      checks.push({
        id: "power_cord_safety",
        roomId: pRoom?.id ?? "living",
        roomName: pRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "pass",
        title: tr("Unpowered Mode · Zero Cord Shock Risk", "全非插电模式 · 零咬线触电风险", "全非插電模式 · 零咬線觸電風險", "非電源モード・噛みつき感電リスクゼロ"),
        summary: tr(
          "No extra power needed · Zero cord-chewing shock risk (redundant outlets omitted).",
          "无需额外留电 · 零咬线触电风险（水电引擎已自动免除冗余插座）。",
          "無需額外留電 · 零咬線觸電風險（水電引擎已自動免除冗餘插座）。",
          "追加コンセント不要・コード噛みつき感電リスクゼロ（余分な配線自動除外済）。",
        ),
        detail: tr(
          "Manual enclosed litter box and elevated ceramic bowls require zero wall chasing; toggle Powered ⚡ anytime to auto-add IP44 splash outlets.",
          "非插电猫砂盆与双碗陶瓷食水架无需水电开槽改电；若日后升级智能插电版，随时打开 ⚡ 开关即可联动生成 350mm/300mm 防溅插座。",
          "非插電設備無需開槽改電；日後升級智能插電版隨時開啟 ⚡ 即可聯動生成插座。",
          "手動トイレと陶器ボウルは電気工事不要。将来スマート機器へ切替時は⚡スイッチで自動配線連動。",
        ),
        standardRef: "GB 50303 Zero-Redundancy MEP",
        focus3D: { x: focusPt.x, y: 0.4, z: focusPt.z, distance: 4.0, radius: 0.5 },
      });
    } else if (petSockets.length > 0) {
      checks.push({
        id: "power_cord_safety",
        roomId: pRoom?.id ?? "living",
        roomName: pRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "pass",
        title: tr("Powered Pet Outlets & Anti-Chew Protection", "插电宠物设备供电与防咬线就位", "插電寵物設備供電與防咬線就位", "ペット用防滴コンセント＆防噛配線 完備"),
        summary: tr(
          `${petSockets.length} dedicated pet IP44 outlet(s) auto-routed at 300–350mm with concealed anti-chew channels.`,
          `水电 MEP 已自动生成 ${petSockets.length} 个宠物专属防溅插座（距地 300–350mm），配隐蔽防咬线槽并已入交底表。`,
          `水電 MEP 已自動生成 ${petSockets.length} 個寵物專屬防濺插座（離地 300–350mm），配防咬線槽並已入交底表。`,
          `MEP連動でペット専用防滴コンセント ${petSockets.length} 口（高さ300–350mm・防噛ダクト仕様）を自動配線済。`,
        ),
        detail: tr(
          "Install IP44 splash covers near water fountains/litter drums and sheath low-voltage adapter cords in rigid chew-proof PVC sleeves.",
          "自动猫砂盆（距地 350mm）与循环饮水机（距地 300mm）均带防溅盒保护，裸露低压线套硬质防咬编织管并纳入 RCD 漏保回路。",
          "自動貓砂盆（350mm）與飲水機（300mm）配防濺盒與防咬編織管，納入漏電保護迴路。",
          "給水器・自動トイレ付近はIP44防滴カバー＋漏電遮断回路、ケーブルは硬質防噛チューブで保護。",
        ),
        standardRef: "GB 50303 IP44 + RCD 30mA",
        focus3D: { x: focusPt.x, y: firstPetSocket?.h ?? 0.35, z: focusPt.z, distance: 3.4, radius: 0.45 },
      });
    } else {
      checks.push({
        id: "power_cord_safety",
        roomId: pRoom?.id ?? "living",
        roomName: pRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "warn",
        title: tr("Powered Pet Devices Need 3D Placement", "插电设备待落位以联动生成宠物插座", "插電設備待落位以聯動生成寵物插座", "スマート機器未配置（専用コンセント未生成）"),
        summary: tr(
          "Powered smart devices are enabled — click One-Click 3D Layout to auto-generate wall sockets & handover rows.",
          "已勾选插电版智能设备，请点击「一键科学落位」，水电引擎将立即在背后墙面生成 350mm/300mm 防溅插座。",
          "已勾選插電版智能設備，點擊「一鍵科學落位」即在背後牆面生成防濺插座。",
          "スマート電源機器が選択中です。ワンクリック配置で壁面防滴コンセントを自動生成します。",
        ),
        detail: tr(
          "Avoid using floor extension strips for pet fountains or auto litter boxes — pets can chew cords or splash water onto live sockets.",
          "严禁使用地面拖线板给自动饮水机/猫砂盆供电，避免幼宠啃咬漏电或洒水短路。",
          "嚴禁使用地面拖線板供電，避免幼寵啃咬漏電或灑水短路。",
          "床置き延長コードは噛みつきや水濡れ漏電の危険があるため避けてください。",
        ),
        standardRef: "GB 50303 IP44 + RCD 30mA",
        canAutoFix: true,
        actionLabel: tr("Place & Generate Outlets", "一键落位并生成插座", "一鍵落位並生成插座", "配置＆コンセント生成"),
        focus3D: { x: focusPt.x, y: 0.35, z: focusPt.z, distance: 4.0, radius: 0.5 },
      });
    }
  }

  // =========================================================================
  // Check 3: 排泄区通风除臭 & 猫砂回旋净空
  // =========================================================================
  {
    const lp = litterPlacements[0];
    const lRoom = (lp && roomById.get(lp.roomId)) ?? balcony ?? bathroom ?? living ?? fp.rooms[0];
    const focusPt: Pt = lp ? { x: r3(lp.x), z: r3(lp.z) } : roomCenter(lRoom, fp);
    const kind = lRoom?.kind ?? "living";
    const nPlus1NoteZh = recBoxes > 1 ? `（${settings.petCount} 只猫建议预留 N+1 = ${recBoxes} 个盆位）` : "";
    const nPlus1NoteEn = recBoxes > 1 ? ` (${settings.petCount} cats → N+1 = ${recBoxes} boxes recommended)` : "";

    if (!settings.litterBox.enabled && settings.petType === "dog") {
      checks.push({
        id: "odor_ventilation",
        roomId: lRoom?.id ?? "balcony",
        roomName: lRoom?.name ?? tr("Balcony", "阳台", "露台", "バルコニー"),
        status: "pass",
        title: tr("Odor Ventilation & Paw-Wash Zone", "通风除味与洗爪换气规划", "通風除味與洗爪換氣規劃", "換気・消臭＆足洗いゾーン"),
        summary: tr("Balcony/entryway ventilation supports quick drying and odor control.", "玄关/阳台通风良好，适合设宠物洗爪台与牵引绳收纳区。", "玄關/露台通風良好，適合設洗爪台與牽引繩收納。", "玄関・バルコニーの換気良好。足洗い・リード収納に最適。"),
        detail: tr("Add a low-level hot/cold spray bibcock on the balcony or entryway for muddy paws.", "养犬家庭建议在阳台/玄关预留低位冷热抽拉龙头与地漏，雨天遛狗进门先洗爪。", "養犬建議預留低位冷熱抽拉龍頭與地漏。", "散歩後の泥汚れ対策に低位置シャワー水栓＋排水口が便利です。"),
        standardRef: "ERV / Balcony Ventilation ≥ 3 ACH",
        focus3D: { x: focusPt.x, y: 0.6, z: focusPt.z, distance: 4.0, radius: 0.55 },
      });
    } else if (lp && (kind === "bedroom" || kind === "dining" || kind === "kitchen")) {
      checks.push({
        id: "odor_ventilation",
        roomId: lRoom?.id ?? "living",
        roomName: lRoom?.name ?? tr("Room", "房间", "房間", "居室"),
        status: "risk",
        title: tr("Litter Box in Sleeping / Dining Zone", "排泄区落位卧室/餐厨告警", "排泄區落位睡房/餐廚告警", "トイレが寝室・ダイニングに配置"),
        summary: tr(
          `Litter box is in ${lRoom?.name.en ?? kind} — odors & dust impact sleep and food hygiene.`,
          `猫砂盆当前位于${lRoom?.name["zh-Hans"] ?? kind}，异味与扬尘直面床头/餐桌，建议立刻迁至通风阳台或卫生间干区！`,
          `貓砂盆位於${lRoom?.name["zh-Hant"] ?? kind}，建議立刻遷至通風露台或浴室乾區！`,
          `トイレが${lRoom?.name.ja ?? kind}にあります。換気のよいバルコニー・洗面乾区へ移設してください。`,
        ),
        detail: tr(
          "Relocate to balcony or dry bathroom with dedicated exhaust/ERV return or a louvered litter cabinet.",
          `优先放通风阳台或次卫干区，配独立换气扇/新风排风口，或采用百叶散热门嵌入式猫砂柜${nPlus1NoteZh}。`,
          `優先放通風露台或次衛乾區，配獨立換氣扇或百葉嵌入式貓砂櫃。`,
          `換気扇・全熱交換排気付きのバルコニーまたはルーバー付き猫トイレ収納を推奨。`,
        ),
        standardRef: "Odor Isolation + N+1 Rule",
        canAutoFix: true,
        actionLabel: tr("Move to Ventilated Zone", "一键迁至通风区", "一鍵遷至通風區", "換気エリアへ移動"),
        focus3D: { x: focusPt.x, y: 0.55, z: focusPt.z, distance: 3.8, radius: 0.6 },
      });
    } else if (lp && (kind === "balcony" || kind === "bathroom" || kind === "laundry")) {
      checks.push({
        id: "odor_ventilation",
        roomId: lRoom?.id ?? "balcony",
        roomName: lRoom?.name ?? tr("Balcony", "阳台", "露台", "バルコニー"),
        status: "pass",
        title: tr("Ventilated Odor Zone & Turnaround Clearance", "排泄区通风除臭 & 猫砂回旋净空达标", "排泄區通風除臭 & 貓砂迴旋淨空達標", "トイレ換気・消臭＆回転クリアランス 良好"),
        summary: tr(
          `Litter box sited in ventilated ${lRoom?.name.en ?? kind}, clear of master bed & dining${nPlus1NoteEn}.`,
          `猫砂盆位于通风${lRoom?.name["zh-Hans"] ?? kind}，远离主卧床头与餐桌，前方留足落砂垫回旋位${nPlus1NoteZh}。`,
          `貓砂盆位於通風${lRoom?.name["zh-Hant"] ?? kind}，遠離主臥床頭與餐枱，前方留足落砂位。`,
          `換気の良い${lRoom?.name.ja ?? kind}に配置済。寝室・ダイニングから離れ砂飛びマットスペース確保。`,
        ),
        detail: tr(
          settings.litterBox.location === "cabinet_embedded"
            ? "Embedded litter cabinet: reserve louvered air vents, 650×650mm interior bay, and washable PVC mat."
            : "Pair with balcony exhaust / ERV negative-pressure vent or an upper louvered cabinet for dust-free odor control.",
          settings.litterBox.location === "cabinet_embedded"
            ? "嵌入式猫砂柜：内腔净空建议 ≥ 650×650×750mm，柜门做透气百叶并留底部猫洞，内壁贴防尿防水膜。"
            : "可结合阳台独立换气/全屋新风微负压排风，或定制上方吊柜收纳猫砂与除臭耗材，彻底锁味。",
          "可結合露台換氣/全屋新風或上方百葉吊櫃收納貓砂，長效鎖味。",
          "換気扇・ERV排気またはルーバー付きビルトイン収納との併用で臭いを元から抑えます。",
        ),
        standardRef: "Odor Isolation + N+1 Rule",
        focus3D: { x: focusPt.x, y: 0.55, z: focusPt.z, distance: 3.6, radius: 0.6 },
      });
    } else {
      checks.push({
        id: "odor_ventilation",
        roomId: lRoom?.id ?? "living",
        roomName: lRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
        status: "warn",
        title: tr("Litter Zone Ventilation Advisory", "排泄区通风除臭优化建议", "排泄區通風除臭優化建議", "トイレ換気・消臭の改善提案"),
        summary: tr(
          `Litter zone is in an interior room — add louvered enclosure + pet HEPA purifier or relocate to balcony${nPlus1NoteEn}.`,
          `当前排泄区位于室内客餐厅角落，建议优先移至阳台/干区，或搭配百叶猫砂柜 + 宠物除毛除臭净化器${nPlus1NoteZh}。`,
          `目前排泄區位於室內角落，建議移至露台/乾區，或配百葉貓砂櫃＋除臭淨化器。`,
          `室内コーナー配置のため、ルーバー収納＋ペット用空気清浄機、またはバルコニー移設を推奨。`,
        ),
        detail: tr(
          "Keep ≥ 45cm front turnaround clearance for the trapping mat so litter grains do not scatter onto main walkways.",
          "猫砂盆出入口前方需留 ≥ 45cm 回旋与双层落砂垫净空，避免猫砂被带入客餐厅主走道。",
          "貓砂盆前方需留 ≥ 45cm 落砂墊淨空，避免貓砂帶入主走道。",
          "出入口前方に45cm以上の回転・砂取りマットスペースを確保してください。",
        ),
        standardRef: "Odor Isolation + N+1 Rule",
        focus3D: { x: focusPt.x, y: 0.55, z: focusPt.z, distance: 4.0, radius: 0.6 },
      });
    }
  }

  // =========================================================================
  // Check 4: 全屋防抓耐磨 & 易清洁选材体检
  // =========================================================================
  {
    const sofas = placements.filter((p) => findItem(p.itemId)?.category === "sofa");
    const rugs = placements.filter((p) => findItem(p.itemId)?.shape === "rug");
    const vulnerableSofa = sofas.find((p) => {
      const mat = (findItem(p.itemId)?.material ?? "").toLowerCase();
      return !mat.includes("tech fabric") && !mat.includes("scratch");
    });
    const glossyTileForDogs = finishes?.floor === "tile" && (settings.petType === "dog" || settings.petType === "both");
    const hasHairTrapRug = rugs.some((p) => {
      const mat = (findItem(p.itemId)?.material ?? "").toLowerCase();
      return mat.includes("wool") || mat.includes("jute") || mat.includes("silk");
    });
    const matFocus = vulnerableSofa ?? sofas[0] ?? null;
    const matRoom = (matFocus && roomById.get(matFocus.roomId)) ?? living ?? fp.rooms[0];
    const focusPt: Pt = matFocus ? { x: r3(matFocus.x), z: r3(matFocus.z) } : roomCenter(matRoom, fp);

    const issuesZh: string[] = [];
    const issuesEn: string[] = [];
    if (vulnerableSofa) {
      const it = findItem(vulnerableSofa.itemId)!;
      issuesZh.push(`当前「${it.name["zh-Hans"]}」（${it.material}）易被猫爪勾丝，建议换高克重猫抓布/磨砂科技布`);
      issuesEn.push(`Sofa "${it.name.en}" (${it.material}) snags claws — upgrade to high-rub scratch-resistant tech fabric`);
    }
    if (glossyTileForDogs) {
      issuesZh.push("亮面地砖对犬类易打滑伤髋关节，建议换 R10+ 防滑柔光砖/防滑微水泥/三层实木复合");
      issuesEn.push("Smooth tile risks dog hip-slip — specify R10+ matte anti-slip tile, microcement, or 3-layer engineered oak");
    }
    if (hasHairTrapRug) {
      issuesZh.push("羊毛/黄麻长绒地毯易藏毛勾爪，建议改可机洗短绒无圈地垫或留白方便扫地机");
      issuesEn.push("Wool/jute rugs trap pet fur and snag claws — use washable low-pile flat-weave mats");
    }

    const status: PetAuditStatus = issuesZh.length >= 2 ? "warn" : issuesZh.length === 1 ? "warn" : "pass";
    checks.push({
      id: "scratch_resistant_materials",
      roomId: matRoom?.id ?? "living",
      roomName: matRoom?.name ?? tr("Living", "客厅", "客廳", "リビング"),
      status,
      title: tr("Scratch-Resistant & Easy-Clean Materials", "全屋防抓耐磨 & 易清洁选材体检", "全屋防抓耐磨 & 易清潔選材體檢", "防キズ・滑り止め＆清掃性マテリアル診断"),
      summary:
        issuesZh.length === 0
          ? tr(
              "Sofa fabric & floor finish are pet-resilient; keep ≥12cm high legs or flush bases for robot vacuum hair pickup.",
              "当前沙发面料与地面材质对宠物较友好；家具建议选 ≥12cm 高脚或零脚缝落地，方便扫地机清毛。",
              "目前梳化面料與地面材質對寵物友好；建議選 ≥12cm 高腳或零縫落地便於清毛。",
              "ソファ生地・床材はペット適性良好。ロボット掃除機対応で脚高12cm以上か密着脚がおすすめ。",
            )
          : tr(issuesEn.join(" · "), issuesZh.join("；"), issuesZh.join("；"), issuesEn.join(" / ")),
      detail: tr(
        "Curtains: skip loose linen/sheers near the floor; pick tight-weave chenille/microfiber. Floor: anti-slip matte R10+ / waterproof SPC / 3-layer engineered wood. Furniture: high-leg ≥12cm or zero-gap plinth.",
        "窗帘避坑：棉麻/镂空纱帘极易被抓成流苏，优先密织雪尼尔或高密遮光布；地面优选防滑柔光砖/三层实木复合/防滑微水泥护犬关节；沙发柜体选 ≥12cm 高脚或零脚缝防滚球积毛。",
        "窗簾避開棉麻選密織雪尼爾；地面選防滑柔光磚或三層實木複合護犬關節；家具選高腳 ≥12cm 方便掃地機清毛。",
        "カーテンは引っ掛かりにくい高密度生地、床はR10防滑マットタイルや三層複合フローリングで関節保護。",
      ),
      standardRef: "Martindale ≥ 50,000 Rubs · R10 Slip",
      focus3D: { x: focusPt.x, y: 0.65, z: focusPt.z, distance: 4.2, radius: 0.75 },
    });
  }

  // =========================================================================
  // Check 5: 高层防坠（金刚纱窗/阳台封窗）& 扫地机防压便/厨房防误入
  // =========================================================================
  {
    const targetRoom = balcony ?? kitchen ?? living ?? fp.rooms[0];
    let hazardPt = roomCenter(targetRoom, fp);
    const win = targetRoom ? windowFor(targetRoom, fp) : null;
    if (win && targetRoom) {
      const c = roomInterior(targetRoom.polygon);
      const mx = (win.a.x + win.b.x) / 2;
      const mz = (win.a.z + win.b.z) / 2;
      hazardPt = { x: r3(mx + (c.x - mx) * 0.25), z: r3(mz + (c.z - mz) * 0.25) };
    }
    const hasKitchen = Boolean(kitchen);
    const hasBalcony = Boolean(balcony);
    checks.push({
      id: "high_rise_and_hazards",
      roomId: targetRoom?.id ?? "balcony",
      roomName: targetRoom?.name ?? tr("Balcony", "阳台", "露台", "バルコニー"),
      status: "warn",
      title: tr("High-Rise Fall Guard, Kitchen Gate & Robot Anti-Poop", "高层防坠金刚纱窗 & 扫地机防压便/厨房防误入", "高層防墜金剛紗窗 & 掃地機防壓便/廚房防誤入", "転落防止網戸・キッチン誤侵入＆ロボット掃除機対策"),
      summary: tr(
        `${hasBalcony ? "Balcony/windows: 304 stainless steel mesh + safety latches." : "Windows: 304 steel cat-proof screens."} ${hasKitchen ? "Kitchen: sliding door latch." : ""} Robot vacuum: AI obstacle avoidance.`,
        `${hasBalcony ? "阳台/外窗须装 304 金刚纱窗（网孔 ≤ 1.5mm）或系统封窗防高空坠落；" : "全屋开窗须装 304 防猫抓金刚纱窗；"}${hasKitchen ? "厨房配移门防误触灶具/误食葱蒜；" : ""}扫地机须开 AI 避障并在猫砂区设禁区防压便！`,
        `${hasBalcony ? "露台/外窗須裝 304 金剛紗窗或系統封窗防墜；" : ""}${hasKitchen ? "廚房配趟門防誤入；" : ""}掃地機開啟 AI 避障防壓便！`,
        `窓・バルコニーは304ステンレス防猫網戸、キッチンは引き戸ロック、ロボット掃除機はAI排泄物回避設定を推奨。`,
      ),
      detail: tr(
        "Cats can tear fiberglass screens in seconds; use 0.8mm 304 steel mesh with lockable handles. Keep induction hobs locked and lilies/grapes/onions out of pet reach.",
        "普通尼龙/玻纤纱窗极易被猫抓破酿成高层坠楼惨剧，务必换 0.8mm 304 不锈钢金刚网 + 带锁执手；厨房选用带童锁/防误触移门；扫地机避开猫砂盆 60cm 设独立清理策略，杜绝「全屋涂鸦」。",
        "務必換裝 0.8mm 304 不鏽鋼金剛網配帶鎖執手；廚房配防誤觸趟門；掃地機設貓砂區獨立策略。",
        "通常の網戸は猫が破る危険があるため0.8mmステンレス網＋ロック付きハンドルへ。キッチンは誤作動防止ロック必須。",
      ),
      standardRef: "JGJ 113 + 304 Steel Mesh ≥ 0.8mm",
      focus3D: { x: hazardPt.x, y: 1.1, z: hazardPt.z, distance: 4.2, radius: 0.7 },
    });
  }

  // =========================================================================
  // Check 6: 有娃 + 有宠双家庭共存安全 (hasKids 联动)
  // =========================================================================
  {
    const kidsRoomObj =
      (kidsRoom?.roomId && roomById.get(kidsRoom.roomId)) ||
      [...kidsRoomIds].map((id) => roomById.get(id)).find(Boolean) ||
      fp.rooms.find((r) => r.kind === "bedroom") ||
      living ||
      fp.rooms[0];
    const lp = litterPlacements[0];
    const kidsPt = roomCenter(kidsRoomObj, fp);

    if (!settings.hasKids) {
      checks.push({
        id: "kid_pet_coexistence",
        roomId: kidsRoomObj?.id ?? "living",
        roomName: kidsRoomObj?.name ?? tr("Whole Home", "全屋", "全屋", "家全体"),
        status: "pass",
        title: tr("Kid + Pet Coexistence Safety (Not Enabled)", "有娃 + 有宠双家庭共存安全（未开启）", "有娃 + 有寵雙家庭共存安全（未開啟）", "子ども＋ペット共存安全（オフ）"),
        summary: tr(
          "No child/infant currently toggled — enable 'Has Kids' anytime to activate strict litter-to-nursery isolation checks.",
          "当前未开启「有娃家庭」联动；如家中有婴幼儿或计划备孕，随时开启即可启用猫砂盆物理隔离与童宠防误食体检。",
          "目前未開啟「有娃家庭」聯動；隨時開啟即可啟用貓砂盆物理隔離體檢。",
          "現在「子どもあり」未設定。オンにするとベビー・キッズ空間とトイレの厳格隔離チェックが有効になります。",
        ),
        detail: tr(
          "When enabled, the engine blocks litter boxes from kids' rooms/crawling mats and verifies baby gates + HEPA filtration.",
          "开启后将强制核验猫砂盆远离儿童房与爬行垫，并给出儿童安全门栏、加高猫洞与弓形虫/过敏原防护清单。",
          "開啟後強制核驗貓砂盆遠離兒童房與爬行墊，提供門欄與過敏原防護建議。",
          "有効時はキッズルーム・プレイマットからのトイレ隔離やベビーゲート設置を自動検査します。",
        ),
        standardRef: "AAP Kid-Pet Coexistence Guide",
        focus3D: { x: kidsPt.x, y: 0.85, z: kidsPt.z, distance: 4.5, radius: 0.65 },
      });
    } else {
      const litterInKidsRoom = Boolean(lp && kidsRoomIds.has(lp.roomId));
      const crawlingMat = placements.find((p) => p.itemId === "KID-RUG-PLAY" || p.itemId === "CRIB-WD");
      const refKidsPt = crawlingMat ? { x: crawlingMat.x, z: crawlingMat.z } : kidsPt;
      const distToKids = lp ? r3(dist2D(lp, refKidsPt)) : null;
      const tooCloseToKids = litterInKidsRoom || (distToKids !== null && distToKids < 2.0);
      const focusPt: Pt =
        lp && tooCloseToKids
          ? { x: r3((lp.x + refKidsPt.x) / 2), z: r3((lp.z + refKidsPt.z) / 2) }
          : refKidsPt;

      if (tooCloseToKids) {
        checks.push({
          id: "kid_pet_coexistence",
          roomId: kidsRoomObj?.id ?? "bedroom",
          roomName: kidsRoomObj?.name ?? tr("Kids' Room", "儿童房", "兒童房", "キッズルーム"),
          status: "risk",
          title: tr("Kid + Pet Isolation Alert (Litter Near Kids' Zone)", "童宠共存告警：猫砂盆紧邻儿童活动区", "童寵共存告警：貓砂盆緊鄰兒童活動區", "子ども＋ペット隔離警告（トイレ近接）"),
          summary: tr(
            `Litter box is ${litterInKidsRoom ? "inside the kids' room" : `only ${distToKids?.toFixed(2)}m from kids' zone`} — risk of litter ingestion, allergens & toxoplasmosis!`,
            `猫砂盆${litterInKidsRoom ? "直接位于儿童房内" : `距儿童区仅 ${distToKids?.toFixed(2)}m`}，存在婴幼儿误食猫砂、过敏原及弓形虫隐患！`,
            `貓砂盆${litterInKidsRoom ? "位於兒童房內" : `距兒童區僅 ${distToKids?.toFixed(2)}m`}，存在誤食貓砂與過敏隱患！`,
            `トイレがキッズエリアに近すぎます（${distToKids?.toFixed(2) ?? "同室"}m）。誤飲・アレルゲン対策のため即時移設が必要です。`,
          ),
          detail: tr(
            "Click One-Click Isolate to move the litter box out to the balcony/dry bath, and fit a child safety gate with a cat-only pass door.",
            "请点击「一键物理隔离」将猫砂盆移至阳台/次卫干区，并加装带小猫通道的儿童门栏或抬高门洞，同时确保食水架远离低龄爬行垫。",
            "點擊「一鍵物理隔離」移至露台/次衛，並加裝帶貓洞的兒童安全門欄。",
            "ワンクリック隔離でバルコニー等へ移設し、猫用パス付きベビーゲートを設置してください。",
          ),
          standardRef: "AAP Kid-Pet Isolation ≥ 2.0m",
          canAutoFix: true,
          actionLabel: tr("Isolate from Kids' Room", "一键童宠物理隔离", "一鍵童寵物理隔離", "キッズエリアから自動隔離"),
          focus3D: { x: focusPt.x, y: 0.85, z: focusPt.z, distance: 3.8, radius: 0.7 },
        });
      } else {
        checks.push({
          id: "kid_pet_coexistence",
          roomId: kidsRoomObj?.id ?? "bedroom",
          roomName: kidsRoomObj?.name ?? tr("Kids' Room", "儿童房", "兒童房", "キッズルーム"),
          status: "pass",
          title: tr("Kid + Pet Coexistence Physically Isolated", "有娃 + 有宠双家庭共存安全达标", "有娃 + 有寵雙家庭共存安全達標", "子ども＋ペット共存 物理隔離クリア"),
          summary: tr(
            distToKids !== null
              ? `Litter zone isolated ${distToKids.toFixed(2)}m away from kids' room/crawling zone — add child gate w/ cat pass & HEPA filter.`
              : "Kids' room kept clear of litter zones — install a pressure-fit baby gate with cat pass & HEPA air purifier.",
            distToKids !== null
              ? `猫砂盆与儿童房/爬行区物理隔离 ${distToKids.toFixed(2)}m，防误食猫砂与过敏原；建议阳台/儿童房配带猫洞儿童门栏。`
              : "儿童房与宠物排泄区已完全物理隔离；建议配加高儿童门栏（留小猫通道）与 H13 级宠物除敏空气净化器。",
            "兒童房與貓砂區已物理隔離；建議配帶貓洞兒童門欄與 H13 除敏淨化器。",
            "キッズルームとトイレは物理的に隔離済。猫パス付きベビーゲートとHEPA清浄機併用が万全です。",
          ),
          detail: tr(
            "Checklist: (1) Enclosed/auto litter box with child-lock lid or balcony baby gate; (2) Elevated feeding corner away from crawling mat; (3) Monthly deworming + H13 HEPA.",
            "童宠共存清单：① 阳台/干区加装带小猫通行门的免打孔儿童门栏（防宝宝翻猫砂）；② 喂食器带防卡手童锁；③ 猫爬架锚固防攀爬倾倒；④ 定期内外驱虫 + H13 级除毛净化。",
            "① 加裝帶貓通道兒童門欄防翻貓砂；② 餵食器帶童鎖；③ 貓爬架防傾倒；④ 定期驅蟲＋HEPA淨化。",
            "①猫パス付きベビーゲート ②給餌器チャイルドロック ③キャットタワー転倒防止固定 ④定期駆虫＋HEPA清浄。",
          ),
          standardRef: "AAP Kid-Pet Coexistence Guide",
          focus3D: { x: focusPt.x, y: 0.85, z: focusPt.z, distance: 4.2, radius: 0.65 },
        });
      }
    }
  }

  const counts = {
    pass: checks.filter((c) => c.status === "pass").length,
    warn: checks.filter((c) => c.status === "warn").length,
    risk: checks.filter((c) => c.status === "risk").length,
  };
  const rawScore = 100 - counts.risk * 22 - counts.warn * 9;
  const score = Math.max(20, Math.min(100, rawScore));
  const gradeLabel: I18n =
    score >= 90
      ? tr("Gold Pet-Friendly", "五星宠友示范", "五星寵友示範", "五つ星ペット最適")
      : score >= 75
        ? tr("Pet-Friendly Ready", "宠友动线良好", "寵友動線良好", "ペット適性良好")
        : score >= 55
          ? tr("Needs Pet Tweaks", "建议优化动线/选材", "建議優化動線/選材", "動線・素材要改善")
          : tr("High Pet Risk", "存在童宠/分区隐患", "存在童寵/分區隱患", "要緊急見直し");

  return {
    score,
    gradeLabel,
    counts,
    litterToFeedDistanceM: minDistM,
    hasPoweredDevices: hasPowered,
    poweredPetSocketCount: petSockets.length,
    recommendedLitterBoxes: recBoxes,
    checks,
  };
}
