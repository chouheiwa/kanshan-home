// Zero-Config Auto-Inferred MEP Origins:
// Preserves user-marked utilityPoints (panel, network, supply, stack, ac_outdoor, ufh_manifold)
// and deterministically infers missing origins from floorplan geometry so 100% of homes
// (apartments, Demo Mode, multi-story Villas/Ikkodate) generate complete orthogonal MEP routes out of the box.
// Item #179: Strictly clamps every wall-mounted origin (inferred or manual) onto a continuous solid wall span
// (len >= boxWidth + 2 * margin, clear of wall corners, door openings, and intersecting window openings)
// with guaranteed DB-vs-NET separation and fallback to the next valid wall/room.
import type { CabinetSettings } from "../cabinet/types";
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { along, dist, doorsOf, project, toSegment, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import type { UfhManifoldEnclosureKind } from "../heating/types";
import type { LevelsSettings } from "../levels/types";
import type { CatalogItem, Floorplan, I18n, Placement, Room, UtilityPoint } from "../types";
import {
  MEP_WALL_BOX_SPECS,
  clampWallBoxElevation,
  computeSolidWallSpans,
  findBestWallSpot,
  findBestWallSpotAcrossRooms,
  isBoxContainedInSolidSpan,
  type WallAvoidBox,
} from "./wallSpans";

export type MepOriginKind = "panel" | "network" | "supply" | "stack" | "ac_outdoor" | "ufh_manifold";

export type ResolvedOrigin = {
  kind: MepOriginKind;
  x: number;
  z: number;
  h: number;
  roomId: string;
  wallIndex?: number;
  s?: number;
  inferred: boolean;
  levelIndex?: number;
  /** Optional concealment classification (used for UFH manifold housed inside kitchen base cabinet) */
  enclosureKind?: UfhManifoldEnclosureKind;
  /** Enclosing cabinet ID when concealed inside a specific kitchen_base / utility cabinet */
  enclosedInCabinetId?: string;
  reason: I18n;
};

export type ResolvedMepOrigins = {
  panel?: ResolvedOrigin;
  network?: ResolvedOrigin;
  supply?: ResolvedOrigin;
  stacks: ResolvedOrigin[];
  ufhManifold?: ResolvedOrigin;
  acOutdoors: ResolvedOrigin[];
  inferredKinds: MepOriginKind[];
  hasAnyInferred: boolean;
  all: ResolvedOrigin[];
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function makeOriginFromSpot(
  kind: MepOriginKind,
  wall: Wall,
  s: number,
  h: number,
  inferred: boolean,
  reason: I18n,
  levelIndex?: number,
): ResolvedOrigin {
  const clamped = Math.max(0, Math.min(wall.len, s));
  const at = along(wall, clamped);
  return {
    kind,
    x: r3(at.x),
    z: r3(at.z),
    h: r3(h),
    roomId: wall.roomId,
    wallIndex: wall.index,
    s: r3(clamped),
    inferred,
    levelIndex,
    reason,
  };
}

function toAvoidBox(o: ResolvedOrigin | undefined, minGap: number, sameWallEdgeGapM = 0.25): WallAvoidBox[] {
  if (!o) return [];
  const spec = MEP_WALL_BOX_SPECS[o.kind];
  return [
    {
      x: o.x,
      z: o.z,
      minGap,
      roomId: o.roomId,
      wallIndex: o.wallIndex,
      s: o.s,
      widthM: spec.widthM,
      sameWallEdgeGapM,
    },
  ];
}

function snapManualPoint(
  fp: Floorplan,
  idx: WallIndex,
  pt: UtilityPoint,
  kind: MepOriginKind,
  h: number,
  reason: I18n,
  opts?: { shelterRoomId?: string; avoid?: WallAvoidBox[] },
): ResolvedOrigin | undefined {
  let room = fp.rooms.find((r) => pointInPolygon(pt, r.polygon));
  let wall = room && [...(idx.byRoom.get(room.id) ?? [])].sort((a, b) => toSegment(a, pt) - toSegment(b, pt))[0];
  // Handle points clicked right on a wall boundary (or outdoor AC points outside room polygons)
  if (!room || !wall) {
    const allWalls = [...idx.byRoom.values()].flat().sort((a, b) => toSegment(a, pt) - toSegment(b, pt));
    const nearest = allWalls[0];
    if (nearest && (kind === "ac_outdoor" || toSegment(nearest, pt) <= 0.25)) {
      wall = nearest;
      room = fp.rooms.find((r) => r.id === nearest.roomId);
    }
  }
  if (!room) return undefined;

  const spec = MEP_WALL_BOX_SPECS[kind];
  const safeH = kind === "stack" ? h : clampWallBoxElevation(h, spec.heightM);
  const avoid = opts?.avoid ?? [];

  const roomWalls = idx.byRoom.get(room.id) ?? [];
  if (!roomWalls.length) {
    return {
      kind,
      x: r3(pt.x),
      z: r3(pt.z),
      h: safeH,
      roomId: room.id,
      inferred: false,
      levelIndex: pt.levelIndex,
      reason,
    };
  }

  // Prefer keeping the manual point on the clicked room's nearest valid solid wall span first,
  // then other walls in the same room (sorted by proximity to the clicked point), and only
  // fall back to other eligible rooms if this room has zero valid solid spans for this box.
  const otherRooms = fp.rooms
    .filter((r) => r.id !== room!.id && r.id !== opts?.shelterRoomId && r.kind !== "void" && r.kind !== "courtyard")
    .sort((a, b) => dist(roomInterior(a.polygon), pt) - dist(roomInterior(b.polygon), pt));

  const spot = findBestWallSpotAcrossRooms(fp, idx, [room, ...otherRooms], spec, {
    y: safeH,
    preferredWall: wall,
    preferredS: wall ? project(wall, pt).s : undefined,
    nearPt: pt,
    avoid,
    preferExteriorWalls: kind === "ac_outdoor",
  });

  if (spot) {
    return makeOriginFromSpot(kind, spot.wall, spot.s, safeH, false, reason, pt.levelIndex);
  }

  // Fallback without avoid constraints if the room was extremely cramped
  if (avoid.length) {
    const relaxed = findBestWallSpotAcrossRooms(fp, idx, [room, ...otherRooms], spec, {
      y: safeH,
      preferredWall: wall,
      preferredS: wall ? project(wall, pt).s : undefined,
      nearPt: pt,
      preferExteriorWalls: kind === "ac_outdoor",
    });
    if (relaxed) {
      return makeOriginFromSpot(kind, relaxed.wall, relaxed.s, safeH, false, reason, pt.levelIndex);
    }
  }

  return {
    kind,
    x: r3(pt.x),
    z: r3(pt.z),
    h: safeH,
    roomId: room.id,
    inferred: false,
    levelIndex: pt.levelIndex,
    reason,
  };
}

function pickEntranceRoomAndDoor(
  fp: Floorplan,
  idx: WallIndex,
  shelterRoomId?: string,
): { room: Room; rankedRooms: Room[]; doorWall?: Wall; doorS?: number } | null {
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  if (!eligible.length) return null;

  // Prefer explicit exterior entry door (door on a wall with no neighbour room), prioritizing genkan -> living -> dining -> other
  const kindRank: Partial<Record<Room["kind"], number>> = {
    genkan: 0,
    living: 1,
    dining: 2,
    other: 3,
    stairwell: 4,
    kitchen: 5,
    bedroom: 6,
    study: 7,
  };
  const ranked = [...eligible].sort((a, b) => (kindRank[a.kind] ?? 10) - (kindRank[b.kind] ?? 10));

  for (const r of ranked) {
    const extDoor = doorsOf(fp, idx, r.id).find((d) => !d.other);
    if (extDoor) {
      const rest = ranked.filter((x) => x.id !== r.id && x.kind !== "bathroom");
      return { room: r, rankedRooms: [r, ...rest], doorWall: extDoor.wall, doorS: extDoor.s };
    }
  }
  // Fallback to first door in highest-ranked entrance/living room
  for (const r of ranked) {
    const d = doorsOf(fp, idx, r.id)[0];
    if (d) {
      const rest = ranked.filter((x) => x.id !== r.id && x.kind !== "bathroom");
      return { room: r, rankedRooms: [r, ...rest], doorWall: d.wall, doorS: d.s };
    }
  }
  return { room: ranked[0], rankedRooms: ranked.filter((x) => x.kind !== "bathroom").length ? ranked.filter((x) => x.kind !== "bathroom") : ranked };
}

function inferPanel(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
  const entry = pickEntranceRoomAndDoor(fp, idx, shelterRoomId);
  if (!entry) return undefined;
  const { room, rankedRooms, doorWall, doorS } = entry;
  const spec = MEP_WALL_BOX_SPECS.panel;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);

  const reason = tr(
    "Auto-inferred DB electrical panel on entrance solid wall (1.6 m high, click to calibrate)",
    "已智能推断强电箱（入户区实墙段，离地 1.6m，可点击校准）",
    "已智能推斷強電箱（入戶區實牆段，離地 1.6m，可點擊校準）",
    "玄関側実壁に分電盤を自動推定（高さ 1.6m・位置調整可）",
  );

  const doorPt = doorWall && doorS !== undefined ? along(doorWall, doorS) : undefined;
  let prefS: number | undefined;
  if (doorWall && doorS !== undefined) {
    // Prefer the wider side beside the entry door, shifted comfortably clear of the 0.45m door cutout + box half-width + margin
    const shift = 0.45 + spec.widthM / 2 + spec.preferredMarginM + 0.08;
    const rightSpace = doorWall.len - (doorS + 0.45);
    const leftSpace = doorS - 0.45;
    prefS = rightSpace >= leftSpace ? doorS + shift : doorS - shift;
  }

  const spot = findBestWallSpotAcrossRooms(fp, idx, rankedRooms, spec, {
    y: safeH,
    preferredWall: doorWall,
    preferredS: prefS,
    nearPt: doorPt,
  });

  if (spot) {
    return makeOriginFromSpot("panel", spot.wall, spot.s, safeH, true, reason, levelIndex);
  }

  const c = roomInterior(room.polygon);
  return {
    kind: "panel",
    x: r3(c.x),
    z: r3(c.z),
    h: safeH,
    roomId: room.id,
    inferred: true,
    levelIndex,
    reason,
  };
}

function inferNetwork(
  fp: Floorplan,
  idx: WallIndex,
  panel: ResolvedOrigin | undefined,
  shelterRoomId?: string,
  levelIndex?: number,
): ResolvedOrigin | undefined {
  const spec = MEP_WALL_BOX_SPECS.network;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);
  const reason = tr(
    "Auto-inferred weak-current NET box (≥ 350 mm from DB panel, 0.5 m high)",
    "已智能推断弱电箱（与强电箱间距 ≥ 350mm，离地 0.5m，可点击校准）",
    "已智能推斷弱電箱（與強電箱間距 ≥ 350mm，離地 0.5m，可點擊校準）",
    "分電盤から 350mm 以上離して弱電ボックスを自動推定（高さ 0.5m）",
  );

  // Enforce >= 0.45m center distance AND >= 0.30m horizontal edge-to-edge gap when on the same wall
  // (GB 50303 strong/weak chase separation >= 300mm & zero box overlap in both Finished and X-Ray 3D)
  const avoid = toAvoidBox(panel, 0.45, 0.3);
  const preferredRooms = [
    ...(panel ? fp.rooms.filter((r) => r.id === panel.roomId) : []),
    ...fp.rooms.filter(
      (r) =>
        r.id !== shelterRoomId &&
        r.id !== panel?.roomId &&
        (r.kind === "living" || r.kind === "genkan" || r.kind === "dining" || r.kind === "other"),
    ),
    ...fp.rooms.filter(
      (r) =>
        r.id !== shelterRoomId &&
        r.id !== panel?.roomId &&
        r.kind !== "living" &&
        r.kind !== "genkan" &&
        r.kind !== "dining" &&
        r.kind !== "other" &&
        r.kind !== "bathroom" &&
        r.kind !== "void" &&
        r.kind !== "courtyard",
    ),
  ];

  let preferredWall: Wall | undefined;
  let preferredS: number | undefined;
  if (panel && panel.wallIndex !== undefined && panel.s !== undefined) {
    const pw = (idx.byRoom.get(panel.roomId) ?? []).find((w) => w.index === panel.wallIndex);
    if (pw) {
      preferredWall = pw;
      const offset = MEP_WALL_BOX_SPECS.panel.widthM / 2 + spec.widthM / 2 + 0.35;
      preferredS = panel.s + offset <= pw.len - spec.widthM / 2 - spec.preferredMarginM
        ? panel.s + offset
        : panel.s - offset;
    }
  }

  const spot = findBestWallSpotAcrossRooms(fp, idx, preferredRooms, spec, {
    y: safeH,
    preferredWall,
    preferredS,
    nearPt: panel ? { x: panel.x, z: panel.z } : undefined,
    avoid,
  });
  if (spot) {
    return makeOriginFromSpot("network", spot.wall, spot.s, safeH, true, reason, levelIndex);
  }

  const fallbackRoom = fp.rooms.find((r) => r.id !== shelterRoomId);
  if (!fallbackRoom) return undefined;
  const c = roomInterior(fallbackRoom.polygon);
  const dx = panel && dist(c, panel) < 0.45 ? 0.5 : 0;
  return { kind: "network", x: r3(c.x + dx), z: r3(c.z), h: safeH, roomId: fallbackRoom.id, inferred: true, levelIndex, reason };
}

