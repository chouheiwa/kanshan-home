// Stage 8 + Villa Stage A: Multi-level floorplan switcher, level scoping helpers,
// gross floor area rollup, duplex templates & vertical plumbing/electrical riser alignment verification.
import { tr } from "../electric/labels";
import { centroid } from "../geometry";
import { pointInPolygon } from "../layout";
import { boundsOf } from "../presets";
import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import { ROOM_KIND_VALUES, type Door, type Floorplan, type Household, type I18n, type Placement, type Pt, type Room, type UtilityPoint } from "../types";
import { computeStairGeometry } from "./stairs";
import {
  BUILDING_TYPES,
  EXTERIOR_FEATURE_KINDS,
  LEVEL_VIEW_MODES,
  ROOF_MATERIALS,
  ROOF_STYLES,
  STAIR_KINDS,
  STAIR_MATERIALS,
  type BuildingType,
  type ExteriorFeature,
  type ExteriorFeatureKind,
  type FloorLevel,
  type LevelRollupItem,
  type LevelViewMode,
  type LevelsSettings,
  type MultiLevelSummary,
  type RiserAlignmentIssue,
  type RiserAlignmentReport,
  type RoofMaterial,
  type RoofSpec,
  type RoofStyle,
  type StairKind,
  type StairMaterial,
  type StairSpec,
  type VoidPolygon,
  type WindowOpening,
} from "./types";

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

const WET_ROOM_KINDS = new Set<Room["kind"]>(["bathroom", "kitchen", "balcony", "laundry"]);

/** Return effective levelIndex (defaults to 0 for single-level backward compatibility). */
export function getEffectiveLevelIndex(item: { levelIndex?: number }): number {
  return item.levelIndex ?? 0;
}

/** Return placements belonging to a specific floor level. */
export function filterPlacementsForLevel(placements: Placement[], levelIndex: number): Placement[] {
  return placements.filter((p) => getEffectiveLevelIndex(p) === levelIndex);
}

/** Return custom cabinets belonging to a specific floor level. */
export function filterCabinetsForLevel(
  cabinets: CabinetSettings | CabinetSpec[] | undefined,
  levelIndex: number,
): CabinetSpec[] {
  const list = Array.isArray(cabinets) ? cabinets : (cabinets?.items ?? []);
  return list.filter((c) => getEffectiveLevelIndex(c) === levelIndex);
}

/**
 * Compute all blocked 2D floor polygons on `levelIndex` where furniture/cabinets must NEVER be placed:
 * - Staircase footprints ascending from this level (`lvl.stairSpec`)
 * - Staircase arrival openings ascending from the level immediately below (`levelIndex - 1`)
 * - Explicit stairwell voids (`fromLevelIndex <= levelIndex <= toLevelIndex`)
 * - Explicit double-height atrium openings cutting through upper floor slabs (`fromLevelIndex < levelIndex <= toLevelIndex`)
 * - Rooms explicitly typed as `void` or `stairwell` on this level
 */
export function getBlockedFloorPolygonsForLevel(
  levels: LevelsSettings | undefined,
  levelIndex: number,
): Pt[][] {
  if (!levels?.enabled || !levels.levels.length) return [];
  const blocked: Pt[][] = [];

  for (const lvl of levels.levels) {
    if (lvl.stairSpec && (lvl.levelIndex === levelIndex || lvl.levelIndex === levelIndex - 1)) {
      const geo = computeStairGeometry(lvl.stairSpec, { ceilingHeightM: lvl.ceilingHeightM });
      if (geo.footprintPolygon.length >= 3) {
        blocked.push(geo.footprintPolygon);
      }
    }
    if (lvl.levelIndex === levelIndex && lvl.rooms?.length) {
      for (const r of lvl.rooms) {
        if ((r.kind === "void" || r.kind === "stairwell") && r.polygon.length >= 3) {
          blocked.push(r.polygon);
        }
      }
    }
  }

  for (const v of levels.voids ?? []) {
    if (v.polygon.length < 3) continue;
    const applies =
      v.kind === "stairwell"
        ? levelIndex >= v.fromLevelIndex && levelIndex <= v.toLevelIndex
        : levelIndex > v.fromLevelIndex && levelIndex <= v.toLevelIndex;
    if (applies) {
      blocked.push(v.polygon.map(([x, z]) => ({ x, z })));
    }
  }

  return blocked;
}

export function levelLabelForIndex(levelIndex: number): I18n {
  if (levelIndex < 0) {
    const n = Math.abs(levelIndex);
    return tr(`Basement B${n}`, `地下室 B${n}`, `地庫 B${n}`, `地下 B${n}F`);
  }
  const f = levelIndex + 1;
  if (f === 1) return tr("1F · Ground", "1F · 一层", "1F · 地下/一層", "1F・1階");
  if (f === 2) return tr("2F · Upper", "2F · 二层", "2F · 二層", "2F・2階");
  return tr(`${f}F · Level ${f}`, `${f}F · ${f}层`, `${f}F · ${f}層`, `${f}F・${f}階`);
}

