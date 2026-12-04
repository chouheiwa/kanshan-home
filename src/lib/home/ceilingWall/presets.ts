// Stage 5: C-end ceiling & feature-wall presets, 4-language labels, unit formatters, and input sanitization.
import type { CabinetSettings } from "../cabinet/types";
import { findItem } from "../catalog";
import { tr } from "../electric/labels";
import { windowFor } from "../geometry";
import type { ElectricSettings, Floorplan, I18n, Placement, Room, Units } from "../types";
import { IN_PER_M } from "../units";
import { doorsOf, toSegment, wallIndex } from "../walls";
import {
  CEILING_STYLES,
  CURTAIN_BOX_MODES,
  FEATURE_WALL_STYLES,
  type CeilingStyle,
  type CeilingWallSettings,
  type CurtainBoxMode,
  type FeatureWallConfig,
  type FeatureWallStyle,
  type RoomCeilingConfig,
} from "./types";

export const CEILING_STYLE_LABEL: Record<CeilingStyle, I18n> = {
  flat: tr("Flat ceiling", "极简平顶", "極簡平頂", "フラット天井"),
  double_eyelid: tr("Double-eyelid border", "双眼皮边吊", "雙眼皮邊吊", "二段ボーダー天井"),
  cove: tr("Recessed LED cove", "回字二级灯槽吊顶", "回字二級燈槽吊頂", "間接照明コーブ天井"),
  suspended: tr("Suspended no-main-light", "悬浮无主灯吊顶", "懸浮無主燈吊頂", "フローティング天井"),
};

export const CEILING_STYLE_BLURB: Record<CeilingStyle, I18n> = {
  flat: tr(
    "Max clear height; ideal for low slabs or wet zones with moisture-resistant boards.",
    "最大程度保留层高，适合层高偏低或厨卫防潮平顶。",
    "最大程度保留樓底高度，適合低樓底或廚衛防潮平頂。",
    "天井高を最大限確保。水回りや低天井の空間に最適です。",
  ),
  double_eyelid: tr(
    "Crisp 2-step perimeter gypsum edge without dust-trapping troughs — top C-end choice.",
    "双层错台石膏板边吊，不积灰、不压层高，性价比最高的精装造型。",
    "雙層錯台石膏板邊吊，唔積塵、唔壓樓底，最受歡迎精裝造型。",
    "埃が溜まらず天井高を圧迫しない2段ステップ仕上げ。",
  ),
  cove: tr(
    "Perimeter recessed trough with warm indirect LED wash for soft hotel-like ambience.",
    "四周回字暗藏灯槽 + 暖光洗顶，氛围柔和、层次分明。",
    "四周回字暗藏燈槽 + 暖光洗頂，氣氛柔和有層次。",
    "周囲に間接照明スリットを設け、ホテルライクな陰影を演出。",
  ),
  suspended: tr(
    "Floating central plane with shadow-gap LED halo and anti-glare downlight grid.",
    "悬浮大平顶 + 四周留缝暗藏灯带 + 防眩射灯阵列，极简高级感。",
    "懸浮大平頂 + 四周留縫暗藏燈帶 + 防眩射燈陣列，極簡高級感。",
    "周囲にスリット光を備えた浮かぶ天井＋ダウンライト配列。",
  ),
};

export const CURTAIN_BOX_LABEL: Record<CurtainBoxMode, I18n> = {
  none: tr("No curtain box", "不留窗帘盒", "不留窗簾盒", "カーテンボックスなし"),
  single: tr("Single track (150 mm)", "单轨窗帘盒 (150mm)", "單軌窗簾盒 (150mm)", "シングル (150mm)"),
  double: tr("Double track (220 mm)", "双轨窗帘盒 (220mm)", "雙軌窗簾盒 (220mm)", "ダブル (220mm)"),
};