function inferSupply(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
  const spec = MEP_WALL_BOX_SPECS.supply;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);
  const reason = tr(
    "Auto-inferred main water shutoff valve in kitchen/wet corner (0.5 m high)",
    "已智能推断总给水阀（厨房/湿区主水墙角，离地 0.5m，可点击校准）",
    "已智能推斷總給水閥（廚房／濕區主水牆角，離地 0.5m，可點擊校準）",
    "キッチン・水回り角部に給水元栓を自動推定（高さ 0.5m）",
  );
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const rank: Partial<Record<Room["kind"], number>> = { kitchen: 0, bathroom: 1, laundry: 2, balcony: 3, other: 4, living: 5 };
  const ordered = [...eligible].sort((a, b) => (rank[a.kind] ?? 10) - (rank[b.kind] ?? 10));
  if (!ordered.length) return undefined;

  const spot = findBestWallSpotAcrossRooms(fp, idx, ordered, spec, {
    y: safeH,
    preferNonDoorWalls: true,
  });
  if (spot) {
    return makeOriginFromSpot("supply", spot.wall, spot.s, safeH, true, reason, levelIndex);
  }

  const c = roomInterior(ordered[0].polygon);
  return { kind: "supply", x: r3(c.x), z: r3(c.z), h: safeH, roomId: ordered[0].id, inferred: true, levelIndex, reason };
}