/** Default single-level settings (100% backward compatible with existing Floorplan designs). */
export function defaultLevelsFromFloorplan(_fp: Floorplan, ceilingHeightM = 2.8): LevelsSettings {
  return {
    enabled: false,
    activeLevelIndex: 0,
    showStacked3D: true,
    levels: [
      {
        id: "lvl-0",
        levelIndex: 0,
        label: levelLabelForIndex(0),
        elevationM: 0,
        ceilingHeightM,
        slabThicknessM: 0.18,
      },
    ],
  };
}

/** Build a clean default staircase placed near the living/entry corner of a floorplan. */
export function defaultStairForFloorplan(
  fp: Floorplan,
  opts: { id?: string; kind?: StairKind; floorToFloorM?: number; hasHandrail?: boolean } = {},
): StairSpec {
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const anchor: Pt = living
    ? {
        x: round2(Math.min(...living.polygon.map((p) => p.x)) + 0.75),
        z: round2(Math.min(...living.polygon.map((p) => p.z)) + 0.6),
      }
    : { x: round2(fp.bounds.minX + 0.8), z: round2(fp.bounds.minZ + 0.8) };

  return {
    id: opts.id ?? "stair-1f",
    kind: opts.kind ?? "l_shaped",
    origin: anchor,
    rotationDeg: 0,
    widthM: 1.0,
    floorToFloorM: opts.floorToFloorM ?? 3.0,
    targetRiserMm: 168,
    treadDepthMm: 280,
    slabThicknessM: 0.18,
    landingDepthM: 1.0,
    turnDirection: "right",
    splitRatio: 0.5,
    hasHandrail: opts.hasHandrail ?? true,
    material: "oak_steel",
  };
}

/**
 * Create a realistic 2-level duplex (or 3-level villa + basement) template from a base Floorplan.
 * Upper level rooms align bathrooms vertically over ground-floor wet zones by default so riser checks start clean!
 */
export function createDuplexTemplate(
  fp: Floorplan,
  opts: { ceilingHeightM?: number; stairKind?: StairKind; includeBasement?: boolean } = {},
): LevelsSettings {
  const ceil = clamp(opts.ceilingHeightM ?? 2.8, 2.3, 4.0);
  const slab = 0.18;
  const floorToFloor = round2(ceil + slab);

  // Derive upper-level rooms from base rooms: keep bathrooms aligned, turn living/kitchen into master/family bedrooms
  const upperRooms: Room[] = fp.rooms.map((r, i) => {
    if (r.kind === "bathroom") {
      return {
        ...structuredClone(r),
        id: `f2-${r.id}`,
        name: tr(`2F ${r.name.en}`, `二层${r.name["zh-Hans"]}`, `二層${r.name["zh-Hant"]}`, `2F ${r.name.ja}`),
      };
    }
    if (r.kind === "balcony") {
      return {
        ...structuredClone(r),
        id: `f2-${r.id}`,
        name: tr("2F Terrace", "二层露台", "二層露台", "2F テラス"),
      };
    }
    if (r.kind === "kitchen") {
      return {
        ...structuredClone(r),
        id: `f2-${r.id}`,
        kind: "bedroom",
        name: tr("2F Study / Walk-in", "二层书房/衣帽间", "二層書房/衣帽間", "2F 書斎・WIC"),
      };
    }
    if (r.kind === "living") {
      return {
        ...structuredClone(r),
        id: `f2-${r.id}`,
        kind: "bedroom",
        name: tr("2F Master Suite", "二层主卧套房", "二層主人套房", "2F 主寝室スイート"),
      };
    }
    return {
      ...structuredClone(r),
      id: `f2-${r.id}`,
      name: tr(`2F Bedroom ${i + 1}`, `二层卧室 ${i + 1}`, `二層睡房 ${i + 1}`, `2F 寝室 ${i + 1}`),
    };
  });

  const levels: FloorLevel[] = [];

  if (opts.includeBasement) {
    const bRooms: Room[] = [
      {
        id: "b1-lounge",
        kind: "other",
        name: tr("Basement Media & Storage", "地下影音储物厅", "地庫影音儲物廳", "地下シアター・収納"),
        polygon: [
          { x: fp.bounds.minX, z: fp.bounds.minZ },
          { x: fp.bounds.maxX, z: fp.bounds.minZ },
          { x: fp.bounds.maxX, z: fp.bounds.maxZ },
          { x: fp.bounds.minX, z: fp.bounds.maxZ },
        ],
        area: round1((fp.bounds.maxX - fp.bounds.minX) * (fp.bounds.maxZ - fp.bounds.minZ)),
      },
    ];
    levels.push({
      id: "lvl--1",
      levelIndex: -1,
      label: levelLabelForIndex(-1),
      elevationM: round2(-floorToFloor),
      ceilingHeightM: ceil,
      slabThicknessM: slab,
      rooms: bRooms,
      doors: [],
      stairSpec: defaultStairForFloorplan(fp, { id: "stair-b1", kind: opts.stairKind ?? "l_shaped", floorToFloorM: floorToFloor }),
    });
  }

  levels.push({
    id: "lvl-0",
    levelIndex: 0,
    label: levelLabelForIndex(0),
    elevationM: 0,
    ceilingHeightM: ceil,
    slabThicknessM: slab,
    stairSpec: defaultStairForFloorplan(fp, { id: "stair-1f", kind: opts.stairKind ?? "l_shaped", floorToFloorM: floorToFloor }),
  });

  levels.push({
    id: "lvl-1",
    levelIndex: 1,
    label: levelLabelForIndex(1),
    elevationM: floorToFloor,
    ceilingHeightM: ceil,
    slabThicknessM: slab,
    rooms: upperRooms,
    doors: fp.doors.map((d) => ({ ...d, id: `f2-${d.id}` })),
  });

  return {
    enabled: true,
    activeLevelIndex: 0,
    showStacked3D: true,
    levels,
  };
}

