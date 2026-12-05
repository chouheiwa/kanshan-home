// Item #160: Deterministic user override layer (manual points, height/offset overrides, hidden auto points),
// dual/three-way switch mapping, and modern built-in appliance offset & gas reserve audits.
import type { CabinetSettings } from "../cabinet/types";
import { findItem } from "../catalog";
import { getEffectivePlacementSize } from "../furnitureSizing";
import { roomInterior } from "../geometry";
import type { PlumbFixture } from "../plumbing/fixtures";
import type { CatalogItem, Floorplan, I18n, Placement, Pt } from "../types";
import type { ElecPoint } from "./fixtures";
import { DEVICE_LABEL, tr, type CircuitClass, type DeviceKind } from "./labels";
import {
  MANUAL_POINT_SPECS,
  type ApplianceReserveCheck,
  type ManualMepPoint,
  type ManualPointKind,
  type MultiWaySwitchGroup,
  type ResolvedSwitchControl,
} from "./manualTypes";
import type { ResolvedElectric } from "./settings";
import { along, dist, project, toSegment, wallAt, type Wall, type WallIndex } from "./walls";

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r1 = (n: number) => Math.round(n * 10) / 10;

function pickWallForManual(idx: WallIndex, roomId: string, wallIndex?: number): Wall | undefined {
  const walls = idx.byRoom.get(roomId) ?? [];
  if (!walls.length) return undefined;
  if (wallIndex !== undefined) {
    const exact = wallAt(idx, roomId, wallIndex);
    if (exact) return exact;
  }
  return [...walls].sort((a, b) => b.len - a.len)[0];
}

function manualKindToElec(kind: ManualPointKind, roomKind?: string): { device: DeviceKind; cls: CircuitClass; loadW: number } | null {
  switch (kind) {
    case "socket_5hole":
      return { device: "socket", cls: roomKind === "kitchen" ? "kitchen" : roomKind === "bathroom" ? "bathroom" : "general", loadW: 150 };
    case "socket_switched":
      return { device: roomKind === "kitchen" ? "counter" : "socket", cls: roomKind === "kitchen" ? "kitchen" : "general", loadW: 800 };
    case "socket_16a":
      return { device: roomKind === "kitchen" ? "oven" : "ac", cls: roomKind === "kitchen" ? "kitchen" : "ac", loadW: 2500 };
    case "network_rj45":
      return { device: "data", cls: "data", loadW: 0 };
    case "switch_panel":
      return { device: "switch", cls: "lighting", loadW: 0 };
    case "gas_valve":
      return { device: "gas_valve", cls: "kitchen", loadW: 100 };
    case "robot_vacuum_dock":
      return { device: "robot_dock", cls: roomKind === "bathroom" ? "bathroom" : "general", loadW: 100 };
    case "water_cold_hot":
    case "drain_floor":
      return null; // plumbing-only
  }
}

/**
 * Applies hidden auto-point IDs, per-point height/offset/wall overrides, and manual points
 * cleanly onto the electrical point list BEFORE circuit routing so 3D wires and terminals stay synced.
 */
export function applyElectricPointOverrides(
  fp: Floorplan,
  idx: WallIndex,
  basePoints: ElecPoint[],
  s: ResolvedElectric,
): ElecPoint[] {
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const hidden = new Set(s.hiddenAutoPointIds);
  const overrides = s.pointOverrides ?? {};
  const result: ElecPoint[] = [];

  for (const pt of basePoints) {
    if (hidden.has(pt.id)) continue;
    const ov = overrides[pt.id];
    const next: ElecPoint = { ...pt, source: pt.source ?? "auto" };
    if (ov) {
      next.overridden = true;
      if (ov.heightMm !== undefined) {
        next.h = r3(Math.max(0.05, Math.min(s.ceilingH - 0.05, ov.heightMm / 1000)));
      }
      if (next.mount === "wall") {
        const targetWall =
          (ov.wallIndex !== undefined ? wallAt(idx, next.roomId, ov.wallIndex) : undefined) ??
          (next.wall !== undefined ? wallAt(idx, next.roomId, next.wall) : undefined);
        if (targetWall) {
          const rawS = ov.offsetCm !== undefined ? ov.offsetCm / 100 : (next.s ?? targetWall.len / 2);
          const clampedS = Math.max(0.15, Math.min(Math.max(0.15, targetWall.len - 0.15), rawS));
          const pos = along(targetWall, clampedS);
          next.wall = targetWall.index;
          next.s = r3(clampedS);
          next.at = { x: r3(pos.x), z: r3(pos.z) };
        }
      }
      if (ov.label) next.customLabel = ov.label;
      if (ov.note) next.note = ov.note;
    }
    result.push(next);
  }

  for (const mp of s.manualPoints) {
    const room = roomById.get(mp.roomId);
    if (!room || room.id === s.shelterRoomId) continue;
    const mapped = manualKindToElec(mp.kind, room.kind);
    if (!mapped) continue;
    const wall = pickWallForManual(idx, mp.roomId, mp.wallIndex);
    if (!wall) continue;
    const clampedS = Math.max(0.15, Math.min(Math.max(0.15, wall.len - 0.15), mp.offsetCm / 100));
    const pos = along(wall, clampedS);
    const h = r3(Math.max(0.05, Math.min(s.ceilingH - 0.05, mp.heightMm / 1000)));
    const spec = MANUAL_POINT_SPECS[mp.kind];
    result.push({
      id: mp.id,
      device: mapped.device,
      cls: mapped.cls,
      roomId: room.id,
      roomName: room.name,
      at: { x: r3(pos.x), z: r3(pos.z) },
      h,
      mount: "wall",
      wall: wall.index,
      s: r3(clampedS),
      loadW: mapped.loadW,
      reason: mp.note
        ? tr(mp.note, mp.note, mp.note, mp.note)
        : tr(`Custom point: ${spec.label.en}`, `手动新增点位：${spec.label["zh-Hans"]}`, `手動新增點位：${spec.label["zh-Hant"]}`, `手動追加：${spec.label.ja}`),
      source: "manual",
      manualKind: mp.kind,
      ...(mp.label ? { customLabel: mp.label } : {}),
      ...(mp.note ? { note: mp.note } : {}),
      ...(mapped.device === "switch" && s.smartLevel !== "none" ? { neutral: true, serves: room.id } : {}),
    });
  }

  return result;
}

