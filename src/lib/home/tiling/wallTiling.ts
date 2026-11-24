// Wet-zone & feature-wall unfolded wall-face tiling + automatic MEP socket/pipe drill-hole (水钻打孔) count
// by overlaying wall tiles onto the shared wallElevation() primitive.
import { DEVICE_LABEL } from "../electric/labels";
import type { ElectricalPlan } from "../electric/plan";
import { windowFor } from "../geometry";
import { PLUMB_KIND_LABEL, type PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Placement } from "../types";
import { doorsOf, project, toSegment, wallElevation, wallIndex, type WallIndex } from "../walls";
import { rectMinusHoles, type Rect2D } from "./geometry";
import type { TilingSettings, WallDrillHole, WallFaceTiling, WallTileRect, WallTilingFaceResult } from "./types";

const DEFAULT_CEILING_H = 2.6;
const EPS = 1e-5;

function intersectRect(a: Rect2D, b: Rect2D): Rect2D | null {
  const x0 = Math.max(a.x0, b.x0);
  const y0 = Math.max(a.y0, b.y0);
  const x1 = Math.min(a.x1, b.x1);
  const y1 = Math.min(a.y1, b.y1);
  if (x1 - x0 <= EPS || y1 - y0 <= EPS) return null;
  return { x0, y0, x1, y1 };
}

function layoutWallFace(
  lenM: number,
  bottomM: number,
  topM: number,
  openings: { kind: "door" | "window"; s0: number; s1: number; bottom: number; top: number }[],
  spec: WallFaceTiling,
): { tiles: WallTileRect[]; fullCount: number; cutCount: number; grossAreaM2: number; openingAreaM2: number; netAreaM2: number } {
  const tileW = spec.tileW / 1000;
  const tileH = spec.tileH / 1000;
  const grout = Math.max(0, spec.groutMm) / 1000;
  const stepX = tileW + grout;
  const stepY = tileH + grout;
  const fullArea = tileW * tileH;

  const holes: Rect2D[] = openings.map((o) => ({ x0: o.s0, y0: o.bottom, x1: o.s1, y1: o.top }));
  const solidRects = rectMinusHoles(lenM, bottomM, topM, holes);

  const grossAreaM2 = Math.max(0, lenM * (topM - bottomM));
  const netAreaM2 = solidRects.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);
  const openingAreaM2 = Math.max(0, grossAreaM2 - netAreaM2);

  const tiles: WallTileRect[] = [];
  let fullCount = 0;
  let cutCount = 0;

  const rowEnd = Math.ceil((topM - bottomM) / stepY) + 1;
  const colEnd = Math.ceil(lenM / stepX) + 1;

  for (let row = 0; row <= rowEnd; row++) {
    const xStagger = spec.pattern === "brick" && row % 2 === 1 ? -stepX / 2 : 0;
    const baseY0 = bottomM + row * stepY;
    if (baseY0 >= topM - EPS) break;

    for (let col = -1; col <= colEnd; col++) {
      const yStagger = spec.pattern === "vbrick" && ((col % 2) + 2) % 2 === 1 ? -stepY / 2 : 0;
      const x0 = col * stepX + xStagger;
      const y0 = baseY0 + yStagger;
      const x1 = x0 + tileW;
      const y1 = y0 + tileH;
      if (x1 <= EPS || x0 >= lenM - EPS || y1 <= bottomM + EPS || y0 >= topM - EPS) continue;

      const tileRect: Rect2D = { x0, y0, x1, y1 };
      let coveredArea = 0;
      const pieces: Rect2D[] = [];
      for (const sr of solidRects) {
        const inter = intersectRect(tileRect, sr);
        if (inter) {
          const area = (inter.x1 - inter.x0) * (inter.y1 - inter.y0);
          if (area > 0.0005) {
            coveredArea += area;
            pieces.push(inter);
          }
        }
      }
      if (!pieces.length) continue;

      const kind: "full" | "cut" = coveredArea >= fullArea * 0.985 ? "full" : "cut";
      if (kind === "full") fullCount++;
      else cutCount++;

      // Emit each solid fragment for clean 2D wall elevation rendering (counted once above)
      for (let pi = 0; pi < pieces.length; pi++) {
        const p = pieces[pi];
        tiles.push({
          x0: Math.round(p.x0 * 1000) / 1000,
          y0: Math.round(p.y0 * 1000) / 1000,
          x1: Math.round(p.x1 * 1000) / 1000,
          y1: Math.round(p.y1 * 1000) / 1000,
          kind,
          ...(pi > 0 ? { dedupFragment: true } : {}),
        });
      }
    }
  }

  return {
    tiles,
    fullCount,
    cutCount,
    grossAreaM2: Math.round(grossAreaM2 * 1000) / 1000,
    openingAreaM2: Math.round(openingAreaM2 * 1000) / 1000,
    netAreaM2: Math.round(netAreaM2 * 1000) / 1000,
  };
}

