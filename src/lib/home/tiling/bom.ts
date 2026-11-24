// 2D guillotine offcut-reuse bin-packer, unified spec numbering (CT1/WT1/WD1/ST1/WB1),
// and complete material takeoff BOM (tiles, boxes, wastage, grout, adhesive, skirting, thresholds, weight/CBM).
import { tr } from "../electric/labels";
import type { I18n } from "../types";
import { defaultWastageForPattern, findTilingPreset, MATERIAL_LABEL } from "./presets";
import type {
  ResolvedDoorJoint,
  RoomFloorTiling,
  RoomTilingResult,
  SpecBomLine,
  TilingBom,
  TilingMaterial,
  WallFaceTiling,
  WallTilingFaceResult,
} from "./types";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type CutPiece = { w: number; h: number; isDiagonal?: boolean };

/**
 * 2D grain-preserving guillotine offcut packer.
 * Packs cut pieces (mm × mm) into stock tiles (tileW × tileH mm) accounting for saw blade kerf (default 3mm)
 * and discarding unusable offcuts smaller than `minOffcutMm` (default 40mm).
 * Also pairs complementary 45° diagonal cut triangles that fit within a single diagonal split.
 */
export function packOffcuts(
  cuts: CutPiece[],
  tileW: number,
  tileH: number,
  opts: { kerfMm?: number; minOffcutMm?: number } = {},
): { sheetsUsed: number; offcutSaved: number } {
  const kerf = Math.max(0, opts.kerfMm ?? 3);
  const minUsable = Math.max(10, opts.minOffcutMm ?? 40);
  if (!cuts.length) return { sheetsUsed: 0, offcutSaved: 0 };

  // Handle diagonal triangular cuts by pairing small complementary triangles (area <= 0.45 * tileArea each)
  const diagSmall: CutPiece[] = [];
  const rectCuts: CutPiece[] = [];
  for (const c of cuts) {
    const w = Math.min(tileW, Math.max(1, c.w));
    const h = Math.min(tileH, Math.max(1, c.h));
    if (c.isDiagonal && w <= tileW - kerf && h <= tileH - kerf && w * h <= tileW * tileH * 0.48) {
      diagSmall.push({ w, h, isDiagonal: true });
    } else {
      rectCuts.push({ w, h });
    }
  }

  let sheetsUsed = 0;
  // Two complementary diagonal corner triangles cut from one square tile save 1 tile per pair
  if (diagSmall.length > 0) {
    sheetsUsed += Math.ceil(diagSmall.length / 2);
  }

  // Sort rectangular cuts largest-first (by max side, then area) for deterministic FFD guillotine packing
  rectCuts.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);

  type FreeRect = { w: number; h: number };
  const freeOffcuts: FreeRect[] = [];

  for (const piece of rectCuts) {
    // Best-fit search across existing free offcuts (grain-preserving: no 90° rotation)
    let bestIdx = -1;
    let bestWaste = Infinity;
    for (let i = 0; i < freeOffcuts.length; i++) {
      const fr = freeOffcuts[i];
      if (piece.w <= fr.w + 0.01 && piece.h <= fr.h + 0.01) {
        const waste = fr.w * fr.h - piece.w * piece.h;
        if (waste < bestWaste) {
          bestWaste = waste;
          bestIdx = i;
        }
      }
    }

    let sheet: FreeRect;
    if (bestIdx >= 0) {
      sheet = freeOffcuts.splice(bestIdx, 1)[0];
    } else {
      sheetsUsed++;
      sheet = { w: tileW, h: tileH };
    }

    // Guillotine split choosing the orientation that maximizes the larger remaining rectangle
    const remW = sheet.w - piece.w - kerf;
    const remH = sheet.h - piece.h - kerf;

    // Split A (vertical cut first): right strip (remW × sheet.h) + top remainder (piece.w × remH)
    const a1 = remW >= minUsable && sheet.h >= minUsable ? remW * sheet.h : 0;
    const a2 = piece.w >= minUsable && remH >= minUsable ? piece.w * remH : 0;
    // Split B (horizontal cut first): top strip (sheet.w × remH) + right remainder (remW × piece.h)
    const b1 = sheet.w >= minUsable && remH >= minUsable ? sheet.w * remH : 0;
    const b2 = remW >= minUsable && piece.h >= minUsable ? remW * piece.h : 0;

    if (Math.max(a1, a2) >= Math.max(b1, b2)) {
      if (a1 > 0) freeOffcuts.push({ w: remW, h: sheet.h });
      if (a2 > 0) freeOffcuts.push({ w: piece.w, h: remH });
    } else {
      if (b1 > 0) freeOffcuts.push({ w: sheet.w, h: remH });
      if (b2 > 0) freeOffcuts.push({ w: remW, h: piece.h });
    }
  }

  const offcutSaved = Math.max(0, cuts.length - sheetsUsed);
  return { sheetsUsed, offcutSaved };
}

