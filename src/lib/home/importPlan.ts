import { pointInPolygon } from "./layout";
import { boundsOf, splitTJunctions } from "./presets";
import { sanitizeScaleProvenance } from "./takeoff/scale";
import type { ExcludedOutdoorZone, FloorplanZone, ImportedFloorplan, Pt, RecognitionMeta, Room, WallClue } from "./types";

export const ROOM_KINDS = [
  "living",
  "bedroom",
  "kitchen",
  "bathroom",
  "balcony",
  "basement",
  "courtyard",
  "garage",
  "void",
  "stairwell",
  "terrace",
  "laundry",
  "study",
  "dining",
  "genkan",
  "washitsu",
  "other",
] as const;
const labels: Record<Room["kind"], [string, string, string, string]> = {
  living: ["Living room", "客飯廳", "リビング", "客饭厅"],
  bedroom: ["Bedroom", "睡房", "寝室", "卧室"],
  kitchen: ["Kitchen", "廚房", "キッチン", "厨房"],
  bathroom: ["Bathroom", "浴室", "浴室", "浴室"],
  balcony: ["Balcony", "露台", "バルコニー", "阳台"],
  basement: ["Basement", "地庫", "地下室", "地下室"],
  courtyard: ["Courtyard", "庭院", "中庭・庭", "庭院"],
  garage: ["Garage", "車庫", "ガレージ", "车库"],
  void: ["Double-Height Void", "挑空中庭", "吹き抜け", "挑空"],
  stairwell: ["Stairwell", "樓梯間", "階段室", "楼梯间"],
  terrace: ["Terrace", "屋頂露台", "ルーフテラス", "露台"],
  laundry: ["Laundry / Utility", "家政洗衣房", "ランドリー・家事室", "洗衣房"],
  study: ["Study", "書房", "書斎", "书房"],
  dining: ["Dining room", "餐廳", "ダイニング", "餐厅"],
  genkan: ["Genkan Entry", "玄關落塵區", "玄関土間", "玄关"],
  washitsu: ["Washitsu (Tatami)", "和室榻榻米", "和室（畳）", "和室"],
  other: ["Room", "房間", "部屋", "房间"],
};

export const OUTDOOR_LABEL_RE =
  /(?:下沉)?庭院|私家花园|私家花園|花园|花園|院子|前院|后院|後院|草坪|室外露台|屋[顶頂]露台|大露台|外廊|架空[层層]|露天|[绿綠]化|公共走道|公[摊攤]|[电電]梯[厅廳]|[楼樓]梯[间間]外部|\bcourtyard\b|\bgarden\b|\byard\b|\bpatio\b|\blawn\b|\boutdoor\b|\bterrace\b|\brooftop\b|ルーフテラス|テラス/i;
const INDOOR_BALCONY_RE = /阳台|陽台|\bbalcony\b|バルコニー/i;

export function classifyRoomZone(input: {
  kind?: Room["kind"] | string;
  label?: string;
  zone?: string;
}): FloorplanZone {
  const label = (input.label ?? "").replaceAll("_", " ").trim();
  const kind = typeof input.kind === "string" ? input.kind.trim().toLowerCase() : "";
  const zone = typeof input.zone === "string" ? input.zone.trim().toLowerCase() : "";

  // 1. Explicit outdoor keywords in label always classify as outdoor
  if (label && OUTDOOR_LABEL_RE.test(label)) return "outdoor";

  // 2. Explicit outdoor kinds (courtyard / terrace) are always outdoor
  if (kind === "courtyard" || kind === "terrace") return "outdoor";

  // 3. Attached residential balconies (开敞阳台 / 景观阳台 / 生活阳台) stay indoor by default
  if (kind === "balcony" || (label && INDOOR_BALCONY_RE.test(label))) return "indoor";

  // 4. Honor explicit VLM outdoor tag for other exterior / public spaces
  if (zone === "outdoor") return "outdoor";

  return "indoor";
}

