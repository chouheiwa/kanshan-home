"use client";

// Finished 3D architectural MEP terminals (mounted whenever !xray across Birdseye 3D, Walk, and 720° Eye).
// Renders crisp, wall-normal-oriented 86-type switches/sockets (CN/HK-SG-MO/JP), IP44 wet-zone covers,
// dual-gang media plates, DB & NET flush wall panels, split AC indoor units / ducted ceiling grilles + thermostats,
// SG HDB surface PVC trunking, ceiling fans/PoE APs, water heaters, floor drains, washer taps, angle valves,
// and subtle amber conflict badges when outlets are blocked by furniture or custom cabinets.
import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ceilingWallPlan } from "@/lib/home/ceilingWall";
import type { AcSoffitGeometry, CeilingWallSettings } from "@/lib/home/ceilingWall/types";
import type { ElecPoint } from "@/lib/home/electric/fixtures";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { toSegment, wallAt, wallIndex, type Wall } from "@/lib/home/electric/walls";
import { buildWallOpenings, WALL_H } from "@/lib/home/geometry";
import type { MepFurnitureConflict } from "@/lib/home/mep/conflicts";
import {
  MEP_WALL_BOX_SPECS,
  clampWallBoxElevation,
  findBestWallSpot,
  findSpotOnWall,
  isBoxContainedInSolidSpan,
  type MepWallBoxSpec,
} from "@/lib/home/mep/wallSpans";
import type { PlumbFixture } from "@/lib/home/plumbing/fixtures";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { Floorplan, MepRegionCode, Pt } from "@/lib/home/types";

const WALL_HALF_T = 0.06;
const PLATE_OFFSET = 0.005; // clean inward offset off wall plaster (0 Z-fighting, 0 floating)
const WET_ROOM_KINDS = new Set(["kitchen", "bathroom", "balcony", "laundry"]);
const WET_COVER_DEVICES = new Set(["counter", "washer", "dryer", "mirror", "socket", "dishwasher", "purifier", "disposer", "smart_toilet", "robot_dock", "pet_litter_socket", "pet_feed_socket", "pet_dryer_socket"]);

export type MepFinishedTerminals3DProps = {
  floorplan: Floorplan;
  electrical: ElectricalPlan;
  plumbing: PlumbingPlan;
  ceilingWall?: CeilingWallSettings;
  wallH?: number;
  /** True when walls are cut down to low-wall dollhouse mode (hide upper-wall hardware above cut height). */
  cutaway?: boolean;
  cutawayH?: number;
  /** True in 2D top-down plan mode (skip vertical wall faceplates). */
  top?: boolean;
  /** True when room ceilings are visible (First-Person Walk, 720° Panorama, or Step 4 ceiling preview). */
  showCeiling?: boolean;
  /** True when walls remain solid (Walk, 720° Panorama, Low-Wall Cutaway, 2D Top) vs dynamically faded in Birdseye 3D. */
  solidWalls?: boolean;
  /** Floorplan center matching `<Walls center={...} />` so Birdseye wall-fade sync is bit-for-bit identical. */
  wallCenter?: Pt;
  /** Furniture & custom-cabinet socket-blocked conflicts to highlight with subtle amber badges. */
  conflicts?: MepFurnitureConflict[];
};

type WallPlacement = {
  x: number;
  y: number;
  z: number;
  rotY: number;
  wall: Wall;
  s: number;
};

type PlateItem = {
  id: string;
  pt: ElecPoint;
  pos: WallPlacement;
  kind: "switch" | "socket" | "dual_media" | "data" | "thermostat";
  wetCover: boolean;
  smartNeutral: boolean;
};

type SplitAcUnit = {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  wall: Wall;
};

type TrunkRun = {
  id: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  w: number;
  h: number;
  d: number;
  wall: Wall;
};

type WallFadeMeta = {
  midX: number;
  midZ: number;
  outNx: number;
  outNz: number;
  inNx: number;
  inNz: number;
};

function resolveWallPlacement(
  wIdx: ReturnType<typeof wallIndex>,
  roomId: string,
  wallIdx: number | undefined,
  at: Pt,
  h: number,
  offset = PLATE_OFFSET,
): WallPlacement | null {
  const roomWalls = wIdx.byRoom.get(roomId) ?? [];
  const wall =
    (wallIdx !== undefined ? wallAt(wIdx, roomId, wallIdx) : undefined) ??
    [...roomWalls].sort((a, b) => toSegment(a, at) - toSegment(b, at))[0];
  if (!wall) return null;
  const s = (at.x - wall.a.x) * wall.u.x + (at.z - wall.a.z) * wall.u.z;
  const distOut = WALL_HALF_T + offset;
  return {
    x: at.x + wall.n.x * distOut,
    y: h,
    z: at.z + wall.n.z * distOut,
    rotY: Math.atan2(wall.n.x, wall.n.z),
    wall,
    s,
  };
}

function clampPlacementToSolidWall(
  fp: Floorplan,
  pos: WallPlacement | null,
  spec: MepWallBoxSpec,
  wallH: number,
  offset = PLATE_OFFSET,
): WallPlacement | null {
  if (!pos) return null;
  const safeY = clampWallBoxElevation(pos.y, spec.heightM, wallH);
  const check = isBoxContainedInSolidSpan(
    fp,
    pos.wall,
    pos.s,
    safeY,
    spec.widthM,
    spec.heightM,
    spec.minMarginM,
    spec.avoidWindowsAtAllHeights,
  );
  if (check.valid) {
    return safeY === pos.y ? pos : { ...pos, y: safeY };
  }
  const spot =
    findSpotOnWall(fp, pos.wall, {
      widthM: spec.widthM,
      heightM: spec.heightM,
      y: safeY,
      preferredS: pos.s,
      marginM: spec.preferredMarginM,
      avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
    }) ??
    findSpotOnWall(fp, pos.wall, {
      widthM: spec.widthM,
      heightM: spec.heightM,
      y: safeY,
      preferredS: pos.s,
      marginM: spec.minMarginM,
      avoidWindowsAtAllHeights: spec.avoidWindowsAtAllHeights,
    });
  if (!spot) return { ...pos, y: safeY };
  const distOut = WALL_HALF_T + offset;
  return {
    x: spot.wall.a.x + spot.wall.u.x * spot.s + spot.wall.n.x * distOut,
    y: safeY,
    z: spot.wall.a.z + spot.wall.u.z * spot.s + spot.wall.n.z * distOut,
    rotY: Math.atan2(spot.wall.n.x, spot.wall.n.z),
    wall: spot.wall,
    s: spot.s,
  };
}

