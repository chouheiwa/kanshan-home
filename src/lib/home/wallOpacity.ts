// Wall material transparency flags: opaque walls must NOT stay in the transparent render list,
// otherwise three.js depth-sorts them against ceilings/feature walls and pops during orbit.

/** Opacity at/above this threshold is fully opaque → transparent=false + depthWrite=true. */
export const WALL_OPAQUE_OPACITY = 0.995;

export type WallMaterialFlags = {
  transparent: boolean;
  depthWrite: boolean;
};

/**
 * Walls render as truly opaque materials once opacity settles ≥ 0.995 (no transparent-list depth-sort pops);
 * below that they stay transparent with depthWrite while mostly opaque (next > 0.9) to limit see-through halo.
 */
export function resolveWallMaterialFlags(next: number): WallMaterialFlags {
  return {
    transparent: next < WALL_OPAQUE_OPACITY,
    depthWrite: next > 0.9,
  };
}