function specPrefix(role: "floor" | "wall", material: TilingMaterial): string {
  if (material === "wallboard") return "WB";
  if (role === "wall") return "WT";
  if (material === "wood") return "WD";
  if (material === "stone") return "ST";
  return "CT";
}

function floorSpecSig(spec: RoomFloorTiling): string {
  return `floor|${spec.material}|${spec.tileW}x${spec.tileH}|${spec.pattern}|${spec.color.toLowerCase()}|${spec.groutMm}`;
}

function wallSpecSig(spec: WallFaceTiling): string {
  return `wall|${spec.material}|${spec.tileW}x${spec.tileH}|${spec.pattern}|${spec.color.toLowerCase()}|${spec.groutMm}`;
}

/** Assign deterministic unified spec codes (CT1, WD1, ST1, WT1, WB1...) across all rooms and wall faces. */
export function assignSpecCodes(
  roomSpecs: Map<string, RoomFloorTiling>,
  wallSpecs: Map<string, WallFaceTiling>,
): { floorCodes: Map<string, string>; wallCodes: Map<string, string> } {
  const counters = new Map<string, number>();
  const sigToCode = new Map<string, string>();
  const floorCodes = new Map<string, string>();
  const wallCodes = new Map<string, string>();

  const nextCode = (prefix: string, sig: string): string => {
    const existing = sigToCode.get(sig);
    if (existing) return existing;
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    const code = `${prefix}${n}`;
    sigToCode.set(sig, code);
    return code;
  };

  for (const [roomId, spec] of roomSpecs) {
    floorCodes.set(roomId, nextCode(specPrefix("floor", spec.material), floorSpecSig(spec)));
  }
  for (const [roomId, spec] of wallSpecs) {
    if (!spec.enabled) continue;
    wallCodes.set(roomId, nextCode(specPrefix("wall", spec.material), wallSpecSig(spec)));
  }

  return { floorCodes, wallCodes };
}

/** Compute grout linear length using standard joint density formula: A * (w + h) / ((w + g)(h + g)). */
export function computeGroutLengthM(netAreaM2: number, tileWm: number, tileHm: number, groutMm: number, material: TilingMaterial): number {
  if (material === "wood" && groutMm <= 1) return 0; // floating click-lock wood doesn't use tile grout
  if (netAreaM2 <= 0 || groutMm <= 0) return 0;
  const g = groutMm / 1000;
  return netAreaM2 * ((tileWm + tileHm) / ((tileWm + g) * (tileHm + g)));
}