function createSharedAssets() {
  const geo = {
    plate86: new THREE.BoxGeometry(0.086, 0.086, 0.009),
    plateDual: new THREE.BoxGeometry(0.172, 0.086, 0.009),
    bezel86: new THREE.BoxGeometry(0.072, 0.072, 0.003),
    rocker: new THREE.BoxGeometry(0.064, 0.066, 0.004),
    rockerGroove: new THREE.BoxGeometry(0.056, 0.0025, 0.002),
    ledBar: new THREE.BoxGeometry(0.018, 0.003, 0.002),
    slotH: new THREE.BoxGeometry(0.011, 0.0032, 0.0025),
    slotV: new THREE.BoxGeometry(0.0032, 0.011, 0.0025),
    slotAng: new THREE.BoxGeometry(0.010, 0.003, 0.0025),
    bsSwitch: new THREE.BoxGeometry(0.014, 0.022, 0.004),
    neonDot: new THREE.BoxGeometry(0.0055, 0.0055, 0.003),
    rj45Port: new THREE.BoxGeometry(0.014, 0.016, 0.003),
    ip44Hood: new THREE.BoxGeometry(0.096, 0.104, 0.032),
    ip44Hinge: new THREE.BoxGeometry(0.098, 0.012, 0.012),
    thermoScreen: new THREE.BoxGeometry(0.056, 0.042, 0.003),
    thermoReadout: new THREE.BoxGeometry(0.028, 0.007, 0.002),
    dbFrame: new THREE.BoxGeometry(0.38, 0.28, 0.016),
    dbDoor: new THREE.BoxGeometry(0.356, 0.256, 0.005),
    dbLatch: new THREE.BoxGeometry(0.008, 0.042, 0.006),
    netFrame: new THREE.BoxGeometry(0.32, 0.24, 0.014),
    netDoor: new THREE.BoxGeometry(0.296, 0.216, 0.005),
    acBody: new THREE.BoxGeometry(0.86, 0.29, 0.21),
    acTopTrim: new THREE.BoxGeometry(0.856, 0.035, 0.18),
    acVent: new THREE.BoxGeometry(0.78, 0.046, 0.016),
    acLine: new THREE.BoxGeometry(0.82, 0.005, 0.004),
    acLed: new THREE.BoxGeometry(0.016, 0.006, 0.004),
    fanBody: new THREE.BoxGeometry(0.30, 0.022, 0.30),
    fanSlat: new THREE.BoxGeometry(0.24, 0.006, 0.012),
    apDisc: new THREE.CylinderGeometry(0.095, 0.088, 0.024, 24),
    apRing: new THREE.TorusGeometry(0.045, 0.003, 8, 24),
    rackBar: new THREE.BoxGeometry(1.15, 0.032, 0.24),
    rackRod: new THREE.CylinderGeometry(0.008, 0.008, 1.12, 10),
    whTank: new THREE.CylinderGeometry(0.165, 0.165, 0.66, 20),
    whCap: new THREE.CylinderGeometry(0.167, 0.167, 0.024, 20),
    whDisplay: new THREE.BoxGeometry(0.12, 0.055, 0.018),
    whInstant: new THREE.BoxGeometry(0.24, 0.36, 0.096),
    whGlass: new THREE.BoxGeometry(0.18, 0.12, 0.006),
    pipeStub: new THREE.CylinderGeometry(0.011, 0.011, 0.12, 10),
    drainOuter: new THREE.BoxGeometry(0.102, 0.004, 0.102),
    drainSlot: new THREE.BoxGeometry(0.084, 0.005, 0.084),
    drainInner: new THREE.BoxGeometry(0.068, 0.006, 0.068),
    valveFlange: new THREE.CylinderGeometry(0.022, 0.022, 0.008, 12),
    valveBody: new THREE.CylinderGeometry(0.011, 0.011, 0.042, 10),
    valveRing: new THREE.TorusGeometry(0.012, 0.0028, 8, 14),
    tapSpout: new THREE.CylinderGeometry(0.010, 0.010, 0.09, 10),
    tapLever: new THREE.BoxGeometry(0.045, 0.008, 0.012),
    conflictRing: new THREE.TorusGeometry(0.056, 0.007, 10, 24),
    conflictPin: new THREE.BoxGeometry(0.010, 0.036, 0.008),
    conflictDot: new THREE.BoxGeometry(0.010, 0.010, 0.008),
    unitBox: new THREE.BoxGeometry(1, 1, 1),
  };

  const mat = {
    plateWhite: new THREE.MeshStandardMaterial({ color: "#F6F4EF", roughness: 0.42, metalness: 0.02 }),
    plateBezel: new THREE.MeshStandardMaterial({ color: "#E6E2DA", roughness: 0.52, metalness: 0.02 }),
    rockerWhite: new THREE.MeshStandardMaterial({ color: "#FAF8F4", roughness: 0.35, metalness: 0.02 }),
    groove: new THREE.MeshStandardMaterial({ color: "#CFC9BE", roughness: 0.6 }),
    slotDark: new THREE.MeshStandardMaterial({ color: "#262A32", roughness: 0.72 }),
    neonRed: new THREE.MeshStandardMaterial({ color: "#EF4444", emissive: "#EF4444", emissiveIntensity: 1.2, roughness: 0.3 }),
    smartLed: new THREE.MeshStandardMaterial({ color: "#FDE68A", emissive: "#FBBF24", emissiveIntensity: 0.9, roughness: 0.25 }),
    ip44Glass: new THREE.MeshStandardMaterial({
      color: "#F1F5F9",
      roughness: 0.18,
      metalness: 0.05,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    }),
    oledBg: new THREE.MeshStandardMaterial({ color: "#111827", roughness: 0.22, metalness: 0.15 }),
    cyanLed: new THREE.MeshStandardMaterial({ color: "#38BDF8", emissive: "#38BDF8", emissiveIntensity: 1.3, roughness: 0.2 }),
    panelBody: new THREE.MeshStandardMaterial({ color: "#F2EFE9", roughness: 0.46, metalness: 0.04 }),
    panelFrame: new THREE.MeshStandardMaterial({ color: "#DDD8CE", roughness: 0.55, metalness: 0.05 }),
    chrome: new THREE.MeshStandardMaterial({ color: "#D4DCE6", roughness: 0.22, metalness: 0.85 }),
    brushedSteel: new THREE.MeshStandardMaterial({ color: "#CBD5E1", roughness: 0.3, metalness: 0.78 }),
    acWhite: new THREE.MeshStandardMaterial({ color: "#F8F7F4", roughness: 0.32, metalness: 0.04 }),
    acTrim: new THREE.MeshStandardMaterial({ color: "#CBD5E1", roughness: 0.35, metalness: 0.55 }),
    grilleBlack: new THREE.MeshStandardMaterial({ color: "#1B1E23", roughness: 0.58, metalness: 0.25 }),
    grilleVane: new THREE.MeshStandardMaterial({ color: "#0F1115", roughness: 0.65, metalness: 0.2 }),
    pvcTrunk: new THREE.MeshStandardMaterial({ color: "#F4F2EC", roughness: 0.48, metalness: 0.02 }),
    hotRing: new THREE.MeshStandardMaterial({ color: "#DC2626", roughness: 0.4 }),
    coldRing: new THREE.MeshStandardMaterial({ color: "#2563EB", roughness: 0.4 }),
    gasRing: new THREE.MeshStandardMaterial({ color: "#16A34A", roughness: 0.35 }),
    recircRing: new THREE.MeshStandardMaterial({ color: "#F97316", roughness: 0.35 }),
    conflictAmber: new THREE.MeshStandardMaterial({
      color: "#F59E0B",
      emissive: "#F59E0B",
      emissiveIntensity: 0.85,
      roughness: 0.28,
      toneMapped: false,
    }),
  };

  return { geo, mat };
}

