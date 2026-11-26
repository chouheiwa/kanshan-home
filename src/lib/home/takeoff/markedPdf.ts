// Annotated PDF construction & takeoff sheet exporter using pdf-lib (MIT).
// Clean-room pure TypeScript inspired by HexNinja555/opentakeoff (Apache-2.0) and laurent512/opencalque (MIT).
// Works identically in browser and Node with zero DOM/Canvas requirement.

import { LineCapStyle, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { roomInterior } from "../geometry";
import type { ElectricalPlan } from "../electric/plan";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, Lang, Placement, Pt, Room, Units, WallClue } from "../types";
import { fmtArea, fmtRoomLen } from "../units";
import { computeDimensionChains, computeQuantities } from "../plan2d/dimensions";
import { computeWallMitres, fromFloorplan, openingWorldEndpoints, type Plan2DModel } from "../plan2d/walls";
import type { ScaleProvenance } from "./scale";

export type MarkedPdfOptions = {
  title?: string;
  subtitle?: string;
  lang?: Lang;
  units?: Units;
  pageSize?: "A4" | "A3";
  model?: Plan2DModel;
  placements?: Placement[];
  lookup?: (id: string) => CatalogItem | undefined;
  electrical?: ElectricalPlan;
  plumbing?: PlumbingPlan;
  wallClues?: WallClue[];
  provenance?: ScaleProvenance;
  northDeg?: number;
  createdAt?: number;
};

const ROOM_FILL: Record<Room["kind"], [number, number, number]> = {
  living: [0.97, 0.95, 0.90],
  dining: [0.965, 0.945, 0.90],
  bedroom: [0.93, 0.95, 0.98],
  washitsu: [0.93, 0.955, 0.90],
  study: [0.935, 0.945, 0.975],
  kitchen: [0.98, 0.93, 0.89],
  bathroom: [0.89, 0.96, 0.96],
  laundry: [0.90, 0.955, 0.965],
  balcony: [0.92, 0.97, 0.92],
  terrace: [0.915, 0.965, 0.915],
  courtyard: [0.90, 0.965, 0.90],
  basement: [0.925, 0.93, 0.94],
  garage: [0.915, 0.92, 0.93],
  genkan: [0.945, 0.935, 0.92],
  stairwell: [0.93, 0.93, 0.93],
  void: [0.95, 0.97, 0.99],
  other: [0.95, 0.95, 0.94],
};

const KIND_ASCII: Record<Room["kind"], string> = {
  living: "Living",
  dining: "Dining",
  bedroom: "Bedroom",
  washitsu: "Washitsu",
  study: "Study",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  laundry: "Laundry",
  balcony: "Balcony",
  terrace: "Terrace",
  courtyard: "Courtyard",
  basement: "Basement",
  garage: "Garage",
  genkan: "Genkan",
  stairwell: "Stairwell",
  void: "Void",
  other: "Room",
};

/**
 * Standard Helvetica/HelveticaBold in pdf-lib uses WinAnsi encoding.
 * Convert common typographic symbols and strip non-WinAnsi characters safely so drawText never throws.
 */
export function toPdfSafeText(text: string, fallback = ""): string {
  const normalized = text
    .replaceAll("㎡", "m2")
    .replaceAll("m²", "m2")
    .replaceAll("m³", "m3")
    .replaceAll("′", "'")
    .replaceAll("″", '"')
    .replaceAll("×", "x")
    .replaceAll("·", "|")
    .replaceAll("—", "-")
    .replaceAll("–", "-")
    .replaceAll("’", "'")
    .replaceAll("‘", "'")
    .replaceAll("“", '"')
    .replaceAll("”", '"');
  // Keep printable ASCII (0x20..0x7E) and trim stray leading/trailing separators left after stripping CJK
  const ascii = normalized
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s|:-]+|[\s|:-]+$/g, "")
    .trim();
  return ascii || fallback;
}

