// Shared wall geometry and unfolded wall-elevation primitives reused by electric/, plumbing/, and tiling/.
export {
  along,
  dist,
  doorsOf,
  neighbourAt,
  project,
  toSegment,
  wallAt,
  wallIndex,
  type DoorOnWall,
  type SharedSpan,
  type Wall,
  type WallIndex,
} from "./electric/walls";

export {
  wallElevation,
  type WallElevation,
  type WallFurniture,
  type WallOpening,
} from "./electric/elevation";