function SocketReceptacleDetails({
  region,
  xOffset = 0,
  geo,
  mat,
}: {
  region: MepRegionCode;
  xOffset?: number;
  geo: ReturnType<typeof createSharedAssets>["geo"];
  mat: ReturnType<typeof createSharedAssets>["mat"];
}) {
  if (region === "HK" || region === "SG" || region === "MO") {
    // BS-1363 3-pin + rocker switch + tiny red neon dot
    return (
      <group position={[xOffset, 0, 0.0058]}>
        {/* Earth vertical slot */}
        <mesh geometry={geo.slotV} material={mat.slotDark} position={[0.006, 0.011, 0]} />
        {/* Live & Neutral horizontal slots */}
        <mesh geometry={geo.slotH} material={mat.slotDark} position={[-0.005, -0.007, 0]} />
        <mesh geometry={geo.slotH} material={mat.slotDark} position={[0.017, -0.007, 0]} />
        {/* Side BS rocker switch + red neon dot */}
        <mesh geometry={geo.bsSwitch} material={mat.rockerWhite} position={[-0.023, -0.002, 0.001]} />
        <mesh geometry={geo.neonDot} material={mat.neonRed} position={[-0.023, 0.017, 0.001]} />
      </group>
    );
  }
  if (region === "JP") {
    // JP NEMA twin vertical slots (duplex)
    return (
      <group position={[xOffset, 0, 0.0058]}>
        <mesh geometry={geo.slotV} material={mat.slotDark} position={[-0.007, 0.012, 0]} />
        <mesh geometry={geo.slotV} material={mat.slotDark} position={[0.007, 0.012, 0]} />
        <mesh geometry={geo.slotV} material={mat.slotDark} position={[-0.007, -0.012, 0]} />
        <mesh geometry={geo.slotV} material={mat.slotDark} position={[0.007, -0.012, 0]} />
      </group>
    );
  }
  // CN 5-pin (upper 2-pin + lower 3-pin angled) & standard default
  return (
    <group position={[xOffset, 0, 0.0058]}>
      {/* Upper 2-pin */}
      <mesh geometry={geo.slotV} material={mat.slotDark} position={[-0.008, 0.015, 0]} />
      <mesh geometry={geo.slotV} material={mat.slotDark} position={[0.008, 0.015, 0]} />
      {/* Lower 3-pin */}
      <mesh geometry={geo.slotV} material={mat.slotDark} position={[0, -0.002, 0]} />
      <mesh geometry={geo.slotAng} material={mat.slotDark} position={[-0.010, -0.016, 0]} rotation={[0, 0, 0.55]} />
      <mesh geometry={geo.slotAng} material={mat.slotDark} position={[0.010, -0.016, 0]} rotation={[0, 0, -0.55]} />
    </group>
  );
}