export function isOutdoorRoom(input: {
  kind?: Room["kind"] | string;
  label?: string;
  zone?: string;
}): boolean {
  return classifyRoomZone(input) === "outdoor";
}

export function defaultRoomName(kind: Room["kind"], index1Based: number): Room["name"] {
  const names = labels[kind];
  return {
    en: `${names[0]} ${index1Based}`,
    "zh-Hans": `${names[3]} ${index1Based}`,
    "zh-Hant": `${names[1]} ${index1Based}`,
    ja: `${names[2]} ${index1Based}`,
  };
}

export function buildRoomLabelName(kind: Room["kind"], label: string, index1Based: number): Room["name"] {
  const cleaned = label.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55);
  return cleaned
    ? { en: cleaned, "zh-Hans": cleaned, "zh-Hant": cleaned, ja: cleaned }
    : defaultRoomName(kind, index1Based);
}

export function roomKind(label: string): Room["kind"] {
  const norm = label.replaceAll("_", " ");
  if (/genkan|玄关|玄關|玄関|门厅|門廳|入户/i.test(norm)) return "genkan";
  if (/washitsu|tatami|和室|榻榻米|畳/i.test(norm)) return "washitsu";
  if (/stair|楼梯|樓梯|階段/i.test(norm)) return "stairwell";
  if (/void|atrium|挑空|中庭|吹抜|吹き抜け/i.test(norm)) return "void";
  if (/garage|carport|车库|車庫|ガレージ|駐車/i.test(norm)) return "garage";
  if (/basement|cellar|地下|地庫|地窖/i.test(norm)) return "basement";
  if (/courtyard|garden|yard|patio|lawn|庭院|花园|花園|院子|前院|后院|後院|草坪|绿化|綠化|中庭|庭/i.test(norm)) return "courtyard";
  if (/terrace|rooftop|室外露台|屋顶露台|屋頂露台|大露台|露天|外廊|テラス/i.test(norm)) return "terrace";
  if (/laundry|utility|洗衣|家政|脱衣|ランドリー/i.test(norm)) return "laundry";
  if (/study|office|书房|書房|書斎|多功能/i.test(norm)) return "study";
  if (/living|客餐厅|客餐廳|客厅|客廳|起居|横厅|竖厅|リビング/i.test(norm)) return "living";
  if (/dining|餐厅|餐廳|饭厅|飯廳|ダイニング/i.test(norm)) return "dining";
  if (/kitchen|厨房|廚房|キッチン/i.test(norm)) return "kitchen";
  if (/bath|toilet|\bwc\b|卫生间|衛生間|主卫|客卫|公卫|明卫|暗卫|浴室|洗手間|厕所/i.test(norm)) return "bathroom";
  if (/bed|卧室|臥室|主卧|次卧|儿童房|兒童房|老人房|客房|睡房|寝室/i.test(norm)) return "bedroom";
  if (/balcony|阳台|陽台|露台|バルコニー/i.test(norm)) return "balcony";
  return "other";
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid floor-plan data.");
  return value as Record<string, unknown>;
}

export function metricPoint(value: unknown): Pt {
  const { x, z } = object(value);
  if (typeof x !== "number" || typeof z !== "number" || !Number.isFinite(x) || !Number.isFinite(z) || Math.max(Math.abs(x), Math.abs(z)) > 90)
    throw new Error("Invalid floor-plan coordinates.");
  return { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 };
}

export function polygonArea(points: Pt[]): number {
  return Math.abs(points.reduce((area, a, i) => {
    const b = points[(i + 1) % points.length];
    return area + a.x * b.z - a.z * b.x;
  }, 0)) / 2;
}

const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

export function distanceToEdge(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

function intersects(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x));
  if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return true;
  return distanceToEdge(a, c, d) < 0.0005 || distanceToEdge(b, c, d) < 0.0005 ||
    distanceToEdge(c, a, b) < 0.0005 || distanceToEdge(d, a, b) < 0.0005;
}

