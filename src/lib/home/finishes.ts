import type { Finishes } from "./types";

export const DEFAULT_FINISHES: Finishes = { wallColor: "#f6f3ee", wallpaper: "plain", floor: "oak" };
export const WALLPAPERS = ["plain", "linen", "stripe"] as const;
export const FLOORS = ["oak", "walnut", "tile"] as const;

export function validateFinishes(value: unknown): Finishes {
  if (!value || typeof value !== "object") throw new Error("Choose a wall colour, wallpaper and floor.");
  const { wallColor, wallpaper, floor } = value as Partial<Finishes>;
  if (typeof wallColor !== "string" || !/^#[0-9a-f]{6}$/i.test(wallColor) || !wallpaper || !WALLPAPERS.includes(wallpaper) || !floor || !FLOORS.includes(floor))
    throw new Error("Invalid wall colour, wallpaper or floor.");
  return { wallColor: wallColor.toLowerCase(), wallpaper, floor };
}
