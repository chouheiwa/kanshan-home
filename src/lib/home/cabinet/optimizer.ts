// Stage 3: Pure-TS deterministic 2D sheet cutlist optimizer (MaxRects + Guillotine multi-strategy best-fit).
// Supports saw-blade kerf allowance, strict grain-direction lock, utilization %, and reusable offcut reporting.
// Clean-room native TypeScript inspired by RajwanYair/WoodworkingShop (MIT).
import { tr } from "../electric/labels";
import { findBoardFormat } from "./presets";
import type {
  BoardFormat,
  BoardMaterial,
  CutSheet,
  CutSheetLayout,
  MaterialGroup,
  OffcutRect,
  OptimizerStrategy,
  PanelPart,
  PlacedCutRect,
} from "./types";

type Rect = { x: number; y: number; w: number; l: number };

type ExpandedPiece = {
  part: PanelPart;
  instanceIndex: number;
  label: string;
};

type PackBin = {
  freeRects: Rect[];
  placements: PlacedCutRect[];
  usedAreaMm2: number;
};

const STRATEGIES: OptimizerStrategy[] = [
  "maxrects_bssf",
  "maxrects_baf",
  "guillotine_bssf",
  "guillotine_baf",
];

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.l && a.y + a.l > b.y;
}

function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.l <= outer.y + outer.l
  );
}

/** MaxRects free-rectangle split around a placed cut (including kerf margin) + containment pruning. */
function splitMaxRects(freeRects: Rect[], placed: Rect): Rect[] {
  const next: Rect[] = [];
  for (const r of freeRects) {
    if (!rectsOverlap(r, placed)) {
      next.push(r);
      continue;
    }
    // Left strip
    if (placed.x > r.x) {
      next.push({ x: r.x, y: r.y, w: placed.x - r.x, l: r.l });
    }
    // Right strip
    if (placed.x + placed.w < r.x + r.w) {
      next.push({ x: placed.x + placed.w, y: r.y, w: r.x + r.w - (placed.x + placed.w), l: r.l });
    }
    // Bottom strip
    if (placed.y > r.y) {
      next.push({ x: r.x, y: r.y, w: r.w, l: placed.y - r.y });
    }
    // Top strip
    if (placed.y + placed.l < r.y + r.l) {
      next.push({ x: r.x, y: placed.y + placed.l, w: r.w, l: r.y + r.l - (placed.y + placed.l) });
    }
  }
  // Prune redundant rectangles contained inside another free rectangle
  const pruned: Rect[] = [];
  for (let i = 0; i < next.length; i++) {
    const a = next[i];
    if (a.w <= 0 || a.l <= 0) continue;
    let contained = false;
    for (let j = 0; j < next.length; j++) {
      if (i !== j && rectContains(next[j], a)) {
        contained = true;
        break;
      }
    }
    if (!contained) pruned.push(a);
  }
  return pruned;
}

/** Guillotine straight-cut split (Shorter-Leftover-Axis heuristic — ideal for panel/beam saws). */
function splitGuillotine(freeRects: Rect[], rectIdx: number, w: number, l: number, kerfMm: number): Rect[] {
  const r = freeRects[rectIdx];
  const next = freeRects.slice(0, rectIdx).concat(freeRects.slice(rectIdx + 1));
  const remW = r.w - w - kerfMm;
  const remL = r.l - l - kerfMm;

  // Choose straight cut axis that leaves the larger contiguous offcut
  if (remW < remL) {
    // Horizontal cut first across full width of r
    if (remW > 0) next.push({ x: r.x + w + kerfMm, y: r.y, w: remW, l });
    if (remL > 0) next.push({ x: r.x, y: r.y + l + kerfMm, w: r.w, l: remL });
  } else {
    // Vertical cut first along full length of r
    if (remL > 0) next.push({ x: r.x, y: r.y + l + kerfMm, w, l: remL });
    if (remW > 0) next.push({ x: r.x + w + kerfMm, y: r.y, w: remW, l: r.l });
  }
  return next.filter((f) => f.w > 0 && f.l > 0);
}

