// Stage 2: Automatic Floorplan geometry extractor for indoor material calculators.
// Reads room polygons, perimeters, doors, and windows (aligned with wallElevation / windowFor)
// so homeowners never need to re-type room dimensions.
import { WALL_H, windowFor } from "../geometry";
import { doorsOf, project, toSegment, wallIndex } from "../electric/walls";
import type { Floorplan, Room } from "../types";
import type { FloorplanMetrics, RoomGeometryMetrics } from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;
const DOOR_W = 0.9;
const DOOR_H = 2.1;

export function polygonPerimeterM(poly: { x: number; z: number }[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return r2(sum);
}

/**
 * Compute detailed per-room and whole-home surface metrics directly from a Floorplan.
 * Deducts door openings (0.9m × 2.1m) and exterior window openings (via windowFor)
 * consistent with src/lib/home/electric/elevation.ts.
 */
export function extractFloorplanMetrics(
  fp: Floorplan,
  opts: { ceilingH?: number; roomIds?: string[]; showerWallH?: number } = {},
): FloorplanMetrics {
  const ceilingH = Math.max(2.1, Math.min(4.5, opts.ceilingH ?? WALL_H));
  const showerWallH = Math.max(1.2, Math.min(ceilingH, opts.showerWallH ?? 1.8));
  const idx = wallIndex(fp);
  const filter = opts.roomIds?.length ? new Set(opts.roomIds) : null;
  const targetRooms: Room[] = filter ? fp.rooms.filter((r) => filter.has(r.id)) : fp.rooms;

  const rooms: RoomGeometryMetrics[] = targetRooms.map((room) => {
    const walls = idx.byRoom.get(room.id) ?? [];
    const perimeterM = walls.length
      ? r2(walls.reduce((s, w) => s + w.len, 0))
      : polygonPerimeterM(room.polygon);
    const floorAreaM2 = r2(Math.max(0, room.area));
    const grossWallAreaM2 = r2(perimeterM * ceilingH);

    // Deduct doors & exterior window consistent with wallElevation()
    const roomDoors = doorsOf(fp, idx, room.id);
    const win = windowFor(room, fp);
    let openingAreaM2 = 0;
    let usableWallLengthM = 0;
    let hasWindow = false;

    for (const w of walls) {
      let doorWidthOnWall = 0;
      for (const d of roomDoors) {
        if (d.wall !== w) continue;
        const s0 = Math.max(0, d.s - DOOR_W / 2);
        const s1 = Math.min(w.len, d.s + DOOR_W / 2);
        const span = Math.max(0, s1 - s0);
        doorWidthOnWall += span;
        openingAreaM2 += span * Math.min(ceilingH, DOOR_H);
      }
      if (win && toSegment(w, win.a) < 0.08 && toSegment(w, win.b) < 0.08) {
        const [s0, s1] = [project(w, win.a).s, project(w, win.b).s].sort((a, b) => a - b);
        const span = Math.max(0, Math.min(w.len, s1) - Math.max(0, s0));
        const h = Math.max(0, Math.min(ceilingH, win.sill + win.height) - win.sill);
        openingAreaM2 += span * h;
        hasWindow = true;
      }
      usableWallLengthM += Math.max(0, w.len - doorWidthOnWall);
    }

    openingAreaM2 = r2(Math.min(grossWallAreaM2 * 0.65, openingAreaM2));
    const netWallAreaM2 = r2(Math.max(0, grossWallAreaM2 - openingAreaM2));
    const isWetZone = room.kind === "bathroom" || room.kind === "kitchen" || room.kind === "balcony";

    // Waterproofing:
    // - Bathroom: full floor + 1.8m shower/wet walls (approx 60% of perimeter @ showerWallH, remaining 40% @ 0.3m upturn)
    // - Kitchen & balcony: full floor + 0.3m wall upturn
    let waterproofFloorM2 = 0;
    let waterproofWallM2 = 0;
    if (room.kind === "bathroom") {
      waterproofFloorM2 = floorAreaM2;
      const wetPerim = Math.max(0, usableWallLengthM);
      waterproofWallM2 = r2(wetPerim * 0.65 * showerWallH + wetPerim * 0.35 * 0.3);
    } else if (room.kind === "kitchen" || room.kind === "balcony") {
      waterproofFloorM2 = floorAreaM2;
      waterproofWallM2 = r2(Math.max(0, usableWallLengthM) * 0.3);
    }

    return {
      roomId: room.id,
      roomName: room.name,
      kind: room.kind,
      floorAreaM2,
      perimeterM,
      ceilingH,
      grossWallAreaM2,
      openingAreaM2,
      netWallAreaM2,
      ceilingAreaM2: floorAreaM2,
      usableWallLengthM: r2(usableWallLengthM),
      doorCount: roomDoors.length,
      hasWindow,
      isWetZone,
      waterproofFloorM2: r2(waterproofFloorM2),
      waterproofWallM2: r2(waterproofWallM2),
      waterproofTotalM2: r2(waterproofFloorM2 + waterproofWallM2),
    };
  });

  return {
    ceilingH,
    rooms,
    totalFloorAreaM2: r2(rooms.reduce((s, r) => s + r.floorAreaM2, 0)),
    totalPerimeterM: r2(rooms.reduce((s, r) => s + r.perimeterM, 0)),
    totalGrossWallAreaM2: r2(rooms.reduce((s, r) => s + r.grossWallAreaM2, 0)),
    totalOpeningAreaM2: r2(rooms.reduce((s, r) => s + r.openingAreaM2, 0)),
    totalNetWallAreaM2: r2(rooms.reduce((s, r) => s + r.netWallAreaM2, 0)),
    totalCeilingAreaM2: r2(rooms.reduce((s, r) => s + r.ceilingAreaM2, 0)),
    totalWaterproofAreaM2: r2(rooms.reduce((s, r) => s + r.waterproofTotalM2, 0)),
    wetRoomCount: rooms.filter((r) => r.isWetZone).length,
    bathroomCount: rooms.filter((r) => r.kind === "bathroom").length,
    kitchenCount: rooms.filter((r) => r.kind === "kitchen").length,
  };
}
