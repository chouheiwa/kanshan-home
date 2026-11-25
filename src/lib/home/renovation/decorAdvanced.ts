// Stage 11: Advanced Hard-Decor Engine — Floor Borders (波打线/玄关拼花/六角砖木地板拼接),
// Recessed Magnetic-Track Lighting (无主灯磁吸轨道 + 48V变压器/拐角连接件 + 弧形边吊),
// plus strict input sanitization & room-ref cleanup for RenovationSettings.
import { tr } from "../electric/labels";
import { findMarket, MARKETS } from "../markets";
import type { Floorplan, I18n, Pt, Room } from "../types";
import { MARKET_RENO_LABOR_MULT } from "./demolition";
import {
  FLOOR_BORDER_STYLES,
  STRUCTURAL_ELEMENT_KINDS,
  WALL_EDIT_KINDS,
  WALL_MATERIALS,
  type DecorAdvancedSummary,
  type FloorBorderSpec,
  type FloorBorderStyle,
  type MagneticTrackSpec,
  type RenovationSettings,
  type StructuralElement,
  type StructuralElementKind,
  type WallEditKind,
  type WallMaterial,
  type WallModification,
} from "./types";

export const FLOOR_BORDER_STYLE_LABEL: Record<FloorBorderStyle, I18n> = {
  border_line: tr("Single Perimeter Border Line", "单圈波打线", "單圈波打線", "シングル縁取りボーダー"),
  double_border: tr("Double Border + Brass Inlay", "双层波打线 + 铜条走边", "雙層波打線 + 銅條走邊", "ダブルボーダー＋真鍮見切り"),
  entryway_medallion: tr("Entryway Stone Medallion", "玄关石材拼花 / 门厅水刀", "玄關石材拼花 / 門廳水刀", "玄関メダリオン（石材象嵌）"),
  hex_wood_transition: tr("Hex-Tile to Wood Transition", "六角砖与木地板咬合拼接", "六角磚與木地板咬合拼接", "ヘキサゴンタイル・フローリング切替"),
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Compute polygon perimeter in metres and vertex count. */
export function roomPerimeter(room: Room): { perimeterM: number; vertices: number } {
  const poly = room.polygon;
  let perim = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    perim += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return { perimeterM: perim, vertices: poly.length };
}

/** Compute inset perimeter length for a floor border offset inward by `insetMm` from every room edge. */
export function insetBorderLengthM(room: Room, insetMm = 300): { linearM: number; corners: number } {
  const { perimeterM, vertices } = roomPerimeter(room);
  const insetM = Math.max(0, insetMm / 1000);
  // Each 90° interior corner shortens perimeter by ~2*insetM
  const shrunk = Math.max(1.2, perimeterM - vertices * 2 * insetM);
  return { linearM: r2(shrunk), corners: Math.max(4, vertices) };
}

/** Compute total polyline length and interior corner count for a magnetic track run. */
export function trackPathMetrics(path: Pt[]): { railM: number; cornerConnectors: number } {
  if (path.length < 2) return { railM: 0, cornerConnectors: 0 };
  let len = 0;
  for (let i = 0; i < path.length - 1; i++) {
    len += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].z - path[i].z);
  }
  return {
    railM: r2(len),
    cornerConnectors: Math.max(0, path.length - 2),
  };
}

/**
 * Evaluate floor borders (波打线/拼花/六角砖拼接) and recessed magnetic-track lighting (无主灯磁吸轨道 + 弧形边吊).
 */
