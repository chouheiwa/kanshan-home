"use client";

// GB Template-Site 3D BIM MEP Renderer (`Item #166 + #171`):
// - Strong-power multi-conduit arterial corridor highway (8–14 independent Ø20mm red PVC conduits, 30–32mm pitch)
// - Weak-current strict GB star topology (3–6+ dedicated Ø20mm sapphire-blue PVC conduits direct to NET box, >=150mm isolation)
// - Dedicated overhead lighting circuits in engineering yellow/amber PVC (Ø20mm #F59E0B at ceiling - 0.06m)
// - Multi-conduit galvanized gang pipe straps (every 800mm with twin mounting screws) + single-pipe clamp rings
// - Twin cold/hot PPR ceiling hangers (every 600mm) + Left-Hot/Right-Cold 150mm dual female-threaded elbows
// - One-click whole-home dry-zone bifilar spiral UFH overlay (y=0.032m PE-RT Ø20 warm orange + silver grid foil underlay + 3D brass manifold)
// - 3D raised crossing bridge arch (+25–36mm) + centered 300mm metallic silver aluminum-foil EMI shield
// - Single-circuit / star-data / lighting / UFH isolation (0.12 dimming) + smooth `useFrame` glowing flow pulse particles
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Html } from "@react-three/drei";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { ElecPoint } from "@/lib/home/electric/fixtures";
import { CLASS_COLOUR, CLASS_LABEL, DEVICE_LABEL } from "@/lib/home/electric/labels";
import type { Circuit, ElectricalPlan } from "@/lib/home/electric/plan";
import type { P3 } from "@/lib/home/electric/routing";
import { project, toSegment, wallAt, wallIndex } from "@/lib/home/electric/walls";
import { maxSafeBoxWidthAt } from "@/lib/home/mep/wallSpans";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { LevelsSettings, LevelViewMode } from "@/lib/home/levels/types";
import type { MepFurnitureConflict } from "@/lib/home/mep/conflicts";
import { detectMepCrossings, type MepCrossing, type MepVerticalRiser } from "@/lib/home/mep/crossings";
import {
  assignParallelConduitLanes,
  buildCrossingBridgeData,
  buildGangPipeStraps,
  buildSmoothRouteBundle,
  buildTwinPprHangers,
  computeDrainFittings,
  computeDualWaterOutlets,
  computeWallBoxPoses,
  filterSingleClampsOutsideGangs,
  getPipeSpec,
  selectDefaultHeightRulerTargets,
  type DrainFittingDetail,
  type DualWaterOutlet,
  type GangPipeStrap,
  type HeightRulerTarget,
  type MepRawRouteInput,
  type MepRouteSystem,
  type PipeClampTransform,
  type PowerConduitStyle,
  type TwinPprHanger,
} from "@/lib/home/mep/parallelRouting";
import type { PlumbFixture } from "@/lib/home/plumbing/fixtures";
import { PLUMB_KIND_LABEL } from "@/lib/home/plumbing/labels";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { Floorplan, I18n, Lang, MepRegionCode } from "@/lib/home/types";
import { computeLevelRenderOffsetY } from "./OpeningsLevelsMeshes";

export type MepVisibleSystems = {
  power: boolean;
  lighting: boolean;
  data: boolean;
  cold: boolean;
  hot: boolean;
  drain: boolean;
  heating: boolean;
  hvac: boolean;
};

export const DEFAULT_MEP_VISIBLE: MepVisibleSystems = {
  power: true,
  lighting: true,
  data: true,
  cold: true,
  hot: true,
  drain: true,
  heating: true,
  hvac: true,
};

// ---------------- X-Ray Ghost Context & Wrapper ----------------

export type MepGhostState = {
  xrayGhost: boolean;
  rawXrayMode: boolean;
  ghostOpacity: number;
};

export const MepGhostContext = createContext<MepGhostState>({
  xrayGhost: false,
  rawXrayMode: false,
  ghostOpacity: 0.18,
});

export function useMepGhost(): MepGhostState {
  return useContext(MepGhostContext);
}

type SavedMatState = {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  wireframe: boolean;
};

const NOOP_RAYCAST: THREE.Object3D["raycast"] = () => {};

/**
 * Cleanly ghosts furniture, cabinets, and ceilings in X-Ray mode.
 * In `rawXrayMode` (毛坯 X 光专场模式), furniture drops to 0.08 faint non-blocking ghost
 * (`disableRaycast = true`) so conduits/86 boxes are 100% crisp and clickable without obstruction.
 */
export function XrayGhostWrapper({
  active,
  opacity = 0.18,
  disableRaycast = false,
  wireframe = false,
  children,
}: {
  active: boolean;
  opacity?: number;
  disableRaycast?: boolean;
  wireframe?: boolean;
  children: ReactNode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const savedMats = useRef<WeakMap<THREE.Material, SavedMatState>>(new WeakMap());
  const savedShadows = useRef<WeakMap<THREE.Object3D, boolean>>(new WeakMap());
  const savedRaycasts = useRef<WeakMap<THREE.Object3D, THREE.Object3D["raycast"]>>(new WeakMap());
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const grp = groupRef.current;
    if (!grp) return;

    const applyToMaterial = (mat: THREE.Material) => {
      const m = mat as THREE.MeshStandardMaterial;
      if (active) {
        if (!savedMats.current.has(mat)) {
          savedMats.current.set(mat, {
            transparent: Boolean(m.transparent),
            opacity: typeof m.opacity === "number" ? m.opacity : 1,
            depthWrite: m.depthWrite !== undefined ? Boolean(m.depthWrite) : true,
            wireframe: Boolean(m.wireframe),
          });
        }
        const orig = savedMats.current.get(mat)!;
        m.transparent = true;
        m.opacity = Math.min(orig.opacity, opacity);
        m.depthWrite = false;
        if ("wireframe" in m) m.wireframe = wireframe ? true : orig.wireframe;
        m.needsUpdate = true;
      } else {
        const orig = savedMats.current.get(mat);
        if (orig) {
          m.transparent = orig.transparent;
          m.opacity = orig.opacity;
          m.depthWrite = orig.depthWrite;
          if ("wireframe" in m) m.wireframe = orig.wireframe;
          m.needsUpdate = true;
          savedMats.current.delete(mat);
        }
      }
    };

    grp.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (active) {
        if (!savedShadows.current.has(obj)) savedShadows.current.set(obj, mesh.castShadow);
        mesh.castShadow = false;
        if (disableRaycast) {
          if (!savedRaycasts.current.has(obj)) savedRaycasts.current.set(obj, obj.raycast);
          obj.raycast = NOOP_RAYCAST;
        } else if (savedRaycasts.current.has(obj)) {
          obj.raycast = savedRaycasts.current.get(obj)!;
          savedRaycasts.current.delete(obj);
        }
      } else {
        if (savedShadows.current.has(obj)) {
          mesh.castShadow = savedShadows.current.get(obj)!;
          savedShadows.current.delete(obj);
        }
        if (savedRaycasts.current.has(obj)) {
          obj.raycast = savedRaycasts.current.get(obj)!;
          savedRaycasts.current.delete(obj);
        }
      }
      if (Array.isArray(mesh.material)) {
        for (const mat of mesh.material) applyToMaterial(mat);
      } else {
        applyToMaterial(mesh.material);
      }
    });
    invalidate();
  }, [active, opacity, disableRaycast, wireframe, children, invalidate]);

  return <group ref={groupRef}>{children}</group>;
}

// ---------------- Shared Geometry Matrix Builders ----------------

const UP = new THREE.Vector3(0, 1, 0);

function segmentMatrix(a: P3, b: P3, radius: number): THREE.Matrix4 | null {
  const va = new THREE.Vector3(a.x, a.y, a.z);
  const vb = new THREE.Vector3(b.x, b.y, b.z);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  if (len < 0.003 || !Number.isFinite(len)) return null;
  const mid = va.add(vb).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  return new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(radius, len, radius));
}

function clampMatrix(c: PipeClampTransform, thickness = 0.018, radScale = 1.44): THREE.Matrix4 | null {
  const dir = new THREE.Vector3(c.dir.x, c.dir.y, c.dir.z);
  if (dir.lengthSq() < 1e-6) return null;
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  const r = c.radiusM * radScale;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z),
    quat,
    new THREE.Vector3(r, thickness, r),
  );
}

function jointSphereMatrix(p: P3, radius: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p.x, p.y, p.z),
    new THREE.Quaternion(),
    new THREE.Vector3(radius, radius, radius),
  );
}

function buildFlowChevrons(segments: { a: P3; b: P3; radius: number }[], spacingM = 0.85): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  for (const s of segments) {
    const va = new THREE.Vector3(s.a.x, s.a.y, s.a.z);
    const vb = new THREE.Vector3(s.b.x, s.b.y, s.b.z);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    if (len < 0.25) continue;
    const u = dir.clone().normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(UP, u);
    const count = Math.max(1, Math.floor(len / spacingM));
    for (let k = 1; k <= count; k++) {
      const t = k / (count + 1);
      const pos = va.clone().lerp(vb, t);
      const scale = Math.max(0.022, s.radius * 1.85);
      out.push(new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(scale, scale * 1.55, scale)));
    }
  }
  return out;
}

const InstancedBatch = memo(function InstancedBatch({
  geometry,
  color,
  matrices,
  opacity = 1,
  emissiveIntensity = 0.22,
  metalness = 0.16,
  roughness = 0.38,
  toneMapped = true,
  onClick,
  onHoverIndex,
  onClickIndex,
}: {
  geometry: THREE.BufferGeometry;
  color: string;
  matrices: THREE.Matrix4[];
  opacity?: number;
  emissiveIntensity?: number;
  metalness?: number;
  roughness?: number;
  toneMapped?: boolean;
  onClick?: () => void;
  onHoverIndex?: (index: number | null) => void;
  onClickIndex?: (index: number) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);

  if (!matrices.length) return null;
  const transparent = opacity < 0.99;
  const handleClick =
    onClick || onClickIndex
      ? (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (onClickIndex && typeof e.instanceId === "number") onClickIndex(e.instanceId);
          onClick?.();
        }
      : undefined;
  const handlePointerOver = onHoverIndex
    ? (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (typeof e.instanceId === "number") onHoverIndex(e.instanceId);
      }
    : undefined;
  const handlePointerMove = onHoverIndex
    ? (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (typeof e.instanceId === "number") onHoverIndex(e.instanceId);
      }
    : undefined;
  const handlePointerOut = onHoverIndex
    ? (e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        onHoverIndex(null);
      }
    : undefined;

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, undefined, matrices.length]}
      frustumCulled={false}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerMove={handlePointerMove}
      onPointerOut={handlePointerOut}
    >
      <meshStandardMaterial
        key={transparent ? "t" : "o"}
        color={color}
        emissive={color}
        emissiveIntensity={transparent ? emissiveIntensity * 0.2 : emissiveIntensity}
        metalness={metalness}
        roughness={roughness}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
        toneMapped={toneMapped}
      />
    </instancedMesh>
  );
});

// ---------------- Animated Flow Pulse Particles (useFrame, respects prefers-reduced-motion) ----------------

type PolylineSample = {
  pts: P3[];
  cumLen: number[];
  totalLen: number;
};

function samplePolylineAt(poly: PolylineSample, distM: number): P3 {
  const d = Math.max(0, Math.min(poly.totalLen, distM));
  for (let i = 1; i < poly.cumLen.length; i++) {
    if (d <= poly.cumLen[i] || i === poly.cumLen.length - 1) {
      const segLen = Math.max(1e-5, poly.cumLen[i] - poly.cumLen[i - 1]);
      const t = Math.max(0, Math.min(1, (d - poly.cumLen[i - 1]) / segLen));
      const a = poly.pts[i - 1];
      const b = poly.pts[i];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      };
    }
  }
  return poly.pts[0];
}

const AnimatedFlowPulses = memo(function AnimatedFlowPulses({
  polylines,
  color,
  radiusM,
}: {
  polylines: P3[][];
  color: string;
  radiusM: number;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const phaseRef = useRef(0);
  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const prepared = useMemo(() => {
    const polys: PolylineSample[] = [];
    for (const pts of polylines) {
      if (pts.length < 2) continue;
      const cumLen: number[] = [0];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z);
        cumLen.push(total);
      }
      if (total >= 0.18) polys.push({ pts, cumLen, totalLen: total });
    }
    const spacing = 0.65;
    const particles: Array<{ polyIdx: number; offsetM: number }> = [];
    polys.forEach((p, polyIdx) => {
      const n = Math.max(1, Math.min(14, Math.floor(p.totalLen / spacing)));
      for (let k = 0; k < n; k++) {
        particles.push({ polyIdx, offsetM: (k / n) * p.totalLen });
      }
    });
    return { polys, particles };
  }, [polylines]);

  const beadGeo = useMemo(() => new THREE.SphereGeometry(1, 10, 10), []);
  useEffect(() => () => beadGeo.dispose(), [beadGeo]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const beadR = Math.max(0.022, radiusM * 1.78);

  // Initial static placement (also serves prefers-reduced-motion)
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || !prepared.particles.length) return;
    prepared.particles.forEach((pt, idx) => {
      const poly = prepared.polys[pt.polyIdx];
      const pos = samplePolylineAt(poly, pt.offsetM);
      dummy.position.set(pos.x, pos.y, pos.z);
      dummy.scale.set(beadR, beadR, beadR);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [prepared, beadR, dummy, invalidate]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh || !prepared.particles.length || reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    phaseRef.current += dt * 0.92; // 0.92 m/s crisp smooth flow velocity
    const pulse = 1 + Math.sin(phaseRef.current * 4.5) * 0.15;

    for (let i = 0; i < prepared.particles.length; i++) {
      const pt = prepared.particles[i];
      const poly = prepared.polys[pt.polyIdx];
      const dist = (pt.offsetM + phaseRef.current) % poly.totalLen;
      const pos = samplePolylineAt(poly, dist);
      dummy.position.set(pos.x, pos.y, pos.z);
      const r = beadR * pulse;
      dummy.scale.set(r, r, r);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    invalidate();
  });

  if (!prepared.particles.length) return null;

  return (
    <instancedMesh
      ref={meshRef}
      name="mep-flow-pulses"
      args={[beadGeo, undefined, prepared.particles.length]}
      frustumCulled={false}
    >
      <meshStandardMaterial
        color="#FFFFFF"
        emissive={color}
        emissiveIntensity={2.1}
        roughness={0.1}
        metalness={0.1}
        toneMapped={false}
      />
    </instancedMesh>
  );
});

// ---------------- Hover / Click Node Tooltips & Ceiling Assemblies ----------------

type MepTooltipInfo = {
  id: string;
  title: string;
  subtitle?: string;
  color: string;
  pos: [number, number, number];
  circuitId?: string;
  pointId?: string;
};

const FALLBACK_ROOM_NAMES: Record<string, I18n> = {
  living: { en: "Living / Dining", "zh-Hans": "客餐厅", "zh-Hant": "客飯廳", ja: "リビング・ダイニング" },
  dining: { en: "Dining", "zh-Hans": "餐厅", "zh-Hant": "餐廳", ja: "ダイニング" },
  kitchen: { en: "Kitchen", "zh-Hans": "厨房", "zh-Hant": "廚房", ja: "キッチン" },
  master: { en: "Master bedroom", "zh-Hans": "主卧", "zh-Hant": "主人房", ja: "主寝室" },
  bed2: { en: "Bedroom 2", "zh-Hans": "次卧", "zh-Hant": "睡房二", ja: "寝室2" },
  bed3: { en: "Bedroom 3", "zh-Hans": "卧室三", "zh-Hant": "睡房三", ja: "寝室3" },
  bedroom: { en: "Bedroom", "zh-Hans": "卧室", "zh-Hant": "睡房", ja: "寝室" },
  bath: { en: "Bathroom", "zh-Hans": "卫生间", "zh-Hant": "浴室", ja: "浴室" },
  bath2: { en: "Bathroom 2", "zh-Hans": "客卫", "zh-Hant": "浴室二", ja: "浴室2" },
  bathroom: { en: "Bathroom", "zh-Hans": "卫生间", "zh-Hant": "浴室", ja: "浴室" },
  yard: { en: "Service yard", "zh-Hans": "工作露台", "zh-Hant": "工作露台", ja: "サービスヤード" },
  balcony: { en: "Balcony", "zh-Hans": "阳台", "zh-Hant": "露台", ja: "バルコニー" },
  hall: { en: "Hallway", "zh-Hans": "走廊", "zh-Hant": "走廊", ja: "廊下" },
  study: { en: "Study", "zh-Hans": "书房", "zh-Hant": "書房", ja: "書斎" },
  laundry: { en: "Laundry", "zh-Hans": "家政间", "zh-Hant": "家政間", ja: "ランドリー" },
  genkan: { en: "Entry", "zh-Hans": "玄关", "zh-Hant": "玄關", ja: "玄関" },
};

function resolveRoomLabel(
  roomId: string,
  lang: Lang,
  explicitName?: I18n,
  roomNameMap?: Map<string, I18n>,
): string {
  if (explicitName?.[lang]) return explicitName[lang];
  const mapped = roomNameMap?.get(roomId);
  if (mapped?.[lang]) return mapped[lang];
  const normalized = roomId.toLowerCase().replace(/^(?:f\d+|b\d+|l\d+)[-_]/, "");
  const exact = FALLBACK_ROOM_NAMES[normalized];
  if (exact) return exact[lang];
  for (const [key, val] of Object.entries(FALLBACK_ROOM_NAMES)) {
    if (normalized.includes(key)) return val[lang];
  }
  return roomId;
}

