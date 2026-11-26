// Zero-Config Auto-Inferred MEP Origins:
// Preserves user-marked utilityPoints (panel, network, supply, stack, ac_outdoor, ufh_manifold)
// and deterministically infers missing origins from floorplan geometry so 100% of homes
// (apartments, Demo Mode, multi-story Villas/Ikkodate) generate complete orthogonal MEP routes out of the box.
import { roomInterior } from "../geometry";
import { pointInPolygon } from "../layout";
import { tr } from "../electric/labels";
import { along, dist, doorsOf, project, toSegment, wallIndex, type Wall, type WallIndex } from "../electric/walls";
import type { LevelsSettings } from "../levels/types";
import type { Floorplan, I18n, Pt, Room, UtilityPoint } from "../types";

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

function snapManualPoint(
  fp: Floorplan,
  idx: WallIndex,
  pt: UtilityPoint,
  kind: MepOriginKind,
  h: number,
  reason: I18n,
): ResolvedOrigin | undefined {
  let room = fp.rooms.find((r) => pointInPolygon(pt, r.polygon));
  let wall = room && [...(idx.byRoom.get(room.id) ?? [])].sort((a, b) => toSegment(a, pt) - toSegment(b, pt))[0];
  if ((!room || !wall) && kind === "ac_outdoor") {
    const allWalls = [...idx.byRoom.values()].flat().sort((a, b) => toSegment(a, pt) - toSegment(b, pt));
    wall = allWalls[0];
    room = wall ? fp.rooms.find((r) => r.id === wall!.roomId) : undefined;
  }
  if (!room) return undefined;
  if (!wall) {
    return {
      kind,
      x: r3(pt.x),
      z: r3(pt.z),
      h,
      roomId: room.id,
      inferred: false,
      levelIndex: pt.levelIndex,
      reason,
    };
  }
  const s = Math.max(0.15, Math.min(wall.len - 0.15, project(wall, pt).s));
  const at = along(wall, s);
  return {
    kind,
    x: r3(at.x),
    z: r3(at.z),
    h,
    roomId: room.id,
    wallIndex: wall.index,
    s: r3(s),
    inferred: false,
    levelIndex: pt.levelIndex,
    reason,
  };
}

function makeWallOrigin(
  kind: MepOriginKind,
  wall: Wall,
  s: number,
  h: number,
  reason: I18n,
  levelIndex?: number,
): ResolvedOrigin {
  const clamped = Math.max(0.18, Math.min(Math.max(0.18, wall.len - 0.18), s));
  const at = along(wall, clamped);
  return {
    kind,
    x: r3(at.x),
    z: r3(at.z),
    h,
    roomId: wall.roomId,
    wallIndex: wall.index,
    s: r3(clamped),
    inferred: true,
    levelIndex,
    reason,
  };
}

function freeWallSpot(
  fp: Floorplan,
  idx: WallIndex,
  room: Room,
  wall: Wall,
  preferredS: number,
  avoidPts: { x: number; z: number; minGap: number }[] = [],
): number | null {
  const doors = doorsOf(fp, idx, room.id).filter((d) => d.wall === wall);
  const lo = Math.min(0.22, wall.len * 0.25);
  const hi = Math.max(lo, wall.len - lo);
  const candidates: number[] = [preferredS];
  for (let delta = 0.25; delta <= wall.len; delta += 0.25) {
    if (preferredS + delta <= hi) candidates.push(preferredS + delta);
    if (preferredS - delta >= lo) candidates.push(preferredS - delta);
  }
  for (const s of candidates) {
    const c = Math.max(lo, Math.min(hi, s));
    if (doors.some((d) => Math.abs(d.s - c) < 0.52)) continue;
    const pt = along(wall, c);
    if (avoidPts.some((a) => dist(pt, a) < a.minGap)) continue;
    return c;
  }
  return null;
}

function pickEntranceRoomAndDoor(fp: Floorplan, idx: WallIndex, shelterRoomId?: string): { room: Room; doorWall?: Wall; doorS?: number } | null {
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
  };
  const ranked = [...eligible].sort((a, b) => (kindRank[a.kind] ?? 10) - (kindRank[b.kind] ?? 10));

  for (const r of ranked) {
    const extDoor = doorsOf(fp, idx, r.id).find((d) => !d.other);
    if (extDoor) return { room: r, doorWall: extDoor.wall, doorS: extDoor.s };
  }
  // Fallback to first door in highest-ranked entrance/living room
  for (const r of ranked) {
    const d = doorsOf(fp, idx, r.id)[0];
    if (d) return { room: r, doorWall: d.wall, doorS: d.s };
  }
  return { room: ranked[0] };
}