export function evaluateDecorAdvanced(
  floorBorders: FloorBorderSpec[],
  magneticTracks: MagneticTrackSpec[],
  opts: { fp?: Floorplan; marketCode?: string } = {},
): DecorAdvancedSummary {
  const market = findMarket(opts.marketCode ?? "SG") ?? MARKETS[0];
  const laborMult = MARKET_RENO_LABOR_MULT[market.code] ?? 2.0;

  let borderLinearM = 0;
  let borderCornerTiles = 0;
  let medallionCount = 0;
  let transitionLinearM = 0;
  let borderCostCny = 0;

  let trackRailM = 0;
  let cornerConnectors = 0;
  let totalFixtures = 0;
  let totalWatts = 0;
  let transformerCount = 0;
  let recommendedDriverWatts = 0;
  let curvedSoffitM = 0;
  let trackCostCny = 0;

  const notes: I18n[] = [];

  for (const b of floorBorders) {
    const room = opts.fp?.rooms.find((r) => r.id === b.roomId);
    const fallbackPerim = { linearM: 12.0, corners: 4 };
    const { linearM, corners } = room ? insetBorderLengthM(room, b.insetMm ?? 300) : fallbackPerim;
    const widthScale = Math.max(0.8, b.widthMm / 120);

    if (b.style === "border_line") {
      borderLinearM += linearM;
      borderCornerTiles += corners;
      borderCostCny += linearM * 85 * widthScale + corners * 38;
    } else if (b.style === "double_border") {
      const dblLen = r2(linearM * 1.92);
      borderLinearM += dblLen;
      borderCornerTiles += corners * 2;
      borderCostCny += dblLen * 95 * widthScale + corners * 2 * 42 + linearM * 45; // brass inlay strip
    } else if (b.style === "entryway_medallion") {
      medallionCount += 1;
      const frameLen = r2(Math.min(linearM, ((b.widthMm || 1000) / 1000) * 4));
      borderLinearM += frameLen;
      borderCornerTiles += 4;
      borderCostCny += 1680 + frameLen * 110;
    } else if (b.style === "hex_wood_transition") {
      const spanM = room
        ? r2(Math.max(1.2, Math.min(4.5, Math.sqrt(room.area) * 0.72)))
        : r2(Math.max(1.2, (b.widthMm || 1800) / 1000));
      transitionLinearM += spanM;
      // 25% extra cut-waste & laser scribing for interlocking hex tile + wood floor
      borderCostCny += spanM * 420;
      notes.push(
        tr(
          `Hex-to-wood transition (${spanM} m): screed subfloor to exact finished-height flush level and allow 25% tile cutting allowance + flexible colour-matched silicone expansion seam.`,
          `六角砖与木地板咬合拼接（${spanM} 米）：找平层须提前按地砖与木地板厚度差精准找平，预留 25% 切割损耗并采用同色弹性收口胶防热胀冷缩。`,
          `六角磚與木地板咬合拼接（${spanM} 米）：找平層須提前按地磚與木地板厚度差精準找平，預留 25% 切割損耗並採用同色彈性收口膠防熱脹冷縮。`,
          `ヘキサゴン・木床切替（${spanM} m）：仕上高さを完全フラットに下地調整し、25%カットロス＋伸縮目地シーリングを見込みます。`,
        ),
      );
    }
  }

  for (const t of magneticTracks) {
    const { railM, cornerConnectors: cc } = trackPathMetrics(t.path);
    if (railM <= 0) continue;
    const fixtures = Math.max(1, t.fixtureCount);
    const wpf = Math.max(5, Math.min(36, t.wattsPerFixture ?? 12));
    const runWatts = fixtures * wpf;
    // 1.3x safety headroom for 48V DC constant-voltage magnetic track driver (100W or 200W units)
    const neededDriverW = Math.ceil((runWatts * 1.3) / 100) * 100;
    const drivers = Math.max(1, Math.ceil(neededDriverW / 200));

    trackRailM += railM;
    cornerConnectors += cc;
    totalFixtures += fixtures;
    totalWatts += runWatts;
    recommendedDriverWatts += neededDriverW;
    transformerCount += drivers;

    const railUnitCny = t.flushMount ? 148 : 112; // pre-embedded trimless channel vs surface rail
    const soffitCost = t.curvedSoffit ? railM * 240 : 0;
    if (t.curvedSoffit) curvedSoffitM += railM;

    trackCostCny +=
      railM * railUnitCny +
      cc * 68 +
      fixtures * 135 +
      drivers * 190 +
      soffitCost +
      (t.flushMount ? railM * 65 : railM * 30); // carpenter pre-embed + skim labor

    if (t.flushMount) {
      notes.push(
        tr(
          `Recessed magnetic track (${railM}m, ${fixtures} fixtures, ${runWatts}W → ${neededDriverW}W 48V driver): pre-embed rail during ceiling framing before gypsum boarding, and place the 48V transformer inside an AC return-air vent or hidden inspection hatch!`,
          `预埋磁吸轨道（${railM}m，${fixtures} 盏灯，总功 ${runWatts}W → 配 ${neededDriverW}W 48V 驱动电源）：须在吊顶封石膏板前预埋轨道，并把变压器藏在空调回风口或检修口内方便后期更换！`,
          `預埋磁吸軌道（${railM}m，${fixtures} 盞燈，總功 ${runWatts}W → 配 ${neededDriverW}W 48V 驅動電源）：須在吊頂封石膏板前預埋軌道，並把變壓器藏在冷氣回風口或檢修口內方便後期更換！`,
          `埋込マグネットレール（${railM}m・${fixtures}灯・${runWatts}W → ${neededDriverW}W 48V電源）：ボード張り前にレールを先入れし、電源トランスは点検口または空調リターン内に設置してください。`,
        ),
      );
    }
  }

  borderLinearM = r2(borderLinearM);
  transitionLinearM = r2(transitionLinearM);
  borderCostCny = r2(borderCostCny);
  trackRailM = r2(trackRailM);
  curvedSoffitM = r2(curvedSoffitM);
  trackCostCny = r2(trackCostCny);
  const totalCostCny = r2(borderCostCny + trackCostCny);

  const marketAdjustedCny = totalCostCny * (1 + (laborMult - 1) * 0.65); // mixed material + labor scaling
  const lowLocal = r2(marketAdjustedCny * 0.88 * market.perCny);
  const highLocal = r2(marketAdjustedCny * 1.14 * market.perCny);

  const explain: I18n[] = [];
  if (floorBorders.length > 0) {
    explain.push(
      tr(
        `Floor borders & inlays: ${borderLinearM} m border (${borderCornerTiles} corner tiles)${medallionCount ? `, ${medallionCount} medallion(s)` : ""}${transitionLinearM ? `, ${transitionLinearM} m hex-wood transition` : ""} = ¥${Math.round(borderCostCny).toLocaleString("en")}.`,
        `地面波打线与拼接：走边 ${borderLinearM} 米（转角 ${borderCornerTiles} 块）${medallionCount ? `，拼花 ${medallionCount} 组` : ""}${transitionLinearM ? `，六角砖木地板拼接 ${transitionLinearM} 米` : ""} = ¥${Math.round(borderCostCny).toLocaleString("en")}。`,
        `地面波打線與拼接：走邊 ${borderLinearM} 米（轉角 ${borderCornerTiles} 塊）${medallionCount ? `，拼花 ${medallionCount} 組` : ""}${transitionLinearM ? `，六角磚木地板拼接 ${transitionLinearM} 米` : ""} = ¥${Math.round(borderCostCny).toLocaleString("en")}。`,
        `床ボーダー・見切り：${borderLinearM} m（コーナー ${borderCornerTiles} 枚）${medallionCount ? `・メダリオン ${medallionCount}` : ""}${transitionLinearM ? `・異素材切替 ${transitionLinearM} m` : ""} = ¥${Math.round(borderCostCny).toLocaleString("en")}。`,
      ),
    );
  }
  if (magneticTracks.length > 0) {
    explain.push(
      tr(
        `Magnetic tracks: ${trackRailM} m rail, ${cornerConnectors} corner connector(s), ${totalFixtures} LED modules (${totalWatts}W → ${transformerCount}× 48V driver, ${recommendedDriverWatts}W rated)${curvedSoffitM > 0 ? ` + ${curvedSoffitM} m curved soffit` : ""} = ¥${Math.round(trackCostCny).toLocaleString("en")}.`,
        `无主灯磁吸轨道：轨道 ${trackRailM} 米、L型转角 ${cornerConnectors} 个、灯具 ${totalFixtures} 盏（${totalWatts}W → 配 ${transformerCount} 台 48V 变压器共 ${recommendedDriverWatts}W）${curvedSoffitM > 0 ? ` + 弧形边吊 ${curvedSoffitM} 米` : ""} = ¥${Math.round(trackCostCny).toLocaleString("en")}。`,
        `無主燈磁吸軌道：軌道 ${trackRailM} 米、L型轉角 ${cornerConnectors} 個、燈具 ${totalFixtures} 盞（${totalWatts}W → 配 ${transformerCount} 台 48V 變壓器共 ${recommendedDriverWatts}W）${curvedSoffitM > 0 ? ` + 弧形邊吊 ${curvedSoffitM} 米` : ""} = ¥${Math.round(trackCostCny).toLocaleString("en")}。`,
        `マグネットトラック：レール ${trackRailM} m・コーナー ${cornerConnectors} 個・照明 ${totalFixtures} 灯（${totalWatts}W → 48V電源 ${transformerCount}台/${recommendedDriverWatts}W）${curvedSoffitM > 0 ? `＋アールの下がり天井 ${curvedSoffitM} m` : ""}。`,
      ),
    );
  }

  return {
    borderCount: floorBorders.length,
    borderLinearM,
    borderCornerTiles,
    medallionCount,
    transitionLinearM,
    borderCostCny,
    trackCount: magneticTracks.length,
    trackRailM,
    cornerConnectors,
    totalFixtures,
    totalWatts,
    recommendedDriverWatts,
    transformerCount,
    curvedSoffitM,
    trackCostCny,
    totalCostCny,
    lowLocal,
    highLocal,
    currency: market.currency,
    notes,
    explain,
  };
}

