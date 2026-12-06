// Stage 9 + Stage 11: Pure-TS Global Multi-Module Undo/Redo History Stack (max 40 snapshots).
// Captures full design state across placements, finishes, tiling, ceilingWall, cabinets, lighting, openings, levels, themeMeta, customAssets, and renovation.
import type { CabinetSettings } from "./cabinet/types";
import type { CeilingWallSettings } from "./ceilingWall/types";
import type { CustomAssetsState } from "./customAssets";
import type { LevelsSettings } from "./levels/types";
import type { LightingSettings } from "./lighting/types";
import type { OpeningsSettings } from "./openings/types";
import type { RenovationSettings } from "./renovation/types"; // Stage 11
import type { SurfaceFinishesState } from "./surfaceBrush"; // Item #168
import type { ThemeMetadata } from "./themes/types";
import type { TilingSettings } from "./tiling/types";
import type { Design, Finishes, Placement } from "./types";

export const DEFAULT_MAX_HISTORY = 40;

export type DesignSnapshot = {
  placements: Placement[];
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  tiling?: TilingSettings;
  ceilingWall?: CeilingWallSettings;
  cabinets?: CabinetSettings;
  lighting?: LightingSettings;
  openings?: OpeningsSettings;
  levels?: LevelsSettings;
  themeMeta?: ThemeMetadata;
  customAssets?: CustomAssetsState;
  renovation?: RenovationSettings;
};

export type HistoryState<T = DesignSnapshot> = {
  past: T[];
  present: T;
  future: T[];
  maxEntries: number;
};

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

/** Extract a clean multi-module undoable snapshot from a full Design document. */
export function snapshotFromDesign(design: Pick<
  Design,
  "placements" | "finishes" | "surfaceFinishes" | "tiling" | "ceilingWall" | "cabinets" | "lighting" | "openings" | "levels" | "themeMeta" | "customAssets" | "renovation"
>): DesignSnapshot {
  const snap: DesignSnapshot = {
    placements: cloneValue(design.placements ?? []),
  };
  if (design.finishes !== undefined) snap.finishes = cloneValue(design.finishes);
  if (design.surfaceFinishes !== undefined) snap.surfaceFinishes = cloneValue(design.surfaceFinishes);
  if (design.tiling !== undefined) snap.tiling = cloneValue(design.tiling);
  if (design.ceilingWall !== undefined) snap.ceilingWall = cloneValue(design.ceilingWall);
  if (design.cabinets !== undefined) snap.cabinets = cloneValue(design.cabinets);
  if (design.lighting !== undefined) snap.lighting = cloneValue(design.lighting);
  if (design.openings !== undefined) snap.openings = cloneValue(design.openings);
  if (design.levels !== undefined) snap.levels = cloneValue(design.levels);
  if (design.themeMeta !== undefined) snap.themeMeta = cloneValue(design.themeMeta);
  if (design.customAssets !== undefined) snap.customAssets = cloneValue(design.customAssets);
  if (design.renovation !== undefined) snap.renovation = cloneValue(design.renovation);
  return snap;
}

/** Deterministic equality key across all tracked design modules. */
export function snapshotKey(snap: DesignSnapshot): string {
  return JSON.stringify([
    snap.placements ?? [],
    snap.finishes ?? null,
    snap.surfaceFinishes ?? null,
    snap.tiling ?? null,
    snap.ceilingWall ?? null,
    snap.cabinets ?? null,
    snap.lighting ?? null,
    snap.openings ?? null,
    snap.levels ?? null,
    snap.themeMeta ?? null,
    snap.customAssets ?? null,
    snap.renovation ?? null,
  ]);
}

function defaultEquals<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Initialize a bounded undo/redo history stack with an initial snapshot. */
export function createHistory<T>(initial: T, maxEntries = DEFAULT_MAX_HISTORY): HistoryState<T> {
  const bounded = Math.max(1, Math.floor(maxEntries));
  return {
    past: [],
    present: cloneValue(initial),
    future: [],
    maxEntries: bounded,
  };
}

/**
 * Push a new snapshot onto the history stack:
 * - No-op if `next` equals `state.present`
 * - Moves old `present` into `past`, bounded to `maxEntries` (FIFO drop oldest)
 * - Clears `future` (new timeline branch after undo)
 */
export function pushSnapshot<T>(
  state: HistoryState<T>,
  next: T,
  isEqual: (a: T, b: T) => boolean = defaultEquals,
): HistoryState<T> {
  if (isEqual(state.present, next)) return state;
  const nextPast = [...state.past, state.present];
  const overflow = nextPast.length - state.maxEntries;
  const trimmedPast = overflow > 0 ? nextPast.slice(overflow) : nextPast;
  return {
    past: trimmedPast,
    present: cloneValue(next),
    future: [],
    maxEntries: state.maxEntries,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}

/** Step backward one snapshot (returns unchanged state when past is empty). */
export function undo<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canUndo(state)) return state;
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  const nextFuture = [state.present, ...state.future].slice(0, state.maxEntries);
  return {
    past: nextPast,
    present: cloneValue(previous),
    future: nextFuture,
    maxEntries: state.maxEntries,
  };
}

/** Step forward one snapshot (returns unchanged state when future is empty). */
export function redo<T>(state: HistoryState<T>): HistoryState<T> {
  if (!canRedo(state)) return state;
  const [next, ...restFuture] = state.future;
  const nextPast = [...state.past, state.present];
  const overflow = nextPast.length - state.maxEntries;
  return {
    past: overflow > 0 ? nextPast.slice(overflow) : nextPast,
    present: cloneValue(next),
    future: restFuture,
    maxEntries: state.maxEntries,
  };
}

export function historyCounts<T>(state: HistoryState<T>): { undoCount: number; redoCount: number } {
  return {
    undoCount: state.past.length,
    redoCount: state.future.length,
  };
}