/** Deduplicate MaxRects free rectangles into non-overlapping reusable offcut slabs. */
function extractReusableOffcuts(freeRects: Rect[], minOffcutMm: number): OffcutRect[] {
  const candidates = freeRects
    .filter((r) => r.w >= minOffcutMm && r.l >= minOffcutMm)
    .sort((a, b) => b.w * b.l - a.w * a.l);
  const chosen: Rect[] = [];
  for (const c of candidates) {
    if (chosen.some((ex) => rectsOverlap(ex, c))) continue;
    chosen.push(c);
  }
  return chosen.map((r) => ({
    xMm: Math.round(r.x),
    yMm: Math.round(r.y),
    widthMm: Math.round(r.w),
    lengthMm: Math.round(r.l),
    areaM2: Math.round(((r.w * r.l) / 1e6) * 1000) / 1000,
  }));
}

function scoreCandidate(
  rect: Rect,
  w: number,
  l: number,
  mode: "bssf" | "baf",
): [number, number] {
  const leftW = rect.w - w;
  const leftL = rect.l - l;
  if (mode === "bssf") {
    return [Math.min(leftW, leftL), Math.max(leftW, leftL)];
  }
  return [rect.w * rect.l - w * l, Math.min(leftW, leftL)];
}

function packGroupWithStrategy(
  pieces: ExpandedPiece[],
  board: BoardFormat,
  kerfMm: number,
  minOffcutMm: number,
  strategy: OptimizerStrategy,
): { bins: PackBin[]; unplaced: string[] } {
  const isMaxRects = strategy.startsWith("maxrects");
  const mode: "bssf" | "baf" = strategy.endsWith("bssf") ? "bssf" : "baf";
  const trim = board.trimMm;
  const usableW = board.widthMm - 2 * trim;
  const usableL = board.lengthMm - 2 * trim;

  // Deterministic largest-first ordering (area desc, max side desc, id asc)
  const ordered = [...pieces].sort((a, b) => {
    const areaDiff = b.part.widthMm * b.part.lengthMm - a.part.widthMm * a.part.lengthMm;
    if (areaDiff !== 0) return areaDiff;
    const maxDiff =
      Math.max(b.part.widthMm, b.part.lengthMm) - Math.max(a.part.widthMm, a.part.lengthMm);
    if (maxDiff !== 0) return maxDiff;
    return a.part.id.localeCompare(b.part.id) || a.instanceIndex - b.instanceIndex;
  });

  const bins: PackBin[] = [];
  const unplaced: string[] = [];

  const openBin = (): PackBin => ({
    freeRects: [{ x: trim, y: trim, w: usableW, l: usableL }],
    placements: [],
    usedAreaMm2: 0,
  });

  for (const piece of ordered) {
    const p = piece.part;
    // Strict grain lock: when grainLock is true, 90° rotation is strictly forbidden.
    const orientations: { w: number; l: number; rotated: boolean }[] = [
      { w: p.widthMm, l: p.lengthMm, rotated: false },
    ];
    if (!p.grainLock && p.widthMm !== p.lengthMm) {
      orientations.push({ w: p.lengthMm, l: p.widthMm, rotated: true });
    }

    // Quick feasibility check against a fresh usable sheet
    const canEverFit = orientations.some((o) => o.w <= usableW && o.l <= usableL);
    if (!canEverFit) {
      unplaced.push(p.id);
      continue;
    }

    let bestChoice: {
      binIdx: number;
      rectIdx: number;
      x: number;
      y: number;
      w: number;
      l: number;
      rotated: boolean;
      s1: number;
      s2: number;
    } | null = null;

    for (let bi = 0; bi < bins.length; bi++) {
      const bin = bins[bi];
      for (let ri = 0; ri < bin.freeRects.length; ri++) {
        const fr = bin.freeRects[ri];
        for (const o of orientations) {
          if (o.w <= fr.w && o.l <= fr.l) {
            const [s1, s2] = scoreCandidate(fr, o.w, o.l, mode);
            if (
              !bestChoice ||
              s1 < bestChoice.s1 ||
              (s1 === bestChoice.s1 && s2 < bestChoice.s2)
            ) {
              bestChoice = {
                binIdx: bi,
                rectIdx: ri,
                x: fr.x,
                y: fr.y,
                w: o.w,
                l: o.l,
                rotated: o.rotated,
                s1,
                s2,
              };
            }
          }
        }
      }
    }

    if (!bestChoice) {
      const bin = openBin();
      bins.push(bin);
      const bi = bins.length - 1;
      const fr = bin.freeRects[0];
      for (const o of orientations) {
        if (o.w <= fr.w && o.l <= fr.l) {
          const [s1, s2] = scoreCandidate(fr, o.w, o.l, mode);
          if (!bestChoice || s1 < bestChoice.s1 || (s1 === bestChoice.s1 && s2 < bestChoice.s2)) {
            bestChoice = { binIdx: bi, rectIdx: 0, x: fr.x, y: fr.y, w: o.w, l: o.l, rotated: o.rotated, s1, s2 };
          }
        }
      }
    }

    if (!bestChoice) {
      unplaced.push(p.id);
      continue;
    }

    const bin = bins[bestChoice.binIdx];
    bin.placements.push({
      partId: p.id,
      instanceIndex: piece.instanceIndex,
      cabinetId: p.cabinetId,
      label: piece.label,
      role: p.role,
      xMm: Math.round(bestChoice.x),
      yMm: Math.round(bestChoice.y),
      widthMm: bestChoice.w,
      lengthMm: bestChoice.l,
      rotated: bestChoice.rotated,
      grainLock: p.grainLock,
      color: p.color,
    });
    bin.usedAreaMm2 += bestChoice.w * bestChoice.l;

    if (isMaxRects) {
      bin.freeRects = splitMaxRects(bin.freeRects, {
        x: bestChoice.x,
        y: bestChoice.y,
        w: bestChoice.w + kerfMm,
        l: bestChoice.l + kerfMm,
      });
    } else {
      bin.freeRects = splitGuillotine(bin.freeRects, bestChoice.rectIdx, bestChoice.w, bestChoice.l, kerfMm);
    }
  }

  return { bins, unplaced };
}