// ---------- Sanitization & Persistence Helpers ----------

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const finiteNum = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fallback;

function sanitizePt(raw: unknown): Pt | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.x !== "number" || !Number.isFinite(o.x) || typeof o.z !== "number" || !Number.isFinite(o.z)) return null;
  return { x: Math.round(clamp(o.x, -50, 50) * 1000) / 1000, z: Math.round(clamp(o.z, -50, 50) * 1000) / 1000 };
}

function sanitizeWall(raw: unknown, idx: number, validRooms?: Set<string>): WallModification | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const p1 = sanitizePt(o.p1);
  const p2 = sanitizePt(o.p2);
  if (!p1 || !p2) return null;
  const kind: WallEditKind = WALL_EDIT_KINDS.includes(o.kind as WallEditKind) ? (o.kind as WallEditKind) : "build_new";
  const material: WallMaterial = WALL_MATERIALS.includes(o.material as WallMaterial) ? (o.material as WallMaterial) : "light_partition";
  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `wall-${idx + 1}`;
  const roomId = typeof o.roomId === "string" && (!validRooms || validRooms.has(o.roomId)) ? o.roomId : undefined;
  return {
    id,
    ...(roomId ? { roomId } : {}),
    ...(typeof o.label === "string" && o.label.trim() ? { label: o.label.trim().slice(0, 48) } : {}),
    p1,
    p2,
    thicknessMm: Math.round(finiteNum(o.thicknessMm, material === "glass_partition" ? 60 : 120, 40, 400)),
    heightM: Math.round(finiteNum(o.heightM, 2.6, 0.8, 4.5) * 100) / 100,
    kind,
    isLoadBearing: Boolean(o.isLoadBearing),
    material,
  };
}