function inferPanel(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
  const entry = pickEntranceRoomAndDoor(fp, idx, shelterRoomId);
  if (!entry) return undefined;
  const { room, doorWall, doorS } = entry;
  const walls = idx.byRoom.get(room.id) ?? [];
  if (!walls.length) {
    const c = roomInterior(room.polygon);
    return {
      kind: "panel",
      x: r3(c.x),
      z: r3(c.z),
      h: 1.6,
      roomId: room.id,
      inferred: true,
      levelIndex,
      reason: tr(
        "Auto-inferred DB panel near entrance (drag/click to calibrate)",
        "已智能推断强电箱位置（入户区，可点击校准）",
        "已智能推斷強電箱位置（入戶區，可點擊校準）",
        "玄関付近に分電盤を自動推定（クリックで位置調整可）",
      ),
    };
  }

  const reason = tr(
    "Auto-inferred DB electrical panel on entrance wall (1.6 m high, click to calibrate)",
    "已智能推断强电箱（入户门侧墙面，离地 1.6m，可点击校准）",
    "已智能推斷強電箱（入戶門側牆面，離地 1.6m，可點擊校準）",
    "玄関側壁面に分電盤を自動推定（高さ 1.6m・位置調整可）",
  );

  // Try same wall beside main entry door (>= 0.55m away from door center)
  if (doorWall && doorS !== undefined) {
    const pref = doorS + 0.65 <= doorWall.len - 0.25 ? doorS + 0.65 : doorS - 0.65;
    const spot = freeWallSpot(fp, idx, room, doorWall, pref);
    if (spot !== null) return makeWallOrigin("panel", doorWall, spot, 1.6, reason, levelIndex);
  }

  // Otherwise pick wall in entrance room closest to door (or longest wall)
  const sorted = [...walls].sort((a, b) => {
    if (doorWall && doorS !== undefined) {
      const doorPt = along(doorWall, doorS);
      return dist(along(a, a.len / 2), doorPt) - dist(along(b, b.len / 2), doorPt);
    }
    return b.len - a.len;
  });
  for (const w of sorted) {
    const spot = freeWallSpot(fp, idx, room, w, Math.min(0.55, w.len / 2));
    if (spot !== null) return makeWallOrigin("panel", w, spot, 1.6, reason, levelIndex);
  }
  return makeWallOrigin("panel", sorted[0], sorted[0].len / 2, 1.6, reason, levelIndex);
}

function inferNetwork(
  fp: Floorplan,
  idx: WallIndex,
  panel: ResolvedOrigin | undefined,
  shelterRoomId?: string,
  levelIndex?: number,
): ResolvedOrigin | undefined {
  const reason = tr(
    "Auto-inferred weak-current NET box (≥ 350 mm from DB panel, 0.5 m high)",
    "已智能推断弱电箱（与强电箱间距 ≥ 350mm，离地 0.5m，可点击校准）",
    "已智能推斷弱電箱（與強電箱間距 ≥ 350mm，離地 0.5m，可點擊校準）",
    "分電盤から 350mm 以上離して弱電ボックスを自動推定（高さ 0.5m）",
  );
  const avoid = panel ? [{ x: panel.x, z: panel.z, minGap: 0.36 }] : [];
  const preferredRooms = [
    ...(panel ? fp.rooms.filter((r) => r.id === panel.roomId) : []),
    ...fp.rooms.filter((r) => r.id !== shelterRoomId && r.id !== panel?.roomId && (r.kind === "living" || r.kind === "genkan" || r.kind === "other")),
    ...fp.rooms.filter((r) => r.id !== shelterRoomId && r.id !== panel?.roomId && r.kind !== "bathroom" && r.kind !== "void"),
  ];

  for (const room of preferredRooms) {
    const walls = idx.byRoom.get(room.id) ?? [];
    if (!walls.length) continue;
    // Try same wall as panel first, shifted >= 0.55m away
    if (panel && room.id === panel.roomId && panel.wallIndex !== undefined && panel.s !== undefined) {
      const pw = walls.find((w) => w.index === panel.wallIndex);
      if (pw) {
        const cand = panel.s + 0.6 <= pw.len - 0.22 ? panel.s + 0.6 : panel.s - 0.6;
        const spot = freeWallSpot(fp, idx, room, pw, cand, avoid);
        if (spot !== null) return makeWallOrigin("network", pw, spot, 0.5, reason, levelIndex);
      }
    }
    // Try other walls in room sorted by proximity to panel
    const sorted = [...walls].sort((a, b) => {
      if (panel) return dist(along(a, a.len / 2), panel) - dist(along(b, b.len / 2), panel);
      return b.len - a.len;
    });
    for (const w of sorted) {
      const spot = freeWallSpot(fp, idx, room, w, w.len * 0.5, avoid);
      if (spot !== null) return makeWallOrigin("network", w, spot, 0.5, reason, levelIndex);
    }
  }
  const fallbackRoom = fp.rooms.find((r) => r.id !== shelterRoomId);
  if (!fallbackRoom) return undefined;
  const c = roomInterior(fallbackRoom.polygon);
  const dx = panel && dist(c, panel) < 0.36 ? 0.45 : 0;
  return { kind: "network", x: r3(c.x + dx), z: r3(c.z), h: 0.5, roomId: fallbackRoom.id, inferred: true, levelIndex, reason };
}