function sanitizeRecognitionMeta(value: unknown): RecognitionMeta | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const engine = raw.engine;
  if (engine !== "vision_ai" && engine !== "cv_enhanced" && engine !== "cad" && engine !== "manual") return undefined;
  const confidence = raw.confidence === "high" || raw.confidence === "medium" || raw.confidence === "low" ? raw.confidence : "medium";
  const meta: RecognitionMeta = { engine, confidence };
  if (raw.sourceCrop && typeof raw.sourceCrop === "object" && !Array.isArray(raw.sourceCrop)) {
    const c = raw.sourceCrop as Record<string, unknown>;
    const x = Number(c.x), y = Number(c.y), w = Number(c.w), h = Number(c.h);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0.05 && h > 0.05 && x >= -0.05 && y >= -0.05 && w <= 1.1 && h <= 1.1) {
      meta.sourceCrop = {
        x: Math.max(0, Math.min(0.95, Math.round(x * 10000) / 10000)),
        y: Math.max(0, Math.min(0.95, Math.round(y * 10000) / 10000)),
        w: Math.max(0.05, Math.min(1, Math.round(w * 10000) / 10000)),
        h: Math.max(0.05, Math.min(1, Math.round(h * 10000) / 10000)),
      };
    }
  }
  if (typeof raw.detectedAreaM2 === "number" && Number.isFinite(raw.detectedAreaM2) && raw.detectedAreaM2 >= 10 && raw.detectedAreaM2 <= 1500) {
    meta.detectedAreaM2 = Math.round(raw.detectedAreaM2 * 10) / 10;
  }
  if (typeof raw.note === "string" && raw.note.trim()) {
    meta.note = raw.note.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 200);
  }
  if (typeof raw.model === "string" && raw.model.trim()) {
    meta.model = raw.model.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 80);
  }
  if (Array.isArray(raw.excludedOutdoor) && raw.excludedOutdoor.length > 0) {
    const cleaned: ExcludedOutdoorZone[] = [];
    for (const entry of raw.excludedOutdoor.slice(0, 16)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      const rawRoom = e.room && typeof e.room === "object" && !Array.isArray(e.room)
        ? (e.room as Record<string, unknown>)
        : null;
      if (!rawRoom || !Array.isArray(rawRoom.polygon) || rawRoom.polygon.length < 3 || rawRoom.polygon.length > 100) continue;
      let polygon: Pt[];
      try {
        polygon = rawRoom.polygon.map(metricPoint);
      } catch {
        continue;
      }
      if (distance(polygon[0], polygon[polygon.length - 1]) < 0.001) polygon.pop();
      const area = polygonArea(polygon);
      if (polygon.length < 3 || area < 0.4 || area > 1000) continue;
      let badPoly = false;
      for (let j = 0; j < polygon.length && !badPoly; j++) {
        const a = polygon[j], b = polygon[(j + 1) % polygon.length];
        if (distance(a, b) < 0.005) { badPoly = true; break; }
        for (let k = j + 2; k < polygon.length; k++) {
          if (j === 0 && k === polygon.length - 1) continue;
          if (intersects(a, b, polygon[k], polygon[(k + 1) % polygon.length])) { badPoly = true; break; }
        }
      }
      if (badPoly) continue;
      const kind = ROOM_KINDS.find((k) => k === rawRoom.kind) ?? ROOM_KINDS.find((k) => k === e.kind) ?? "courtyard";
      const labelRaw =
        typeof rawRoom.importLabel === "string"
          ? rawRoom.importLabel
          : typeof rawRoom.label === "string"
            ? rawRoom.label
            : typeof e.name === "string"
              ? e.name
              : "";
      const label = labelRaw.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55);
      const roundedArea = Math.round(area * 10) / 10;
      const idx = cleaned.length + 1;
      const room: Room = {
        id: `outdoor-${idx}`,
        kind,
        area: roundedArea,
        polygon,
        importLabel: label || undefined,
        name: buildRoomLabelName(kind, label, idx),
      };
      cleaned.push({
        name: label || labels[kind][3],
        kind,
        area: roundedArea,
        room,
      });
    }
    if (cleaned.length > 0) meta.excludedOutdoor = cleaned;
  }
  if (Array.isArray(raw.excludedOutdoorDoors) && raw.excludedOutdoorDoors.length > 0) {
    const cleanedDoors: Pt[] = [];
    for (const d of raw.excludedOutdoorDoors.slice(0, 36)) {
      try {
        cleanedDoors.push(metricPoint(d));
      } catch {
        // skip invalid door point
      }
    }
    if (cleanedDoors.length > 0) meta.excludedOutdoorDoors = cleanedDoors;
  }
  return meta;
}

