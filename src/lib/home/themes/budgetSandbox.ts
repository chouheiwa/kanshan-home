// Stage 7: Deterministic Interactive Budget Slider Sandbox optimizer.
// Automatically balances tile grade/size, cabinet board/hardware tier, hard-decor finish, and furniture variants
// to hit a target budget (or Economy / Standard / Premium tier) while transparently explaining every trade-off.
import { computeBudget } from "../budget";
import type { BoardMaterial, CabinetSettings, DoorStyle, HardwareTier } from "../cabinet/types";
import { BOARD_MATERIAL_LABEL, HARDWARE_TIER_LABEL } from "../cabinet/presets";
import { CATALOG, findItem } from "../catalog";
import { tr } from "../electric/labels";
import { autoPlace, validate } from "../layout";
import { withoutCustomSize } from "../furnitureSizing"; // 换款后尺码跟着新款走
import { findMarket, MARKETS } from "../markets";
import { bedSleeps } from "../members";
import { findTilingPreset, floorFromPreset, wallFromPreset } from "../tiling/presets";
import type { RoomFloorTiling, TilingSettings, WallFaceTiling } from "../tiling/types";
import type { CatalogItem, Design, Floorplan, I18n, Placement } from "../types";
import { computeThemeCostBreakdown, resolveThemeFloorplan } from "./apply";
import type {
  BudgetSandboxBounds,
  BudgetSandboxResult,
  BudgetTier,
  BudgetTradeoffItem,
  ThemeCeilingStyleHint,
} from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;

type TierLevel = 0 | 1 | 2; // 0 = economy, 1 = standard, 2 = premium

const TIER_NAME: Record<TierLevel, BudgetTier> = { 0: "economy", 1: "standard", 2: "premium" };

const HARD_DECOR_SPEC: Record<
  TierLevel,
  { baseCny: number; ceilingStyle: ThemeCeilingStyleHint; label: I18n }
> = {
  0: {
    baseCny: 260,
    ceilingStyle: "flat",
    label: tr("Flat ceiling + standard matte paint", "极简平顶 + 基础乳胶漆", "極簡平頂 + 基礎乳膠漆", "フラット天井＋標準塗装"),
  },
  1: {
    baseCny: 360,
    ceilingStyle: "eyelid_border",
    label: tr("Double-eyelid border ceiling + washable paint", "双眼皮边吊 + 耐擦洗乳胶漆", "雙眼皮邊吊 + 耐擦洗乳膠漆", "二段ボーダー天井＋防汚塗装"),
  },
  2: {
    baseCny: 500,
    ceilingStyle: "two_tier_cove",
    label: tr("Two-tier indirect cove ceiling + textured wall finish", "二级暗藏灯槽吊顶 + 艺术肌理墙面", "二級暗藏燈槽假天花 + 藝術肌理牆面", "間接コーブ天井＋質感仕上げ壁"),
  },
};

const TILING_TIER_LABEL: Record<TierLevel, I18n> = {
  0: tr("Value 600×600 ceramic + 300×600 wet walls", "性价比 600×600 哑光瓷砖 + 300×600 厨卫墙砖", "性價比 600×600 啞光瓷磚 + 300×600 廚衛牆磚", "標準 600×600 セラミック＋300×600壁タイル"),
  1: tr("Standard 800×800 porcelain + oak planks + 400×800 walls", "标准 800×800 柔光砖 + 浅橡木地板 + 400×800 墙砖", "標準 800×800 柔光磚 + 淺橡木地板 + 400×800 牆磚", "標準 800×800 磁器タイル＋オーク床＋400×800壁"),
  2: tr("Premium 750×1500 seamless slabs + walnut planks + 600×1200 walls", "品质 750×1500 通铺大板 + 胡桃木地板 + 600×1200 中板墙砖", "品質 750×1500 通鋪大板 + 胡桃木地板 + 600×1200 中板牆磚", "上位 750×1500 大判スラブ＋ウォールナット床＋600×1200壁"),
};

