// Stage 5: Parametric feature-wall elevation layout reusing wallIndex/wallElevation,
// deducting door/window openings, checking MEP socket/switch clearance, and computing exact
// wood slats, sintered stone split panels, French molding frames, and floating TV consoles.
import { tr } from "../electric/labels";
import type { ElecPoint } from "../electric/fixtures";
import type { ElectricalPlan } from "../electric/plan";
import { WALL_H, windowFor } from "../geometry";
import type { PlumbingPlan } from "../plumbing/plan";
import { rectMinusHoles, type Rect2D } from "../tiling/geometry";
import type { CatalogItem, Floorplan, Placement } from "../types";
import { doorsOf, project, toSegment, wallAt, wallElevation, wallIndex, type WallIndex } from "../walls";
import type {
  AccentPanelRect,
  FeatureWallConfig,
  FeatureWallGeometry,
  FeatureWallOpening,
  FloatingConsoleSpec,
  MoldingFrameRect,
  SlatStrip,
  SocketClearanceAlert,
} from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 1e-4;

/** Find horizontal opening-free spans along the wall [s0, s1] where a vertical band [y0, y1] is clear. */
function clearHorizontalSpans(
  lenM: number,
  y0: number,
  y1: number,
  openings: FeatureWallOpening[],
): [number, number][] {
  const blocking = openings
    .filter((o) => o.top > y0 + EPS && o.bottom < y1 - EPS)
    .map((o) => [Math.max(0, o.s0), Math.min(lenM, o.s1)] as [number, number])
    .sort((a, b) => a[0] - b[0]);

  const spans: [number, number][] = [];
  let cursor = 0;
  for (const [b0, b1] of blocking) {
    if (b0 > cursor + 0.05) spans.push([cursor, b0]);
    cursor = Math.max(cursor, b1);
  }
  if (lenM > cursor + 0.05) spans.push([cursor, lenM]);
  return spans;
}

/** Generate vertical wood slats across solid rectangles (deducting door/window openings & console). */
function generateWoodSlats(
  sStart: number,
  sEnd: number,
  yBottom: number,
  yTop: number,
  slatWidthMm: number,
  slatGapMm: number,
  holes: Rect2D[],
): { slats: SlatStrip[]; linearM: number } {
  const slatW = slatWidthMm / 1000;
  const pitch = (slatWidthMm + slatGapMm) / 1000;
  const span = sEnd - sStart;
  if (span < slatW + 0.02 || yTop <= yBottom + 0.1) return { slats: [], linearM: 0 };

  const solid = rectMinusHoles(sEnd, yBottom, yTop, holes)
    .map((r) => ({ x0: Math.max(sStart, r.x0), y0: Math.max(yBottom, r.y0), x1: Math.min(sEnd, r.x1), y1: Math.min(yTop, r.y1) }))
    .filter((r) => r.x1 - r.x0 > 0.01 && r.y1 - r.y0 > 0.05);

  const slats: SlatStrip[] = [];
  let linearM = 0;

  for (let x = sStart + slatGapMm / 2000; x + slatW <= sEnd - 0.005; x += pitch) {
    const cx = x + slatW / 2;
    // Collect vertical intervals covered by solid rects at slat center cx
    const vIntervals: [number, number][] = [];
    for (const sr of solid) {
      if (cx >= sr.x0 + 0.002 && cx <= sr.x1 - 0.002) {
        vIntervals.push([sr.y0, sr.y1]);
      }
    }
    if (!vIntervals.length) continue;
    vIntervals.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const iv of vIntervals) {
      const last = merged[merged.length - 1];
      if (last && iv[0] <= last[1] + 0.01) last[1] = Math.max(last[1], iv[1]);
      else merged.push([...iv]);
    }
    for (const [y0, y1] of merged) {
      const h = y1 - y0;
      if (h < 0.15) continue;
      slats.push({ s0: r3(x), s1: r3(x + slatW), y0: r3(y0), y1: r3(y1) });
      linearM += h;
    }
  }

  return { slats, linearM: r2(linearM) };
}