export function validateImportedPlan(input: unknown): ImportedFloorplan {
  const raw = object(input);
  const rawFormat = typeof raw.format === "string" ? raw.format.trim().toLowerCase() : "";
  const format = rawFormat === "jpeg" || rawFormat === "jfif" ? "jpg" : rawFormat;
  if (format !== "png" && format !== "jpg" && format !== "webp" && format !== "dxf" && format !== "dwg" && format !== "pdf") {
    throw new Error("Unknown floor-plan format.");
  }
  if (!Array.isArray(raw.rooms) || !raw.rooms.length || raw.rooms.length > 36) throw new Error("No usable room outlines (maximum 36 rooms).");
  const rooms = raw.rooms.map((value, i): Room => {
    const room = object(value);
    if (!Array.isArray(room.polygon) || room.polygon.length < 3 || room.polygon.length > 100) throw new Error("Invalid room outline.");
    const polygon = room.polygon.map(metricPoint);
    if (distance(polygon[0], polygon[polygon.length - 1]) < 0.001) polygon.pop();
    const area = polygonArea(polygon);
    if (polygon.length < 3 || area < 0.4 || area > 1000) throw new Error("Room area is outside the supported scale.");
    polygon.forEach((a, j) => {
      const b = polygon[(j + 1) % polygon.length];
      if (distance(a, b) < 0.005) throw new Error("A room has a degenerate edge.");
      for (let k = j + 2; k < polygon.length; k++) {
        if (j === 0 && k === polygon.length - 1) continue;
        if (intersects(a, b, polygon[k], polygon[(k + 1) % polygon.length])) throw new Error("A room outline intersects itself.");
      }
    });
    const kind = ROOM_KINDS.find((k) => k === room.kind) ?? "other";
    const custom = room.label ?? room.importLabel;
    const names = labels[kind];
    const label = typeof custom === "string" ? custom.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 55) : "";
    return { id: `room-${i + 1}`, kind, area: Math.round(area * 10) / 10, polygon, importLabel: label || undefined,
      name: label ? { en: label, "zh-Hans": label, "zh-Hant": label, ja: label } : { en: `${names[0]} ${i + 1}`, "zh-Hans": `${names[3]} ${i + 1}`, "zh-Hant": `${names[1]} ${i + 1}`, ja: `${names[2]} ${i + 1}` } };
  });
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i].polygon, b = rooms[j].polygon;
    const signature = (poly: Pt[]) => poly.map((p) => `${p.x},${p.z}`).sort().join("|");
    const inside = (p: Pt, poly: Pt[]) => pointInPolygon(p, poly) && poly.every((q, k) => distanceToEdge(p, q, poly[(k + 1) % poly.length]) > 0.025);
    const samples = (poly: Pt[]) => poly.flatMap((p, k) => {
      const q = poly[(k + 1) % poly.length];
      return [p, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }];
    });
    if (signature(a) === signature(b) || samples(a).some((p) => inside(p, b)) || samples(b).some((p) => inside(p, a)))
      throw new Error("Room outlines overlap. Check the drawing or export separate room outlines.");
  }
  const bounds = boundsOf(rooms);
  if (Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) > 60) throw new Error("The recognized plan is larger than 60 metres. Check the scale.");
  const onPlan = (p: Pt) => p.x >= bounds.minX - 0.6 && p.x <= bounds.maxX + 0.6 && p.z >= bounds.minZ - 0.6 && p.z <= bounds.maxZ + 0.6;
  const doors = (Array.isArray(raw.doors) ? raw.doors : []).slice(0, 72).map(metricPoint)
    .filter((p) => onPlan(p) && rooms.some((r) => r.polygon.some((a, i) => distanceToEdge(p, a, r.polygon[(i + 1) % r.polygon.length]) < 0.25)))
    .map((p, i) => ({ ...p, id: `door-${i + 1}`, rad: 0 }));
  const wallClues: WallClue[] = (Array.isArray(raw.wallClues) ? raw.wallClues : []).slice(0, 140).flatMap((entry) => {
    const { a: start, b: end, reason } = object(entry);
    if (reason !== "solid_fill" && reason !== "label" && reason !== "thick" && reason !== "shelter" && reason !== "counterweight") return [];
    const a = metricPoint(start), b = metricPoint(end);
    return onPlan(a) && onPlan(b) && distance(a, b) >= 0.2 ? [{ a, b, reason }] : [];
  });
  const scaleProvenance = sanitizeScaleProvenance(raw.scaleProvenance);
  const recognition = sanitizeRecognitionMeta(raw.recognition);
  // Bounds and room IDs are always regenerated, including on confirmation.
  return {
    id: "imported", format, rooms: splitTJunctions(rooms), doors, wallClues, bounds,
    ...(scaleProvenance ? { scaleProvenance } : {}),
    ...(recognition ? { recognition } : {}),
    name: { en: "My imported home", "zh-Hans": "我的户型", "zh-Hant": "我嘅戶型", ja: "取り込んだ間取り" },
    blurb: { en: "Imported floor plan", "zh-Hans": "导入户型", "zh-Hant": "匯入戶型", ja: "取り込んだ間取り" },
    source: format.toUpperCase(),
  };
}