function buildTilingForTier(fp: Floorplan, tier: TierLevel): TilingSettings {
  const rooms: Record<string, RoomFloorTiling> = {};
  const walls: Record<string, WallFaceTiling> = {};
  const livingId = tier === 0 ? "ceramic-600" : tier === 1 ? "porcelain-800" : "porcelain-750x1500";
  const bedId = tier === 0 ? "ceramic-600" : tier === 1 ? "wood-oak-1220x195" : "wood-walnut-1220x195";
  const kitId = tier === 0 ? "antislip-300" : tier === 1 ? "ceramic-600" : "porcelain-800";
  const bathId = tier === 2 ? "stone-terrazzo-600" : "antislip-300";
  const wallId = tier === 0 ? "wall-300x600" : tier === 1 ? "wall-400x800" : "wall-600x1200";

  for (const r of fp.rooms) {
    if (r.kind === "bedroom") {
      rooms[r.id] = floorFromPreset(findTilingPreset(bedId)!);
    } else if (r.kind === "kitchen") {
      rooms[r.id] = floorFromPreset(findTilingPreset(kitId)!);
      walls[r.id] = wallFromPreset(findTilingPreset(wallId)!, true);
    } else if (r.kind === "bathroom") {
      rooms[r.id] = floorFromPreset(findTilingPreset(bathId)!);
      walls[r.id] = wallFromPreset(findTilingPreset(wallId)!, true);
    } else if (r.kind === "balcony") {
      rooms[r.id] = floorFromPreset(findTilingPreset("antislip-300")!);
    } else {
      rooms[r.id] = floorFromPreset(findTilingPreset(livingId)!);
    }
  }
  return { rooms, walls, doors: {}, kerfMm: 3, minOffcutMm: 40 };
}

function buildCabinetsForTier(
  existing: CabinetSettings | undefined,
  tier: TierLevel,
  humidMarket: boolean,
): CabinetSettings | undefined {
  if (!existing?.items?.length) return existing;
  const dryMat: BoardMaterial = tier === 0 ? "enf_particle" : tier === 1 ? "osb_enf" : "mdf_lacquer";
  const wetMat: BoardMaterial = tier === 0 && !humidMarket ? "enf_particle" : "plywood_multi";
  const doorStyle: DoorStyle = tier === 0 ? "flat_matte" : tier === 1 ? "pet_skin" : "shaker";
  const hw: HardwareTier = tier === 0 ? "domestic_dtc" : tier === 1 ? "mid_hettich" : "premium_blum";

  return {
    ...structuredClone(existing),
    items: existing.items.map((cab) => {
      const isKitchen =
        cab.kind === "kitchen_base" || cab.kind === "kitchen_wall" || cab.kind === "kitchen_tall";
      return {
        ...cab,
        material: isKitchen ? wetMat : dryMat,
        doorStyle: cab.doorStyle === "open" ? "open" : doorStyle,
        hardwareTier: hw,
      };
    }),
  };
}

function cabinetTierSummary(settings: CabinetSettings | undefined): I18n {
  const first = settings?.items?.[0];
  if (!first) {
    return tr("No custom cabinets", "未配置定制柜", "未配置訂造櫃", "カスタム収納なし");
  }
  const mat = BOARD_MATERIAL_LABEL[first.material];
  const hw = HARDWARE_TIER_LABEL[first.hardwareTier];
  return tr(
    `${mat.en} + ${hw.en}`,
    `${mat["zh-Hans"]} + ${hw["zh-Hans"]}`,
    `${mat["zh-Hant"]} + ${hw["zh-Hant"]}`,
    `${mat.ja}＋${hw.ja}`,
  );
}

