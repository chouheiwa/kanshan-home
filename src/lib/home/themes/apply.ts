// Stage 7: Deterministic whole-home style theme application & multi-theme cost comparison engine.
// Non-destructively updates finishes, per-room tiling, custom cabinet finishes, furniture style variants, and theme metadata.
import { computeBudget } from "../budget";
import { cabinetDoorClearanceObb, clearanceObbOverlaps, furnitureBlocksCabinetDoor, makeClearanceObb } from "../cabinet/clearance";
import { suggestCabinetsForFloorplan } from "../cabinet/presets";
import type { CabinetSettings } from "../cabinet/types";
import { defaultCeilingWallSettings } from "../ceilingWall/presets"; // Stage 5 synergy
import type { CeilingStyle, CeilingWallSettings } from "../ceilingWall/types"; // Stage 5 synergy
import { LIGHTING_PRESETS, mergeLightingSettings } from "../lighting/presets"; // Stage 6 synergy
import type { LightingMood, LightingSettings } from "../lighting/types"; // Stage 6 synergy
import { resolveMarketRates, localRange } from "../calculators/pricing";
import { CATALOG, findItem } from "../catalog";
import { tr } from "../electric/labels";
import { autoPlace, validate } from "../layout";
import { withoutCustomSize } from "../furnitureSizing"; // 换款后尺码跟着新款走
import { findMarket, MARKETS } from "../markets";
import { computeMepBudgetLocal } from "../mepBom";
import { bedSleeps } from "../members";
import { PRESETS } from "../presets";
import { tilingPlan } from "../tiling";
import { findTilingPreset, floorFromPreset, wallFromPreset } from "../tiling/presets";
import type { RoomFloorTiling, TilingSettings, WallFaceTiling } from "../tiling/types";
import type { CatalogItem, Design, Floorplan, I18n, Placement } from "../types";
import { findStyleTheme, getStyleTheme, STYLE_THEMES } from "./presets";
import type {
  ApplyStyleThemeResult,
  StyleThemeId,
  StyleThemePreset,
  ThemeComparisonItem,
  ThemeCostBreakdown,
  ThemeFurnitureSwap,
} from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Browser-safe floorplan resolver (uses explicit `fp`, `importedFloorplan`, or built-in `PRESETS`). */
export function resolveThemeFloorplan(design: Design, fp?: Floorplan): Floorplan {
  return fp ?? design.importedFloorplan ?? PRESETS.find((p) => p.id === design.floorplanId) ?? PRESETS[0];
}

function tileUnitCnyPerM2(material: string, tileW: number, tileH: number, color: string): number {
  const maxSide = Math.max(tileW, tileH);
  if (material === "wood") {
    // Darker walnut tones carry a slight hardwood/veneer premium over light oak
    const isWalnut = color.toLowerCase().startsWith("#8") || color.toLowerCase().startsWith("#9") || color.toLowerCase().startsWith("#6");
    return isWalnut ? 330 : 275;
  }
  if (material === "stone") return 350;
  if (material === "wallboard") return 240;
  if (material === "porcelain") {
    if (maxSide >= 1400) return 390;
    if (maxSide >= 1000) return 310;
    return 235;
  }
  // ceramic
  if (maxSide <= 350) return 145;
  if (maxSide <= 650) return 165;
  return 210;
}

function inferHardDecorBaseCny(design: Design, explicitBase?: number): number {
  if (typeof explicitBase === "number" && Number.isFinite(explicitBase) && explicitBase > 0) {
    return explicitBase;
  }
  const theme = findStyleTheme(design.themeMeta?.themeId);
  if (theme) return theme.hardDecorBaseCnyPerM2;
  if (design.finishes?.wallpaper === "stripe") return 440;
  if (design.finishes?.wallpaper === "linen") return 390;
  return 320;
}

