// Whole-home furniture & custom-cabinet MEP conflict detector (deterministic, pure math).
// Detects every wall switch, socket, data outlet, DB/NET box, or plumbing valve physically covered
// or blocked by placed furniture (respecting customSize via getEffectivePlacementSize) or 3D custom cabinets.
import { CABINET_KIND_LABEL } from "../cabinet/presets";
import type { CabinetSettings, CabinetSpec } from "../cabinet/types";
import { findItem } from "../catalog";
import type { ElecPoint } from "../electric/fixtures";
import { DEVICE_LABEL, tr } from "../electric/labels";
import type { ElectricalPlan } from "../electric/plan";
import { wallAt, wallIndex, type Wall } from "../electric/walls";
import { getEffectivePlacementSize } from "../furnitureSizing";
import type { PlumbFixture } from "../plumbing/fixtures";
import { PLUMB_KIND_LABEL } from "../plumbing/labels";
import type { PlumbingPlan } from "../plumbing/plan";
import type { CatalogItem, Floorplan, I18n, Placement, Pt } from "../types";

export type MepFurnitureConflict = {
  id: string;
  roomId: string;
  roomName: I18n;
  pointId: string;
  pointKind: "electric" | "plumbing";
  device: string;
  pointLabel: I18n;
  blockerId: string;
  blockerKind: "furniture" | "cabinet";
  blockerName: I18n;
  x: number;
  y: number;
  z: number;
  wallIndex?: number;
  s?: number;
  suggestion: I18n;
  cutoutNote?: I18n;
};

type OrientedBox = {
  id: string;
  kind: "furniture" | "cabinet";
  roomId?: string;
  name: I18n;
  cx: number;
  cz: number;
  w: number;
  d: number;
  rotDeg: number;
  y0: number;
  y1: number;
  openUnderneath: boolean;
  backPanelCutoutCapable: boolean;
  category?: string;
  cabinetKind?: CabinetSpec["kind"];
};

const WALL_PROXIMITY_MAX_M = 0.28; // wall interior is 0.06 m from centerline; <= 0.28 m means <= 22 cm clearance
const ALONG_PAD_M = 0.04;
const VERTICAL_PAD_M = 0.03;

const IGNORED_FURNITURE_SHAPES = new Set(["rug", "lamp", "chair", "stool", "plant"]);
const IGNORED_FURNITURE_CATEGORIES = new Set(["rug", "lighting", "chair", "dining_chair", "stool", "plant", "decor"]);
const CUTOUT_FURNITURE_SHAPES = new Set(["wardrobe", "cabinet", "shelf"]);
const CUTOUT_FURNITURE_CATEGORIES = new Set(["wardrobe", "tv_cabinet", "sideboard", "bookcase", "storage", "cabinet"]);

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function boxCorners(b: OrientedBox): Pt[] {
  const rad = (b.rotDeg * Math.PI) / 180;
  const rx = Math.cos(rad) * (b.w / 2);
  const rz = -Math.sin(rad) * (b.w / 2);
  const fx = Math.sin(rad) * (b.d / 2);
  const fz = Math.cos(rad) * (b.d / 2);
  return [
    { x: b.cx - rx - fx, z: b.cz - rz - fz },
    { x: b.cx + rx - fx, z: b.cz + rz - fz },
    { x: b.cx + rx + fx, z: b.cz + rz + fz },
    { x: b.cx - rx + fx, z: b.cz - rz + fz },
  ];
}

function projectBoxOntoWall(b: OrientedBox, wall: Wall): { minS: number; maxS: number; minN: number; maxN: number } {
  let minS = Infinity;
  let maxS = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const c of boxCorners(b)) {
    const dx = c.x - wall.a.x;
    const dz = c.z - wall.a.z;
    const s = dx * wall.u.x + dz * wall.u.z;
    const n = dx * wall.n.x + dz * wall.n.z;
    if (s < minS) minS = s;
    if (s > maxS) maxS = s;
    if (n < minN) minN = n;
    if (n > maxN) maxN = n;
  }
  return { minS, maxS, minN, maxN };
}