/** Resolve the active level's rooms/doors as a standard Floorplan (100% backward-compatible). */
export function resolveLevelFloorplan(
  baseFp: Floorplan,
  levels?: LevelsSettings,
  levelIndex?: number,
): Floorplan {
  if (!levels?.enabled || !levels.levels.length) return baseFp;
  const idx = levelIndex ?? levels.activeLevelIndex;
  const lvl = levels.levels.find((l) => l.levelIndex === idx) ?? levels.levels[0];
  if (!lvl || (!lvl.rooms?.length && lvl.levelIndex === 0)) return baseFp;
  const rooms = lvl.rooms?.length ? lvl.rooms : baseFp.rooms;
  const doors = lvl.doors ?? (lvl.levelIndex === 0 ? baseFp.doors : []);
  return {
    ...baseFp,
    id: `${baseFp.id}#L${lvl.levelIndex}`,
    rooms,
    doors,
    bounds: boundsOf(rooms),
  };
}

function insetPt(p: Pt, center: Pt, ratio = 0.08): Pt {
  return { x: p.x + (center.x - p.x) * ratio, z: p.z + (center.z - p.z) * ratio };
}

/** True only when two rooms share actual interior overlap (ignoring shared wall boundary vertices). */
function roomsOverlap(a: Room, b: Room): boolean {
  const cA = centroid(a.polygon);
  const cB = centroid(b.polygon);
  if (pointInPolygon(cA, b.polygon) || pointInPolygon(cB, a.polygon)) return true;
  if (a.polygon.some((p) => pointInPolygon(insetPt(p, cA), b.polygon))) return true;
  if (b.polygon.some((p) => pointInPolygon(insetPt(p, cB), a.polygon))) return true;
  return false;
}

/**
 * Verify vertical plumbing/electrical riser alignment between adjacent floor levels.
 * Flags upper-floor wet zones (bathroom / kitchen / balcony) that sit over lower-floor dry zones.
 */