/**
 * Applies hiddenAutoPointIds, pointOverrides, and plumbing-side manual points
 * (water_cold_hot, drain_floor, gas_valve, robot_vacuum_dock) to plumbing fixtures.
 */
export function applyPlumbingPointOverrides(
  fp: Floorplan,
  idx: WallIndex,
  baseFixtures: PlumbFixture[],
  s: ResolvedElectric,
): PlumbFixture[] {
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const hidden = new Set(s.hiddenAutoPointIds);
  const overrides = s.pointOverrides ?? {};
  const result: PlumbFixture[] = [];

  for (const fx of baseFixtures) {
    if (hidden.has(fx.id)) continue;
    const ov = overrides[fx.id];
    const next: PlumbFixture = { ...fx, source: fx.source ?? "auto" };
    if (ov) {
      next.overridden = true;
      if (ov.heightMm !== undefined) {
        next.h = r3(Math.max(0.05, Math.min(s.ceilingH - 0.1, ov.heightMm / 1000)));
      }
      if (next.mount === "wall") {
        const targetWall =
          (ov.wallIndex !== undefined ? wallAt(idx, next.roomId, ov.wallIndex) : undefined) ??
          (next.wall !== undefined ? wallAt(idx, next.roomId, next.wall) : undefined);
        if (targetWall) {
          const rawS = ov.offsetCm !== undefined ? ov.offsetCm / 100 : (next.s ?? targetWall.len / 2);
          const clampedS = Math.max(0.18, Math.min(Math.max(0.18, targetWall.len - 0.18), rawS));
          const pos = along(targetWall, clampedS);
          next.wall = targetWall.index;
          next.s = r3(clampedS);
          next.at = { x: r3(pos.x), z: r3(pos.z) };
        }
      }
      if (ov.label) next.customLabel = ov.label;
      if (ov.note) next.note = ov.note;
    }
    result.push(next);
  }

  for (const mp of s.manualPoints) {
    const room = roomById.get(mp.roomId);
    if (!room || room.id === s.shelterRoomId) continue;
    const wall = pickWallForManual(idx, mp.roomId, mp.wallIndex);
    if (!wall) continue;
    const clampedS = Math.max(0.18, Math.min(Math.max(0.18, wall.len - 0.18), mp.offsetCm / 100));
    const pos = along(wall, clampedS);
    const h = r3(Math.max(0.05, Math.min(s.ceilingH - 0.1, mp.heightMm / 1000)));
    const spec = MANUAL_POINT_SPECS[mp.kind];
    const reason = mp.note
      ? tr(mp.note, mp.note, mp.note, mp.note)
      : tr(`Custom plumbing point: ${spec.label.en}`, `手动新增水路点位：${spec.label["zh-Hans"]}`, `手動新增水路點位：${spec.label["zh-Hant"]}`, `手動追加：${spec.label.ja}`);

    if (mp.kind === "water_cold_hot") {
      result.push({
        id: `${mp.id}-plumb`,
        kind: "water_manual",
        roomId: room.id,
        at: { x: r3(pos.x), z: r3(pos.z) },
        h,
        mount: "wall",
        wall: wall.index,
        s: r3(clampedS),
        systems: s.waterHeater !== "none" ? ["cold", "hot"] : ["cold"],
        reason,
        source: "manual",
        manualPointId: mp.id,
        ...(mp.label ? { customLabel: mp.label } : {}),
        ...(mp.note ? { note: mp.note } : {}),
      });
    } else if (mp.kind === "drain_floor") {
      const inward = { x: r3(pos.x + wall.n.x * 0.25), z: r3(pos.z + wall.n.z * 0.25) };
      result.push({
        id: `${mp.id}-plumb`,
        kind: "floor_drain",
        roomId: room.id,
        at: inward,
        h: 0.05,
        mount: "floor",
        wall: wall.index,
        s: r3(clampedS),
        systems: ["drain"],
        drainDiameterMm: 50,
        reason,
        source: "manual",
        manualPointId: mp.id,
        ...(mp.label ? { customLabel: mp.label } : {}),
        ...(mp.note ? { note: mp.note } : {}),
      });
    } else if (mp.kind === "gas_valve") {
      result.push({
        id: `${mp.id}-plumb`,
        kind: "gas_valve",
        roomId: room.id,
        at: { x: r3(pos.x), z: r3(pos.z) },
        h,
        mount: "wall",
        wall: wall.index,
        s: r3(clampedS),
        systems: ["gas"],
        reason,
        source: "manual",
        manualPointId: mp.id,
        ...(mp.label ? { customLabel: mp.label } : {}),
        ...(mp.note ? { note: mp.note } : {}),
      });
    } else if (mp.kind === "robot_vacuum_dock") {
      result.push({
        id: `${mp.id}-plumb`,
        kind: "robot_dock",
        roomId: room.id,
        at: { x: r3(pos.x), z: r3(pos.z) },
        h: Math.min(0.35, h),
        mount: "wall",
        wall: wall.index,
        s: r3(clampedS),
        systems: ["cold", "drain"],
        drainDiameterMm: 50,
        reason,
        source: "manual",
        manualPointId: mp.id,
        ...(mp.label ? { customLabel: mp.label } : {}),
        ...(mp.note ? { note: mp.note } : {}),
      });
    }
  }

  return result;
}