/**
 * Deterministic whole-home cost breakdown across 5 non-overlapping buckets:
 * Hard-Decor (excl. MEP) + Tiling + Custom Cabinets + Loose Furniture + MEP (Elec/Plumb/HVAC/UFH).
 */
export function computeThemeCostBreakdown(
  design: Design,
  marketCode?: string,
  hardDecorBaseCnyPerM2?: number,
  explicitFp?: Floorplan,
  homeName?: string,
): ThemeCostBreakdown {
  const code = (marketCode ?? design.market ?? "SG").toUpperCase();
  const market = findMarket(code) ?? MARKETS[0];
  const rates = resolveMarketRates(market.code);
  const fp = resolveThemeFloorplan(design, explicitFp);
  const totalAreaM2 = Math.max(1, fp.rooms.reduce((s, r) => s + r.area, 0));

  // 1. Hard decor (wall skim/paint/wallpaper + ceiling framing/soffit allowance, excluding MEP)
  const hardBase = inferHardDecorBaseCny(design, hardDecorBaseCnyPerM2);
  const hardRange = localRange(rates, [hardBase * 0.92, hardBase * 1.08], 0.55);
  const hardDecorLocal = r2(totalAreaM2 * ((hardRange[0] + hardRange[1]) / 2));

  // 2. Tiling (floor + wet-zone walls + grout + adhesive + skirting + thresholds + install)
  const tp = tilingPlan({
    fp,
    settings: design.tiling,
    placements: design.placements,
    lookup: findItem,
    ceilingH: design.electric?.ceilingH,
  });
  let tilingRawCny = 0;
  for (const line of tp.bom.lines) {
    tilingRawCny += line.buyAreaM2 * tileUnitCnyPerM2(line.material, line.tileW, line.tileH, line.color);
  }
  tilingRawCny +=
    tp.bom.totalGroutTubes * 65 +
    tp.bom.totalAdhesiveBags * 55 +
    tp.bom.skirtingLengthM * 38 +
    tp.bom.thresholdCount * 220 +
    tp.bom.stripCount * 45;
  const tilingRange = localRange(rates, [tilingRawCny * 0.95, tilingRawCny * 1.05], 0.42);
  const tilingLocal = r2((tilingRange[0] + tilingRange[1]) / 2);

  // 3. Custom Cabinets (single canonical landed-cost calculation shared with computeBudget & buildCabinetBom)
  const cabinetsLocal = design.cabinets?.items?.length
    ? r2(computeBudget([], market.code, design.quotes, design.cabinets).totalLocal)
    : 0;

  // 4. Loose Furniture landed cost (explicitly excluding cabinets to avoid double counting)
  const furnBudget = computeBudget(design.placements, market.code, design.quotes);
  const furnitureLocal = r2(furnBudget.totalLocal);

  // 5. MEP (Electrical, Plumbing, HVAC, Smart & optional Underfloor Heating)
  const mepBudget = computeMepBudgetLocal(design, fp, market.code, homeName);
  const mepLocal = mepBudget.mepLocal;
  const acTag = design.electric?.acType ?? "split";
  const smartTag = design.electric?.smartLevel ?? "ready";
  const ufhTag = design.electric?.heating?.enabled ? " + UFH" : "";
  const mepSummary = `[${mepBudget.bom.standardRegion}] ${acTag} · ${smartTag}${ufhTag}`;

  const furnishingLandedLocal = r2(
    design.placements.length === 0
      ? cabinetsLocal
      : computeBudget(design.placements, market.code, design.quotes, design.cabinets).totalLocal,
  );
  const totalLocal = r2(hardDecorLocal + tilingLocal + cabinetsLocal + furnitureLocal + mepLocal);
  const totalCny = market.perCny > 0 ? r2(totalLocal / market.perCny) : 0;
  const perM2Local = r2(totalLocal / totalAreaM2);

  return {
    market: market.code,
    currency: market.currency,
    hardDecorLocal,
    tilingLocal,
    cabinetsLocal,
    furnitureLocal,
    mepLocal,
    mepSummary,
    totalLocal,
    totalCny,
    perM2Local,
    furnishingLandedLocal,
  };
}

