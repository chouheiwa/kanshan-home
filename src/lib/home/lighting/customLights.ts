// Item #169: Pure-TS Free Ceiling Lighting Editor, Smart No-Main-Light Planner,
// Wall-Wash Array Generator, IES Wall-Wash Projection Math & Cutout Procurement BOM.
import { tr } from "../electric/labels";
import { cutDoors, roomInterior, windowFor } from "../geometry";
import { pointInPolygon } from "../layout";
import type { Floorplan, I18n, Pt, Room } from "../types";
import {
  CUSTOM_LIGHT_BEAM_ANGLES,
  CUSTOM_LIGHT_CUTOUTS,
  CUSTOM_LIGHT_GROUPS,
  CUSTOM_LIGHT_KELVINS,
  CUSTOM_LIGHT_KINDS,
  type CustomLightBeamAngle,
  type CustomLightCutout,
  type CustomLightFixture,
  type CustomLightGroup,
  type CustomLightKind,
  type LightingCutoutBom,
  type LightingCutoutBomItem,
} from "./types";

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type CustomLightCatalogEntry = {
  kind: CustomLightKind;
  label: I18n;
  shortLabel: I18n;
  blurb: I18n;
  defaultWatts: number;
  defaultKelvin: number;
  defaultBeamAngleDeg: CustomLightBeamAngle;
  defaultCutoutMm: CustomLightCutout;
  defaultGroup: CustomLightGroup;
  defaultCri: number;
  efficacyLmPerW: number;
  unitPriceCny: number;
  /** True when fixture requires a circular ceiling cutout hole (55/75/95mm). */
  isRoundCutout: boolean;
};

export const CUSTOM_LIGHT_CATALOG: Record<CustomLightKind, CustomLightCatalogEntry> = {
  downlight: {
    kind: "downlight",
    label: tr("Anti-Glare Deep-Cup Downlight", "防眩深杯筒灯", "防眩深杯筒燈", "深枠グレアレスダウンライト"),
    shortLabel: tr("Downlight", "防眩筒灯", "防眩筒燈", "ダウンライト"),
    blurb: tr("Ø75mm cutout · 7–10W · UGR<19 broad ambient fill", "开孔 Ø75mm · 7W/10W · 深杯防眩均匀补光", "開孔 Ø75mm · 7W/10W · 深杯防眩均勻補光", "埋込穴Ø75mm・7–10W・広角ベース照明"),
    defaultWatts: 10,
    defaultKelvin: 3500,
    defaultBeamAngleDeg: 60,
    defaultCutoutMm: "75mm",
    defaultGroup: "main",
    defaultCri: 97,
    efficacyLmPerW: 92,
    unitPriceCny: 98,
    isRoundCutout: true,
  },
  spotlight: {
    kind: "spotlight",
    label: tr("IES Wall-Wash Spotlight", "小山丘洗墙射灯", "小山丘洗牆射燈", "ウォールウォッシュスポット"),
    shortLabel: tr("Wall-Wash Spot", "洗墙射灯", "洗牆射燈", "洗壁スポット"),
    blurb: tr("Ø75/55mm · 24°/36° beam · 300mm off wall for scalloped arc", "开孔 Ø75/55mm · 24°/36° 光束角 · 离墙 300mm 投出弧形小山丘光斑", "開孔 Ø75/55mm · 24°/36° 光束角 · 離牆 300mm 投出弧形小山丘光斑", "埋込穴Ø75/55mm・24°/36°・壁300mm離隔で美しい光弧"),
    defaultWatts: 7,
    defaultKelvin: 3000,
    defaultBeamAngleDeg: 24,
    defaultCutoutMm: "75mm",
    defaultGroup: "wall_wash",
    defaultCri: 97,
    efficacyLmPerW: 88,
    unitPriceCny: 128,
    isRoundCutout: true,
  },
  linear: {
    kind: "linear",
    label: tr("Trimless Recessed Linear / Magnetic Bar", "嵌入式无边框线性灯带 / 磁吸泛光条", "嵌入式無邊框線性燈帶 / 磁吸泛光條", "埋込トリムレスリニア照明"),
    shortLabel: tr("Linear Bar", "线性灯带", "線性燈帶", "リニア照明"),
    blurb: tr("20mm slot · 12W/m · seamless architectural ceiling glow", "预埋槽宽 20mm · 12W/m · 极简线性主照明", "預埋槽闊 20mm · 12W/m · 極簡線性主照明", "溝幅20mm・12W/m・シームレスライン光"),
    defaultWatts: 19,
    defaultKelvin: 3500,
    defaultBeamAngleDeg: 60,
    defaultCutoutMm: "slot_20mm",
    defaultGroup: "main",
    defaultCri: 97,
    efficacyLmPerW: 95,
    unitPriceCny: 165, // per metre
    isRoundCutout: false,
  },
  pendant: {
    kind: "pendant",
    label: tr("Dining / Island Drop Pendant", "餐桌 / 岛台垂吊灯", "餐桌 / 島台垂吊燈", "ダイニング・ペンダントライト"),
    shortLabel: tr("Pendant", "餐桌吊灯", "餐桌吊燈", "ペンダント"),
    blurb: tr("Drop stem + warm shade · 3000K focused dining ambiance", "垂吊杆 + 暖光灯罩 · 3000K 聚焦餐桌氛围", "垂吊桿 + 暖光燈罩 · 3000K 聚焦餐桌氛圍", "吊り下げシェード・3000K食卓演出"),
    defaultWatts: 18,
    defaultKelvin: 3000,
    defaultBeamAngleDeg: 36,
    defaultCutoutMm: "surface",
    defaultGroup: "ambient",
    defaultCri: 97,
    efficacyLmPerW: 85,
    unitPriceCny: 560,
    isRoundCutout: false,
  },
  wall_sconce: {
    kind: "wall_sconce",
    label: tr("Bedside / Hallway Up-Down Wall Sconce", "床头 / 过道上下洗墙壁灯", "床頭 / 過道上下洗牆壁燈", "上下配光ウォールブラケット"),
    shortLabel: tr("Wall Sconce", "洗墙壁灯", "洗牆壁燈", "壁付ブラケット"),
    blurb: tr("Dual up/down wall wash halo · soft glare-free night accent", "上下双向洗墙光晕 · 床头/过道柔和起夜氛围", "上下雙向洗牆光暈 · 床頭/過道柔和起夜氛圍", "上下配光で寝室や廊下に柔らかな陰影"),
    defaultWatts: 8,
    defaultKelvin: 2700,
    defaultBeamAngleDeg: 24,
    defaultCutoutMm: "surface",
    defaultGroup: "ambient",
    defaultCri: 97,
    efficacyLmPerW: 80,
    unitPriceCny: 240,
    isRoundCutout: false,
  },
  yuba: {
    kind: "yuba",
    label: tr("Bathroom Fan-Heater Light (Yuba)", "卫生间风暖浴霸一体机", "浴室風暖浴霸一體機", "浴室暖房乾燥LEDユニット"),
    shortLabel: tr("Bath Yuba", "风暖浴霸", "風暖浴霸", "浴室暖房灯"),
    blurb: tr("300×600mm integrated ceiling cutout · 4000K damp-rated LED + PTC", "300×600mm 集成吊顶开孔 · 4000K 防潮高亮照明 + 2400W 风暖", "300×600mm 集成吊頂開孔 · 4000K 防潮高亮照明 + 2400W 風暖", "300×600mm埋込開口・4000K防湿LED＋暖房"),
    defaultWatts: 24,
    defaultKelvin: 4000,
    defaultBeamAngleDeg: 60,
    defaultCutoutMm: "300x600mm",
    defaultGroup: "main",
    defaultCri: 97,
    efficacyLmPerW: 90,
    unitPriceCny: 799,
    isRoundCutout: false,
  },
};