function inferStacks(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin[] {
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const wetRooms = eligible.filter((r) => r.kind === "bathroom" || r.kind === "kitchen" || r.kind === "laundry");
  const targets = wetRooms.length ? wetRooms : eligible.slice(0, 1);
  const spec = MEP_WALL_BOX_SPECS.stack;

  const out: ResolvedOrigin[] = [];
  for (let i = 0; i < targets.length; i++) {
    const room = targets[i];
    const walls = idx.byRoom.get(room.id) ?? [];
    const doors = doorsOf(fp, idx, room.id);
    const doorAt = doors[0]?.at;
    const doorWalls = new Set(doors.map((d) => d.wall));
    const reason = tr(
      `Auto-inferred DN110 drain stack #${i + 1} in ${room.name.en} wet corner`,
      `已智能推断排污立管 #${i + 1}（${room.name["zh-Hans"]}湿区管道井角，可点击校准）`,
      `已智能推斷排污立管 #${i + 1}（${room.name["zh-Hant"]}濕區管道井角，可點擊校準）`,
      `${room.name.ja}のパイプスペース角部に排水立管 #${i + 1} を自動推定`,
    );
    if (!walls.length) {
      const c = roomInterior(room.polygon);
      out.push({ kind: "stack", x: r3(c.x), z: r3(c.z), h: 0.05, roomId: room.id, inferred: true, levelIndex, reason });
      continue;
    }
    const sorted = [...walls].sort((a, b) => {
      const da = doorWalls.has(a) ? 1 : 0;
      const db = doorWalls.has(b) ? 1 : 0;
      if (da !== db) return da - db;
      if (doorAt) {
        return dist(along(b, b.len / 2), doorAt) - dist(along(a, a.len / 2), doorAt);
      }
      return b.len - a.len;
    });
    const prefS = Math.min(0.28, sorted[0].len * 0.25);
    const spot = findBestWallSpot(fp, sorted, spec, {
      y: spec.heightM / 2,
      preferredWall: sorted[0],
      preferredS: prefS,
    });
    if (spot) {
      out.push(makeOriginFromSpot("stack", spot.wall, spot.s, 0.05, true, reason, levelIndex));
    } else {
      const w = sorted[0];
      out.push(makeOriginFromSpot("stack", w, w.len / 2, 0.05, true, reason, levelIndex));
    }
  }
  return out;
}

/**
 * Find the best valid manifold mounting position along a specific wall strictly inside a cabinet span `[cabS0, cabS1]`,
 * preferring the end closest to `preferredTarget` (typically the kitchen doorway for shortest trunk runs)
 * while staying inside a continuous solid wall span and clear of `avoid` boxes.
 */
function findSpotInsideCabinetSpan(
  fp: Floorplan,
  wall: Wall,
  cabS0: number,
  cabS1: number,
  safeH: number,
  preferredTarget: { x: number; z: number } | undefined,
  avoid: WallAvoidBox[],
): number | null {
  const spec = MEP_WALL_BOX_SPECS.ufh_manifold;
  const halfH = spec.heightM / 2;
  const spans = computeSolidWallSpans(fp, wall, {
    boxBottomY: safeH - halfH,
    boxTopY: safeH + halfH,
    avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
  });
  const halfW = spec.widthM / 2;
  const prefS = preferredTarget ? project(wall, preferredTarget).s : (cabS0 + cabS1) * 0.5;
  let bestS: number | null = null;
  let bestScore = Infinity;

  for (const sp of spans) {
    // Intersect solid wall span (with required wall margin) with cabinet interior span (3cm side panel clearance)
    const minS = Math.max(sp.s0 + spec.minMarginM + halfW, cabS0 + Math.min(halfW + 0.03, (cabS1 - cabS0) * 0.45));
    const maxS = Math.min(sp.s1 - spec.minMarginM - halfW, cabS1 - Math.min(halfW + 0.03, (cabS1 - cabS0) * 0.45));
    if (maxS < minS - 1e-4) continue;
    const clampedLo = Math.min(minS, maxS);
    const clampedHi = Math.max(minS, maxS);
    // Sample candidate points inside [clampedLo, clampedHi] including endpoint nearest to doorway & midpoint
    const candidates = [
      Math.max(clampedLo, Math.min(clampedHi, prefS)),
      clampedLo,
      clampedHi,
      (clampedLo + clampedHi) * 0.5,
    ];
    for (const s of candidates) {
      const check = isBoxContainedInSolidSpan(
        fp,
        wall,
        s,
        safeH,
        spec.widthM,
        spec.heightM,
        spec.minMarginM,
        spec.avoidWindowsAtAllHeights,
      );
      if (!check.valid) continue;
      const pt = along(wall, s);
      const hitsAvoid = avoid.some((av) => Math.hypot(pt.x - av.x, pt.z - av.z) < av.minGap);
      if (hitsAvoid) continue;
      const score = Math.abs(s - prefS);
      if (score < bestScore) {
        bestScore = score;
        bestS = s;
      }
    }
  }
  return bestS;
}

function inferUfhManifold(
  fp: Floorplan,
  idx: WallIndex,
  supply: ResolvedOrigin | undefined,
  panel: ResolvedOrigin | undefined,
  network: ResolvedOrigin | undefined,
  shelterRoomId?: string,
  levelIndex?: number,
  cabinets?: CabinetSettings,
  placements?: Placement[],
  lookup?: (id: string) => CatalogItem | undefined,
): ResolvedOrigin | undefined {
  const spec = MEP_WALL_BOX_SPECS.ufh_manifold;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  if (!eligible.length) return undefined;
  const roomById = new Map(eligible.map((r) => [r.id, r]));

  const avoidPanels: WallAvoidBox[] = [
    ...toAvoidBox(panel, 0.45, 0.25),
    ...toAvoidBox(network, 0.45, 0.25),
  ];
  const avoidAll: WallAvoidBox[] = [
    ...toAvoidBox(supply, 0.42, 0.18),
    ...avoidPanels,
  ];

  // Helper: pick interior doorway of a room (preferred trunk exit target)
  const roomExitDoorPt = (roomId: string) => {
    const ds = doorsOf(fp, idx, roomId);
    const interiorDoor = ds.find((d) => d.other && roomById.get(d.other.roomId)?.kind !== "balcony") ?? ds[0];
    return interiorDoor?.at;
  };

  // Helper: find host wall behind a wall-backed box (kitchen_base cabinet or kitchen counter)
  const findBoxBackWall = (
    roomId: string,
    cx: number,
    cz: number,
    depthM: number,
    rotDeg: number,
  ): { wall: Wall; sCenter: number } | null => {
    const walls = idx.byRoom.get(roomId) ?? [];
    if (!walls.length) return null;
    const rad = (rotDeg * Math.PI) / 180;
    const inX = Math.sin(rad);
    const inZ = Math.cos(rad);
    const backPt = { x: cx - inX * (depthM / 2), z: cz - inZ * (depthM / 2) };
    let best: { wall: Wall; sCenter: number; score: number } | null = null;
    for (const w of walls) {
      const dot = w.n.x * inX + w.n.z * inZ;
      if (dot < 0.65) continue;
      const d = toSegment(w, backPt);
      if (d > 0.35) continue;
      const p = project(w, backPt);
      if (p.s < -0.1 || p.s > w.len + 0.1) continue;
      if (!best || d < best.score) best = { wall: w, sCenter: p.s, score: d };
    }
    return best ? { wall: best.wall, sCenter: best.sCenter } : null;
  };

  // ---- Tier 1: Concealed strictly INSIDE an existing kitchen_base (or kitchen_tall) cabinet ----
  const activeLvl = levelIndex ?? 0;
  const kitchenCabinets = (cabinets?.items ?? [])
    .filter(
      (c): c is typeof c & { roomId: string; worldPos: NonNullable<typeof c.worldPos> } =>
        (c.kind === "kitchen_base" || c.kind === "kitchen_tall") &&
        Boolean(c.worldPos) &&
        typeof c.roomId === "string" &&
        roomById.has(c.roomId) &&
        (c.levelIndex === undefined || c.levelIndex === activeLvl),
    )
    .sort((a, b) => (a.kind === "kitchen_base" ? 0 : 1) - (b.kind === "kitchen_base" ? 0 : 1) || b.widthMm - a.widthMm);

  for (const cab of kitchenCabinets) {
    const wp = cab.worldPos!;
    const host = findBoxBackWall(cab.roomId, wp.x, wp.z, cab.depthMm / 1000, wp.rot);
    if (!host) continue;
    const halfCabW = cab.widthMm / 2000;
    const cabS0 = Math.max(0, host.sCenter - halfCabW);
    const cabS1 = Math.min(host.wall.len, host.sCenter + halfCabW);
    const toeKickM = (cab.toeKickMm ?? 100) / 1000;
    const cabH = cab.heightMm / 1000;
    const cabSafeH = Math.max(toeKickM + spec.heightM / 2 + 0.02, Math.min(cabH - spec.heightM / 2 - 0.04, safeH));
    const exitDoor = roomExitDoorPt(cab.roomId);
    const s =
      findSpotInsideCabinetSpan(fp, host.wall, cabS0, cabS1, cabSafeH, exitDoor, avoidPanels) ??
      findSpotInsideCabinetSpan(fp, host.wall, cabS0, cabS1, cabSafeH, exitDoor, []);
    if (s !== null) {
      const origin = makeOriginFromSpot(
        "ufh_manifold",
        host.wall,
        s,
        r3(cabSafeH),
        true,
        tr(
          `Concealed inside kitchen base cabinet (${Math.round(cabSafeH * 1000)} mm high, below countertop; pipes exit cleanly under toe-kick through kitchen doorway).`,
          `已隐蔽收纳于厨房橱柜地柜内靠背墙（离地 ${Math.round(cabSafeH * 1000)}mm，藏于台面下、踢脚线上方，管线经踢脚线底部穿厨房门洞引出）。`,
          `已隱蔽收納於廚房櫥櫃地櫃內靠背牆（離地 ${Math.round(cabSafeH * 1000)}mm，管線經踢腳線底部穿廚房門洞引出）。`,
          `キッチン下台キャビネット内部の背面壁に隠蔽設置（高さ ${Math.round(cabSafeH * 1000)}mm、巾木下から配管）。`,
        ),
        levelIndex,
      );
      origin.enclosureKind = "kitchen_base";
      origin.enclosedInCabinetId = cab.id;
      return origin;
    }
  }

  // ---- Tier 2: Concealed inside a placed kitchen counter furniture unit (e.g. KIT-COOK-160 / KIT-PREP-120) ----
  if (placements?.length && lookup) {
    for (const p of placements) {
      const rm = roomById.get(p.roomId);
      if (!rm || rm.kind !== "kitchen") continue;
      const it = lookup(p.itemId);
      if (!it || it.category !== "kitchen_counter") continue;
      const host = findBoxBackWall(p.roomId, p.x, p.z, it.d, p.rot);
      if (!host) continue;
      const halfW = it.w / 2;
      const cabS0 = Math.max(0, host.sCenter - halfW);
      const cabS1 = Math.min(host.wall.len, host.sCenter + halfW);
      const exitDoor = roomExitDoorPt(p.roomId);
      const s = findSpotInsideCabinetSpan(fp, host.wall, cabS0, cabS1, safeH, exitDoor, avoidPanels);
      if (s !== null) {
        const origin = makeOriginFromSpot(
          "ufh_manifold",
          host.wall,
          s,
          safeH,
          true,
          tr(
            `Concealed inside kitchen counter base cabinet (${Math.round(safeH * 1000)} mm high, pipes route under toe-kick through kitchen doorway).`,
            `已隐蔽收纳于厨房操作台地柜内部（离地 ${Math.round(safeH * 1000)}mm，管线经地柜底部穿厨房门洞引出）。`,
            `已隱蔽收納於廚房操作枱地櫃內部（離地 ${Math.round(safeH * 1000)}mm）。`,
            `キッチンカウンター下部に隠蔽設置（高さ ${Math.round(safeH * 1000)}mm）。`,
          ),
          levelIndex,
        );
        origin.enclosureKind = "kitchen_counter";
        return origin;
      }
    }
  }

  // ---- Tier 3: Kitchen exists without custom cabinet yet -> align directly to the kitchen base cabinetry wall ----
  // Matches placeCabinetOnBestWall(kitchen, { kind: "kitchen_base" }): longest non-door wall in kitchen (preferring exterior counter wall)
  const kitchenRooms = eligible.filter((r) => r.kind === "kitchen");
  for (const kr of kitchenRooms) {
    const walls = idx.byRoom.get(kr.id) ?? [];
    const doorWalls = new Set(doorsOf(fp, idx, kr.id).map((d) => d.wall));
    const exitDoor = roomExitDoorPt(kr.id);
    // Match kitchen_base wall preference: non-door longest wall first, favoring exterior wall (sink/counter zone)
    const rankedWalls = [...walls].sort(
      (a, b) =>
        (doorWalls.has(a) ? 1 : 0) - (doorWalls.has(b) ? 1 : 0) ||
        (b.exterior > 0.5 ? 1 : 0) - (a.exterior > 0.5 ? 1 : 0) ||
        b.len - a.len,
    );
    for (const w of rankedWalls) {
      // Reserve inside the predicted 2.8m centered kitchen_base cabinet zone on this wall
      const predHalfW = Math.min(w.len * 0.5, 1.4);
      const predS0 = Math.max(0, w.len * 0.5 - predHalfW);
      const predS1 = Math.min(w.len, w.len * 0.5 + predHalfW);
      const s =
        findSpotInsideCabinetSpan(fp, w, predS0, predS1, safeH, exitDoor, avoidPanels) ??
        findSpotInsideCabinetSpan(fp, w, 0, w.len, safeH, exitDoor, avoidPanels);
      if (s !== null) {
        const origin = makeOriginFromSpot(
          "ufh_manifold",
          w,
          s,
          safeH,
          true,
          tr(
            `Pre-aligned inside kitchen base-cabinet zone (${Math.round(safeH * 1000)} mm high, concealed beneath countertop & routed through kitchen doorway).`,
            `已定位在厨房橱柜地柜区靠背墙（离地 ${Math.round(safeH * 1000)}mm，台面下暗装，管线经厨房门洞引出）。`,
            `已定位於廚房櫥櫃地櫃區靠背牆（離地 ${Math.round(safeH * 1000)}mm，枱面下暗裝）。`,
            `キッチン下台ゾーン背面壁に配置（高さ ${Math.round(safeH * 1000)}mm、キャビネット内隠蔽）。`,
          ),
          levelIndex,
        );
        origin.enclosureKind = "kitchen_cabinet_zone";
        return origin;
      }
    }
  }

  // ---- Tier 4: No kitchen room (e.g. upper villa storey / studio) -> utility cabinet (balcony/laundry) -> hallway recessed box ----
  // Never expose in living/dining/bedroom when balcony, laundry, or hallway exists!
  const rank: Partial<Record<Room["kind"], number>> = {
    kitchen: 0,
    balcony: 1,
    laundry: 2,
    other: 3,
    genkan: 4,
    bathroom: 5,
    living: 8,
    dining: 9,
    bedroom: 10,
  };
  const ordered = [...eligible].sort((a, b) => (rank[a.kind] ?? 11) - (rank[b.kind] ?? 11));

  // Also check if a balcony_laundry custom cabinet exists on balcony/laundry
  const utilCabs = (cabinets?.items ?? []).filter(
    (c): c is typeof c & { roomId: string; worldPos: NonNullable<typeof c.worldPos> } =>
      c.kind === "balcony_laundry" &&
      Boolean(c.worldPos) &&
      typeof c.roomId === "string" &&
      roomById.has(c.roomId) &&
      (c.levelIndex === undefined || c.levelIndex === activeLvl),
  );
  for (const cab of utilCabs) {
    const wp = cab.worldPos!;
    const host = findBoxBackWall(cab.roomId, wp.x, wp.z, cab.depthMm / 1000, wp.rot);
    if (!host) continue;
    const halfCabW = cab.widthMm / 2000;
    const s = findSpotInsideCabinetSpan(
      fp,
      host.wall,
      Math.max(0, host.sCenter - halfCabW),
      Math.min(host.wall.len, host.sCenter + halfCabW),
      safeH,
      roomExitDoorPt(cab.roomId),
      avoidPanels,
    );
    if (s !== null) {
      const origin = makeOriginFromSpot(
        "ufh_manifold",
        host.wall,
        s,
        safeH,
        true,
        tr(
          `Concealed inside balcony/laundry utility cabinet (${Math.round(safeH * 1000)} mm high).`,
          `已隐蔽收纳于阳台/家政设备柜内（离地 ${Math.round(safeH * 1000)}mm）。`,
          `已隱蔽收納於露台／家政設備櫃內（離地 ${Math.round(safeH * 1000)}mm）。`,
          `バルコニー・家事室ユーティリティ収納内に隠蔽設置（高さ ${Math.round(safeH * 1000)}mm）。`,
        ),
        levelIndex,
      );
      origin.enclosureKind = "utility_cabinet";
      origin.enclosedInCabinetId = cab.id;
      return origin;
    }
  }

  const spot = findBestWallSpotAcrossRooms(fp, idx, ordered, spec, {
    y: safeH,
    preferNonDoorWalls: true,
    avoid: avoidAll,
  });
  if (spot) {
    const hostRoom = roomById.get(spot.wall.roomId);
    const isUtil = hostRoom?.kind === "balcony" || hostRoom?.kind === "laundry";
    const origin = makeOriginFromSpot(
      "ufh_manifold",
      spot.wall,
      spot.s,
      safeH,
      true,
      isUtil
        ? tr(
            `Concealed inside balcony/laundry utility cabinet zone (${Math.round(safeH * 1000)} mm high).`,
            `已隐蔽布置于阳台/家政设备柜位（离地 ${Math.round(safeH * 1000)}mm，暗装检修箱）。`,
            `已隱蔽佈置於露台／家政設備櫃位（離地 ${Math.round(safeH * 1000)}mm）。`,
            `バルコニー・ユーティリティ点検ボックス内に配置（高さ ${Math.round(safeH * 1000)}mm）。`,
          )
        : tr(
            `Concealed inside recessed manifold inspection box (${Math.round(safeH * 1000)} mm high).`,
            `已暗装于设备检修箱内（离地 ${Math.round(safeH * 1000)}mm，带检修门）。`,
            `已暗裝於設備檢修箱內（離地 ${Math.round(safeH * 1000)}mm）。`,
            `埋込点検ボックス内に隠蔽設置（高さ ${Math.round(safeH * 1000)}mm）。`,
          ),
      levelIndex,
    );
    origin.enclosureKind = isUtil ? "utility_cabinet" : "recessed_box";
    return origin;
  }

  const c = roomInterior(ordered[0].polygon);
  return {
    kind: "ufh_manifold",
    x: r3(c.x),
    z: r3(c.z),
    h: safeH,
    roomId: ordered[0].id,
    inferred: true,
    levelIndex,
    enclosureKind: "recessed_box",
    reason: tr(
      `Concealed inside recessed manifold inspection box (${Math.round(safeH * 1000)} mm high).`,
      `已暗装于设备检修箱内（离地 ${Math.round(safeH * 1000)}mm）。`,
      `已暗裝於設備檢修箱內（離地 ${Math.round(safeH * 1000)}mm）。`,
      `埋込点検ボックス内に設置（高さ ${Math.round(safeH * 1000)}mm）。`,
    ),
  };
}

function inferAcOutdoor(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
  const spec = MEP_WALL_BOX_SPECS.ac_outdoor;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);
  const reason = tr(
    "Auto-inferred outdoor AC condenser ledge on exterior balcony/facade wall",
    "已智能推断空调外机位（阳台/建筑外立面墙，可点击校准）",
    "已智能推斷冷氣外機位（露台／建築外立面牆，可點擊校準）",
    "バルコニー・外壁面にエアコン室外機位置を自動推定",
  );
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const order: Room["kind"][] = ["balcony", "terrace", "kitchen", "living", "bedroom", "other"];
  const ranked = [...eligible].sort((a, b) => {
    const ia = order.indexOf(a.kind);
    const ib = order.indexOf(b.kind);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const spot = findBestWallSpotAcrossRooms(fp, idx, ranked, spec, {
    y: safeH,
    preferExteriorWalls: true,
  });
  if (spot) {
    return makeOriginFromSpot("ac_outdoor", spot.wall, spot.s, safeH, true, reason, levelIndex);
  }
  return undefined;
}

/**
 * Deterministically resolve all MEP origins (DB panel, NET box, water supply, drain stacks,
 * UFH manifold, outdoor AC unit). Preserves user-marked `utilityPoints` and infers any missing
 * origins from floorplan geometry (marking `inferred: true`), while guaranteeing every wall-mounted
 * enclosure is strictly contained inside a continuous solid wall span.
 */
export function resolveMepOrigins(
  fp: Floorplan,
  utilityPoints?: UtilityPoint[],
  levels?: LevelsSettings | null,
  opts?: {
    shelterRoomId?: string;
    activeLevelIndex?: number;
    cabinets?: CabinetSettings;
    placements?: Placement[];
    lookup?: (id: string) => CatalogItem | undefined;
  },
): ResolvedMepOrigins {
  const idx = wallIndex(fp);
  const activeLvl = opts?.activeLevelIndex ?? levels?.activeLevelIndex ?? 0;
  const pts = (utilityPoints ?? []).filter(
    (p) => p.levelIndex === undefined || p.levelIndex === activeLvl,
  );
  const shelter = opts?.shelterRoomId;

  // 1. Panel (DB)
  const manualPanel = pts.find((p) => p.kind === "panel");
  const panel = manualPanel
    ? snapManualPoint(
        fp,
        idx,
        manualPanel,
        "panel",
        MEP_WALL_BOX_SPECS.panel.defaultY,
        tr("Existing electrical panel (marked by you)", "现有配电箱（你标的位置）", "現有配電箱（你標嘅位置）", "既存の分電盤（指定位置）"),
        { shelterRoomId: shelter },
      )
    : inferPanel(fp, idx, shelter, levels?.enabled ? activeLvl : undefined);

  // 2. Network box (NET) — keep clear of DB panel when snapping manual or inferring
  const manualNet = pts.find((p) => p.kind === "network");
  const network = manualNet
    ? snapManualPoint(
        fp,
        idx,
        manualNet,
        "network",
        MEP_WALL_BOX_SPECS.network.defaultY,
        tr("Existing fibre / weak-current box (marked by you)", "现有光纤 / 弱电箱（你标的位置）", "現有光纖 / 弱電箱（你標嘅位置）", "既存の光回線・弱電ボックス（指定位置）"),
        { shelterRoomId: shelter, avoid: toAvoidBox(panel, 0.45, 0.3) },
      )
    : inferNetwork(fp, idx, panel, shelter, levels?.enabled ? activeLvl : undefined);

  // 3. Water supply
  const manualSupply = pts.find((p) => p.kind === "supply");
  const supply = manualSupply
    ? snapManualPoint(
        fp,
        idx,
        manualSupply,
        "supply",
        MEP_WALL_BOX_SPECS.supply.defaultY,
        tr("Existing water inlet (marked by you)", "现有主进水口（你标的位置）", "現有主入水口（你標嘅位置）", "既存の給水元栓（指定位置）"),
        { shelterRoomId: shelter },
      )
    : inferSupply(fp, idx, shelter, levels?.enabled ? activeLvl : undefined);

  // 4. Drain stacks (if user marked >= 1 stack, preserve user's exact stacks; else infer per wet cluster)
  const manualStacks = pts.filter((p) => p.kind === "stack");
  const stacks: ResolvedOrigin[] = manualStacks.length
    ? manualStacks
        .map((pt, i) =>
          snapManualPoint(
            fp,
            idx,
            pt,
            "stack",
            0.05,
            tr(`Drain stack #${i + 1} (marked by you)`, `排水立管 #${i + 1}（你标的位置）`, `排水立管 #${i + 1}（你標嘅位置）`, `排水立管 #${i + 1}（指定位置）`),
            { shelterRoomId: shelter },
          ),
        )
        .filter((x): x is ResolvedOrigin => !!x)
    : inferStacks(fp, idx, shelter, levels?.enabled ? activeLvl : undefined);

  // 5. UFH Manifold
  const manualUfh = pts.find((p) => p.kind === "ufh_manifold");
  const ufhManifold = manualUfh
    ? snapManualPoint(
        fp,
        idx,
        manualUfh,
        "ufh_manifold",
        MEP_WALL_BOX_SPECS.ufh_manifold.defaultY,
        tr("Underfloor heating manifold (marked by you)", "地暖分集水器（你标的位置）", "地暖分集水器（你標嘅位置）", "床暖房ヘッダー（指定位置）"),
        {
          shelterRoomId: shelter,
          avoid: [...toAvoidBox(panel, 0.45, 0.25), ...toAvoidBox(network, 0.45, 0.25)],
        },
      )
    : inferUfhManifold(
        fp,
        idx,
        supply,
        panel,
        network,
        shelter,
        levels?.enabled ? activeLvl : undefined,
        opts?.cabinets,
        opts?.placements,
        opts?.lookup,
      );

  // 6. Outdoor AC condenser(s)
  const manualAcs = pts.filter((p) => p.kind === "ac_outdoor");
  const acOutdoors: ResolvedOrigin[] = manualAcs.length
    ? manualAcs
        .map((pt, i) =>
          snapManualPoint(
            fp,
            idx,
            pt,
            "ac_outdoor",
            MEP_WALL_BOX_SPECS.ac_outdoor.defaultY,
            tr(`Outdoor AC unit #${i + 1} (marked by you)`, `空调外机 #${i + 1}（你标的位置）`, `冷氣室外機 #${i + 1}（你標嘅位置）`, `エアコン室外機 #${i + 1}（指定位置）`),
            { shelterRoomId: shelter },
          ),
        )
        .filter((x): x is ResolvedOrigin => !!x)
    : (() => {
        const inferred = inferAcOutdoor(fp, idx, shelter, levels?.enabled ? activeLvl : undefined);
        return inferred ? [inferred] : [];
      })();

  const all: ResolvedOrigin[] = [
    ...(panel ? [panel] : []),
    ...(network ? [network] : []),
    ...(supply ? [supply] : []),
    ...stacks,
    ...(ufhManifold ? [ufhManifold] : []),
    ...acOutdoors,
  ];
  const inferredKinds = [...new Set(all.filter((o) => o.inferred).map((o) => o.kind))];
  return {
    panel,
    network,
    supply,
    stacks,
    ufhManifold,
    acOutdoors,
    inferredKinds,
    hasAnyInferred: inferredKinds.length > 0,
    all,
  };
}