export const MepFinishedTerminals3D = memo(function MepFinishedTerminals3D({
  floorplan,
  electrical,
  plumbing,
  ceilingWall,
  wallH = WALL_H,
  cutaway = false,
  cutawayH = 1.08,
  top = false,
  showCeiling = false,
  solidWalls = false,
  wallCenter,
  conflicts = [],
}: MepFinishedTerminals3DProps) {
  const assets = useMemo(() => createSharedAssets(), []);
  useEffect(() => {
    return () => {
      for (const g of Object.values(assets.geo)) g.dispose();
      for (const m of Object.values(assets.mat)) m.dispose();
    };
  }, [assets]);

  const { geo, mat } = assets;
  const effectiveH = cutaway ? Math.min(wallH, cutawayH) : wallH;
  const region = electrical.standardRegion;
  const acType = electrical.settings.acType;
  const isTrunking = electrical.settings.install === "trunking";

  // Precompute wall index, Birdseye wall-fade metadata (exact parity with <Walls />), & ceiling plan
  const wIdx = useMemo(() => wallIndex(floorplan), [floorplan]);
  const roomById = useMemo(() => new Map(floorplan.rooms.map((r) => [r.id, r])), [floorplan.rooms]);
  const wallMountedRef = useRef<THREE.Group>(null);

  const getWallFadeMeta = useMemo(() => {
    const c = wallCenter ?? {
      x: (floorplan.bounds.minX + floorplan.bounds.maxX) / 2,
      z: (floorplan.bounds.minZ + floorplan.bounds.maxZ) / 2,
    };
    const openings = buildWallOpenings(floorplan, wallH, c);
    const edgeKey = (a: Pt, b: Pt) => [a, b].map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).sort().join("|");
    const byKey = new Map(openings.map((w) => [edgeKey(w.a, w.b), w]));
    const cache = new Map<string, WallFadeMeta>();

    return (wall: Wall): WallFadeMeta => {
      const k = `${wall.roomId}:${wall.index}`;
      const hit = cache.get(k);
      if (hit) return hit;

      const exact = byKey.get(edgeKey(wall.a, wall.b));
      let midX: number;
      let midZ: number;
      let outNx: number;
      let outNz: number;
      if (exact) {
        midX = exact.mid.x;
        midZ = exact.mid.z;
        outNx = exact.n.x;
        outNz = exact.n.z;
      } else {
        midX = (wall.a.x + wall.b.x) / 2;
        midZ = (wall.a.z + wall.b.z) / 2;
        outNx = -wall.u.z;
        outNz = wall.u.x;
        if (outNx * (midX - c.x) + outNz * (midZ - c.z) < 0) {
          outNx = -outNx;
          outNz = -outNz;
        }
      }
      const meta: WallFadeMeta = {
        midX,
        midZ,
        outNx,
        outNz,
        inNx: wall.n.x,
        inNz: wall.n.z,
      };
      cache.set(k, meta);
      return meta;
    };
  }, [floorplan, wallH, wallCenter]);

  // Sync Birdseye visibility of every wall-mounted terminal with its host <Wall /> fade state
  // so no switches, sockets, split AC indoor units, PVC trunking, or water heaters ever float over faded walls.
  useFrame(({ camera }) => {
    const root = wallMountedRef.current;
    if (!root) return;
    const visit = (node: THREE.Object3D) => {
      const meta = node.userData?.mepWallFade as WallFadeMeta | undefined;
      if (meta) {
        if (solidWalls) {
          node.visible = true;
        } else {
          const vx = camera.position.x - meta.midX;
          const vz = camera.position.z - meta.midZ;
          const dist = Math.hypot(vx, vz) || 1;
          const wallFacing = (meta.outNx * vx + meta.outNz * vz) / dist;
          const inFacing = (meta.inNx * vx + meta.inNz * vz) / dist;
          node.visible = wallFacing <= 0.05 && inFacing >= -0.02;
        }
        return;
      }
      for (let i = 0; i < node.children.length; i++) visit(node.children[i]);
    };
    visit(root);
  });

  const ceilingInfo = useMemo(() => {
    const plan = ceilingWallPlan({
      fp: floorplan,
      settings: ceilingWall,
      ceilingH: wallH,
      acType,
      elecPlan: electrical,
      plumbPlan: plumbing,
    });
    const byRoom = new Map(plan.rooms.map((r) => [r.roomId, r]));
    const ductedSoffits: { roomId: string; soffit: AcSoffitGeometry }[] = [];
    if (acType === "ducted") {
      const acSet = new Set(electrical.settings.acRooms);
      for (const r of plan.rooms) {
        if (acSet.has(r.roomId) && r.acSoffit) {
          ductedSoffits.push({ roomId: r.roomId, soffit: r.acSoffit });
        }
      }
    }
    return { byRoom, ductedSoffits, slabH: plan.slabHeightM };
  }, [floorplan, ceilingWall, wallH, acType, electrical, plumbing]);

  // 1. Wall faceplates (switches, sockets, dual-gang media, data, thermostats)
  const { plates, dbPlacement, netPlacement, splitAcUnits, trunkRuns } = useMemo(() => {
    const wallPts = electrical.points.filter((pt) => pt.mount === "wall" && pt.device !== "ac_outdoor" && pt.device !== "water_heater");
    const placed: { pt: ElecPoint; pos: WallPlacement }[] = [];
    for (const pt of wallPts) {
      const pos = resolveWallPlacement(wIdx, pt.roomId, pt.wall, pt.at, pt.h);
      if (pos) placed.push({ pt, pos });
    }

    // Merge adjacent socket/tv/desk + data points on the same wall into crisp dual-gang media plates
    const consumedData = new Set<string>();
    const plateList: PlateItem[] = [];
    const dataCandidates = placed.filter((x) => x.pt.device === "data");

    for (const item of placed) {
      if (item.pt.device === "data" && consumedData.has(item.pt.id)) continue;
      const room = roomById.get(item.pt.roomId);
      const isWetRoom = !!room && WET_ROOM_KINDS.has(room.kind);
      const wetCover = isWetRoom && WET_COVER_DEVICES.has(item.pt.device);

      if (item.pt.device === "switch") {
        plateList.push({
          id: item.pt.id,
          pt: item.pt,
          pos: item.pos,
          kind: "switch",
          wetCover: false,
          smartNeutral: Boolean(item.pt.neutral),
        });
        continue;
      }
      if (item.pt.device === "thermostat") {
        plateList.push({
          id: item.pt.id,
          pt: item.pt,
          pos: item.pos,
          kind: "thermostat",
          wetCover: false,
          smartNeutral: false,
        });
        continue;
      }
      if (item.pt.device === "data") {
        plateList.push({
          id: item.pt.id,
          pt: item.pt,
          pos: item.pos,
          kind: "data",
          wetCover: false,
          smartNeutral: false,
        });
        continue;
      }

      // Check for an adjacent data point on the same wall to pair as a dual-gang media plate
      let pairedData: { pt: ElecPoint; pos: WallPlacement } | undefined;
      if (item.pt.device === "tv" || item.pt.device === "desk" || item.pt.device === "socket") {
        pairedData = dataCandidates.find(
          (d) =>
            !consumedData.has(d.pt.id) &&
            d.pt.roomId === item.pt.roomId &&
            d.pos.wall === item.pos.wall &&
            Math.abs(d.pos.s - item.pos.s) <= 0.34 &&
            Math.abs(d.pt.h - item.pt.h) <= 0.16,
        );
      }

      if (pairedData) {
        consumedData.add(pairedData.pt.id);
        const midAt = {
          x: (item.pt.at.x + pairedData.pt.at.x) / 2,
          z: (item.pt.at.z + pairedData.pt.at.z) / 2,
        };
        const rawMidPos =
          resolveWallPlacement(wIdx, item.pt.roomId, item.pos.wall.index, midAt, item.pt.h) ?? item.pos;
        const midPos = clampPlacementToSolidWall(floorplan, rawMidPos, MEP_WALL_BOX_SPECS.dual_media, wallH) ?? rawMidPos;
        plateList.push({
          id: `${item.pt.id}-dual`,
          pt: item.pt,
          pos: midPos,
          kind: "dual_media",
          wetCover: false,
          smartNeutral: false,
        });
      } else {
        plateList.push({
          id: item.pt.id,
          pt: item.pt,
          pos: item.pos,
          kind: item.pt.device === "tv" ? "dual_media" : "socket",
          wetCover,
          smartNeutral: false,
        });
      }
    }

    // Ensure every ducted AC room gets a compact wall thermostat display at h=1.40m if not already emitted
    if (acType === "ducted") {
      const roomsWithThermo = new Set(plateList.filter((p) => p.kind === "thermostat").map((p) => p.pt.roomId));
      for (const roomId of electrical.settings.acRooms) {
        if (roomsWithThermo.has(roomId)) continue;
        const sw = plateList.find((p) => p.kind === "switch" && (p.pt.serves === roomId || p.pt.roomId === roomId));
        if (sw) {
          const prefS = sw.pos.s + 0.16 <= sw.pos.wall.len - 0.14 ? sw.pos.s + 0.16 : sw.pos.s - 0.16;
          const thermoSpot = findSpotOnWall(floorplan, sw.pos.wall, {
            widthM: MEP_WALL_BOX_SPECS.plate86.widthM,
            heightM: MEP_WALL_BOX_SPECS.plate86.heightM,
            y: 1.4,
            preferredS: prefS,
            marginM: MEP_WALL_BOX_SPECS.plate86.minMarginM,
            avoid: [{ x: sw.pt.at.x, z: sw.pt.at.z, minGap: 0.12, roomId: sw.pos.wall.roomId, wallIndex: sw.pos.wall.index, s: sw.pos.s, widthM: 0.086, sameWallEdgeGapM: 0.04 }],
          });
          if (thermoSpot) {
            const at = {
              x: thermoSpot.wall.a.x + thermoSpot.wall.u.x * thermoSpot.s,
              z: thermoSpot.wall.a.z + thermoSpot.wall.u.z * thermoSpot.s,
            };
            const pos = resolveWallPlacement(wIdx, sw.pt.roomId, thermoSpot.wall.index, at, 1.4);
            if (pos) {
              plateList.push({
                id: `thermo-auto-${roomId}`,
                pt: { ...sw.pt, id: `thermo-auto-${roomId}`, device: "thermostat", h: 1.4, at },
                pos,
                kind: "thermostat",
                wetCover: false,
                smartNeutral: false,
              });
            }
          }
        }
      }
    }

    const dbPos = electrical.panel
      ? clampPlacementToSolidWall(
          floorplan,
          resolveWallPlacement(wIdx, electrical.panel.roomId, electrical.panel.wall, electrical.panel.at, electrical.panel.h, 0.004),
          { ...MEP_WALL_BOX_SPECS.panel, widthM: 0.38, heightM: 0.28 },
          wallH,
          0.004,
        )
      : null;
    const netPos = electrical.networkBox
      ? clampPlacementToSolidWall(
          floorplan,
          resolveWallPlacement(wIdx, electrical.networkBox.roomId, electrical.networkBox.wall, electrical.networkBox.at, electrical.networkBox.h, 0.004),
          { ...MEP_WALL_BOX_SPECS.network, widthM: 0.32, heightM: 0.24 },
          wallH,
          0.004,
        )
      : null;

    // 2. Wall-mounted Split / Multi-Split AC Indoor Units (at h = 2.25m beside each device === "ac" point)
    const acUnits: SplitAcUnit[] = [];
    if (acType === "split" || acType === "multi") {
      const unitH = clampWallBoxElevation(Math.min(wallH - 0.24, 2.25), MEP_WALL_BOX_SPECS.split_ac.heightM, wallH, { ceilingClearM: 0.08 });
      for (const item of placed) {
        if (item.pt.device !== "ac") continue;
        const w = item.pos.wall;
        // Place the 0.86m indoor unit cleanly beside the AC socket on a verified solid wall span
        const shiftDir = w.len / 2 >= item.pos.s ? 1 : -1;
        const desiredS = item.pos.s + shiftDir * 0.58;
        const roomWalls = wIdx.byRoom.get(item.pt.roomId) ?? [w];
        const acSpot = findBestWallSpot(
          floorplan,
          [w, ...roomWalls.filter((rw) => rw !== w)],
          MEP_WALL_BOX_SPECS.split_ac,
          { y: unitH, preferredWall: w, preferredS: desiredS },
        );
        if (!acSpot) continue;
        const hostW = acSpot.wall;
        const cx = hostW.a.x + hostW.u.x * acSpot.s + hostW.n.x * (WALL_HALF_T + 0.105);
        const cz = hostW.a.z + hostW.u.z * acSpot.s + hostW.n.z * (WALL_HALF_T + 0.105);
        acUnits.push({
          id: `ac-indoor-${item.pt.id}`,
          x: cx,
          y: unitH,
          z: cz,
          rotY: Math.atan2(hostW.n.x, hostW.n.z),
          wall: hostW,
        });
      }
    }

    // 3. SG HDB Surface PVC Trunking (24 x 15mm matte-white rectangular cornice + vertical drops)
    const trunks: TrunkRun[] = [];
    if (isTrunking) {
      const corniceY = Math.max(1.2, wallH - 0.085);
      const wallAnchors = new Map<string, { wall: Wall; points: { s: number; topY: number }[] }>();
      const addAnchor = (wall: Wall, s: number, topY: number) => {
        const key = `${wall.roomId}:${wall.index}`;
        const entry = wallAnchors.get(key);
        if (entry) entry.points.push({ s, topY });
        else wallAnchors.set(key, { wall, points: [{ s, topY }] });
      };

      for (const pl of plateList) addAnchor(pl.pos.wall, pl.pos.s, pl.pt.h + 0.043);
      if (dbPos) addAnchor(dbPos.wall, dbPos.s, dbPos.y + 0.14);
      if (netPos) addAnchor(netPos.wall, netPos.s, netPos.y + 0.12);

      let tSeq = 0;
      for (const { wall, points } of wallAnchors.values()) {
        if (!points.length) continue;
        const rotY = Math.atan2(wall.n.x, wall.n.z);
        const distOut = WALL_HALF_T + 0.008;

        // Horizontal cornice trunking along upper wall connecting all drops on this wall
        const minS = Math.max(0.08, Math.min(...points.map((p) => p.s)) - 0.15);
        const maxS = Math.min(wall.len - 0.08, Math.max(...points.map((p) => p.s)) + 0.15);
        const span = maxS - minS;
        if (span > 0.08 && corniceY <= effectiveH - 0.04) {
          const midS = (minS + maxS) / 2;
          trunks.push({
            id: `trunk-h-${++tSeq}`,
            x: wall.a.x + wall.u.x * midS + wall.n.x * distOut,
            y: corniceY,
            z: wall.a.z + wall.u.z * midS + wall.n.z * distOut,
            rotY,
            w: span,
            h: 0.024,
            d: 0.015,
            wall,
          });
        }

        // Deduplicate vertical drops at same wall s (within 5cm) so stacked switch+socket share one clean vertical PVC drop
        const sorted = [...points].sort((a, b) => a.s - b.s);
        const cols: { s: number; minTopY: number }[] = [];
        for (const p of sorted) {
          const last = cols[cols.length - 1];
          if (last && Math.abs(last.s - p.s) < 0.055) {
            last.minTopY = Math.min(last.minTopY, p.topY);
          } else {
            cols.push({ s: p.s, minTopY: p.topY });
          }
        }
        for (const col of cols) {
          const topEnd = Math.min(corniceY, effectiveH - 0.03);
          const botEnd = col.minTopY;
          if (topEnd - botEnd < 0.06) continue;
          trunks.push({
            id: `trunk-v-${++tSeq}`,
            x: wall.a.x + wall.u.x * col.s + wall.n.x * distOut,
            y: (topEnd + botEnd) / 2,
            z: wall.a.z + wall.u.z * col.s + wall.n.z * distOut,
            rotY,
            w: 0.024,
            h: topEnd - botEnd,
            d: 0.015,
            wall,
          });
        }
      }
    }

    return {
      plates: plateList,
      dbPlacement: dbPos,
      netPlacement: netPos,
      splitAcUnits: acUnits,
      trunkRuns: trunks,
    };
  }, [floorplan, electrical, wIdx, roomById, acType, wallH, isTrunking, effectiveH]);

  // 4. Plumbing finished hardware (water heater, gas heater, floor drains, washer taps, under-sink/vanity angle valves)
  const { waterHeaters, floorDrains, washerTaps, angleValves } = useMemo(() => {
    const heaters: { id: string; pos: WallPlacement; mode: "storage" | "instant" | "gas"; zeroCold?: boolean }[] = [];
    const drains: PlumbFixture[] = [];
    const washers: { id: string; pos: WallPlacement }[] = [];
    const valves: { id: string; pos: WallPlacement; hasHot: boolean }[] = [];

    const heaterSetting = electrical.settings.waterHeater;
    const hasWaterHeater = heaterSetting !== "none";
    const zeroCold = Boolean(electrical.settings.zeroColdWater);

    for (const f of plumbing.fixtures) {
      if (f.kind === "floor_drain") {
        drains.push(f);
        continue;
      }
      if (f.mount !== "wall") continue;
      const pos = resolveWallPlacement(wIdx, f.roomId, f.wall, f.at, f.h, 0.004);
      if (!pos) continue;

      if (f.kind === "gas_heater" && heaterSetting === "gas") {
        const clamped = clampPlacementToSolidWall(floorplan, pos, MEP_WALL_BOX_SPECS.gas_heater, wallH, 0.004) ?? pos;
        heaters.push({ id: f.id, pos: clamped, mode: "gas", zeroCold });
      } else if (f.kind === "water_heater" && hasWaterHeater) {
        const whSpec = heaterSetting === "storage" ? MEP_WALL_BOX_SPECS.water_heater_storage : MEP_WALL_BOX_SPECS.water_heater_instant;
        const clamped = clampPlacementToSolidWall(floorplan, pos, whSpec, wallH, 0.004) ?? pos;
        heaters.push({ id: f.id, pos: clamped, mode: heaterSetting === "storage" ? "storage" : "instant" });
      } else if (f.kind === "washer") {
        washers.push({ id: f.id, pos });
      } else if (f.kind === "sink" || f.kind === "basin" || f.kind === "toilet" || f.kind === "water_manual" || f.kind === "robot_dock") {
        valves.push({ id: f.id, pos, hasHot: f.systems.includes("hot") });
      }
    }

    // Fallback to electrical water_heater point if plumbing had none
    if (hasWaterHeater && heaters.length === 0) {
      for (const pt of electrical.points) {
        if ((pt.device !== "water_heater" && pt.device !== "gas_valve") || pt.mount !== "wall") continue;
        const rawPos = resolveWallPlacement(wIdx, pt.roomId, pt.wall, pt.at, pt.h, 0.004);
        const whSpec = heaterSetting === "gas" ? MEP_WALL_BOX_SPECS.gas_heater : heaterSetting === "storage" ? MEP_WALL_BOX_SPECS.water_heater_storage : MEP_WALL_BOX_SPECS.water_heater_instant;
        const pos = clampPlacementToSolidWall(floorplan, rawPos, whSpec, wallH, 0.004);
        if (pos) heaters.push({ id: pt.id, pos, mode: heaterSetting === "gas" ? "gas" : heaterSetting === "storage" ? "storage" : "instant", zeroCold });
      }
    }

    return { waterHeaters: heaters, floorDrains: drains, washerTaps: washers, angleValves: valves };
  }, [floorplan, wallH, plumbing.fixtures, electrical.points, electrical.settings.waterHeater, electrical.settings.zeroColdWater, wIdx]);

  // 5. Ceiling hardware (bath exhaust fan, PoE AP disc, electric drying rack)
  const ceilingTerminals = useMemo(() => {
    if (!showCeiling) return [];
    return electrical.points
      .filter((pt) => pt.mount === "ceiling" && (pt.device === "fan" || pt.device === "ap" || pt.device === "rack"))
      .map((pt) => {
        const roomCeil = ceilingInfo.byRoom.get(pt.roomId);
        const mountY = roomCeil
          ? roomCeil.config.style === "double_eyelid" || roomCeil.config.style === "cove"
            ? ceilingInfo.slabH - 0.006
            : roomCeil.clearHeight.mainClearHeightM - 0.006
          : wallH - 0.006;
        return { pt, mountY };
      });
  }, [showCeiling, electrical.points, ceilingInfo, wallH]);

  // 5b. Finished Wi-Fi Planner terminals (sleek 86 wall-plate APs / FTTR panels + ceiling PoE AP discs)
  const wifiWallAps = useMemo(() => {
    const nodes = electrical.wifi?.nodes ?? [];
    const out: { id: string; pos: WallPlacement; isFiber: boolean }[] = [];
    for (const n of nodes) {
      if (n.mountType !== "wall_86") continue;
      const pos = resolveWallPlacement(wIdx, n.roomId, n.wallIndex, { x: n.x, z: n.z }, Math.max(0.28, n.y), 0.006);
      if (pos) out.push({ id: n.id, pos, isFiber: n.backhaul === "fiber" });
    }
    return out;
  }, [electrical.wifi, wIdx]);

  const wifiCeilingAps = useMemo(() => {
    if (!showCeiling) return [];
    const nodes = electrical.wifi?.nodes ?? [];
    const existingApRooms = new Set(
      electrical.points.filter((pt) => pt.mount === "ceiling" && pt.device === "ap").map((pt) => pt.roomId),
    );
    return nodes
      .filter((n) => n.mountType === "ceiling" && !existingApRooms.has(n.roomId))
      .map((n) => {
        const roomCeil = ceilingInfo.byRoom.get(n.roomId);
        const mountY = roomCeil
          ? roomCeil.config.style === "double_eyelid" || roomCeil.config.style === "cove"
            ? ceilingInfo.slabH - 0.006
            : roomCeil.clearHeight.mainClearHeightM - 0.006
          : wallH - 0.006;
        return { node: n, mountY };
      });
  }, [showCeiling, electrical.wifi, electrical.points, ceilingInfo, wallH]);

  // 6. Conflict warning markers
  const conflictMarkers = useMemo(() => {
    if (!conflicts.length) return [];
    return conflicts.map((c) => {
      const wp = resolveWallPlacement(wIdx, c.roomId, c.wallIndex, { x: c.x, z: c.z }, c.y, 0.045);
      return {
        id: c.id,
        x: wp ? wp.x : c.x,
        y: c.y,
        z: wp ? wp.z : c.z,
        rotY: wp ? wp.rotY : 0,
        wall: wp?.wall,
      };
    });
  }, [conflicts, wIdx]);

  return (
    <group name="mep-finished-terminals-3d">
      {/* Brushed stainless-steel square floor drains (always visible on bathroom/balcony floor) */}
      {floorDrains.map((fd) => (
        <group key={`drain-${fd.id}`} position={[fd.at.x, 0.004, fd.at.z]}>
          <mesh geometry={geo.drainOuter} material={mat.brushedSteel} receiveShadow />
          <mesh geometry={geo.drainSlot} material={mat.slotDark} position={[0, 0.0004, 0]} />
          <mesh geometry={geo.drainInner} material={mat.brushedSteel} position={[0, 0.0008, 0]} receiveShadow />
        </group>
      ))}

      {/* Wall-mounted architectural terminals (hidden in pure 2D top-down mode; dynamically synced to Birdseye wall fade) */}
      {!top && (
        <group ref={wallMountedRef} name="mep-finished-wall-terminals">
          {/* 86-type Switches, Sockets, Dual-Gang Media Plates, Data & Thermostats */}
          {plates.map((item) => {
            if (item.pos.y + 0.05 > effectiveH) return null;
            return (
              <group
                key={`plate-${item.id}`}
                position={[item.pos.x, item.pos.y, item.pos.z]}
                rotation={[0, item.pos.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(item.pos.wall) }}
              >
                {item.kind === "dual_media" ? (
                  <>
                    <mesh geometry={geo.plateDual} material={mat.plateWhite} castShadow receiveShadow />
                    <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[-0.043, 0, 0.004]} />
                    <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[0.043, 0, 0.004]} />
                    <SocketReceptacleDetails region={region} xOffset={-0.043} geo={geo} mat={mat} />
                    {/* Right gang: Cat6 RJ45 data jack */}
                    <mesh geometry={geo.rj45Port} material={mat.slotDark} position={[0.043, 0, 0.0058]} />
                  </>
                ) : item.kind === "switch" ? (
                  <>
                    <mesh geometry={geo.plate86} material={mat.plateWhite} castShadow receiveShadow />
                    <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[0, 0, 0.004]} />
                    <mesh
                      geometry={geo.rocker}
                      material={mat.rockerWhite}
                      position={[0, 0, 0.006]}
                      rotation={[0.045, 0, 0]}
                    />
                    <mesh geometry={geo.rockerGroove} material={mat.groove} position={[0, -0.022, 0.008]} />
                    {item.smartNeutral && (
                      <mesh geometry={geo.ledBar} material={mat.smartLed} position={[0, 0.024, 0.0085]} />
                    )}
                  </>
                ) : item.kind === "thermostat" ? (
                  <>
                    <mesh geometry={geo.plate86} material={mat.plateWhite} castShadow receiveShadow />
                    <mesh geometry={geo.thermoScreen} material={mat.oledBg} position={[0, 0.008, 0.0052]} />
                    <mesh geometry={geo.thermoReadout} material={mat.cyanLed} position={[0, 0.010, 0.0072]} />
                    <mesh geometry={geo.rockerGroove} material={mat.groove} position={[0, -0.026, 0.0055]} />
                  </>
                ) : item.kind === "data" ? (
                  <>
                    <mesh geometry={geo.plate86} material={mat.plateWhite} castShadow receiveShadow />
                    <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[0, 0, 0.004]} />
                    <mesh geometry={geo.rj45Port} material={mat.slotDark} position={[0, 0, 0.0058]} />
                  </>
                ) : (
                  <>
                    <mesh geometry={geo.plate86} material={mat.plateWhite} castShadow receiveShadow />
                    <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[0, 0, 0.004]} />
                    <SocketReceptacleDetails region={region} geo={geo} mat={mat} />
                    {item.wetCover && (
                      <group position={[0, 0.002, 0.016]}>
                        <mesh geometry={geo.ip44Hood} material={mat.ip44Glass} />
                        <mesh geometry={geo.ip44Hinge} material={mat.plateWhite} position={[0, 0.048, -0.011]} />
                      </group>
                    )}
                  </>
                )}
              </group>
            );
          })}

          {/* Flush Matte-White Strong-Power DB Panel (强电配电箱) */}
          {dbPlacement && dbPlacement.y + 0.14 <= effectiveH && (
            <group
              name="mep-finished-db-panel"
              position={[dbPlacement.x, dbPlacement.y, dbPlacement.z]}
              rotation={[0, dbPlacement.rotY, 0]}
              userData={{ mepWallFade: getWallFadeMeta(dbPlacement.wall) }}
            >
              <mesh geometry={geo.dbFrame} material={mat.panelFrame} castShadow receiveShadow />
              <mesh geometry={geo.dbDoor} material={mat.panelBody} position={[0, 0, 0.0075]} receiveShadow />
              <mesh geometry={geo.dbLatch} material={mat.acTrim} position={[0.155, 0, 0.011]} />
              <mesh geometry={geo.ledBar} material={mat.slotDark} position={[-0.135, 0.098, 0.0108]} />
            </group>
          )}

          {/* Flush Matte-White Weak-Current Box (弱电箱) */}
          {netPlacement && netPlacement.y + 0.12 <= effectiveH && (
            <group
              name="mep-finished-net-box"
              position={[netPlacement.x, netPlacement.y, netPlacement.z]}
              rotation={[0, netPlacement.rotY, 0]}
              userData={{ mepWallFade: getWallFadeMeta(netPlacement.wall) }}
            >
              <mesh geometry={geo.netFrame} material={mat.panelFrame} castShadow receiveShadow />
              <mesh geometry={geo.netDoor} material={mat.panelBody} position={[0, 0, 0.0065]} receiveShadow />
              <mesh geometry={geo.dbLatch} material={mat.acTrim} position={[0.126, 0, 0.010]} />
            </group>
          )}

          {/* Wall-Mounted Split / Multi-Split AC Indoor Units */}
          {splitAcUnits.map((ac) => {
            if (ac.y + 0.14 > effectiveH) return null;
            return (
              <group
                key={ac.id}
                name={ac.id}
                position={[ac.x, ac.y, ac.z]}
                rotation={[0, ac.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(ac.wall) }}
              >
                <mesh geometry={geo.acBody} material={mat.acWhite} castShadow receiveShadow />
                <mesh geometry={geo.acTopTrim} material={mat.plateBezel} position={[0, 0.142, -0.01]} />
                <mesh geometry={geo.acVent} material={mat.grilleBlack} position={[0, -0.105, 0.102]} rotation={[0.25, 0, 0]} />
                <mesh geometry={geo.acLine} material={mat.acTrim} position={[0, -0.055, 0.106]} />
                <mesh geometry={geo.acLed} material={mat.cyanLed} position={[0.34, 0.025, 0.106]} />
              </group>
            );
          })}

          {/* SG HDB Surface PVC Trunking (strictly driven by electrical.settings.install === "trunking") */}
          {isTrunking && trunkRuns.length > 0 && (
            <group name="mep-finished-pvc-trunking">
              {trunkRuns.map((tr) => (
                <mesh
                  key={tr.id}
                  geometry={geo.unitBox}
                  material={mat.pvcTrunk}
                  position={[tr.x, tr.y, tr.z]}
                  rotation={[0, tr.rotY, 0]}
                  scale={[tr.w, tr.h, tr.d]}
                  userData={{ mepWallFade: getWallFadeMeta(tr.wall) }}
                  receiveShadow
                />
              ))}
            </group>
          )}

          {/* Wall-Mounted Storage / Instant Water Heater */}
          {waterHeaters.map((wh) => {
            if (wh.pos.y + 0.18 > effectiveH) return null;
            return (
              <group
                key={`wh-${wh.id}`}
                name={`mep-finished-wh-${wh.id}`}
                position={[wh.pos.x, wh.pos.y, wh.pos.z]}
                rotation={[0, wh.pos.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(wh.pos.wall) }}
              >
                {wh.mode === "storage" ? (
                  <group position={[0, 0, 0.175]}>
                    <mesh
                      geometry={geo.whTank}
                      material={mat.acWhite}
                      rotation={[0, 0, Math.PI / 2]}
                      castShadow
                      receiveShadow
                    />
                    <mesh geometry={geo.whCap} material={mat.plateBezel} position={[-0.33, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
                    <mesh geometry={geo.whCap} material={mat.plateBezel} position={[0.33, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
                    <mesh geometry={geo.whDisplay} material={mat.oledBg} position={[0, -0.02, 0.16]} />
                    <mesh geometry={geo.thermoReadout} material={mat.cyanLed} position={[0, -0.02, 0.17]} />
                    {/* Twin chrome cold/hot bottom stubs */}
                    <mesh geometry={geo.pipeStub} material={mat.chrome} position={[-0.08, -0.21, -0.04]} />
                    <mesh geometry={geo.pipeStub} material={mat.chrome} position={[0.08, -0.21, -0.04]} />
                  </group>
                ) : wh.mode === "gas" ? (
                  <group position={[0, 0, 0.08]}>
                    {/* Sleek wall-hung gas water heater cabinet + top GB 55009 forced-exhaust stainless flue */}
                    <mesh material={mat.acWhite} castShadow receiveShadow>
                      <boxGeometry args={[0.34, 0.54, 0.15]} />
                    </mesh>
                    <mesh geometry={geo.whGlass} material={mat.oledBg} position={[0, 0.06, 0.078]} />
                    <mesh geometry={geo.thermoReadout} material={mat.cyanLed} position={[0, 0.06, 0.082]} />
                    {/* Top stainless forced-exhaust flue */}
                    <mesh material={mat.brushedSteel} position={[0, 0.36, -0.01]}>
                      <cylinderGeometry args={[0.032, 0.032, 0.22, 12]} />
                    </mesh>
                    {/* Bottom cold, hot, green gas, and optional orange zero-cold-water stubs */}
                    <mesh geometry={geo.pipeStub} material={mat.hotRing} position={[-0.09, -0.32, -0.02]} />
                    <mesh geometry={geo.pipeStub} material={mat.gasRing} position={[-0.02, -0.32, -0.02]} />
                    <mesh geometry={geo.pipeStub} material={mat.coldRing} position={[0.05, -0.32, -0.02]} />
                    {wh.zeroCold && (
                      <mesh geometry={geo.pipeStub} material={mat.recircRing} position={[0.11, -0.32, -0.02]} />
                    )}
                  </group>
                ) : (
                  <group position={[0, 0, 0.05]}>
                    <mesh geometry={geo.whInstant} material={mat.acWhite} castShadow receiveShadow />
                    <mesh geometry={geo.whGlass} material={mat.oledBg} position={[0, 0.04, 0.049]} />
                    <mesh geometry={geo.thermoReadout} material={mat.cyanLed} position={[0, 0.04, 0.053]} />
                    <mesh geometry={geo.pipeStub} material={mat.chrome} position={[-0.05, -0.22, -0.01]} />
                    <mesh geometry={geo.pipeStub} material={mat.chrome} position={[0.05, -0.22, -0.01]} />
                  </group>
                )}
              </group>
            );
          })}

          {/* Chrome Washing-Machine Tap */}
          {washerTaps.map((wt) => {
            if (wt.pos.y + 0.05 > effectiveH) return null;
            return (
              <group
                key={`washer-tap-${wt.id}`}
                position={[wt.pos.x, wt.pos.y, wt.pos.z]}
                rotation={[0, wt.pos.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(wt.pos.wall) }}
              >
                <mesh geometry={geo.valveFlange} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.004]} />
                <mesh geometry={geo.tapSpout} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.048]} />
                <mesh geometry={geo.tapLever} material={mat.chrome} position={[0, 0.018, 0.036]} />
                <mesh geometry={geo.valveRing} material={mat.coldRing} position={[0, 0, 0.012]} />
              </group>
            );
          })}

          {/* Under-Sink / Vanity / Toilet Chrome Angle Valves */}
          {angleValves.map((av) => {
            if (av.pos.y + 0.04 > effectiveH) return null;
            return (
              <group
                key={`angle-valve-${av.id}`}
                position={[av.pos.x, av.pos.y, av.pos.z]}
                rotation={[0, av.pos.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(av.pos.wall) }}
              >
                {/* Cold angle valve (right) */}
                <group position={[av.hasHot ? 0.075 : 0, 0, 0]}>
                  <mesh geometry={geo.valveFlange} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.004]} />
                  <mesh geometry={geo.valveBody} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.024]} />
                  <mesh geometry={geo.valveRing} material={mat.coldRing} position={[0, 0, 0.011]} />
                </group>
                {/* Hot angle valve (left — GB left-hot / right-cold 150mm spacing) */}
                {av.hasHot && (
                  <group position={[-0.075, 0, 0]}>
                    <mesh geometry={geo.valveFlange} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.004]} />
                    <mesh geometry={geo.valveBody} material={mat.chrome} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.024]} />
                    <mesh geometry={geo.valveRing} material={mat.hotRing} position={[0, 0, 0.011]} />
                  </group>
                )}
              </group>
            );
          })}
          {/* Slim 86-Type Wall-Plate PoE APs & FTTR Optical Sub-APs (from Whole-Home Networking Planner) */}
          {wifiWallAps.map((ap) => {
            if (ap.pos.y + 0.05 > effectiveH) return null;
            return (
              <group
                key={`wifi-wall-ap-${ap.id}`}
                name={`mep-finished-wifi-ap-${ap.id}`}
                position={[ap.pos.x, ap.pos.y, ap.pos.z]}
                rotation={[0, ap.pos.rotY, 0]}
                userData={{ mepWallFade: getWallFadeMeta(ap.pos.wall) }}
              >
                <mesh geometry={geo.plate86} material={mat.acWhite} castShadow receiveShadow />
                <mesh geometry={geo.bezel86} material={mat.plateBezel} position={[0, 0, 0.0045]} />
                {/* Status LED strip (cyan for FTTR / PoE AP) + bottom RJ45 pass-through */}
                <mesh geometry={geo.ledBar} material={ap.isFiber ? mat.cyanLed : mat.smartLed} position={[0, 0.024, 0.007]} />
                <mesh geometry={geo.rj45Port} material={mat.slotDark} position={[0, -0.022, 0.0065]} />
              </group>
            );
          })}

          {/* Subtle Amber Warning Rings at Blocked Outlet Positions */}
          {conflictMarkers.length > 0 && (
            <group name="mep-conflict-badges">
              {conflictMarkers.map((cm) => {
                if (cm.y + 0.06 > effectiveH) return null;
                return (
                  <group
                    key={cm.id}
                    position={[cm.x, cm.y, cm.z]}
                    rotation={[0, cm.rotY, 0]}
                    userData={cm.wall ? { mepWallFade: getWallFadeMeta(cm.wall) } : undefined}
                  >
                    <mesh geometry={geo.conflictRing} material={mat.conflictAmber} />
                    <mesh geometry={geo.conflictPin} material={mat.conflictAmber} position={[0, 0.008, 0.004]} />
                    <mesh geometry={geo.conflictDot} material={mat.conflictAmber} position={[0, -0.022, 0.004]} />
                  </group>
                );
              })}
            </group>
          )}
        </group>
      )}

      {/* Ceiling Terminals (visible when ceilings are shown: Walk, 720° Panorama, or Step 4 ceiling preview) */}
      {showCeiling && (
        <group name="mep-finished-ceiling-terminals">
          {/* Ducted AC Matte-Black Linear Supply & Return Diffuser Grilles flush on 3D AC Soffit */}
          {ceilingInfo.ductedSoffits.map(({ roomId, soffit }) => {
            const ang = Math.atan2(soffit.b.z - soffit.a.z, soffit.b.x - soffit.a.x);
            const rotY = Math.atan2(soffit.inward.x, soffit.inward.z);
            const midWallX = (soffit.a.x + soffit.b.x) / 2;
            const midWallZ = (soffit.a.z + soffit.b.z) / 2;
            const grilleLen = soffit.grilleLengthM;
            const frontFaceX = midWallX + soffit.inward.x * (soffit.depthM + 0.003);
            const frontFaceZ = midWallZ + soffit.inward.z * (soffit.depthM + 0.003);
            const frontY = soffit.grilleY + Math.min(0.11, soffit.dropMm / 2000);
            return (
              <group key={`duct-grille-${roomId}`} name={`ducted-ac-grille-${roomId}`}>
                {/* Recessed linear return grille on the soffit underside (1.15 × 0.13 m) */}
                <group position={[soffit.grilleCenter.x, soffit.grilleY - 0.003, soffit.grilleCenter.z]} rotation={[0, -ang, 0]}>
                  <mesh geometry={geo.unitBox} material={mat.grilleBlack} scale={[grilleLen, 0.006, 0.13]} />
                  <mesh geometry={geo.unitBox} material={mat.grilleVane} position={[0, -0.0035, -0.032]} scale={[grilleLen - 0.04, 0.003, 0.014]} />
                  <mesh geometry={geo.unitBox} material={mat.grilleVane} position={[0, -0.0035, 0]} scale={[grilleLen - 0.04, 0.003, 0.014]} />
                  <mesh geometry={geo.unitBox} material={mat.grilleVane} position={[0, -0.0035, 0.032]} scale={[grilleLen - 0.04, 0.003, 0.014]} />
                </group>
                {/* Linear supply diffuser grille on the vertical room-facing soffit fascia */}
                <group position={[frontFaceX, frontY, frontFaceZ]} rotation={[0, rotY, 0]}>
                  <mesh geometry={geo.unitBox} material={mat.grilleBlack} scale={[grilleLen, 0.12, 0.008]} />
                  <mesh geometry={geo.unitBox} material={mat.grilleVane} position={[0, 0.025, 0.004]} scale={[grilleLen - 0.04, 0.012, 0.004]} />
                  <mesh geometry={geo.unitBox} material={mat.grilleVane} position={[0, -0.025, 0.004]} scale={[grilleLen - 0.04, 0.012, 0.004]} />
                </group>
              </group>
            );
          })}

          {/* Bathroom Exhaust Fan / Bath Heater, Ceiling PoE AP Disc, Balcony Electric Drying Rack */}
          {ceilingTerminals.map(({ pt, mountY }) => {
            if (pt.device === "fan") {
              return (
                <group key={`ceil-fan-${pt.id}`} position={[pt.at.x, mountY - 0.011, pt.at.z]}>
                  <mesh geometry={geo.fanBody} material={mat.acWhite} />
                  {[-0.08, -0.04, 0, 0.04, 0.08].map((dz) => (
                    <mesh key={dz} geometry={geo.fanSlat} material={mat.grilleBlack} position={[0, -0.012, dz]} />
                  ))}
                  <mesh geometry={geo.ledBar} material={mat.smartLed} position={[0.11, -0.012, 0.11]} />
                </group>
              );
            }
            if (pt.device === "ap") {
              return (
                <group key={`ceil-ap-${pt.id}`} position={[pt.at.x, mountY - 0.012, pt.at.z]}>
                  <mesh geometry={geo.apDisc} material={mat.acWhite} />
                  <mesh geometry={geo.apRing} material={mat.cyanLed} position={[0, -0.013, 0]} rotation={[Math.PI / 2, 0, 0]} />
                </group>
              );
            }
            // Electric drying rack
            return (
              <group key={`ceil-rack-${pt.id}`} position={[pt.at.x, mountY - 0.02, pt.at.z]}>
                <mesh geometry={geo.rackBar} material={mat.brushedSteel} />
                <mesh geometry={geo.rackRod} material={mat.chrome} position={[0, -0.024, -0.08]} rotation={[0, 0, Math.PI / 2]} />
                <mesh geometry={geo.rackRod} material={mat.chrome} position={[0, -0.024, 0.08]} rotation={[0, 0, Math.PI / 2]} />
              </group>
            );
          })}

          {/* Sleek White Circular Ceiling PoE AP / FTTR Discs (Whole-Home Networking Planner) */}
          {wifiCeilingAps.map(({ node, mountY }) => (
            <group key={`wifi-ceil-ap-${node.id}`} name={`mep-finished-wifi-ceil-${node.id}`} position={[node.x, mountY - 0.012, node.z]}>
              <mesh geometry={geo.apDisc} material={mat.acWhite} />
              <mesh geometry={geo.apRing} material={mat.cyanLed} position={[0, -0.013, 0]} rotation={[Math.PI / 2, 0, 0]} />
            </group>
          ))}
        </group>
      )}
    </group>
  );
});

export default MepFinishedTerminals3D;