/** Build coordinated per-room floor tiling, wet-zone wall tiling, and door joint specs for a theme. */
export function buildThemeTilingSettings(fp: Floorplan, theme: StyleThemePreset): TilingSettings {
  const rooms: Record<string, RoomFloorTiling> = {};
  const walls: Record<string, WallFaceTiling> = {};
  const t = theme.tiling;

  const makeFloor = (presetId: string, overrides?: Partial<RoomFloorTiling>): RoomFloorTiling => {
    const preset = findTilingPreset(presetId) ?? findTilingPreset("porcelain-800")!;
    return { ...floorFromPreset(preset), ...(overrides ?? {}) };
  };

  for (const room of fp.rooms) {
    if (room.kind === "bedroom") {
      rooms[room.id] = makeFloor(t.bedroomPresetId, t.bedroomOverrides);
    } else if (room.kind === "kitchen") {
      rooms[room.id] = makeFloor(t.kitchenPresetId, t.kitchenOverrides);
      const wp = findTilingPreset(t.wallKitchenPresetId) ?? findTilingPreset("wall-400x800")!;
      walls[room.id] = wallFromPreset(wp, true);
    } else if (room.kind === "bathroom") {
      rooms[room.id] = makeFloor(t.bathroomPresetId, t.bathroomOverrides);
      const wp = findTilingPreset(t.wallBathroomPresetId) ?? findTilingPreset("wall-300x600")!;
      walls[room.id] = wallFromPreset(wp, true);
    } else if (room.kind === "balcony") {
      rooms[room.id] = makeFloor(t.balconyPresetId, t.balconyOverrides);
    } else {
      // living / dining / hallway / study
      rooms[room.id] = makeFloor(t.livingPresetId, t.livingOverrides);
    }
  }

  return {
    rooms,
    walls,
    doors: {},
    kerfMm: 3,
    minOffcutMm: 40,
  };
}

/** Non-destructively apply theme board/door/hardware finishes to existing cabinets (preserving dimensions, zones, and worldPos). */
export function applyThemeToCabinets(
  fp: Floorplan,
  existing: CabinetSettings | undefined,
  theme: StyleThemePreset,
  opts: { ensureCabinets?: boolean; ceilingH?: number; placements?: Placement[] } = {},
): CabinetSettings | undefined {
  const base = existing?.items?.length
    ? structuredClone(existing)
    : opts.ensureCabinets
      ? suggestCabinetsForFloorplan(fp, opts.ceilingH ?? 2.6, { placements: opts.placements })
      : undefined;
  if (!base?.items?.length) return base;

  const prof = theme.cabinets;
  const placements = opts.placements ?? [];
  return {
    ...base,
    items: base.items.map((cab) => {
      const isKitchen =
        cab.kind === "kitchen_base" || cab.kind === "kitchen_wall" || cab.kind === "kitchen_tall";
      // Sliding doors only apply to tall wardrobes; keep hinged/pet/flat on kitchen & TV units
      let doorStyle =
        prof.doorStyle === "sliding" && cab.kind !== "wardrobe" ? "flat_matte" : prof.doorStyle;
      // Preserve sliding door if switching to hinged (550mm clearance) would collide with existing room furniture
      if (cab.doorStyle === "sliding" && doorStyle !== "sliding" && cab.worldPos && placements.length) {
        const hingedDoorObb = cabinetDoorClearanceObb({ ...cab, doorStyle });
        if (hingedDoorObb) {
          const cabLevel = cab.levelIndex ?? 0;
          const wouldBlock = placements.some((p) => {
            if ((p.levelIndex ?? 0) !== cabLevel) return false;
            if (cab.roomId && p.roomId !== cab.roomId) return false;
            const it = findItem(p.itemId);
            if (!it || !furnitureBlocksCabinetDoor(it)) return false;
            const pObb = makeClearanceObb(p.x, p.z, it.w, it.d, p.rot);
            return clearanceObbOverlaps(pObb, hingedDoorObb, 0.01);
          });
          if (wouldBlock) doorStyle = "sliding";
        }
      }
      return {
        ...cab,
        material: isKitchen ? prof.wetMaterial : prof.material,
        doorStyle,
        hardwareTier: prof.hardwareTier,
        grainDirection: prof.grainDirection,
        carcassColor: prof.carcassColor,
        doorColor: isKitchen ? prof.kitchenDoorColor : prof.doorColor,
      };
    }),
  };
}