/**
 * Remap normalized [0..1] sourceCrop when a plan's metric bounds change (e.g. toggling outdoor zones
 * or editing rooms) so the pixel-aligned original underlay stays locked in world coordinates with zero drift.
 */
export function remapSourceCropForBounds(
  prevBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  prevCrop: { x: number; y: number; w: number; h: number } | undefined,
  nextBounds: { minX: number; maxX: number; minZ: number; maxZ: number },
): { x: number; y: number; w: number; h: number } | undefined {
  if (!prevCrop || prevCrop.w <= 0.05 || prevCrop.h <= 0.05) return prevCrop;
  const prevW = Math.max(0.5, prevBounds.maxX - prevBounds.minX);
  const prevH = Math.max(0.5, prevBounds.maxZ - prevBounds.minZ);
  const imgW = prevW / prevCrop.w;
  const imgH = prevH / prevCrop.h;
  const imgX0 = prevBounds.minX - prevCrop.x * imgW;
  const imgY0 = prevBounds.minZ - prevCrop.y * imgH;
  const nextW = Math.max(0.5, nextBounds.maxX - nextBounds.minX);
  const nextH = Math.max(0.5, nextBounds.maxZ - nextBounds.minZ);
  return {
    x: Math.max(0, Math.min(0.95, Math.round(((nextBounds.minX - imgX0) / imgW) * 10000) / 10000)),
    y: Math.max(0, Math.min(0.95, Math.round(((nextBounds.minZ - imgY0) / imgH) * 10000) / 10000)),
    w: Math.max(0.05, Math.min(1, Math.round((nextW / imgW) * 10000) / 10000)),
    h: Math.max(0.05, Math.min(1, Math.round((nextH / imgH) * 10000) / 10000)),
  };
}