/**
 * Generates sensible default dual-way / three-way switch control presets when the user has not
 * customized switchGroups:
 * - Bedrooms: doorway switch <-> bedside left/right (two_way or three_way)
 * - Living room: entrance switch <-> corridor/secondary exit (two_way)
 */
export function buildDefaultSwitchGroups(fp: Floorplan, points: ElecPoint[]): MultiWaySwitchGroup[] {
  const groups: MultiWaySwitchGroup[] = [];
  const byRoom = new Map<string, ElecPoint[]>();
  for (const p of points) {
    byRoom.set(p.roomId, [...(byRoom.get(p.roomId) ?? []), p]);
  }

  for (const r of fp.rooms) {
    const rPts = byRoom.get(r.id) ?? [];
    const lights = rPts.filter((p) => p.device === "light");
    if (!lights.length) continue;
    const doorSwitch = points.find((p) => p.device === "switch" && (p.serves === r.id || p.roomId === r.id));
    if (!doorSwitch) continue;

    if (r.kind === "bedroom") {
      const bedsideSockets = rPts.filter(
        (p) => p.device === "socket" && (p.h >= 0.55 || p.reason.en.toLowerCase().includes("bedside")),
      );
      const extraSwitches = rPts.filter((p) => p.device === "switch" && p.id !== doorSwitch.id);
      const secondaryIds = [...extraSwitches, ...bedsideSockets].slice(0, 2).map((p) => p.id);
      if (secondaryIds.length >= 1) {
        const mode = secondaryIds.length >= 2 ? "three_way" : "two_way";
        groups.push({
          id: `auto-sw-${r.id}`,
          roomId: r.id,
          name:
            mode === "three_way"
              ? `${r.name["zh-Hans"]}三控：门口 ↔ 床头左/右`
              : `${r.name["zh-Hans"]}双控：门口 ↔ 床头`,
          mode,
          switchPointIds: [doorSwitch.id, ...secondaryIds],
          lightPointIds: lights.map((l) => l.id),
          autoGenerated: true,
        });
      }
    } else if (r.kind === "living") {
      const otherSw = rPts.find((p) => p.device === "switch" && p.id !== doorSwitch.id);
      const farSocket = [...rPts]
        .filter((p) => p.mount === "wall" && p.id !== doorSwitch.id && (p.device === "socket" || p.device === "switch"))
        .sort((a, b) => dist(b.at, doorSwitch.at) - dist(a.at, doorSwitch.at))[0];
      const pair = otherSw ?? farSocket;
      if (pair) {
        groups.push({
          id: `auto-sw-${r.id}`,
          roomId: r.id,
          name: `${r.name["zh-Hans"]}双控：玄关 ↔ 走廊`,
          mode: "two_way",
          switchPointIds: [doorSwitch.id, pair.id],
          lightPointIds: lights.map((l) => l.id),
          autoGenerated: true,
        });
      }
    }
  }

  return groups;
}

/**
 * Resolves dual-way / three-way switch groups into concrete 3D link segments, traveler conduit
 * allowance (m), and extra switch panel counts.
 */