/** Skip expected fixture-to-appliance pairings (e.g. a toilet sitting on its own toilet valve). */
function isExpectedServicePairing(pointKind: "electric" | "plumbing", device: string, box: OrientedBox): boolean {
  if (box.kind !== "furniture") return false;
  if (box.category === "toilet" && pointKind === "plumbing" && device === "toilet") return true;
  if (box.category === "bath_vanity" && ((pointKind === "plumbing" && device === "basin") || (pointKind === "electric" && device === "mirror"))) return true;
  if (box.category === "shower_enclosure" && pointKind === "plumbing" && device === "shower") return true;
  if (box.category === "kitchen_counter") {
    if (pointKind === "plumbing" && ["sink", "dishwasher", "purifier", "disposer"].includes(device)) return true;
    if (pointKind === "electric" && ["hob", "oven", "hood", "counter", "dishwasher", "purifier", "disposer"].includes(device)) return true;
  }
  if (pointKind === "electric" && device === "pet_litter_socket" && box.category === "pet_litter_auto") return true;
  if (pointKind === "electric" && device === "pet_feed_socket" && (box.category === "pet_water_auto" || box.category === "pet_feeder_auto")) return true;
  return false;
}

function buildSuggestions(
  pointLabel: I18n,
  blocker: OrientedBox,
  h: number,
  s: number,
  minS: number,
  maxS: number,
  wallLen: number,
): { suggestion: I18n; cutoutNote?: I18n } {
  const heightMm = Math.max(50, Math.round(h * 1000 / 10) * 10);
  const leftTarget = minS - 0.16;
  const rightTarget = maxS + 0.16;
  const candidates: number[] = [];
  if (leftTarget >= 0.15) candidates.push(Math.abs(s - leftTarget));
  if (rightTarget <= wallLen - 0.15) candidates.push(Math.abs(rightTarget - s));
  const rawShiftM = candidates.length ? Math.min(...candidates) : Math.min(Math.abs(s - leftTarget), Math.abs(rightTarget - s));
  const shiftMm = Math.max(150, Math.round((rawShiftM * 1000) / 50) * 50);

  if (blocker.backPanelCutoutCapable) {
    const cutoutNote =
      blocker.kind === "cabinet"
        ? tr(
            `Reserve a 100×100 mm back-panel cutout at H=${heightMm} mm on ${blocker.name.en}`,
            `建议在定制柜背板距地 ${heightMm}mm 预留 100×100mm 开孔`,
            `建議喺訂製櫃背板離地 ${heightMm}mm 預留 100×100mm 開孔`,
            `${blocker.name.ja}の背板（床から${heightMm}mm）に100×100mmの開口を設計してください`,
          )
        : tr(
            `Reserve a 100×100 mm back-panel access cutout at H=${heightMm} mm or relocate outlet`,
            `建议在柜体背板距地 ${heightMm}mm 预留 100×100mm 开孔或改位`,
            `建議喺櫃體背板離地 ${heightMm}mm 預留 100×100mm 開孔或移位`,
            `キャビネット背板（床から${heightMm}mm）に100×100mmの開口を設けるか移設してください`,
          );
    const suggestion = tr(
      `Shift ${pointLabel.en} by ${shiftMm} mm clear of ${blocker.name.en}, or cut a 100×100 mm back-panel opening at H=${heightMm} mm.`,
      `建议${pointLabel["zh-Hans"]}平移 ${shiftMm}mm 避开${blocker.name["zh-Hans"]}，或在背板距地 ${heightMm}mm 预留 100×100mm 开孔。`,
      `建議${pointLabel["zh-Hant"]}平移 ${shiftMm}mm 避開${blocker.name["zh-Hant"]}，或喺背板離地 ${heightMm}mm 預留 100×100mm 開孔。`,
      `${pointLabel.ja}を${blocker.name.ja}から${shiftMm}mm移設するか、背板（高さ${heightMm}mm）に100×100mmの開口を設けてください。`,
    );
    return { suggestion, cutoutNote };
  }

  const raiseMm = Math.max(heightMm + 150, Math.round(((blocker.y1 + 0.15) * 1000) / 50) * 50);
  const suggestion = tr(
    `Shift ${pointLabel.en} by ${shiftMm} mm beside ${blocker.name.en} (or raise to H=${raiseMm} mm above it).`,
    `建议${pointLabel["zh-Hans"]}平移 ${shiftMm}mm 避开${blocker.name["zh-Hans"]}（或抬高至距地 ${raiseMm}mm 以上）。`,
    `建議${pointLabel["zh-Hant"]}平移 ${shiftMm}mm 避開${blocker.name["zh-Hant"]}（或抬高至離地 ${raiseMm}mm 以上）。`,
    `${pointLabel.ja}を${blocker.name.ja}の横へ${shiftMm}mm移設するか、高さ${raiseMm}mm以上に上げてください。`,
  );
  return { suggestion };
}