function scoreCatalogCandidate(cand: CatalogItem, cur: CatalogItem, theme: StyleThemePreset): number {
  let score = 0;
  // Style match priority (first tag = highest affinity)
  for (let i = 0; i < theme.furnitureStyles.length; i++) {
    if (cand.styles.includes(theme.furnitureStyles[i])) {
      score += 40 - i * 10;
      break;
    }
  }
  const prefs = theme.furniturePrefs;
  if (prefs?.minSeatH && (cand.shape === "sofa" || cand.shape === "bed" || cand.shape === "chair")) {
    if ((cand.seatH ?? 0) >= prefs.minSeatH) score += 35;
    else score -= 25;
  }
  if (prefs?.requireArms && (cand.shape === "sofa" || cand.category === "armchair")) {
    if (cand.arms) score += 20;
  }
  if (prefs?.preferTier === "premium") {
    score += Math.min(18, cand.priceCny / 600);
  } else if (prefs?.preferTier === "value") {
    score -= Math.min(12, cand.priceCny / 900);
  } else {
    // Mid tier prefers close price parity to current item
    const ratio = cur.priceCny > 0 ? Math.abs(cand.priceCny - cur.priceCny) / cur.priceCny : 0;
    score -= Math.min(15, ratio * 10);
  }
  // Prefer similar footprint so layout stays crisp
  const dimDiff = Math.abs(cand.w - cur.w) + Math.abs(cand.d - cur.d);
  score -= dimDiff * 8;
  return score;
}

function compatibleReplacement(cand: CatalogItem, cur: CatalogItem): boolean {
  if (cand.category !== cur.category) return false;
  if ((cand.seatsMax ?? cand.seats ?? 0) < (cur.seats ?? 0)) return false;
  if ((cand.pairs ?? 0) < (cur.pairs ?? 0)) return false;
  if (cand.shape === "bed" && bedSleeps(cand) < bedSleeps(cur)) return false;
  if (cur.infant !== cand.infant) return false;
  // Never downgrade existing senior-accessible seat height or armrests
  if ((cur.seatH ?? 0) >= 0.45 && (cand.seatH ?? 0) < 0.45) return false;
  if (cur.arms && !cand.arms) return false;
  return true;
}