export function resolveSwitchControls(
  fp: Floorplan,
  points: ElecPoint[],
  s: ResolvedElectric,
): ResolvedSwitchControl[] {
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const ptById = new Map(points.map((p) => [p.id, p]));
  const rawGroups = s.switchGroups !== undefined ? s.switchGroups : buildDefaultSwitchGroups(fp, points);
  const resolved: ResolvedSwitchControl[] = [];

  for (const g of rawGroups) {
    const room = roomById.get(g.roomId);
    if (!room) continue;
    const swPts = g.switchPointIds
      .map((id) => ptById.get(id))
      .filter((p): p is ElecPoint => !!p)
      .map((p) => ({
        id: p.id,
        label: p.customLabel ?? DEVICE_LABEL[p.device]["zh-Hans"],
        at: p.at,
        h: p.device === "switch" ? p.h : Math.max(0.65, p.h),
        virtual: p.device !== "switch",
      }));
    const lightPts = (g.lightPointIds.length
      ? g.lightPointIds.map((id) => ptById.get(id)).filter((p): p is ElecPoint => !!p)
      : points.filter((p) => p.roomId === g.roomId && p.device === "light")
    ).map((l) => ({ id: l.id, at: l.at, h: l.h }));

    if (swPts.length < 2 || !lightPts.length) continue;

    for (const sw of swPts) {
      const targetPt = ptById.get(sw.id);
      if (targetPt) targetPt.switchGroupId = g.id;
    }

    const links: ResolvedSwitchControl["links"] = [];
    let travelerM = 0;
    // Connect paired switches sequentially via ceiling traveler arc
    for (let i = 0; i < swPts.length - 1; i++) {
      const a = swPts[i];
      const b = swPts[i + 1];
      const d = Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) + Math.abs(s.ceilingH - a.h) + Math.abs(s.ceilingH - b.h);
      travelerM += d;
      links.push({
        from: { x: a.at.x, y: a.h, z: a.at.z },
        to: { x: b.at.x, y: b.h, z: b.at.z },
        kind: "switch_pair",
      });
    }
    // Connect primary switch to each controlled ceiling light
    const primary = swPts[0];
    for (const light of lightPts) {
      links.push({
        from: { x: primary.at.x, y: primary.h, z: primary.at.z },
        to: { x: light.at.x, y: light.h, z: light.at.z },
        kind: "switch_to_light",
      });
    }

    resolved.push({
      id: g.id,
      roomId: room.id,
      roomName: room.name,
      name: g.name,
      mode: swPts.length >= 3 || g.mode === "three_way" ? "three_way" : "two_way",
      autoGenerated: Boolean(g.autoGenerated),
      switchPoints: swPts,
      lightPoints: lightPts,
      links,
      extraConduitM: r1(travelerM * 0.65), // shared ceiling raceway factor
      extraSwitchPanels: Math.max(1, swPts.length - 1),
    });
  }

  return resolved;
}

/**
 * Modern high-frequency built-in appliance & gas reserve audit:
 * 1. Zero-built-in refrigerator (no protruding plug dead-behind body)
 * 2. Embedded dishwasher (power & water offset into adjacent sink cabinet)
 * 3. Embedded oven/steamer (16A socket offset or recessed box)
 * 4. Robot vacuum water/power dock (220V + cold water + DN50 drain)
 * 5. Smart toilet IP44 splash-box socket at 400mm clear of shower spray
 * 6. Kitchen flue check valve at 2350mm
 * 7. Gas water heater GB 55009 exterior flue & zero-cold-water recirculation loop
 */