function circuitGbSpec(circuit: Circuit): { code: string; spec: string } {
  const num = circuit.id.replace(/^C/i, "");
  const isLighting = circuit.cls === "lighting";
  const prefix = isLighting ? "WL" : "WX";
  const hasFloorRun = circuit.segments.some(
    (s) => Math.abs(s.a.y - s.b.y) < 0.02 && Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) > 0.2 && s.a.y <= 0.15,
  );
  const lay = isLighting || !hasFloorRun ? "CE" : "FC";
  return {
    code: `${prefix}${num}`,
    spec: `BV-3×${circuit.cableMm2} PVC20-${lay}`,
  };
}

function buildElecTooltip(
  pt: ElecPoint,
  lang: Lang,
  circuitById: Map<string, Circuit>,
  roomNameMap: Map<string, I18n>,
  powerColor: string,
  conduitY?: number,
): MepTooltipInfo {
  const room = resolveRoomLabel(pt.roomId, lang, pt.roomName, roomNameMap);
  const circuit = pt.circuitId ? circuitById.get(pt.circuitId) : undefined;
  const color = pt.cls === "data" ? "#2563EB" : pt.cls === "lighting" ? "#F59E0B" : powerColor;
  const deviceLabel =
    pt.device === "light"
      ? lang === "zh-Hans"
        ? "吸顶灯位"
        : lang === "zh-Hant"
          ? "吸頂燈位"
          : lang === "ja"
            ? "ダウンライト"
            : "Downlight"
      : DEVICE_LABEL[pt.device][lang];
  const baseName = lang === "en" ? `${room} ${deviceLabel}` : `${room}${deviceLabel}`;

  if (pt.cls === "data") {
    const title =
      lang === "en"
        ? `${baseName} · TD Cat6 Ø20 Blue PVC`
        : lang === "ja"
          ? `${baseName} · TD Cat6 弱電`
          : `${baseName} · TD 弱电 · Ø20mm 蓝 PVC`;
    const subtitle =
      pt.mount === "ceiling" && conduitY !== undefined
        ? lang === "en"
          ? `Ceiling conduit H=${conduitY.toFixed(2)}m ↓ AP H=${Math.round(pt.h * 1000)}mm`
          : `八角盒下引 · 顶管 H=${conduitY.toFixed(2)}m ↓ H=${Math.round(pt.h * 1000)}mm`
        : `86 蓝暗盒 · H=${Math.round(pt.h * 1000)}mm`;
    return {
      id: `elec-${pt.id}`,
      title,
      subtitle,
      color,
      pos: [pt.at.x, pt.h + (pt.mount === "ceiling" ? 0.14 : 0.13), pt.at.z],
      circuitId: "DATA",
      pointId: pt.id,
    };
  }

  const clsLabel = circuit?.label?.[lang] ?? CLASS_LABEL[pt.cls][lang];
  const gb = circuit ? circuitGbSpec(circuit) : null;
  const titleParts = [baseName];
  if (circuit && gb) {
    titleParts.push(`${gb.code} (${circuit.id} ${clsLabel})`);
    titleParts.push(gb.spec);
  } else {
    titleParts.push(clsLabel);
  }
  const subParts: string[] = [];
  if (pt.mount === "ceiling" && conduitY !== undefined) {
    subParts.push(
      lang === "en"
        ? `Octagonal Box Drop · Conduit ${conduitY.toFixed(2)}m ↓ Lamp ${Math.round(pt.h * 1000)}mm`
        : `八角盒下引 · 顶管 H=${conduitY.toFixed(2)}m ↓ H=${Math.round(pt.h * 1000)}mm`,
    );
  } else {
    subParts.push(`86 暗盒 · H=${Math.round(pt.h * 1000)}mm`);
  }
  if (circuit) subParts.push(`C${circuit.breakerA}`);
  if (pt.loadW > 0) subParts.push(`${pt.loadW}W`);
  if (pt.neutral) subParts.push(lang === "en" ? "Neutral" : "带零线");

  return {
    id: `elec-${pt.id}`,
    title: titleParts.join(" · "),
    subtitle: subParts.join(" · "),
    color,
    pos: [pt.at.x, pt.mount === "ceiling" && conduitY !== undefined ? conduitY + 0.14 : pt.h + 0.14, pt.at.z],
    circuitId: pt.circuitId,
    pointId: pt.id,
  };
}

function buildPlumbTooltip(
  fx: PlumbFixture,
  lang: Lang,
  roomNameMap: Map<string, I18n>,
  ceilingH: number,
): MepTooltipInfo {
  const room = resolveRoomLabel(fx.roomId, lang, undefined, roomNameMap);
  const kindLabel = PLUMB_KIND_LABEL[fx.kind][lang];
  const hasHot = fx.systems.includes("hot");
  const hasCold = fx.systems.includes("cold");
  const hasDrain = fx.systems.includes("drain");
  const color = hasHot ? "#EF4444" : hasCold ? "#0EA5E9" : "#64748B";
  const baseName = lang === "en" ? `${room} ${kindLabel}` : `${room}${kindLabel}`;
  const sysTags: string[] = [];
  if (hasHot) sysTags.push(lang === "en" ? "RH Hot Ø25" : "RH 热水 Ø25");
  if (hasCold) sysTags.push(lang === "en" ? "J Cold Ø25" : "J 冷水 Ø25");
  if (hasDrain) sysTags.push(lang === "en" ? "W Drain" : "W 排水");
  const subParts: string[] = [`H=${Math.round(fx.h * 1000)}mm`];
  if (hasHot && hasCold) {
    subParts.push(
      lang === "en"
        ? `Left-Hot / Right-Cold 150mm · RH ${(ceilingH - 0.22).toFixed(2)}m / J ${(ceilingH - 0.34).toFixed(2)}m`
        : `左热右冷 150mm 双联内丝弯头 · 热上冷下`,
    );
  } else if (hasDrain) {
    subParts.push(fx.kind === "toilet" ? "PVC-U Ø110 i=1.5%" : "PVC-U Ø50 存水弯 i=2.0%");
  }
  return {
    id: `plumb-${fx.id}`,
    title: `${baseName} · ${sysTags.join(" / ")}`,
    subtitle: subParts.join(" · "),
    color,
    pos: [fx.at.x, fx.h + 0.13, fx.at.z],
  };
}

function findCeilingConduitY(pt: ElecPoint, electrical: ElectricalPlan, wallH: number): number {
  const segs =
    pt.cls === "data"
      ? (electrical.dataRoute?.segments ?? [])
      : (electrical.circuits.find((c) => c.id === pt.circuitId)?.segments ?? []);
  let bestY: number | null = null;
  for (const s of segs) {
    const hDist = Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z);
    if (hDist > 0.025) continue;
    const matchEnd =
      Math.hypot(s.b.x - pt.at.x, s.b.z - pt.at.z) < 0.025 &&
      Math.abs(s.b.y - pt.h) < 0.025 &&
      s.a.y > s.b.y + 0.02;
    if (matchEnd) {
      bestY = bestY === null ? s.a.y : Math.max(bestY, s.a.y);
      continue;
    }
    const matchStart =
      Math.hypot(s.a.x - pt.at.x, s.a.z - pt.at.z) < 0.025 &&
      Math.abs(s.a.y - pt.h) < 0.025 &&
      s.b.y > s.a.y + 0.02;
    if (matchStart) {
      bestY = bestY === null ? s.b.y : Math.max(bestY, s.b.y);
    }
  }
  return bestY ?? Math.min(wallH - 0.04, pt.h + 0.115);
}

const CeilingFixtureAssembly = memo(function CeilingFixtureAssembly({
  pt,
  conduitY,
  color,
  dimmed,
  active,
  tooltip,
  region,
  isPrimaryLight,
  zh,
  onHover,
  onClick,
}: {
  pt: ElecPoint;
  conduitY: number;
  color: string;
  dimmed: boolean;
  active: boolean;
  tooltip: MepTooltipInfo;
  region?: MepRegionCode;
  isPrimaryLight?: boolean;
  zh?: boolean;
  onHover: (info: MepTooltipInfo | null) => void;
  onClick: (info: MepTooltipInfo) => void;
}) {
  const op = dimmed ? 0.12 : 1;
  const transparent = op < 0.99;
  const boxDeltaY = Math.max(0.055, conduitY - pt.h);

  return (
    <group
      name={`mep-ceiling-${pt.device}-${pt.id}`}
      position={[pt.at.x, pt.h, pt.at.z]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHover(tooltip);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHover(null);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick(tooltip);
      }}
    >
      {/* Top: Octagonal Junction Box (八角接线盒) */}
      <group position={[0, boxDeltaY, 0]}>
        <mesh>
          <cylinderGeometry args={[0.042, 0.042, 0.034, 8]} />
          <meshStandardMaterial
            color={active ? "#F59E0B" : color}
            emissive={active ? "#F59E0B" : color}
            emissiveIntensity={dimmed ? 0.06 : active ? 0.65 : 0.22}
            metalness={0.45}
            roughness={0.36}
            transparent={transparent}
            opacity={op}
            depthWrite={!transparent}
          />
        </mesh>
        <mesh position={[0, -0.021, 0]}>
          <cylinderGeometry args={[0.017, 0.017, 0.014, 10]} />
          <meshStandardMaterial
            color="#CBD5E1"
            metalness={0.82}
            roughness={0.24}
            transparent={transparent}
            opacity={op}
            depthWrite={!transparent}
          />
        </mesh>
      </group>

      {pt.device === "light" && region === "JP" ? (
        <group>
          <mesh position={[0, 0.014, 0]}>
            <cylinderGeometry args={[0.072, 0.078, 0.026, 20]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.3} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, -0.022, 0]}>
            <cylinderGeometry args={[0.15, 0.135, 0.024, 24]} />
            <meshStandardMaterial
              color="#FFFBEB"
              emissive="#FEF3C7"
              emissiveIntensity={dimmed ? 0.1 : active ? 1.15 : 0.42}
              roughness={0.35}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          {isPrimaryLight && (
            <EquipmentPlaque
              text={zh ? "引掛シーリング · 100V" : "Hikkake Rosette 100V"}
              bg="#0F172A"
              fg="#FDE68A"
              position={[0, -0.14, 0]}
              width={0.46}
              height={0.11}
              opacity={op}
            />
          )}
        </group>
      ) : pt.device === "light" ? (
        <group>
          <mesh position={[0, 0.024, 0]}>
            <cylinderGeometry args={[0.017, 0.021, 0.012, 12]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.78} roughness={0.26} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, 0.008, 0]}>
            <cylinderGeometry args={[0.066, 0.084, 0.022, 20]} />
            <meshStandardMaterial color="#334155" metalness={0.65} roughness={0.32} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, -0.004, 0]}>
            <cylinderGeometry args={[0.112, 0.112, 0.01, 24]} />
            <meshStandardMaterial color={active ? "#FDE68A" : "#F1F5F9"} metalness={0.42} roughness={0.26} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, -0.0105, 0]}>
            <cylinderGeometry args={[0.084, 0.084, 0.004, 20]} />
            <meshStandardMaterial
              color="#FFFBEB"
              emissive="#FDE68A"
              emissiveIntensity={dimmed ? 0.12 : active ? 1.45 : 0.82}
              roughness={0.2}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
        </group>
      ) : pt.device === "fan" ? (
        <mesh position={[0, 0.002, 0]}>
          <boxGeometry args={[0.21, 0.024, 0.21]} />
          <meshStandardMaterial color="#E2E8F0" metalness={0.35} roughness={0.34} transparent={transparent} opacity={op} depthWrite={!transparent} />
        </mesh>
      ) : pt.device === "ap" ? (
        <group>
          <mesh>
            <cylinderGeometry args={[0.09, 0.102, 0.02, 20]} />
            <meshStandardMaterial color="#F8FAFC" metalness={0.25} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, -0.011, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.052, 0.005, 8, 20]} />
            <meshStandardMaterial color="#2563EB" emissive="#3B82F6" emissiveIntensity={dimmed ? 0.1 : 1.0} transparent={transparent} opacity={op} />
          </mesh>
        </group>
      ) : (
        <mesh>
          <boxGeometry args={[0.28, 0.022, 0.1]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.55} roughness={0.3} transparent={transparent} opacity={op} depthWrite={!transparent} />
        </mesh>
      )}
    </group>
  );
});

/** Crisp floating HTML tooltip rendered ONLY when a 3D MEP node is hovered or clicked. */
function MepNodeTooltip({ info }: { info: MepTooltipInfo }) {
  return (
    <Html position={info.pos} center zIndexRange={[45, 0]} style={{ pointerEvents: "none", userSelect: "none" }}>
      <div
        data-testid="mep-3d-tooltip"
        data-node-id={info.id}
        style={{
          position: "relative",
          transform: "translateY(-58%)",
          background: "rgba(15, 23, 42, 0.94)",
          color: "#F8FAFC",
          border: "1px solid rgba(255, 255, 255, 0.22)",
          borderRadius: 10,
          padding: "7px 12px",
          boxShadow: "0 10px 26px rgba(15, 23, 42, 0.42)",
          backdropFilter: "blur(8px)",
          whiteSpace: "nowrap",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif",
          lineHeight: 1.35,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 600 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: info.color,
              boxShadow: `0 0 8px ${info.color}`,
              flexShrink: 0,
            }}
          />
          <span>{info.title}</span>
        </div>
        {info.subtitle && (
          <div style={{ fontSize: 11, color: "#CBD5E1", marginTop: 2, paddingLeft: 15 }}>
            {info.subtitle}
          </div>
        )}
      </div>
    </Html>
  );
}

/** Crisp CanvasTexture badge plaque for 3D equipment boxes & height rulers (zero DOM overhead). */
function EquipmentPlaque({
  text,
  bg,
  fg = "#FFFFFF",
  position,
  width = 0.34,
  height = 0.105,
  opacity = 1,
}: {
  text: string;
  bg: string;
  fg?: string;
  position: [number, number, number];
  width?: number;
  height?: number;
  opacity?: number;
}) {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 280;
    canvas.height = 84;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(4, 4, 272, 76, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = "bold 28px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 140, 44);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }, [text, bg, fg]);

  useEffect(() => () => tex?.dispose(), [tex]);
  if (!tex) return null;

  return (
    <sprite position={position} scale={[width, height, 1]} renderOrder={14}>
      <spriteMaterial map={tex} transparent opacity={opacity} depthTest={false} />
    </sprite>
  );
}

/** 3D Raised Crossing Bridge Arch (+25–36mm) + 300mm Metallic Silver Aluminum-Foil EMI Shield. */
const CrossingBridgeMesh = memo(function CrossingBridgeMesh({
  crossing,
  dimmed,
  powerColor,
  unitCyl,
}: {
  crossing: MepCrossing;
  dimmed: boolean;
  powerColor: string;
  unitCyl: THREE.CylinderGeometry;
}) {
  const opacity = dimmed ? 0.12 : 1;
  const transparent = dimmed;
  const bridge = useMemo(() => buildCrossingBridgeData(crossing), [crossing]);

  const arcMatrices = useMemo(() => {
    const mats: THREE.Matrix4[] = [];
    for (const s of bridge.archSegments) {
      const m = segmentMatrix(s.a, s.b, s.radiusM);
      if (m) mats.push(m);
    }
    return mats;
  }, [bridge]);

  if (crossing.kind === "water_power_crossing") {
    const col = crossing.codeCompliant ? "#10B981" : "#EF4444";
    return (
      <mesh position={[crossing.x, crossing.y, crossing.z]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.032, 0.006, 8, 20]} />
        <meshStandardMaterial
          color={col}
          emissive={col}
          emissiveIntensity={dimmed ? 0.08 : 0.55}
          transparent={transparent}
          opacity={opacity}
          depthWrite={!transparent}
        />
      </mesh>
    );
  }

  return (
    <group name={`mep-crossing-bridge-${crossing.id}`}>
      {/* Raised smooth 3D bridge arch (过桥弯) */}
      <InstancedBatch
        geometry={unitCyl}
        color={powerColor}
        matrices={arcMatrices}
        opacity={opacity}
        emissiveIntensity={0.28}
        metalness={0.18}
        roughness={0.34}
      />
      {/* 300mm (30cm) shimmering silver aluminum-foil EMI shield wrap (锡箔纸抗干扰包裹) */}
      <mesh
        position={[bridge.center.x, bridge.center.y + 0.003, bridge.center.z]}
        rotation={[Math.PI / 2, 0, -bridge.angleRad]}
      >
        <cylinderGeometry args={[bridge.foilRadiusM, bridge.foilRadiusM, bridge.foilLengthM, 16]} />
        <meshStandardMaterial
          color="#E2E8F0"
          emissive="#CBD5E1"
          emissiveIntensity={dimmed ? 0.04 : 0.24}
          metalness={bridge.foilMetalness}
          roughness={bridge.foilRoughness}
          transparent={transparent}
          opacity={opacity}
          depthWrite={!transparent}
        />
      </mesh>
      {/* Silver foil spiral crimp rib rings + end binding tape collars */}
      {bridge.tapePositions.map((tp, idx) => (
        <mesh key={idx} position={[tp.x, tp.y, tp.z]} rotation={[Math.PI / 2, 0, -bridge.angleRad]}>
          <cylinderGeometry args={[bridge.foilRadiusM + 0.0025, bridge.foilRadiusM + 0.0025, 0.016, 14]} />
          <meshStandardMaterial
            color="#94A3B8"
            metalness={0.88}
            roughness={0.22}
            transparent={transparent}
            opacity={opacity}
            depthWrite={!transparent}
          />
        </mesh>
      ))}
    </group>
  );
});