function compatiblePool(cur: CatalogItem): CatalogItem[] {
  return CATALOG.filter(
    (x) =>
      x.category === cur.category &&
      x.id !== cur.id &&
      x.styles.some((s) => cur.styles.includes(s)) &&
      (x.seatsMax ?? x.seats ?? 0) >= (cur.seats ?? 0) &&
      (x.pairs ?? 0) >= (cur.pairs ?? 0) &&
      (x.shape !== "bed" || bedSleeps(x) >= bedSleeps(cur)) &&
      ((cur.seatH ?? 0) < 0.45 || (x.seatH ?? 0) >= 0.45) &&
      (!cur.arms || !!x.arms),
  );
}

function swapItemGroup(
  fp: Floorplan,
  placements: Placement[],
  fromId: string,
  toId: string,
  cabinets?: CabinetSettings,
): Placement[] | null {
  let out = [...placements];
  let swapped = false;
  const valOpts = cabinets?.items?.length ? { cabinets } : undefined;
  for (const p of placements.filter((q) => q.itemId === fromId)) {
    const others = out.filter((q) => q.uid !== p.uid);
    let np: Placement | null = withoutCustomSize({ ...p, itemId: toId });
    if (!validate(fp, others, np, valOpts).ok) {
      np = autoPlace(fp, others, p.uid, toId, p.roomId, undefined, undefined, valOpts);
    }
    if (!np) return null;
    out = [...others, np];
    swapped = true;
  }
  return swapped ? out : null;
}

function optimizePlacementsBrowserSafe(
  fp: Floorplan,
  design: Design,
  marketCode: string,
  mode: "save" | "current" | "premium" | "fit",
  targetLocal?: number,
  cabinets?: CabinetSettings,
): Placement[] {
  if (!design.placements.length || mode === "current") return structuredClone(design.placements);
  const origOrder = new Map(design.placements.map((p, i) => [p.uid, i]));
  const sortOrder = (ps: Placement[]) => [...ps].sort((a, b) => (origOrder.get(a.uid) ?? 0) - (origOrder.get(b.uid) ?? 0));
  let placements = structuredClone(design.placements);

  if (mode === "save" || mode === "premium") {
    for (const id of [...new Set(placements.map((p) => p.itemId))]) {
      const cur = findItem(id);
      if (!cur) continue;
      const cands = compatiblePool(cur)
        .filter((x) => (mode === "save" ? x.priceCny < cur.priceCny : x.priceCny > cur.priceCny))
        .sort((a, b) => (mode === "save" ? a.priceCny - b.priceCny : b.priceCny - a.priceCny));
      for (const cand of cands) {
        const next = swapItemGroup(fp, placements, id, cand.id, cabinets);
        if (next) {
          placements = next;
          break;
        }
      }
    }
    return sortOrder(placements);
  }

  // Greedy budget fit (down then up) matching variants.ts semantics without importing node:fs
  const target = targetLocal ?? 0;
  const totalOf = (ps: Placement[]) => computeBudget(ps, marketCode, design.quotes).totalLocal;
  let current = totalOf(placements);
  const step = (dir: "down" | "up") => {
    let best: { placements: Placement[]; total: number } | null = null;
    for (const id of new Set(placements.map((p) => p.itemId))) {
      const cur = findItem(id);
      if (!cur) continue;
      for (const cand of compatiblePool(cur).filter((x) => (dir === "down" ? x.priceCny < cur.priceCny : x.priceCny > cur.priceCny))) {
        const next = swapItemGroup(fp, placements, id, cand.id, cabinets);
        if (!next) continue;
        const t = totalOf(next);
        if (dir === "down" ? !best || t < best.total : t <= target && (!best || t > best.total)) {
          best = { placements: next, total: t };
        }
      }
    }
    return best;
  };
  for (let i = 0; i < 30 && current > target; i++) {
    const s = step("down");
    if (!s || s.total >= current) break;
    placements = s.placements;
    current = s.total;
  }
  for (let i = 0; i < 30 && current < target * 0.97; i++) {
    const s = step("up");
    if (!s || s.total <= current) break;
    placements = s.placements;
    current = s.total;
  }
  return sortOrder(placements);
}