export function checkVerticalRiserAlignment(
  baseFp: Floorplan,
  levels?: LevelsSettings,
  utilityPoints?: UtilityPoint[],
): RiserAlignmentReport {
  if (!levels?.enabled || levels.levels.length < 2) {
    return {
      aligned: true,
      wetPairsChecked: 0,
      misalignedCount: 0,
      issues: [],
      summary: tr(
        "Single-level plan — no inter-floor vertical riser alignment required.",
        "单层户型，无需跨楼层立管对齐检查。",
        "單層戶型，無需跨樓層立管對齊檢查。",
        "単層プランのため階間パイプシャフト照合は不要です。",
      ),
    };
  }

  const sorted = [...levels.levels].sort((a, b) => a.levelIndex - b.levelIndex);
  const issues: RiserAlignmentIssue[] = [];
  let wetPairsChecked = 0;
  let misalignedCount = 0;

  const stackPoints = (utilityPoints ?? []).filter((u) => u.kind === "stack" || u.kind === "drain" || u.kind === "supply");

  for (let i = 0; i < sorted.length - 1; i++) {
    const lowerLvl = sorted[i];
    const upperLvl = sorted[i + 1];
    const lowerRooms = lowerLvl.rooms?.length ? lowerLvl.rooms : lowerLvl.levelIndex === 0 ? baseFp.rooms : [];
    const upperRooms = upperLvl.rooms?.length ? upperLvl.rooms : upperLvl.levelIndex === 0 ? baseFp.rooms : [];

    const lowerWet = lowerRooms.filter((r) => WET_ROOM_KINDS.has(r.kind));
    const upperWet = upperRooms.filter((r) => WET_ROOM_KINDS.has(r.kind));

    for (const uRoom of upperWet) {
      wetPairsChecked++;
      const uCenter = centroid(uRoom.polygon);
      let bestDist = Infinity;
      let bestLower: Room | undefined;
      let overlapsWet = false;

      for (const lRoom of lowerWet) {
        const lCenter = centroid(lRoom.polygon);
        const dist = Math.hypot(uCenter.x - lCenter.x, uCenter.z - lCenter.z);
        if (dist < bestDist) {
          bestDist = dist;
          bestLower = lRoom;
        }
        if (roomsOverlap(uRoom, lRoom)) overlapsWet = true;
      }

      // Also check distance to marked utility drain stacks on ground floor (if lower is level 0)
      if (lowerLvl.levelIndex === 0 && stackPoints.length) {
        for (const sp of stackPoints) {
          const dStack = Math.hypot(uCenter.x - sp.x, uCenter.z - sp.z);
          if (dStack < bestDist) bestDist = dStack;
          if (pointInPolygon(sp, uRoom.polygon)) overlapsWet = true;
        }
      }

      const horizontalOffsetM = Number.isFinite(bestDist) ? round2(bestDist) : 99;
      const underRoom = lowerRooms.find((r) => pointInPolygon(uCenter, r.polygon));

      if (overlapsWet && horizontalOffsetM <= 0.45) {
        issues.push({
          lowerLevelIndex: lowerLvl.levelIndex,
          upperLevelIndex: upperLvl.levelIndex,
          upperRoomId: uRoom.id,
          upperRoomName: uRoom.name,
          upperRoomKind: uRoom.kind,
          nearestLowerWetRoomId: bestLower?.id,
          nearestLowerWetRoomName: bestLower?.name,
          horizontalOffsetM,
          severity: "ok",
          message: tr(
            `${upperLvl.label.en} ${uRoom.name.en} aligns vertically with ${lowerLvl.label.en} wet riser (offset ${horizontalOffsetM} m).`,
            `${upperLvl.label["zh-Hans"]}「${uRoom.name["zh-Hans"]}」与${lowerLvl.label["zh-Hans"]}湿区立管垂直对齐（偏差 ${horizontalOffsetM} m）。`,
            `${upperLvl.label["zh-Hant"]}「${uRoom.name["zh-Hant"]}」與${lowerLvl.label["zh-Hant"]}濕區立管垂直對齊（偏差 ${horizontalOffsetM} m）。`,
            `${upperLvl.label.ja} ${uRoom.name.ja} は下階水回り立管と垂直一致（ずれ ${horizontalOffsetM} m）。`,
          ),
        });
      } else if (overlapsWet || horizontalOffsetM <= 1.2) {
        misalignedCount++;
        issues.push({
          lowerLevelIndex: lowerLvl.levelIndex,
          upperLevelIndex: upperLvl.levelIndex,
          upperRoomId: uRoom.id,
          upperRoomName: uRoom.name,
          upperRoomKind: uRoom.kind,
          nearestLowerWetRoomId: bestLower?.id,
          nearestLowerWetRoomName: bestLower?.name,
          horizontalOffsetM,
          severity: "warn",
          message: tr(
            `${upperLvl.label.en} ${uRoom.name.en} is offset ${horizontalOffsetM} m from ${lowerLvl.label.en} wet zone — requires horizontal branch pipe drop & ceiling soffit access.`,
            `${upperLvl.label["zh-Hans"]}「${uRoom.name["zh-Hans"]}」相对${lowerLvl.label["zh-Hans"]}湿区立管偏移 ${horizontalOffsetM} m，需在下层吊顶内做横支管找坡并留检修口。`,
            `${upperLvl.label["zh-Hant"]}「${uRoom.name["zh-Hant"]}」相對${lowerLvl.label["zh-Hant"]}濕區立管偏移 ${horizontalOffsetM} m，需喺下層假天花內做橫支管找坡並留檢修口。`,
            `${upperLvl.label.ja} ${uRoom.name.ja} は下階水回りから ${horizontalOffsetM} m ずれています。下階天井内の横引き配管勾配と点検口が必要です。`,
          ),
        });
      } else {
        misalignedCount++;
        const underEn = underRoom ? underRoom.name.en : "a dry zone";
        const underHans = underRoom ? underRoom.name["zh-Hans"] : "干区房间";
        const underHant = underRoom ? underRoom.name["zh-Hant"] : "乾區房間";
        const underJa = underRoom ? underRoom.name.ja : "居室（乾区）";
        issues.push({
          lowerLevelIndex: lowerLvl.levelIndex,
          upperLevelIndex: upperLvl.levelIndex,
          upperRoomId: uRoom.id,
          upperRoomName: uRoom.name,
          upperRoomKind: uRoom.kind,
          nearestLowerWetRoomId: bestLower?.id,
          nearestLowerWetRoomName: bestLower?.name,
          horizontalOffsetM,
          severity: "risk",
          message: tr(
            `Misaligned wet zone: ${upperLvl.label.en} ${uRoom.name.en} sits over ${lowerLvl.label.en} ${underEn} (offset ${horizontalOffsetM} m to nearest wet riser) — high waterproofing, acoustic & drainage-slope risk!`,
            `跨层湿区错位预警：${upperLvl.label["zh-Hans"]}「${uRoom.name["zh-Hans"]}」正下方是${lowerLvl.label["zh-Hans"]}「${underHans}」（距下层立管 ${horizontalOffsetM} m），存在排水坡度不足、噪音与渗漏高风险！`,
            `跨層濕區錯位預警：${upperLvl.label["zh-Hant"]}「${uRoom.name["zh-Hant"]}」正下方係${lowerLvl.label["zh-Hant"]}「${underHant}」（距下層立管 ${horizontalOffsetM} m），存在排水坡度不足、噪音與滲漏高風險！`,
            `水回り上下階不整合：${upperLvl.label.ja} ${uRoom.name.ja} の真下が下階 ${underJa} です（最寄り立管まで ${horizontalOffsetM} m）。排水勾配・防音・漏水リスクが高い配置です。`,
          ),
        });
      }
    }
  }

  const aligned = misalignedCount === 0;
  const summary = aligned
    ? tr(
        `All ${wetPairsChecked} upper-level wet zone(s) align vertically with lower-level plumbing risers.`,
        `全部 ${wetPairsChecked} 个上层湿区均与下层给排水立管垂直对齐。`,
        `全部 ${wetPairsChecked} 個上層濕區均與下層給排水立管垂直對齊。`,
        `上階の水回り ${wetPairsChecked} 箇所はすべて下階パイプシャフトと垂直整合しています。`,
      )
    : tr(
        `${misalignedCount} of ${wetPairsChecked} upper-level wet zone(s) are misaligned with lower-level risers — review drainage slope & waterproofing.`,
        `${wetPairsChecked} 个上层湿区中有 ${misalignedCount} 处与下层立管错位，请核对排水坡度、隔音与防水方案。`,
        `${wetPairsChecked} 個上層濕區中有 ${misalignedCount} 處與下層立管錯位，請核對排水坡度、隔音與防水方案。`,
        `上階水回り ${wetPairsChecked} 箇所中 ${misalignedCount} 箇所が下階立管と不整合です。排水勾配と防水を確認してください。`,
      );

  return { aligned, wetPairsChecked, misalignedCount, issues, summary };
}