/** Kitchen & Bath GB-Standard Left-Hot / Right-Cold 150mm Dual Female-Threaded Elbow Assembly. */
const DualWaterOutletMeshes = memo(function DualWaterOutletMeshes({
  outlets,
  dimmed,
  zh,
}: {
  outlets: DualWaterOutlet[];
  dimmed: boolean;
  zh: boolean;
}) {
  const op = dimmed ? 0.14 : 1;
  const transparent = dimmed;
  if (!outlets.length) return null;

  return (
    <group name="mep-dual-water-outlets-150mm">
      {outlets.map((o) => (
        <group key={`dual-${o.fixtureId}`} position={[o.center.x, o.center.y, o.center.z]} rotation={[0, o.rotY, 0]}>
          {/* Connecting stainless 150mm level mounting bracket bar (联体固定连片) */}
          <mesh position={[0, 0, -0.008]}>
            <boxGeometry args={[0.185, 0.024, 0.008]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.78} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          {/* LEFT: Hot Water Female-Threaded Brass Elbow + Red Test Plug (-75mm) */}
          <group position={[-0.075, 0, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.036, 14]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.65} roughness={0.3} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
            {/* Brass inner female thread collar */}
            <mesh position={[0, 0, 0.016]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.014, 0.014, 0.014, 14]} />
              <meshStandardMaterial color="#D97706" metalness={0.85} roughness={0.25} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
            {/* Red Hot test cap */}
            <mesh position={[0, 0, 0.028]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.015, 0.013, 0.018, 12]} />
              <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={dimmed ? 0.05 : 0.35} roughness={0.32} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
          </group>
          {/* RIGHT: Cold Water Female-Threaded Brass Elbow + Blue Test Plug (+75mm) */}
          <group position={[0.075, 0, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.036, 14]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.65} roughness={0.3} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
            {/* Brass inner female thread collar */}
            <mesh position={[0, 0, 0.016]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.014, 0.014, 0.014, 14]} />
              <meshStandardMaterial color="#D97706" metalness={0.85} roughness={0.25} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
            {/* Blue Cold test cap */}
            <mesh position={[0, 0, 0.028]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.015, 0.013, 0.018, 12]} />
              <meshStandardMaterial color="#0EA5E9" emissive="#0EA5E9" emissiveIntensity={dimmed ? 0.05 : 0.35} roughness={0.32} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
          </group>
          {/* Subtle 150mm badge above shower mixer */}
          {o.kind === "shower" && (
            <EquipmentPlaque
              text={zh ? "左热右冷 150mm" : "L-Hot / R-Cold 150mm"}
              bg="rgba(15, 23, 42, 0.9)"
              fg="#F8FAFC"
              position={[0, 0.11, 0.02]}
              width={0.32}
              height={0.082}
              opacity={op}
            />
          )}
        </group>
      ))}
    </group>
  );
});