export const CUTOUT_LABEL: Record<CustomLightCutout, I18n> = {
  "55mm": tr("Ø55mm hole", "开孔 Ø55mm", "開孔 Ø55mm", "埋込穴 Ø55mm"),
  "75mm": tr("Ø75mm hole", "开孔 Ø75mm", "開孔 Ø75mm", "埋込穴 Ø75mm"),
  "95mm": tr("Ø95mm hole", "开孔 Ø95mm", "開孔 Ø95mm", "埋込穴 Ø95mm"),
  slot_20mm: tr("20mm linear slot", "预埋槽宽 20mm", "預埋槽闊 20mm", "埋込溝幅 20mm"),
  "300x600mm": tr("300×600mm cutout", "集成开孔 300×600mm", "集成開孔 300×600mm", "埋込開口 300×600mm"),
  surface: tr("Surface / canopy mount", "明装接线盒 / 免开大孔", "明裝接線盒 / 免開大孔", "直付・引掛シーリング"),
};

export const LIGHT_GROUP_LABEL: Record<CustomLightGroup, I18n> = {
  main: tr("Main circuit", "主灯回路", "主燈迴路", "主照明回路"),
  wall_wash: tr("Wall-wash accent", "洗墙射灯回路", "洗牆射燈迴路", "ウォールウォッシュ回路"),
  ambient: tr("Ambient / mood", "氛围辅助回路", "氛圍輔助迴路", "間接・雰囲気回路"),
};

/** Snap any numeric value to the nearest allowed enum value. */
function snapNumber<T extends number>(val: number, allowed: readonly T[], fallback: T): T {
  if (!Number.isFinite(val)) return fallback;
  let best = allowed[0];
  let bestDiff = Math.abs(val - best);
  for (const a of allowed) {
    const d = Math.abs(val - a);
    if (d < bestDiff) {
      best = a;
      bestDiff = d;
    }
  }
  return best;
}