function sanitizeStructural(raw: unknown, idx: number, validRooms?: Set<string>): StructuralElement | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const kind: StructuralElementKind = STRUCTURAL_ELEMENT_KINDS.includes(o.kind as StructuralElementKind)
    ? (o.kind as StructuralElementKind)
    : "column";
  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `st-${idx + 1}`;
  const roomId = typeof o.roomId === "string" && (!validRooms || validRooms.has(o.roomId)) ? o.roomId : undefined;
  const out: StructuralElement = {
    id,
    ...(roomId ? { roomId } : {}),
    ...(typeof o.label === "string" && o.label.trim() ? { label: o.label.trim().slice(0, 48) } : {}),
    kind,
    x: Math.round(finiteNum(o.x, 0, -50, 50) * 1000) / 1000,
    z: Math.round(finiteNum(o.z, 0, -50, 50) * 1000) / 1000,
    widthMm: Math.round(finiteNum(o.widthMm, kind === "arch_doorway" ? 1100 : kind === "wall_niche" ? 600 : 400, 120, 4000)),
    depthMm: Math.round(finiteNum(o.depthMm, kind === "wall_niche" ? 140 : 350, 80, 1200)),
    heightMm: Math.round(finiteNum(o.heightMm, kind === "wall_niche" ? 900 : kind === "arch_doorway" ? 2250 : 2600, 200, 4500)),
  };
  if (typeof o.rotDeg === "number" && Number.isFinite(o.rotDeg)) out.rotDeg = ((Math.round(o.rotDeg) % 360) + 360) % 360;
  if (typeof o.sillHeightMm === "number" && Number.isFinite(o.sillHeightMm)) out.sillHeightMm = Math.round(clamp(o.sillHeightMm, 0, 2200));
  if (typeof o.archRadiusMm === "number" && Number.isFinite(o.archRadiusMm)) out.archRadiusMm = Math.round(clamp(o.archRadiusMm, 150, 3000));
  if (typeof o.archSpringHeightMm === "number" && Number.isFinite(o.archSpringHeightMm)) out.archSpringHeightMm = Math.round(clamp(o.archSpringHeightMm, 800, 3200));
  if (typeof o.shelfCount === "number" && Number.isFinite(o.shelfCount)) out.shelfCount = Math.round(clamp(o.shelfCount, 0, 5));
  if (typeof o.ledBacklight === "boolean") out.ledBacklight = o.ledBacklight;
  if (typeof o.soundproofWrap === "boolean") out.soundproofWrap = o.soundproofWrap;
  return out;
}