/** Generate symmetrical French PU / gypsum molding frames across opening-free spans. */
function generateFrenchMoldings(
  lenM: number,
  heightM: number,
  openings: FeatureWallOpening[],
): { frames: MoldingFrameRect[]; linearM: number } {
  const frames: MoldingFrameRect[] = [];
  let linearM = 0;
  const chairRailY = Math.min(0.95, heightM * 0.36);
  const topMargin = 0.16;
  const bottomMargin = 0.12;
  const railGap = 0.11;

  const fullSpans = clearHorizontalSpans(lenM, bottomMargin, heightM - topMargin, openings);

  for (const [span0, span1] of fullSpans) {
    const spanW = span1 - span0;
    if (spanW < 0.55) continue;

    // Chair rail across the solid span
    linearM += spanW;

    const sidePad = 0.14;
    const bayGap = 0.14;
    const availW = spanW - sidePad * 2;
    const bayCount = Math.max(1, Math.min(4, Math.round(availW / 0.95)));
    const bayW = (availW - bayGap * (bayCount - 1)) / bayCount;
    if (bayW < 0.32) continue;

    const upperY0 = chairRailY + railGap;
    const upperY1 = heightM - topMargin;
    const lowerY0 = bottomMargin;
    const lowerY1 = chairRailY - railGap;

    for (let i = 0; i < bayCount; i++) {
      const s0 = span0 + sidePad + i * (bayW + bayGap);
      const s1 = s0 + bayW;
      if (upperY1 - upperY0 >= 0.4) {
        const perim = 2 * ((s1 - s0) + (upperY1 - upperY0));
        frames.push({ s0: r3(s0), s1: r3(s1), y0: r3(upperY0), y1: r3(upperY1), perimeterM: r2(perim) });
        linearM += perim;
      }
      if (lowerY1 - lowerY0 >= 0.3) {
        const perim = 2 * ((s1 - s0) + (lowerY1 - lowerY0));
        frames.push({ s0: r3(s0), s1: r3(s1), y0: r3(lowerY0), y1: r3(lowerY1), perimeterM: r2(perim) });
        linearM += perim;
      }
    }
  }

  return { frames, linearM: r2(linearM) };
}

/** Check wall-mounted sockets & switches for clashes with floating consoles or molding edges. */
function checkSocketClearances(
  electricPoints: ElecPoint[],
  consoleSpec: FloatingConsoleSpec | null,
  moldingFrames: MoldingFrameRect[],
  slats: SlatStrip[],
): SocketClearanceAlert[] {
  const alerts: SocketClearanceAlert[] = [];

  for (const pt of electricPoints) {
    const s = r2(pt.s ?? 0);
    const h = r2(pt.h);

    // 1. Check floating console body clash (cabinet body occupies [elevationM, elevationM + heightM])
    if (
      consoleSpec &&
      s >= consoleSpec.s0 - 0.04 &&
      s <= consoleSpec.s1 + 0.04 &&
      h >= consoleSpec.elevationM - 0.03 &&
      h <= consoleSpec.elevationM + consoleSpec.heightM + 0.03
    ) {
      alerts.push({
        pointId: pt.id,
        device: pt.device,
        s,
        h,
        status: "conflict",
        message: tr(
          `${pt.device} at ${s.toFixed(2)} m (h=${h.toFixed(2)} m) overlaps the floating console. Move it inside a recessed back-box or above ${(consoleSpec.elevationM + consoleSpec.heightM + 0.1).toFixed(2)} m.`,
          `点位 ${pt.device}（沿墙 ${s.toFixed(2)}m，离地 ${h.toFixed(2)}m）被悬浮地台遮挡，建议改入柜内预留孔或抬高至 ${(consoleSpec.elevationM + consoleSpec.heightM + 0.1).toFixed(2)}m 以上。`,
          `點位 ${pt.device}（沿牆 ${s.toFixed(2)}m，離地 ${h.toFixed(2)}m）被懸浮地台遮擋，建議移入櫃內預留孔或抬高至 ${(consoleSpec.elevationM + consoleSpec.heightM + 0.1).toFixed(2)}m 以上。`,
          `${pt.device}（位置 ${s.toFixed(2)}m・高さ ${h.toFixed(2)}m）がフロートボードと干渉します。ボード内配線口か ${(consoleSpec.elevationM + consoleSpec.heightM + 0.1).toFixed(2)}m 以上へ移設してください。`,
        ),
      });
      continue;
    }

    // 2. Check French molding rail intersection (within ±35mm of any frame border)
    const hitsMoldingEdge = moldingFrames.some((f) => {
      const nearVert = (Math.abs(s - f.s0) < 0.035 || Math.abs(s - f.s1) < 0.035) && h >= f.y0 - 0.035 && h <= f.y1 + 0.035;
      const nearHoriz = (Math.abs(h - f.y0) < 0.035 || Math.abs(h - f.y1) < 0.035) && s >= f.s0 - 0.035 && s <= f.s1 + 0.035;
      return nearVert || nearHoriz;
    });
    if (hitsMoldingEdge) {
      alerts.push({
        pointId: pt.id,
        device: pt.device,
        s,
        h,
        status: "conflict",
        message: tr(
          `${pt.device} at ${s.toFixed(2)} m intersects a French molding rail. Shift by 60–100 mm so the faceplate sits cleanly inside the frame.`,
          `点位 ${pt.device}（沿墙 ${s.toFixed(2)}m）压在法式线框边条上，建议微调 60–100mm 避开线条免割断。`,
          `點位 ${pt.device}（沿牆 ${s.toFixed(2)}m）壓喺法式線框邊條上，建議微調 60–100mm 避開線條。`,
          `${pt.device}（位置 ${s.toFixed(2)}m）がモールディング枠に重なります。60〜100mmずらして枠内に収めてください。`,
        ),
      });
      continue;
    }

    // 3. Check wood slat cut-out awareness
    const inSlat = slats.some((sl) => s >= sl.s0 - 0.02 && s <= sl.s1 + 0.02 && h >= sl.y0 && h <= sl.y1);
    alerts.push({
      pointId: pt.id,
      device: pt.device,
      s,
      h,
      status: "clear",
      message: inSlat
        ? tr(
            `${pt.device} at ${s.toFixed(2)} m sits in the slat zone — carpenter should flush-trim slats around an 86-type box.`,
            `点位 ${pt.device}（沿墙 ${s.toFixed(2)}m）位于格栅区，木工按 86 底盒开孔齐平收口即可。`,
            `點位 ${pt.device}（沿牆 ${s.toFixed(2)}m）位於格柵區，木工按 86 底盒開孔齊平收口即可。`,
            `${pt.device}（位置 ${s.toFixed(2)}m）はルーバー範囲内です。施工時にボックス開口を整えてください。`,
          )
        : tr(
            `${pt.device} at ${s.toFixed(2)} m (h=${h.toFixed(2)} m) has clean clearance.`,
            `点位 ${pt.device}（沿墙 ${s.toFixed(2)}m，离地 ${h.toFixed(2)}m）无干涉，避让正常。`,
            `點位 ${pt.device}（沿牆 ${s.toFixed(2)}m，離地 ${h.toFixed(2)}m）無干涉，避讓正常。`,
            `${pt.device}（位置 ${s.toFixed(2)}m・高さ ${h.toFixed(2)}m）は干渉なし。`,
          ),
    });
  }

  return alerts;
}