/** Sanitize a single raw custom light object for API persistence & undo/redo. */
export function sanitizeCustomLight(
  raw: unknown,
  idx: number,
  validRoomIds?: Set<string> | null,
): CustomLightFixture | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const kind: CustomLightKind = CUSTOM_LIGHT_KINDS.includes(r.kind as CustomLightKind)
    ? (r.kind as CustomLightKind)
    : "spotlight";
  const spec = CUSTOM_LIGHT_CATALOG[kind];
  const roomId = typeof r.roomId === "string" && r.roomId.trim() ? r.roomId.trim().slice(0, 48) : "";
  if (!roomId || (validRoomIds && !validRoomIds.has(roomId))) return null;
  if (typeof r.x !== "number" || !Number.isFinite(r.x) || typeof r.z !== "number" || !Number.isFinite(r.z)) {
    return null;
  }
  const id =
    typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(r.id) ? r.id : `lt-${kind}-${idx + 1}`;
  const kelvin =
    typeof r.kelvin === "number" ? snapNumber(r.kelvin, CUSTOM_LIGHT_KELVINS, spec.defaultKelvin as 3000) : spec.defaultKelvin;
  const beamAngleDeg =
    typeof r.beamAngleDeg === "number"
      ? snapNumber(r.beamAngleDeg, CUSTOM_LIGHT_BEAM_ANGLES, spec.defaultBeamAngleDeg)
      : spec.defaultBeamAngleDeg;
  const cutoutMm: CustomLightCutout = CUSTOM_LIGHT_CUTOUTS.includes(r.cutoutMm as CustomLightCutout)
    ? (r.cutoutMm as CustomLightCutout)
    : spec.defaultCutoutMm;
  const group: CustomLightGroup = CUSTOM_LIGHT_GROUPS.includes(r.group as CustomLightGroup)
    ? (r.group as CustomLightGroup)
    : spec.defaultGroup;

  const lengthM =
    kind === "linear"
      ? r2(
          Math.max(
            0.6,
            Math.min(5.0, typeof r.lengthM === "number" && Number.isFinite(r.lengthM) ? r.lengthM : 1.6),
          ),
        )
      : undefined;

  const wattsRaw =
    typeof r.watts === "number" && Number.isFinite(r.watts)
      ? Math.max(3, Math.min(80, Math.round(r.watts)))
      : kind === "linear" && lengthM
      ? Math.round(lengthM * 12)
      : spec.defaultWatts;

  const rotDeg =
    typeof r.rotDeg === "number" && Number.isFinite(r.rotDeg)
      ? ((Math.round(r.rotDeg) % 360) + 360) % 360
      : undefined;
  const cri =
    typeof r.cri === "number" && Number.isFinite(r.cri)
      ? Math.max(80, Math.min(99, Math.round(r.cri)))
      : spec.defaultCri;

  return {
    id,
    roomId,
    kind,
    x: r2(Math.max(-60, Math.min(60, r.x))),
    z: r2(Math.max(-60, Math.min(60, r.z))),
    kelvin,
    watts: wattsRaw,
    beamAngleDeg,
    cutoutMm,
    group,
    ...(lengthM !== undefined ? { lengthM } : {}),
    ...(rotDeg !== undefined ? { rotDeg } : {}),
    cri,
    enabled: typeof r.enabled === "boolean" ? r.enabled : true,
  };
}

export function sanitizeCustomLights(
  raw: unknown,
  fp?: Floorplan,
): CustomLightFixture[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validRoomIds = fp ? new Set(fp.rooms.map((r) => r.id)) : null;
  const seen = new Set<string>();
  const out: CustomLightFixture[] = [];
  for (let i = 0; i < Math.min(raw.length, 96); i++) {
    const clean = sanitizeCustomLight(raw[i], i, validRoomIds);
    if (!clean) continue;
    let id = clean.id;
    let n = 1;
    while (seen.has(id)) {
      id = `${clean.id}-${n++}`;
    }
    seen.add(id);
    out.push({ ...clean, id });
  }
  return out;
}

/** Create a new custom light with realistic defaults for its kind. */
export function createCustomLight(
  kind: CustomLightKind,
  roomId: string,
  pos: Pt,
  overrides?: Partial<CustomLightFixture>,
): CustomLightFixture {
  const spec = CUSTOM_LIGHT_CATALOG[kind];
  const lengthM = kind === "linear" ? (overrides?.lengthM ?? 1.6) : undefined;
  return {
    id: overrides?.id ?? `lt-${kind}-${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`,
    roomId,
    kind,
    x: r2(pos.x),
    z: r2(pos.z),
    kelvin: overrides?.kelvin ?? spec.defaultKelvin,
    watts: overrides?.watts ?? (kind === "linear" && lengthM ? Math.round(lengthM * 12) : spec.defaultWatts),
    beamAngleDeg: overrides?.beamAngleDeg ?? spec.defaultBeamAngleDeg,
    cutoutMm: overrides?.cutoutMm ?? spec.defaultCutoutMm,
    group: overrides?.group ?? spec.defaultGroup,
    ...(lengthM !== undefined ? { lengthM: r2(lengthM) } : {}),
    ...(overrides?.rotDeg !== undefined ? { rotDeg: ((Math.round(overrides.rotDeg) % 360) + 360) % 360 } : {}),
    cri: overrides?.cri ?? spec.defaultCri,
    enabled: overrides?.enabled ?? true,
  };
}

export function addCustomLight(
  list: CustomLightFixture[] | undefined,
  light: CustomLightFixture,
): CustomLightFixture[] {
  const prev = list ?? [];
  return [...prev, light];
}

export function updateCustomLight(
  list: CustomLightFixture[] | undefined,
  id: string,
  patch: Partial<Omit<CustomLightFixture, "id">>,
): CustomLightFixture[] {
  return (list ?? []).map((item) => {
    if (item.id !== id) return item;
    const nextKind = patch.kind ?? item.kind;
    const nextLen = nextKind === "linear" ? (patch.lengthM ?? item.lengthM ?? 1.6) : undefined;
    const nextWatts =
      patch.watts !== undefined
        ? patch.watts
        : nextKind === "linear" && patch.lengthM !== undefined
        ? Math.round(patch.lengthM * 12)
        : item.watts;
    return {
      ...item,
      ...patch,
      kind: nextKind,
      watts: nextWatts,
      ...(nextLen !== undefined ? { lengthM: r2(nextLen) } : {}),
    };
  });
}