export const FEATURE_WALL_STYLE_LABEL: Record<FeatureWallStyle, I18n> = {
  wood_slats: tr("Wood slat flutes", "木格栅护墙造型", "木格柵護牆造型", "木製リブ・ルーバー壁"),
  stone_split: tr("Sintered stone + wood split", "岩板 + 木格栅拼色墙", "岩板 + 木格柵拼色牆", "セラミック石材＋木目分割"),
  french_molding: tr("French PU / gypsum molding", "法式石膏 / PU 线框墙", "法式石膏 / PU 線框牆", "フレンチモールディング"),
  floating_tv: tr("Floating TV feature wall", "悬浮地台电视背景墙", "懸浮地台電視背景牆", "フロートTVウォール"),
};

export const FEATURE_WALL_BLURB: Record<FeatureWallStyle, I18n> = {
  wood_slats: tr(
    "Warm vertical acoustic timber slats that visually heighten the wall.",
    "竖向木格栅阵列，拉伸视觉层高，适合客厅或主卧床头。",
    "豎向木格柵陣列，拉高視覺比例，適合客廳或主人房床頭。",
    "縦ラインのルーバーで空間を高く見せる温かみのある意匠。",
  ),
  stone_split: tr(
    "Asymmetric sintered stone slab paired with vertical wood slats for modern luxury.",
    "大板岩板与竖向木格栅黄金比例拼接，现代轻奢质感。",
    "大板岩板配豎向木格柵黃金比例拼接，現代輕奢質感。",
    "大判ストーンと木ルーバーの非対称コンビネーション。",
  ),
  french_molding: tr(
    "Symmetrical upper & lower wall molding frames with chair rail — timeless & budget-friendly.",
    "上下对称法式石膏/PU 线框 + 腰线，轻法式奶油风高性价比之选。",
    "上下對稱法式石膏/PU 線框 + 腰線，輕法式奶油風高性價比之選。",
    "上下対称のモールディング枠でクラシカルかつ上品な印象に。",
  ),
  floating_tv: tr(
    "Minimal architectural backdrop with cantilevered floating console and hidden LED under-glow.",
    "极简背板 + 底部悬浮电视地台 + 暗藏灯带，扫地机可自由进出。",
    "極簡背板 + 底部懸浮電視地台 + 暗藏燈帶，掃地機暢行無阻。",
    "浮かぶTVボードと間接照明を組み合わせたミニマル壁面。",
  ),
};

export const FEATURE_WALL_SWATCHES: { hex: string; label: I18n }[] = [
  { hex: "#b88b5a", label: tr("Warm oak", "原木橡木", "原木橡木", "ウォームオーク") },
  { hex: "#7d583c", label: tr("Walnut", "胡桃木", "胡桃木", "ウォールナット") },
  { hex: "#dfd9ce", label: tr("Sintered travertine", "莱姆石/洞石", "萊姆石/洞石", "トラバーチン石材") },
  { hex: "#ece7df", label: tr("Cream plaster", "奶油暖白", "奶油暖白", "クリーム漆喰") },
  { hex: "#cfd6ce", label: tr("Sage plaster", "莫兰迪灰绿", "莫蘭迪灰綠", "セージグレー") },
  { hex: "#5a5e63", label: tr("Charcoal stone", "深灰岩板", "深灰岩板", "チャコール石材") },
];

/** Format millimetre dimension in metric (mm) or imperial (in). */
export function fmtMm(mm: number, units: Units): string {
  if (units === "imperial") {
    const inches = Math.round((mm / 1000) * IN_PER_M * 10) / 10;
    return `${Number.isInteger(inches) ? inches : inches.toFixed(1)} in`;
  }
  return `${Math.round(mm)} mm`;
}

/** Format clear height in metres (2.42 m) or feet-inches (7′ 11″). */
export function fmtHeightM(m: number, units: Units): string {
  if (units === "imperial") {
    let totalIn = Math.round(m * IN_PER_M);
    const ft = Math.floor(totalIn / 12);
    totalIn -= ft * 12;
    return `${ft}′ ${totalIn}″`;
  }
  return `${m.toFixed(2)} m`;
}