/** Drain PVC-U 45° Diagonal Wye, S/P-Trap & Floor Drain Bellmouth Socket Meshes. */
const DrainFittingMeshes = memo(function DrainFittingMeshes({
  fittings,
  dimmed,
}: {
  fittings: DrainFittingDetail[];
  dimmed: boolean;
}) {
  const op = dimmed ? 0.12 : 1;
  const transparent = dimmed;
  if (!fittings.length) return null;

  return (
    <group name="mep-drain-fittings">
      {fittings.map((f) => {
        if (f.kind === "floor_drain_socket") {
          return (
            <group key={f.id} position={[f.pos.x, f.pos.y, f.pos.z]}>
              {/* Floor drain stainless grate ring */}
              <mesh position={[0, 0.012, 0]}>
                <cylinderGeometry args={[0.048, 0.048, 0.01, 16]} />
                <meshStandardMaterial color="#CBD5E1" metalness={0.78} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
              </mesh>
              {/* PVC-U DN50 bellmouth socket & deep water seal cup */}
              <mesh position={[0, -0.012, 0]}>
                <cylinderGeometry args={[0.036, 0.028, 0.045, 14]} />
                <meshStandardMaterial color="#64748B" roughness={0.54} transparent={transparent} opacity={op} depthWrite={!transparent} />
              </mesh>
            </group>
          );
        }
        if (f.kind === "p_trap") {
          return (
            <group key={f.id} position={[f.pos.x, f.pos.y, f.pos.z]}>
              {/* Compact P-Trap U-bend water seal (存水弯) */}
              <mesh rotation={[0, 0, Math.PI]}>
                <torusGeometry args={[0.045, 0.021, 10, 18, Math.PI]} />
                <meshStandardMaterial color="#64748B" roughness={0.52} metalness={0.14} transparent={transparent} opacity={op} depthWrite={!transparent} />
              </mesh>
              <mesh position={[-0.045, 0.045, 0]}>
                <cylinderGeometry args={[0.024, 0.024, 0.09, 12]} />
                <meshStandardMaterial color="#475569" roughness={0.5} transparent={transparent} opacity={op} depthWrite={!transparent} />
              </mesh>
            </group>
          );
        }
        // 45° diagonal wye (斜三通)
        const r = f.dn >= 110 ? 0.056 : 0.03;
        return (
          <group key={f.id} position={[f.pos.x, f.pos.y, f.pos.z]}>
            <mesh>
              <cylinderGeometry args={[r * 1.15, r * 1.15, r * 2.2, 14]} />
              <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.15} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
            <mesh position={[r * 0.65, r * 0.35, 0]} rotation={[0, 0, -Math.PI / 4]}>
              <cylinderGeometry args={[r * 0.72, r * 0.78, r * 1.9, 12]} />
              <meshStandardMaterial color="#64748B" roughness={0.52} metalness={0.15} transparent={transparent} opacity={op} depthWrite={!transparent} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
});

/** 3D Vertical Laser Height Dimension Ruler (CAD-style H=300mm / H=1150mm / H=1300mm). */
const HeightRuler3D = memo(function HeightRuler3D({ targets }: { targets: HeightRulerTarget[] }) {
  if (!targets.length) return null;
  return (
    <group name="mep-height-rulers-3d">
      {targets.map((t) => {
        const h = Math.max(0.08, t.pos.y);
        return (
          <group key={`ruler-${t.id}`} position={[t.pos.x, 0, t.pos.z]}>
            {/* Vertical laser dimension stem dropping to floor */}
            <mesh position={[0, h / 2, 0]}>
              <cylinderGeometry args={[0.0075, 0.0075, h, 8]} />
              <meshStandardMaterial color="#06B6D4" emissive="#22D3EE" emissiveIntensity={1.6} toneMapped={false} />
            </mesh>
            {/* Top horizontal witness tick */}
            <mesh position={[0, h, 0]}>
              <boxGeometry args={[0.11, 0.009, 0.009]} />
              <meshStandardMaterial color="#22D3EE" emissive="#22D3EE" emissiveIntensity={1.6} toneMapped={false} />
            </mesh>
            {/* Floor ground anchor disc & tick */}
            <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.022, 0.044, 18]} />
              <meshBasicMaterial color="#06B6D4" side={THREE.DoubleSide} />
            </mesh>
            {/* Mid-height crisp H=xxxmm CAD badge */}
            <EquipmentPlaque
              text={`H=${t.heightMm}mm`}
              bg="rgba(14, 116, 144, 0.96)"
              fg="#ECFEFF"
              position={[0, Math.max(0.28, h * 0.58), 0]}
              width={0.42}
              height={0.12}
            />
          </group>
        );
      })}
    </group>
  );
});

/** Realistic PZ30 Strong-Power Distribution Panel (dark frame, acrylic door, 2-row MCB modules, top yellow lighting + bottom red multi-conduit fan-out comb & gang exit bracket). */
const Pz30DistributionBox = memo(function Pz30DistributionBox({
  pos,
  rotY,
  circuitCount,
  lightingCount,
  powerColor,
  plaqueText,
  plaqueBg,
  plaqueFg,
  hasRingFinal,
  boxOpacity,
  maxWidthM,
  onOver,
  onOut,
  onClick,
}: {
  pos: [number, number, number];
  rotY: number;
  circuitCount: number;
  lightingCount: number;
  powerColor: string;
  plaqueText: string;
  plaqueBg: string;
  plaqueFg: string;
  hasRingFinal: boolean;
  boxOpacity: number;
  maxWidthM?: number;
  onOver: () => void;
  onOut: () => void;
  onClick: () => void;
}) {
  const transparent = boxOpacity < 0.99;
  const strongCount = Math.max(8, Math.min(14, Math.max(1, circuitCount - lightingCount)));
  const topLightCount = Math.max(2, Math.min(4, lightingCount || 2));
  const mcbPerRow = Math.max(7, Math.min(11, Math.ceil((circuitCount + 2) / 2)));
  const rawW = Math.max(0.42, Math.min(0.52, 0.14 + strongCount * 0.032));
  const boxW = maxWidthM && maxWidthM > 0.24 ? Math.min(rawW, Math.max(0.32, maxWidthM)) : rawW;
  const fanSpan = boxW - 0.07;

  return (
    <group
      name="mep-pz30-db-panel"
      position={pos}
      rotation={[0, rotY, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onOver();
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onOut();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {/* Main dark steel PZ30 enclosure body */}
      <mesh>
        <boxGeometry args={[boxW, 0.34, 0.11]} />
        <meshStandardMaterial color="#1E293B" roughness={0.36} metalness={0.5} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {/* Inner light-gray DIN rail cavity backplate */}
      <mesh position={[0, 0, 0.048]}>
        <boxGeometry args={[boxW - 0.05, 0.28, 0.018]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.55} metalness={0.18} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {/* Dual rows of miniature circuit breakers (Main 63A 2P + RCBO / MCB modules) */}
      {[0.052, -0.052].map((rowY, rIdx) =>
        Array.from({ length: mcbPerRow }).map((_, i) => {
          const x = -(boxW - 0.1) / 2 + ((boxW - 0.1) * i) / Math.max(1, mcbPerRow - 1);
          const isMain = rIdx === 0 && i === 0;
          const isLightMcb = rIdx === 0 && i > 0 && i <= topLightCount;
          return (
            <group key={`mcb-${rIdx}-${i}`} position={[x, rowY, 0.062]}>
              <mesh>
                <boxGeometry args={[0.02, 0.072, 0.022]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.42} transparent={transparent} opacity={boxOpacity} />
              </mesh>
              <mesh position={[0, 0.008, 0.014]}>
                <boxGeometry args={[0.014, 0.018, 0.01]} />
                <meshStandardMaterial
                  color={isMain ? "#DC2626" : isLightMcb ? "#F59E0B" : i % 3 === 0 ? "#2563EB" : "#0F172A"}
                  emissive={isMain ? "#DC2626" : isLightMcb ? "#F59E0B" : "#000000"}
                  emissiveIntensity={isMain || isLightMcb ? 0.3 : 0}
                  roughness={0.35}
                  transparent={transparent}
                  opacity={boxOpacity}
                />
              </mesh>
            </group>
          );
        }),
      )}
      {/* Top status indicator bar */}
      <mesh position={[0, 0.132, 0.06]}>
        <boxGeometry args={[boxW - 0.06, 0.016, 0.006]} />
        <meshStandardMaterial
          color={hasRingFinal ? "#10B981" : powerColor}
          emissive={hasRingFinal ? "#10B981" : powerColor}
          emissiveIntensity={0.6}
          transparent={transparent}
          opacity={boxOpacity}
        />
      </mesh>
      {/* Translucent smoky acrylic observation window door */}
      <mesh position={[0, 0, 0.074]}>
        <boxGeometry args={[boxW - 0.04, 0.29, 0.008]} />
        <meshStandardMaterial
          color="#94A3B8"
          metalness={0.25}
          roughness={0.12}
          transparent
          opacity={Math.min(0.24, boxOpacity * 0.24)}
          depthWrite={false}
        />
      </mesh>
      {/* TOP: Yellow engineering lighting conduits + metallic locknut glands exiting upward to ceiling */}
      {Array.from({ length: topLightCount }).map((_, i) => {
        const span = Math.min(0.18, (topLightCount - 1) * 0.04);
        const x = topLightCount === 1 ? 0 : -span / 2 + (span * i) / (topLightCount - 1);
        return (
          <group key={`top-light-${i}`}>
            <mesh position={[x, 0.18, 0]}>
              <cylinderGeometry args={[0.0145, 0.0145, 0.02, 10]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.86} roughness={0.22} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            <mesh position={[x, 0.26, 0]}>
              <cylinderGeometry args={[0.0106, 0.0106, 0.15, 10]} />
              <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={0.14} roughness={0.38} transparent={transparent} opacity={boxOpacity} />
            </mesh>
          </group>
        );
      })}
      {/* BOTTOM: Multi-circuit strong-power red conduit comb + metallic locknuts + stainless gang exit strap */}
      {Array.from({ length: strongCount }).map((_, i) => {
        const x = -fanSpan / 2 + (fanSpan * i) / Math.max(1, strongCount - 1);
        return (
          <group key={`bot-fan-${i}`}>
            <mesh position={[x, -0.18, 0]}>
              <cylinderGeometry args={[0.0145, 0.0145, 0.02, 10]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.86} roughness={0.22} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            <mesh position={[x, -0.34, 0]}>
              <cylinderGeometry args={[0.0108, 0.0108, 0.31, 10]} />
              <meshStandardMaterial color={powerColor} emissive={powerColor} emissiveIntensity={0.12} roughness={0.4} transparent={transparent} opacity={boxOpacity} />
            </mesh>
          </group>
        );
      })}
      {/* Stainless steel multi-pipe exit gang strap bar + twin flange screws right below PZ30 */}
      <mesh position={[0, -0.34, 0.01]}>
        <boxGeometry args={[fanSpan + 0.065, 0.022, 0.016]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.82} roughness={0.26} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={`pz-screw-${side}`} position={[side * (fanSpan / 2 + 0.022), -0.34, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.006, 0.006, 0.008, 8]} />
          <meshStandardMaterial color="#E2E8F0" metalness={0.9} roughness={0.2} transparent={transparent} opacity={boxOpacity} />
        </mesh>
      ))}
      <EquipmentPlaque text={plaqueText} bg={plaqueBg} fg={plaqueFg} position={[0, 0.39, 0.02]} width={0.48} opacity={boxOpacity} />
    </group>
  );
});

/** Realistic NET Weak-Current Fiber Box with optical terminal & star-topology blue conduit comb + gang strap. */
const NetWeakCurrentBox = memo(function NetWeakCurrentBox({
  pos,
  rotY,
  branchCount,
  plaqueText,
  boxOpacity,
  maxWidthM,
  onOver,
  onOut,
  onClick,
}: {
  pos: [number, number, number];
  rotY: number;
  branchCount: number;
  plaqueText: string;
  boxOpacity: number;
  maxWidthM?: number;
  onOver: () => void;
  onOut: () => void;
  onClick: () => void;
}) {
  const transparent = boxOpacity < 0.99;
  const pipes = Math.max(3, Math.min(8, branchCount || 4));
  const rawW = Math.max(0.32, Math.min(0.42, 0.14 + pipes * 0.036));
  const boxW = maxWidthM && maxWidthM > 0.22 ? Math.min(rawW, Math.max(0.28, maxWidthM)) : rawW;
  const fanSpan = boxW - 0.08;
  return (
    <group
      name="mep-net-weak-box"
      position={pos}
      rotation={[0, rotY, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onOver();
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onOut();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <mesh>
        <boxGeometry args={[boxW, 0.25, 0.098]} />
        <meshStandardMaterial color="#1E3A8A" roughness={0.38} metalness={0.42} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {/* Inner fiber ONT & PoE switch patch panel */}
      <mesh position={[0, 0, 0.046]}>
        <boxGeometry args={[boxW - 0.05, 0.19, 0.014]} />
        <meshStandardMaterial color="#EFF6FF" roughness={0.5} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      <mesh position={[-0.03, 0.02, 0.056]}>
        <boxGeometry args={[0.16, 0.06, 0.018]} />
        <meshStandardMaterial color="#334155" roughness={0.4} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {/* Glowing optical fiber status LEDs */}
      {[-0.08, -0.055, -0.03, -0.005].map((lx, idx) => (
        <mesh key={idx} position={[lx, 0.02, 0.068]}>
          <sphereGeometry args={[0.0055, 8, 8]} />
          <meshStandardMaterial color={idx === 0 ? "#22C55E" : "#38BDF8"} emissive={idx === 0 ? "#22C55E" : "#38BDF8"} emissiveIntensity={1.4} />
        </mesh>
      ))}
      {/* Star-topology sapphire-blue PVC conduit fan-out + metallic locknuts + gang exit bar */}
      {Array.from({ length: pipes }).map((_, idx) => {
        const x = -fanSpan / 2 + (fanSpan * idx) / Math.max(1, pipes - 1);
        return (
          <group key={idx}>
            <mesh position={[x, -0.134, 0]}>
              <cylinderGeometry args={[0.0135, 0.0135, 0.018, 10]} />
              <meshStandardMaterial color="#CBD5E1" metalness={0.86} roughness={0.22} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            <mesh position={[x, -0.23, 0]}>
              <cylinderGeometry args={[0.0105, 0.0105, 0.18, 10]} />
              <meshStandardMaterial color="#2563EB" emissive="#2563EB" emissiveIntensity={0.14} roughness={0.4} transparent={transparent} opacity={boxOpacity} />
            </mesh>
          </group>
        );
      })}
      <mesh position={[0, -0.24, 0.01]}>
        <boxGeometry args={[fanSpan + 0.055, 0.02, 0.015]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.82} roughness={0.26} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      <EquipmentPlaque text={plaqueText} bg="#1D4ED8" fg="#EFF6FF" position={[0, 0.25, 0.02]} width={0.44} opacity={boxOpacity} />
    </group>
  );
});

/** Realistic 3D Copper/Brass UFH Distribution Manifold (上下双排黄铜集管 + 红/蓝温控小阀头 + PE-RT 下引立管). */
const CopperUfhManifold = memo(function CopperUfhManifold({
  pos,
  rotY,
  ports,
  heatedAreaM2,
  pipeLengthM,
  zh,
  boxOpacity,
  isHighlighted,
  maxWidthM,
  barLenOverrideM,
  inKitchenCabinet,
  onOver,
  onOut,
  onClick,
}: {
  pos: [number, number, number];
  rotY: number;
  ports: number;
  heatedAreaM2: number;
  pipeLengthM: number;
  zh: boolean;
  boxOpacity: number;
  isHighlighted: boolean;
  maxWidthM?: number;
  barLenOverrideM?: number;
  inKitchenCabinet?: boolean;
  onOver: () => void;
  onOut: () => void;
  onClick: () => void;
}) {
  const transparent = boxOpacity < 0.99;
  const nPorts = Math.max(1, Math.min(12, ports || 4));
  const rawBarLen = Math.max(0.32, Math.min(0.56, 0.12 + Math.max(3, Math.min(10, nPorts)) * 0.052));
  const rawBoxW = rawBarLen + 0.1;
  const boxW =
    barLenOverrideM && barLenOverrideM > 0.2
      ? barLenOverrideM + 0.1
      : maxWidthM && maxWidthM > 0.28
        ? Math.min(rawBoxW, Math.max(0.34, maxWidthM))
        : rawBoxW;
  const barLen = barLenOverrideM && barLenOverrideM > 0.2 ? barLenOverrideM : Math.max(0.24, boxW - 0.1);

  return (
    <group
      name="mep-copper-ufh-manifold"
      position={pos}
      rotation={[0, rotY, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onOver();
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onOut();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {/* Recessed manifold inspection backbox flush against cabinet rear wall (local Z = +0.06m wall face) */}
      <mesh position={[0, 0, 0.036]}>
        <boxGeometry args={[boxW, 0.26, 0.056]} />
        <meshStandardMaterial
          color={isHighlighted ? "#431407" : "#1E293B"}
          roughness={0.42}
          metalness={0.35}
          transparent={transparent}
          opacity={boxOpacity}
        />
      </mesh>
      <mesh position={[0, 0, 0.066]}>
        <boxGeometry args={[boxW - 0.036, 0.22, 0.008]} />
        <meshStandardMaterial color="#F1F5F9" roughness={0.6} transparent={transparent} opacity={boxOpacity} />
      </mesh>

      {/* Upper Burnished Brass Supply Header Bar (黄铜供水主管 at local Z = 0.095m inside kitchen base cabinet cavity) */}
      <mesh position={[0, 0.055, 0.095]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.018, 0.018, barLen, 16]} />
        <meshStandardMaterial
          color="#D97706"
          emissive="#EA580C"
          emissiveIntensity={isHighlighted ? 0.55 : 0.22}
          metalness={0.86}
          roughness={0.22}
          transparent={transparent}
          opacity={boxOpacity}
        />
      </mesh>
      {/* Lower Burnished Brass Return Header Bar (黄铜回水主管) */}
      <mesh position={[0, -0.052, 0.095]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.018, 0.018, barLen, 16]} />
        <meshStandardMaterial
          color="#CA8A04"
          emissive="#D97706"
          emissiveIntensity={isHighlighted ? 0.45 : 0.16}
          metalness={0.86}
          roughness={0.24}
          transparent={transparent}
          opacity={boxOpacity}
        />
      </mesh>
      {/* Twin side galvanized mounting brackets, manual air-bleed valve, pressure gauge & drain cock */}
      {[-1, 1].map((side) => (
        <group key={`br-${side}`}>
          <mesh position={[side * (barLen / 2 - 0.015), 0.002, 0.078]}>
            <boxGeometry args={[0.016, 0.17, 0.03]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.28} transparent={transparent} opacity={boxOpacity} />
          </mesh>
          {/* End manual air-bleed valve (手动排气阀) / main shutoff union */}
          <mesh position={[side * (barLen / 2 + 0.016), 0.075, 0.095]}>
            <cylinderGeometry args={[0.013, 0.015, 0.038, 12]} />
            <meshStandardMaterial color="#F59E0B" metalness={0.85} roughness={0.24} transparent={transparent} opacity={boxOpacity} />
          </mesh>
          {/* Lower end brass drain cock (排污阀) / return end cap */}
          <mesh position={[side * (barLen / 2 + 0.016), -0.068, 0.095]}>
            <cylinderGeometry args={[0.011, 0.013, 0.028, 10]} />
            <meshStandardMaterial color="#B45309" metalness={0.82} roughness={0.26} transparent={transparent} opacity={boxOpacity} />
          </mesh>
        </group>
      ))}
      {/* Front-facing pressure gauge dial (压力表) on left supply header end */}
      <mesh position={[-(barLen / 2 + 0.016), 0.055, 0.114]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.016, 0.016, 0.01, 14]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.25} metalness={0.2} transparent={transparent} opacity={boxOpacity} />
      </mesh>
      {/* Individual Red Supply Flow-Meter Valve Heads + Blue Return Actuator Valve Heads + Brass Compression Unions */}
      {/* Exact port X & Z (=0.095m) match layout.ts manifoldPortByLoop (+barDir for rank 0 -> -barDir for rank N-1) */}
      {Array.from({ length: nPorts }).map((_, i) => {
        const span = Math.max(0.14, barLen - 0.09);
        const x = nPorts === 1 ? 0 : span / 2 - (span * i) / (nPorts - 1);
        const halfPair = Math.min(0.011, nPorts > 1 ? (span / (nPorts - 1)) * 0.24 : 0.011);
        return (
          <group key={`port-${i}`}>
            {/* Red thermal supply flow-meter regulating valve knob (上排红流量计调节阀) */}
            <mesh position={[x + halfPair, 0.09, 0.095]}>
              <cylinderGeometry args={[0.011, 0.013, 0.03, 10]} />
              <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={0.35} roughness={0.3} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            {/* Brass compression union nut under upper supply header (connects to live continuous supply riser) */}
            <mesh position={[x + halfPair, 0.032, 0.095]}>
              <cylinderGeometry args={[0.012, 0.012, 0.022, 10]} />
              <meshStandardMaterial color="#D97706" metalness={0.85} roughness={0.25} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            {/* Blue thermal return actuator valve knob (下排蓝温控调节阀) */}
            <mesh position={[x - halfPair, -0.02, 0.095]}>
              <cylinderGeometry args={[0.011, 0.013, 0.028, 10]} />
              <meshStandardMaterial color="#0284C7" emissive="#0EA5E9" emissiveIntensity={0.35} roughness={0.3} transparent={transparent} opacity={boxOpacity} />
            </mesh>
            {/* Brass compression union nut under lower return header (connects to live continuous return riser) */}
            <mesh position={[x - halfPair, -0.075, 0.095]}>
              <cylinderGeometry args={[0.012, 0.012, 0.022, 10]} />
              <meshStandardMaterial color="#CA8A04" metalness={0.85} roughness={0.25} transparent={transparent} opacity={boxOpacity} />
            </mesh>
          </group>
        );
      })}
      <EquipmentPlaque
        text={
          inKitchenCabinet
            ? zh
              ? `橱柜地柜内 · 铜质分集水器 (${ports}路)`
              : `In Kitchen Cabinet · Brass Manifold (${ports}L)`
            : zh
              ? `暗装铜质分集水器 · ${ports}路 ${heatedAreaM2}㎡`
              : `Concealed Brass Manifold · ${ports} Loops`
        }
        bg="#9A3412"
        fg="#FFF7ED"
        position={[0, 0.32, 0.1]}
        width={0.62}
        height={0.115}
        opacity={boxOpacity}
      />
      <EquipmentPlaque
        text={zh ? `盘管总长 ${pipeLengthM}m · PE-RT Ø20 · 离地${Math.round(pos[1] * 1000)}mm` : `Total ${pipeLengthM}m · PE-RT Ø20 · H=${Math.round(pos[1] * 1000)}mm`}
        bg="rgba(15, 23, 42, 0.92)"
        fg="#FDBA74"
        position={[0, 0.23, 0.1]}
        width={0.56}
        height={0.092}
        opacity={boxOpacity}
      />
    </group>
  );
});

/** Silver-gray reflective aluminum grid foil underlay mats beneath dry-zone UFH spiral coils (y = 0.025m). */
const UfhReflectiveGridOverlay = memo(function UfhReflectiveGridOverlay({
  heating,
  dimmed,
}: {
  heating: HeatingPlan;
  dimmed: boolean;
}) {
  const gridTex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#CBD5E1";
    ctx.fillRect(0, 0, 128, 128);
    // Fine 50mm sub-grid
    ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 128; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
    }
    // Major 200mm reflective foil alignment grid
    ctx.strokeStyle = "rgba(71, 85, 105, 0.65)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, 126, 126);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => () => gridTex?.dispose(), [gridTex]);

  const boxes = useMemo(() => {
    const out: Array<{ key: string; cx: number; cz: number; w: number; d: number }> = [];
    for (const lp of heating.loops) {
      if (!lp.underlayBox) continue;
      const w = Math.max(0.3, lp.underlayBox.maxX - lp.underlayBox.minX);
      const d = Math.max(0.3, lp.underlayBox.maxZ - lp.underlayBox.minZ);
      out.push({
        key: lp.id,
        cx: (lp.underlayBox.minX + lp.underlayBox.maxX) * 0.5,
        cz: (lp.underlayBox.minZ + lp.underlayBox.maxZ) * 0.5,
        w,
        d,
      });
    }
    return out;
  }, [heating.loops]);

  if (!gridTex || !boxes.length) return null;

  return (
    <group name="mep-ufh-reflective-underlay">
      {boxes.map((b) => (
        <mesh
          key={`ufh-mat-${b.key}`}
          position={[b.cx, 0.018, b.cz]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[b.w, b.d]} />
          <meshStandardMaterial
            map={gridTex}
            color="#E2E8F0"
            metalness={0.48}
            roughness={0.34}
            transparent
            opacity={dimmed ? 0.08 : 0.32}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      ))}
    </group>
  );
});

// ---------------- Main Kujiale-Grade 3D BIM MEP Overlay ----------------

export type MepOverlay3DProps = {
  floorplan?: Floorplan;
  electrical: ElectricalPlan;
  plumbing: PlumbingPlan;
  heating?: HeatingPlan | null;
  levels?: LevelsSettings | null;
  activeLevelIndex?: number;
  viewMode?: LevelViewMode;
  activeOffsetY?: number;
  wallH: number;
  lang?: Lang;
  visibleSystems?: MepVisibleSystems;
  highlightedCircuitId?: string | null;
  highlightedRunId?: string | null;
  selectedPointId?: string | null;
  onSelectCircuit?: (circuitId: string | null) => void;
  onSelectRun?: (runId: string | null) => void;
  onSelectPoint?: (pointId: string | null, circuitId?: string | null) => void;
  conflicts?: MepFurnitureConflict[];
  /** Item #166: Strong power conduit color style (GB Red #DC2626 vs Yellow #EAB308). */
  powerConduitStyle?: PowerConduitStyle;
  /** Item #166: Show 3D vertical laser height dimension rulers. */
  showHeightRuler?: boolean;
  /** Item #166: Active height ruler targets from inspector spec (falls back to representative key heights). */
  heightRulerTargets?: HeightRulerTarget[];
};

type RenderRoute = {
  key: string;
  system: MepRouteSystem;
  color: string;
  metalness: number;
  roughness: number;
  highlightKey: string;
  kind: "circuit" | "run" | "aux";
  pipeMatrices: THREE.Matrix4[];
  pipeSegments: { a: P3; b: P3 }[];
  jointMatrices: THREE.Matrix4[];
  teeMatrices: THREE.Matrix4[];
  clampMatrices: THREE.Matrix4[];
  insulationMatrices: THREE.Matrix4[];
  insulationColor?: string;
  ringMarkerMatrices: THREE.Matrix4[];
  ringMarkerColor?: string;
  chevronMatrices: THREE.Matrix4[];
  flowPolylines: P3[][];
  renderRadiusM: number;
  isHighlighted: boolean;
  isDimmed: boolean;
  tooltipTitle: string;
  tooltipSubtitle: string;
  baseOpacity?: number;
};

function resolveWallMount(
  fp: Floorplan | undefined,
  roomId: string,
  wallIdx: number | undefined,
  at: { x: number; z: number },
  y: number,
  heightM: number,
  avoidWindows = true,
): { rotY: number; maxWidthM?: number } {
  if (!fp) return { rotY: 0 };
  const idx = wallIndex(fp);
  const roomWalls = idx.byRoom.get(roomId) ?? [];
  const wall =
    (wallIdx !== undefined ? wallAt(idx, roomId, wallIdx) : undefined) ??
    [...roomWalls].sort((a, b) => toSegment(a, at) - toSegment(b, at))[0];
  if (!wall) return { rotY: 0 };
  const s = project(wall, at).s;
  const safeW = maxSafeBoxWidthAt(fp, wall, s, y, heightM, 0.04, avoidWindows);
  return {
    rotY: Math.atan2(wall.n.x, wall.n.z),
    maxWidthM: safeW !== null && safeW > 0 ? safeW : undefined,
  };
}

export const MepOverlay3D = memo(function MepOverlay3D({
  floorplan,
  electrical,
  plumbing,
  heating,
  levels,
  viewMode = "stacked",
  activeOffsetY = 0,
  wallH,
  lang = "zh-Hans",
  visibleSystems = DEFAULT_MEP_VISIBLE,
  highlightedCircuitId = null,
  highlightedRunId = null,
  selectedPointId = null,
  onSelectCircuit,
  onSelectRun,
  onSelectPoint,
  conflicts = [],
  powerConduitStyle = "red",
  showHeightRuler = false,
  heightRulerTargets,
}: MepOverlay3DProps) {
  const unitCyl = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 12), []);
  const unitBox = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const unitSph = useMemo(() => new THREE.SphereGeometry(1, 10, 10), []);
  // Real 86 recessed junction box: 86×86×50mm
  const unitBox86 = useMemo(() => new THREE.BoxGeometry(0.086, 0.086, 0.05), []);
  const unitBox86Inner = useMemo(() => new THREE.BoxGeometry(0.066, 0.066, 0.012), []);
  const unitLocknut = useMemo(() => new THREE.CylinderGeometry(0.014, 0.014, 0.016, 10), []);
  const unitNodeSph = useMemo(() => new THREE.SphereGeometry(0.032, 12, 12), []);
  const unitCone = useMemo(() => new THREE.ConeGeometry(0.55, 1, 8), []);
  const invalidate = useThree((s) => s.invalidate);

  const [hoveredTooltip, setHoveredTooltip] = useState<MepTooltipInfo | null>(null);
  const [pinnedTooltip, setPinnedTooltip] = useState<MepTooltipInfo | null>(null);
  const activeTooltip = hoveredTooltip ?? pinnedTooltip;

  const powerSpec = useMemo(() => getPipeSpec("power", { powerStyle: powerConduitStyle }), [powerConduitStyle]);

  const handleHoverNode = useCallback((info: MepTooltipInfo | null) => {
    setHoveredTooltip((prev) => (prev?.id === info?.id ? prev : info));
  }, []);

  const handleClickNode = useCallback(
    (info: MepTooltipInfo) => {
      setPinnedTooltip((prev) => (prev?.id === info.id ? null : info));
      if (info.pointId && onSelectPoint) {
        onSelectPoint(info.pointId, info.circuitId ?? null);
      } else if (info.circuitId && onSelectCircuit) {
        onSelectCircuit(highlightedCircuitId === info.circuitId ? null : info.circuitId);
      }
    },
    [onSelectPoint, onSelectCircuit, highlightedCircuitId],
  );

  useEffect(() => {
    invalidate();
    if (typeof document !== "undefined") {
      document.body.style.cursor = hoveredTooltip ? "pointer" : "";
    }
  }, [hoveredTooltip, pinnedTooltip, invalidate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinnedTooltip(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (typeof document !== "undefined") document.body.style.cursor = "";
    };
  }, []);

  useEffect(
    () => () => {
      unitCyl.dispose();
      unitBox.dispose();
      unitSph.dispose();
      unitBox86.dispose();
      unitBox86Inner.dispose();
      unitLocknut.dispose();
      unitNodeSph.dispose();
      unitCone.dispose();
    },
    [unitCyl, unitBox, unitSph, unitBox86, unitBox86Inner, unitLocknut, unitNodeSph, unitCone],
  );

  const handleHoverIndexOnRoute = useCallback(
    (rt: RenderRoute, segs: { a: P3; b: P3 }[], idx: number | null) => {
      if (idx === null) {
        handleHoverNode(null);
        return;
      }
      const seg = segs[idx];
      if (!seg) return;
      const mid: [number, number, number] = [
        (seg.a.x + seg.b.x) / 2,
        Math.max(seg.a.y, seg.b.y) + 0.08,
        (seg.a.z + seg.b.z) / 2,
      ];
      handleHoverNode({
        id: `route-${rt.key}-${idx}`,
        title: rt.tooltipTitle,
        subtitle: rt.tooltipSubtitle,
        color: rt.color,
        pos: mid,
      });
    },
    [handleHoverNode],
  );

  const anyHighlight = Boolean(highlightedCircuitId || highlightedRunId || selectedPointId);
  const zh = lang === "zh-Hans" || lang === "zh-Hant";
  const region = electrical.standardRegion;
  const isJp = region === "JP";
  const isSg = region === "SG";
  const isHk = region === "HK";
  const isMo = region === "MO";
  const hasRingFinal = electrical.circuits.some((c) => c.topology === "ring_final" && c.ringClosed);
  const isJpHeader = plumbing.standard?.plumbingTopology === "jp_header_star";

  const circuitById = useMemo(
    () => new Map(electrical.circuits.map((c) => [c.id, c])),
    [electrical.circuits],
  );

  const roomNameMap = useMemo(() => {
    const map = new Map<string, I18n>();
    for (const pt of electrical.points) {
      if (pt.roomName) map.set(pt.roomId, pt.roomName);
    }
    if (heating?.loops) {
      for (const lp of heating.loops) {
        if (lp.roomName && !map.has(lp.roomId)) map.set(lp.roomId, lp.roomName);
      }
    }
    if (levels?.levels) {
      for (const lvl of levels.levels) {
        for (const r of lvl.rooms ?? []) {
          if (r.name && !map.has(r.id)) map.set(r.id, r.name);
        }
      }
    }
    return map;
  }, [electrical.points, heating, levels]);

  // ── Parallel Anti-Overlap Routing + Smooth Big-Arc Conduits + Gang Straps + Twin PPR Ceiling Hangers ──
  const { routes, gangStrapBatches, twinPprHangerBatches, combedPowerRoutes, combedDataSegs } = useMemo(() => {
    const H = electrical.settings.ceilingH;
    type MetaItem = {
      input: MepRawRouteInput;
      highlightKey: string;
      kind: RenderRoute["kind"];
      colorOverride?: string;
      isHighlighted: boolean;
      tooltipTitle: string;
      tooltipSubtitle: string;
      skipTees?: boolean;
      baseOpacity?: number;
      isJpStar?: boolean;
    };

    const metaList: MetaItem[] = [];

    // 1. Strong Power Red Conduits (8–14 independent circuits) + Overhead Lighting Yellow Conduits (L1/L2 at ceiling - 0.06m)
    for (const c of electrical.circuits) {
      const isLighting = c.cls === "lighting";
      if (isLighting && !visibleSystems.lighting) continue;
      if (!isLighting && !visibleSystems.power) continue;
      const isHl = highlightedCircuitId === c.id;
      const gb = circuitGbSpec(c);
      const clsLabel = c.label?.[lang] ?? CLASS_LABEL[c.cls][lang];
      const title = `${gb.code} (${c.id} ${clsLabel}) · ${gb.spec}`;
      const sub = isLighting
        ? zh
          ? `BV-3×${c.cableMm2}mm² · C${c.breakerA} · 顶面黄管 H=${(H - 0.06).toFixed(2)}m · 管长 ${c.lengthM}m`
          : `BV-3×${c.cableMm2}mm² · C${c.breakerA} · Overhead Yellow H=${(H - 0.06).toFixed(2)}m · ${c.lengthM}m`
        : zh
          ? `BV-3×${c.cableMm2}mm² · C${c.breakerA} ${c.rcd ? "漏保" : "空开"} · 管长 ${c.lengthM}m · 30mm 平行列队排管`
          : `BV-3×${c.cableMm2}mm² · C${c.breakerA} · ${c.lengthM}m · 30mm parallel lane`;
      metaList.push({
        input: { id: `elec-${c.id}`, system: isLighting ? "lighting" : "power", segments: c.segments },
        highlightKey: c.id,
        kind: "circuit",
        isHighlighted: isHl,
        tooltipTitle: title,
        tooltipSubtitle: sub,
      });
      if (!isLighting && c.topology === "ring_final" && c.returnLegSegments?.length) {
        metaList.push({
          input: { id: `elec-ring-return-${c.id}`, system: "power", segments: c.returnLegSegments },
          highlightKey: c.id,
          kind: "circuit",
          colorOverride: "#10B981",
          isHighlighted: isHl,
          tooltipTitle: zh ? `${c.id} 13A 环形回归线 (${region} 32A MCB)` : `${c.id} 13A Ring Return (${region} 32A MCB)`,
          tooltipSubtitle: zh ? `闭环回归段 ${c.returnLegM ?? 0}m · 2.5mm² 环形最终电路` : `Return leg ${c.returnLegM ?? 0}m · 2.5mm² Ring Final`,
        });
      }
    }
    if (visibleSystems.power && electrical.settings.install === "trunking") {
      const trunkSegs: { a: P3; b: P3 }[] = [];
      for (const c of electrical.circuits) {
        for (const s of c.segments) {
          if (Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) < 0.04 || s.a.y >= wallH - 0.25) {
            trunkSegs.push({ a: s.a, b: s.b });
          }
        }
      }
      if (trunkSegs.length) {
        metaList.push({
          input: { id: "sg-surface-trunking", system: "hvac", segments: trunkSegs },
          highlightKey: "SG-TRUNK",
          kind: "aux",
          colorOverride: "#94A3B8",
          isHighlighted: false,
          tooltipTitle: zh ? "SG HDB 明装 PVC 线槽" : "SG HDB Surface PVC Trunking",
          tooltipSubtitle: zh ? "严禁 RC 结构墙开槽 · SS 638 明装线槽护套" : "SS 638 surface PVC trunking",
          skipTees: true,
          baseOpacity: 0.26,
        });
      }
    }

    // 2. Weak Power Strict Star Topology (3–6+ dedicated Ø20mm Sapphire Blue #2563EB PVC conduits direct to NET box)
    if (visibleSystems.data && electrical.dataRoute) {
      const isDataFloor =
        electrical.settings.routingMode === "water_top_elec_floor" ||
        electrical.settings.routingMode === "point_to_point";
      const branches = electrical.dataRoute.branches;
      if (branches && branches.length > 0) {
        for (const br of branches) {
          const isHl = highlightedCircuitId === "DATA" || highlightedCircuitId === br.id;
          const roomLabel = resolveRoomLabel(br.roomId, lang, undefined, roomNameMap);
          metaList.push({
            input: { id: `elec-data-${br.id}`, system: "data", segments: br.segments },
            highlightKey: br.id,
            kind: "circuit",
            isHighlighted: isHl,
            tooltipTitle: zh
              ? `${br.id} ${roomLabel}星型弱电单管 · Cat6 Ø20mm 宝蓝管`
              : `${br.id} ${roomLabel} Star Data · Cat6 Ø20mm Blue PVC`,
            tooltipSubtitle: isDataFloor
              ? zh ? `国标星型直通弱电箱（不串联）· 强弱隔离 ≥150mm · ${br.lengthM}m` : `GB Star direct to NET · >=150mm isolation · ${br.lengthM}m`
              : zh ? `顶面分层星型独立单管 · ${br.lengthM}m` : `Overhead star dedicated conduit · ${br.lengthM}m`,
            skipTees: true,
          });
        }
      } else {
        const isHl = highlightedCircuitId === "DATA";
        metaList.push({
          input: { id: "elec-data", system: "data", segments: electrical.dataRoute.segments },
          highlightKey: "DATA",
          kind: "circuit",
          isHighlighted: isHl,
          tooltipTitle: zh ? `弱电网线 TD · Cat6 Ø20mm 蓝管` : `Weak-Current TD · Cat6 Ø20mm Blue PVC`,
          tooltipSubtitle: isDataFloor
            ? zh ? `地面强弱分离 ≥150mm · ${electrical.dataRoute.lengthM}m` : `Floor separated >=150mm · ${electrical.dataRoute.lengthM}m`
            : zh ? `顶面分层走管 · 强弱电隔离 · ${electrical.dataRoute.lengthM}m` : `Overhead stratified · ${electrical.dataRoute.lengthM}m`,
        });
      }
    }

    // 3. HVAC Refrigerant
    if (visibleSystems.hvac && electrical.refrigerant) {
      metaList.push({
        input: { id: "elec-hvac", system: "hvac", segments: electrical.refrigerant.segments },
        highlightKey: "HVAC",
        kind: "circuit",
        isHighlighted: highlightedCircuitId === "HVAC",
        tooltipTitle: zh ? "空调冷媒铜管 HVAC · Ø28mm" : "HVAC Refrigerant Trunk · Ø28mm",
        tooltipSubtitle: zh ? `顶带 H=${(H - 0.28).toFixed(2)}m · 总长 ${electrical.refrigerant.lengthM}m` : `Band H=${(H - 0.28).toFixed(2)}m · ${electrical.refrigerant.lengthM}m`,
      });
    }

    // 4. Plumbing (Cold PPR Ø25 blue, Hot PPR Ø25 coral-red + insulation, Recirc orange rings, Drain PVC-U Ø50/Ø110 matte gray)
    for (const r of plumbing.runs) {
      if (r.system === "cold" && !visibleSystems.cold) continue;
      if ((r.system === "hot" || r.system === "recirc") && !visibleSystems.hot) continue;
      if (r.system === "drain" && !visibleSystems.drain) continue;
      if (r.system === "gas" && !visibleSystems.hot && !visibleSystems.cold) continue;
      const isHl = highlightedRunId === r.id;
      const isStar = r.topology === "jp_header_star";
      const sys: MepRouteSystem =
        r.system === "hot"
          ? "hot"
          : r.system === "recirc"
            ? "recirc"
            : r.system === "gas"
              ? "gas"
              : r.system === "cold"
                ? "cold"
                : "drain";
      const specLabel = r.pipeSpec ?? `PPR Ø${r.pipeMm}mm`;
      const title =
        r.system === "hot"
          ? zh ? `热水管 RH · ${specLabel}（含橡塑保温）` : `Hot Water RH · ${specLabel}`
          : r.system === "recirc"
            ? zh ? `零冷水回水管 · ${specLabel}` : `Zero-Cold-Water Recirc · ${specLabel}`
            : r.system === "gas"
              ? zh ? `燃气管道 G · GB 55009 明装` : `Gas Pipe G · GB 55009 Exposed`
              : r.system === "cold"
                ? zh ? `冷水管 J · ${specLabel}` : `Cold Water J · ${specLabel}`
                : zh ? `排水管 W · PVC-U Ø50 / Ø110` : `Gravity Drain W · PVC-U Ø50 / Ø110`;
      const sub =
        r.system === "hot"
          ? zh ? `热上冷下 H=${(H - 0.22).toFixed(2)}m · 左热右冷 150mm · ${r.lengthM}m` : `Hot above Cold · 150mm L-Hot/R-Cold · ${r.lengthM}m`
          : r.system === "recirc"
            ? zh ? `零冷水循环回水 · 亮橙环标 · ${r.lengthM}m` : `Zero-cold recirc loop · ${r.lengthM}m`
            : r.system === "cold"
              ? zh ? `冷管居下 H=${(H - 0.34).toFixed(2)}m · 距热管 120mm · ${r.lengthM}m` : `Cold below Hot · 120mm gap · ${r.lengthM}m`
              : r.system === "gas"
                ? zh ? `GB 55009 明装燃气管 · ${r.lengthM}m` : `GB 55009 exposed gas · ${r.lengthM}m`
                : zh ? `连续重力坡度 · Ø110 i=1.5% / Ø50 i=2.0% · ${r.lengthM}m` : `Sloped gravity · Ø110 1.5% / Ø50 2.0% · ${r.lengthM}m`;

      metaList.push({
        input: { id: `plumb-${r.id}`, system: sys, segments: r.segments },
        highlightKey: r.id,
        kind: "run",
        isHighlighted: isHl,
        tooltipTitle: title,
        tooltipSubtitle: sub,
        skipTees: isStar,
        isJpStar: isStar,
      });
    }

    // 5. Underfloor Heating (UFH) — JGJ 142 continuous planar bifilar double-spiral loops at unified y = 0.032m
    //    with smooth 90° vertical riser bends directly into the 3D brass manifold ports (concealed inside kitchen base cabinet)
    //    & distinct supply (warm red-orange) vs return (golden amber-orange) counter-flow coloring!
    if (visibleSystems.heating && heating?.enabled && heating.loops.length) {
      const UFH_Y = 0.032;
      const manifoldCenterY = heating.manifold?.h ?? 0.37;
      const MANIFOLD_SUPPLY_Y = manifoldCenterY + 0.032; // Connects cleanly inside upper brass supply compression union
      const MANIFOLD_RETURN_Y = manifoldCenterY - 0.075; // Connects cleanly inside lower brass return compression union
      for (const loop of heating.loops) {
        const isLoopHl = highlightedRunId === loop.id || highlightedRunId === "UFH-MANIFOLD" || highlightedRunId === "UFH-ALL";
        const splitIdx = Math.max(
          1,
          Math.min(loop.path.length - 1, loop.coilSplitIndex ?? Math.floor(loop.path.length / 2)),
        );
        const supPts3D: P3[] = [];
        if (loop.manifoldPort) {
          supPts3D.push({ x: loop.manifoldPort.supplyAt.x, y: MANIFOLD_SUPPLY_Y, z: loop.manifoldPort.supplyAt.z });
        }
        for (const p of loop.supplyTrunk ?? []) {
          supPts3D.push({ x: p.x, y: UFH_Y, z: p.z });
        }
        for (let i = 0; i <= splitIdx && i < loop.path.length; i++) {
          const p = loop.path[i];
          supPts3D.push({ x: p.x, y: UFH_Y, z: p.z });
        }

        const retPts3D: P3[] = [];
        for (let i = splitIdx; i < loop.path.length; i++) {
          const p = loop.path[i];
          retPts3D.push({ x: p.x, y: UFH_Y, z: p.z });
        }
        for (const p of loop.returnTrunk ?? []) {
          retPts3D.push({ x: p.x, y: UFH_Y, z: p.z });
        }
        if (loop.manifoldPort) {
          retPts3D.push({ x: loop.manifoldPort.returnAt.x, y: MANIFOLD_RETURN_Y, z: loop.manifoldPort.returnAt.z });
        }

        const toSegs3D = (pts: P3[]) => {
          const segs: { a: P3; b: P3 }[] = [];
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1];
            const b = pts[i];
            if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) >= 0.004) {
              segs.push({ a, b });
            }
          }
          return segs;
        };

        const supSegs = toSegs3D(supPts3D);
        const retSegs = toSegs3D(retPts3D);
        const tooltipTitle = zh
          ? `${loop.id} ${loop.roomName[lang]}双回字地暖盘管 · PE-RT Ø20`
          : `${loop.id} ${loop.roomName[lang]} Bifilar Spiral UFH · PE-RT Ø20`;
        const tooltipSubtitle = zh
          ? `管间距 ${loop.spacingMm}mm · 采暖 ${loop.heatedAreaM2}㎡ · 管长 ${loop.pipeLengthM}m · 供水橙红 / 回水琥珀`
          : `${loop.spacingMm}mm pitch · ${loop.heatedAreaM2}㎡ · ${loop.pipeLengthM}m · Supply Red-Orange / Return Amber`;

        if (supSegs.length) {
          metaList.push({
            input: { id: `ufh-loop-${loop.id}-sup`, system: "heating_supply", segments: supSegs },
            highlightKey: loop.id,
            kind: "run",
            colorOverride: "#EA580C",
            isHighlighted: isLoopHl,
            tooltipTitle,
            tooltipSubtitle,
            skipTees: true,
          });
        }
        if (retSegs.length) {
          metaList.push({
            input: { id: `ufh-loop-${loop.id}-ret`, system: "heating_return", segments: retSegs },
            highlightKey: loop.id,
            kind: "run",
            colorOverride: "#F59E0B",
            isHighlighted: isLoopHl,
            tooltipTitle,
            tooltipSubtitle,
            skipTees: true,
          });
        }
      }
    }

    // Run Parallel Non-Overlapping 32mm Lane Routing Engine across all visible routes
    const combed = assignParallelConduitLanes(
      metaList.map((m) => m.input),
      {
        ceilingH: H,
        routingMode: electrical.settings.routingMode,
      },
    );

    // Multi-conduit galvanized gang pipe straps (every 800mm across >=2 parallel conduits)
    const gangStraps: GangPipeStrap[] = buildGangPipeStraps(combed);
    // Cold & Hot PPR twin ceiling suspension hangers (every 600mm)
    const twinHangers: TwinPprHanger[] = buildTwinPprHangers(combed, H);

    const out: RenderRoute[] = [];
    const powerCombedForCrossings: Array<{ id: string; segments: { a: P3; b: P3 }[] }> = [];
    const dataCombedForCrossings: { a: P3; b: P3 }[] = [];

    metaList.forEach((meta, idx) => {
      const path = combed[idx];
      if (!path?.segments.length) return;
      if (meta.input.system === "power") {
        powerCombedForCrossings.push({ id: meta.highlightKey, segments: path.segments });
      } else if (meta.input.system === "data") {
        dataCombedForCrossings.push(...path.segments);
      }
      const spec = getPipeSpec(meta.input.system, {
        powerStyle: powerConduitStyle,
        isJpHeader: meta.isJpStar,
      });
      const color = meta.colorOverride ?? spec.color;
      const bundle = buildSmoothRouteBundle(path.segments, meta.input.system, {
        powerStyle: powerConduitStyle,
        isJpHeader: meta.isJpStar,
      });

      const radMult = meta.isHighlighted ? 1.48 : 1;
      const pipeMatrices: THREE.Matrix4[] = [];
      const pipeSegments: { a: P3; b: P3 }[] = [];
      const jointMatrices: THREE.Matrix4[] = [];
      const scaledSegs: { a: P3; b: P3; radius: number }[] = [];

      for (const s of bundle.segments) {
        const r = s.radiusM * radMult;
        const m = segmentMatrix(s.a, s.b, r);
        if (m) {
          pipeMatrices.push(m);
          pipeSegments.push({ a: s.a, b: s.b });
          scaledSegs.push({ a: s.a, b: s.b, radius: r });
          // Smooth sphere seal at segment joints (eliminates micro-gaps around circular arc bends)
          jointMatrices.push(jointSphereMatrix(s.b, r * 1.03));
        }
      }
      if (!pipeMatrices.length) return;

      const teeMatrices = meta.skipTees
        ? []
        : bundle.teePoints.map((p) => jointSphereMatrix(p, spec.renderRadiusM * radMult * 1.42));

      // Keep single clamps only where a gang strap isn't already clamping the bundle
      const soloClamps =
        meta.input.system === "power" || meta.input.system === "data" || meta.input.system === "lighting"
          ? filterSingleClampsOutsideGangs(bundle.clamps, gangStraps)
          : bundle.clamps;
      const clampMatrices: THREE.Matrix4[] = [];
      for (const c of soloClamps) {
        const cm = clampMatrix({ ...c, radiusM: c.radiusM * radMult }, 0.018, 1.45);
        if (cm) clampMatrices.push(cm);
      }

      const insulationMatrices: THREE.Matrix4[] = [];
      for (const ins of bundle.insulationSegments) {
        const im = segmentMatrix(ins.a, ins.b, ins.radiusM * radMult);
        if (im) insulationMatrices.push(im);
      }

      const ringMarkerMatrices: THREE.Matrix4[] = [];
      for (const rm of bundle.ringMarkers) {
        const rmm = clampMatrix({ ...rm, radiusM: rm.radiusM * radMult }, 0.022, 1.15);
        if (rmm) ringMarkerMatrices.push(rmm);
      }

      const chevronMatrices = meta.isHighlighted ? buildFlowChevrons(scaledSegs, 1.15) : [];

      out.push({
        key: meta.input.id,
        system: meta.input.system,
        color,
        metalness: spec.metalness,
        roughness: spec.roughness,
        highlightKey: meta.highlightKey,
        kind: meta.kind,
        pipeMatrices,
        pipeSegments,
        jointMatrices,
        teeMatrices,
        clampMatrices,
        insulationMatrices,
        insulationColor: spec.insulationColor,
        ringMarkerMatrices,
        ringMarkerColor: spec.ringMarkerColor,
        chevronMatrices,
        flowPolylines: bundle.flowPolylines,
        renderRadiusM: spec.renderRadiusM * radMult,
        isHighlighted: meta.isHighlighted,
        isDimmed: anyHighlight && !meta.isHighlighted,
        tooltipTitle: meta.tooltipTitle,
        tooltipSubtitle: meta.tooltipSubtitle,
        baseOpacity: meta.baseOpacity,
      });
    });

    // Build InstancedMesh matrices for Multi-Conduit Gang Straps (bar + saddle humps + end mounting screws)
    const gangBarMats: THREE.Matrix4[] = [];
    const gangSaddleMats: THREE.Matrix4[] = [];
    const gangScrewMats: THREE.Matrix4[] = [];
    const qIdent = new THREE.Quaternion();

    for (const g of gangStraps) {
      if (g.axis === "horiz_x") {
        // Pipes run along X, strap spans along Z on top of pipes
        gangBarMats.push(
          new THREE.Matrix4().compose(
            new THREE.Vector3(g.center.x, g.center.y + 0.013, g.center.z),
            qIdent,
            new THREE.Vector3(0.034, 0.011, g.widthM),
          ),
        );
        for (const pp of g.pipePositions) {
          const sm = clampMatrix({ pos: pp, dir: g.pipeDir, radiusM: 0.011 }, 0.028, 1.44);
          if (sm) gangSaddleMats.push(sm);
        }
        for (const sp of g.screwPositions) {
          gangScrewMats.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(sp.x, sp.y + 0.02, sp.z),
              qIdent,
              new THREE.Vector3(0.0085, 0.008, 0.0085),
            ),
          );
        }
      } else if (g.axis === "horiz_z") {
        // Pipes run along Z, strap spans along X
        gangBarMats.push(
          new THREE.Matrix4().compose(
            new THREE.Vector3(g.center.x, g.center.y + 0.013, g.center.z),
            qIdent,
            new THREE.Vector3(g.widthM, 0.011, 0.034),
          ),
        );
        for (const pp of g.pipePositions) {
          const sm = clampMatrix({ pos: pp, dir: g.pipeDir, radiusM: 0.011 }, 0.028, 1.44);
          if (sm) gangSaddleMats.push(sm);
        }
        for (const sp of g.screwPositions) {
          gangScrewMats.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(sp.x, sp.y + 0.02, sp.z),
              qIdent,
              new THREE.Vector3(0.0085, 0.008, 0.0085),
            ),
          );
        }
      } else {
        // Vertical wall bundle: horizontal strap spans along spanDir (X or Z)
        const spansZ = Math.abs(g.spanDir.z) > Math.abs(g.spanDir.x);
        gangBarMats.push(
          new THREE.Matrix4().compose(
            new THREE.Vector3(g.center.x, g.center.y, g.center.z),
            qIdent,
            spansZ ? new THREE.Vector3(0.022, 0.028, g.widthM) : new THREE.Vector3(g.widthM, 0.028, 0.022),
          ),
        );
        for (const pp of g.pipePositions) {
          const sm = clampMatrix({ pos: pp, dir: g.pipeDir, radiusM: 0.011 }, 0.026, 1.42);
          if (sm) gangSaddleMats.push(sm);
        }
        for (const sp of g.screwPositions) {
          gangScrewMats.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(sp.x, sp.y, sp.z),
              qIdent,
              new THREE.Vector3(0.008, 0.008, 0.008),
            ),
          );
        }
      }
    }

    // Build InstancedMesh matrices for Cold/Hot PPR Twin Ceiling Hangers (threaded rod + crossbar + dual collars)
    const pprRodMats: THREE.Matrix4[] = [];
    const pprBracketMats: THREE.Matrix4[] = [];
    const pprCollarMats: THREE.Matrix4[] = [];

    for (const hgr of twinHangers) {
      const rodMat = segmentMatrix(hgr.topAnchor, hgr.bottomAnchor, 0.0045);
      if (rodMat) pprRodMats.push(rodMat);
      // Ceiling anchor flange plate
      pprBracketMats.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(hgr.topAnchor.x, hgr.topAnchor.y, hgr.topAnchor.z),
          qIdent,
          new THREE.Vector3(0.045, 0.006, 0.045),
        ),
      );
      // Cold pipe rubber-lined steel ring collar
      const coldRing = clampMatrix({ pos: hgr.coldPos, dir: hgr.pipeDir, radiusM: 0.0145 }, 0.022, 1.38);
      if (coldRing) pprCollarMats.push(coldRing);
      if (hgr.isTwin) {
        const hotRing = clampMatrix({ pos: hgr.hotPos, dir: hgr.pipeDir, radiusM: 0.018 }, 0.022, 1.24);
        if (hotRing) pprCollarMats.push(hotRing);
        // Connecting strut between hot & cold collars
        const bridgeMat = segmentMatrix(hgr.hotPos, hgr.coldPos, 0.0055);
        if (bridgeMat) pprRodMats.push(bridgeMat);
      }
    }

    return {
      routes: out,
      gangStrapBatches: { barMats: gangBarMats, saddleMats: gangSaddleMats, screwMats: gangScrewMats },
      twinPprHangerBatches: { rodMats: pprRodMats, bracketMats: pprBracketMats, collarMats: pprCollarMats },
      combedPowerRoutes: powerCombedForCrossings,
      combedDataSegs: dataCombedForCrossings,
    };
  }, [
    electrical,
    plumbing,
    heating,
    visibleSystems,
    highlightedCircuitId,
    highlightedRunId,
    anyHighlight,
    lang,
    zh,
    wallH,
    region,
    powerConduitStyle,
    roomNameMap,
  ]);

  // JGJ 142 Red Supply / Blue Return protective corrugated insulation sleeves at manifold drops & doorway crossings
  const ufhSleeveBatches = useMemo(() => {
    const redMats: THREE.Matrix4[] = [];
    const blueMats: THREE.Matrix4[] = [];
    if (!visibleSystems.heating || !heating?.enabled || !heating.loops.length) return { redMats, blueMats };
    const UFH_Y = 0.032;
    const manifoldCenterY = heating.manifold?.h ?? 0.37;
    const SLEEVE_R = 0.0142; // Ø28.4mm corrugated sleeve wrapping cleanly around Ø20mm PE-RT pipe
    for (const loop of heating.loops) {
      if (loop.manifoldPort) {
        const s = loop.manifoldPort.supplyAt;
        const r = loop.manifoldPort.returnAt;
        const mSup = segmentMatrix({ x: s.x, y: 0.09, z: s.z }, { x: s.x, y: manifoldCenterY + 0.012, z: s.z }, SLEEVE_R);
        const mRet = segmentMatrix({ x: r.x, y: 0.09, z: r.z }, { x: r.x, y: manifoldCenterY - 0.092, z: r.z }, SLEEVE_R);
        if (mSup) redMats.push(mSup);
        if (mRet) blueMats.push(mRet);
      }
      for (const sl of loop.doorwaySleeves ?? []) {
        const m = segmentMatrix(
          { x: sl.a.x, y: UFH_Y, z: sl.a.z },
          { x: sl.b.x, y: UFH_Y, z: sl.b.z },
          SLEEVE_R,
        );
        if (!m) continue;
        if (sl.kind === "supply") redMats.push(m);
        else blueMats.push(m);
      }
    }
    return { redMats, blueMats };
  }, [visibleSystems.heating, heating]);

  // Combined strong/weak & water/power crossings (aligned to exact combed 3D coordinates!)
  const crossings = useMemo<MepCrossing[]>(() => {
    return detectMepCrossings({
      circuits: visibleSystems.power
        ? (combedPowerRoutes.length ? combedPowerRoutes : electrical.circuits.filter((c) => c.cls !== "lighting"))
        : [],
      dataRoute: visibleSystems.data
        ? (combedDataSegs.length ? { segments: combedDataSegs } : electrical.dataRoute)
        : undefined,
      plumbingRuns: plumbing.runs.filter(
        (r) => (r.system === "cold" && visibleSystems.cold) || (r.system === "hot" && visibleSystems.hot),
      ),
    });
  }, [combedPowerRoutes, combedDataSegs, electrical.circuits, electrical.dataRoute, plumbing.runs, visibleSystems]);

  // Dual Left-Hot / Right-Cold 150mm outlets & Drain PVC-U fittings
  const dualWaterOutlets = useMemo<DualWaterOutlet[]>(() => {
    if (!floorplan || (!visibleSystems.hot && !visibleSystems.cold)) return [];
    return computeDualWaterOutlets(floorplan, plumbing.fixtures);
  }, [floorplan, plumbing.fixtures, visibleSystems.hot, visibleSystems.cold]);

  const drainFittings = useMemo<DrainFittingDetail[]>(() => {
    if (!visibleSystems.drain) return [];
    return computeDrainFittings(plumbing);
  }, [plumbing, visibleSystems.drain]);

  // Inter-floor multi-level vertical risers
  const risers = useMemo<MepVerticalRiser[]>(() => {
    const byId = new Map<string, MepVerticalRiser>();
    for (const r of [...(electrical.risers ?? []), ...(plumbing.risers ?? [])]) {
      if (r.system === "power" && !visibleSystems.power) continue;
      if (r.system === "data" && !visibleSystems.data) continue;
      if (r.system === "cold" && !visibleSystems.cold) continue;
      if (r.system === "hot" && !visibleSystems.hot) continue;
      if (r.system === "drain" && !visibleSystems.drain) continue;
      byId.set(r.id, r);
    }
    return [...byId.values()];
  }, [electrical.risers, plumbing.risers, visibleSystems]);

  // Wall-aligned 86 recessed boxes (body + dark cavity + metallic locknut glands), ceiling fixtures & non-dual plumbing nodes
  const { box86Groups, plumbNodeGroups, ceilingFixtures } = useMemo(() => {
    type BoxBatch = {
      bodyMatrices: THREE.Matrix4[];
      innerMatrices: THREE.Matrix4[];
      locknutMatrices: THREE.Matrix4[];
      items: MepTooltipInfo[];
      dimmed: boolean;
    };
    const boxes = new Map<string, BoxBatch>();
    const pNodes = new Map<string, { matrices: THREE.Matrix4[]; items: MepTooltipInfo[]; dimmed: boolean }>();
    const ceilList: Array<{ pt: ElecPoint; conduitY: number; color: string; dimmed: boolean; tooltip: MepTooltipInfo }> = [];

    const wallPoses = floorplan
      ? computeWallBoxPoses(floorplan, electrical.points, electrical.settings.routingMode)
      : electrical.points
          .filter((p) => p.mount === "wall")
          .map((point) => ({
            point,
            pos: { x: point.at.x, y: point.h, z: point.at.z },
            rotY: 0,
            isWeak: point.cls === "data",
            hasTopEntry: point.cls === "lighting",
            hasBottomEntry: point.cls !== "lighting",
          }));

    const q = new THREE.Quaternion();
    const s1 = new THREE.Vector3(1, 1, 1);

    const dataBranchByPoint = new Map<string, string>();
    for (const br of electrical.dataRoute?.branches ?? []) dataBranchByPoint.set(br.pointId, br.id);

    for (const pose of wallPoses) {
      const pt = pose.point;
      if (pt.cls === "data" && !visibleSystems.data) continue;
      if (pt.cls === "lighting" && !visibleSystems.lighting) continue;
      if (pt.cls !== "data" && pt.cls !== "lighting" && !visibleSystems.power) continue;
      const dataBranchId = pt.cls === "data" ? dataBranchByPoint.get(pt.id) : undefined;
      const hlMatch =
        selectedPointId === pt.id ||
        (pt.cls === "data"
          ? highlightedCircuitId === "DATA" || (dataBranchId !== undefined && highlightedCircuitId === dataBranchId)
          : highlightedCircuitId === pt.circuitId);
      const dimmed = anyHighlight && !hlMatch;
      const col = pt.cls === "data" ? "#2563EB" : pt.cls === "lighting" ? "#F59E0B" : powerSpec.color;
      const tooltip = buildElecTooltip(pt, lang, circuitById, roomNameMap, powerSpec.color);

      const k = `${col}|${dimmed ? 1 : 0}`;
      q.setFromAxisAngle(UP, pose.rotY);
      const bodyMat = new THREE.Matrix4().compose(new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z), q, s1);
      // Recessed front dark cavity shifted +0.022m along box local +Z
      const localZ = new THREE.Vector3(Math.sin(pose.rotY), 0, Math.cos(pose.rotY));
      const innerPos = new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z).addScaledVector(localZ, 0.021);
      const innerMat = new THREE.Matrix4().compose(innerPos, q, s1);

      // Silver metallic locknut gland at top or bottom of 86 box
      const glandY = pose.hasBottomEntry ? pose.pos.y - 0.05 : pose.pos.y + 0.05;
      const lockMat = new THREE.Matrix4().compose(new THREE.Vector3(pose.pos.x, glandY, pose.pos.z), new THREE.Quaternion(), s1);

      const entry = boxes.get(k);
      if (entry) {
        entry.bodyMatrices.push(bodyMat);
        entry.innerMatrices.push(innerMat);
        entry.locknutMatrices.push(lockMat);
        entry.items.push(tooltip);
      } else {
        boxes.set(k, {
          bodyMatrices: [bodyMat],
          innerMatrices: [innerMat],
          locknutMatrices: [lockMat],
          items: [tooltip],
          dimmed,
        });
      }
    }

    for (const pt of electrical.points) {
      if (pt.mount !== "ceiling") continue;
      if (pt.cls === "data" && !visibleSystems.data) continue;
      if (pt.cls === "lighting" && !visibleSystems.lighting) continue;
      if (pt.cls !== "data" && pt.cls !== "lighting" && !visibleSystems.power) continue;
      const dataBranchId = pt.cls === "data" ? dataBranchByPoint.get(pt.id) : undefined;
      const hlMatch =
        selectedPointId === pt.id ||
        (pt.cls === "data"
          ? highlightedCircuitId === "DATA" || (dataBranchId !== undefined && highlightedCircuitId === dataBranchId)
          : highlightedCircuitId === pt.circuitId);
      const dimmed = anyHighlight && !hlMatch;
      const col = pt.cls === "data" ? "#2563EB" : pt.cls === "lighting" ? "#F59E0B" : powerSpec.color;
      const conduitY = findCeilingConduitY(pt, electrical, wallH);
      const tooltip = buildElecTooltip(pt, lang, circuitById, roomNameMap, powerSpec.color, conduitY);
      ceilList.push({ pt, conduitY, color: col, dimmed, tooltip });
    }

    const dualIds = new Set(dualWaterOutlets.map((d) => d.fixtureId));
    for (const f of plumbing.fixtures) {
      if (dualIds.has(f.id)) continue; // Rendered as realistic 150mm dual female-threaded elbows!
      const hasHot = f.systems.includes("hot");
      const hasCold = f.systems.includes("cold");
      const hasDrain = f.systems.includes("drain");
      if (
        !(hasHot && visibleSystems.hot) &&
        !(hasCold && visibleSystems.cold) &&
        !(hasDrain && visibleSystems.drain)
      ) {
        continue;
      }
      const col = hasHot && visibleSystems.hot ? "#EF4444" : hasCold && visibleSystems.cold ? "#0EA5E9" : "#64748B";
      const dimmed = anyHighlight && !highlightedRunId;
      const tooltip = buildPlumbTooltip(f, lang, roomNameMap, electrical.settings.ceilingH);
      const k = `${col}|${dimmed ? 1 : 0}`;
      const m = new THREE.Matrix4().makeTranslation(f.at.x, f.h, f.at.z);
      const entry = pNodes.get(k);
      if (entry) {
        entry.matrices.push(m);
        entry.items.push(tooltip);
      } else {
        pNodes.set(k, { matrices: [m], items: [tooltip], dimmed });
      }
    }

    return {
      box86Groups: [...boxes.entries()],
      plumbNodeGroups: [...pNodes.entries()],
      ceilingFixtures: ceilList,
    };
  }, [
    floorplan,
    electrical,
    plumbing.fixtures,
    dualWaterOutlets,
    visibleSystems,
    highlightedCircuitId,
    highlightedRunId,
    selectedPointId,
    anyHighlight,
    wallH,
    lang,
    circuitById,
    roomNameMap,
    powerSpec.color,
  ]);

  // Active 3D Height Dimension Ruler targets
  const effectiveRulerTargets = useMemo<HeightRulerTarget[]>(() => {
    if (!showHeightRuler) return [];
    if (heightRulerTargets && heightRulerTargets.length > 0) return heightRulerTargets;
    return selectDefaultHeightRulerTargets(electrical, plumbing, powerConduitStyle);
  }, [showHeightRuler, heightRulerTargets, electrical, plumbing, powerConduitStyle]);

  const boxOpacity = anyHighlight ? 0.32 : 1;
  const showMultiFloorRisers = Boolean(levels?.enabled && levels.levels.length > 1 && viewMode !== "single");
  const sortedLevels = useMemo(
    () => (levels?.levels ? [...levels.levels].sort((a, b) => a.levelIndex - b.levelIndex) : []),
    [levels],
  );
  const riserSpan = useMemo(() => {
    if (!showMultiFloorRisers || !levels || sortedLevels.length < 2) return null;
    const lowest = sortedLevels[0];
    const highest = sortedLevels[sortedLevels.length - 1];
    const fromY = computeLevelRenderOffsetY(levels, lowest.levelIndex, viewMode);
    const toY = computeLevelRenderOffsetY(levels, highest.levelIndex, viewMode) + (highest.ceilingHeightM || wallH);
    const sleeveYs = sortedLevels.map((lvl) => ({
      levelIndex: lvl.levelIndex,
      y: computeLevelRenderOffsetY(levels, lvl.levelIndex, viewMode),
    }));
    return { fromY, toY, sleeveYs };
  }, [showMultiFloorRisers, levels, sortedLevels, viewMode, wallH]);

  const panelMount = useMemo(
    () =>
      electrical.panel
        ? resolveWallMount(floorplan, electrical.panel.roomId, electrical.panel.wall, electrical.panel.at, electrical.panel.h, 0.34, true)
        : { rotY: 0 },
    [floorplan, electrical.panel],
  );
  const netMount = useMemo(
    () =>
      electrical.networkBox
        ? resolveWallMount(floorplan, electrical.networkBox.roomId, electrical.networkBox.wall, electrical.networkBox.at, electrical.networkBox.h, 0.25, true)
        : { rotY: 0 },
    [floorplan, electrical.networkBox],
  );
  const supplyMount = useMemo(
    () =>
      plumbing.supply
        ? resolveWallMount(floorplan, plumbing.supply.roomId, plumbing.supply.wall, plumbing.supply.at, plumbing.supply.h, 0.28, true)
        : { rotY: 0 },
    [floorplan, plumbing.supply],
  );
  const ufhMount = useMemo(
    () =>
      heating?.manifold
        ? resolveWallMount(
            floorplan,
            heating.manifold.roomId,
            heating.manifold.wallIndex,
            heating.manifold.at,
            heating.manifold.h ?? 0.37,
            0.26,
            false,
          )
        : { rotY: 0 },
    [floorplan, heating?.manifold],
  );
  const lightingCircuitCount = useMemo(
    () => electrical.circuits.filter((c) => c.cls === "lighting").length,
    [electrical.circuits],
  );
  const dataStarCount = electrical.dataRoute?.branches?.length ?? electrical.totals.dataPoints;

  return (
    <group name="mep-overlay-3d">
      <group name="mep-active-level" position={[0, activeOffsetY, 0]}>
        {/* Parallel 35mm Combed Conduits/Pipes, Smooth Big-Arc Bends, Pipe Clamps, Insulation Sleeves & Animated Flow Pulses */}
        {routes.map((rt) => {
          const op = rt.isDimmed ? Math.min(0.12, rt.baseOpacity ?? 0.12) : (rt.baseOpacity ?? 1);
          const em = rt.isHighlighted ? 0.68 : rt.baseOpacity ? 0.08 : 0.16;
          const handleClick =
            rt.kind === "circuit" && onSelectCircuit
              ? () => {
                  onSelectPoint?.(null, null);
                  onSelectCircuit(highlightedCircuitId === rt.highlightKey ? null : rt.highlightKey);
                }
              : rt.kind === "run" && onSelectRun
                ? () => {
                    onSelectPoint?.(null, null);
                    onSelectRun(highlightedRunId === rt.highlightKey ? null : rt.highlightKey);
                  }
                : undefined;

          return (
            <group key={rt.key}>
              {/* Core smooth-arc pipe segments */}
              <InstancedBatch
                geometry={unitCyl}
                color={rt.color}
                matrices={rt.pipeMatrices}
                opacity={op}
                emissiveIntensity={em}
                metalness={rt.metalness}
                roughness={rt.roughness}
                onClick={handleClick}
                onHoverIndex={(idx) => handleHoverIndexOnRoute(rt, rt.pipeSegments, idx)}
              />
              {/* Smooth circular arc joint seals */}
              <InstancedBatch
                geometry={unitSph}
                color={rt.color}
                matrices={rt.jointMatrices}
                opacity={op}
                emissiveIntensity={em}
                metalness={rt.metalness}
                roughness={rt.roughness}
              />
              {/* Branch Tee Fittings */}
              <InstancedBatch
                geometry={unitSph}
                color={rt.color}
                matrices={rt.teeMatrices}
                opacity={op}
                emissiveIntensity={em * 1.1}
                metalness={0.42}
                roughness={0.28}
              />
              {/* Straight-run Pipe Clamps (管卡) every 0.88m */}
              <InstancedBatch
                geometry={unitCyl}
                color="#334155"
                matrices={rt.clampMatrices}
                opacity={op}
                emissiveIntensity={0.05}
                metalness={0.76}
                roughness={0.32}
              />
              {/* Hot Water & Recirc Elastomeric Foam Insulation Sleeves (橡塑保温棉) */}
              {rt.insulationMatrices.length > 0 && rt.insulationColor && (
                <InstancedBatch
                  geometry={unitCyl}
                  color={rt.insulationColor}
                  matrices={rt.insulationMatrices}
                  opacity={op}
                  emissiveIntensity={0.06}
                  metalness={0.08}
                  roughness={0.82}
                />
              )}
              {/* Zero-Cold-Water Recirc Bright Orange Ring Markers */}
              {rt.ringMarkerMatrices.length > 0 && rt.ringMarkerColor && (
                <InstancedBatch
                  geometry={unitCyl}
                  color={rt.ringMarkerColor}
                  matrices={rt.ringMarkerMatrices}
                  opacity={op}
                  emissiveIntensity={0.55}
                  metalness={0.2}
                  roughness={0.3}
                />
              )}
              {/* Highlighted Circuit/Run: Glowing Animated Flow Pulses + Directional Chevrons */}
              {rt.isHighlighted && rt.flowPolylines.length > 0 && (
                <AnimatedFlowPulses polylines={rt.flowPolylines} color={rt.color} radiusM={rt.renderRadiusM} />
              )}
              {rt.chevronMatrices.length > 0 && (
                <InstancedBatch
                  geometry={unitCone}
                  color="#FFFFFF"
                  matrices={rt.chevronMatrices}
                  opacity={0.95}
                  emissiveIntensity={0.95}
                  toneMapped={false}
                />
              )}
            </group>
          );
        })}

        {/* Silver-Gray Reflective Grid Foil Underlay Mat beneath Dry-Zone UFH Coils (y = 0.018m) */}
        {visibleSystems.heating && heating?.enabled && heating.loops.length > 0 && (
          <UfhReflectiveGridOverlay
            heating={heating}
            dimmed={anyHighlight && !highlightedRunId?.startsWith("H") && highlightedRunId !== "UFH-MANIFOLD"}
          />
        )}

        {/* JGJ 142 Red Supply / Blue Return Corrugated Protective Sleeves (分集水器下引护套管 + 过门伸缩缝波纹护套管) */}
        {(ufhSleeveBatches.redMats.length > 0 || ufhSleeveBatches.blueMats.length > 0) && (
          <group name="mep-ufh-corrugated-sleeves">
            {ufhSleeveBatches.redMats.length > 0 && (
              <InstancedBatch
                geometry={unitCyl}
                color="#DC2626"
                matrices={ufhSleeveBatches.redMats}
                opacity={anyHighlight && !highlightedRunId?.startsWith("H") && highlightedRunId !== "UFH-MANIFOLD" ? 0.16 : 0.94}
                emissiveIntensity={0.22}
                metalness={0.1}
                roughness={0.48}
              />
            )}
            {ufhSleeveBatches.blueMats.length > 0 && (
              <InstancedBatch
                geometry={unitCyl}
                color="#0284C7"
                matrices={ufhSleeveBatches.blueMats}
                opacity={anyHighlight && !highlightedRunId?.startsWith("H") && highlightedRunId !== "UFH-MANIFOLD" ? 0.16 : 0.94}
                emissiveIntensity={0.22}
                metalness={0.1}
                roughness={0.48}
              />
            )}
          </group>
        )}

        {/* Galvanized Multi-Conduit Gang Pipe Straps (长排联合骑马卡 + 两侧固定螺丝帽 every 800mm) */}
        {gangStrapBatches.barMats.length > 0 && (
          <group name="mep-gang-pipe-straps">
            <InstancedBatch
              geometry={unitBox}
              color="#475569"
              matrices={gangStrapBatches.barMats}
              opacity={anyHighlight ? 0.16 : 1}
              emissiveIntensity={0.08}
              metalness={0.78}
              roughness={0.3}
            />
            <InstancedBatch
              geometry={unitCyl}
              color="#334155"
              matrices={gangStrapBatches.saddleMats}
              opacity={anyHighlight ? 0.14 : 1}
              emissiveIntensity={0.05}
              metalness={0.76}
              roughness={0.32}
            />
            <InstancedBatch
              geometry={unitCyl}
              color="#F8FAFC"
              matrices={gangStrapBatches.screwMats}
              opacity={anyHighlight ? 0.16 : 1}
              emissiveIntensity={0.22}
              metalness={0.92}
              roughness={0.16}
            />
          </group>
        )}

        {/* Cold & Hot PPR Ceiling Twin Pipe Suspension Hangers (冷热 PPR 双管吊卡支架 every 600mm) */}
        {(visibleSystems.cold || visibleSystems.hot) && twinPprHangerBatches.rodMats.length > 0 && (
          <group name="mep-twin-ppr-hangers">
            <InstancedBatch
              geometry={unitCyl}
              color="#CBD5E1"
              matrices={twinPprHangerBatches.rodMats}
              opacity={anyHighlight && !highlightedRunId ? 0.14 : 1}
              emissiveIntensity={0.06}
              metalness={0.84}
              roughness={0.24}
            />
            <InstancedBatch
              geometry={unitBox}
              color="#64748B"
              matrices={twinPprHangerBatches.bracketMats}
              opacity={anyHighlight && !highlightedRunId ? 0.14 : 1}
              emissiveIntensity={0.04}
              metalness={0.76}
              roughness={0.34}
            />
            <InstancedBatch
              geometry={unitCyl}
              color="#334155"
              matrices={twinPprHangerBatches.collarMats}
              opacity={anyHighlight && !highlightedRunId ? 0.14 : 1}
              emissiveIntensity={0.05}
              metalness={0.74}
              roughness={0.32}
            />
          </group>
        )}

        {/* Strong × Weak 3D Raised Crossing Bridges (过桥弯) + 300mm Silver Aluminum Foil Wrap */}
        {crossings.map((cr) => {
          const dimmed = anyHighlight && highlightedCircuitId !== cr.circuitId && highlightedRunId !== cr.otherId;
          return (
            <CrossingBridgeMesh
              key={cr.id}
              crossing={cr}
              dimmed={dimmed}
              powerColor={powerSpec.color}
              unitCyl={unitCyl}
            />
          );
        })}

        {/* Wall-Aligned Recessed 86 Junction Boxes (86×86×50mm red/blue) + Dark Cavities + Silver Metallic Locknut Glands */}
        {box86Groups.map(([k, grp]) => {
          const color = k.split("|")[0];
          const op = grp.dimmed ? 0.12 : 1;
          return (
            <group key={`b86-${k}`}>
              <InstancedBatch
                geometry={unitBox86}
                color={color}
                matrices={grp.bodyMatrices}
                opacity={op}
                emissiveIntensity={0.18}
                metalness={0.16}
                roughness={0.44}
                onHoverIndex={(idx) => handleHoverNode(idx === null ? null : (grp.items[idx] ?? null))}
                onClickIndex={(idx) => {
                  const item = grp.items[idx];
                  if (item) handleClickNode(item);
                }}
              />
              <InstancedBatch
                geometry={unitBox86Inner}
                color="#0F172A"
                matrices={grp.innerMatrices}
                opacity={op}
                emissiveIntensity={0.04}
                metalness={0.2}
                roughness={0.72}
              />
              <InstancedBatch
                geometry={unitLocknut}
                color="#CBD5E1"
                matrices={grp.locknutMatrices}
                opacity={op}
                emissiveIntensity={0.1}
                metalness={0.84}
                roughness={0.24}
              />
            </group>
          );
        })}

        {/* Ceiling Octagonal Boxes + Downlights / Fans / PoE APs */}
        {(() => {
          let lightIdx = 0;
          return ceilingFixtures.map((cf) => {
            const isPrimaryLight = cf.pt.device === "light" && lightIdx++ === 0;
            return (
              <CeilingFixtureAssembly
                key={`ceil-${cf.pt.id}`}
                pt={cf.pt}
                conduitY={cf.conduitY}
                color={cf.color}
                dimmed={cf.dimmed}
                active={activeTooltip?.id === cf.tooltip.id}
                tooltip={cf.tooltip}
                region={region}
                isPrimaryLight={isPrimaryLight}
                zh={zh}
                onHover={handleHoverNode}
                onClick={handleClickNode}
              />
            );
          });
        })()}

        {/* Kitchen & Bath Standard Left-Hot / Right-Cold 150mm Dual Female-Threaded Elbows */}
        <DualWaterOutletMeshes outlets={dualWaterOutlets} dimmed={anyHighlight && !highlightedRunId} zh={zh} />

        {/* Drain PVC-U 45° Wyes, S/P-Traps & Floor Drain Bellmouth Sockets */}
        <DrainFittingMeshes fittings={drainFittings} dimmed={anyHighlight && !highlightedRunId} />

        {/* Single-port Plumbing Valve Nodes */}
        {plumbNodeGroups.map(([k, grp]) => {
          const color = k.split("|")[0];
          return (
            <InstancedBatch
              key={`p-${k}`}
              geometry={unitNodeSph}
              color={color}
              matrices={grp.matrices}
              opacity={grp.dimmed ? 0.12 : 1}
              emissiveIntensity={0.24}
              onHoverIndex={(idx) => handleHoverNode(idx === null ? null : (grp.items[idx] ?? null))}
              onClickIndex={(idx) => {
                const item = grp.items[idx];
                if (item) handleClickNode(item);
              }}
            />
          );
        })}

        {/* Realistic PZ30 Strong-Power Distribution Panel */}
        {visibleSystems.power && electrical.panel && (() => {
          const dbPlaqueText = isHk
            ? zh ? "PZ30 · HK 32A 环形" : "PZ30 · HK 32A Ring"
            : isSg
              ? zh ? "PZ30 · SG 明装线槽" : "PZ30 · SG Trunking"
              : isMo
                ? zh ? "PZ30 · CEM 220V" : "PZ30 · MO CEM"
                : isJp
                  ? zh ? "分電盤 · 100V/200V" : "DB · JP 100/200V"
                  : zh ? "PZ30 强电配电箱" : "PZ30 DB Panel";
          const panelTip: MepTooltipInfo = {
            id: "equip-db-panel",
            title: dbPlaqueText,
            subtitle: zh
              ? `${electrical.totals.circuits} 回路 · 估算 ${electrical.totals.demandA}A · ${electrical.voltage}V · ${electrical.standard.code}`
              : `${electrical.totals.circuits} circuits · ~${electrical.totals.demandA}A · ${electrical.voltage}V`,
            color: hasRingFinal ? "#10B981" : powerSpec.color,
            pos: [electrical.panel.at.x, electrical.panel.h + 0.36, electrical.panel.at.z],
          };
          return (
            <Pz30DistributionBox
              pos={[electrical.panel.at.x, electrical.panel.h, electrical.panel.at.z]}
              rotY={panelMount.rotY}
              maxWidthM={panelMount.maxWidthM}
              circuitCount={electrical.circuits.length}
              lightingCount={lightingCircuitCount}
              powerColor={powerSpec.color}
              plaqueText={dbPlaqueText}
              plaqueBg={isSg ? "#991B1B" : hasRingFinal ? "#065F46" : "#0F172A"}
              plaqueFg={isSg ? "#FEE2E2" : "#FDE68A"}
              hasRingFinal={hasRingFinal}
              boxOpacity={boxOpacity}
              onOver={() => handleHoverNode(panelTip)}
              onOut={() => handleHoverNode(null)}
              onClick={() => handleClickNode(panelTip)}
            />
          );
        })()}

        {/* Realistic NET Weak-Current Fiber Box */}
        {visibleSystems.data && electrical.networkBox && (() => {
          const netTip: MepTooltipInfo = {
            id: "equip-net-box",
            title: zh ? "NET 弱电光纤箱" : "NET Fiber Box",
            subtitle: zh
              ? `${electrical.totals.dataPoints} 弱电网口 · Cat6 约 ${electrical.totals.cat6M}m`
              : `${electrical.totals.dataPoints} data points · Cat6 ${electrical.totals.cat6M}m`,
            color: "#2563EB",
            pos: [electrical.networkBox.at.x, electrical.networkBox.h + 0.28, electrical.networkBox.at.z],
          };
          return (
            <NetWeakCurrentBox
              pos={[electrical.networkBox.at.x, electrical.networkBox.h, electrical.networkBox.at.z]}
              rotY={netMount.rotY}
              maxWidthM={netMount.maxWidthM}
              branchCount={dataStarCount}
              plaqueText={zh ? `NET 星型弱电箱 (${dataStarCount}管)` : `NET Star Box (${dataStarCount})`}
              boxOpacity={boxOpacity}
              onOver={() => handleHoverNode(netTip)}
              onOut={() => handleHoverNode(null)}
              onClick={() => handleClickNode(netTip)}
            />
          );
        })()}

        {/* Main Water Valve / Japan Header Box */}
        {visibleSystems.cold && plumbing.supply && (() => {
          const valveLabel = isJpHeader
            ? zh ? "さや管ヘッダー分水器" : "JP Header Box (PEX)"
            : isSg
              ? zh ? "PUB 检修口 600×600" : "PUB Hatch 600x600"
              : isHk
                ? zh ? "WSD 无铅铜喉总阀" : "WSD Lead-Free Valve"
                : isMo
                  ? zh ? "DSSCU 给水总阀" : "DSSCU Water Valve"
                  : zh ? "总水阀" : "Main Valve";
          const valveTip: MepTooltipInfo = {
            id: "equip-main-valve",
            title: valveLabel,
            subtitle: zh
              ? `${plumbing.standard.plumbingPipeSpec.cold} · 冷水管 ${plumbing.totals.coldPipeM}m · 热水管 ${plumbing.totals.hotPipeM}m`
              : `${plumbing.standard.plumbingPipeSpec.cold} · Cold ${plumbing.totals.coldPipeM}m · Hot ${plumbing.totals.hotPipeM}m`,
            color: "#0EA5E9",
            pos: [plumbing.supply.at.x, plumbing.supply.h + 0.34, plumbing.supply.at.z],
          };
          return (
            <group
              position={[plumbing.supply.at.x, plumbing.supply.h, plumbing.supply.at.z]}
              rotation={[0, supplyMount.rotY, 0]}
              onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(valveTip); }}
              onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
              onClick={(e) => { e.stopPropagation(); handleClickNode(valveTip); }}
            >
              {isJpHeader ? (
                <>
                  <mesh>
                    <boxGeometry args={[0.38, 0.28, 0.12]} />
                    <meshStandardMaterial color="#1E293B" emissive="#0284C7" emissiveIntensity={0.24} roughness={0.32} metalness={0.4} transparent={boxOpacity < 1} opacity={boxOpacity} />
                  </mesh>
                  <mesh position={[0, 0.058, 0.065]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.018, 0.018, 0.32, 12]} />
                    <meshStandardMaterial color="#F43F5E" emissive="#FB7185" emissiveIntensity={0.55} metalness={0.45} />
                  </mesh>
                  <mesh position={[0, -0.058, 0.065]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.018, 0.018, 0.32, 12]} />
                    <meshStandardMaterial color="#0EA5E9" emissive="#38BDF8" emissiveIntensity={0.55} metalness={0.45} />
                  </mesh>
                  <EquipmentPlaque text={valveLabel} bg="#0369A1" fg="#F0F9FF" position={[0, 0.27, 0]} width={0.48} opacity={boxOpacity} />
                </>
              ) : (
                <>
                  <mesh>
                    <cylinderGeometry args={[0.036, 0.036, 0.36, 14]} />
                    <meshStandardMaterial color="#0EA5E9" metalness={0.25} roughness={0.32} transparent={boxOpacity < 1} opacity={boxOpacity} />
                  </mesh>
                  <mesh position={[0, 0.04, 0.048]} rotation={[0, 0, Math.PI / 2]}>
                    <boxGeometry args={[0.022, 0.12, 0.022]} />
                    <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={0.28} />
                  </mesh>
                  <EquipmentPlaque text={valveLabel} bg="#0284C7" fg="#F0F9FF" position={[0, 0.28, 0]} width={isSg || isHk ? 0.44 : 0.3} opacity={boxOpacity} />
                </>
              )}
            </group>
          );
        })()}

        {/* Main PVC-U Ø110mm Soil Stacks */}
        {visibleSystems.drain &&
          plumbing.stacks.map((st, idx) => {
            const stackTip: MepTooltipInfo = {
              id: `equip-stack-${st.id}`,
              title: zh ? `PVC-U Ø110 主立管 S${idx + 1}` : `PVC-U Ø110 Stack S${idx + 1}`,
              subtitle: zh
                ? `PVC-U Ø110 主干 · Ø50 支管 ${plumbing.totals.drain50M}m`
                : `PVC-U Ø110 main · Ø50 branch ${plumbing.totals.drain50M}m`,
              color: "#64748B",
              pos: [st.at.x, Math.min(wallH - 0.2, 1.85), st.at.z],
            };
            return (
              <group
                key={st.id}
                position={[st.at.x, 0, st.at.z]}
                onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(stackTip); }}
                onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
                onClick={(e) => { e.stopPropagation(); handleClickNode(stackTip); }}
              >
                <mesh position={[0, wallH / 2, 0]}>
                  <cylinderGeometry args={[0.055, 0.055, wallH, 16]} />
                  <meshStandardMaterial color="#64748B" roughness={0.52} metalness={0.14} transparent={boxOpacity < 1} opacity={boxOpacity} />
                </mesh>
                {[0.6, 1.4, 2.2].filter((y) => y < wallH - 0.1).map((y) => (
                  <mesh key={y} position={[0, y, 0]}>
                    <cylinderGeometry args={[0.066, 0.066, 0.032, 16]} />
                    <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.3} transparent={boxOpacity < 1} opacity={boxOpacity} />
                  </mesh>
                ))}
                <EquipmentPlaque
                  text={zh ? `Ø110 主立管 S${idx + 1}` : `Ø110 Stack S${idx + 1}`}
                  bg="#334155"
                  fg="#F1F5F9"
                  position={[0, Math.min(wallH - 0.25, 1.75), 0]}
                  width={0.38}
                  opacity={boxOpacity}
                />
              </group>
            );
          })}

        {/* 3D Copper/Brass UFH Distribution Manifold (上下双排黄铜集管 + 红/蓝温控阀头) */}
        {visibleSystems.heating && heating?.enabled && heating.manifold && (() => {
          const isManifoldHl = highlightedRunId === "UFH-MANIFOLD" || highlightedRunId === "UFH-ALL";
          const manifoldY = heating.manifold.h ?? 0.37;
          const enc = heating.manifold.enclosureKind;
          const inKitchenCab = enc === "kitchen_base" || enc === "kitchen_counter" || enc === "kitchen_cabinet_zone";
          const ufhTip: MepTooltipInfo = {
            id: "equip-ufh-manifold",
            title: inKitchenCab
              ? zh
                ? `厨房橱柜地柜内 · 铜质分集水器 (${heating.totals.loopCount} 回路)`
                : `In Kitchen Base Cabinet · Brass Manifold (${heating.totals.loopCount} Loops)`
              : zh
                ? `暗装铜质分集水器 · ${heating.totals.loopCount} 回路`
                : `Concealed Brass Manifold · ${heating.totals.loopCount} Loops`,
            subtitle: zh
              ? `离地 ${Math.round(manifoldY * 1000)}mm · 采暖面积 ${heating.totals.heatedAreaM2}㎡ · 盘管总长 ${heating.totals.pipeLengthM}m · PE-RT Ø20`
              : `H=${Math.round(manifoldY * 1000)}mm · Heated ${heating.totals.heatedAreaM2}㎡ · Total ${heating.totals.pipeLengthM}m · PE-RT Ø20`,
            color: "#EA580C",
            pos: [heating.manifold.at.x, manifoldY + 0.38, heating.manifold.at.z],
          };
          return (
            <CopperUfhManifold
              pos={[heating.manifold.at.x, manifoldY, heating.manifold.at.z]}
              rotY={ufhMount.rotY}
              maxWidthM={ufhMount.maxWidthM}
              barLenOverrideM={heating.manifold.barLenM}
              inKitchenCabinet={inKitchenCab}
              ports={heating.totals.loopCount}
              heatedAreaM2={heating.totals.heatedAreaM2}
              pipeLengthM={heating.totals.pipeLengthM}
              zh={zh}
              boxOpacity={boxOpacity}
              isHighlighted={isManifoldHl}
              onOver={() => handleHoverNode(ufhTip)}
              onOut={() => handleHoverNode(null)}
              onClick={() => {
                handleClickNode(ufhTip);
                onSelectPoint?.(null, null);
                onSelectRun?.(isManifoldHl ? null : "UFH-MANIFOLD");
              }}
            />
          );
        })()}

        {/* AC Outdoor Units */}
        {visibleSystems.hvac &&
          electrical.refrigerant &&
          electrical.acOutdoors.map((ac, idx) => {
            const acTip: MepTooltipInfo = {
              id: `equip-ac-${ac.id}`,
              title: zh ? `AC 空调外机 #${idx + 1}` : `AC Outdoor Unit #${idx + 1}`,
              subtitle: zh ? `冷媒管主干约 ${electrical.refrigerant!.lengthM}m` : `Refrigerant trunk ${electrical.refrigerant!.lengthM}m`,
              color: "#0F766E",
              pos: [ac.at.x, ac.h + 0.31, ac.at.z],
            };
            return (
              <group
                key={ac.id}
                position={[ac.at.x, ac.h, ac.at.z]}
                onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(acTip); }}
                onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
                onClick={(e) => { e.stopPropagation(); handleClickNode(acTip); }}
              >
                <mesh>
                  <boxGeometry args={[0.42, 0.3, 0.18]} />
                  <meshStandardMaterial color="#0F766E" roughness={0.42} transparent={boxOpacity < 1} opacity={boxOpacity} />
                </mesh>
                <EquipmentPlaque text={zh ? `AC 外机 #${idx + 1}` : `AC Unit #${idx + 1}`} bg="#0F766E" fg="#CCFBF1" position={[0, 0.25, 0]} width={0.34} opacity={boxOpacity} />
              </group>
            );
          })}

        {/* Dual-Way / Three-Way Switch Control Dashed Arc Links */}
        {visibleSystems.lighting && (electrical.switchControls?.length ?? 0) > 0 && (
          <group name="mep-switch-control-arcs">
            {electrical.switchControls.map((sc) =>
              sc.links.map((lk, li) => {
                const a = new THREE.Vector3(lk.from.x, lk.from.y, lk.from.z);
                const b = new THREE.Vector3(lk.to.x, lk.to.y, lk.to.z);
                const distLen = a.distanceTo(b);
                if (distLen < 0.08) return null;
                const mid = a.clone().lerp(b, 0.5);
                mid.y = Math.min(electrical.settings.ceilingH - 0.08, Math.max(a.y, b.y) + Math.min(0.65, distLen * 0.25));
                const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
                const dashes = Math.max(4, Math.min(18, Math.round(distLen / 0.22)));
                const col = lk.kind === "switch_pair" ? "#F59E0B" : "#FDE047";
                return (
                  <group key={`${sc.id}-lk-${li}`}>
                    {Array.from({ length: dashes }).map((_, di) => {
                      const t0 = di / dashes;
                      const t1 = Math.min(1, (di + 0.55) / dashes);
                      const p0 = curve.getPoint(t0);
                      const p1 = curve.getPoint(t1);
                      const segDir = p1.clone().sub(p0);
                      const segLen = segDir.length();
                      if (segLen < 0.01) return null;
                      const segMid = p0.clone().lerp(p1, 0.5);
                      const quat = new THREE.Quaternion().setFromUnitVectors(UP, segDir.normalize());
                      return (
                        <mesh key={di} position={[segMid.x, segMid.y, segMid.z]} quaternion={quat}>
                          <cylinderGeometry args={[0.007, 0.007, segLen, 6]} />
                          <meshStandardMaterial color={col} emissive={col} emissiveIntensity={0.85} toneMapped={false} />
                        </mesh>
                      );
                    })}
                  </group>
                );
              }),
            )}
          </group>
        )}

        {/* Manual, Gas / Robot-Dock & Pet-Friendly Smart Outlet Highlight Halos */}
        {electrical.points
          .filter(
            (p) =>
              p.source === "manual" ||
              p.device === "gas_valve" ||
              p.device === "robot_dock" ||
              p.device === "flue_valve" ||
              p.device === "pet_litter_socket" ||
              p.device === "pet_feed_socket" ||
              p.device === "pet_dryer_socket",
          )
          .map((p) => {
            const isPetSocket =
              p.device === "pet_litter_socket" || p.device === "pet_feed_socket" || p.device === "pet_dryer_socket";
            const haloCol =
              p.device === "pet_litter_socket"
                ? "#F97316"
                : p.device === "pet_feed_socket"
                  ? "#06B6D4"
                  : p.device === "pet_dryer_socket"
                    ? "#8B5CF6"
                    : p.device === "gas_valve"
                      ? "#16A34A"
                      : p.device === "robot_dock"
                        ? "#0EA5E9"
                        : p.device === "flue_valve"
                          ? "#F59E0B"
                          : "#10B981";
            const petTip: MepTooltipInfo = {
              id: `pet-tip-${p.id}`,
              title: `⚡ ${DEVICE_LABEL[p.device][lang]}`,
              subtitle: `H=${Math.round(p.h * 1000)}mm · ${p.reason[lang]}`,
              color: haloCol,
              pos: [p.at.x, p.h + 0.16, p.at.z],
              circuitId: p.circuitId,
              pointId: p.id,
            };
            return (
              <group
                key={`manual-halo-${p.id}`}
                position={[p.at.x, p.h, p.at.z]}
                onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(petTip); }}
                onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
                onClick={(e) => { e.stopPropagation(); handleClickNode(petTip); }}
              >
                <mesh>
                  <sphereGeometry args={[isPetSocket ? 0.048 : 0.038, 14, 14]} />
                  <meshStandardMaterial color={haloCol} emissive={haloCol} emissiveIntensity={1.25} toneMapped={false} />
                </mesh>
                {isPetSocket && (
                  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -p.h + 0.03, 0]}>
                    <ringGeometry args={[0.1, 0.16, 24]} />
                    <meshBasicMaterial color={haloCol} transparent opacity={0.72} side={THREE.DoubleSide} depthWrite={false} />
                  </mesh>
                )}
              </group>
            );
          })}

        {/* Blocked-Outlet Conflict Badges */}
        {conflicts.length > 0 && (
          <group name="mep-xray-conflict-badges">
            {conflicts.map((c) => {
              const tip: MepTooltipInfo = {
                id: c.id,
                title: zh ? `⚠ 点位被遮挡 · ${c.pointLabel[lang]}` : `⚠ Blocked · ${c.pointLabel[lang]}`,
                subtitle: c.suggestion[lang],
                color: "#F59E0B",
                pos: [c.x, c.y + 0.2, c.z],
                pointId: c.pointId,
              };
              return (
                <group
                  key={c.id}
                  position={[c.x, c.y, c.z]}
                  onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(tip); }}
                  onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
                  onClick={(e) => { e.stopPropagation(); handleClickNode(tip); }}
                >
                  <mesh>
                    <octahedronGeometry args={[0.052, 0]} />
                    <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={0.85} roughness={0.25} />
                  </mesh>
                </group>
              );
            })}
          </group>
        )}

        {/* 3D Vertical Laser Height Dimension Rulers (`高度标尺`) */}
        {showHeightRuler && effectiveRulerTargets.length > 0 && <HeightRuler3D targets={effectiveRulerTargets} />}

        {/* Active Hover / Click Tooltip */}
        {activeTooltip && <MepNodeTooltip info={activeTooltip} />}
      </group>

      {/* Multi-level Vertical Inter-Floor Riser Trunks */}
      {showMultiFloorRisers && riserSpan && risers.map((riser) => {
        const fromY = riserSpan.fromY;
        const toY = riserSpan.toY;
        const height = Math.max(0.5, toY - fromY);
        const midY = (fromY + toY) / 2;
        const dimmed = anyHighlight;
        const op = dimmed ? 0.22 : 0.94;
        return (
          <group key={riser.id} position={[riser.x, 0, riser.z]}>
            <mesh position={[0, midY, 0]}>
              <cylinderGeometry args={[riser.radiusM, riser.radiusM, height, 12]} />
              <meshStandardMaterial
                color={riser.color}
                emissive={riser.color}
                emissiveIntensity={dimmed ? 0.12 : 0.35}
                metalness={0.32}
                roughness={0.36}
                transparent={op < 1}
                opacity={op}
              />
            </mesh>
            {riserSpan.sleeveYs.map((sl) => (
              <mesh key={`${riser.id}-lvl-${sl.levelIndex}`} position={[0, sl.y, 0]}>
                <cylinderGeometry args={[riser.radiusM * 1.6, riser.radiusM * 1.6, 0.09, 12]} />
                <meshStandardMaterial color="#CBD5E1" metalness={0.8} roughness={0.28} transparent={op < 1} opacity={op} />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
});