export function removeCustomLight(
  list: CustomLightFixture[] | undefined,
  id: string,
): CustomLightFixture[] {
  return (list ?? []).filter((item) => item.id !== id);
}

/** Room edge segment with inward normal for smart wall-wash placement & IES projection. */
export type RoomWallEdge = {
  roomId: string;
  edgeIndex: number;
  a: Pt;
  b: Pt;
  len: number;
  ux: number;
  uz: number;
  inwardX: number;
  inwardZ: number;
  hasWindow: boolean;
  /** Longest continuous door-free sub-segment along this edge. */
  cleanA: Pt;
  cleanB: Pt;
  cleanLen: number;
};

function segmentHasWindow(a: Pt, b: Pt, win: ReturnType<typeof windowFor>): boolean {
  if (!win) return false;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  if (len < 0.1) return false;
  const ux = (b.x - a.x) / len;
  const uz = (b.z - a.z) / len;
  const perpA = Math.abs((win.a.x - a.x) * -uz + (win.a.z - a.z) * ux);
  const perpB = Math.abs((win.b.x - a.x) * -uz + (win.b.z - a.z) * ux);
  return perpA < 0.16 && perpB < 0.16;
}

/** Extract room wall edges with inward normals & longest door-free spans. */
export function getRoomWallEdges(room: Room, fp: Floorplan): RoomWallEdge[] {
  const poly = room.polygon;
  const win = windowFor(room, fp);
  const edges: RoomWallEdge[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.4) continue;
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    let inwardX = -uz;
    let inwardZ = ux;
    if (!pointInPolygon({ x: mid.x + inwardX * 0.12, z: mid.z + inwardZ * 0.12 }, poly)) {
      inwardX = -inwardX;
      inwardZ = -inwardZ;
    }
    const segs = cutDoors(a, b, fp);
    let bestSeg = { a, b };
    let bestLen = 0;
    for (const s of segs) {
      const sl = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);
      if (sl > bestLen) {
        bestLen = sl;
        bestSeg = s;
      }
    }
    edges.push({
      roomId: room.id,
      edgeIndex: i,
      a,
      b,
      len,
      ux,
      uz,
      inwardX,
      inwardZ,
      hasWindow: segmentHasWindow(a, b, win),
      cleanA: bestSeg.a,
      cleanB: bestSeg.b,
      cleanLen: bestLen || len,
    });
  }
  return edges;
}

/** Pick the best feature wall for a room's wall-wash spotlight array (prefers longest solid non-window wall). */
export function pickFeatureWallForRoom(room: Room, fp: Floorplan, wallIndex?: number): RoomWallEdge | null {
  const edges = getRoomWallEdges(room, fp);
  if (!edges.length) return null;
  if (typeof wallIndex === "number" && edges[wallIndex]) return edges[wallIndex];
  const scored = [...edges].sort((e1, e2) => {
    const s1 = e1.cleanLen + (e1.hasWindow ? -1.4 : 0.8);
    const s2 = e2.cleanLen + (e2.hasWindow ? -1.4 : 0.8);
    return s2 - s1;
  });
  return scored[0] ?? null;
}

/**
 * Generate an evenly spaced wall-wash spotlight array (2/3/4/5 lights) at 300mm (0.30m) off the feature wall
 * so each spotlight projects an iconic scalloped "little hill" IES wall-wash arch.
 */
export function generateWallWashArray(
  fp: Floorplan,
  roomId: string,
  count: 2 | 3 | 4 | 5 = 3,
  opts?: {
    wallOffsetM?: number;
    kelvin?: number;
    beamAngleDeg?: CustomLightBeamAngle;
    cutoutMm?: "55mm" | "75mm";
    wallIndex?: number;
    idPrefix?: string;
  },
): CustomLightFixture[] {
  const room = fp.rooms.find((r) => r.id === roomId);
  if (!room) return [];
  const wall = pickFeatureWallForRoom(room, fp, opts?.wallIndex);
  if (!wall) return [];

  const n = Math.max(2, Math.min(5, Math.round(count)));
  const offsetM = Math.max(0.24, Math.min(0.45, opts?.wallOffsetM ?? 0.3));
  const segLen = Math.hypot(wall.cleanB.x - wall.cleanA.x, wall.cleanB.z - wall.cleanA.z);
  const segUx = segLen > 0.01 ? (wall.cleanB.x - wall.cleanA.x) / segLen : wall.ux;
  const segUz = segLen > 0.01 ? (wall.cleanB.z - wall.cleanA.z) / segLen : wall.uz;
  const margin = Math.min(0.48, Math.max(0.28, segLen * 0.14));
  const usable = Math.max(0.3, segLen - margin * 2);
  const prefix = opts?.idPrefix ?? `ww-${room.id}`;

  const out: CustomLightFixture[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const along = margin + usable * t;
    let px = wall.cleanA.x + segUx * along + wall.inwardX * offsetM;
    let pz = wall.cleanA.z + segUz * along + wall.inwardZ * offsetM;
    if (!pointInPolygon({ x: px, z: pz }, room.polygon)) {
      const ctr = roomInterior(room.polygon);
      px = px * 0.7 + ctr.x * 0.3;
      pz = pz * 0.7 + ctr.z * 0.3;
    }
    out.push(
      createCustomLight("spotlight", room.id, { x: px, z: pz }, {
        id: `${prefix}-${i + 1}`,
        kelvin: opts?.kelvin ?? 3000,
        beamAngleDeg: opts?.beamAngleDeg ?? 24,
        cutoutMm: opts?.cutoutMm ?? "75mm",
        group: "wall_wash",
        watts: 7,
      }),
    );
  }
  return out;
}