/** Sensible C-end default ceiling configuration per room kind & area. */
export function defaultRoomCeilingConfig(
  room: Room,
  hasWindow = true,
  acType?: ElectricSettings["acType"],
): RoomCeilingConfig {
  const area = Math.max(1, room.area);
  const autoDownlights = (perM2: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.round(area / perM2)));

  if (room.kind === "living") {
    return {
      roomId: room.id,
      style: "double_eyelid",
      dropMm: 180,
      curtainBox: hasWindow ? "double" : "none",
      coveLed: true,
      downlightCount: autoDownlights(3.8, 4, 12),
      acSoffitMm: acType === "ducted" ? 280 : 0,
      borderWidthMm: 320,
      moistureResistant: false,
      accentColor: "#f8f6f1",
    };
  }
  if (room.kind === "bedroom") {
    return {
      roomId: room.id,
      style: "double_eyelid",
      dropMm: 150,
      curtainBox: hasWindow ? "double" : "none",
      coveLed: true,
      downlightCount: autoDownlights(3.5, 4, 8),
      acSoffitMm: acType === "ducted" ? 280 : 0,
      borderWidthMm: 280,
      moistureResistant: false,
      accentColor: "#f8f6f1",
    };
  }
  if (room.kind === "kitchen") {
    return {
      roomId: room.id,
      style: "flat",
      dropMm: 120,
      curtainBox: "none",
      coveLed: false,
      downlightCount: autoDownlights(2.5, 2, 6),
      acSoffitMm: 0,
      moistureResistant: true,
      accentColor: "#f7f6f3",
    };
  }
  if (room.kind === "bathroom") {
    return {
      roomId: room.id,
      style: "flat",
      dropMm: 140,
      curtainBox: "none",
      coveLed: false,
      downlightCount: autoDownlights(2.4, 2, 4),
      acSoffitMm: 0,
      moistureResistant: true,
      accentColor: "#f7f6f3",
    };
  }
  if (room.kind === "balcony") {
    return {
      roomId: room.id,
      style: "flat",
      dropMm: 0,
      curtainBox: "none",
      coveLed: false,
      downlightCount: 1,
      acSoffitMm: 0,
      moistureResistant: true,
      accentColor: "#f7f6f3",
    };
  }
  return {
    roomId: room.id,
    style: "flat",
    dropMm: 120,
    curtainBox: hasWindow ? "single" : "none",
    coveLed: false,
    downlightCount: autoDownlights(3.5, 2, 6),
    acSoffitMm: 0,
    moistureResistant: false,
    accentColor: "#f8f6f1",
  };
}

export type FeatureWallPickOptions = {
  placements?: Placement[];
  cabinets?: CabinetSettings;
  role?: "tv" | "headboard" | "sofa_backdrop";
};