export function computeWallTiling(opts: {
  fp: Floorplan;
  settings: TilingSettings;
  wallSpecCodes: Map<string, string>;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  elecPlan?: ElectricalPlan | null;
  plumbPlan?: PlumbingPlan | null;
  ceilingH?: number;
  wIdx?: WallIndex;
}): WallTilingFaceResult[] {
  const { fp, settings, wallSpecCodes, placements = [], lookup, elecPlan, plumbPlan } = opts;
  const wIdx = opts.wIdx ?? wallIndex(fp);
  const ceilingH = opts.ceilingH ?? elecPlan?.settings.ceilingH ?? DEFAULT_CEILING_H;
  const results: WallTilingFaceResult[] = [];

  for (const room of fp.rooms) {
    const spec = settings.walls?.[room.id];
    if (!spec || !spec.enabled) continue;
    const walls = wIdx.byRoom.get(room.id) ?? [];
    const specCode = wallSpecCodes.get(room.id) ?? "WT1";
    const bottomM = Math.max(0, spec.bottomM ?? 0);
    const topM = Math.min(ceilingH, spec.topM ?? ceilingH);
    if (topM <= bottomM + 0.05) continue;

    for (const wall of walls) {
      let openings: { kind: "door" | "window"; s0: number; s1: number; bottom: number; top: number }[] = [];
      const drillHoles: WallDrillHole[] = [];

      if (elecPlan) {
        const elev = wallElevation({
          fp,
          placements,
          lookup: lookup ?? (() => undefined),
          elecPlan,
          plumbPlan: plumbPlan ?? undefined,
          roomId: room.id,
          wallIdx: wall.index,
        });
        if (elev) {
          openings = elev.openings;
          const inOpening = (s: number, h: number) =>
            openings.some((o) => s >= o.s0 + 0.01 && s <= o.s1 - 0.01 && h >= o.bottom + 0.01 && h <= o.top - 0.01);

          for (const ep of elev.electric) {
            const s = ep.s ?? 0;
            if (ep.h >= bottomM + 0.02 && ep.h <= topM - 0.02 && !inOpening(s, ep.h)) {
              drillHoles.push({
                kind: "electric",
                id: ep.id,
                label: DEVICE_LABEL[ep.device],
                s: Math.round(s * 100) / 100,
                h: Math.round(ep.h * 100) / 100,
              });
            }
          }
          for (const pf of elev.plumbing) {
            const s = pf.s ?? 0;
            if (pf.h >= bottomM + 0.02 && pf.h <= topM - 0.02 && !inOpening(s, pf.h)) {
              drillHoles.push({
                kind: "plumbing",
                id: pf.id,
                label: PLUMB_KIND_LABEL[pf.kind],
                s: Math.round(s * 100) / 100,
                h: Math.round(pf.h * 100) / 100,
              });
            }
          }
        }
      } else {
        // Pure geometry fallback when elecPlan is not supplied
        for (const d of doorsOf(fp, wIdx, room.id)) {
          if (d.wall !== wall) continue;
          openings.push({ kind: "door", s0: Math.max(0, d.s - 0.45), s1: Math.min(wall.len, d.s + 0.45), bottom: 0, top: 2.1 });
        }
        const win = windowFor(room, fp);
        if (win && toSegment(wall, win.a) < 0.08 && toSegment(wall, win.b) < 0.08) {
          const [s0, s1] = [project(wall, win.a).s, project(wall, win.b).s].sort((a, b) => a - b);
          openings.push({ kind: "window", s0: Math.max(0, s0), s1: Math.min(wall.len, s1), bottom: win.sill, top: Math.min(ceilingH, win.sill + win.height) });
        }
      }

      const laid = layoutWallFace(wall.len, bottomM, topM, openings, spec);
      results.push({
        roomId: room.id,
        wallIndex: wall.index,
        lenM: Math.round(wall.len * 100) / 100,
        ceilingH,
        bottomM,
        topM,
        openings,
        ...laid,
        drillHoles,
        specCode,
        spec,
      });
    }
  }

  return results;
}