/**
 * One-click "No-Main-Light" (一键无主灯) architectural lighting layout for a specific room or entire floorplan.
 * Generates 300mm wall-wash spotlight arrays, central recessed linear/magnetic bars, dining pendants,
 * bedside wall sconces, bathroom 300×600 yuba, and anti-glare Ø75mm downlights per GB 50034.
 */
export function generateNoMainLightPlan(
  fp: Floorplan,
  roomId?: string,
  opts?: { kelvin?: number },
): CustomLightFixture[] {
  const targets =
    roomId && roomId !== "all"
      ? fp.rooms.filter((r) => r.id === roomId)
      : fp.rooms.filter((r) => r.kind !== "void" && r.kind !== "stairwell" && r.kind !== "courtyard");

  const baseKelvin = opts?.kelvin ?? 3500;
  const warmKelvin = Math.min(3500, Math.max(2700, baseKelvin <= 3500 ? 3000 : 3500));
  const out: CustomLightFixture[] = [];

  for (const room of targets) {
    const center = roomInterior(room.polygon);
    const xs = room.polygon.map((p) => p.x);
    const zs = room.polygon.map((p) => p.z);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanZ = Math.max(...zs) - Math.min(...zs);
    const mainWall = pickFeatureWallForRoom(room, fp);
    const linearRotDeg = spanX >= spanZ ? 0 : 90;
    const longSpan = Math.max(spanX, spanZ);
    const shortSpan = Math.min(spanX, spanZ);

    if (room.kind === "bathroom") {
      // Integrated 300×600 Yuba heater+light + 2 IP44 anti-glare downlights
      out.push(
        createCustomLight("yuba", room.id, center, {
          id: `nml-${room.id}-yuba`,
          kelvin: 4000,
          rotDeg: linearRotDeg,
        }),
      );
      if (room.area >= 4) {
        const dx = spanX >= spanZ ? spanX * 0.25 : 0;
        const dz = spanX >= spanZ ? 0 : spanZ * 0.25;
        const p1 = { x: center.x - dx, z: center.z - dz };
        const p2 = { x: center.x + dx, z: center.z + dz };
        if (pointInPolygon(p1, room.polygon)) {
          out.push(createCustomLight("downlight", room.id, p1, { id: `nml-${room.id}-dl1`, kelvin: 4000, watts: 7 }));
        }
        if (pointInPolygon(p2, room.polygon)) {
          out.push(createCustomLight("downlight", room.id, p2, { id: `nml-${room.id}-dl2`, kelvin: 4000, watts: 7 }));
        }
      }
      continue;
    }

    if (room.kind === "kitchen") {
      const kCount = room.area >= 7 ? 3 : 2;
      const stepX = spanX >= spanZ ? (spanX * 0.52) / Math.max(1, kCount - 1) : 0;
      const stepZ = spanX >= spanZ ? 0 : (spanZ * 0.52) / Math.max(1, kCount - 1);
      for (let i = 0; i < kCount; i++) {
        const off = i - (kCount - 1) / 2;
        const p = { x: center.x + stepX * off, z: center.z + stepZ * off };
        if (pointInPolygon(p, room.polygon)) {
          out.push(
            createCustomLight("downlight", room.id, p, {
              id: `nml-${room.id}-dl${i + 1}`,
              kelvin: 4000,
              watts: 10,
              group: "main",
            }),
          );
        }
      }
      continue;
    }

    if (room.kind === "dining") {
      // Dining centerpiece pendant + 2–3 wall-wash spots on sideboard wall
      out.push(
        createCustomLight("pendant", room.id, center, {
          id: `nml-${room.id}-pendant`,
          kelvin: 3000,
          watts: 18,
          group: "ambient",
        }),
      );
      out.push(
        ...generateWallWashArray(fp, room.id, room.area >= 10 ? 3 : 2, {
          kelvin: warmKelvin,
          beamAngleDeg: 24,
          idPrefix: `nml-${room.id}-ww`,
        }),
      );
      continue;
    }

    if (room.kind === "living") {
      // 4 wall-wash spotlights along feature/TV wall + central magnetic recessed linear light + dining pendant if open-plan + 2 corner fill downlights
      const spotCount: 3 | 4 = longSpan >= 3.8 ? 4 : 3;
      out.push(
        ...generateWallWashArray(fp, room.id, spotCount, {
          kelvin: warmKelvin,
          beamAngleDeg: 24,
          idPrefix: `nml-${room.id}-ww`,
        }),
      );
      const linLen = r2(Math.max(1.4, Math.min(3.2, longSpan * 0.48)));
      out.push(
        createCustomLight("linear", room.id, center, {
          id: `nml-${room.id}-lin1`,
          kelvin: baseKelvin,
          lengthM: linLen,
          rotDeg: linearRotDeg,
          group: "main",
        }),
      );
      // Secondary dining pendant if living room is spacious (>18m²)
      if (room.area >= 18) {
        const px = center.x + (spanX >= spanZ ? spanX * 0.24 : 0);
        const pz = center.z + (spanX >= spanZ ? 0 : spanZ * 0.24);
        if (pointInPolygon({ x: px, z: pz }, room.polygon)) {
          out.push(
            createCustomLight("pendant", room.id, { x: px, z: pz }, {
              id: `nml-${room.id}-pendant`,
              kelvin: 3000,
              watts: 18,
              group: "ambient",
            }),
          );
        }
      }
      // Corner fill downlights on opposite side of feature wall
      if (mainWall) {
        const oppDist = Math.max(0.65, shortSpan * 0.34);
        const dlPts = [
          {
            x: center.x + mainWall.ux * (longSpan * 0.22) + mainWall.inwardX * oppDist * 0.45,
            z: center.z + mainWall.uz * (longSpan * 0.22) + mainWall.inwardZ * oppDist * 0.45,
          },
          {
            x: center.x - mainWall.ux * (longSpan * 0.22) + mainWall.inwardX * oppDist * 0.45,
            z: center.z - mainWall.uz * (longSpan * 0.22) + mainWall.inwardZ * oppDist * 0.45,
          },
        ];
        dlPts.forEach((pt, idx) => {
          if (pointInPolygon(pt, room.polygon)) {
            out.push(
              createCustomLight("downlight", room.id, pt, {
                id: `nml-${room.id}-dl${idx + 1}`,
                kelvin: baseKelvin,
                watts: 10,
                group: "main",
              }),
            );
          }
        });
      }
      continue;
    }

    if (room.kind === "bedroom" || room.kind === "washitsu") {
      // 3 warm wall-wash spotlights along headboard/art wall + 1 slim linear fill + 1 bedside sconce
      out.push(
        ...generateWallWashArray(fp, room.id, longSpan >= 3.4 ? 3 : 2, {
          kelvin: 3000,
          beamAngleDeg: 24,
          idPrefix: `nml-${room.id}-ww`,
        }),
      );
      out.push(
        createCustomLight("linear", room.id, center, {
          id: `nml-${room.id}-lin1`,
          kelvin: 3000,
          lengthM: r2(Math.max(1.0, Math.min(2.0, longSpan * 0.38))),
          rotDeg: linearRotDeg,
          group: "main",
        }),
      );
      if (mainWall) {
        const midX = (mainWall.cleanA.x + mainWall.cleanB.x) / 2;
        const midZ = (mainWall.cleanA.z + mainWall.cleanB.z) / 2;
        const sconcePt = {
          x: midX + mainWall.inwardX * 0.08,
          z: midZ + mainWall.inwardZ * 0.08,
        };
        if (pointInPolygon(sconcePt, room.polygon)) {
          out.push(
            createCustomLight("wall_sconce", room.id, sconcePt, {
              id: `nml-${room.id}-sconce1`,
              kelvin: 2700,
              watts: 8,
              group: "ambient",
            }),
          );
        }
      }
      continue;
    }

    // Study / entryway / balcony / laundry / other: balanced downlights + optional wall-wash
    out.push(
      createCustomLight("downlight", room.id, center, {
        id: `nml-${room.id}-dl1`,
        kelvin: room.kind === "study" ? 4000 : baseKelvin,
        watts: 10,
        group: "main",
      }),
    );
    if (room.area >= 7) {
      out.push(
        ...generateWallWashArray(fp, room.id, 2, {
          kelvin: room.kind === "study" ? 4000 : warmKelvin,
          beamAngleDeg: 36,
          idPrefix: `nml-${room.id}-ww`,
        }),
      );
    }
  }

  return out;
}