/**
 * Run multi-strategy 2D sheet cutlist optimization across all cabinet panels.
 * Automatically groups panels by (materialGroup, material, thicknessMm) and chooses the
 * best deterministic strategy (MaxRects BSSF/BAF vs Guillotine BSSF/BAF).
 */
export function optimizeCutlist(
  panels: PanelPart[],
  opts: { boardFormatId?: string; kerfMm?: number; minOffcutMm?: number } = {},
): CutSheetLayout {
  const board = findBoardFormat(opts.boardFormatId);
  const kerfMm = opts.kerfMm ?? 3;
  const minOffcutMm = opts.minOffcutMm ?? 150;
  const sheetAreaM2 = Math.round(((board.widthMm * board.lengthMm) / 1e6) * 1000) / 1000;

  // Group panels by (materialGroup, material, thicknessMm)
  const grouped = new Map<
    string,
    { group: MaterialGroup; material: BoardMaterial; thicknessMm: number; pieces: ExpandedPiece[] }
  >();
  for (const part of panels) {
    const key = `${part.materialGroup}|${part.material}|${part.thicknessMm}`;
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = { group: part.materialGroup, material: part.material, thicknessMm: part.thicknessMm, pieces: [] };
      grouped.set(key, bucket);
    }
    for (let i = 0; i < part.qty; i++) {
      bucket.pieces.push({
        part,
        instanceIndex: i + 1,
        label: `${part.role.toUpperCase()} ${part.widthMm}×${part.lengthMm}`,
      });
    }
  }

  // Evaluate all 4 strategies globally and pick the best (fewest sheets, then fewest unplaced, then highest utilization)
  let bestResult: {
    strategy: OptimizerStrategy;
    sheets: CutSheet[];
    unplaced: string[];
    utilPct: number;
    offcutAreaM2: number;
  } | null = null;

  for (const strategy of STRATEGIES) {
    const sheets: CutSheet[] = [];
    const unplaced: string[] = [];
    let sheetIdx = 1;
    let totalUsedAreaM2 = 0;
    let totalOffcutAreaM2 = 0;

    for (const bucket of grouped.values()) {
      const packed = packGroupWithStrategy(bucket.pieces, board, kerfMm, minOffcutMm, strategy);
      unplaced.push(...packed.unplaced);
      for (const bin of packed.bins) {
        const usedAreaM2 = Math.round((bin.usedAreaMm2 / 1e6) * 1000) / 1000;
        const offcuts = extractReusableOffcuts(bin.freeRects, minOffcutMm);
        const utilizationPct = sheetAreaM2 > 0 ? Math.round((usedAreaM2 / sheetAreaM2) * 1000) / 10 : 0;
        totalUsedAreaM2 += usedAreaM2;
        totalOffcutAreaM2 += offcuts.reduce((s, o) => s + o.areaM2, 0);
        sheets.push({
          sheetIndex: sheetIdx++,
          materialGroup: bucket.group,
          material: bucket.material,
          thicknessMm: bucket.thicknessMm,
          boardWidthMm: board.widthMm,
          boardLengthMm: board.lengthMm,
          placements: bin.placements,
          offcuts,
          usedAreaM2,
          sheetAreaM2,
          utilizationPct,
        });
      }
    }

    const totalSheetArea = sheets.length * sheetAreaM2;
    const utilPct = totalSheetArea > 0 ? Math.round((totalUsedAreaM2 / totalSheetArea) * 1000) / 10 : 0;
    if (
      !bestResult ||
      unplaced.length < bestResult.unplaced.length ||
      (unplaced.length === bestResult.unplaced.length &&
        (sheets.length < bestResult.sheets.length ||
          (sheets.length === bestResult.sheets.length &&
            (utilPct > bestResult.utilPct ||
              (utilPct === bestResult.utilPct && totalOffcutAreaM2 > bestResult.offcutAreaM2)))))
    ) {
      bestResult = { strategy, sheets, unplaced, utilPct, offcutAreaM2: totalOffcutAreaM2 };
    }
  }

  const chosen = bestResult ?? {
    strategy: "maxrects_bssf" as OptimizerStrategy,
    sheets: [],
    unplaced: [],
    utilPct: 0,
    offcutAreaM2: 0,
  };

  const byGroup: CutSheetLayout["byGroup"] = {
    carcass: { sheets: 0, utilizationPct: 0, thicknessMm: 18 },
    back: { sheets: 0, utilizationPct: 0, thicknessMm: 9 },
    door: { sheets: 0, utilizationPct: 0, thicknessMm: 18 },
  };
  for (const g of ["carcass", "back", "door"] as const) {
    const gs = chosen.sheets.filter((s) => s.materialGroup === g);
    if (gs.length) {
      const used = gs.reduce((sum, s) => sum + s.usedAreaM2, 0);
      const total = gs.reduce((sum, s) => sum + s.sheetAreaM2, 0);
      byGroup[g] = {
        sheets: gs.length,
        utilizationPct: total > 0 ? Math.round((used / total) * 1000) / 10 : 0,
        thicknessMm: gs[0].thicknessMm,
      };
    }
  }

  const totalPartsPlaced = chosen.sheets.reduce((s, sh) => s + sh.placements.length, 0);
  const reusableOffcutCount = chosen.sheets.reduce((s, sh) => s + sh.offcuts.length, 0);
  const reusableOffcutAreaM2 = Math.round(chosen.offcutAreaM2 * 100) / 100;

  const explain = tr(
    `Packed ${totalPartsPlaced} panels onto ${chosen.sheets.length} sheets (${board.widthMm}×${board.lengthMm}mm, ${kerfMm}mm kerf) via ${chosen.strategy} at ${chosen.utilPct}% board utilization (${reusableOffcutCount} reusable offcuts, ${reusableOffcutAreaM2} m²).`,
    `采用 ${chosen.strategy} 排料算法，将 ${totalPartsPlaced} 块板件排入 ${chosen.sheets.length} 张 ${board.widthMm}×${board.lengthMm}mm 原板（锯缝 ${kerfMm}mm），板材利用率 ${chosen.utilPct}%（保留 ${reusableOffcutCount} 块可用余料，共 ${reusableOffcutAreaM2} m²）。`,
    `採用 ${chosen.strategy} 排料演算法，將 ${totalPartsPlaced} 塊板件排入 ${chosen.sheets.length} 張 ${board.widthMm}×${board.lengthMm}mm 原板（鋸縫 ${kerfMm}mm），板材利用率 ${chosen.utilPct}%（保留 ${reusableOffcutCount} 塊可用餘料，共 ${reusableOffcutAreaM2} m²）。`,
    `${chosen.strategy} アルゴリズムにより ${totalPartsPlaced} 枚の部材を ${chosen.sheets.length} 枚の定尺板（${board.widthMm}×${board.lengthMm}mm・鋸刃幅 ${kerfMm}mm）へ配置。歩留まり ${chosen.utilPct}%（再利用可能な端材 ${reusableOffcutCount} 枚 / ${reusableOffcutAreaM2} m²）。`,
  );

  return {
    strategy: chosen.strategy,
    boardFormat: board,
    kerfMm,
    minOffcutMm,
    sheets: chosen.sheets,
    totalSheets: chosen.sheets.length,
    totalPartsPlaced,
    unplacedPartIds: chosen.unplaced,
    overallUtilizationPct: chosen.utilPct,
    reusableOffcutCount,
    reusableOffcutAreaM2,
    byGroup,
    explain,
  };
}