/** Pick the best clean (door-free, non-window) wall index in a room for an accent feature wall, avoiding furniture/cabinet clashes. */
export function bestFeatureWallIndex(room: Room, fp: Floorplan, opts?: FeatureWallPickOptions): number {
  const wIdx = wallIndex(fp);
  const walls = wIdx.byRoom.get(room.id) ?? [];
  if (!walls.length) return 0;
  const win = windowFor(room, fp);
  const roomDoors = doorsOf(fp, wIdx, room.id);
  const roomPlacements = (opts?.placements ?? []).filter((p) => p.roomId === room.id);
  const roomCabinets = (opts?.cabinets?.items ?? []).filter((c) => c.roomId === room.id && c.worldPos);

  const sofa = roomPlacements.find((p) => findItem(p.itemId)?.shape === "sofa");
  const sofaFront = sofa ? { x: Math.sin((sofa.rot * Math.PI) / 180), z: Math.cos((sofa.rot * Math.PI) / 180) } : null;
  const bed = roomPlacements.find((p) => findItem(p.itemId)?.shape === "bed");
  const bedFront = bed ? { x: Math.sin((bed.rot * Math.PI) / 180), z: Math.cos((bed.rot * Math.PI) / 180) } : null;

  let best = walls[0];
  let bestScore = -Infinity;
  for (const w of walls) {
    const hasWin = !!win && toSegment(w, win.a) < 0.12 && toSegment(w, win.b) < 0.12;
    const doorCount = roomDoors.filter((d) => d.wall === w).length;
    let score = w.len - (hasWin ? 3.5 : 0) - doorCount * 2.2;

    if (opts?.role === "tv" && sofaFront) {
      const dot = w.n.x * sofaFront.x + w.n.z * sofaFront.z;
      // Floating TV wall should face the sofa, NEVER sit behind the sofa
      if (dot < -0.5) score += 6.0;
      else if (dot > 0.5) score -= 8.0;
    } else if (opts?.role === "sofa_backdrop" && sofaFront) {
      const dot = w.n.x * sofaFront.x + w.n.z * sofaFront.z;
      if (dot > 0.5) score += 6.0;
    } else if (opts?.role === "headboard" && bedFront) {
      const dot = w.n.x * bedFront.x + w.n.z * bedFront.z;
      if (dot > 0.5) score += 6.0;
    }

    // Avoid walls already covered by a full-height custom cabinet
    const hasCustomCab = roomCabinets.some((c) => {
      if (!c.worldPos) return false;
      const dist = toSegment(w, { x: c.worldPos.x, z: c.worldPos.z });
      return dist < c.depthMm / 2000 + 0.25;
    });
    if (hasCustomCab) score -= 5.0;

    if (score > bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return best.index;
}

/** Generate sensible C-end whole-home ceiling & feature-wall defaults for a floorplan (furniture & cabinet aware). */
export function defaultCeilingWallSettings(
  fp: Floorplan,
  ceilingHeightM = 2.6,
  opts?: {
    placements?: Placement[];
    cabinets?: CabinetSettings;
    acType?: ElectricSettings["acType"];
    acRooms?: string[];
  },
): CeilingWallSettings {
  const rooms: Record<string, RoomCeilingConfig> = {};
  const featureWalls: FeatureWallConfig[] = [];
  let fwSeq = 1;

  // Identify largest bedroom for master headboard feature wall
  const bedrooms = fp.rooms.filter((r) => r.kind === "bedroom").sort((a, b) => b.area - a.area);
  const masterBedId = bedrooms[0]?.id;

  const acRoomSet = opts?.acRooms ? new Set(opts.acRooms) : null;

  for (const room of fp.rooms) {
    const hasWindow = !!windowFor(room, fp);
    const roomAcType =
      opts?.acType === "ducted" && (!acRoomSet || acRoomSet.has(room.id))
        ? "ducted"
        : opts?.acType;
    rooms[room.id] = defaultRoomCeilingConfig(room, hasWindow, roomAcType);

    if (room.kind === "living" && !featureWalls.some((fw) => fw.roomId === room.id)) {
      const hasCustomTv = (opts?.cabinets?.items ?? []).some((c) => c.roomId === room.id && c.kind === "tv_wall");
      const hasCatalogTv = (opts?.placements ?? []).some(
        (p) => p.roomId === room.id && findItem(p.itemId)?.category === "tv_cabinet",
      );
      const hasSofa = (opts?.placements ?? []).some(
        (p) => p.roomId === room.id && findItem(p.itemId)?.shape === "sofa",
      );
      // When a custom TV wall or freestanding TV cabinet is already present, do NOT spawn a protruding
      // floating console on top of it (or behind the sofa); instead add a flush wood-slat sofa backdrop wall.
      const useFlushBackdrop = hasCustomTv || hasCatalogTv;
      featureWalls.push({
        id: `fw-${fwSeq++}`,
        roomId: room.id,
        wallIndex: bestFeatureWallIndex(room, fp, {
          placements: opts?.placements,
          cabinets: opts?.cabinets,
          role: useFlushBackdrop ? (hasSofa ? "sofa_backdrop" : undefined) : hasSofa ? "tv" : undefined,
        }),
        style: useFlushBackdrop ? "wood_slats" : "floating_tv",
        slatWidthMm: 30,
        slatGapMm: 15,
        accentColor: "#b88b5a",
        secondaryColor: "#e6e1d8",
        includeFloatingConsole: !useFlushBackdrop,
        ledBacklight: true,
      });
    } else if (room.id === masterBedId) {
      featureWalls.push({
        id: `fw-${fwSeq++}`,
        roomId: room.id,
        wallIndex: bestFeatureWallIndex(room, fp, {
          placements: opts?.placements,
          cabinets: opts?.cabinets,
          role: "headboard",
        }),
        style: "wood_slats",
        slatWidthMm: 30,
        slatGapMm: 15,
        accentColor: "#b88b5a",
        secondaryColor: "#ebe6dd",
        includeFloatingConsole: false,
        ledBacklight: true,
      });
    }
  }

  return {
    ceilingHeightM: Math.round(clamp(ceilingHeightM, 2.2, 4.5) * 100) / 100,
    rooms,
    featureWalls,
  };
}

/** Cleanly reset room-linked ceiling/feature-wall refs on floorplanRevision bump. */
export function detachCeilingWallRoomRefs(
  settings?: CeilingWallSettings,
): CeilingWallSettings | undefined {
  if (!settings) return undefined;
  return settings.ceilingHeightM !== undefined
    ? { ceilingHeightM: settings.ceilingHeightM, rooms: {}, featureWalls: [] }
    : undefined;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const numInt = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(clamp(v, min, max)) : fallback;

function sanitizeRoomCeiling(
  roomId: string,
  raw: unknown,
  fallback: RoomCeilingConfig,
): RoomCeilingConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const o = raw as Record<string, unknown>;
  const style = CEILING_STYLES.includes(o.style as CeilingStyle) ? (o.style as CeilingStyle) : fallback.style;
  const curtainBox = CURTAIN_BOX_MODES.includes(o.curtainBox as CurtainBoxMode)
    ? (o.curtainBox as CurtainBoxMode)
    : fallback.curtainBox;
  const defaultDropForStyle =
    style === "flat" ? (fallback.moistureResistant ? 120 : 0) : style === "double_eyelid" ? 180 : style === "cove" ? 200 : 220;
  const rawDrop = typeof o.dropMm === "number" && Number.isFinite(o.dropMm) ? o.dropMm : fallback.dropMm;
  const dropMm = Math.round(clamp(rawDrop, 0, 450));

  return {
    roomId,
    style,
    dropMm: style !== "flat" && dropMm === 0 && o.dropMm === undefined ? defaultDropForStyle : dropMm,
    curtainBox,
    coveLed: typeof o.coveLed === "boolean" ? o.coveLed : fallback.coveLed,
    downlightCount: numInt(o.downlightCount, fallback.downlightCount, 0, 32),
    acSoffitMm: numInt(o.acSoffitMm, fallback.acSoffitMm, 0, 400),
    borderWidthMm: numInt(o.borderWidthMm, fallback.borderWidthMm ?? 300, 120, 650),
    moistureResistant: typeof o.moistureResistant === "boolean" ? o.moistureResistant : fallback.moistureResistant,
    accentColor:
      typeof o.accentColor === "string" && HEX_RE.test(o.accentColor)
        ? o.accentColor.toLowerCase()
        : (fallback.accentColor ?? "#f8f6f1"),
  };
}

function sanitizeFeatureWall(
  raw: unknown,
  idx: number,
  fp?: Floorplan,
  wIdx?: ReturnType<typeof wallIndex>,
): FeatureWallConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.roomId !== "string" || !o.roomId.trim()) return null;
  const roomId = o.roomId.trim();
  if (fp && !fp.rooms.some((r) => r.id === roomId)) return null;

  const style = FEATURE_WALL_STYLES.includes(o.style as FeatureWallStyle)
    ? (o.style as FeatureWallStyle)
    : "wood_slats";

  const roomWalls = wIdx?.byRoom.get(roomId);
  let wallIdx = typeof o.wallIndex === "number" && Number.isFinite(o.wallIndex) ? Math.max(0, Math.round(o.wallIndex)) : 0;
  if (roomWalls && roomWalls.length && !roomWalls.some((w) => w.index === wallIdx)) {
    wallIdx = roomWalls[0].index;
  }

  const id = typeof o.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(o.id) ? o.id : `fw-${idx + 1}`;
  const includeFloatingConsole =
    typeof o.includeFloatingConsole === "boolean" ? o.includeFloatingConsole : style === "floating_tv";

  return {
    id,
    roomId,
    wallIndex: wallIdx,
    style,
    slatWidthMm: numInt(o.slatWidthMm, 30, 15, 80),
    slatGapMm: numInt(o.slatGapMm, 15, 8, 60),
    accentColor:
      typeof o.accentColor === "string" && HEX_RE.test(o.accentColor)
        ? o.accentColor.toLowerCase()
        : style === "stone_split"
        ? "#dfd9ce"
        : style === "french_molding"
        ? "#ece7df"
        : "#b88b5a",
    secondaryColor:
      typeof o.secondaryColor === "string" && HEX_RE.test(o.secondaryColor)
        ? o.secondaryColor.toLowerCase()
        : "#e8e3da",
    includeFloatingConsole,
    ...(typeof o.consoleLengthMm === "number" && Number.isFinite(o.consoleLengthMm)
      ? { consoleLengthMm: numInt(o.consoleLengthMm, 2200, 1000, 4200) }
      : {}),
    ledBacklight: typeof o.ledBacklight === "boolean" ? o.ledBacklight : style !== "french_molding",
  };
}