function inferSupply(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
  const reason = tr(
    "Auto-inferred main water shutoff valve in kitchen/wet corner (0.5 m high)",
    "已智能推断总给水阀（厨房/湿区主水墙角，离地 0.5m，可点击校准）",
    "已智能推斷總給水閥（廚房／濕區主水牆角，離地 0.5m，可點擊校準）",
    "キッチン・水回り角部に給水元栓を自動推定（高さ 0.5m）",
  );
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const room =
    eligible.find((r) => r.kind === "kitchen") ??
    eligible.find((r) => r.kind === "bathroom") ??
    eligible.find((r) => r.kind === "laundry") ??
    eligible.find((r) => r.kind === "balcony") ??
    eligible[0];
  if (!room) return undefined;
  const walls = idx.byRoom.get(room.id) ?? [];
  const doorWalls = new Set(doorsOf(fp, idx, room.id).map((d) => d.wall));
  const best = [...walls].sort((a, b) => (doorWalls.has(a) ? 1 : 0) - (doorWalls.has(b) ? 1 : 0) || b.len - a.len)[0];
  if (!best) {
    const c = roomInterior(room.polygon);
    return { kind: "supply", x: r3(c.x), z: r3(c.z), h: 0.5, roomId: room.id, inferred: true, levelIndex, reason };
  }
  const spot = freeWallSpot(fp, idx, room, best, Math.min(0.38, best.len * 0.28)) ?? Math.min(0.35, best.len / 2);
  return makeWallOrigin("supply", best, spot, 0.5, reason, levelIndex);
}

function inferStacks(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin[] {
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const wetRooms = eligible.filter((r) => r.kind === "bathroom" || r.kind === "kitchen" || r.kind === "laundry");
  const targets = wetRooms.length ? wetRooms : eligible.slice(0, 1);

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
    // Prefer non-door wall; in bathrooms place near toilet/far corner; in kitchens near wet counter corner
    const sorted = [...walls].sort((a, b) => {
      const da = doorWalls.has(a) ? 1 : 0;
      const db = doorWalls.has(b) ? 1 : 0;
      if (da !== db) return da - db;
      if (doorAt) {
        return dist(along(b, b.len / 2), doorAt) - dist(along(a, a.len / 2), doorAt);
      }
      return b.len - a.len;
    });
    const w = sorted[0];
    const pref = Math.min(0.28, w.len * 0.25);
    const spot = freeWallSpot(fp, idx, room, w, pref) ?? pref;
    out.push(makeWallOrigin("stack", w, spot, 0.05, reason, levelIndex));
  }
  return out;
}

