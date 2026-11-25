// Stage 11: Parametric Structural Elements Engine
// Covers structural columns, kitchen/bath exhaust flues, vertical pipe shafts, arched doorways (radius/spring-height),
// and recessed wall niches with exact floor/wall area deductions, waterproofing & plastering notes.
import { tr } from "../electric/labels";
import { roomInterior } from "../geometry";
import { findMarket, MARKETS } from "../markets";
import type { Floorplan, I18n } from "../types";
import { MARKET_RENO_LABOR_MULT } from "./demolition";
import type {
  StructuralElement,
  StructuralElementKind,
  StructuralElementReport,
  StructuralSummary,
} from "./types";

export const STRUCTURAL_KIND_LABEL: Record<StructuralElementKind, I18n> = {
  column: tr("Structural Column", "结构承重柱", "結構承重柱", "構造柱"),
  flue: tr("Kitchen / Bath Exhaust Flue", "厨房 / 卫生间烟道", "廚房 / 浴室煙道", "排気ダクト・煙道"),
  pipe_shaft: tr("Vertical Pipe Shaft", "下水立管 / 包管", "下水立管 / 包管", "パイプシャフト（PS）"),
  arch_doorway: tr("Arched Doorway", "弧形拱门造型", "弧形拱門造型", "アーチ開口・垂れ壁"),
  wall_niche: tr("Recessed Wall Niche", "嵌入式壁龛收纳", "嵌入式壁龕收納", "埋め込み壁ニッチ"),
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Compute deterministic arch doorway curve geometry:
 * - Given opening width W, total opening height H, and optional radius R / spring height S:
 * - Default semicircular arch has R = W/2 and springHeight = H - R.
 * - For segmental arch (R > W/2), sagitta = R - sqrt(R^2 - (W/2)^2), arc angle = 2*asin((W/2)/R).
 */
export function computeArchGeometry(el: StructuralElement): {
  radiusMm: number;
  springHeightMm: number;
  sagittaMm: number;
  curveLengthM: number;
  headerDropMm: number;
  spandrelAreaM2: number;
} {
  const halfW = Math.max(150, el.widthMm / 2);
  const radiusMm = Math.max(halfW, el.archRadiusMm ?? halfW);
  const sinHalf = Math.min(1, halfW / radiusMm);
  const centralAngleRad = 2 * Math.asin(sinHalf);
  const sagittaMm = Math.round(radiusMm - Math.sqrt(Math.max(0, radiusMm * radiusMm - halfW * halfW)));
  const maxSpring = Math.max(1200, el.heightMm - sagittaMm);
  const springHeightMm = Math.min(maxSpring, Math.max(1000, el.archSpringHeightMm ?? el.heightMm - sagittaMm));
  const curveLengthM = r3((radiusMm * centralAngleRad) / 1000);
  // Area of the two spandrel corner triangles filled by arched header formwork
  const rectHeadM2 = (el.widthMm * sagittaMm) / 1e6;
  const circleSegM2 = (0.5 * radiusMm * radiusMm * (centralAngleRad - Math.sin(centralAngleRad))) / 1e6;
  const spandrelAreaM2 = r3(Math.max(0.02, rectHeadM2 - circleSegM2));
  return {
    radiusMm: Math.round(radiusMm),
    springHeightMm: Math.round(springHeightMm),
    sagittaMm,
    curveLengthM,
    headerDropMm: sagittaMm,
    spandrelAreaM2,
  };
}

/**
 * Evaluate all structural elements (columns, flues, pipe shafts, arched doorways, wall niches)
 * for exact floor/wall area deductions, waterproofing, plastering, and market-aware cost estimates.
 */
export function evaluateStructuralElements(
  elements: StructuralElement[],
  opts: { fp?: Floorplan; marketCode?: string } = {},
): StructuralSummary {
  const market = findMarket(opts.marketCode ?? "SG") ?? MARKETS[0];
  const laborMult = MARKET_RENO_LABOR_MULT[market.code] ?? 2.0;

  const items: StructuralElementReport[] = [];
  const allNotes: I18n[] = [];

  let totalFloorDeductionM2 = 0;
  let totalWaterproofingM2 = 0;
  let totalPlasteringM2 = 0;
  let totalCostCny = 0;

  for (const el of elements) {
    const wM = Math.max(0.1, el.widthMm / 1000);
    const dM = Math.max(0.08, el.depthMm / 1000);
    const hM = Math.max(0.2, el.heightMm / 1000);
    const room = opts.fp?.rooms.find((r) => r.id === el.roomId);
    const isWetRoom = room?.kind === "bathroom" || room?.kind === "kitchen";

    let floorDeductionM2 = 0;
    let wallAreaDeltaM2 = 0;
    let archCurveLengthM = 0;
    let archHeaderDropMm = 0;
    let nicheVolumeLiters = 0;
    let waterproofingAreaM2 = 0;
    let plasteringAreaM2 = 0;
    let costCny = 0;
    const notes: I18n[] = [];

    if (el.kind === "column") {
      floorDeductionM2 = r3(wM * dM);
      plasteringAreaM2 = r2(2 * (wM + dM) * hM);
      wallAreaDeltaM2 = plasteringAreaM2; // adds 4 vertical faces to paint/tile
      costCny = r2(plasteringAreaM2 * 65 + 120); // corner beads + skim coat
      notes.push(
        tr(
          `Column ${el.widthMm}×${el.depthMm}mm deducts ${r2(floorDeductionM2)} m² floor area; protect all 4 edges with PVC/metal corner beads.`,
          `承重柱 ${el.widthMm}×${el.depthMm}mm 净占地面 ${r2(floorDeductionM2)} ㎡，四角需加装阳角护角条防磕碰与空鼓。`,
          `承重柱 ${el.widthMm}×${el.depthMm}mm 淨佔地面 ${r2(floorDeductionM2)} ㎡，四角需加裝陽角護角條防磕碰與空鼓。`,
          `柱 ${el.widthMm}×${el.depthMm}mm（床控除 ${r2(floorDeductionM2)} ㎡）：4隅にコーナービード補強を推奨。`,
        ),
      );
    } else if (el.kind === "flue") {
      floorDeductionM2 = r3(wM * dM);
      plasteringAreaM2 = r2((wM + dM) * hM * 1.5); // exposed faces (typically 2-3 faces in corner)
      wallAreaDeltaM2 = plasteringAreaM2;
      costCny = r2(580 + plasteringAreaM2 * 95); // red-brick/cement-board wrap + fiberglass mesh + check valve
      notes.push(
        tr(
          `Exhaust flue (${el.widthMm}×${el.depthMm}mm): wrap with alkali-resistant mesh + thin mortar/brick before tiling; install a dual-flap oil-smoke check valve.`,
          `烟道包覆（${el.widthMm}×${el.depthMm}mm）：贴砖前须挂钢丝网抹灰或单砖包砌防开裂，并预装防串味止逆阀。`,
          `煙道包覆（${el.widthMm}×${el.depthMm}mm）：貼磚前須掛鋼絲網批盪或單磚包砌防開裂，並預裝防串味止逆閥。`,
          `煙道（${el.widthMm}×${el.depthMm}mm）：タイル下地に割れ防止メッシュ施工＋逆流防止ダンパー設置を推奨。`,
        ),
      );
    } else if (el.kind === "pipe_shaft") {
      floorDeductionM2 = r3(wM * dM);
      plasteringAreaM2 = r2((wM + dM) * hM * 1.4);
      wallAreaDeltaM2 = plasteringAreaM2;
      waterproofingAreaM2 = isWetRoom ? r2((wM + dM) * Math.min(hM, 1.8) * 1.4) : 0;
      const wrapCost = el.soundproofWrap !== false ? 320 : 0;
      costCny = r2(420 + wrapCost + plasteringAreaM2 * 85 + waterproofingAreaM2 * 55);
      notes.push(
        tr(
          `Pipe shaft (${el.widthMm}×${el.depthMm}mm): ${el.soundproofWrap !== false ? "includes acoustic soundproof cotton + damping wrap" : "recommend adding soundproof cotton wrap"}; reserve an accessible cleanout hatch and waterproof up to 1.8m.`,
          `包立管（${el.widthMm}×${el.depthMm}mm）：${el.soundproofWrap !== false ? "已含阻尼隔音棉包管" : "建议加装阻尼隔音棉降噪"}；底部须预留检修口，湿区防水刷至 1.8m 高。`,
          `包立管（${el.widthMm}×${el.depthMm}mm）：${el.soundproofWrap !== false ? "已含阻尼隔音棉包管" : "建議加裝阻尼隔音棉降噪"}；底部須預留檢修口，濕區防水刷至 1.8m 高。`,
          `PS包管（${el.widthMm}×${el.depthMm}mm）：${el.soundproofWrap !== false ? "防音材巻き込み済" : "防音シート施工を推奨"}・点検口確保と水回り防水1.8m以上が必要です。`,
        ),
      );
    } else if (el.kind === "arch_doorway") {
      const arch = computeArchGeometry(el);
      archCurveLengthM = arch.curveLengthM;
      archHeaderDropMm = arch.headerDropMm;
      // Arched opening deducts doorway opening from wall area, adds curved soffit reveal plastering
      const revealArea = r2((arch.curveLengthM + (2 * arch.springHeightMm) / 1000) * dM);
      plasteringAreaM2 = r2(revealArea + arch.spandrelAreaM2 * 2);
      wallAreaDeltaM2 = r2(-(wM * hM - arch.spandrelAreaM2));
      costCny = r2(680 + arch.curveLengthM * 260 + plasteringAreaM2 * 85); // bending plywood / gypsum arch mold + finish
      notes.push(
        tr(
          `Arch doorway ${el.widthMm}×${el.heightMm}mm (R=${arch.radiusMm}mm, spring=${arch.springHeightMm}mm, arc=${arch.curveLengthM}m): frame with double-layer curved gypsum / kerfed plywood + flexible arch bead.`,
          `拱形门洞 ${el.widthMm}×${el.heightMm}mm（半径 R=${arch.radiusMm}mm，起拱高 ${arch.springHeightMm}mm，弧长 ${arch.curveLengthM}m）：采用阻燃欧松板打底 + 弧形柔性护角条顺滑收口。`,
          `拱形門洞 ${el.widthMm}×${el.heightMm}mm（半徑 R=${arch.radiusMm}mm，起拱高 ${arch.springHeightMm}mm，弧長 ${arch.curveLengthM}m）：採用阻燃歐松板打底 + 弧形柔性護角條順滑收口。`,
          `アーチ開口 ${el.widthMm}×${el.heightMm}mm（R=${arch.radiusMm}mm・起拱 ${arch.springHeightMm}mm）：曲げ合板下地＋アーチ用コーナー材で仕上げます。`,
        ),
      );
    } else if (el.kind === "wall_niche") {
      const shelves = Math.max(0, Math.min(5, el.shelfCount ?? 2));
      nicheVolumeLiters = r2(wM * dM * hM * 1000);
      // 5 interior surfaces (back + 2 sides + top + bottom)
      const innerSurface = r2(wM * hM + 2 * dM * hM + 2 * wM * dM);
      plasteringAreaM2 = innerSurface;
      waterproofingAreaM2 = isWetRoom ? r2(innerSurface * 1.25) : 0; // overlap 150mm around perimeter
      const shelfCost = shelves * 165;
      const ledCost = el.ledBacklight ? 260 : 0;
      costCny = r2(480 + innerSurface * 140 + waterproofingAreaM2 * 65 + shelfCost + ledCost);
      notes.push(
        tr(
          `Recessed niche ${el.widthMm}×${el.heightMm}×${el.depthMm}mm (${nicheVolumeLiters}L, ${shelves} shelves${el.ledBacklight ? " + IP65 LED" : ""}): ${isWetRoom ? "apply 2 coats flexible waterproofing + 3mm outward drainage slope on bottom sill" : "ensure non-load-bearing wall or build false bump-out wall"}.`,
          `嵌入式壁龛 ${el.widthMm}×${el.heightMm}×${el.depthMm}mm（容积 ${nicheVolumeLiters}L，${shelves} 层隔板${el.ledBacklight ? " + 防潮灯带" : ""}）：${isWetRoom ? "湿区须刷两遍柔性防水，底板做 3mm 外斜坡排水防积水" : "仅限非承重墙体开槽或配合假墙砌筑"}。`,
          `嵌入式壁龕 ${el.widthMm}×${el.heightMm}×${el.depthMm}mm（容積 ${nicheVolumeLiters}L，${shelves} 層隔板${el.ledBacklight ? " + 防潮燈帶" : ""}）：${isWetRoom ? "濕區須刷兩遍柔性防水，底板做 3mm 外斜坡排水防積水" : "僅限非承重牆體開槽或配合假牆砌築"}。`,
          `壁ニッチ ${el.widthMm}×${el.heightMm}×${el.depthMm}mm（${nicheVolumeLiters}L・棚${shelves}段${el.ledBacklight ? "＋防湿LED" : ""}）：${isWetRoom ? "水回りは2回防水＋底面3mm水勾配を確保" : "非耐力壁またはふかし壁内に施工してください"}。`,
        ),
      );
    }

    totalFloorDeductionM2 += floorDeductionM2;
    totalWaterproofingM2 += waterproofingAreaM2;
    totalPlasteringM2 += plasteringAreaM2;
    totalCostCny += costCny;
    allNotes.push(...notes);

    items.push({
      elementId: el.id,
      kind: el.kind,
      roomId: el.roomId,
      floorDeductionM2: r3(floorDeductionM2),
      wallAreaDeltaM2: r2(wallAreaDeltaM2),
      archCurveLengthM,
      archHeaderDropMm,
      nicheVolumeLiters,
      waterproofingAreaM2,
      plasteringAreaM2,
      costCny,
      notes,
    });
  }

  totalFloorDeductionM2 = r3(totalFloorDeductionM2);
  totalWaterproofingM2 = r2(totalWaterproofingM2);
  totalPlasteringM2 = r2(totalPlasteringM2);
  totalCostCny = r2(totalCostCny);

  const marketAdjustedCny = totalCostCny * laborMult;
  const lowLocal = r2(marketAdjustedCny * 0.85 * market.perCny);
  const highLocal = r2(marketAdjustedCny * 1.15 * market.perCny);

  const explain: I18n[] = [];
  if (items.length > 0) {
    explain.push(
      tr(
        `${items.length} structural/architectural element(s): floor deduction ${totalFloorDeductionM2} m², plastering/finishing ${totalPlasteringM2} m²${totalWaterproofingM2 > 0 ? `, wet-zone waterproofing ${totalWaterproofingM2} m²` : ""}.`,
        `结构与建筑造型共 ${items.length} 项：净占地面扣减 ${totalFloorDeductionM2} ㎡，抹灰/包覆造型 ${totalPlasteringM2} ㎡${totalWaterproofingM2 > 0 ? `，湿区加强防水 ${totalWaterproofingM2} ㎡` : ""}。`,
        `結構與建築造型共 ${items.length} 項：淨佔地面扣減 ${totalFloorDeductionM2} ㎡，批盪/包覆造型 ${totalPlasteringM2} ㎡${totalWaterproofingM2 > 0 ? `，濕區加強防水 ${totalWaterproofingM2} ㎡` : ""}。`,
        `構造・造作 ${items.length} 件：床面積控除 ${totalFloorDeductionM2} ㎡、左官・造作 ${totalPlasteringM2} ㎡${totalWaterproofingM2 > 0 ? `、防水 ${totalWaterproofingM2} ㎡` : ""}。`,
      ),
    );
  }

  return {
    items,
    totalFloorDeductionM2,
    totalWaterproofingM2,
    totalPlasteringM2,
    totalCostCny,
    lowLocal,
    highLocal,
    currency: market.currency,
    notes: allNotes,
    explain,
  };
}

/** Suggest a realistic starter set of structural elements (flue, pipe shaft, arch doorway, bath niche) for any floorplan. */
export function suggestStructuralForFloorplan(fp: Floorplan, ceilingH = 2.6): StructuralElement[] {
  const fullMm = Math.round(ceilingH * 1000);
  const out: StructuralElement[] = [];

  const kitchen = fp.rooms.find((r) => r.kind === "kitchen");
  if (kitchen) {
    const p = kitchen.polygon[0] ?? roomInterior(kitchen.polygon);
    const c = roomInterior(kitchen.polygon);
    out.push({
      id: "st-flue-1",
      roomId: kitchen.id,
      label: "Kitchen Flue",
      kind: "flue",
      x: r2(p.x + (c.x - p.x) * 0.18),
      z: r2(p.z + (c.z - p.z) * 0.18),
      widthMm: 450,
      depthMm: 380,
      heightMm: fullMm,
      soundproofWrap: true,
    });
  }

  const bath = fp.rooms.find((r) => r.kind === "bathroom");
  if (bath) {
    const p = bath.polygon[0] ?? roomInterior(bath.polygon);
    const c = roomInterior(bath.polygon);
    out.push({
      id: "st-pipe-1",
      roomId: bath.id,
      label: "Bath Pipe Shaft",
      kind: "pipe_shaft",
      x: r2(p.x + (c.x - p.x) * 0.16),
      z: r2(p.z + (c.z - p.z) * 0.16),
      widthMm: 280,
      depthMm: 280,
      heightMm: fullMm,
      soundproofWrap: true,
    });
    out.push({
      id: "st-niche-1",
      roomId: bath.id,
      label: "Shower Wall Niche",
      kind: "wall_niche",
      x: r2(c.x),
      z: r2(c.z),
      widthMm: 600,
      depthMm: 140,
      heightMm: 900,
      sillHeightMm: 1000,
      shelfCount: 2,
      ledBacklight: true,
    });
  }

  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  if (living) {
    const c = roomInterior(living.polygon);
    out.push({
      id: "st-arch-1",
      roomId: living.id,
      label: "Hallway Archway",
      kind: "arch_doorway",
      x: r2(c.x + 0.8),
      z: r2(c.z),
      widthMm: 1100,
      depthMm: 180,
      heightMm: 2250,
      archRadiusMm: 550,
      archSpringHeightMm: 1700,
    });
  }

  return out;
}
