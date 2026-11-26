// Stage 11: Deterministic Wall Demolition & New-Wall Reconstruction Engine (Red/Blue Plan)
// Includes strict Load-Bearing Safety Lock, exact rubble bag & haulage calculations,
// masonry/light-partition/glass material takeoffs, plastering areas, and market-aware cost ranges.
import { tr } from "../electric/labels";
import { findMarket, MARKETS } from "../markets";
import type { Floorplan, I18n, Pt, WallClue } from "../types";
import type {
  DemolitionSafetyIssue,
  DemolitionSummary,
  WallEditKind,
  WallMaterial,
  WallModification,
} from "./types";

export const WALL_EDIT_KIND_LABEL: Record<WallEditKind, I18n> = {
  demolish: tr("Demolish (Red)", "拆除墙体（红色）", "拆除牆體（紅色）", "解体撤去壁（赤）"),
  build_new: tr("Build New (Blue)", "新建墙体（蓝色）", "新建牆體（藍色）", "新設間仕切り壁（青）"),
};

export const WALL_MATERIAL_LABEL: Record<WallMaterial, I18n> = {
  brick: tr("AAC block / light brick", "轻质砖 / 加气块砌墙", "輕質磚 / 加氣塊砌牆", "軽量ブロック・レンガ壁"),
  light_partition: tr("Steel-stud gypsum partition", "轻钢龙骨双层石膏板隔墙", "輕鋼龍骨雙層石膏板隔牆", "LGS軽量鉄骨石膏ボード壁"),
  glass_partition: tr("Slim-frame tempered glass partition", "极窄黑框长虹/钢化玻璃隔断", "極窄黑框長虹/鋼化玻璃間隔", "スリムフレーム強化ガラス間仕切り"),
};

/** Labor & disposal cost multiplier by destination market relative to Mainland/CNY baseline. */
export const MARKET_RENO_LABOR_MULT: Record<string, number> = {
  CN: 1.0,
  SG: 2.35,
  MY: 1.15,
  AU: 3.1,
  JP: 2.6,
  HK: 2.8,
  US: 3.25,
  AE: 1.95,
};

const DEMOLISH_CNY_M2: Record<WallMaterial, number> = {
  brick: 115,
  light_partition: 75,
  glass_partition: 65,
};

const NEW_WALL_CNY_M2: Record<WallMaterial, number> = {
  brick: 260,
  light_partition: 195,
  glass_partition: 680,
};

const PLASTERING_CNY_M2 = 72; // double-sided cement/gypsum render + alkali-resistant fiberglass mesh
const RUBBLE_SWELL_FACTOR = 1.35; // broken masonry bulks up by ~35%
const BAGS_PER_LOOSE_M3 = 36; // ~25kg woven rubble bags per loose m³
const BAGS_PER_TRUCK_TRIP = 80; // standard light-truck / permit haulage trip
const RUBBLE_BAG_LABOR_CNY = 12; // bagging & elevator carry-down
const HAULAGE_TRIP_CNY = 480; // licensed disposal truck trip

const r2 = (n: number) => Math.round(n * 100) / 100;

export function wallLengthM(w: Pick<WallModification, "p1" | "p2">): number {
  return Math.hypot(w.p2.x - w.p1.x, w.p2.z - w.p1.z);
}

/** Distance from point p to segment (a, b). */
function pointToSegmentDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function segmentsNear(a1: Pt, a2: Pt, b1: Pt, b2: Pt, tolM = 0.25): boolean {
  const midA = { x: (a1.x + a2.x) / 2, z: (a1.z + a2.z) / 2 };
  const midB = { x: (b1.x + b2.x) / 2, z: (b1.z + b2.z) / 2 };
  return (
    pointToSegmentDist(midA, b1, b2) <= tolM ||
    pointToSegmentDist(midB, a1, a2) <= tolM
  );
}

/** Strict Load-Bearing Safety Lock check for a single wall modification. */
export function canDemolishWall(wall: WallModification): { allowed: boolean; reason?: I18n } {
  if (wall.kind !== "demolish") return { allowed: true };
  if (wall.isLoadBearing) {
    return {
      allowed: false,
      reason: tr(
        `SAFETY LOCK: Wall "${wall.label || wall.id}" is marked load-bearing (${wall.thicknessMm}mm). Demolishing structural shear/bearing walls is strictly prohibited without licensed structural engineer approval.`,
        `安全锁拦截：墙体「${wall.label || wall.id}」（厚 ${wall.thicknessMm}mm）标记为承重/剪力墙，严禁擅自拆除！如确需局部开洞，须先取得物业与持牌结构工程师审批。`,
        `安全鎖攔截：牆體「${wall.label || wall.id}」（厚 ${wall.thicknessMm}mm）標記為承重/剪力牆，嚴禁擅自拆除！如確需局部開洞，須先取得物業與持牌結構工程師審批。`,
        `安全ロック：壁「${wall.label || wall.id}」（厚${wall.thicknessMm}mm）は耐力壁／構造壁のため解体不可です。構造変更には構造設計士と管理組合の許可が必要です。`,
      ),
    };
  }
  return { allowed: true };
}