/**
 * Projection geometry for an IES "Little Hill" (小山丘) wall-wash decal plane on the nearest interior wall.
 * Returns null if the light is farther than maxWallDistM (default 0.65m) from any wall.
 */
export type WallWashProjection = {
  lightId: string;
  kind: "spotlight" | "wall_sconce";
  /** World center of the wall-wash decal plane (offset slightly inward from wall to avoid Z-fighting). */
  pos: [number, number, number];
  /** Rotation Y (radians) so the plane's +Z face points inward into the room. */
  rotY: number;
  /** Decal width in metres (scaled by beamAngleDeg & wall distance). */
  widthM: number;
  /** Decal height in metres. */
  heightM: number;
  /** Distance from light to wall in metres. */
  wallDistM: number;
  kelvin: number;
  beamAngleDeg: number;
  intensity: number;
};

export function computeWallWashProjections(
  lights: CustomLightFixture[],
  fp: Floorplan,
  ceilingH = 2.6,
  maxWallDistM = 0.65,
): WallWashProjection[] {
  const projections: WallWashProjection[] = [];
  const edgesByRoom = new Map<string, RoomWallEdge[]>();
  for (const room of fp.rooms) {
    edgesByRoom.set(room.id, getRoomWallEdges(room, fp));
  }

  for (const light of lights) {
    if (light.enabled === false) continue;
    if (light.kind !== "spotlight" && light.kind !== "wall_sconce") continue;
    const edges = edgesByRoom.get(light.roomId);
    if (!edges?.length) continue;

    let bestEdge: RoomWallEdge | null = null;
    let bestDist = Infinity;
    let bestProj: Pt = { x: light.x, z: light.z };

    for (const edge of edges) {
      const dx = edge.b.x - edge.a.x;
      const dz = edge.b.z - edge.a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0.05, Math.min(0.95, ((light.x - edge.a.x) * dx + (light.z - edge.a.z) * dz) / lenSq));
      const px = edge.a.x + dx * t;
      const pz = edge.a.z + dz * t;
      const dist = Math.hypot(light.x - px, light.z - pz);
      if (dist < bestDist) {
        bestDist = dist;
        bestEdge = edge;
        bestProj = { x: px, z: pz };
      }
    }

    if (!bestEdge || bestDist > maxWallDistM) continue;

    // PlaneGeometry faces +Z by default; rotate around Y so +Z aligns with wall inward normal (inwardX, inwardZ)
    const rotY = Math.atan2(bestEdge.inwardX, bestEdge.inwardZ);
    // Offset slightly inside room past wall half-thickness (WALL_T/2 = 0.06m + 0.018m clearance = 0.078m)
    const inwardOffset = 0.078;
    const planeX = r3(bestProj.x + bestEdge.inwardX * inwardOffset);
    const planeZ = r3(bestProj.z + bestEdge.inwardZ * inwardOffset);

    if (light.kind === "wall_sconce") {
      const h = Math.min(ceilingH - 0.2, 1.55);
      const w = 0.72 + (light.beamAngleDeg / 60) * 0.35;
      projections.push({
        lightId: light.id,
        kind: "wall_sconce",
        pos: [planeX, r3(Math.min(ceilingH - h / 2 - 0.06, 1.62)), planeZ],
        rotY: r3(rotY),
        widthM: r3(Math.min(bestEdge.len * 0.85, w)),
        heightM: r3(h),
        wallDistM: r3(bestDist),
        kelvin: light.kelvin,
        beamAngleDeg: light.beamAngleDeg,
        intensity: 0.92,
      });
    } else {
      // Spotlight IES parabolic scallop ("小山丘"):
      // Closer to wall -> sharper higher crest; wider beam angle -> broader arch width
      const beamRad = (Math.max(15, Math.min(60, light.beamAngleDeg)) * Math.PI) / 180;
      const archHeight = Math.min(ceilingH - 0.28, Math.max(1.35, ceilingH * 0.78));
      const archWidth = Math.max(
        0.58,
        Math.min(bestEdge.len * 0.92, 0.55 + Math.tan(beamRad * 0.72) * (1.2 + bestDist * 1.4)),
      );
      const topY = ceilingH - 0.08;
      const centerY = topY - archHeight / 2;
      const distFade = Math.max(0.45, 1.0 - Math.max(0, bestDist - 0.25) * 0.85);
      projections.push({
        lightId: light.id,
        kind: "spotlight",
        pos: [planeX, r3(centerY), planeZ],
        rotY: r3(rotY),
        widthM: r3(archWidth),
        heightM: r3(archHeight),
        wallDistM: r3(bestDist),
        kelvin: light.kelvin,
        beamAngleDeg: light.beamAngleDeg,
        intensity: r3(distFade),
      });
    }
  }

  return projections;
}