/** Gross floor area rollup + stair checks + riser alignment across all levels. */
export function summarizeMultiLevel(
  baseFp: Floorplan,
  levels?: LevelsSettings,
  opts: { household?: Household; utilityPoints?: UtilityPoint[] } = {},
): MultiLevelSummary {
  const effective = levels?.enabled && levels.levels.length ? levels : defaultLevelsFromFloorplan(baseFp);
  const sorted = [...effective.levels].sort((a, b) => a.levelIndex - b.levelIndex);
  const perLevel: LevelRollupItem[] = sorted.map((lvl) => {
    const rooms = lvl.rooms?.length ? lvl.rooms : lvl.levelIndex === 0 ? baseFp.rooms : [];
    const areaM2 = round1(rooms.reduce((s, r) => s + r.area, 0));
    const stairGeo = lvl.stairSpec
      ? computeStairGeometry(lvl.stairSpec, { household: opts.household, ceilingHeightM: lvl.ceilingHeightM })
      : null;
    return {
      levelIndex: lvl.levelIndex,
      id: lvl.id,
      label: lvl.label,
      elevationM: round2(lvl.elevationM),
      ceilingHeightM: round2(lvl.ceilingHeightM),
      roomCount: rooms.length,
      areaM2,
      hasStair: Boolean(lvl.stairSpec),
      ...(stairGeo ? { stairPassed: stairGeo.validation.passed } : {}),
    };
  });

  const totalGrossAreaM2 = round1(perLevel.reduce((s, l) => s + l.areaM2, 0));
  const riserAlignment = checkVerticalRiserAlignment(baseFp, levels, opts.utilityPoints);

  return {
    enabled: Boolean(levels?.enabled),
    levelCount: perLevel.length,
    activeLevelIndex: effective.activeLevelIndex,
    totalGrossAreaM2,
    perLevel,
    riserAlignment,
  };
}

function sanitizeStair(raw: unknown, fallbackId: string): StairSpec | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const kind: StairKind = STAIR_KINDS.includes(r.kind as StairKind) ? (r.kind as StairKind) : "l_shaped";
  const material: StairMaterial = STAIR_MATERIALS.includes(r.material as StairMaterial) ? (r.material as StairMaterial) : "oak_steel";
  const orig = r.origin && typeof r.origin === "object" ? (r.origin as Record<string, unknown>) : {};
  const origin: Pt = {
    x: typeof orig.x === "number" && Number.isFinite(orig.x) ? round2(orig.x) : 0,
    z: typeof orig.z === "number" && Number.isFinite(orig.z) ? round2(orig.z) : 0,
  };
  return {
    id: typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,36}$/.test(r.id) ? r.id : fallbackId,
    kind,
    origin,
    rotationDeg: typeof r.rotationDeg === "number" && Number.isFinite(r.rotationDeg) ? ((Math.round(r.rotationDeg) % 360) + 360) % 360 : 0,
    widthM: round2(clamp(typeof r.widthM === "number" && Number.isFinite(r.widthM) ? r.widthM : 1.0, 0.75, 1.8)),
    floorToFloorM: round2(clamp(typeof r.floorToFloorM === "number" && Number.isFinite(r.floorToFloorM) ? r.floorToFloorM : 3.0, 2.2, 4.8)),
    targetRiserMm: Math.round(clamp(typeof r.targetRiserMm === "number" && Number.isFinite(r.targetRiserMm) ? r.targetRiserMm : 172, 130, 220)),
    treadDepthMm: Math.round(clamp(typeof r.treadDepthMm === "number" && Number.isFinite(r.treadDepthMm) ? r.treadDepthMm : 280, 200, 360)),
    slabThicknessM: round2(clamp(typeof r.slabThicknessM === "number" && Number.isFinite(r.slabThicknessM) ? r.slabThicknessM : 0.18, 0.1, 0.45)),
    landingDepthM: round2(clamp(typeof r.landingDepthM === "number" && Number.isFinite(r.landingDepthM) ? r.landingDepthM : 1.0, 0.85, 2.0)),
    turnDirection: r.turnDirection === "left" ? "left" : "right",
    splitRatio: round2(clamp(typeof r.splitRatio === "number" && Number.isFinite(r.splitRatio) ? r.splitRatio : 0.5, 0.25, 0.75)),
    ...(typeof r.innerRadiusM === "number" && Number.isFinite(r.innerRadiusM) ? { innerRadiusM: round2(clamp(r.innerRadiusM, 0.08, 0.35)) } : {}),
    ...(typeof r.outerRadiusM === "number" && Number.isFinite(r.outerRadiusM) ? { outerRadiusM: round2(clamp(r.outerRadiusM, 0.75, 2.2)) } : {}),
    ...(typeof r.totalSweepDeg === "number" && Number.isFinite(r.totalSweepDeg) ? { totalSweepDeg: Math.round(clamp(r.totalSweepDeg, 180, 540)) } : {}),
    hasHandrail: r.hasHandrail !== false,
    material,
  };
}