function sanitizeFloorBorder(raw: unknown, idx: number, validRooms?: Set<string>): FloorBorderSpec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.roomId !== "string" || !o.roomId.trim()) return null;
  if (validRooms && !validRooms.has(o.roomId)) return null;
  const style: FloorBorderStyle = FLOOR_BORDER_STYLES.includes(o.style as FloorBorderStyle)
    ? (o.style as FloorBorderStyle)
    : "border_line";
  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `fb-${idx + 1}`;
  return {
    id,
    roomId: o.roomId,
    style,
    widthMm: Math.round(finiteNum(o.widthMm, style === "entryway_medallion" ? 900 : 120, 60, 2000)),
    color: typeof o.color === "string" && HEX_RE.test(o.color) ? o.color.toLowerCase() : "#2b2d30",
    ...(typeof o.accentColor === "string" && HEX_RE.test(o.accentColor) ? { accentColor: o.accentColor.toLowerCase() } : {}),
    insetMm: Math.round(finiteNum(o.insetMm, 300, 80, 1200)),
  };
}

function sanitizeTrack(raw: unknown, idx: number, validRooms?: Set<string>): MagneticTrackSpec | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.roomId !== "string" || !o.roomId.trim()) return null;
  if (validRooms && !validRooms.has(o.roomId)) return null;
  const path = Array.isArray(o.path)
    ? o.path.slice(0, 16).map(sanitizePt).filter((p): p is Pt => p !== null)
    : [];
  if (path.length < 2) return null;
  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `mt-${idx + 1}`;
  return {
    id,
    roomId: o.roomId,
    path,
    fixtureCount: Math.round(finiteNum(o.fixtureCount, 4, 1, 24)),
    flushMount: typeof o.flushMount === "boolean" ? o.flushMount : true,
    ...(typeof o.curvedSoffit === "boolean" ? { curvedSoffit: o.curvedSoffit } : {}),
    ...(typeof o.wattsPerFixture === "number" && Number.isFinite(o.wattsPerFixture)
      ? { wattsPerFixture: Math.round(clamp(o.wattsPerFixture, 5, 36)) }
      : {}),
  };
}

export function emptyRenovationSettings(): RenovationSettings {
  return { walls: [], structural: [], floorBorders: [], magneticTracks: [] };
}

/** Merge & strictly validate RenovationSettings (used by PATCH /api/designs/[id] and agent tools). */
export function mergeRenovationSettings(
  existing: RenovationSettings | undefined,
  raw: unknown,
  fp?: Floorplan,
): RenovationSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid renovation configuration.");
  }
  const o = raw as Record<string, unknown>;
  const validRooms = fp ? new Set(fp.rooms.map((r) => r.id)) : undefined;

  const walls = Array.isArray(o.walls)
    ? o.walls.slice(0, 40).map((w, i) => sanitizeWall(w, i, validRooms)).filter((w): w is WallModification => w !== null)
    : (existing?.walls ?? []);

  const structural = Array.isArray(o.structural)
    ? o.structural.slice(0, 40).map((s, i) => sanitizeStructural(s, i, validRooms)).filter((s): s is StructuralElement => s !== null)
    : (existing?.structural ?? []);

  const floorBorders = Array.isArray(o.floorBorders)
    ? o.floorBorders.slice(0, 20).map((b, i) => sanitizeFloorBorder(b, i, validRooms)).filter((b): b is FloorBorderSpec => b !== null)
    : (existing?.floorBorders ?? []);

  const magneticTracks = Array.isArray(o.magneticTracks)
    ? o.magneticTracks.slice(0, 20).map((t, i) => sanitizeTrack(t, i, validRooms)).filter((t): t is MagneticTrackSpec => t !== null)
    : (existing?.magneticTracks ?? []);

  return { walls, structural, floorBorders, magneticTracks };
}