function buildTierDesign(
  design: Design,
  fp: Floorplan,
  marketCode: string,
  hardTier: TierLevel,
  tilingTier: TierLevel,
  cabTier: TierLevel,
  furnMode: "save" | "current" | "premium" | "fit",
  furnTargetLocal?: number,
): Design {
  const market = findMarket(marketCode) ?? MARKETS[0];
  const nextTiling = buildTilingForTier(fp, tilingTier);
  const nextCabinets = buildCabinetsForTier(design.cabinets, cabTier, market.humid);
  const nextPlacements = optimizePlacementsBrowserSafe(fp, design, market.code, furnMode, furnTargetLocal, nextCabinets);

  return {
    ...structuredClone(design),
    market: market.code,
    tiling: nextTiling,
    ...(nextCabinets ? { cabinets: nextCabinets } : {}),
    placements: nextPlacements,
    themeMeta: {
      themeId: design.themeMeta?.themeId ?? "cream_wood",
      ...design.themeMeta,
      ceilingStyle: HARD_DECOR_SPEC[hardTier].ceilingStyle,
      ceilingCoveLight: hardTier >= 1,
    },
  };
}

/** Compute the slider range (min economy floor, standard midpoint, max premium ceiling) for a design. */
export function getBudgetSandboxBounds(
  design: Design,
  marketCode?: string,
  explicitFp?: Floorplan,
): BudgetSandboxBounds {
  const code = (marketCode ?? design.market ?? "SG").toUpperCase();
  const market = findMarket(code) ?? MARKETS[0];
  const fp = resolveThemeFloorplan(design, explicitFp);

  const currentCost = computeThemeCostBreakdown(design, market.code, undefined, fp);
  const ecoDesign = buildTierDesign(design, fp, market.code, 0, 0, 0, "save");
  const ecoCost = computeThemeCostBreakdown(ecoDesign, market.code, HARD_DECOR_SPEC[0].baseCny, fp);

  const stdDesign = buildTierDesign(design, fp, market.code, 1, 1, 1, "current");
  const stdCost = computeThemeCostBreakdown(stdDesign, market.code, HARD_DECOR_SPEC[1].baseCny, fp);

  const premDesign = buildTierDesign(design, fp, market.code, 2, 2, 2, "premium");
  const premCost = computeThemeCostBreakdown(premDesign, market.code, HARD_DECOR_SPEC[2].baseCny, fp);

  const minLocal = r2(Math.min(ecoCost.totalLocal, stdCost.totalLocal, premCost.totalLocal));
  const maxLocal = r2(Math.max(ecoCost.totalLocal, stdCost.totalLocal, premCost.totalLocal));
  const standardLocal = r2(Math.min(maxLocal, Math.max(minLocal, stdCost.totalLocal)));

  return {
    market: market.code,
    currency: market.currency,
    currentLocal: currentCost.totalLocal,
    minLocal,
    maxLocal,
    economyLocal: minLocal,
    standardLocal,
    premiumLocal: maxLocal,
  };
}

/**
 * Deterministic budget slider optimizer:
 * Balances hard-decor finish, tile grade/size, custom cabinet board/hardware tier, and furniture variants
 * to fit a homeowner's exact target budget (or Economy / Standard / Premium preset) with clear trade-off explanations.
 */