/** Deterministically swap furniture placements to match a style theme while preserving room fit, cabinet clearance & household constraints. */
export function restylePlacementsForTheme(
  fp: Floorplan,
  placements: Placement[],
  theme: StyleThemePreset,
  cabinets?: CabinetSettings,
): { placements: Placement[]; swaps: ThemeFurnitureSwap[] } {
  if (!placements.length) return { placements: [], swaps: [] };
  let out = structuredClone(placements);
  const swaps: ThemeFurnitureSwap[] = [];
  const valOpts = cabinets?.items?.length ? { cabinets } : undefined;

  for (const itemId of [...new Set(placements.map((p) => p.itemId))]) {
    const cur = findItem(itemId);
    if (!cur) continue;
    const candidates = CATALOG.filter((c) => compatibleReplacement(c, cur));
    if (candidates.length <= 1) continue;

    const scored = candidates
      .map((c) => ({ item: c, score: scoreCatalogCandidate(c, cur, theme) }))
      .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));

    const curScore = scored.find((s) => s.item.id === cur.id)?.score ?? -Infinity;
    for (const { item: cand, score } of scored) {
      if (cand.id === cur.id) break;
      // Only swap when there is a meaningful style/ergonomic improvement
      if (score <= curScore + 2) break;

      let working = [...out];
      const pendingSwaps: ThemeFurnitureSwap[] = [];
      let okAll = true;
      for (const p of out.filter((q) => q.itemId === itemId)) {
        const others = working.filter((q) => q.uid !== p.uid);
        let nextP: Placement | null = withoutCustomSize({ ...p, itemId: cand.id });
        if (!validate(fp, others, nextP, valOpts).ok) {
          nextP = autoPlace(fp, others, p.uid, cand.id, p.roomId, undefined, undefined, valOpts);
        }
        if (!nextP) {
          okAll = false;
          break;
        }
        working = [...others, nextP];
        pendingSwaps.push({ uid: p.uid, fromItemId: itemId, toItemId: cand.id });
      }
      if (okAll && pendingSwaps.length) {
        out = working;
        swaps.push(...pendingSwaps);
        break;
      }
    }
  }

  // Restore original placement ordering
  const order = new Map(placements.map((p, i) => [p.uid, i]));
  out.sort((a, b) => (order.get(a.uid) ?? 0) - (order.get(b.uid) ?? 0));
  return { placements: out, swaps };
}

const THEME_TO_CEILING_STYLE: Record<StyleThemePreset["ceilingStyle"], { style: CeilingStyle; dropMm: number }> = {
  flat: { style: "flat", dropMm: 40 },
  eyelid_border: { style: "double_eyelid", dropMm: 160 },
  two_tier_cove: { style: "cove", dropMm: 200 },
  floating_trimless: { style: "suspended", dropMm: 180 },
  french_moulding: { style: "double_eyelid", dropMm: 180 },
};

const THEME_TO_LIGHTING_MOOD: Record<StyleThemePreset["lightingMood"], { mood: LightingMood; elderlyBoost?: boolean }> = {
  warm_home: { mood: "warm_home" },
  daylight_crisp: { mood: "daylight" },
  wabi_amber: { mood: "warm_home" },
  soft_romantic: { mood: "cinema" },
  senior_bright: { mood: "elderly_bright", elderlyBoost: true },
};

/** Non-destructively coordinate Stage 5 ceilingWall settings with the applied Style Theme. */
export function applyThemeToCeilingWall(
  fp: Floorplan,
  existing: CeilingWallSettings | undefined,
  theme: StyleThemePreset,
  ceilingH?: number,
  opts?: { placements?: Placement[]; cabinets?: CabinetSettings },
): CeilingWallSettings {
  const base = existing ? structuredClone(existing) : defaultCeilingWallSettings(fp, ceilingH, opts);
  const mapped = THEME_TO_CEILING_STYLE[theme.ceilingStyle];
  const rooms = { ...base.rooms };
  for (const room of fp.rooms) {
    const cur = rooms[room.id];
    if (!cur) continue;
    const isDry = room.kind === "living" || room.kind === "bedroom" || room.kind === "other";
    if (!isDry) continue;
    rooms[room.id] = {
      ...cur,
      style: mapped.style,
      dropMm: mapped.dropMm,
      coveLed: mapped.style === "flat" ? false : theme.ceilingCoveLight,
      accentColor: theme.finishes.wallColor,
    };
  }
  return { ...base, rooms };
}

/** Non-destructively coordinate Stage 6 lighting settings with the applied Style Theme. */
export function applyThemeToLighting(
  fp: Floorplan,
  existing: LightingSettings | undefined,
  theme: StyleThemePreset,
): LightingSettings {
  const mapped = THEME_TO_LIGHTING_MOOD[theme.lightingMood];
  const preset = LIGHTING_PRESETS[mapped.mood];
  return mergeLightingSettings(
    existing,
    {
      mood: mapped.mood,
      hour: preset.recommendedHour,
      ...(mapped.elderlyBoost ? { elderlyBoost: true } : {}),
    },
    fp,
  );
}

