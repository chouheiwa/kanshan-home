// Item #170: 3D Multi-Camera Bookmark Engine, One-Click 4 Flagship Presets,
// and Centripetal Catmull-Rom + Cubic-Ease Keyframe Trajectory Sampler.
// Pure TypeScript, browser-safe, share-token safe & 100% brand-neutral.

import { roomInterior } from "./geometry";
import { pointInPolygon } from "./layout";
import type { Floorplan, Lang, Placement, Room } from "./types";
import { evalCentripetalCatmullRom } from "./videoExport";

export type Vec3Tuple = [number, number, number];

export type CameraBookmark = {
  id: string;
  name: string;
  roomId?: string;
  pos: Vec3Tuple;
  target: Vec3Tuple;
  fov?: number;
  createdAt: number;
  isPreset?: boolean;
};

export type SampledTrajectoryPose = {
  progress: number;
  segmentIndex: number;
  timeSec: number;
  totalDurationSec: number;
  pos: Vec3Tuple;
  target: Vec3Tuple;
  fov: number;
  fromBookmarkId: string;
  toBookmarkId: string;
  activeLabel: string;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function clampTuple3(v: unknown, fallback: Vec3Tuple): Vec3Tuple {
  if (!Array.isArray(v) || v.length !== 3) return fallback;
  const x = typeof v[0] === "number" && Number.isFinite(v[0]) ? clamp(v[0], -120, 120) : fallback[0];
  const y = typeof v[1] === "number" && Number.isFinite(v[1]) ? clamp(v[1], 0.2, 80) : fallback[1];
  const z = typeof v[2] === "number" && Number.isFinite(v[2]) ? clamp(v[2], -120, 120) : fallback[2];
  return [r3(x), r3(y), r3(z)];
}

/** Auto-name a newly captured 3D camera bookmark based on its nearest room & viewing height. */
export function autoNameCameraBookmark(
  fp: Floorplan,
  pos: Vec3Tuple,
  target: Vec3Tuple,
  existingCount: number,
  lang: Lang = "zh-Hans",
): { name: string; roomId?: string } {
  const height = pos[1];
  if (height >= 4.2) {
    return {
      name: lang === "en" ? `Whole-Home Birdseye #${existingCount + 1}` : `全屋鸟瞰视角 #${existingCount + 1}`,
      roomId: fp.rooms[0]?.id,
    };
  }
  const hitRoom =
    fp.rooms.find((r) => pointInPolygon({ x: target[0], z: target[2] }, r.polygon)) ??
    fp.rooms.find((r) => pointInPolygon({ x: pos[0], z: pos[2] }, r.polygon)) ??
    fp.rooms[0];

  if (!hitRoom) {
    return { name: lang === "en" ? `Camera View #${existingCount + 1}` : `收藏机位 #${existingCount + 1}` };
  }

  const presetSuffix: Partial<Record<Room["kind"], Record<Lang, string>>> = {
    living: { en: "Main Sofa View", "zh-Hans": "沙发主视角", "zh-Hant": "梳化主視角", ja: "ソファ主視点" },
    dining: { en: "Dining Perspective", "zh-Hans": "餐厅视角", "zh-Hant": "餐廳視角", ja: "ダイニング視点" },
    kitchen: { en: "Kitchen Counter View", "zh-Hans": "厨房操作视角", "zh-Hant": "廚房操作視角", ja: "キッチン視点" },
    bedroom: { en: "Foot-of-Bed View", "zh-Hans": "床尾主视角", "zh-Hant": "床尾主視角", ja: "ベッド主視点" },
    bathroom: { en: "Vanity & Wet-Zone View", "zh-Hans": "卫浴洗漱视角", "zh-Hant": "衛浴洗漱視角", ja: "バスルーム視点" },
    balcony: { en: "Balcony View", "zh-Hans": "阳台采光视角", "zh-Hant": "露台採光視角", ja: "バルコニー視点" },
  };
  const suffix = presetSuffix[hitRoom.kind]?.[lang] ?? (lang === "en" ? "Interior View" : "室内主视角");
  const idxTag = existingCount > 0 ? ` ${existingCount + 1}` : "";
  return {
    name: `${hitRoom.name[lang]}${lang === "en" ? " " : ""}${suffix}${idxTag}`.trim(),
    roomId: hitRoom.id,
  };
}

/** Compute a clean interior camera inside a room looking across its longest axis toward furniture or center. */
function buildRoomInteriorPose(room: Room, placements: Placement[]): { pos: Vec3Tuple; target: Vec3Tuple } {
  const ctr = roomInterior(room.polygon);
  const xs = room.polygon.map((p) => p.x);
  const zs = room.polygon.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const spanX = Math.max(1.2, maxX - minX);
  const spanZ = Math.max(1.2, maxZ - minZ);

  // Pull camera cleanly into one corner inset by 28% so we stay safely inside the room walls
  const camX = spanX >= spanZ ? minX + spanX * 0.22 : ctr.x + spanX * 0.16;
  const camZ = spanX >= spanZ ? ctr.z + spanZ * 0.18 : minZ + spanZ * 0.22;

  const roomItems = placements.filter((p) => p.roomId === room.id);
  const tx = roomItems.length
    ? roomItems.reduce((s, p) => s + p.x, 0) / roomItems.length
    : spanX >= spanZ
      ? maxX - spanX * 0.26
      : ctr.x;
  const tz = roomItems.length
    ? roomItems.reduce((s, p) => s + p.z, 0) / roomItems.length
    : spanX >= spanZ
      ? ctr.z
      : maxZ - spanZ * 0.26;

  return {
    pos: [r3(camX), 1.56, r3(camZ)],
    target: [r3(tx), 1.12, r3(tz)],
  };
}

/**
 * One-click generator for 4 curated whole-home camera presets:
 * 1. Living Room Main View (客厅沙发主视角)
 * 2. Dining-to-Kitchen View (餐厅向厨房视角)
 * 3. Master Bedroom Foot-of-Bed View (主卧床尾视角)
 * 4. Whole-Home 45° Architectural Overview (全屋 45° 鸟瞰主视角)
 */
export function generateRecommendedBookmarks(
  fp: Floorplan,
  placements: Placement[] = [],
  lang: Lang = "zh-Hans",
): CameraBookmark[] {
  const now = Date.now();
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms.find((r) => r.kind === "dining") ?? fp.rooms[1] ?? living;
  const master =
    fp.rooms
      .filter((r) => r.kind === "bedroom")
      .sort((a, b) => b.area - a.area)[0] ??
    fp.rooms[2] ??
    living;

  const out: CameraBookmark[] = [];

  if (living) {
    const pose = buildRoomInteriorPose(living, placements);
    out.push({
      id: "preset-living-main",
      name: lang === "en" ? "Living Room Main View" : "客厅沙发主视角",
      roomId: living.id,
      pos: pose.pos,
      target: pose.target,
      fov: 56,
      createdAt: now,
      isPreset: true,
    });
  }

  if (kitchen) {
    const kCtr = roomInterior(kitchen.polygon);
    const lCtr = living ? roomInterior(living.polygon) : kCtr;
    const midX = living && kitchen.id !== living.id ? lCtr.x * 0.45 + kCtr.x * 0.55 : kCtr.x - 0.8;
    const midZ = living && kitchen.id !== living.id ? lCtr.z * 0.45 + kCtr.z * 0.55 : kCtr.z + 0.6;
    out.push({
      id: "preset-dining-kitchen",
      name: lang === "en" ? "Dining to Kitchen View" : "餐厅向厨房视角",
      roomId: kitchen.id,
      pos: [r3(midX), 1.56, r3(midZ)],
      target: [r3(kCtr.x), 1.08, r3(kCtr.z)],
      fov: 58,
      createdAt: now + 1,
      isPreset: true,
    });
  }

  if (master) {
    const pose = buildRoomInteriorPose(master, placements);
    out.push({
      id: "preset-master-bedroom",
      name: lang === "en" ? "Master Bedroom View" : "主卧床尾视角",
      roomId: master.id,
      pos: pose.pos,
      target: pose.target,
      fov: 56,
      createdAt: now + 2,
      isPreset: true,
    });
  }

  // 4th preset: 45° Architectural Bird's-Eye Overview
  const cx = (fp.bounds.minX + fp.bounds.maxX) / 2;
  const cz = (fp.bounds.minZ + fp.bounds.maxZ) / 2;
  const span = Math.max(4, fp.bounds.maxX - fp.bounds.minX, fp.bounds.maxZ - fp.bounds.minZ);
  out.push({
    id: "preset-birdseye-45",
    name: lang === "en" ? "Whole-Home 45° Overview" : "全屋 45° 建筑鸟瞰",
    roomId: living?.id,
    pos: [r3(cx + span * 0.72), r3(Math.max(6.2, span * 0.88)), r3(cz + span * 0.82)],
    target: [r3(cx), 0.75, r3(cz)],
    fov: 46,
    createdAt: now + 3,
    isPreset: true,
  });

  return out;
}

/**
 * Generate default 4-station indoor walkthrough path (Entry -> Living -> Kitchen -> Master Bedroom)
 * for keyframe trajectory preview & WebM video recording.
 */
export function generateDefaultTourKeyframes(
  fp: Floorplan,
  placements: Placement[] = [],
  lang: Lang = "zh-Hans",
): CameraBookmark[] {
  const now = Date.now();
  const living = fp.rooms.find((r) => r.kind === "living") ?? fp.rooms[0];
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen") ?? fp.rooms[1] ?? living;
  const master =
    fp.rooms
      .filter((r) => r.kind === "bedroom")
      .sort((a, b) => b.area - a.area)[0] ??
    fp.rooms[fp.rooms.length - 1] ??
    living;

  const frames: CameraBookmark[] = [];
  if (living) {
    const lCtr = roomInterior(living.polygon);
    const entryDoor = fp.doors[0];
    frames.push({
      id: "tour-kf-entry",
      name: lang === "en" ? "1. Entryway Arrival" : "1. 玄关入户",
      roomId: living.id,
      pos: entryDoor ? [r3(entryDoor.x), 1.58, r3(entryDoor.z)] : [r3(fp.bounds.minX + 0.8), 1.58, r3(lCtr.z)],
      target: [r3(lCtr.x), 1.15, r3(lCtr.z)],
      fov: 60,
      createdAt: now,
      isPreset: true,
    });
    const lp = buildRoomInteriorPose(living, placements);
    frames.push({
      id: "tour-kf-living",
      name: lang === "en" ? "2. Living & Dining" : "2. 客餐厅主景",
      roomId: living.id,
      pos: lp.pos,
      target: lp.target,
      fov: 58,
      createdAt: now + 1,
      isPreset: true,
    });
  }
  if (kitchen) {
    const kp = buildRoomInteriorPose(kitchen, placements);
    frames.push({
      id: "tour-kf-kitchen",
      name: lang === "en" ? "3. Kitchen Space" : "3. 厨房空间",
      roomId: kitchen.id,
      pos: kp.pos,
      target: kp.target,
      fov: 58,
      createdAt: now + 2,
      isPreset: true,
    });
  }
  if (master) {
    const mp = buildRoomInteriorPose(master, placements);
    frames.push({
      id: "tour-kf-master",
      name: lang === "en" ? "4. Master Bedroom" : "4. 主卧空间",
      roomId: master.id,
      pos: mp.pos,
      target: mp.target,
      fov: 56,
      createdAt: now + 3,
      isPreset: true,
    });
  }
  return frames;
}

function smoothStep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Sample a smooth Centripetal Catmull-Rom trajectory across an ordered list of camera bookmarks
 * for any normalized progress `t ∈ [0, 1]`. Guaranteed continuous and exact at `t=0` and `t=1`.
 */
export function sampleKeyframeTrajectory(
  bookmarks: CameraBookmark[],
  progress01: number,
  opts: { secPerSegment?: number } = {},
): SampledTrajectoryPose | null {
  if (!bookmarks.length) return null;
  const secPerSeg = Math.max(1, Math.min(8, opts.secPerSegment ?? 3));
  const segCount = Math.max(1, bookmarks.length - 1);
  const totalDurationSec = bookmarks.length === 1 ? secPerSeg : segCount * secPerSeg;
  const p = clamp(progress01, 0, 1);

  if (bookmarks.length === 1) {
    const b = bookmarks[0];
    return {
      progress: p,
      segmentIndex: 0,
      timeSec: r3(p * totalDurationSec),
      totalDurationSec,
      pos: [...b.pos],
      target: [...b.target],
      fov: b.fov ?? 56,
      fromBookmarkId: b.id,
      toBookmarkId: b.id,
      activeLabel: b.name,
    };
  }

  const scaled = p * segCount;
  const segIdx = Math.min(segCount - 1, Math.floor(scaled));
  const rawLocalT = scaled - segIdx;
  const localT = smoothStep(rawLocalT);

  const b0 = bookmarks[Math.max(0, segIdx - 1)];
  const b1 = bookmarks[segIdx];
  const b2 = bookmarks[segIdx + 1];
  const b3 = bookmarks[Math.min(bookmarks.length - 1, segIdx + 2)];

  const toVec = (t: Vec3Tuple) => ({ x: t[0], y: t[1], z: t[2] });
  const posV = evalCentripetalCatmullRom(toVec(b0.pos), toVec(b1.pos), toVec(b2.pos), toVec(b3.pos), localT);
  const tgtV = evalCentripetalCatmullRom(toVec(b0.target), toVec(b1.target), toVec(b2.target), toVec(b3.target), localT);

  const fov1 = b1.fov ?? 56;
  const fov2 = b2.fov ?? 56;
  const fov = r3(fov1 + (fov2 - fov1) * localT);

  return {
    progress: Math.round(p * 10000) / 10000,
    segmentIndex: segIdx,
    timeSec: Math.round(p * totalDurationSec * 100) / 100,
    totalDurationSec,
    pos: [r3(posV.x), r3(posV.y), r3(posV.z)],
    target: [r3(tgtV.x), r3(tgtV.y), r3(tgtV.z)],
    fov,
    fromBookmarkId: b1.id,
    toBookmarkId: b2.id,
    activeLabel: rawLocalT < 0.5 ? b1.name : b2.name,
  };
}

/** Validate & sanitize `design.cameraBookmarks` for PATCH persistence. */
export function mergeCameraBookmarks(
  prev: CameraBookmark[] | undefined,
  raw: unknown,
): CameraBookmark[] {
  if (!Array.isArray(raw)) return prev ? structuredClone(prev) : [];
  const out: CameraBookmark[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(raw.length, 16); i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const rawId = typeof r.id === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(r.id) ? r.id : `cam-${i + 1}`;
    let id = rawId;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 48) : `Camera #${i + 1}`;
    const pos = clampTuple3(r.pos, [0, 1.55, 2]);
    const target = clampTuple3(r.target, [0, 1.1, 0]);
    const fov = typeof r.fov === "number" && Number.isFinite(r.fov) ? Math.round(clamp(r.fov, 30, 95)) : 56;
    const roomId = typeof r.roomId === "string" && r.roomId.trim() ? r.roomId.trim().slice(0, 40) : undefined;
    const createdAt = typeof r.createdAt === "number" && Number.isFinite(r.createdAt) ? r.createdAt : Date.now();
    out.push({
      id,
      name,
      ...(roomId ? { roomId } : {}),
      pos,
      target,
      fov,
      createdAt,
      ...(typeof r.isPreset === "boolean" ? { isPreset: r.isPreset } : {}),
    });
  }
  return out;
}