function sanitizeLabel(raw: unknown, levelIndex: number): I18n {
  const def = levelLabelForIndex(levelIndex);
  if (!raw || typeof raw !== "object") return def;
  const r = raw as Record<string, unknown>;
  return {
    en: typeof r.en === "string" && r.en.trim() ? r.en.trim().slice(0, 48) : def.en,
    "zh-Hans": typeof r["zh-Hans"] === "string" && r["zh-Hans"].trim() ? r["zh-Hans"].trim().slice(0, 48) : def["zh-Hans"],
    "zh-Hant": typeof r["zh-Hant"] === "string" && r["zh-Hant"].trim() ? r["zh-Hant"].trim().slice(0, 48) : def["zh-Hant"],
    ja: typeof r.ja === "string" && r.ja.trim() ? r.ja.trim().slice(0, 48) : def.ja,
  };
}

function sanitizeRooms(raw: unknown): Room[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validKinds = new Set<Room["kind"]>(ROOM_KIND_VALUES);
  const out: Room[] = [];
  for (let i = 0; i < Math.min(raw.length, 36); i++) {
    const r = raw[i];
    if (!r || typeof r !== "object") continue;
    const obj = r as Record<string, unknown>;
    if (!Array.isArray(obj.polygon) || obj.polygon.length < 3) continue;
    const poly: Pt[] = [];
    for (const pt of obj.polygon.slice(0, 64)) {
      if (pt && typeof pt === "object" && typeof (pt as Pt).x === "number" && typeof (pt as Pt).z === "number") {
        poly.push({ x: round2((pt as Pt).x), z: round2((pt as Pt).z) });
      }
    }
    if (poly.length < 3) continue;
    const kind = validKinds.has(obj.kind as Room["kind"]) ? (obj.kind as Room["kind"]) : "other";
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 48) : `lvl-r-${i + 1}`;
    const nameObj = obj.name && typeof obj.name === "object" ? (obj.name as Record<string, unknown>) : {};
    const fallbackName = id;
    const name: I18n = {
      en: typeof nameObj.en === "string" ? nameObj.en.slice(0, 48) : fallbackName,
      "zh-Hans": typeof nameObj["zh-Hans"] === "string" ? nameObj["zh-Hans"].slice(0, 48) : fallbackName,
      "zh-Hant": typeof nameObj["zh-Hant"] === "string" ? nameObj["zh-Hant"].slice(0, 48) : fallbackName,
      ja: typeof nameObj.ja === "string" ? nameObj.ja.slice(0, 48) : fallbackName,
    };
    const area = typeof obj.area === "number" && Number.isFinite(obj.area) && obj.area > 0 ? round1(obj.area) : 10;
    const importLabel = typeof obj.importLabel === "string" && obj.importLabel.trim() ? obj.importLabel.trim().slice(0, 55) : undefined;
    out.push({ id, kind, name, polygon: poly, area, ...(importLabel ? { importLabel } : {}) });
  }
  return out.length ? out : undefined;
}

function sanitizeDoors(raw: unknown): Door[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Door[] = [];
  for (let i = 0; i < Math.min(raw.length, 64); i++) {
    const d = raw[i];
    if (!d || typeof d !== "object") continue;
    const obj = d as Record<string, unknown>;
    if (typeof obj.x !== "number" || !Number.isFinite(obj.x) || typeof obj.z !== "number" || !Number.isFinite(obj.z)) continue;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 48) : `lvl-d-${i + 1}`;
    const rad = typeof obj.rad === "number" && Number.isFinite(obj.rad) ? round2(obj.rad) : 0;
    out.push({ id, x: round2(clamp(obj.x, -90, 90)), z: round2(clamp(obj.z, -90, 90)), rad });
  }
  return out;
}