/**
 * Aggregate all custom lights into a carpenter-ready 《灯具开孔径(55/75mm)与采购清单》 BOM.
 */
export function buildLightingCutoutBom(
  lights: CustomLightFixture[] | undefined,
  fp: Floorplan,
): LightingCutoutBom {
  const active = (lights ?? []).filter((l) => l.enabled !== false);
  const roomMap = new Map(fp.rooms.map((r) => [r.id, r]));

  const groups = new Map<
    string,
    {
      kind: CustomLightKind;
      cutoutMm: CustomLightCutout;
      kelvin: number;
      cri: number;
      beamAngleDeg: number;
      unitWatts: number;
      qty: number;
      totalLinearM: number;
      roomSet: Set<string>;
    }
  >();

  let totalCutoutHoles = 0;
  let totalLinearMeters = 0;
  let totalWatts = 0;

  const byRoomMap = new Map<
    string,
    { count: number; watts: number; cutouts: Map<CustomLightCutout, number> }
  >();

  for (const l of active) {
    const spec = CUSTOM_LIGHT_CATALOG[l.kind];
    const cri = l.cri ?? spec.defaultCri;
    const key = `${l.kind}|${l.cutoutMm}|${l.kelvin}|${l.beamAngleDeg}`;
    const room = roomMap.get(l.roomId);
    const roomLabel = room?.name["zh-Hans"] ?? l.roomId;

    const existing = groups.get(key);
    const linM = l.kind === "linear" ? (l.lengthM ?? 1.6) : 0;
    if (existing) {
      existing.qty += 1;
      existing.totalLinearM = r2(existing.totalLinearM + linM);
      existing.roomSet.add(roomLabel);
    } else {
      groups.set(key, {
        kind: l.kind,
        cutoutMm: l.cutoutMm,
        kelvin: l.kelvin,
        cri,
        beamAngleDeg: l.beamAngleDeg,
        unitWatts: l.watts,
        qty: 1,
        totalLinearM: r2(linM),
        roomSet: new Set([roomLabel]),
      });
    }

    if (l.cutoutMm === "55mm" || l.cutoutMm === "75mm" || l.cutoutMm === "95mm") {
      totalCutoutHoles += 1;
    }
    totalLinearMeters = r2(totalLinearMeters + linM);
    totalWatts += l.watts;

    const rmEntry = byRoomMap.get(l.roomId) ?? { count: 0, watts: 0, cutouts: new Map() };
    rmEntry.count += 1;
    rmEntry.watts += l.watts;
    rmEntry.cutouts.set(l.cutoutMm, (rmEntry.cutouts.get(l.cutoutMm) ?? 0) + 1);
    byRoomMap.set(l.roomId, rmEntry);
  }

  const items: LightingCutoutBomItem[] = [];
  let estimatedTotalCny = 0;

  for (const [key, g] of groups.entries()) {
    const spec = CUSTOM_LIGHT_CATALOG[g.kind];
    const subtotalCny =
      g.kind === "linear"
        ? Math.round(g.totalLinearM * spec.unitPriceCny)
        : Math.round(g.qty * spec.unitPriceCny);
    estimatedTotalCny += subtotalCny;
    items.push({
      key,
      kind: g.kind,
      label: spec.label,
      cutoutMm: g.cutoutMm,
      cutoutLabel: CUTOUT_LABEL[g.cutoutMm],
      kelvin: g.kelvin,
      cri: g.cri,
      beamAngleDeg: g.beamAngleDeg,
      unitWatts: g.unitWatts,
      qty: g.qty,
      ...(g.kind === "linear" ? { totalLinearM: g.totalLinearM } : {}),
      unitPriceCny: spec.unitPriceCny,
      subtotalCny,
      roomNames: [...g.roomSet],
    });
  }

  const kindOrder: CustomLightKind[] = [
    "spotlight",
    "downlight",
    "linear",
    "pendant",
    "wall_sconce",
    "yuba",
  ];
  items.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.kelvin - b.kelvin);

  const byRoom = fp.rooms
    .filter((r) => byRoomMap.has(r.id))
    .map((r) => {
      const entry = byRoomMap.get(r.id)!;
      const summaryParts: string[] = [];
      for (const [cut, cnt] of entry.cutouts.entries()) {
        summaryParts.push(`${CUTOUT_LABEL[cut]["zh-Hans"]}×${cnt}`);
      }
      return {
        roomId: r.id,
        roomName: r.name,
        count: entry.count,
        cutoutSummary: summaryParts.join(" · "),
        watts: entry.watts,
      };
    });

  return {
    items,
    totalFixtures: active.length,
    totalCutoutHoles,
    totalLinearMeters,
    totalWatts: Math.round(totalWatts),
    estimatedTotalCny,
    byRoom,
  };
}