/** Check if a wall segment lies on the outer bounding envelope of the floorplan. */
function isNearPerimeter(w: WallModification, fp?: Floorplan): boolean {
  if (!fp) return false;
  const { minX, maxX, minZ, maxZ } = fp.bounds;
  const tol = 0.12;
  const onLeft = Math.abs(w.p1.x - minX) < tol && Math.abs(w.p2.x - minX) < tol;
  const onRight = Math.abs(w.p1.x - maxX) < tol && Math.abs(w.p2.x - maxX) < tol;
  const onTop = Math.abs(w.p1.z - minZ) < tol && Math.abs(w.p2.z - minZ) < tol;
  const onBot = Math.abs(w.p1.z - maxZ) < tol && Math.abs(w.p2.z - maxZ) < tol;
  return onLeft || onRight || onTop || onBot;
}

/**
 * Evaluate all red (demolish) & blue (build_new) wall modifications:
 * - Enforces Load-Bearing Safety Lock (blocks removing structural bearing walls)
 * - Flags proximity to imported floorplan structural clues or exterior perimeter walls
 * - Computes exact demolition area, rubble bags, haulage trips, new wall areas, plastering, and market-aware cost range.
 */
export function evaluateDemolition(
  walls: WallModification[],
  opts: { fp?: Floorplan & { wallClues?: WallClue[] }; marketCode?: string } = {},
): DemolitionSummary {
  const market = findMarket(opts.marketCode ?? "SG") ?? MARKETS[0];
  const laborMult = MARKET_RENO_LABOR_MULT[market.code] ?? 2.0;
  const wallClues = opts.fp?.wallClues ?? [];

  const issues: DemolitionSafetyIssue[] = [];
  const blockedWallIds: string[] = [];

  let validDemolishCount = 0;
  let newWallCount = 0;
  let demolishLengthM = 0;
  let demolishAreaM2 = 0;
  let rubbleVolumeM3 = 0;
  let newWallLengthM = 0;
  let newWallAreaM2 = 0;
  const newWallByMaterialM2: Record<WallMaterial, number> = {
    brick: 0,
    light_partition: 0,
    glass_partition: 0,
  };
  let plasteringAreaM2 = 0;
  let demolitionCostCny = 0;
  let newWallCostCny = 0;

  for (const w of walls) {
    const len = wallLengthM(w);
    if (len < 0.05) continue;
    const area = len * Math.max(0.5, w.heightM);
    const thickM = Math.max(0.04, w.thicknessMm / 1000);

    if (w.kind === "demolish") {
      const check = canDemolishWall(w);
      if (!check.allowed) {
        blockedWallIds.push(w.id);
        issues.push({
          wallId: w.id,
          level: "blocked",
          code: "LOAD_BEARING_BLOCKED",
          message: check.reason!,
        });
        // Blocked load-bearing walls are NEVER included in executable demolition takeoff
        continue;
      }

      // Heuristic structural warnings for non-marked walls
      if (wallClues.some((c) => segmentsNear(w.p1, w.p2, c.a, c.b, 0.28))) {
        issues.push({
          wallId: w.id,
          level: "warn",
          code: "STRUCTURAL_CLUE_NEARBY",
          message: tr(
            `Wall "${w.label || w.id}" overlaps a thick/structural wall clue on the blueprint. Verify with management before cutting.`,
            `墙体「${w.label || w.id}」与原始户型图加粗/疑似承重墙线索重合，动工前务必核对物业建筑结构图。`,
            `牆體「${w.label || w.id}」與原始戶型圖加粗/疑似承重牆線索重合，動工前務必核對物業建築結構圖。`,
            `壁「${w.label || w.id}」は図面上の構造壁ヒント付近にあります。施工前に管理組合の竣工図で確認してください。`,
          ),
        });
      } else if (isNearPerimeter(w, opts.fp)) {
        issues.push({
          wallId: w.id,
          level: "warn",
          code: "EXTERIOR_WALL_RISK",
          message: tr(
            `Wall "${w.label || w.id}" sits on the exterior envelope. Exterior/party walls usually cannot be removed.`,
            `墙体「${w.label || w.id}」位于外立面或分户墙边界，通常严禁拆除或外扩，请向物业确认。`,
            `牆體「${w.label || w.id}」位於外立面或分戶牆邊界，通常嚴禁拆除或外擴，請向物業確認。`,
            `壁「${w.label || w.id}」は外周・戸境壁ライン上にあります。撤去不可の場合が多いため事前確認が必要です。`,
          ),
        });
      }

      validDemolishCount++;
      demolishLengthM += len;
      demolishAreaM2 += area;
      const matFactor = w.material === "brick" ? 1.0 : w.material === "light_partition" ? 0.55 : 0.35;
      rubbleVolumeM3 += area * thickM * RUBBLE_SWELL_FACTOR * matFactor;
      demolitionCostCny += area * DEMOLISH_CNY_M2[w.material] * (w.thicknessMm >= 180 ? 1.25 : 1.0);
    } else {
      newWallCount++;
      newWallLengthM += len;
      newWallAreaM2 += area;
      newWallByMaterialM2[w.material] += area;
      newWallCostCny += area * NEW_WALL_CNY_M2[w.material];

      if (w.material === "brick") {
        // Both faces plastered + steel mesh tie-in to existing masonry
        plasteringAreaM2 += area * 2;
      } else if (w.material === "light_partition") {
        // Both faces gypsum joint-tape & skim coat (counted at 0.75 plastering equivalent)
        plasteringAreaM2 += area * 1.5;
      } else {
        issues.push({
          wallId: w.id,
          level: "info",
          code: "GLASS_ACOUSTIC_NOTE",
          message: tr(
            `Glass partition "${w.label || w.id}" (${r2(area)} m²): specify 8+8mm laminated or 3C tempered glass with acoustic perimeter gaskets.`,
            `新建玻璃隔断「${w.label || w.id}」（${r2(area)} ㎡）：建议选用 3C 认证钢化/夹胶玻璃并加装隔音胶条。`,
            `新建玻璃間隔「${w.label || w.id}」（${r2(area)} ㎡）：建議選用 3C 認證鋼化/夾膠玻璃並加裝隔音膠條。`,
            `ガラス間仕切り「${w.label || w.id}」（${r2(area)} ㎡）：合わせガラスまたは強化ガラス＋遮音パッキンを推奨します。`,
          ),
        });
      }
    }
  }

  const rubbleBags = rubbleVolumeM3 > 0 ? Math.max(1, Math.ceil(rubbleVolumeM3 * BAGS_PER_LOOSE_M3)) : 0;
  const haulageTrips = rubbleBags > 0 ? Math.max(1, Math.ceil(rubbleBags / BAGS_PER_TRUCK_TRIP)) : 0;
  const rubbleHaulageCostCny = r2(rubbleBags * RUBBLE_BAG_LABOR_CNY + haulageTrips * HAULAGE_TRIP_CNY);
  const plasteringCostCny = r2(plasteringAreaM2 * PLASTERING_CNY_M2);

  demolitionCostCny = r2(demolitionCostCny);
  newWallCostCny = r2(newWallCostCny);
  const totalCostCny = r2(demolitionCostCny + rubbleHaulageCostCny + newWallCostCny + plasteringCostCny);

  // Market-adjusted local range (±15% site & disposal permit variance)
  const marketAdjustedCny = totalCostCny * laborMult;
  const lowLocal = r2(marketAdjustedCny * 0.85 * market.perCny);
  const highLocal = r2(marketAdjustedCny * 1.15 * market.perCny);

  const explain: I18n[] = [];
  if (blockedWallIds.length > 0) {
    explain.push(
      tr(
        `${blockedWallIds.length} load-bearing wall(s) blocked by Safety Lock and excluded from demolition takeoff.`,
        `安全锁已拦截 ${blockedWallIds.length} 道承重墙拆除请求，未计入可执行拆墙工程量。`,
        `安全鎖已攔截 ${blockedWallIds.length} 道承重牆拆除請求，未計入可執行拆牆工程量。`,
        `安全ロックにより耐力壁 ${blockedWallIds.length} 件の解体をブロックし、積算から除外しました。`,
      ),
    );
  }
  if (validDemolishCount > 0) {
    explain.push(
      tr(
        `Demolition: ${validDemolishCount} wall(s), ${r2(demolishAreaM2)} m² → ~${rubbleBags} rubble bags (${r2(rubbleVolumeM3)} m³ loose) & ${haulageTrips} haulage trip(s).`,
        `拆墙工程：${validDemolishCount} 道非承重墙共 ${r2(demolishAreaM2)} ㎡ → 预估建渣 ${rubbleBags} 袋（虚方 ${r2(rubbleVolumeM3)} m³），需清运 ${haulageTrips} 车次。`,
        `拆牆工程：${validDemolishCount} 道非承重牆共 ${r2(demolishAreaM2)} ㎡ → 預估建渣 ${rubbleBags} 袋（虛方 ${r2(rubbleVolumeM3)} m³），需清運 ${haulageTrips} 車次。`,
        `解体工事：非耐力壁 ${validDemolishCount} 箇所（${r2(demolishAreaM2)} ㎡）→ 廃材約 ${rubbleBags} 袋（${r2(rubbleVolumeM3)} m³）・搬出 ${haulageTrips} 台分。`,
      ),
    );
  }
  if (newWallCount > 0) {
    explain.push(
      tr(
        `New partitions: ${newWallCount} wall(s), ${r2(newWallAreaM2)} m² (Brick ${r2(newWallByMaterialM2.brick)} / Light ${r2(newWallByMaterialM2.light_partition)} / Glass ${r2(newWallByMaterialM2.glass_partition)} m²) + ${r2(plasteringAreaM2)} m² plastering & mesh.`,
        `新建墙体：${newWallCount} 道共 ${r2(newWallAreaM2)} ㎡（轻质砖 ${r2(newWallByMaterialM2.brick)} / 龙骨隔墙 ${r2(newWallByMaterialM2.light_partition)} / 玻璃隔断 ${r2(newWallByMaterialM2.glass_partition)} ㎡）+ 双面挂网抹灰 ${r2(plasteringAreaM2)} ㎡。`,
        `新建牆體：${newWallCount} 道共 ${r2(newWallAreaM2)} ㎡（輕質磚 ${r2(newWallByMaterialM2.brick)} / 龍骨隔牆 ${r2(newWallByMaterialM2.light_partition)} / 玻璃間隔 ${r2(newWallByMaterialM2.glass_partition)} ㎡）+ 雙面掛網批盪 ${r2(plasteringAreaM2)} ㎡。`,
        `新設壁：${newWallCount} 箇所・計 ${r2(newWallAreaM2)} ㎡（ブロック ${r2(newWallByMaterialM2.brick)} / LGS ${r2(newWallByMaterialM2.light_partition)} / ガラス ${r2(newWallByMaterialM2.glass_partition)} ㎡）＋下地左官 ${r2(plasteringAreaM2)} ㎡。`,
      ),
    );
  }
  if (totalCostCny > 0) {
    explain.push(
      tr(
        `Estimated ${market.name.en} range: ${market.currency} ${Math.round(lowLocal).toLocaleString("en")}–${Math.round(highLocal).toLocaleString("en")} (labor index ${laborMult}×, base ¥${Math.round(totalCostCny).toLocaleString("en")}).`,
        `${market.name["zh-Hans"]}市场参考价区间：${market.currency} ${Math.round(lowLocal).toLocaleString("en")}–${Math.round(highLocal).toLocaleString("en")}（人工系数 ${laborMult}×，基准 ¥${Math.round(totalCostCny).toLocaleString("en")}）。`,
        `${market.name["zh-Hant"]}市場參考價區間：${market.currency} ${Math.round(lowLocal).toLocaleString("en")}–${Math.round(highLocal).toLocaleString("en")}（人工系數 ${laborMult}×，基準 ¥${Math.round(totalCostCny).toLocaleString("en")}）。`,
        `${market.name.ja}施工目安：${market.currency} ${Math.round(lowLocal).toLocaleString("en")}〜${Math.round(highLocal).toLocaleString("en")}（労務係数 ${laborMult}×）。`,
      ),
    );
  }

  return {
    validDemolishCount,
    blockedLoadBearingCount: blockedWallIds.length,
    blockedWallIds,
    newWallCount,
    demolishLengthM: r2(demolishLengthM),
    demolishAreaM2: r2(demolishAreaM2),
    rubbleVolumeM3: r2(rubbleVolumeM3),
    rubbleBags,
    haulageTrips,
    newWallLengthM: r2(newWallLengthM),
    newWallAreaM2: r2(newWallAreaM2),
    newWallByMaterialM2: {
      brick: r2(newWallByMaterialM2.brick),
      light_partition: r2(newWallByMaterialM2.light_partition),
      glass_partition: r2(newWallByMaterialM2.glass_partition),
    },
    plasteringAreaM2: r2(plasteringAreaM2),
    demolitionCostCny,
    rubbleHaulageCostCny,
    newWallCostCny,
    plasteringCostCny,
    totalCostCny,
    lowLocal,
    highLocal,
    currency: market.currency,
    issues,
    explain,
  };
}