export function optimizeForBudget(
  design: Design,
  targetBudget: BudgetTier | number,
  marketCode?: string,
  explicitFp?: Floorplan,
): BudgetSandboxResult {
  const code = (marketCode ?? design.market ?? "SG").toUpperCase();
  const market = findMarket(code) ?? MARKETS[0];
  const fp = resolveThemeFloorplan(design, explicitFp);
  const bounds = getBudgetSandboxBounds(design, market.code, fp);
  const originalCost = computeThemeCostBreakdown(design, market.code, undefined, fp);

  const targetLocal =
    targetBudget === "economy"
      ? bounds.economyLocal
      : targetBudget === "standard"
        ? bounds.standardLocal
        : targetBudget === "premium"
          ? bounds.premiumLocal
          : Math.max(1, r2(targetBudget));

  const tier: BudgetTier =
    typeof targetBudget === "string"
      ? targetBudget
      : targetLocal <= bounds.minLocal + (bounds.maxLocal - bounds.minLocal) * 0.33
        ? "economy"
        : targetLocal >= bounds.minLocal + (bounds.maxLocal - bounds.minLocal) * 0.72
          ? "premium"
          : "standard";

  const hasCabinets = Boolean(design.cabinets?.items?.length);
  const cabLevels: TierLevel[] = hasCabinets ? [0, 1, 2] : [0];

  type Candidate = {
    hardTier: TierLevel;
    tilingTier: TierLevel;
    cabTier: TierLevel;
    design: Design;
    cost: ReturnType<typeof computeThemeCostBreakdown>;
    qualityScore: number;
  };

  const candidates: Candidate[] = [];

  if (targetBudget === "economy") {
    const d = buildTierDesign(design, fp, market.code, 0, 0, 0, "save");
    const cost = computeThemeCostBreakdown(d, market.code, HARD_DECOR_SPEC[0].baseCny, fp);
    candidates.push({ hardTier: 0, tilingTier: 0, cabTier: 0, design: d, cost, qualityScore: 0 });
  } else if (targetBudget === "premium") {
    const d = buildTierDesign(design, fp, market.code, 2, 2, hasCabinets ? 2 : 0, "premium");
    const cost = computeThemeCostBreakdown(d, market.code, HARD_DECOR_SPEC[2].baseCny, fp);
    candidates.push({
      hardTier: 2,
      tilingTier: 2,
      cabTier: hasCabinets ? 2 : 0,
      design: d,
      cost,
      qualityScore: 100,
    });
  } else {
    // Evaluate coordinated tier ladders & allocate remaining budget to furniture variants
    const ladders: [TierLevel, TierLevel, TierLevel][] = [
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 2, 1],
      [2, 2, 1],
      [2, 2, 2],
    ];
    for (const [h, t, cRaw] of ladders) {
      const c: TierLevel = cabLevels.includes(cRaw) ? cRaw : 0;
      const baseD = buildTierDesign(design, fp, market.code, h, t, c, "current");
      const baseCost = computeThemeCostBreakdown(baseD, market.code, HARD_DECOR_SPEC[h].baseCny, fp);
      const nonFurn = baseCost.hardDecorLocal + baseCost.tilingLocal + baseCost.cabinetsLocal + baseCost.mepLocal;
      const remForFurn = Math.max(0, targetLocal - nonFurn);

      const finalD = design.placements.length
        ? buildTierDesign(
            design,
            fp,
            market.code,
            h,
            t,
            c,
            remForFurn <= 0 ? "save" : "fit",
            remForFurn > 0 ? remForFurn : undefined,
          )
        : baseD;
      const cost = computeThemeCostBreakdown(finalD, market.code, HARD_DECOR_SPEC[h].baseCny, fp);
      const qualityScore = h * 15 + t * 25 + c * 25 + (cost.furnitureLocal / Math.max(1, bounds.maxLocal)) * 35;
      candidates.push({ hardTier: h, tilingTier: t, cabTier: c, design: finalD, cost, qualityScore });
    }
  }

  // Pick the highest-quality candidate within target budget; if none fits, pick the lowest-cost option
  const fitting = candidates.filter((c) => c.cost.totalLocal <= targetLocal + 1);
  const chosen = fitting.length
    ? fitting.sort((a, b) => b.cost.totalLocal - a.cost.totalLocal || b.qualityScore - a.qualityScore)[0]
    : candidates.sort((a, b) => a.cost.totalLocal - b.cost.totalLocal)[0];

  const reachedTarget = chosen.cost.totalLocal <= targetLocal + 1;
  const deltaLocal = r2(chosen.cost.totalLocal - originalCost.totalLocal);

  // Build transparent category-by-category trade-off list
  const tradeoffs: BudgetTradeoffItem[] = [];
  const c = market.currency;

  const hardDelta = r2(chosen.cost.hardDecorLocal - originalCost.hardDecorLocal);
  tradeoffs.push({
    category: "hard_decor",
    action: hardDelta < -50 ? "downgrade" : hardDelta > 50 ? "upgrade" : "keep",
    beforeLabel: tr("Current wall & ceiling finish", "当前顶墙基装", "目前頂牆基裝", "現在の壁・天井仕上げ"),
    afterLabel: HARD_DECOR_SPEC[chosen.hardTier].label,
    deltaLocal: hardDelta,
    reason:
      hardDelta < -50
        ? tr(
            `Simplified ceiling/wall finish to save ${c} ${Math.round(Math.abs(hardDelta)).toLocaleString("en")} without losing floor space.`,
            `简化吊顶与墙面造型，省下 ${c} ${Math.round(Math.abs(hardDelta)).toLocaleString("en")}，同时保留净层高。`,
            `簡化假天花同牆面造型，慳返 ${c} ${Math.round(Math.abs(hardDelta)).toLocaleString("en")}，同時保留淨樓底高度。`,
            `天井・壁の造作を簡素化し、空間を保ちながら ${c} ${Math.round(Math.abs(hardDelta)).toLocaleString("en")} 節約。`,
          )
        : hardDelta > 50
          ? tr(
              `Upgraded ceiling profile & wall finish (+${c} ${Math.round(hardDelta).toLocaleString("en")}) for stronger spatial depth.`,
              `升级吊顶层次与墙面肌理（+${c} ${Math.round(hardDelta).toLocaleString("en")}），显著提升精装质感。`,
              `升級假天花層次與牆面肌理（+${c} ${Math.round(hardDelta).toLocaleString("en")}），明顯提升精裝質感。`,
              `天井意匠と壁仕上げをアップグレード（+${c} ${Math.round(hardDelta).toLocaleString("en")}）。`,
            )
          : tr("Kept hard-decor allowance balanced for this tier.", "保持当前顶墙基装档次不变。", "維持目前頂牆基裝檔次不變。", "内装グレードは現行を維持しました。"),
  });

  const tileDelta = r2(chosen.cost.tilingLocal - originalCost.tilingLocal);
  tradeoffs.push({
    category: "tiling",
    action: tileDelta < -50 ? "downgrade" : tileDelta > 50 ? "upgrade" : "keep",
    beforeLabel: tr("Current tile & flooring spec", "当前铺砖与地板规格", "目前鋪磚與地板規格", "現在のタイル・床仕様"),
    afterLabel: TILING_TIER_LABEL[chosen.tilingTier],
    deltaLocal: tileDelta,
    reason:
      tileDelta < -50
        ? tr(
            `Switched to lower-wastage standard tile size (${TIER_NAME[chosen.tilingTier]}), cutting material + install cost by ${c} ${Math.round(Math.abs(tileDelta)).toLocaleString("en")}.`,
            `调整为更省损耗的常规砖尺寸，瓷砖主材与铺贴人工合计省 ${c} ${Math.round(Math.abs(tileDelta)).toLocaleString("en")}。`,
            `調整做更慳損耗嘅常規磚尺寸，主材連人工合計慳 ${c} ${Math.round(Math.abs(tileDelta)).toLocaleString("en")}。`,
            `ロスを抑えた定尺タイルへ変更し、材工で ${c} ${Math.round(Math.abs(tileDelta)).toLocaleString("en")} 削減しました。`,
          )
        : tileDelta > 50
          ? tr(
              `Upgraded to larger-format seamless tiles / hardwood tone (+${c} ${Math.round(tileDelta).toLocaleString("en")}).`,
              `升级为大规格通铺砖与胡桃木地板（+${c} ${Math.round(tileDelta).toLocaleString("en")}），接缝更少。`,
              `升級做大規格通鋪磚與胡桃木地板（+${c} ${Math.round(tileDelta).toLocaleString("en")}），接縫更少。`,
              `大判シームレスタイル・上位フローリングへアップグレード（+${c} ${Math.round(tileDelta).toLocaleString("en")}）。`,
            )
          : tr("Kept existing tiling grade and sizing.", "保持当前铺砖规格不变。", "維持目前鋪磚規格不變。", "タイル・床のグレードを維持しました。"),
  });

  if (hasCabinets) {
    const cabDelta = r2(chosen.cost.cabinetsLocal - originalCost.cabinetsLocal);
    tradeoffs.push({
      category: "cabinets",
      action: cabDelta < -50 ? "downgrade" : cabDelta > 50 ? "upgrade" : "keep",
      beforeLabel: cabinetTierSummary(design.cabinets),
      afterLabel: cabinetTierSummary(chosen.design.cabinets),
      deltaLocal: cabDelta,
      reason:
        cabDelta < -50
          ? tr(
              `Adjusted board/hardware tier (${market.humid ? "kept moisture-resistant plywood in wet kitchen zones" : "ENF particle board + soft-close DTC"}) — saved ${c} ${Math.round(Math.abs(cabDelta)).toLocaleString("en")}.`,
              `优化定制柜板材与五金档次（${market.humid ? "湿热气候仍保留厨房防潮多层板" : "保留 ENF 环保基材 + 缓冲阻尼五金"}），省 ${c} ${Math.round(Math.abs(cabDelta)).toLocaleString("en")}。`,
              `優化訂造櫃板材同五金檔次（${market.humid ? "濕熱氣候仍保留廚房防潮多層板" : "保留 ENF 環保基材 + 緩衝阻尼五金"}），慳 ${c} ${Math.round(Math.abs(cabDelta)).toLocaleString("en")}。`,
              `板材・金物グレードを調整（${market.humid ? "多湿地域のキッチン下台は耐湿合板を維持" : "ENF基準・ソフトクローズ維持"}）し、${c} ${Math.round(Math.abs(cabDelta)).toLocaleString("en")} 節約。`,
            )
          : cabDelta > 50
            ? tr(
                `Upgraded custom cabinet doors & flagship hardware (+${c} ${Math.round(cabDelta).toLocaleString("en")}).`,
                `升级定制柜门板工艺与高端阻尼五金（+${c} ${Math.round(cabDelta).toLocaleString("en")}）。`,
                `升級訂造櫃門板工藝與高端阻尼五金（+${c} ${Math.round(cabDelta).toLocaleString("en")}）。`,
                `造作収納の扉仕様と上位金物へアップグレード（+${c} ${Math.round(cabDelta).toLocaleString("en")}）。`,
              )
            : tr("Kept custom cabinet board and hardware tier unchanged.", "保持当前定制柜板材与五金配置不变。", "維持目前訂造櫃板材與五金配置不變。", "造作収納の板材・金物グレードを維持しました。"),
    });
  }

  const furnDelta = r2(chosen.cost.furnitureLocal - originalCost.furnitureLocal);
  const furnSwaps = chosen.design.placements.filter((p) => {
    const orig = design.placements.find((q) => q.uid === p.uid);
    return orig && orig.itemId !== p.itemId;
  }).length;
  tradeoffs.push({
    category: "furniture",
    action: furnDelta < -50 ? "downgrade" : furnDelta > 50 ? "upgrade" : "keep",
    beforeLabel: tr(
      `${design.placements.length} current furniture item(s)`,
      `当前 ${design.placements.length} 件家具`,
      `目前 ${design.placements.length} 件傢俬`,
      `現在の家具 ${design.placements.length} 点`,
    ),
    afterLabel: tr(
      `${furnSwaps} item(s) swapped to fit budget`,
      `自动替换 ${furnSwaps} 件同品类家具`,
      `自動替換 ${furnSwaps} 件同品類傢俬`,
      `同カテゴリで ${furnSwaps} 点を入替`,
    ),
    deltaLocal: furnDelta,
    reason:
      furnSwaps > 0
        ? tr(
            `Swapped ${furnSwaps} furniture piece(s) to ${furnDelta < 0 ? "value" : "higher-grade"} equivalents while preserving seat count, bed size & walkway clearance (${furnDelta >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(furnDelta)).toLocaleString("en")}).`,
            `在保留座位数、床宽与通道净距的前提下替换 ${furnSwaps} 件家具（${furnDelta >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(furnDelta)).toLocaleString("en")}）。`,
            `喺保留座位數、床闊同通道淨距嘅前提下替換 ${furnSwaps} 件傢俬（${furnDelta >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(furnDelta)).toLocaleString("en")}）。`,
            `席数・ベッド幅・動線を保ちながら家具 ${furnSwaps} 点を入れ替えました（${furnDelta >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(furnDelta)).toLocaleString("en")}）。`,
          )
        : tr(
            "Kept all existing furniture selections unchanged.",
            "保持现有家具选品不变。",
            "維持現有傢俬選品不變。",
            "既存の家具選定は変更していません。",
          ),
  });

  const explain: I18n[] = [
    reachedTarget
      ? tr(
          `Target ${c} ${Math.round(targetLocal).toLocaleString("en")} reached → optimized plan is ${c} ${Math.round(chosen.cost.totalLocal).toLocaleString("en")} (${deltaLocal >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(deltaLocal)).toLocaleString("en")} vs current).`,
          `已贴合目标预算 ${c} ${Math.round(targetLocal).toLocaleString("en")} → 优化后整屋约 ${c} ${Math.round(chosen.cost.totalLocal).toLocaleString("en")}（较当前 ${deltaLocal >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(deltaLocal)).toLocaleString("en")}）。`,
          `已貼合目標預算 ${c} ${Math.round(targetLocal).toLocaleString("en")} → 優化後整屋約 ${c} ${Math.round(chosen.cost.totalLocal).toLocaleString("en")}（較目前 ${deltaLocal >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(deltaLocal)).toLocaleString("en")}）。`,
          `目標予算 ${c} ${Math.round(targetLocal).toLocaleString("en")} を達成 → 最適化後 ${c} ${Math.round(chosen.cost.totalLocal).toLocaleString("en")}（現在比 ${deltaLocal >= 0 ? "+" : "-"}${c} ${Math.round(Math.abs(deltaLocal)).toLocaleString("en")}）。`,
        )
      : tr(
          `Target ${c} ${Math.round(targetLocal).toLocaleString("en")} is below the minimum feasible whole-home floor (${c} ${Math.round(bounds.minLocal).toLocaleString("en")}); showing the lowest-cost economy configuration.`,
          `目标预算 ${c} ${Math.round(targetLocal).toLocaleString("en")} 低于当前户型最低可行底线（${c} ${Math.round(bounds.minLocal).toLocaleString("en")}），已为您输出最低经济配置。`,
          `目標預算 ${c} ${Math.round(targetLocal).toLocaleString("en")} 低過目前戶型最低可行底線（${c} ${Math.round(bounds.minLocal).toLocaleString("en")}），已為您輸出最低經濟配置。`,
          `目標予算 ${c} ${Math.round(targetLocal).toLocaleString("en")} は最低構成ライン（${c} ${Math.round(bounds.minLocal).toLocaleString("en")}）を下回るため、最安エコノミー構成を提示しています。`,
        ),
    ...tradeoffs.map((t) => t.reason),
  ];

  return {
    market: market.code,
    currency: market.currency,
    tier,
    targetBudgetLocal: targetLocal,
    originalTotalLocal: originalCost.totalLocal,
    optimizedTotalLocal: chosen.cost.totalLocal,
    deltaLocal,
    reachedTarget,
    minPossibleLocal: bounds.minLocal,
    maxPossibleLocal: bounds.maxLocal,
    breakdown: chosen.cost,
    design: chosen.design,
    tradeoffs,
    explain,
  };
}