/** Build a non-destructive design with the specified style theme applied (without computing comparison). */
function buildThemedDesign(
  design: Design,
  theme: StyleThemePreset,
  opts: { ensureCabinets?: boolean; now?: number; fp?: Floorplan } = {},
): { nextDesign: Design; swaps: ThemeFurnitureSwap[]; cost: ThemeCostBreakdown } {
  const fp = resolveThemeFloorplan(design, opts.fp);
  const tiling = buildThemeTilingSettings(fp, theme);
  const cabinets = applyThemeToCabinets(fp, design.cabinets, theme, {
    ensureCabinets: opts.ensureCabinets,
    ceilingH: design.electric?.ceilingH,
    placements: design.placements,
  });
  const { placements, swaps } = restylePlacementsForTheme(fp, design.placements, theme, cabinets);
  const ceilingWall = applyThemeToCeilingWall(fp, design.ceilingWall, theme, design.electric?.ceilingH, {
    placements,
    cabinets,
  });
  const lighting = applyThemeToLighting(fp, design.lighting, theme);

  const nextDesign: Design = {
    ...structuredClone(design),
    finishes: { ...theme.finishes },
    tiling,
    ...(cabinets ? { cabinets } : {}),
    ceilingWall,
    lighting,
    placements,
    themeMeta: {
      themeId: theme.id,
      ceilingStyle: theme.ceilingStyle,
      ceilingCoveLight: theme.ceilingCoveLight,
      lightingMood: theme.lightingMood,
      colorTempK: theme.colorTempK,
      appliedAt: opts.now ?? Date.now(),
    },
  };

  const cost = computeThemeCostBreakdown(nextDesign, design.market, theme.hardDecorBaseCnyPerM2, fp);
  return { nextDesign, swaps, cost };
}

/** Compare all 5 curated whole-home style themes side-by-side against the current design. */
export function compareStyleThemes(
  design: Design,
  opts: { ensureCabinets?: boolean; fp?: Floorplan } = {},
): ThemeComparisonItem[] {
  const fp = resolveThemeFloorplan(design, opts.fp);
  const baseline = computeThemeCostBreakdown(design, design.market, undefined, fp);
  return STYLE_THEMES.map((theme) => {
    const { nextDesign, swaps, cost } = buildThemedDesign(design, theme, { ...opts, fp });
    const deltaVsCurrentLocal = r2(cost.totalLocal - baseline.totalLocal);
    const deltaPct =
      baseline.totalLocal > 0 ? Math.round((deltaVsCurrentLocal / baseline.totalLocal) * 100) : 0;
    const tp = tilingPlan({
      fp,
      settings: nextDesign.tiling,
      placements: nextDesign.placements,
      lookup: findItem,
      ceilingH: nextDesign.electric?.ceilingH,
    });
    return {
      themeId: theme.id,
      name: theme.name,
      tagline: theme.tagline,
      palette: theme.palette,
      ceilingStyle: theme.ceilingStyle,
      lightingMood: theme.lightingMood,
      colorTempK: theme.colorTempK,
      cost,
      deltaVsCurrentLocal,
      deltaPct,
      swappedFurnitureCount: swaps.length,
      tileSpecCount: tp.bom.lines.length,
      cabinetCount: nextDesign.cabinets?.items?.length ?? 0,
    };
  });
}

/**
 * Deterministic one-click whole-home style swap.
 * Non-destructively produces an updated Design plus side-by-side cost comparison across all 5 themes.
 */