/** Generate a printable/downloadable HTML handover sheet for the carpenter & lighting supplier. */
export function buildLightingCutoutHandoverHtml(
  bom: LightingCutoutBom,
  planTitle: string,
): string {
  const rows = bom.items
    .map(
      (it) => `<tr>
      <td>${it.label["zh-Hans"]}</td>
      <td><b>${it.cutoutLabel["zh-Hans"]}</b></td>
      <td>${it.kelvin}K · ${it.beamAngleDeg}° · Ra≥${it.cri}</td>
      <td>${it.qty} 盏${it.totalLinearM ? `（${it.totalLinearM}m）` : ""}</td>
      <td>${it.unitWatts}W</td>
      <td>${it.roomNames.join("、")}</td>
      <td>¥${it.subtotalCny.toLocaleString("en")}</td>
    </tr>`,
    )
    .join("\n");

  const roomRows = bom.byRoom
    .map(
      (r) => `<tr><td>${r.roomName["zh-Hans"]}</td><td>${r.count} 盏</td><td>${r.cutoutSummary}</td><td>${r.watts}W</td></tr>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>灯具开孔径与采购交底清单 - ${planTitle}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; color: #1e293b; padding: 28px; max-width: 960px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  p.meta { color: #64748b; font-size: 13px; margin: 0 0 18px; }
  .kpis { display: flex; gap: 14px; margin-bottom: 18px; }
  .kpi { flex: 1; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; background: #f8fafc; }
  .kpi small { display: block; color: #64748b; font-size: 12px; }
  .kpi b { font-size: 18px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
  th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
</style>
</head>
<body>
  <h1>《灯具开孔径 (55/75mm) 与采购交底清单》</h1>
  <p class="meta">方案：${planTitle} · 显指统一要求 Ra≥97 · 射灯洗墙离墙标准距 300mm（木工吊顶开孔交底专用）</p>
  <div class="kpis">
    <div class="kpi"><small>灯具总计</small><b>${bom.totalFixtures} 盏</b></div>
    <div class="kpi"><small>圆孔开孔数 (55/75/95mm)</small><b>${bom.totalCutoutHoles} 孔</b></div>
    <div class="kpi"><small>线性灯预埋槽</small><b>${bom.totalLinearMeters} 米</b></div>
    <div class="kpi"><small>预估灯具采购总价</small><b>¥${bom.estimatedTotalCny.toLocaleString("en")}</b></div>
  </div>
  <h2>一、采购与开孔汇总表</h2>
  <table>
    <thead><tr><th>灯具类型</th><th>开孔规格</th><th>光学参数</th><th>数量</th><th>单灯功率</th><th>分布空间</th><th>预估小计</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <h2>二、分房间木工吊顶开孔交底</h2>
  <table>
    <thead><tr><th>空间</th><th>灯具数</th><th>开孔明细</th><th>总功率</th></tr></thead>
    <tbody>${roomRows}</tbody>
  </table>
</body>
</html>`;
}