/** Merge & validate partial/full CeilingWallSettings payload (used by PATCH /api/designs/[id] and agent tools). */
export function mergeCeilingWallSettings(
  existing: CeilingWallSettings | undefined,
  raw: unknown,
  fp?: Floorplan,
): CeilingWallSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid ceiling & feature wall configuration.");
  }
  const o = raw as Record<string, unknown>;
  const wIdx = fp ? wallIndex(fp) : undefined;
  const roomById = fp ? new Map(fp.rooms.map((r) => [r.id, r])) : null;

  const ceilingHeightM =
    typeof o.ceilingHeightM === "number" && Number.isFinite(o.ceilingHeightM)
      ? Math.round(clamp(o.ceilingHeightM, 2.2, 4.5) * 100) / 100
      : existing?.ceilingHeightM;

  const rooms: Record<string, RoomCeilingConfig> = {};
  const existingRooms = existing?.rooms ?? {};
  // Retain valid existing room configs unless explicitly overwritten
  for (const [rid, cfg] of Object.entries(existingRooms)) {
    if (!roomById || roomById.has(rid)) rooms[rid] = structuredClone(cfg);
  }
  if (o.rooms && typeof o.rooms === "object" && !Array.isArray(o.rooms)) {
    const incoming = o.rooms as Record<string, unknown>;
    for (const [rid, val] of Object.entries(incoming)) {
      if (roomById && !roomById.has(rid)) continue;
      if (val === null) {
        delete rooms[rid];
        continue;
      }
      const room = roomById?.get(rid);
      const base =
        rooms[rid] ??
        (room
          ? defaultRoomCeilingConfig(room, !!windowFor(room, fp!))
          : {
              roomId: rid,
              style: "flat" as const,
              dropMm: 0,
              curtainBox: "none" as const,
              coveLed: false,
              downlightCount: 2,
              acSoffitMm: 0,
              borderWidthMm: 300,
              moistureResistant: false,
              accentColor: "#f8f6f1",
            });
      rooms[rid] = sanitizeRoomCeiling(rid, val, base);
    }
  }

  let featureWalls: FeatureWallConfig[];
  if (Array.isArray(o.featureWalls)) {
    featureWalls = o.featureWalls
      .slice(0, 24)
      .map((fw, idx) => sanitizeFeatureWall(fw, idx, fp, wIdx))
      .filter((x): x is FeatureWallConfig => x !== null);
  } else {
    featureWalls = (existing?.featureWalls ?? []).filter((fw) => !roomById || roomById.has(fw.roomId));
  }

  return {
    ...(ceilingHeightM !== undefined ? { ceilingHeightM } : {}),
    rooms,
    featureWalls,
  };
}