function sameRoomFootprint(a: { polygon: Pt[]; area: number }, b: { polygon: Pt[]; area: number }): boolean {
  if (Math.abs(a.area - b.area) > 0.25) return false;
  const box = (pts: Pt[]) => ({
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minZ: Math.min(...pts.map((p) => p.z)),
    maxZ: Math.max(...pts.map((p) => p.z)),
  });
  const ba = box(a.polygon), bb = box(b.polygon);
  return (
    Math.abs(ba.minX - bb.minX) < 0.06 &&
    Math.abs(ba.maxX - bb.maxX) < 0.06 &&
    Math.abs(ba.minZ - bb.minZ) < 0.06 &&
    Math.abs(ba.maxZ - bb.maxZ) < 0.06
  );
}

/**
 * Toggle optional inclusion of auto-filtered outdoor zones (courtyards / gardens / terraces)
 * while keeping sourceCrop locked to the exact same original-image world coordinates.
 */
export function applyIncludeOutdoor(
  plan: ImportedFloorplan,
  include: boolean,
  savedOutdoor?: { zones: ExcludedOutdoorZone[]; doors?: Pt[] },
): ImportedFloorplan {
  const zones = savedOutdoor?.zones ?? plan.recognition?.excludedOutdoor ?? [];
  const extraDoors = savedOutdoor?.doors ?? plan.recognition?.excludedOutdoorDoors ?? [];
  if (!zones.length) return plan;

  if (include) {
    const existing = plan.rooms.map((r) => ({
      kind: r.kind,
      label: r.importLabel ?? "",
      polygon: r.polygon,
    }));
    const toAdd = zones
      .filter((z) => !plan.rooms.some((r) => sameRoomFootprint(r, z.room)))
      .map((z) => ({
        kind: z.room.kind,
        label: z.room.importLabel ?? z.name,
        polygon: z.room.polygon,
      }));
    if (!toAdd.length) return plan;
    const nextRooms = [...existing, ...toAdd];
    const nextBounds = boundsOf(nextRooms.map((r) => ({ polygon: r.polygon } as Room)));
    const nextCrop = remapSourceCropForBounds(plan.bounds, plan.recognition?.sourceCrop, nextBounds);
    return validateImportedPlan({
      format: plan.format,
      rooms: nextRooms,
      doors: [...plan.doors.map((d) => ({ x: d.x, z: d.z })), ...extraDoors],
      wallClues: plan.wallClues,
      scaleProvenance: plan.scaleProvenance,
      recognition: plan.recognition
        ? {
            ...plan.recognition,
            sourceCrop: nextCrop,
            excludedOutdoor: undefined,
            excludedOutdoorDoors: undefined,
          }
        : undefined,
    });
  }

  // Restore indoor-only plan by stripping previously restored outdoor zones
  const remaining = plan.rooms.filter((r) => !zones.some((z) => sameRoomFootprint(r, z.room)));
  if (!remaining.length || remaining.length === plan.rooms.length) return plan;
  const nextBounds = boundsOf(remaining);
  const nextCrop = remapSourceCropForBounds(plan.bounds, plan.recognition?.sourceCrop, nextBounds);
  return validateImportedPlan({
    format: plan.format,
    rooms: remaining.map((r) => ({
      kind: r.kind,
      label: r.importLabel ?? "",
      polygon: r.polygon,
    })),
    doors: plan.doors.map((d) => ({ x: d.x, z: d.z })),
    wallClues: plan.wallClues,
    scaleProvenance: plan.scaleProvenance,
    recognition: plan.recognition
      ? {
          ...plan.recognition,
          sourceCrop: nextCrop,
          excludedOutdoor: zones,
          ...(extraDoors.length > 0 ? { excludedOutdoorDoors: extraDoors } : {}),
        }
      : undefined,
  });
}