function pdfRoomName(room: Pick<Room, "id" | "name" | "kind">, lang: Lang): string {
  const preferred = toPdfSafeText(room.name[lang] ?? "");
  if (preferred) return preferred;
  const english = toPdfSafeText(room.name.en ?? "");
  if (english) return english;
  return `${KIND_ASCII[room.kind]} (${room.id})`;
}

function drawPolygonPath(
  page: PDFPage,
  pts: Array<{ x: number; y: number }>,
  opts: { fill?: ReturnType<typeof rgb>; stroke?: ReturnType<typeof rgb>; strokeWidth?: number; opacity?: number },
): void {
  if (pts.length < 3) return;
  const parts = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`);
  parts.push("Z");
  // pdf-lib drawSvgPath uses top-down Y relative to the origin, so we flip Y relative to page height
  const h = page.getHeight();
  const svgParts = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${(h - p.y).toFixed(2)}`);
  svgParts.push("Z");
  page.drawSvgPath(svgParts.join(" "), {
    x: 0,
    y: h,
    color: opts.fill,
    borderColor: opts.stroke,
    borderWidth: opts.strokeWidth ?? 0,
    opacity: opts.opacity ?? 1,
  });
}

function drawCenteredText(page: PDFPage, font: PDFFont, text: string, cx: number, cy: number, size: number, color: ReturnType<typeof rgb>): void {
  const safe = toPdfSafeText(text);
  if (!safe) return;
  const w = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: cx - w / 2, y: cy - size / 3, size, font, color });
}

function furnitureBox(p: Placement, item: CatalogItem): Pt[] {
  const rad = (p.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = item.w / 2;
  const hd = item.d / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([lx, lz]) => ({
    x: p.x + lx * cos - lz * sin,
    z: p.z + lx * sin + lz * cos,
  }));
}

/**
 * Generate an annotated A4/A3 landscape construction & takeoff PDF sheet (returns PDF bytes).
 */