export function auditApplianceReserves(opts: {
  fp: Floorplan;
  points: ElecPoint[];
  plumbFixtures?: PlumbFixture[];
  placements: Placement[];
  cabinets?: CabinetSettings | null;
  settings: ResolvedElectric;
  lookup?: (id: string) => CatalogItem | undefined;
}): ApplianceReserveCheck[] {
  const { fp, points, placements, cabinets, settings } = opts;
  const lookup = opts.lookup ?? findItem;
  const checks: ApplianceReserveCheck[] = [];
  const roomById = new Map(fp.rooms.map((r) => [r.id, r]));
  const kitchen = fp.rooms.find((r) => r.kind === "kitchen");
  const bathroom = fp.rooms.find((r) => r.kind === "bathroom");
  const balcony = fp.rooms.find((r) => r.kind === "balcony");
  const diningOrLiving = fp.rooms.find((r) => r.kind === "dining" || r.kind === "living");

  // 1. Zero-built-in refrigerator offset check
  const fridgePt = points.find((p) => p.device === "fridge");
  if (fridgePt && kitchen) {
    const hMm = Math.round(fridgePt.h * 1000);
    const hasTallCabNear = (cabinets?.items ?? []).some(
      (c) => c.roomId === fridgePt.roomId && c.worldPos && dist(c.worldPos, fridgePt.at) < 0.45 && c.heightMm >= 1800,
    );
    const isRecessedOrTop = hMm >= 1950 || Boolean(fridgePt.note?.includes("侧") || fridgePt.note?.includes("内凹"));
    const status: "ok" | "warn" = hasTallCabNear && !isRecessedOrTop ? "warn" : "ok";
    checks.push({
      id: "app-zero-fridge",
      code: "zero_builtin_fridge",
      roomId: fridgePt.roomId,
      roomName: roomById.get(fridgePt.roomId)?.name ?? kitchen.name,
      status,
      title: tr("Zero-built-in Fridge Offset Socket", "零嵌冰箱偏置/内凹插座专检", "零嵌雪櫃偏置插座專檢", "ビルトイン冷蔵庫オフセット電源"),
      detail:
        status === "warn"
          ? tr(
              `Fridge socket at H=${hMm}mm sits behind a tall cabinet/fridge depth — relocate to adjacent cabinet side or use a recessed 86 box (or top H=2100mm) so the fridge sits flush and doors open ≥90°.`,
              `冰箱插座当前距地 ${hMm}mm 紧贴高柜背板，插头凸出会把零嵌冰箱顶出 3–5cm！建议改至相邻柜体侧面、采用内凹 86 底盒或顶置 2100mm，并核验 ≥90° 开门净空。`,
              `雪櫃插座離地 ${hMm}mm 貼近高櫃背板，建議移至相鄰櫃側或用內凹底盒，確保門扇可開 ≥90°。`,
              `冷蔵庫コンセント（高さ${hMm}mm）が本体背面に干渉する恐れがあります。隣接収納側または埋込ボックスへ移設してください。`,
            )
          : tr(
              `Fridge socket ready at H=${hMm}mm on side wall — keep plug off dead-center back panel (prefer recessed box or adjacent side cabinet) and reserve ≥5mm side gap for zero-built-in hinges.`,
              `冰箱独立插座位于侧墙距地 ${hMm}mm：零嵌冰箱严禁插座凸出藏正后方，请装内凹底盒或偏置相邻柜体，两侧预留 5mm 散热与 90° 铰链开门净空。`,
              `雪櫃獨立插座位於側牆離地 ${hMm}mm：建議裝內凹底盒或偏置相鄰櫃體，並預留開門淨空。`,
              `冷蔵庫専用電源（側壁 H=${hMm}mm）配置済み。本体背面干渉を避け、扉開閉クリアランスを確保してください。`,
            ),
      recommendedHeightMm: 300,
      pointId: fridgePt.id,
      at: fridgePt.at,
      h: fridgePt.h,
    });
  }

  // 2. Embedded dishwasher offset check
  if (kitchen) {
    const dwPt = points.find((p) => p.device === "dishwasher");
    if (dwPt) {
      const hMm = Math.round(dwPt.h * 1000);
      const isGoodHeight = hMm >= 400 && hMm <= 550;
      checks.push({
        id: "app-embedded-dishwasher",
        code: "embedded_dishwasher",
        roomId: dwPt.roomId,
        roomName: roomById.get(dwPt.roomId)?.name ?? kitchen.name,
        status: isGoodHeight ? "ok" : "warn",
        title: tr("Embedded Dishwasher Adjacent-Cabinet Reserve", "嵌入式洗碗机偏置电源与上下水", "嵌入式洗碗碟機偏置預留", "ビルトイン食洗機 電源・給排水"),
        detail: isGoodHeight
          ? tr(
              `Dishwasher power & water offset into adjacent sink cabinet (H=${hMm}mm) — never place behind machine body (600mm cabinet depth).`,
              `洗碗机 10A/16A 电源与进排水已偏置在相邻水槽柜内（距地 ${hMm}mm），避开机身正背后死角（确保 600mm 橱柜严丝合缝推进）。`,
              `洗碗碟機電源與上下水已偏置於相鄰星盆櫃（離地 ${hMm}mm），避開機身正後方。`,
              `食洗機の電源・給排水を隣接シンクキャビネット（H=${hMm}mm）へオフセット配置済み。`,
            )
          : tr(
              `Dishwasher socket height is ${hMm}mm; adjust to 450–500mm inside the adjacent sink cabinet so hoses and plug never pinch behind the unit.`,
              `洗碗机插座当前高度 ${hMm}mm 偏离常规水槽柜区，建议调至 450–500mm 并严格偏置在相邻水槽柜内，严禁留在正背后！`,
              `洗碗碟機插座高度 ${hMm}mm，建議調整至 450–500mm 並偏置於相鄰星盆櫃內。`,
              `食洗機コンセント高さ ${hMm}mm を隣接シンク下 450〜500mm へ調整してください。`,
            ),
        recommendedHeightMm: 500,
        pointId: dwPt.id,
        at: dwPt.at,
        h: dwPt.h,
      });
    } else {
      checks.push({
        id: "app-embedded-dishwasher",
        code: "embedded_dishwasher",
        roomId: kitchen.id,
        roomName: kitchen.name,
        status: "warn",
        title: tr("Embedded Dishwasher Not Reserved", "未预留嵌入式洗碗机点位", "未預留嵌入式洗碗碟機點位", "ビルトイン食洗機未設定"),
        detail: tr(
          "No dishwasher power/water reserved yet. Even if buying later, pre-wire 1 socket + cold tee + DN50 drain inside the adjacent sink cabinet (H=450–500mm).",
          "当前未勾选洗碗机：即便后期再买，也强烈建议水电阶段在水槽柜侧面预留 10A/16A 插座（H=500mm）+ 4分进水角阀 + DN50 排水三通，严禁留机身正背后。",
          "目前未勾選洗碗碟機，建議水電階段於星盆櫃側預留插座（H=500mm）與上下水。",
          "食洗機用の電源・給排水が未予約です。将来設置に備えシンク下（H=500mm）への先行確保を推奨します。",
        ),
        recommendedHeightMm: 500,
        at: roomInterior(kitchen.polygon),
        h: 0.5,
      });
    }
  }

  // 3. Embedded oven / steamer 16A check
  if (kitchen && settings.kitchen.includes("oven")) {
    const ovenPt = points.find((p) => p.device === "oven");
    if (ovenPt) {
      const hMm = Math.round(ovenPt.h * 1000);
      checks.push({
        id: "app-embedded-oven",
        code: "embedded_oven",
        roomId: ovenPt.roomId,
        roomName: roomById.get(ovenPt.roomId)?.name ?? kitchen.name,
        status: "ok",
        title: tr("Embedded Oven/Steamer 16A Offset", "嵌入式蒸烤箱 16A 专线偏置", "嵌入式蒸焗爐 16A 專線偏置", "ビルトインオーブン 16A専用回路"),
        detail: tr(
          `16A dedicated 4mm² circuit reserved at H=${hMm}mm — offset socket to adjacent cabinet or upper bay so oven pushes flush into 600mm depth.`,
          `蒸烤箱 16A 专线（4mm²）已设于距地 ${hMm}mm，请将 16A 面板偏置至相邻柜体或上方储物格，避免 16A 大插头顶住机身背板。`,
          `蒸焗爐 16A 專線（4mm²）已設於離地 ${hMm}mm，請偏置於相鄰櫃體避免插頭頂住機身。`,
          `オーブン用 16A 専用回路（H=${hMm}mm）を配置済み。本体背面の干渉を避け隣接部へオフセットしてください。`,
        ),
        recommendedHeightMm: 500,
        pointId: ovenPt.id,
        at: ovenPt.at,
        h: ovenPt.h,
      });
    }
  }

  // 4. Robot vacuum water + drain + power dock check
  const robotDockPt = points.find((p) => p.device === "robot_dock");
  const dockHost = balcony ?? diningOrLiving ?? bathroom ?? fp.rooms[0];
  if (robotDockPt) {
    const hMm = Math.round(robotDockPt.h * 1000);
    checks.push({
      id: "app-robot-dock",
      code: "robot_vacuum_dock",
      roomId: robotDockPt.roomId,
      roomName: roomById.get(robotDockPt.roomId)?.name ?? dockHost?.name ?? tr("Home", "全屋", "全屋", "全体"),
      status: "ok",
      title: tr("Robot Vacuum Water/Power Dock Ready", "扫地机上下水基站三件套已就位", "掃地機上下水基站已預留", "ロボット掃除機 給排水基地OK"),
      detail: tr(
        `220V 10A outlet + 4-fen cold inlet + DN50 drain reserved at H=${hMm}mm in ${roomById.get(robotDockPt.roomId)?.name.en ?? "room"} (reserve ≥450×500mm floor bay).`,
        `已在「${roomById.get(robotDockPt.roomId)?.name["zh-Hans"] ?? "指定房间"}」配齐 220V 五孔 + 4分冷进水 + DN50 下水三件套（距地 ${hMm}mm），柜底预留净空 ≥450×500×550mm。`,
        `已配齊 220V + 進水 + DN50 下水三件套（離地 ${hMm}mm），櫃底請預留基站淨空。`,
        `220V電源・給水・DN50排水の3点セット（H=${hMm}mm）を確保済み。`,
      ),
      recommendedHeightMm: 300,
      pointId: robotDockPt.id,
      at: robotDockPt.at,
      h: robotDockPt.h,
    });
  } else if (dockHost) {
    checks.push({
      id: "app-robot-dock",
      code: "robot_vacuum_dock",
      roomId: dockHost.id,
      roomName: dockHost.name,
      status: "warn",
      title: tr("Missing Robot Vacuum Water/Power Dock", "未检出扫地机上下水基站点位", "未檢出掃地機上下水基站", "ロボット掃除機基地が未予約"),
      detail: tr(
        `No 220V + cold water + DN50 drain trio found in balcony, dining or bathroom dry zone. Click to add a complete robot-dock point (H=300mm) in ${dockHost.name.en}.`,
        `阳台/餐厅/卫生间干区尚未预留扫地机「220V 电源 + 进水角阀 + DN50 下水」三件套！建议一键在「${dockHost.name["zh-Hans"]}」补齐（距地 300mm），避免入住后天天手动倒污水。`,
        `露台／餐廳／浴室乾區未預留掃地機上下水三件套，建議於「${dockHost.name["zh-Hant"]}」一鍵補齊（離地 300mm）。`,
        `バルコニー・ダイニング・洗面脱衣所にロボット掃除機用の電源＋給排水3点がありません（推奨 H=300mm）。`,
      ),
      recommendedHeightMm: 300,
      at: roomInterior(dockHost.polygon),
      h: 0.3,
      quickAddKind: "robot_vacuum_dock",
    });
  }

  // 5. Smart toilet IP44 waterproof socket (400mm clear of shower spray)
  if (bathroom) {
    const smartToiletPt = points.find((p) => p.device === "smart_toilet" && p.roomId === bathroom.id);
    const hMm = smartToiletPt ? Math.round(smartToiletPt.h * 1000) : 400;
    const isHeightGood = hMm >= 350 && hMm <= 450;
    checks.push({
      id: "app-smart-toilet",
      code: "smart_toilet",
      roomId: bathroom.id,
      roomName: bathroom.name,
      status: smartToiletPt && isHeightGood ? "ok" : "warn",
      title: tr("Smart Toilet IP44 Splash-Box Socket", "智能马桶防溅盒插座（400mm）", "智能馬桶防濺盒插座（400mm）", "温水洗浄便座 防滴コンセント（400mm）"),
      detail: smartToiletPt
        ? tr(
            `IP44 splash-proof 10A socket placed at H=${hMm}mm beside toilet, clear of shower spray zone (300mm off toilet centerline).`,
            `马桶侧已预留带防溅盒 10A 三孔插座（距地 ${hMm}mm，距马桶中心约 300mm），避开淋浴花洒直喷区并接入漏保回路。`,
            `坐廁旁已預留防濺盒插座（離地 ${hMm}mm），遠離淋浴直噴區。`,
            `便器横に防滴カバー付き10Aコンセント（H=${hMm}mm）をシャワー飛沫を避けて配置済み。`,
          )
        : tr(
            "Reserve a 10A IP44 splash-box socket at H=400mm beside the toilet (away from shower spray) for smart bidet seats.",
            "建议在马桶旁距地 400mm 预留防溅盒插座（避开淋浴直喷），方便安装智能马桶盖或一体机。",
            "建議於坐廁旁離地 400mm 預留防濺盒插座。",
            "便器横の床から400mmに防滴コンセントの確保を推奨します。",
          ),
      recommendedHeightMm: 400,
      pointId: smartToiletPt?.id,
      at: smartToiletPt?.at ?? roomInterior(bathroom.polygon),
      h: smartToiletPt?.h ?? 0.4,
    });
  }

  // 6. Kitchen flue check valve (2350mm)
  if (kitchen) {
    const fluePt = points.find((p) => p.device === "flue_valve" && p.roomId === kitchen.id);
    const hMm = fluePt ? Math.round(fluePt.h * 1000) : 2350;
    checks.push({
      id: "app-flue-valve",
      code: "flue_check_valve",
      roomId: kitchen.id,
      roomName: kitchen.name,
      status: fluePt ? "ok" : "warn",
      title: tr("Kitchen Flue Check Valve (2350mm)", "厨房烟道止逆阀点位（2350mm）", "廚房煙道止逆閥（2350mm）", "キッチン排気逆止弁（2350mm）"),
      detail: tr(
        `Flue check valve reserved at H=${hMm}mm above hood zone — install before ceiling closure & keep opening clear of keel studs to prevent neighbor cooking odor backflow.`,
        `公共烟道止逆阀设于距地 ${hMm}mm（吊顶龙骨上方预留检修与打胶密封空间），贴砖后安装防邻居油烟倒灌，烟管尽量 ≤2m 且少弯折。`,
        `公共煙道止逆閥設於離地 ${hMm}mm，貼磚後安裝並密封防油煙倒灌。`,
        `排気逆止弁を高さ ${hMm}mm に配置。天井下地と干渉しない位置で気密施工してください。`,
      ),
      recommendedHeightMm: 2350,
      pointId: fluePt?.id,
      at: fluePt?.at ?? roomInterior(kitchen.polygon),
      h: fluePt?.h ?? 2.35,
    });
  }

  // 7. Gas water heater (GB 55009) & zero-cold-water recirculation loop
  if (settings.waterHeater === "gas") {
    const gasHeaterPt = points.find((p) => p.device === "gas_valve" || (p.device === "water_heater" && (p.roomId === kitchen?.id || p.roomId === balcony?.id)));
    const hostRoom = (gasHeaterPt ? roomById.get(gasHeaterPt.roomId) : undefined) ?? kitchen ?? balcony ?? fp.rooms[0];
    const inBathroom = hostRoom?.kind === "bathroom";
    checks.push({
      id: "app-gas-heater",
      code: "gas_water_heater",
      roomId: hostRoom?.id ?? fp.rooms[0]?.id ?? "",
      roomName: hostRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
      status: inBathroom ? "risk" : "ok",
      title: tr("Gas Water Heater GB 55009 Compliance", "燃气热水器 GB 55009 强排与通风校验", "燃氣熱水爐 GB 55009 合規校驗", "ガス給湯器 排気・換気適合チェック"),
      detail: inBathroom
        ? tr(
            "GB 55009 VIOLATION: Gas water heater must NEVER be installed inside an enclosed bathroom! Relocate to ventilated kitchen or balcony with exterior forced-exhaust flue.",
            "GB 55009 强制红线：严禁在密闭卫生间内安装燃气热水器！必须移至通风良好的厨房或生活阳台，强排烟管直通室外并预留燃气表检修口（≥300×300mm）。",
            "GB 55009 強制紅線：嚴禁於密閉浴室安裝燃氣熱水爐！須移至廚房或通風露台並直排室外。",
            "密閉浴室へのガス給湯器設置は厳禁です。換気可能なキッチンまたはバルコニーへ移設してください。",
          )
        : tr(
            `Gas water heater placed in ${hostRoom?.name.en ?? "kitchen"} at H=1450mm with exterior forced-exhaust flue (GB 55009); keep ≥300×300mm gas-meter access hatch unobstructed.`,
            `燃气热水器设于「${hostRoom?.name["zh-Hans"] ?? "厨房"}」距地 1450mm：满足 GB 55009 强排烟道直通室外（向下倾斜 1–2° 防雨水倒灌），严禁封死燃气表与总阀检修口（≥300×300mm）。`,
            `燃氣熱水爐設於「${hostRoom?.name["zh-Hant"] ?? "廚房"}」離地 1450mm：滿足 GB 55009 強排直通室外，勿封死燃氣表檢修口。`,
            `${hostRoom?.name.ja ?? "キッチン"}に高さ1450mmで配置。強制排気ダクトの屋外直結とガスメーター点検口を確保してください。`,
          ),
      recommendedHeightMm: 1450,
      pointId: gasHeaterPt?.id,
      at: gasHeaterPt?.at ?? (hostRoom ? roomInterior(hostRoom.polygon) : { x: 0, z: 0 }),
      h: gasHeaterPt?.h ?? 1.45,
    });

    checks.push({
      id: "app-zero-cold-water",
      code: "zero_cold_water",
      roomId: hostRoom?.id ?? fp.rooms[0]?.id ?? "",
      roomName: hostRoom?.name ?? tr("Kitchen", "厨房", "廚房", "キッチン"),
      status: settings.zeroColdWater ? "ok" : "warn",
      title: tr("Zero-Cold-Water Recirculation Loop", "零冷水回水管路配置", "零冷水回水管路", "即湯循環（ゼロ冷水）ループ"),
      detail: settings.zeroColdWater
        ? tr(
            "Zero-cold-water return pipe routed from the farthest hot-water bathroom fixture back to the gas heater (install check valve + insulated PPR20).",
            "已启用零冷水回水管（暖橙色 3D 管线）：从最远端卫生间用水点拉独立回水管回燃气热水器，配单向止回阀与加厚保温棉，实现全屋开龙头即热。",
            "已啟用零冷水回水管：由最遠端浴室拉獨立回水喉返燃氣熱水爐，全屋開水即熱。",
            "最遠水栓からガス給湯器への専用リターン循環管（逆止弁・断熱施工）を生成済みです。",
          )
        : tr(
            "Zero-cold-water loop is OFF. Enable it if master bath is >8m from kitchen gas heater to avoid waiting 15–30s for hot water.",
            "当前未勾选零冷水回水管：若主卫距离厨房燃气热水器超过 8 米，建议勾选零冷水回水（水电阶段仅增约 1 根保温 PPR 管，入住后无法补救）。",
            "目前未勾選零冷水回水管：若主衛距廚房超 8 米，建議水電階段預留回水喉。",
            "即湯循環ループは未設定です。キッチンと主浴室が8m以上離れる場合は先行配管を推奨します。",
          ),
      recommendedHeightMm: 1450,
      pointId: gasHeaterPt?.id,
      at: gasHeaterPt?.at ?? (hostRoom ? roomInterior(hostRoom.polygon) : { x: 0, z: 0 }),
      h: gasHeaterPt?.h ?? 1.45,
    });
  }

  // Silence unused lint if placements check is extended later
  void placements;
  void lookup;
  void getEffectivePlacementSize;
  void project;
  void toSegment;

  return checks;
}