export function buildTilingBom(opts: {
  rooms: RoomTilingResult[];
  walls: WallTilingFaceResult[];
  doors: ResolvedDoorJoint[];
  kerfMm?: number;
  minOffcutMm?: number;
}): TilingBom {
  const { rooms, walls, doors, kerfMm = 3, minOffcutMm = 40 } = opts;

  type FloorBucket = {
    specCode: string;
    spec: RoomFloorTiling;
    roomIds: string[];
    netAreaM2: number;
    fullCount: number;
    cutCount: number;
    cuts: CutPiece[];
  };

  const floorBuckets = new Map<string, FloorBucket>();
  for (const r of rooms) {
    let b = floorBuckets.get(r.specCode);
    if (!b) {
      b = { specCode: r.specCode, spec: r.spec, roomIds: [], netAreaM2: 0, fullCount: 0, cutCount: 0, cuts: [] };
      floorBuckets.set(r.specCode, b);
    }
    b.roomIds.push(r.roomId);
    b.netAreaM2 += r.netAreaM2;
    b.fullCount += r.fullCount;
    b.cutCount += r.cutCount;
    for (const t of r.tiles) {
      if (t.kind === "cut" && !t.dedupFragment) {
        b.cuts.push({ w: t.widthMm, h: t.heightMm, isDiagonal: r.spec.pattern === "diagonal" });
      }
    }
  }

  type WallBucket = {
    specCode: string;
    spec: WallFaceTiling;
    roomIds: Set<string>;
    netAreaM2: number;
    fullCount: number;
    cutCount: number;
    cuts: CutPiece[];
  };

  const wallBuckets = new Map<string, WallBucket>();
  for (const w of walls) {
    let b = wallBuckets.get(w.specCode);
    if (!b) {
      b = { specCode: w.specCode, spec: w.spec, roomIds: new Set(), netAreaM2: 0, fullCount: 0, cutCount: 0, cuts: [] };
      wallBuckets.set(w.specCode, b);
    }
    b.roomIds.add(w.roomId);
    b.netAreaM2 += w.netAreaM2;
    b.fullCount += w.fullCount;
    b.cutCount += w.cutCount;
    for (const t of w.tiles) {
      if (t.kind === "cut" && !t.dedupFragment) {
        b.cuts.push({ w: (t.x1 - t.x0) * 1000, h: (t.y1 - t.y0) * 1000 });
      }
    }
  }

  const lines: SpecBomLine[] = [];

  const finalizeLine = (
    role: "floor" | "wall",
    specCode: string,
    spec: RoomFloorTiling | WallFaceTiling,
    roomIds: string[],
    netAreaM2: number,
    fullCount: number,
    cutCount: number,
    cuts: CutPiece[],
  ): SpecBomLine => {
    const packed = packOffcuts(cuts.slice(0, cutCount), spec.tileW, spec.tileH, { kerfMm, minOffcutMm });
    // Guard: if wall tile fragments > cutCount, packed handles exact cutCount
    const effectiveCutSheets = cutCount === 0 ? 0 : Math.min(cutCount, packed.sheetsUsed);
    const offcutSaved = Math.max(0, cutCount - effectiveCutSheets);
    const rawNeeded = fullCount + effectiveCutSheets;
    const wastagePct = spec.wastagePct ?? defaultWastageForPattern(spec.pattern);
    const buyCount = Math.ceil(rawNeeded * (1 + wastagePct / 100));
    const pcsPerBox = Math.max(1, spec.pcsPerBox ?? 4);
    const boxes = buyCount > 0 ? Math.ceil(buyCount / pcsPerBox) : 0;
    const tileWm = spec.tileW / 1000;
    const tileHm = spec.tileH / 1000;
    const buyAreaM2 = r2(buyCount * tileWm * tileHm);
    const groutLengthM = r1(computeGroutLengthM(netAreaM2, tileWm, tileHm, spec.groutMm, spec.material));
    const groutTubes = groutLengthM > 0 ? Math.ceil(groutLengthM / 22) : 0;
    const usesAdhesive = spec.material !== "wood" && spec.material !== "wallboard";
    const adhesiveAreaM2 = usesAdhesive ? r2(netAreaM2) : 0;
    const adhesiveBags = usesAdhesive && netAreaM2 > 0 ? Math.ceil(netAreaM2 / 4.5) : 0;
    const kgPerM2 = spec.kgPerM2 ?? (spec.material === "wood" ? 11 : 21);
    const thicknessMm = spec.thicknessMm ?? 10;
    const weightKg = Math.round(buyAreaM2 * kgPerM2);
    // Packaged volume (m³): slab volume × 1.2 packaging & carton allowance
    const cbm = r3(buyAreaM2 * (thicknessMm / 1000) * 1.2);
    const preset = findTilingPreset(spec.presetId);
    const label = preset
      ? preset.name
      : tr(
          `${MATERIAL_LABEL[spec.material].en} ${spec.tileW}×${spec.tileH}`,
          `${MATERIAL_LABEL[spec.material]["zh-Hans"]} ${spec.tileW}×${spec.tileH}`,
          `${MATERIAL_LABEL[spec.material]["zh-Hant"]} ${spec.tileW}×${spec.tileH}`,
          `${MATERIAL_LABEL[spec.material].ja} ${spec.tileW}×${spec.tileH}`,
        );

    const explain = tr(
      `${specCode}: ${fullCount} full + ${cutCount} cut − ${offcutSaved} offcut reused = ${rawNeeded} pcs; +${wastagePct}% wastage → ${buyCount} pcs (${boxes} boxes, ${buyAreaM2} m²).`,
      `${specCode}：整砖 ${fullCount} 片 + 裁切 ${cutCount} 片 − 余料复用省 ${offcutSaved} 片 = 净需 ${rawNeeded} 片；加 ${wastagePct}% 损耗 → 建议采购 ${buyCount} 片（${boxes} 箱，${buyAreaM2} m²）。`,
      `${specCode}：整磚 ${fullCount} 塊 + 裁切 ${cutCount} 塊 − 餘料復用慳 ${offcutSaved} 塊 = 淨需 ${rawNeeded} 塊；加 ${wastagePct}% 損耗 → 建議採購 ${buyCount} 塊（${boxes} 箱，${buyAreaM2} m²）。`,
      `${specCode}：定尺 ${fullCount} 枚＋カット ${cutCount} 枚−端材再利用 ${offcutSaved} 枚＝正味 ${rawNeeded} 枚；ロス ${wastagePct}% 加算 → 購入目安 ${buyCount} 枚（${boxes} 箱・${buyAreaM2} m²）。`,
    );

    return {
      specCode,
      role,
      material: spec.material,
      label,
      tileW: spec.tileW,
      tileH: spec.tileH,
      pattern: spec.pattern,
      color: spec.color,
      roomIds,
      netAreaM2: r2(netAreaM2),
      fullCount,
      cutCount,
      offcutSaved,
      rawNeeded,
      wastagePct,
      buyCount,
      pcsPerBox,
      boxes,
      buyAreaM2,
      groutLengthM,
      groutTubes,
      adhesiveAreaM2,
      adhesiveBags,
      weightKg,
      cbm,
      explain,
    };
  };

  for (const b of floorBuckets.values()) {
    lines.push(finalizeLine("floor", b.specCode, b.spec, b.roomIds, b.netAreaM2, b.fullCount, b.cutCount, b.cuts));
  }
  for (const b of wallBuckets.values()) {
    lines.push(finalizeLine("wall", b.specCode, b.spec, [...b.roomIds], b.netAreaM2, b.fullCount, b.cutCount, b.cuts));
  }

  const floorLines = lines.filter((l) => l.role === "floor");
  const wallLines = lines.filter((l) => l.role === "wall");
  const totalFloorAreaM2 = r2(floorLines.reduce((s, l) => s + l.netAreaM2, 0));
  const totalWallAreaM2 = r2(wallLines.reduce((s, l) => s + l.netAreaM2, 0));
  const totalFloorBuyAreaM2 = r2(floorLines.reduce((s, l) => s + l.buyAreaM2, 0));
  const totalWallBuyAreaM2 = r2(wallLines.reduce((s, l) => s + l.buyAreaM2, 0));
  const totalBuyAreaM2 = r2(totalFloorBuyAreaM2 + totalWallBuyAreaM2);
  const totalFullTiles = lines.reduce((s, l) => s + l.fullCount, 0);
  const totalCutTiles = lines.reduce((s, l) => s + l.cutCount, 0);
  const totalOffcutSaved = lines.reduce((s, l) => s + l.offcutSaved, 0);
  const totalBuyTiles = lines.reduce((s, l) => s + l.buyCount, 0);
  const totalBoxes = lines.reduce((s, l) => s + l.boxes, 0);
  const totalGroutLengthM = r1(lines.reduce((s, l) => s + l.groutLengthM, 0));
  const totalGroutTubes = lines.reduce((s, l) => s + l.groutTubes, 0);
  const totalAdhesiveAreaM2 = r2(lines.reduce((s, l) => s + l.adhesiveAreaM2, 0));
  const totalAdhesiveBags = lines.reduce((s, l) => s + l.adhesiveBags, 0);
  const skirtingLengthM = r1(rooms.reduce((s, r) => s + r.skirtingLengthM, 0));
  const skirtingPieces = rooms.reduce((s, r) => s + r.skirtingPieces, 0);
  const thresholdCount = doors.filter((d) => d.roomB && d.joint === "threshold").length;
  const stripCount = doors.filter((d) => d.roomB && d.joint === "strip").length;
  const drillHoleCount = walls.reduce((s, w) => s + w.drillHoles.length, 0);
  const totalWeightKg = lines.reduce((s, l) => s + l.weightKg, 0);
  const totalCbm = r3(lines.reduce((s, l) => s + l.cbm, 0));

  const explain: I18n[] = [
    tr(
      `Floor net ${totalFloorAreaM2} m² (buy ${totalFloorBuyAreaM2} m²), wall net ${totalWallAreaM2} m² (buy ${totalWallBuyAreaM2} m²).`,
      `地面净面积 ${totalFloorAreaM2} m²（含损耗采购 ${totalFloorBuyAreaM2} m²），墙面净面积 ${totalWallAreaM2} m²（含损耗采购 ${totalWallBuyAreaM2} m²）。`,
      `地面淨面積 ${totalFloorAreaM2} m²（含損耗採購 ${totalFloorBuyAreaM2} m²），牆面淨面積 ${totalWallAreaM2} m²（含損耗採購 ${totalWallBuyAreaM2} m²）。`,
      `床正味 ${totalFloorAreaM2} m²（購入 ${totalFloorBuyAreaM2} m²）、壁正味 ${totalWallAreaM2} m²（購入 ${totalWallBuyAreaM2} m²）。`,
    ),
    tr(
      `Offcut reuse (kerf ${kerfMm} mm, min ${minOffcutMm} mm) saved ${totalOffcutSaved} tiles across ${totalCutTiles} cut pieces.`,
      `余料复用算法（锯缝 ${kerfMm} mm、最小可用边 ${minOffcutMm} mm）在 ${totalCutTiles} 片裁切砖中省下 ${totalOffcutSaved} 片整砖。`,
      `餘料復用算法（鋸縫 ${kerfMm} mm、最小可用邊 ${minOffcutMm} mm）喺 ${totalCutTiles} 塊裁切磚入面慳咗 ${totalOffcutSaved} 塊整磚。`,
      `端材再利用（切代 ${kerfMm} mm・最小 ${minOffcutMm} mm）により、カット ${totalCutTiles} 枚から ${totalOffcutSaved} 枚を節約しました。`,
    ),
    tr(
      `Auxiliaries: ${totalGroutLengthM} m grout (~${totalGroutTubes} tubes), ${totalAdhesiveBags} adhesive bags (20 kg), ${skirtingLengthM} m skirting (${skirtingPieces} pcs), ${thresholdCount} thresholds, ${stripCount} strips, ${drillHoleCount} MEP drill holes.`,
      `辅材与工艺：美缝 ${totalGroutLengthM} m（约 ${totalGroutTubes} 支）、瓷砖胶 ${totalAdhesiveBags} 袋（20 kg）、踢脚线 ${skirtingLengthM} m（${skirtingPieces} 根）、过门石 ${thresholdCount} 块、压边条 ${stripCount} 根、水钻打孔 ${drillHoleCount} 个。`,
      `輔材同工藝：美縫 ${totalGroutLengthM} m（約 ${totalGroutTubes} 支）、瓷磚膠 ${totalAdhesiveBags} 袋（20 kg）、腳線 ${skirtingLengthM} m（${skirtingPieces} 條）、過門石 ${thresholdCount} 塊、壓邊條 ${stripCount} 條、水鑽開孔 ${drillHoleCount} 個。`,
      `副資材：目地材 ${totalGroutLengthM} m（約 ${totalGroutTubes} 本）、接着剤 ${totalAdhesiveBags} 袋、巾木 ${skirtingLengthM} m（${skirtingPieces} 本）、沓摺り石 ${thresholdCount} 枚、見切り材 ${stripCount} 本、設備穴あけ ${drillHoleCount} 箇所。`,
    ),
    tr(
      `Shipping estimate: ~${totalWeightKg.toLocaleString("en")} kg, ~${totalCbm} m³ (CBM) including carton packaging.`,
      `货运估算：约 ${totalWeightKg.toLocaleString("en")} kg，含纸箱包装体积约 ${totalCbm} m³（CBM）。`,
      `貨運估算：約 ${totalWeightKg.toLocaleString("en")} kg，連紙箱包裝體積約 ${totalCbm} m³（CBM）。`,
      `輸送目安：約 ${totalWeightKg.toLocaleString("en")} kg、梱包込み体積 約 ${totalCbm} m³（CBM）。`,
    ),
  ];

  return {
    lines,
    totalFloorAreaM2,
    totalWallAreaM2,
    totalFloorBuyAreaM2,
    totalWallBuyAreaM2,
    totalBuyAreaM2,
    totalFullTiles,
    totalCutTiles,
    totalOffcutSaved,
    totalBuyTiles,
    totalBoxes,
    totalGroutLengthM,
    totalGroutTubes,
    totalAdhesiveAreaM2,
    totalAdhesiveBags,
    skirtingLengthM,
    skirtingPieces,
    thresholdCount,
    stripCount,
    drillHoleCount,
    totalWeightKg,
    totalCbm,
    explain,
  };
}