/** Compute parametric feature-wall geometry, deducted areas, slat/molding quantities, and MEP clearance. */
export function computeFeatureWall(opts: {
  fp: Floorplan;
  config: FeatureWallConfig;
  usableHeightM?: number;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  elecPlan?: ElectricalPlan | null;
  plumbPlan?: PlumbingPlan | null;
  wIdx?: WallIndex;
}): FeatureWallGeometry | null {
  const { fp, config, placements = [], lookup, elecPlan, plumbPlan } = opts;
  const wIdx = opts.wIdx ?? wallIndex(fp);
  const room = fp.rooms.find((r) => r.id === config.roomId);
  if (!room) return null;

  const walls = wIdx.byRoom.get(room.id) ?? [];
  if (!walls.length) return null;
  const wall = wallAt(wIdx, room.id, config.wallIndex) ?? walls[0];
  const heightM = r2(Math.max(1.8, opts.usableHeightM ?? elecPlan?.settings.ceilingH ?? WALL_H));
  const lenM = r2(wall.len);

  // Resolve openings & wall-mounted electrical points via shared wallElevation() when elecPlan exists
  let openings: FeatureWallOpening[] = [];
  let electricPoints: ElecPoint[] = [];

  if (elecPlan) {
    const elev = wallElevation({
      fp,
      placements,
      lookup: lookup ?? (() => undefined),
      elecPlan,
      plumbPlan: plumbPlan ?? undefined,
      roomId: room.id,
      wallIdx: wall.index,
    });
    if (elev) {
      openings = elev.openings.map((o) => ({
        kind: o.kind,
        s0: r3(Math.max(0, o.s0)),
        s1: r3(Math.min(wall.len, o.s1)),
        bottom: r3(Math.max(0, o.bottom)),
        top: r3(Math.min(heightM, o.top)),
      }));
      electricPoints = elev.electric;
    }
  } else {
    for (const d of doorsOf(fp, wIdx, room.id)) {
      if (d.wall !== wall) continue;
      openings.push({
        kind: "door",
        s0: r3(Math.max(0, d.s - 0.45)),
        s1: r3(Math.min(wall.len, d.s + 0.45)),
        bottom: 0,
        top: Math.min(heightM, 2.1),
      });
    }
    const win = windowFor(room, fp);
    if (win && toSegment(wall, win.a) < 0.08 && toSegment(wall, win.b) < 0.08) {
      const [s0, s1] = [project(wall, win.a).s, project(wall, win.b).s].sort((a, b) => a - b);
      openings.push({
        kind: "window",
        s0: r3(Math.max(0, s0)),
        s1: r3(Math.min(wall.len, s1)),
        bottom: r3(win.sill),
        top: r3(Math.min(heightM, win.sill + win.height)),
      });
    }
  }

  const openingHoles: Rect2D[] = openings.map((o) => ({
    x0: o.s0,
    y0: o.bottom,
    x1: o.s1,
    y1: o.top,
  }));
  const solidWallRects = rectMinusHoles(wall.len, 0, heightM, openingHoles);
  const grossAreaM2 = r2(wall.len * heightM);
  const netAreaM2 = r2(solidWallRects.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0));
  const openingAreaM2 = r2(Math.max(0, grossAreaM2 - netAreaM2));

  // Optional cantilevered floating console placed on longest door-free span at y=[0.24, 0.54]
  let floatingConsole: FloatingConsoleSpec | null = null;
  if (config.includeFloatingConsole) {
    const lowSpans = clearHorizontalSpans(wall.len, 0.2, 0.6, openings).sort(
      (a, b) => (b[1] - b[0]) - (a[1] - a[0]),
    );
    const bestSpan = lowSpans[0];
    if (bestSpan && bestSpan[1] - bestSpan[0] >= 1.1) {
      const spanW = bestSpan[1] - bestSpan[0];
      const maxFit = Math.max(1.0, spanW - 0.24);
      const desired = config.consoleLengthMm ? config.consoleLengthMm / 1000 : Math.min(2.6, spanW * 0.72);
      const widthM = r2(Math.max(1.0, Math.min(maxFit, desired)));
      const mid = (bestSpan[0] + bestSpan[1]) / 2;
      floatingConsole = {
        s0: r3(mid - widthM / 2),
        s1: r3(mid + widthM / 2),
        widthM,
        depthM: 0.36,
        heightM: 0.28,
        elevationM: 0.24,
        color: config.style === "floating_tv" ? config.accentColor : "#3c3732",
      };
    }
  }

  const panels: AccentPanelRect[] = [];
  let slats: SlatStrip[] = [];
  let slatLinearM = 0;
  let moldingFrames: MoldingFrameRect[] = [];
  let moldingLinearM = 0;
  let accentPanelAreaM2 = 0;
  let ledBacklightM = 0;

  const consoleHole: Rect2D[] = floatingConsole
    ? [{ x0: floatingConsole.s0, y0: floatingConsole.elevationM, x1: floatingConsole.s1, y1: floatingConsole.elevationM + floatingConsole.heightM }]
    : [];

  if (config.style === "wood_slats") {
    // Full solid-wall vertical wood slats on acoustic backing, deducting openings & floating console
    const gen = generateWoodSlats(
      0.06,
      wall.len - 0.06,
      0.09,
      heightM - 0.02,
      config.slatWidthMm,
      config.slatGapMm,
      [...openingHoles, ...consoleHole],
    );
    slats = gen.slats;
    slatLinearM = gen.linearM;
    for (const sr of solidWallRects) {
      const area = r2((sr.x1 - sr.x0) * (sr.y1 - sr.y0));
      if (area < 0.05) continue;
      panels.push({
        s0: r3(sr.x0),
        s1: r3(sr.x1),
        y0: r3(sr.y0),
        y1: r3(sr.y1),
        areaM2: area,
        role: "backing",
        color: config.secondaryColor ?? "#e8e3da",
      });
    }
    accentPanelAreaM2 = r2(netAreaM2 * 0.35); // acoustic felt / timber sub-backing
    if (config.ledBacklight) {
      ledBacklightM = r2(heightM * 2 + (floatingConsole ? floatingConsole.widthM : 0));
    }
  } else if (config.style === "stone_split") {
    // 65% sintered stone slab + 35% flanking vertical wood slats (deducting openings)
    const splitS = r3(wall.len * 0.65);
    const stoneSolid = rectMinusHoles(splitS, 0.09, heightM - 0.02, [...openingHoles, ...consoleHole]);
    for (const sr of stoneSolid) {
      const area = r2((sr.x1 - sr.x0) * (sr.y1 - sr.y0));
      if (area < 0.04) continue;
      panels.push({
        s0: r3(sr.x0),
        s1: r3(sr.x1),
        y0: r3(sr.y0),
        y1: r3(sr.y1),
        areaM2: area,
        role: "stone",
        color: config.accentColor,
      });
      accentPanelAreaM2 += area;
    }
    accentPanelAreaM2 = r2(accentPanelAreaM2);
    const gen = generateWoodSlats(
      splitS + 0.04,
      wall.len - 0.06,
      0.09,
      heightM - 0.02,
      config.slatWidthMm,
      config.slatGapMm,
      [...openingHoles, ...consoleHole],
    );
    slats = gen.slats;
    slatLinearM = gen.linearM;
    if (config.ledBacklight) {
      // Vertical recessed LED wash along stone/slat split + under-console
      ledBacklightM = r2(heightM - 0.1 + (floatingConsole ? floatingConsole.widthM : 0));
    }
  } else if (config.style === "french_molding") {
    const gen = generateFrenchMoldings(wall.len, heightM, openings);
    moldingFrames = gen.frames;
    moldingLinearM = r2(gen.linearM);
    for (const sr of solidWallRects) {
      const area = r2((sr.x1 - sr.x0) * (sr.y1 - sr.y0));
      if (area < 0.05) continue;
      panels.push({
        s0: r3(sr.x0),
        s1: r3(sr.x1),
        y0: r3(sr.y0),
        y1: r3(sr.y1),
        areaM2: area,
        role: "paint",
        color: config.accentColor,
      });
    }
    accentPanelAreaM2 = netAreaM2;
    if (config.ledBacklight && floatingConsole) {
      ledBacklightM = r2(floatingConsole.widthM);
    }
  } else {
    // floating_tv: architectural backdrop panel + flanking wood slats + floating TV console
    const sideBand = Math.min(0.55, wall.len * 0.16);
    const midS0 = sideBand;
    const midS1 = Math.max(midS0 + 0.8, wall.len - sideBand);

    // Central raised backdrop panel (deducting openings & console)
    const backdropRects = rectMinusHoles(midS1, 0.09, heightM - 0.04, [...openingHoles, ...consoleHole])
      .map((r) => ({ x0: Math.max(midS0, r.x0), y0: r.y0, x1: Math.min(midS1, r.x1), y1: r.y1 }))
      .filter((r) => r.x1 - r.x0 > 0.05 && r.y1 - r.y0 > 0.05);

    for (const sr of backdropRects) {
      const area = r2((sr.x1 - sr.x0) * (sr.y1 - sr.y0));
      panels.push({
        s0: r3(sr.x0),
        s1: r3(sr.x1),
        y0: r3(sr.y0),
        y1: r3(sr.y1),
        areaM2: area,
        role: "stone",
        color: config.secondaryColor ?? "#e6e1d8",
      });
      accentPanelAreaM2 += area;
    }
    accentPanelAreaM2 = r2(accentPanelAreaM2);

    // Flanking wood slats on left & right wings
    const leftSlats = generateWoodSlats(0.05, midS0 - 0.02, 0.09, heightM - 0.04, config.slatWidthMm, config.slatGapMm, openingHoles);
    const rightSlats = generateWoodSlats(midS1 + 0.02, wall.len - 0.05, 0.09, heightM - 0.04, config.slatWidthMm, config.slatGapMm, openingHoles);
    slats = [...leftSlats.slats, ...rightSlats.slats];
    slatLinearM = r2(leftSlats.linearM + rightSlats.linearM);

    if (config.ledBacklight) {
      ledBacklightM = r2((heightM - 0.12) * 2 + (floatingConsole ? floatingConsole.widthM : 0));
    }
  }

  const socketChecks = checkSocketClearances(electricPoints, floatingConsole, moldingFrames, slats);

  return {
    config: { ...config, wallIndex: wall.index },
    roomId: room.id,
    wallIndex: wall.index,
    wallA: wall.a,
    wallB: wall.b,
    wallU: wall.u,
    inward: wall.n,
    lenM,
    heightM,
    grossAreaM2,
    openingAreaM2,
    netAreaM2,
    openings,
    slats,
    slatCount: slats.length,
    slatLinearM,
    moldingFrames,
    moldingLinearM,
    panels,
    accentPanelAreaM2,
    floatingConsole,
    ledBacklightM,
    socketChecks,
  };
}