export function applyStyleTheme(
  design: Design,
  themeId: StyleThemeId,
  opts: { ensureCabinets?: boolean; includeComparison?: boolean; now?: number; fp?: Floorplan } = {},
): ApplyStyleThemeResult {
  const theme = getStyleTheme(themeId);
  const { nextDesign, swaps, cost } = buildThemedDesign(design, theme, opts);
  const comparison = opts.includeComparison === false ? [] : compareStyleThemes(design, { ensureCabinets: opts.ensureCabinets, fp: opts.fp });
  const c = cost.currency;

  const explain: I18n[] = [
    tr(
      `Applied "${theme.name.en}": walls ${theme.finishes.wallColor} (${theme.finishes.wallpaper}), ${theme.colorTempK}K lighting mood, ${swaps.length} furniture piece(s) restyled.`,
      `已一键套用「${theme.name["zh-Hans"]}」：墙面 ${theme.finishes.wallColor}，${theme.colorTempK}K 灯光氛围，已联动换装 ${swaps.length} 件家具与全屋铺贴。`,
      `已一鍵套用「${theme.name["zh-Hant"]}」：牆身 ${theme.finishes.wallColor}，${theme.colorTempK}K 燈光氛圍，已聯動換裝 ${swaps.length} 件傢俬與全屋鋪貼。`,
      `「${theme.name.ja}」を適用しました：壁色 ${theme.finishes.wallColor}、${theme.colorTempK}K照明ムード、家具 ${swaps.length} 点をスタイル連動更新。`,
    ),
    tr(
      `Whole-home estimate: ${c} ${Math.round(cost.totalLocal).toLocaleString("en")} (Hard-decor ${c} ${Math.round(cost.hardDecorLocal).toLocaleString("en")} · MEP ${c} ${Math.round(cost.mepLocal).toLocaleString("en")} · Tiling ${c} ${Math.round(cost.tilingLocal).toLocaleString("en")} · Cabinets ${c} ${Math.round(cost.cabinetsLocal).toLocaleString("en")} · Furniture ${c} ${Math.round(cost.furnitureLocal).toLocaleString("en")}).`,
      `整屋预估总价：${c} ${Math.round(cost.totalLocal).toLocaleString("en")}（基装顶墙 ${c} ${Math.round(cost.hardDecorLocal).toLocaleString("en")} · 水电暖通 ${c} ${Math.round(cost.mepLocal).toLocaleString("en")} · 瓷砖地板 ${c} ${Math.round(cost.tilingLocal).toLocaleString("en")} · 定制柜 ${c} ${Math.round(cost.cabinetsLocal).toLocaleString("en")} · 家具到岸 ${c} ${Math.round(cost.furnitureLocal).toLocaleString("en")}）。`,
      `整屋預估總價：${c} ${Math.round(cost.totalLocal).toLocaleString("en")}（基裝頂牆 ${c} ${Math.round(cost.hardDecorLocal).toLocaleString("en")} · 水電暖通 ${c} ${Math.round(cost.mepLocal).toLocaleString("en")} · 瓷磚地板 ${c} ${Math.round(cost.tilingLocal).toLocaleString("en")} · 訂造櫃 ${c} ${Math.round(cost.cabinetsLocal).toLocaleString("en")} · 傢俬到岸 ${c} ${Math.round(cost.furnitureLocal).toLocaleString("en")}）。`,
      `家全体概算：${c} ${Math.round(cost.totalLocal).toLocaleString("en")}（下地・内装 ${c} ${Math.round(cost.hardDecorLocal).toLocaleString("en")}・水電空調 ${c} ${Math.round(cost.mepLocal).toLocaleString("en")}・タイル床 ${c} ${Math.round(cost.tilingLocal).toLocaleString("en")}・造作収納 ${c} ${Math.round(cost.cabinetsLocal).toLocaleString("en")}・家具 ${c} ${Math.round(cost.furnitureLocal).toLocaleString("en")}）。`,
    ),
  ];

  return {
    theme,
    design: nextDesign,
    swappedFurniture: swaps,
    cost,
    comparison,
    explain,
  };
}
