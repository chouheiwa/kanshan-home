// 墙面展开图计算（纯计算）：把某间房的一面墙展开成 2D 平面（x = 沿墙距离 s，y = 离地高度 h），
// 叠加门窗洞、靠墙家具投影、强弱电点位与竖向穿管、冷热排水点位。
import { windowFor } from "../geometry";
import type { CatalogItem, Floorplan, I18n, Placement } from "../types";
import type { PlumbFixture } from "../plumbing/fixtures";
import type { PlumbingPlan } from "../plumbing/plan";
import type { ElecPoint } from "./fixtures";
import type { ElectricalPlan } from "./plan";
import { doorsOf, project, toSegment, wallAt, wallIndex } from "./walls";

export type WallOpening = { kind: "door" | "window"; s0: number; s1: number; bottom: number; top: number };
export type WallFurniture = { uid: string; name: I18n; s0: number; s1: number; h: number; color: string };

export type WallElevation = {
  roomId: string;
  wallIndex: number;
  len: number;
  ceilingH: number;
  exterior: boolean;
  openings: WallOpening[];
  furniture: WallFurniture[];
  electric: ElecPoint[];
  plumbing: PlumbFixture[];
};

export function wallElevation(opts: {
  fp: Floorplan;
  placements: Placement[];
  lookup: (id: string) => CatalogItem | undefined;
  elecPlan: ElectricalPlan;
  plumbPlan?: PlumbingPlan;
  roomId: string;
  wallIdx?: number;
}): WallElevation | null {
  const { fp, placements, lookup, elecPlan, plumbPlan, roomId } = opts;
  const idx = wallIndex(fp);
  const walls = idx.byRoom.get(roomId) ?? [];
  if (!walls.length) return null;
  const wall = opts.wallIdx !== undefined ? (wallAt(idx, roomId, opts.wallIdx) ?? walls[0]) : walls[0];
  const room = fp.rooms.find((r) => r.id === roomId);
  const H = elecPlan.settings.ceilingH;

  const openings: WallOpening[] = [];
  for (const d of doorsOf(fp, idx, roomId)) {
    if (d.wall !== wall) continue;
    openings.push({ kind: "door", s0: Math.max(0, d.s - 0.45), s1: Math.min(wall.len, d.s + 0.45), bottom: 0, top: 2.1 });
  }
  if (room) {
    const win = windowFor(room, fp);
    if (win && toSegment(wall, win.a) < 0.08 && toSegment(wall, win.b) < 0.08) {
      const [s0, s1] = [project(wall, win.a).s, project(wall, win.b).s].sort((a, b) => a - b);
      openings.push({ kind: "window", s0: Math.max(0, s0), s1: Math.min(wall.len, s1), bottom: win.sill, top: Math.min(H, win.sill + win.height) });
    }
  }

  const furniture: WallFurniture[] = [];
  for (const p of placements) {
    if (p.roomId !== roomId) continue;
    const it = lookup(p.itemId);
    if (!it) continue;
    const rad = (p.rot * Math.PI) / 180;
    const back = { x: p.x - (Math.sin(rad) * it.d) / 2, z: p.z - (Math.cos(rad) * it.d) / 2 };
    if (toSegment(wall, back) > 0.3) continue;
    const centre = project(wall, p).s;
    const s0 = Math.max(0, centre - it.w / 2);
    const s1 = Math.min(wall.len, centre + it.w / 2);
    if (s1 - s0 < 0.05) continue;
    furniture.push({ uid: p.uid, name: it.name, s0, s1, h: Math.min(H, it.h), color: it.color });
  }

  const electric: ElecPoint[] = [
    ...(elecPlan.panel && elecPlan.panel.roomId === roomId && elecPlan.panel.wall === wall.index ? [elecPlan.panel] : []),
    ...(elecPlan.networkBox && elecPlan.networkBox.roomId === roomId && elecPlan.networkBox.wall === wall.index ? [elecPlan.networkBox] : []),
    ...elecPlan.points.filter((p) => p.mount === "wall" && p.roomId === roomId && p.wall === wall.index),
  ];

  const plumbing: PlumbFixture[] = plumbPlan
    ? [
        ...(plumbPlan.supply && plumbPlan.supply.roomId === roomId && plumbPlan.supply.wall === wall.index ? [plumbPlan.supply] : []),
        ...plumbPlan.stacks.filter((st) => st.roomId === roomId && st.wall === wall.index),
        ...plumbPlan.fixtures.filter((f) => f.mount === "wall" && f.roomId === roomId && f.wall === wall.index),
      ]
    : [];

  return {
    roomId,
    wallIndex: wall.index,
    len: Math.round(wall.len * 100) / 100,
    ceilingH: H,
    exterior: wall.exterior > 0.5,
    openings,
    furniture,
    electric,
    plumbing,
  };
}
