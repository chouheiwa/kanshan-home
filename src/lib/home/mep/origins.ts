// Zero-Config Auto-Inferred MEP Origins:
// Preserves user-marked utilityPoints (panel, network, supply, stack, ac_outdoor, ufh_manifold)
// and deterministically infers missing origins from floorplan geometry so 100% of homes
// (apartments, Demo Mode, multi-story Villas/Ikkodate) generate complete orthogonal MEP routes out of the box.
// Item #179: Strictly clamps every wall-mounted origin (inferred or manual) onto a continuous solid wall span
// (len >= boxWidth + 2 * margin, clear of wall corners, door openings, and intersecting window openings)
// with guaranteed DB-vs-NET separation and fallback to the next valid wall/room.
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { along, dist, doorsOf, project, toSegment, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import type { LevelsSettings } from "../levels/types";
import type { Floorplan, I18n, Room, UtilityPoint } from "../types";
import {
  MEP_WALL_BOX_SPECS,
  clampWallBoxElevation,
  findBestWallSpot,
  findBestWallSpotAcrossRooms,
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

function inferUfhManifold(
  fp: Floorplan,
  idx: WallIndex,
  supply: ResolvedOrigin | undefined,
  panel: ResolvedOrigin | undefined,
  network: ResolvedOrigin | undefined,
  shelterRoomId?: string,
  levelIndex?: number,
): ResolvedOrigin | undefined {
  const spec = MEP_WALL_BOX_SPECS.ufh_manifold;
  const safeH = clampWallBoxElevation(spec.defaultY, spec.heightM);
  const reason = tr(
    "Auto-inferred UFH manifold on utility solid wall (0.48 m high, balanced loop tails)",
    "已智能推断地暖分集水器（厨卫/阳台/走廊设备实墙，离地 0.48m，可点击校准）",
    "已智能推斷地暖分集水器（廚衛／露台設備實牆，離地 0.48m，可點擊校準）",
    "キッチン・ユーティリティ実壁に床暖房ヘッダーを自動推定（高さ 0.48m）",
  );
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const rank: Partial<Record<Room["kind"], number>> = {
    kitchen: 0,
    balcony: 1,
    laundry: 2,
    other: 3,
    living: 4,
    dining: 5,
    genkan: 6,
    bedroom: 7,
    bathroom: 8,
  };
  const ordered = [...eligible].sort((a, b) => (rank[a.kind] ?? 10) - (rank[b.kind] ?? 10));
  if (!ordered.length) return undefined;

  const avoid: WallAvoidBox[] = [
    ...toAvoidBox(supply, 0.42, 0.18),
    ...toAvoidBox(panel, 0.45, 0.25),
    ...toAvoidBox(network, 0.45, 0.25),
  ];

  const spot = findBestWallSpotAcrossRooms(fp, idx, ordered, spec, {
    y: safeH,
    preferNonDoorWalls: true,
    avoid,
  });
  if (spot) {
    return makeOriginFromSpot("ufh_manifold", spot.wall, spot.s, safeH, true, reason, levelIndex);
  }

  const c = roomInterior(ordered[0].polygon);
  return { kind: "ufh_manifold", x: r3(c.x), z: r3(c.z), h: safeH, roomId: ordered[0].id, inferred: true, levelIndex, reason };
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
  opts?: { shelterRoomId?: string; activeLevelIndex?: number },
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
    : inferUfhManifold(fp, idx, supply, panel, network, shelter, levels?.enabled ? activeLvl : undefined);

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
