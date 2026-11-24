// Stage 5: Ceiling & Feature Wall Builder orchestrator & clean exports.
import type { ElectricalPlan } from "../electric/plan";
import { WALL_H } from "../geometry";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Placement } from "../types";
import { wallIndex } from "../walls";
import { buildCeilingWallBom } from "./bom";
import { computeAllCeilings } from "./ceiling";
import { computeFeatureWall } from "./featureWall";
import { defaultCeilingWallSettings } from "./presets";
import type { CeilingWallPlan, CeilingWallSettings, FeatureWallGeometry } from "./types";

export function ceilingWallPlan(opts: {
  fp: Floorplan;
  settings?: CeilingWallSettings | null;
  market?: string;
  ceilingH?: number;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  elecPlan?: ElectricalPlan | null;
  plumbPlan?: PlumbingPlan | null;
}): CeilingWallPlan {
  const { fp, market = "SG", placements, lookup, elecPlan, plumbPlan } = opts;
  const fallbackH = opts.ceilingH ?? elecPlan?.settings.ceilingH ?? WALL_H;
  const settings: CeilingWallSettings = opts.settings
    ? opts.settings
    : defaultCeilingWallSettings(fp, fallbackH);

  const wIdx = wallIndex(fp);
  const { slabHeightM, rooms } = computeAllCeilings({
    fp,
    settings,
    ceilingH: fallbackH,
    wIdx,
  });

  const roomClearH = new Map(rooms.map((r) => [r.roomId, r.clearHeight.mainClearHeightM]));
  const featureWalls: FeatureWallGeometry[] = [];
  for (const fwCfg of settings.featureWalls) {
    const usableH = roomClearH.get(fwCfg.roomId) ?? slabHeightM;
    const geom = computeFeatureWall({
      fp,
      config: fwCfg,
      usableHeightM: usableH,
      placements,
      lookup,
      elecPlan,
      plumbPlan,
      wIdx,
    });
    if (geom) featureWalls.push(geom);
  }

  const clearHeightWarnings = rooms
    .filter((r) => r.clearHeight.status !== "ok")
    .map((r) => ({ roomId: r.roomId, clearHeight: r.clearHeight }));

  const bom = buildCeilingWallBom({ rooms, featureWalls, market });

  return {
    settings,
    slabHeightM,
    rooms,
    featureWalls,
    clearHeightWarnings,
    bom,
  };
}

export * from "./types";
export * from "./presets";
export * from "./ceiling";
export * from "./featureWall";
export * from "./bom";
// Note: agentTools.ts imports server-only floorplan.ts (node:fs); import from "./agentTools" on the server.