/**
 * Pure deterministic detector for wall MEP terminals (switches, sockets, data outlets, DB/NET boxes,
 * plumbing valves) blocked by placed furniture (respecting customSize) or custom 3D cabinets.
 */
export function detectMepFurnitureConflicts(
  fp: Floorplan,
  placements: Placement[],
  cabinets: CabinetSettings | CabinetSpec[] | null | undefined,
  elecPlan: ElectricalPlan | null | undefined,
  plumbPlan?: PlumbingPlan | null | undefined,
  lookup: (id: string) => CatalogItem | undefined = findItem,
): MepFurnitureConflict[] {
  if (!elecPlan && !plumbPlan) return [];
  const wIdx = wallIndex(fp);
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const boxes: OrientedBox[] = [];

  for (const p of placements ?? []) {
    const it = lookup(p.itemId);
    if (!it) continue;
    if (IGNORED_FURNITURE_SHAPES.has(it.shape) || IGNORED_FURNITURE_CATEGORIES.has(it.category)) continue;
    const eff = getEffectivePlacementSize(p, it);
    boxes.push({
      id: p.uid,
      kind: "furniture",
      roomId: p.roomId,
      name: it.name,
      cx: p.x,
      cz: p.z,
      w: eff.w,
      d: eff.d,
      rotDeg: p.rot,
      y0: 0,
      y1: eff.h,
      openUnderneath: it.shape === "desk" || it.shape === "table",
      backPanelCutoutCapable: CUTOUT_FURNITURE_SHAPES.has(it.shape) || CUTOUT_FURNITURE_CATEGORIES.has(it.category),
      category: it.category,
    });
  }

  const cabItems: CabinetSpec[] = Array.isArray(cabinets) ? cabinets : (cabinets?.items ?? []);
  for (const cab of cabItems) {
    if (!cab.worldPos) continue;
    const elev = cab.worldPos.elevationM ?? 0;
    const hM = cab.heightMm / 1000;
    const label = CABINET_KIND_LABEL[cab.kind] ?? tr("Custom cabinet", "定制柜", "訂製櫃", "造作収納");
    const name: I18n = cab.name
      ? tr(cab.name, cab.name, cab.name, cab.name)
      : label;
    boxes.push({
      id: cab.id,
      kind: "cabinet",
      roomId: cab.roomId,
      name,
      cx: cab.worldPos.x,
      cz: cab.worldPos.z,
      w: cab.widthMm / 1000,
      d: cab.depthMm / 1000,
      rotDeg: cab.worldPos.rot,
      y0: elev,
      y1: elev + hM,
      openUnderneath: false,
      backPanelCutoutCapable: true,
      cabinetKind: cab.kind,
    });
  }

  if (!boxes.length) return [];

  const conflicts: MepFurnitureConflict[] = [];
  const seen = new Set<string>();

  const checkWallPoint = (
    pointKind: "electric" | "plumbing",
    pointId: string,
    device: string,
    pointLabel: I18n,
    roomId: string,
    wallIdx: number | undefined,
    sVal: number | undefined,
    at: Pt,
    h: number,
  ) => {
    const roomWalls = wIdx.byRoom.get(roomId) ?? [];
    const wall =
      (wallIdx !== undefined ? wallAt(wIdx, roomId, wallIdx) : undefined) ??
      [...roomWalls].sort((a, b) => {
        const da = Math.hypot(at.x - (a.a.x + a.u.x * Math.max(0, Math.min(a.len, (at.x - a.a.x) * a.u.x + (at.z - a.a.z) * a.u.z))), at.z - (a.a.z + a.u.z * Math.max(0, Math.min(a.len, (at.x - a.a.x) * a.u.x + (at.z - a.a.z) * a.u.z))));
        const db = Math.hypot(at.x - (b.a.x + b.u.x * Math.max(0, Math.min(b.len, (at.x - b.a.x) * b.u.x + (at.z - b.a.z) * b.u.z))), at.z - (b.a.z + b.u.z * Math.max(0, Math.min(b.len, (at.x - b.a.x) * b.u.x + (at.z - b.a.z) * b.u.z))));
        return da - db;
      })[0];
    if (!wall) return;
    const s = sVal ?? ((at.x - wall.a.x) * wall.u.x + (at.z - wall.a.z) * wall.u.z);
    const roomName = roomById.get(roomId)?.name ?? tr(roomId, roomId, roomId, roomId);

    for (const box of boxes) {
      if (box.roomId && box.roomId !== roomId) continue;
      if (isExpectedServicePairing(pointKind, device, box)) continue;

      const proj = projectBoxOntoWall(box, wall);
      if (proj.minN > WALL_PROXIMITY_MAX_M || proj.maxN < -0.05) continue;
      if (s < proj.minS - ALONG_PAD_M || s > proj.maxS + ALONG_PAD_M) continue;

      const vertBlocked = box.openUnderneath
        ? h >= box.y1 - 0.14 && h <= box.y1 + VERTICAL_PAD_M
        : h >= box.y0 - VERTICAL_PAD_M && h <= box.y1 + VERTICAL_PAD_M;
      if (!vertBlocked) continue;

      const dedupeKey = `${pointKind}:${pointId}:${box.id}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const { suggestion, cutoutNote } = buildSuggestions(pointLabel, box, h, s, proj.minS, proj.maxS, wall.len);
      conflicts.push({
        id: `mep-conflict-${pointKind}-${pointId}-${box.id}`,
        roomId,
        roomName,
        pointId,
        pointKind,
        device,
        pointLabel,
        blockerId: box.id,
        blockerKind: box.kind,
        blockerName: box.name,
        x: r3(at.x),
        y: r3(h),
        z: r3(at.z),
        wallIndex: wall.index,
        s: r3(s),
        suggestion,
        ...(cutoutNote ? { cutoutNote } : {}),
      });
    }
  };

  if (elecPlan) {
    const wallPoints: ElecPoint[] = [
      ...(elecPlan.panel && elecPlan.panel.mount === "wall" ? [elecPlan.panel] : []),
      ...(elecPlan.networkBox && elecPlan.networkBox.mount === "wall" ? [elecPlan.networkBox] : []),
      ...elecPlan.points.filter((pt) => pt.mount === "wall" && pt.device !== "ac_outdoor"),
    ];
    for (const pt of wallPoints) {
      const label = DEVICE_LABEL[pt.device] ?? tr(pt.device, pt.device, pt.device, pt.device);
      checkWallPoint("electric", pt.id, pt.device, label, pt.roomId, pt.wall, pt.s, pt.at, pt.h);
    }
  }

  if (plumbPlan) {
    const wallFixtures: PlumbFixture[] = plumbPlan.fixtures.filter((f) => f.mount === "wall");
    for (const f of wallFixtures) {
      const label = PLUMB_KIND_LABEL[f.kind] ?? tr(f.kind, f.kind, f.kind, f.kind);
      checkWallPoint("plumbing", f.id, f.kind, label, f.roomId, f.wall, f.s, f.at, f.h);
    }
  }

  return conflicts;
}