function inferUfhManifold(
  fp: Floorplan,
  idx: WallIndex,
  supply: ResolvedOrigin | undefined,
  shelterRoomId?: string,
  levelIndex?: number,
): ResolvedOrigin | undefined {
  const reason = tr(
    "Auto-inferred UFH manifold on utility wall (0.45 m high, balanced loop tails)",
    "已智能推断地暖分集水器（厨卫/阳台/走廊设备墙，离地 0.45m，可点击校准）",
    "已智能推斷地暖分集水器（廚衛／露台設備牆，離地 0.45m，可點擊校準）",
    "キッチン・ユーティリティ壁に床暖房ヘッダーを自動推定（高さ 0.45m）",
  );
  const eligible = fp.rooms.filter((r) => r.id !== shelterRoomId && r.kind !== "void" && r.kind !== "courtyard");
  const room =
    eligible.find((r) => r.kind === "kitchen") ??
    eligible.find((r) => r.kind === "balcony") ??
    eligible.find((r) => r.kind === "laundry") ??
    eligible.find((r) => r.kind === "other") ??
    eligible.find((r) => r.kind === "living") ??
    eligible[0];
  if (!room) return undefined;
  const avoid = supply ? [{ x: supply.x, z: supply.z, minGap: 0.35 }] : [];
  const walls = idx.byRoom.get(room.id) ?? [];
  const doorWalls = new Set(doorsOf(fp, idx, room.id).map((d) => d.wall));
  const sorted = [...walls].sort((a, b) => (doorWalls.has(a) ? 1 : 0) - (doorWalls.has(b) ? 1 : 0) || b.len - a.len);
  for (const w of sorted) {
    const spot = freeWallSpot(fp, idx, room, w, w.len * 0.65, avoid);
    if (spot !== null) return makeWallOrigin("ufh_manifold", w, spot, 0.45, reason, levelIndex);
  }
  if (sorted[0]) return makeWallOrigin("ufh_manifold", sorted[0], sorted[0].len * 0.5, 0.45, reason, levelIndex);
  const c = roomInterior(room.polygon);
  return { kind: "ufh_manifold", x: r3(c.x), z: r3(c.z), h: 0.45, roomId: room.id, inferred: true, levelIndex, reason };
}

function inferAcOutdoor(fp: Floorplan, idx: WallIndex, shelterRoomId?: string, levelIndex?: number): ResolvedOrigin | undefined {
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
  for (const room of ranked) {
    const walls = (idx.byRoom.get(room.id) ?? []).filter((w) => w.exterior > 0.5).sort((a, b) => b.len - a.len);
    if (walls.length) {
      return makeWallOrigin("ac_outdoor", walls[0], walls[0].len * 0.5, 2.2, reason, levelIndex);
    }
  }
  const fallback = ranked[0];
  const fallbackWall = fallback ? (idx.byRoom.get(fallback.id) ?? [])[0] : undefined;
  if (fallbackWall) return makeWallOrigin("ac_outdoor", fallbackWall, fallbackWall.len * 0.5, 2.2, reason, levelIndex);
  return undefined;
}

/**
 * Deterministically resolve all MEP origins (DB panel, NET box, water supply, drain stacks,
 * UFH manifold, outdoor AC unit). Preserves user-marked `utilityPoints` and infers any missing
 * origins from floorplan geometry (marking `inferred: true`).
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
        1.6,
        tr("Existing electrical panel (marked by you)", "现有配电箱（你标的位置）", "現有配電箱（你標嘅位置）", "既存の分電盤（指定位置）"),
      )
    : inferPanel(fp, idx, shelter, levels?.enabled ? activeLvl : undefined);

  // 2. Network box (NET)
  const manualNet = pts.find((p) => p.kind === "network");
  const network = manualNet
    ? snapManualPoint(
        fp,
        idx,
        manualNet,
        "network",
        0.5,
        tr("Existing fibre / weak-current box (marked by you)", "现有光纤 / 弱电箱（你标的位置）", "現有光纖 / 弱電箱（你標嘅位置）", "既存の光回線・弱電ボックス（指定位置）"),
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
        0.5,
        tr("Existing water inlet (marked by you)", "现有主进水口（你标的位置）", "現有主入水口（你標嘅位置）", "既存の給水元栓（指定位置）"),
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
        0.45,
        tr("Underfloor heating manifold (marked by you)", "地暖分集水器（你标的位置）", "地暖分集水器（你標嘅位置）", "床暖房ヘッダー（指定位置）"),
      )
    : inferUfhManifold(fp, idx, supply, shelter, levels?.enabled ? activeLvl : undefined);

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
            2.2,
            tr(`Outdoor AC unit #${i + 1} (marked by you)`, `空调外机 #${i + 1}（你标的位置）`, `冷氣室外機 #${i + 1}（你標嘅位置）`, `エアコン室外機 #${i + 1}（指定位置）`),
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