export async function exportMarkedPdf(
  fp: Floorplan & { wallClues?: WallClue[] },
  opts: MarkedPdfOptions = {},
): Promise<Uint8Array> {
  const lang = opts.lang ?? "en";
  const units = opts.units ?? "metric";
  const model = opts.model ?? fromFloorplan(fp, { includeInferredWindows: true });
  const qty = computeQuantities(model);
  const dims = computeDimensionChains(model, { units });
  const mitres = computeWallMitres(model);
  const wallById = new Map(model.walls.map((w) => [w.id, w]));

  const doc = await PDFDocument.create();
  const titleSafe = toPdfSafeText(opts.title ?? fp.name.en ?? fp.name[lang] ?? "Kanshan Home Floorplan", "Kanshan Home Floorplan");
  doc.setTitle(`${titleSafe} - Annotated Takeoff Sheet`);
  doc.setCreator("Kanshan Home (kanshan-home)");
  doc.setProducer("pdf-lib (MIT)");

  // Landscape A4 (842 x 595 pt) or A3 (1191 x 842 pt)
  const [pageW, pageH] = opts.pageSize === "A3" ? [1190.55, 841.89] : [841.89, 595.28];
  const page = doc.addPage([pageW, pageH]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.18, 0.2, 0.18);
  const muted = rgb(0.45, 0.45, 0.43);
  const line = rgb(0.82, 0.81, 0.78);
  const accent = rgb(0.16, 0.42, 0.31);
  const warn = rgb(0.84, 0.46, 0.15);

  const margin = 26;
  const headerH = 44;
  const sidebarW = opts.pageSize === "A3" ? 290 : 225;

  // Outer architectural frame
  page.drawRectangle({
    x: margin,
    y: margin,
    width: pageW - margin * 2,
    height: pageH - margin * 2,
    borderColor: ink,
    borderWidth: 1,
    color: rgb(1, 1, 1),
  });

  // Top Header Bar
  const headerY = pageH - margin - headerH;
  page.drawRectangle({
    x: margin,
    y: headerY,
    width: pageW - margin * 2,
    height: headerH,
    color: rgb(0.97, 0.96, 0.93),
    borderColor: line,
    borderWidth: 0.75,
  });

  page.drawText(titleSafe.slice(0, 62), { x: margin + 12, y: headerY + 24, size: 13, font: bold, color: ink });
  const dateStr = new Date(opts.createdAt ?? Date.now()).toISOString().slice(0, 10);
  const subParts = [
    opts.subtitle ? toPdfSafeText(opts.subtitle) : "Annotated Floorplan & Takeoff Sheet",
    `Area: ${toPdfSafeText(fmtArea(qty.totalAreaM2, units))}`,
    `${qty.rooms.length} rooms`,
    dateStr,
  ].filter(Boolean);
  page.drawText(subParts.join("  |  "), { x: margin + 12, y: headerY + 9, size: 8.5, font, color: muted });
  page.drawText("KANSHAN HOME", { x: pageW - margin - 92, y: headerY + 17, size: 9.5, font: bold, color: accent });

  // Main plan viewport box (left area)
  const vpX = margin + 10;
  const vpY = margin + 10;
  const vpW = pageW - margin * 2 - sidebarW - 20;
  const vpH = headerY - margin - 20;

  page.drawRectangle({
    x: vpX,
    y: vpY,
    width: vpW,
    height: vpH,
    color: rgb(0.99, 0.985, 0.97),
    borderColor: line,
    borderWidth: 0.75,
  });

  // Compute world -> PDF page transform (fitting exterior dimension margins cleanly)
  const padM = 1.45;
  const worldMinX = fp.bounds.minX - padM;
  const worldMaxX = fp.bounds.maxX + padM;
  const worldMinZ = fp.bounds.minZ - padM;
  const worldMaxZ = fp.bounds.maxZ + padM;
  const worldW = Math.max(1, worldMaxX - worldMinX);
  const worldD = Math.max(1, worldMaxZ - worldMinZ);
  const ptPerM = Math.min((vpW - 24) / worldW, (vpH - 36) / worldD);
  const offsetX = vpX + (vpW - worldW * ptPerM) / 2;
  const offsetY = vpY + 16 + (vpH - 24 - worldD * ptPerM) / 2;

  // Map kanshan world (x right, z down) -> PDF (x right, y up)
  const toPdf = (p: Pt) => ({
    x: offsetX + (p.x - worldMinX) * ptPerM,
    y: offsetY + (worldMaxZ - p.z) * ptPerM,
  });

  // 1. Room fills
  for (const room of model.rooms) {
    const [r, g, b] = ROOM_FILL[room.kind] ?? ROOM_FILL.other;
    drawPolygonPath(page, room.polygon.map(toPdf), { fill: rgb(r, g, b), stroke: line, strokeWidth: 0.4 });
  }

  // 2. Furniture footprints (under walls)
  if (opts.placements?.length && opts.lookup) {
    for (const p of opts.placements) {
      const item = opts.lookup(p.itemId);
      if (!item) continue;
      drawPolygonPath(page, furnitureBox(p, item).map(toPdf), {
        fill: rgb(0.91, 0.87, 0.79),
        stroke: rgb(0.55, 0.48, 0.39),
        strokeWidth: 0.6,
        opacity: 0.75,
      });
    }
  }

  // 3. Thick mitred walls
  for (const mitre of mitres) {
    const wall = wallById.get(mitre.wallId);
    const isStructural = wall?.role === "structural";
    drawPolygonPath(page, mitre.outline.map(toPdf), {
      fill: isStructural ? rgb(0.84, 0.46, 0.15) : rgb(0.24, 0.27, 0.23),
      stroke: rgb(0.15, 0.17, 0.15),
      strokeWidth: 0.5,
    });
  }

  // Explicit structural clues
  for (const clue of opts.wallClues ?? model.wallClues ?? fp.wallClues ?? []) {
    page.drawLine({
      start: toPdf(clue.a),
      end: toPdf(clue.b),
      thickness: 2.2,
      color: warn,
      dashArray: clue.reason === "thick" ? [4, 3] : undefined,
      lineCap: LineCapStyle.Round,
    });
  }

  // 4. Doors & Windows
  for (const op of model.openings) {
    const geom = openingWorldEndpoints(op, model);
    if (!geom) continue;
    const pa = toPdf(geom.a);
    const pb = toPdf(geom.b);
    if (op.kind === "door") {
      // Clear opening gap + swing leaf line + arc approximation
      page.drawLine({ start: pa, end: pb, thickness: Math.max(3, 0.24 * ptPerM), color: rgb(1, 1, 1) });
      const swing = op.swingDir ?? 1;
      const leafEnd: Pt = { x: geom.a.x + geom.nx * swing * op.width, z: geom.a.z + geom.nz * swing * op.width };
      page.drawLine({ start: pa, end: toPdf(leafEnd), thickness: 1.1, color: accent });
      // Quarter-circle swing arc (8 segments)
      const steps = 8;
      let prev = pb;
      for (let s = 1; s <= steps; s++) {
        const theta = (s / steps) * (Math.PI / 2);
        const arcPt: Pt = {
          x: geom.a.x + (geom.ux * Math.cos(theta) + geom.nx * swing * Math.sin(theta)) * op.width,
          z: geom.a.z + (geom.uz * Math.cos(theta) + geom.nz * swing * Math.sin(theta)) * op.width,
        };
        const cur = toPdf(arcPt);
        page.drawLine({ start: prev, end: cur, thickness: 0.65, color: accent, dashArray: [2, 2] });
        prev = cur;
      }
    } else {
      page.drawLine({ start: pa, end: pb, thickness: Math.max(2.5, 0.18 * ptPerM), color: rgb(0.95, 0.98, 1) });
      page.drawLine({ start: pa, end: pb, thickness: 1.1, color: rgb(0.18, 0.49, 0.72) });
    }
  }

  // 5. MEP overlays (if provided)
  if (opts.electrical) {
    for (const c of opts.electrical.circuits) {
      for (const seg of c.segments) {
        page.drawLine({
          start: toPdf({ x: seg.a.x, z: seg.a.z }),
          end: toPdf({ x: seg.b.x, z: seg.b.z }),
          thickness: 0.9,
          color: rgb(0.76, 0.34, 0.08),
          dashArray: [3, 2],
        });
      }
    }
    if (opts.electrical.panel) {
      const p = toPdf(opts.electrical.panel.at);
      page.drawCircle({ x: p.x, y: p.y, size: 3.5, color: rgb(0.76, 0.34, 0.08) });
    }
  }
  if (opts.plumbing) {
    for (const run of opts.plumbing.runs) {
      const col = run.system === "drain" ? rgb(0.08, 0.46, 0.39) : rgb(0.13, 0.36, 0.67);
      for (const seg of run.segments) {
        page.drawLine({
          start: toPdf({ x: seg.a.x, z: seg.a.z }),
          end: toPdf({ x: seg.b.x, z: seg.b.z }),
          thickness: 0.9,
          color: col,
          dashArray: run.system === "drain" ? [2, 2] : [4, 2],
        });
      }
    }
  }

  // 6. Dimension chains
  const dimColor = rgb(0.32, 0.34, 0.32);
  for (const dim of dims) {
    const oa = toPdf(dim.offsetA);
    const ob = toPdf(dim.offsetB);
    page.drawLine({ start: oa, end: ob, thickness: dim.kind === "exterior_overall" ? 0.8 : 0.55, color: dimColor });
    if (dim.kind !== "interior") {
      page.drawLine({ start: toPdf(dim.a), end: oa, thickness: 0.4, color: line });
      page.drawLine({ start: toPdf(dim.b), end: ob, thickness: 0.4, color: line });
    }
    // Small architectural end ticks
    page.drawLine({ start: { x: oa.x - 2.5, y: oa.y - 2.5 }, end: { x: oa.x + 2.5, y: oa.y + 2.5 }, thickness: 0.7, color: dimColor });
    page.drawLine({ start: { x: ob.x - 2.5, y: ob.y - 2.5 }, end: { x: ob.x + 2.5, y: ob.y + 2.5 }, thickness: 0.7, color: dimColor });
    const midX = (oa.x + ob.x) / 2;
    const midY = (oa.y + ob.y) / 2;
    const labelSize = dim.kind === "interior" ? 6.2 : 6.8;
    drawCenteredText(
      page,
      font,
      dim.label,
      dim.orientation === "vertical" ? midX - 10 : midX,
      dim.orientation === "vertical" ? midY : midY + 5,
      labelSize,
      dimColor,
    );
  }

  // 7. Room labels & area tags
  for (const room of model.rooms) {
    const c = toPdf(roomInterior(room.polygon));
    drawCenteredText(page, bold, pdfRoomName(room, lang), c.x, c.y + 4, 7.5, ink);
    drawCenteredText(page, font, fmtArea(room.area, units), c.x, c.y - 5.5, 6.8, muted);
  }

  // 8. Scale Bar (bottom-left of viewport)
  const barMetres = worldW > 12 ? 2 : 1;
  const barPt = barMetres * ptPerM;
  const barX = vpX + 12;
  const barY = vpY + 12;
  page.drawRectangle({ x: barX, y: barY, width: barPt, height: 4, color: ink });
  page.drawText(`0`, { x: barX - 2, y: barY + 6, size: 6.5, font, color: muted });
  page.drawText(toPdfSafeText(fmtRoomLen(barMetres, units)), { x: barX + barPt - 10, y: barY + 6, size: 6.5, font, color: muted });
  // Approximate architectural print ratio (72 pt = 1 in = 0.0254 m)
  const printRatio = Math.max(10, Math.round((1 / (ptPerM / (72 / 0.0254))) / 5) * 5);
  page.drawText(`Approx. 1:${printRatio}`, { x: barX + barPt + 12, y: barY + 1, size: 6.8, font, color: muted });

  // 9. Right Sidebar: Takeoff Schedule & Provenance
  const sideX = vpX + vpW + 10;
  let curY = headerY - 18;

  page.drawText("ROOM TAKEOFF SCHEDULE", { x: sideX, y: curY, size: 8.5, font: bold, color: accent });
  curY -= 12;
  page.drawLine({ start: { x: sideX, y: curY + 5 }, end: { x: sideX + sidebarW - 6, y: curY + 5 }, thickness: 0.75, color: line });

  // Table headers
  page.drawText("Room", { x: sideX, y: curY - 4, size: 7, font: bold, color: muted });
  page.drawText("Area", { x: sideX + sidebarW - 96, y: curY - 4, size: 7, font: bold, color: muted });
  page.drawText("Perim.", { x: sideX + sidebarW - 48, y: curY - 4, size: 7, font: bold, color: muted });
  curY -= 15;

  const maxRows = Math.min(qty.rooms.length, 18);
  for (let i = 0; i < maxRows; i++) {
    const r = qty.rooms[i];
    const rName = pdfRoomName({ id: r.roomId, name: r.name, kind: r.kind }, lang).slice(0, 20);
    page.drawText(rName, { x: sideX, y: curY, size: 7.4, font, color: ink });
    page.drawText(toPdfSafeText(fmtArea(r.areaM2, units)), { x: sideX + sidebarW - 96, y: curY, size: 7.4, font, color: ink });
    page.drawText(toPdfSafeText(fmtRoomLen(r.perimeterM, units)), { x: sideX + sidebarW - 48, y: curY, size: 7.4, font, color: muted });
    curY -= 12.5;
  }

  curY -= 4;
  page.drawLine({ start: { x: sideX, y: curY + 7 }, end: { x: sideX + sidebarW - 6, y: curY + 7 }, thickness: 0.75, color: ink });
  page.drawText("TOTAL NET FLOOR AREA", { x: sideX, y: curY - 3, size: 7.5, font: bold, color: ink });
  page.drawText(toPdfSafeText(fmtArea(qty.totalAreaM2, units)), { x: sideX + sidebarW - 76, y: curY - 3, size: 8, font: bold, color: accent });
  curY -= 20;

  // Summary metrics
  const summaryLines = [
    `Footprint: ${toPdfSafeText(fmtRoomLen(qty.overallWidthM, units))} x ${toPdfSafeText(fmtRoomLen(qty.overallDepthM, units))}`,
    `Total Walls: ${toPdfSafeText(fmtRoomLen(qty.totalWallLengthM, units))} (Ext ${toPdfSafeText(fmtRoomLen(qty.exteriorWallLengthM, units))})`,
    `Net Wall Area: ${toPdfSafeText(fmtArea(qty.totalNetWallAreaM2, units))}`,
    `Openings: ${qty.doorCount} doors, ${qty.windowCount} windows`,
  ];
  if (opts.placements?.length) {
    summaryLines.push(`Furniture items: ${opts.placements.length}`);
  }
  if (opts.electrical) {
    summaryLines.push(`Electrical: ${opts.electrical.totals.circuits} circuits, ${opts.electrical.totals.conduitM} m conduit`);
  }
  if (opts.plumbing) {
    summaryLines.push(`Plumbing: ${opts.plumbing.totals.coldPipeM + opts.plumbing.totals.hotPipeM} m water pipe`);
  }

  page.drawText("QUANTITY SUMMARY", { x: sideX, y: curY, size: 8, font: bold, color: accent });
  curY -= 13;
  for (const sLine of summaryLines) {
    page.drawText(toPdfSafeText(sLine), { x: sideX, y: curY, size: 7.2, font, color: ink });
    curY -= 11;
  }

  // Provenance Box (if scale provenance present)
  if (opts.provenance && curY > margin + 52) {
    curY -= 8;
    const prov = opts.provenance;
    const lastCheck = prov.checks[prov.checks.length - 1];
    page.drawRectangle({
      x: sideX - 2,
      y: curY - 46,
      width: sidebarW - 4,
      height: 54,
      color: rgb(0.96, 0.97, 0.95),
      borderColor: prov.verified ? accent : warn,
      borderWidth: 0.8,
    });
    page.drawText("SCALE PROVENANCE", { x: sideX + 4, y: curY - 4, size: 7.5, font: bold, color: prov.verified ? accent : warn });
    page.drawText(
      `Source: ${prov.sourceFormat.toUpperCase()}${prov.pageNumber ? ` p.${prov.pageNumber}` : ""} (${prov.calibration.method})`,
      { x: sideX + 4, y: curY - 16, size: 6.8, font, color: ink },
    );
    page.drawText(
      `Scale: ${prov.calibration.pixelsPerMetre.toFixed(1)} px/m`,
      { x: sideX + 4, y: curY - 27, size: 6.8, font, color: muted },
    );
    if (lastCheck) {
      page.drawText(
        `Check: ${lastCheck.status.toUpperCase()} (${lastCheck.errorPct.toFixed(2)}% err)`,
        { x: sideX + 4, y: curY - 38, size: 6.8, font: bold, color: lastCheck.status === "pass" ? accent : warn },
      );
    }
  }

  // Footer disclaimer
  page.drawText(
    "Concept drawing for homeowner planning & site verification. Confirm structural walls & exact measurements on site.",
    { x: margin + 10, y: margin + 3, size: 6.2, font, color: muted },
  );

  return doc.save();
}