function sanitizeWindows(raw: unknown): WindowOpening[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: WindowOpening[] = [];
  for (let i = 0; i < Math.min(raw.length, 64); i++) {
    const w = raw[i];
    if (!w || typeof w !== "object") continue;
    const obj = w as Record<string, unknown>;
    if (typeof obj.x !== "number" || !Number.isFinite(obj.x) || typeof obj.z !== "number" || !Number.isFinite(obj.z)) continue;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 48) : `lvl-w-${i + 1}`;
    out.push({
      id,
      x: round2(clamp(obj.x, -90, 90)),
      z: round2(clamp(obj.z, -90, 90)),
      ...(typeof obj.widthM === "number" && Number.isFinite(obj.widthM) ? { widthM: round2(clamp(obj.widthM, 0.3, 12)) } : {}),
      ...(typeof obj.sillHeightM === "number" && Number.isFinite(obj.sillHeightM) ? { sillHeightM: round2(clamp(obj.sillHeightM, 0, 2.4)) } : {}),
      ...(typeof obj.rad === "number" && Number.isFinite(obj.rad) ? { rad: round2(obj.rad) } : {}),
    });
  }
  return out.length ? out : undefined;
}

function sanitizeTuplePolygon(raw: unknown): Array<[number, number]> | undefined {
  if (!Array.isArray(raw) || raw.length < 3) return undefined;
  const poly: Array<[number, number]> = [];
  for (const pt of raw.slice(0, 64)) {
    if (Array.isArray(pt) && pt.length >= 2 && typeof pt[0] === "number" && Number.isFinite(pt[0]) && typeof pt[1] === "number" && Number.isFinite(pt[1])) {
      poly.push([round2(clamp(pt[0], -90, 90)), round2(clamp(pt[1], -90, 90))]);
    } else if (pt && typeof pt === "object" && typeof (pt as Pt).x === "number" && typeof (pt as Pt).z === "number") {
      poly.push([round2(clamp((pt as Pt).x, -90, 90)), round2(clamp((pt as Pt).z, -90, 90))]);
    }
  }
  return poly.length >= 3 ? poly : undefined;
}

function sanitizeRoof(raw: unknown): RoofSpec | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const style: RoofStyle = ROOF_STYLES.includes(r.style as RoofStyle) ? (r.style as RoofStyle) : "flat";
  const material: RoofMaterial = ROOF_MATERIALS.includes(r.material as RoofMaterial) ? (r.material as RoofMaterial) : "concrete_deck";
  return {
    style,
    ridgeHeightM: round2(clamp(typeof r.ridgeHeightM === "number" && Number.isFinite(r.ridgeHeightM) ? r.ridgeHeightM : 1.2, 0, 5.0)),
    overhangM: round2(clamp(typeof r.overhangM === "number" && Number.isFinite(r.overhangM) ? r.overhangM : 0.35, 0, 1.8)),
    material,
  };
}

function sanitizeExterior(raw: unknown): ExteriorFeature[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ExteriorFeature[] = [];
  for (let i = 0; i < Math.min(raw.length, 24); i++) {
    const f = raw[i];
    if (!f || typeof f !== "object") continue;
    const obj = f as Record<string, unknown>;
    const kind: ExteriorFeatureKind = EXTERIOR_FEATURE_KINDS.includes(obj.kind as ExteriorFeatureKind)
      ? (obj.kind as ExteriorFeatureKind)
      : "courtyard_lawn";
    const polygon = sanitizeTuplePolygon(obj.polygon);
    if (!polygon) continue;
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 48) : `ext-${i + 1}`;
    const label = typeof obj.label === "string" && obj.label.trim() ? obj.label.trim().slice(0, 64) : kind;
    out.push({
      id,
      kind,
      label,
      polygon,
      ...(typeof obj.elevationM === "number" && Number.isFinite(obj.elevationM) ? { elevationM: round2(clamp(obj.elevationM, -10, 20)) } : {}),
    });
  }
  return out;
}

function sanitizeVoids(raw: unknown): VoidPolygon[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: VoidPolygon[] = [];
  for (let i = 0; i < Math.min(raw.length, 24); i++) {
    const v = raw[i];
    if (!v || typeof v !== "object") continue;
    const obj = v as Record<string, unknown>;
    const kind = obj.kind === "stairwell" ? "stairwell" : "atrium";
    const polygon = sanitizeTuplePolygon(obj.polygon);
    if (!polygon) continue;
    const fromLevelIndex = Math.round(clamp(typeof obj.fromLevelIndex === "number" && Number.isFinite(obj.fromLevelIndex) ? obj.fromLevelIndex : 0, -2, 5));
    const toLevelIndex = Math.round(clamp(typeof obj.toLevelIndex === "number" && Number.isFinite(obj.toLevelIndex) ? obj.toLevelIndex : fromLevelIndex + 1, fromLevelIndex, 5));
    const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 48) : `void-${i + 1}`;
    const label = typeof obj.label === "string" && obj.label.trim() ? obj.label.trim().slice(0, 64) : kind;
    out.push({ id, label, kind, fromLevelIndex, toLevelIndex, polygon });
  }
  return out;
}

export function mergeLevelsSettings(
  prev: LevelsSettings | undefined,
  patch: unknown,
  baseFp?: Floorplan,
): LevelsSettings {
  const base: LevelsSettings = prev
    ? structuredClone(prev)
    : baseFp
      ? defaultLevelsFromFloorplan(baseFp)
      : { enabled: false, activeLevelIndex: 0, showStacked3D: true, levels: [] };

  if (!patch || typeof patch !== "object") return base;
  const p = patch as Record<string, unknown>;
  const enabled = typeof p.enabled === "boolean" ? p.enabled : base.enabled;
  const showStacked3D = typeof p.showStacked3D === "boolean" ? p.showStacked3D : (base.showStacked3D ?? true);
  const buildingType: BuildingType | undefined =
    p.buildingType === null
      ? undefined
      : BUILDING_TYPES.includes(p.buildingType as BuildingType)
        ? (p.buildingType as BuildingType)
        : base.buildingType;
  const viewMode: LevelViewMode | undefined =
    p.viewMode === null
      ? undefined
      : LEVEL_VIEW_MODES.includes(p.viewMode as LevelViewMode)
        ? (p.viewMode as LevelViewMode)
        : base.viewMode;
  const showExteriorShell =
    typeof p.showExteriorShell === "boolean" ? p.showExteriorShell : base.showExteriorShell;
  const roof =
    p.roof === null ? undefined : p.roof !== undefined ? sanitizeRoof(p.roof) : base.roof;
  const exterior =
    p.exterior === null ? undefined : p.exterior !== undefined ? sanitizeExterior(p.exterior) : base.exterior;
  const voids =
    p.voids === null ? undefined : p.voids !== undefined ? sanitizeVoids(p.voids) : base.voids;

  const rawLevels = Array.isArray(p.levels) ? p.levels : base.levels;
  const seenIdx = new Set<number>();
  const cleanLevels: FloorLevel[] = [];

  for (let i = 0; i < Math.min(rawLevels.length, 6); i++) {
    const raw = rawLevels[i];
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const levelIndex = Math.round(clamp(typeof r.levelIndex === "number" && Number.isFinite(r.levelIndex) ? r.levelIndex : i, -2, 5));
    if (seenIdx.has(levelIndex)) continue;
    seenIdx.add(levelIndex);
    const ceilingHeightM = round2(clamp(typeof r.ceilingHeightM === "number" && Number.isFinite(r.ceilingHeightM) ? r.ceilingHeightM : 2.8, 2.2, 4.5));
    const slabThicknessM = round2(clamp(typeof r.slabThicknessM === "number" && Number.isFinite(r.slabThicknessM) ? r.slabThicknessM : 0.18, 0.1, 0.45));
    const elevationM = typeof r.elevationM === "number" && Number.isFinite(r.elevationM)
      ? round2(r.elevationM)
      : round2(levelIndex * (ceilingHeightM + slabThicknessM));
    const rooms = sanitizeRooms(r.rooms);
    const doors = sanitizeDoors(r.doors);
    const windows = sanitizeWindows(r.windows);
    const stairSpec = sanitizeStair(r.stairSpec, `stair-${levelIndex}`);
    const uploadedPlanName =
      typeof r.uploadedPlanName === "string" && r.uploadedPlanName.trim()
        ? r.uploadedPlanName.trim().slice(0, 120)
        : undefined;
    const floorAreaM2 =
      typeof r.floorAreaM2 === "number" && Number.isFinite(r.floorAreaM2) && r.floorAreaM2 > 0
        ? round1(r.floorAreaM2)
        : rooms?.length
          ? round1(rooms.reduce((s, rm) => s + rm.area, 0))
          : undefined;
    cleanLevels.push({
      id: typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,36}$/.test(r.id) ? r.id : `lvl-${levelIndex}`,
      levelIndex,
      label: sanitizeLabel(r.label, levelIndex),
      elevationM,
      ceilingHeightM,
      slabThicknessM,
      ...(rooms ? { rooms } : {}),
      ...(doors !== undefined ? { doors } : {}),
      ...(windows ? { windows } : {}),
      ...(stairSpec ? { stairSpec } : {}),
      ...(uploadedPlanName ? { uploadedPlanName } : {}),
      ...(floorAreaM2 !== undefined ? { floorAreaM2 } : {}),
    });
  }

  cleanLevels.sort((a, b) => a.levelIndex - b.levelIndex);
  const validIndices = cleanLevels.map((l) => l.levelIndex);
  const rawActive = typeof p.activeLevelIndex === "number" && Number.isFinite(p.activeLevelIndex) ? Math.round(p.activeLevelIndex) : base.activeLevelIndex;
  const activeLevelIndex = validIndices.includes(rawActive) ? rawActive : (validIndices[0] ?? 0);

  return {
    enabled,
    activeLevelIndex,
    showStacked3D,
    ...(buildingType ? { buildingType } : {}),
    ...(viewMode ? { viewMode } : {}),
    ...(showExteriorShell !== undefined ? { showExteriorShell } : {}),
    ...(roof ? { roof } : {}),
    ...(exterior !== undefined ? { exterior } : {}),
    ...(voids !== undefined ? { voids } : {}),
    levels: cleanLevels,
  };
}
