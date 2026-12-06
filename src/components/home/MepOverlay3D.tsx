"use client";

// Kujiale-Grade 3D X-Ray MEP Renderer (`Item #54`):
// - Color-coded multi-lane conduits/pipes (strong power, weak power, cold, hot, sloped drain, UFH supply/return, HVAC)
// - Smooth 90° corner elbow spheres & branch tee fittings
// - Raised crossing-bridge arcs (过桥弯) + metallic 300mm silver aluminum-foil shields (锡箔纸屏蔽)
// - Labeled 3D equipment boxes (DB 强电箱, NET 弱电箱, 总水阀, 主立管, UFH 分集水器, AC 外机)
// - Multi-level vertical inter-floor riser trunks spanning all storeys on Villas / Japanese Ikkodate
// - Interactive per-circuit / per-run highlight (1.6× radius + bright emissive + directional flow chevrons) & 0.14 dimming
// - Exported `MepGhostContext` & `XrayGhostWrapper` to ghost furniture/cabinets/ceilings to 0.18 glass in X-Ray mode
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
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { ElecPoint } from "@/lib/home/electric/fixtures";
import { CLASS_COLOUR, CLASS_LABEL, DEVICE_LABEL } from "@/lib/home/electric/labels";
import type { Circuit, ElectricalPlan } from "@/lib/home/electric/plan";
import type { P3 } from "@/lib/home/electric/routing";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { MepFurnitureConflict } from "@/lib/home/mep/conflicts";
import type { LevelsSettings, LevelViewMode } from "@/lib/home/levels/types";
import { detectMepCrossings, type MepCrossing, type MepVerticalRiser } from "@/lib/home/mep/crossings";
import { computeLevelRenderOffsetY } from "./OpeningsLevelsMeshes";
import type { PlumbFixture } from "@/lib/home/plumbing/fixtures";
import { PLUMB_COLOUR, PLUMB_KIND_LABEL, PLUMB_SYSTEM_LABEL } from "@/lib/home/plumbing/labels";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { I18n, Lang, MepRegionCode } from "@/lib/home/types";

export type MepVisibleSystems = {
  power: boolean;
  data: boolean;
  cold: boolean;
  hot: boolean;
  drain: boolean;
  heating: boolean;
  hvac: boolean;
};

export const DEFAULT_MEP_VISIBLE: MepVisibleSystems = {
  power: true,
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
  ghostOpacity: number;
};

export const MepGhostContext = createContext<MepGhostState>({
  xrayGhost: false,
  ghostOpacity: 0.18,
});

export function useMepGhost(): MepGhostState {
  return useContext(MepGhostContext);
}

type SavedMatState = {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
};

/**
 * Cleanly ghosts furniture, cabinets, and ceilings to translucent glass (`opacity: 0.18, depthWrite: false`)
 * when X-Ray mode is active so MEP conduits and pipes remain crystal-clear without hiding scene context.
 */
export function XrayGhostWrapper({
  active,
  opacity = 0.18,
  children,
}: {
  active: boolean;
  opacity?: number;
  children: ReactNode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const savedMats = useRef<WeakMap<THREE.Material, SavedMatState>>(new WeakMap());
  const savedShadows = useRef<WeakMap<THREE.Object3D, boolean>>(new WeakMap());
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
          });
        }
        const orig = savedMats.current.get(mat)!;
        m.transparent = true;
        m.opacity = Math.min(orig.opacity, opacity);
        m.depthWrite = false;
        m.needsUpdate = true;
      } else {
        const orig = savedMats.current.get(mat);
        if (orig) {
          m.transparent = orig.transparent;
          m.opacity = orig.opacity;
          m.depthWrite = orig.depthWrite;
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
      } else if (savedShadows.current.has(obj)) {
        mesh.castShadow = savedShadows.current.get(obj)!;
        savedShadows.current.delete(obj);
      }
      if (Array.isArray(mesh.material)) {
        for (const mat of mesh.material) applyToMaterial(mat);
      } else {
        applyToMaterial(mesh.material);
      }
    });
    invalidate();
  }, [active, opacity, children, invalidate]);

  return <group ref={groupRef}>{children}</group>;
}

// ---------------- Shared Geometries & Instanced Helpers ----------------

const UP = new THREE.Vector3(0, 1, 0);

function segmentMatrix(a: P3, b: P3, radius: number): THREE.Matrix4 | null {
  const va = new THREE.Vector3(a.x, a.y, a.z);
  const vb = new THREE.Vector3(b.x, b.y, b.z);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  if (len < 0.008) return null;
  const mid = va.add(vb).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  return new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(radius, len, radius));
}

function extractFittings(
  segments: { a: P3; b: P3; radius: number }[],
): { elbows: THREE.Matrix4[]; tees: THREE.Matrix4[] } {
  const keyOf = (p: P3) => `${Math.round(p.x * 500)},${Math.round(p.y * 500)},${Math.round(p.z * 500)}`;
  type NodeInfo = { p: P3; maxR: number; dirs: THREE.Vector3[] };
  const map = new Map<string, NodeInfo>();

  const pushDir = (p: P3, other: P3, radius: number) => {
    const k = keyOf(p);
    const v = new THREE.Vector3(other.x - p.x, other.y - p.y, other.z - p.z);
    if (v.lengthSq() < 1e-6) return;
    v.normalize();
    const entry = map.get(k);
    if (entry) {
      entry.maxR = Math.max(entry.maxR, radius);
      entry.dirs.push(v);
    } else {
      map.set(k, { p, maxR: radius, dirs: [v] });
    }
  };

  for (const s of segments) {
    pushDir(s.a, s.b, s.radius);
    pushDir(s.b, s.a, s.radius);
  }

  const elbows: THREE.Matrix4[] = [];
  const tees: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  for (const info of map.values()) {
    const pos = new THREE.Vector3(info.p.x, info.p.y, info.p.z);
    if (info.dirs.length >= 3) {
      const r = info.maxR * 1.48;
      tees.push(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(r, r, r)));
    } else if (info.dirs.length === 2) {
      const dot = info.dirs[0].dot(info.dirs[1]);
      // Opposite vectors (straight line) have dot ≈ -1; 90° bend has dot ≈ 0
      if (dot > -0.92) {
        const r = info.maxR * 1.28;
        elbows.push(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(r, r, r)));
      }
    }
  }
  return { elbows, tees };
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
      const scale = Math.max(0.026, s.radius * 2.0);
      out.push(new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(scale, scale * 1.65, scale)));
    }
  }
  return out;
}

const InstancedBatch = memo(function InstancedBatch({
  geometry,
  color,
  matrices,
  opacity = 1,
  emissiveIntensity = 0.34,
  metalness = 0.15,
  roughness = 0.32,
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
        color={color}
        emissive={color}
        emissiveIntensity={transparent ? emissiveIntensity * 0.25 : emissiveIntensity}
        metalness={metalness}
        roughness={roughness}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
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
  conduitY?: number,
): MepTooltipInfo {
  const room = resolveRoomLabel(pt.roomId, lang, pt.roomName, roomNameMap);
  const circuit = pt.circuitId ? circuitById.get(pt.circuitId) : undefined;
  const color = CLASS_COLOUR[pt.cls];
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
        ? `${baseName} · TD Cat6 PVC20-CE`
        : lang === "ja"
          ? `${baseName} · TD Cat6 弱電`
          : `${baseName} · TD 弱电 · Cat6 PVC20-CE`;
    const subtitle =
      pt.mount === "ceiling" && conduitY !== undefined
        ? lang === "en"
          ? `Ceiling conduit H=${conduitY.toFixed(2)}m ↓ Drop → AP H=${pt.h.toFixed(2)}m`
          : `八角盒下引 · 顶管 H=${conduitY.toFixed(2)}m ↓ 器具 H=${pt.h.toFixed(2)}m`
        : `H=${pt.h.toFixed(3)}m`;
    return {
      id: `elec-${pt.id}`,
      title,
      subtitle,
      color,
      pos: [pt.at.x, pt.h + (pt.mount === "ceiling" ? 0.14 : 0.12), pt.at.z],
      circuitId: "DATA",
    };
  }

  const clsLabel = CLASS_LABEL[pt.cls][lang];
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
        ? `Octagonal Box Drop · Conduit ${conduitY.toFixed(2)}m ↓ Lamp ${pt.h.toFixed(2)}m`
        : lang === "ja"
          ? `八角ボックス下引 · 天井配管 ${conduitY.toFixed(2)}m ↓ 器具 ${pt.h.toFixed(2)}m`
          : `八角盒下引 · 顶管 H=${conduitY.toFixed(2)}m ↓ 灯具 H=${pt.h.toFixed(2)}m`,
    );
  } else {
    subParts.push(`H=${pt.h.toFixed(3)}m`);
  }
  if (circuit) subParts.push(`${circuit.breakerA}A`);
  if (pt.loadW > 0) subParts.push(`${pt.loadW}W`);
  if (pt.neutral) subParts.push(lang === "en" ? "Neutral ready" : lang === "ja" ? "中性線あり" : "带零线");

  return {
    id: `elec-${pt.id}`,
    title: titleParts.join(" · "),
    subtitle: subParts.join(" · "),
    color,
    pos: [pt.at.x, pt.mount === "ceiling" && conduitY !== undefined ? conduitY + 0.14 : pt.h + 0.13, pt.at.z],
    circuitId: pt.circuitId,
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
  const color = hasHot ? "#EF4444" : hasCold ? "#2563EB" : "#64748B";
  const baseName = lang === "en" ? `${room} ${kindLabel}` : `${room}${kindLabel}`;
  const sysTags: string[] = [];
  if (hasHot) sysTags.push(lang === "en" ? "RH Hot" : "RH 热水");
  if (hasCold) sysTags.push(lang === "en" ? "J Cold" : "J 冷水");
  if (hasDrain) sysTags.push(lang === "en" ? "W Drain" : "W 排水");
  const subParts: string[] = [`H=${fx.h.toFixed(3)}m`];
  if (hasHot && hasCold) {
    subParts.push(
      lang === "en"
        ? `Hot-above-Cold (RH ${(ceilingH - 0.22).toFixed(2)}m / J ${(ceilingH - 0.34).toFixed(2)}m) · 150mm L-Hot/R-Cold`
        : `热上冷下 (RH ${(ceilingH - 0.22).toFixed(2)}m / J ${(ceilingH - 0.34).toFixed(2)}m) · 左热右冷 150mm`,
    );
  } else if (hasDrain) {
    subParts.push(fx.kind === "toilet" ? "DN110 i=1.5%" : "DN50 i=2.0%");
  }
  return {
    id: `plumb-${fx.id}`,
    title: `${baseName} · ${sysTags.join(" / ")}`,
    subtitle: subParts.join(" · "),
    color,
    pos: [fx.at.x, fx.h + 0.11, fx.at.z],
  };
}

/** Find the incoming ceiling conduit elevation directly above a ceiling-mounted fixture (from its terminal downward drop). */
function findCeilingConduitY(
  pt: ElecPoint,
  electrical: ElectricalPlan,
  wallH: number,
): number {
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

/**
 * Architectural 3D ceiling fixture assembly:
 * - Top: octagonal junction box (八角接线盒) seated cleanly at the overhead horizontal conduit elevation (`conduitY`)
 * - Middle: downward vertical conduit drop (`a.y > b.y`) entering the fixture top gland
 * - Bottom: flat recessed downlight (or ceiling fan / PoE AP / drying rack) strictly BELOW the horizontal conduit
 */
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
  const op = dimmed ? 0.16 : 1;
  const transparent = op < 0.99;
  const boxDeltaY = Math.max(0.055, conduitY - pt.h);
  const handleOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHover(tooltip);
  };
  const handleOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    onHover(null);
  };
  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick(tooltip);
  };

  return (
    <group
      name={`mep-ceiling-${pt.device}-${pt.id}`}
      position={[pt.at.x, pt.h, pt.at.z]}
      onPointerOver={handleOver}
      onPointerOut={handleOut}
      onClick={handleClick}
    >
      {/* Top: Compact Octagonal Junction Box (八角接线盒) at horizontal ceiling conduit height */}
      <group position={[0, boxDeltaY, 0]}>
        <mesh>
          <cylinderGeometry args={[0.042, 0.042, 0.034, 8]} />
          <meshStandardMaterial
            color={active ? "#F59E0B" : color}
            emissive={active ? "#F59E0B" : color}
            emissiveIntensity={dimmed ? 0.08 : active ? 0.72 : 0.28}
            metalness={0.58}
            roughness={0.34}
            transparent={transparent}
            opacity={op}
            depthWrite={!transparent}
          />
        </mesh>
        {/* Top octagonal cover plate */}
        <mesh position={[0, 0.018, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.005, 8]} />
          <meshStandardMaterial
            color="#78350F"
            metalness={0.62}
            roughness={0.38}
            transparent={transparent}
            opacity={op}
            depthWrite={!transparent}
          />
        </mesh>
        {/* Bottom conduit locknut gland exiting downward */}
        <mesh position={[0, -0.021, 0]}>
          <cylinderGeometry args={[0.018, 0.018, 0.012, 8]} />
          <meshStandardMaterial
            color="#CBD5E1"
            metalness={0.78}
            roughness={0.26}
            transparent={transparent}
            opacity={op}
            depthWrite={!transparent}
          />
        </mesh>
      </group>

      {/* Bottom: Fixture housing strictly BELOW the ceiling conduit */}
      {pt.device === "light" && region === "JP" ? (
        <group>
          {/* Iconic Japanese 引掛シーリング (Hikkake Ceiling Rosette) circular base right above flat lamp */}
          <mesh position={[0, 0.014, 0]}>
            <cylinderGeometry args={[0.072, 0.078, 0.026, 20]} />
            <meshStandardMaterial color="#F8FAFC" emissive="#E2E8F0" emissiveIntensity={dimmed ? 0.05 : active ? 0.55 : 0.25} roughness={0.3} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          {/* Twist-lock terminal slot collar */}
          <mesh position={[0, -0.002, 0]}>
            <cylinderGeometry args={[0.044, 0.044, 0.014, 16]} />
            <meshStandardMaterial color="#334155" roughness={0.5} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          {/* Compact flat Japanese LED ceiling lamp disc below rosette */}
          <mesh position={[0, -0.022, 0]}>
            <cylinderGeometry args={[0.16, 0.14, 0.024, 24]} />
            <meshStandardMaterial color="#FFFBEB" emissive="#FEF3C7" emissiveIntensity={dimmed ? 0.12 : active ? 1.2 : 0.45} roughness={0.35} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          {active && (
            <mesh position={[0, -0.022, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.176, 0.007, 8, 32]} />
              <meshStandardMaterial color="#F59E0B" emissive="#FBBF24" emissiveIntensity={1.1} />
            </mesh>
          )}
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
          {/* Top cable-gland collar receiving the vertical downward drop conduit */}
          <mesh position={[0, 0.024, 0]}>
            <cylinderGeometry args={[0.018, 0.022, 0.012, 12]} />
            <meshStandardMaterial
              color="#94A3B8"
              metalness={0.76}
              roughness={0.28}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          {/* Compact stepped aluminum recessed downlight heatsink canister */}
          <mesh position={[0, 0.009, 0]}>
            <cylinderGeometry args={[0.068, 0.086, 0.022, 24]} />
            <meshStandardMaterial
              color={active ? "#475569" : "#334155"}
              emissive={active ? "#B7861F" : "#1E293B"}
              emissiveIntensity={dimmed ? 0.05 : active ? 0.35 : 0.14}
              metalness={0.68}
              roughness={0.3}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          {/* Flat metallic outer trim bezel / flange ring */}
          <mesh position={[0, -0.004, 0]}>
            <cylinderGeometry args={[0.118, 0.118, 0.01, 28]} />
            <meshStandardMaterial
              color={active ? "#FDE68A" : "#F1F5F9"}
              emissive={active ? "#F59E0B" : "#CBD5E1"}
              emissiveIntensity={dimmed ? 0.05 : active ? 0.52 : 0.14}
              metalness={0.44}
              roughness={0.24}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          {/* Downward-facing warm-white LED diffuser disc on underside */}
          <mesh position={[0, -0.0105, 0]}>
            <cylinderGeometry args={[0.088, 0.088, 0.004, 24]} />
            <meshStandardMaterial
              color="#FFFBEB"
              emissive="#FDE68A"
              emissiveIntensity={dimmed ? 0.16 : active ? 1.55 : 0.96}
              roughness={0.18}
              metalness={0.05}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          {/* Hover / pinned selection halo */}
          {active && (
            <mesh position={[0, -0.004, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.136, 0.007, 8, 32]} />
              <meshStandardMaterial color="#F59E0B" emissive="#FBBF24" emissiveIntensity={1.1} />
            </mesh>
          )}
        </group>
      ) : pt.device === "fan" ? (
        <group>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.018, 0.022, 0.012, 12]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.75} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[0.22, 0.024, 0.22]} />
            <meshStandardMaterial
              color={active ? "#FDE68A" : "#E2E8F0"}
              emissive={active ? "#F59E0B" : "#94A3B8"}
              emissiveIntensity={dimmed ? 0.05 : active ? 0.45 : 0.15}
              metalness={0.35}
              roughness={0.32}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          <mesh position={[0, -0.011, 0]}>
            <boxGeometry args={[0.155, 0.005, 0.155]} />
            <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
        </group>
      ) : pt.device === "ap" ? (
        <group>
          <mesh position={[0, 0.018, 0]}>
            <cylinderGeometry args={[0.016, 0.02, 0.01, 12]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.75} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <cylinderGeometry args={[0.092, 0.104, 0.02, 24]} />
            <meshStandardMaterial
              color="#F8FAFC"
              emissive={active ? "#7C3AED" : "#E2E8F0"}
              emissiveIntensity={dimmed ? 0.05 : active ? 0.48 : 0.14}
              metalness={0.25}
              roughness={0.26}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
          <mesh position={[0, -0.011, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.052, 0.005, 8, 24]} />
            <meshStandardMaterial color="#7C3AED" emissive="#8B5CF6" emissiveIntensity={dimmed ? 0.1 : 1.05} transparent={transparent} opacity={op} />
          </mesh>
        </group>
      ) : (
        <group>
          <mesh position={[0, 0.018, 0]}>
            <cylinderGeometry args={[0.016, 0.02, 0.01, 12]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.75} roughness={0.28} transparent={transparent} opacity={op} depthWrite={!transparent} />
          </mesh>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[0.3, 0.022, 0.1]} />
            <meshStandardMaterial
              color={active ? "#DDD6FE" : "#CBD5E1"}
              emissive={active ? color : "#475569"}
              emissiveIntensity={dimmed ? 0.05 : active ? 0.45 : 0.14}
              metalness={0.58}
              roughness={0.3}
              transparent={transparent}
              opacity={op}
              depthWrite={!transparent}
            />
          </mesh>
        </group>
      )}
    </group>
  );
});

/** Crisp floating HTML tooltip rendered ONLY when a 3D MEP node is hovered or clicked (zero permanent clutter). */
function MepNodeTooltip({ info }: { info: MepTooltipInfo }) {
  return (
    <Html
      position={info.pos}
      center
      zIndexRange={[45, 0]}
      style={{ pointerEvents: "none", userSelect: "none" }}
    >
      <div
        data-testid="mep-3d-tooltip"
        data-node-id={info.id}
        style={{
          position: "relative",
          transform: "translateY(-58%)",
          background: "rgba(15, 23, 42, 0.94)",
          color: "#F8FAFC",
          border: "1px solid rgba(255, 255, 255, 0.2)",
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
        <div
          style={{
            position: "absolute",
            left: "50%",
            bottom: -5,
            width: 10,
            height: 10,
            background: "rgba(15, 23, 42, 0.94)",
            borderRight: "1px solid rgba(255, 255, 255, 0.2)",
            borderBottom: "1px solid rgba(255, 255, 255, 0.2)",
            transform: "translateX(-50%) rotate(45deg)",
          }}
        />
      </div>
    </Html>
  );
}

/** Crisp CanvasTexture badge plaque for 3D equipment boxes (zero DOM overhead, sharp in screenshots). */
function EquipmentPlaque({
  text,
  bg,
  fg = "#FFFFFF",
  position,
  width = 0.34,
  height = 0.11,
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
    canvas.width = 256;
    canvas.height = 84;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(4, 4, 248, 76, 16);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = "bold 30px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 128, 44);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  }, [text, bg, fg]);

  useEffect(() => () => tex?.dispose(), [tex]);
  if (!tex) return null;

  return (
    <sprite position={position} scale={[width, height, 1]} renderOrder={12}>
      <spriteMaterial map={tex} transparent opacity={opacity} depthTest={false} />
    </sprite>
  );
}

/** Raised crossing bridge arc (过桥弯) + 300mm metallic silver aluminum-foil sleeve (锡箔纸屏蔽). */
function CrossingBridgeMesh({
  crossing,
  dimmed,
  unitCyl,
}: {
  crossing: MepCrossing;
  dimmed: boolean;
  unitCyl: THREE.CylinderGeometry;
}) {
  const opacity = dimmed ? 0.14 : 1;
  const transparent = dimmed;
  const angle = Math.atan2(crossing.dirX, crossing.dirZ);

  if (crossing.kind === "water_power_crossing") {
    const col = crossing.codeCompliant ? "#10B981" : "#EF4444";
    return (
      <mesh position={[crossing.x, crossing.y, crossing.z]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.036, 0.007, 8, 20]} />
        <meshStandardMaterial
          color={col}
          emissive={col}
          emissiveIntensity={dimmed ? 0.1 : 0.6}
          transparent={transparent}
          opacity={opacity}
          depthWrite={!transparent}
        />
      </mesh>
    );
  }

  // 5-segment parabolic bridge arc rising `bridgeHeightM` over 0.22m span + 300mm silver aluminum foil sleeve
  const spanHalf = 0.11;
  const steps = 6;
  const arcMatrices = useMemo(() => {
    const mats: THREE.Matrix4[] = [];
    for (let i = 0; i < steps; i++) {
      const t0 = -1 + (2 * i) / steps;
      const t1 = -1 + (2 * (i + 1)) / steps;
      const y0 = crossing.y + crossing.bridgeHeightM * (1 - t0 * t0);
      const y1 = crossing.y + crossing.bridgeHeightM * (1 - t1 * t1);
      const a: P3 = {
        x: crossing.x + crossing.dirX * spanHalf * t0,
        y: y0,
        z: crossing.z + crossing.dirZ * spanHalf * t0,
      };
      const b: P3 = {
        x: crossing.x + crossing.dirX * spanHalf * t1,
        y: y1,
        z: crossing.z + crossing.dirZ * spanHalf * t1,
      };
      const m = segmentMatrix(a, b, 0.015);
      if (m) mats.push(m);
    }
    return mats;
  }, [crossing]);

  const sleeveLen = Math.max(0.24, crossing.shieldLengthMm / 1000); // 300mm = 0.30m

  return (
    <group>
      {/* Raised bridge arc */}
      <InstancedBatch
        geometry={unitCyl}
        color="#F59E0B"
        matrices={arcMatrices}
        opacity={opacity}
        emissiveIntensity={0.55}
        metalness={0.25}
        roughness={0.3}
      />
      {/* 300mm metallic silver aluminum-foil EMI shield sleeve */}
      <mesh
        position={[crossing.x, crossing.y + 0.002, crossing.z]}
        rotation={[Math.PI / 2, 0, -angle]}
      >
        <cylinderGeometry args={[0.02, 0.02, sleeveLen, 14]} />
        <meshStandardMaterial
          color="#E2E8F0"
          emissive="#CBD5E1"
          emissiveIntensity={dimmed ? 0.05 : 0.32}
          metalness={0.92}
          roughness={0.18}
          transparent={transparent}
          opacity={opacity}
          depthWrite={!transparent}
        />
      </mesh>
      {/* Foil end tape bands */}
      {[-1, 1].map((s) => (
        <mesh
          key={s}
          position={[
            crossing.x + crossing.dirX * (sleeveLen * 0.48) * s,
            crossing.y + 0.002,
            crossing.z + crossing.dirZ * (sleeveLen * 0.48) * s,
          ]}
          rotation={[Math.PI / 2, 0, -angle]}
        >
          <cylinderGeometry args={[0.0225, 0.0225, 0.014, 14]} />
          <meshStandardMaterial
            color="#94A3B8"
            metalness={0.85}
            roughness={0.25}
            transparent={transparent}
            opacity={opacity}
            depthWrite={!transparent}
          />
        </mesh>
      ))}
    </group>
  );
}

// ---------------- Main Kujiale-Grade 3D MEP Overlay ----------------

export type MepOverlay3DProps = {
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
  onSelectCircuit?: (circuitId: string | null) => void;
  onSelectRun?: (runId: string | null) => void;
  conflicts?: MepFurnitureConflict[];
};

type RenderRoute = {
  key: string;
  color: string;
  highlightKey: string;
  kind: "circuit" | "run" | "aux";
  pipeMatrices: THREE.Matrix4[];
  pipeSegments: { a: P3; b: P3 }[];
  elbowMatrices: THREE.Matrix4[];
  teeMatrices: THREE.Matrix4[];
  chevronMatrices: THREE.Matrix4[];
  isHighlighted: boolean;
  isDimmed: boolean;
  tooltipTitle: string;
  tooltipSubtitle: string;
  baseOpacity?: number;
};

export const MepOverlay3D = memo(function MepOverlay3D({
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
  onSelectCircuit,
  onSelectRun,
  conflicts = [],
}: MepOverlay3DProps) {
  const unitCyl = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 10), []);
  const unitSph = useMemo(() => new THREE.SphereGeometry(1, 10, 10), []);
  const unitBox = useMemo(() => new THREE.BoxGeometry(0.082, 0.082, 0.042), []);
  const unitNodeSph = useMemo(() => new THREE.SphereGeometry(0.036, 12, 12), []);
  const unitCone = useMemo(() => new THREE.ConeGeometry(0.55, 1, 8), []);
  const invalidate = useThree((s) => s.invalidate);

  const [hoveredTooltip, setHoveredTooltip] = useState<MepTooltipInfo | null>(null);
  const [pinnedTooltip, setPinnedTooltip] = useState<MepTooltipInfo | null>(null);
  const activeTooltip = hoveredTooltip ?? pinnedTooltip;

  const handleHoverNode = useCallback((info: MepTooltipInfo | null) => {
    setHoveredTooltip((prev) => (prev?.id === info?.id ? prev : info));
  }, []);

  const handleClickNode = useCallback((info: MepTooltipInfo) => {
    setPinnedTooltip((prev) => (prev?.id === info.id ? null : info));
  }, []);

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
      unitSph.dispose();
      unitBox.dispose();
      unitNodeSph.dispose();
      unitCone.dispose();
    },
    [unitCyl, unitSph, unitBox, unitNodeSph, unitCone],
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
  const anyHighlight = Boolean(highlightedCircuitId || highlightedRunId);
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

  const routes = useMemo<RenderRoute[]>(() => {
    const list: RenderRoute[] = [];
    const H = electrical.settings.ceilingH;

    const buildRoute = (
      key: string,
      highlightKey: string,
      kind: RenderRoute["kind"],
      color: string,
      rawSegs: { a: P3; b: P3; radius: number }[],
      isHighlighted: boolean,
      tooltipTitle: string,
      tooltipSubtitle: string,
      opts?: { skipTees?: boolean; baseOpacity?: number },
    ) => {
      if (!rawSegs.length) return;
      const radMult = isHighlighted ? 1.62 : 1;
      const scaled = rawSegs.map((s) => ({ ...s, radius: s.radius * radMult }));
      const pipeMatrices: THREE.Matrix4[] = [];
      const pipeSegments: { a: P3; b: P3 }[] = [];
      for (const s of scaled) {
        const m = segmentMatrix(s.a, s.b, s.radius);
        if (m) {
          pipeMatrices.push(m);
          pipeSegments.push({ a: s.a, b: s.b });
        }
      }
      if (!pipeMatrices.length) return;
      const { elbows, tees } = extractFittings(scaled);
      const chevronMatrices = isHighlighted ? buildFlowChevrons(scaled, 0.85) : [];
      list.push({
        key,
        highlightKey,
        kind,
        color,
        pipeMatrices,
        pipeSegments,
        elbowMatrices: elbows,
        teeMatrices: opts?.skipTees ? [] : tees,
        chevronMatrices,
        isHighlighted,
        isDimmed: anyHighlight && !isHighlighted,
        tooltipTitle,
        tooltipSubtitle,
        baseOpacity: opts?.baseOpacity,
      });
    };

    // 1. Strong Power Circuits (with HK/SG Ring Final return-leg highlight & SG surface trunking jacket)
    if (visibleSystems.power) {
      for (const c of electrical.circuits) {
        const isHl = highlightedCircuitId === c.id;
        const gb = circuitGbSpec(c);
        const clsLabel = CLASS_LABEL[c.cls][lang];
        const title = `${gb.code} (${c.id} ${clsLabel}) · ${gb.spec}`;
        const sub = zh
          ? `${c.breakerA}A 断路器 · 管长 ${c.lengthM}m · ${c.cls === "lighting" ? "电上水下顶层照明" : "独立28mm平行线槽"}`
          : `${c.breakerA}A · ${c.lengthM}m conduit`;
        buildRoute(
          `elec-${c.id}`,
          c.id,
          "circuit",
          CLASS_COLOUR[c.cls],
          c.segments.map((s) => ({ a: s.a, b: s.b, radius: 0.012 })),
          isHl,
          title,
          sub,
        );
        // HK / SG Ring Final Circuit return leg: bright cyan-emerald return sleeve so closed loop is unmistakable in 3D
        if (c.topology === "ring_final" && c.returnLegSegments?.length) {
          buildRoute(
            `elec-ring-return-${c.id}`,
            c.id,
            "circuit",
            "#10B981",
            c.returnLegSegments.map((s) => ({ a: s.a, b: s.b, radius: 0.0155 })),
            isHl,
            zh ? `${c.id} 13A 环形回归线 (${region} 32A MCB)` : `${c.id} 13A Ring Return (${region} 32A MCB)`,
            zh ? `闭环回归段 ${c.returnLegM ?? 0}m · 2.5mm² 环形最终电路` : `Return leg ${c.returnLegM ?? 0}m · 2.5mm² Ring Final`,
          );
        }
      }
      // Surface PVC Trunking casing (driven by install === "trunking", default ON for SG HDB)
      if (electrical.settings.install === "trunking") {
        const trunkSegs: { a: P3; b: P3; radius: number }[] = [];
        for (const c of electrical.circuits) {
          for (const s of c.segments) {
            // Highlight vertical wall surface trunking drops + perimeter runs in crisp off-white PVC jacket
            if (Math.hypot(s.a.x - s.b.x, s.a.z - s.b.z) < 0.04 || s.a.y >= wallH - 0.25) {
              trunkSegs.push({ a: s.a, b: s.b, radius: 0.0175 });
            }
          }
        }
        if (trunkSegs.length) {
          buildRoute(
            "sg-surface-trunking",
            "SG-TRUNK",
            "aux",
            "#64748B",
            trunkSegs,
            false,
            zh ? "SG HDB 明装 PVC 线槽" : "SG HDB Surface PVC Trunking",
            zh ? "严禁 RC 结构墙开槽 · SS 638 明装线槽护套" : "No RC wall chasing · SS 638 surface PVC trunking",
            { skipTees: true, baseOpacity: 0.28 },
          );
        }
      }
    }

    // 2. Weak Power (Cat6 Data)
    if (visibleSystems.data && electrical.dataRoute) {
      const isHl = highlightedCircuitId === "DATA";
      const isDataFloor =
        electrical.settings.routingMode === "water_top_elec_floor" ||
        electrical.settings.routingMode === "point_to_point";
      buildRoute(
        "elec-data",
        "DATA",
        "circuit",
        CLASS_COLOUR.data,
        electrical.dataRoute.segments.map((s) => ({ a: s.a, b: s.b, radius: 0.011 })),
        isHl,
        zh
          ? `弱电网线 TD · Cat6 ${isDataFloor ? "PVC20-FC" : "PVC20-CE"}`
          : `Weak-Current TD · Cat6 ${isDataFloor ? "PVC20-FC" : "PVC20-CE"}`,
        isDataFloor
          ? zh
            ? `地面 0.03m（强弱分离）· ${electrical.dataRoute.lengthM}m`
            : `Floor 0.03m (power/data separated) · ${electrical.dataRoute.lengthM}m`
          : zh
            ? `顶面 H-0.45m (${(H - 0.45).toFixed(2)}m) · 强弱电分层 ≥350mm · ${electrical.dataRoute.lengthM}m`
            : `Ceiling H-0.45m (${(H - 0.45).toFixed(2)}m) · ${electrical.dataRoute.lengthM}m`,
      );
    }

    // 3. HVAC Refrigerant
    if (visibleSystems.hvac && electrical.refrigerant) {
      const isHl = highlightedCircuitId === "HVAC";
      buildRoute(
        "elec-hvac",
        "HVAC",
        "circuit",
        "#0F766E",
        electrical.refrigerant.segments.map((s) => ({ a: s.a, b: s.b, radius: 0.016 })),
        isHl,
        zh ? "空调冷媒铜管 HVAC" : "HVAC Refrigerant Trunk",
        zh ? `顶带 H=${(H - 0.28).toFixed(2)}m · 总长 ${electrical.refrigerant.lengthM}m` : `Band H=${(H - 0.28).toFixed(2)}m · ${electrical.refrigerant.lengthM}m`,
      );
    }

    // 4. Plumbing (Hot RH above Cold J per GB/T 50106 + Zero-Cold-Water Recirc + Gas GB 55009 + Sloped Gravity Drain W)
    for (const r of plumbing.runs) {
      if (r.system === "cold" && !visibleSystems.cold) continue;
      if ((r.system === "hot" || r.system === "recirc") && !visibleSystems.hot) continue;
      if (r.system === "drain" && !visibleSystems.drain) continue;
      if (r.system === "gas" && !visibleSystems.hot && !visibleSystems.cold) continue;
      const isHl = highlightedRunId === r.id;
      const isStar = r.topology === "jp_header_star";
      const col =
        r.system === "hot"
          ? isStar ? "#F43F5E" : "#EF4444"
          : r.system === "recirc"
            ? "#F97316"
            : r.system === "gas"
              ? "#16A34A"
              : r.system === "cold"
                ? isStar ? "#0EA5E9" : "#2563EB"
                : "#64748B";
      const specLabel = r.pipeSpec ?? `PPR DN${r.pipeMm}`;
      const title =
        r.system === "hot"
          ? zh
            ? `热水管 RH · ${specLabel}`
            : `Hot Water RH · ${specLabel}`
          : r.system === "recirc"
            ? zh
              ? `零冷水回水管 · ${specLabel}`
              : `Zero-Cold-Water Recirc · ${specLabel}`
            : r.system === "gas"
              ? zh
                ? `燃气管道 G · GB 55009 明装`
                : `Gas Pipe G · GB 55009 Exposed`
              : r.system === "cold"
                ? zh
                  ? `冷水管 J · ${specLabel}`
                  : `Cold Water J · ${specLabel}`
                : zh
                  ? `排水管 W · PVC DN110 / DN50`
                  : `Gravity Drain W · PVC DN110 / DN50`;
      const sub =
        r.system === "hot"
          ? zh
            ? `${isStar ? "さや管ヘッダー星型零三通 · " : "电上水下 · "}热上冷下 H=${(H - 0.22).toFixed(2)}m / 左热右冷 150mm · ${r.lengthM}m`
            : `${isStar ? "JP Header Star (0 tees) · " : ""}Hot-above-Cold H=${(H - 0.22).toFixed(2)}m · 150mm L-Hot/R-Cold · ${r.lengthM}m`
          : r.system === "recirc"
            ? zh
              ? `燃气零冷水回水循环 H=${(H - 0.26).toFixed(2)}m · 含单向止回阀 · ${r.lengthM}m`
              : `Zero-cold-water recirculation loop H=${(H - 0.26).toFixed(2)}m · ${r.lengthM}m`
            : r.system === "gas"
              ? zh
                ? `GB 55009 燃气明装管道（严禁暗埋）· ${r.lengthM}m`
                : `GB 55009 exposed gas line · ${r.lengthM}m`
              : r.system === "cold"
                ? zh
                  ? `${isStar ? "さや管ヘッダー星型零三通 · " : ""}热上冷下 · 冷管居下 H=${(H - 0.34).toFixed(2)}m / 距热管 120mm · ${r.lengthM}m`
                  : `${isStar ? "JP Header Star (0 tees) · " : ""}Cold below Hot H=${(H - 0.34).toFixed(2)}m · 120mm gap · ${r.lengthM}m`
                : zh
                  ? `连续重力坡度 · DN110 i=1.5% / DN50 i=2.0% · ${r.lengthM}m`
                  : `Sloped gravity · DN110 i=1.5% / DN50 i=2.0% · ${r.lengthM}m`;
      buildRoute(
        `plumb-${r.id}`,
        r.id,
        "run",
        col,
        r.segments.map((s) => ({
          a: s.a,
          b: s.b,
          radius: r.system === "drain" ? ((s.dn ?? r.pipeMm) >= 110 ? 0.036 : 0.021) : r.system === "gas" ? 0.017 : isStar ? 0.014 : 0.015,
        })),
        isHl,
        title,
        sub,
        { skipTees: isStar },
      );
    }

    // 5. Underfloor Heating (Supply red-orange + Return blue-cyan + connected room coils)
    if (visibleSystems.heating && heating?.enabled && heating.loops.length) {
      const supplySegs: { a: P3; b: P3; radius: number }[] = [];
      const returnSegs: { a: P3; b: P3; radius: number }[] = [];
      for (const loop of heating.loops) {
        const half = Math.ceil(loop.segments.length / 2);
        for (const s of loop.supplySegments ?? []) {
          supplySegs.push({ a: { x: s.a.x, y: 0.026, z: s.a.z }, b: { x: s.b.x, y: 0.026, z: s.b.z }, radius: 0.011 });
        }
        loop.segments.forEach((s, idx) => {
          const target = idx < half ? supplySegs : returnSegs;
          target.push({ a: { x: s.a.x, y: 0.024, z: s.a.z }, b: { x: s.b.x, y: 0.024, z: s.b.z }, radius: 0.0105 });
        });
        for (const s of loop.returnSegments ?? []) {
          returnSegs.push({ a: { x: s.a.x, y: 0.024, z: s.a.z }, b: { x: s.b.x, y: 0.024, z: s.b.z }, radius: 0.011 });
        }
      }
      buildRoute(
        "ufh-supply",
        "UFH-S",
        "aux",
        "#EA580C",
        supplySegs,
        false,
        zh ? "地暖供水管 UFH-G · PE-RT DN20" : "UFH Supply · PE-RT DN20",
        zh ? `${heating.loops.length} 回路水地暖供水` : `${heating.loops.length} hydronic loops`,
      );
      buildRoute(
        "ufh-return",
        "UFH-H",
        "aux",
        "#0284C7",
        returnSegs,
        false,
        zh ? "地暖回水管 UFH-H · PE-RT DN20" : "UFH Return · PE-RT DN20",
        zh ? `${heating.loops.length} 回路水地暖回水` : `${heating.loops.length} hydronic loops`,
      );
    }

    return list;
  }, [electrical, plumbing, heating, visibleSystems, highlightedCircuitId, highlightedRunId, anyHighlight, lang, zh, isSg, wallH, region]);

  // Combined strong/weak & water/power crossings
  const crossings = useMemo<MepCrossing[]>(() => {
    const all = detectMepCrossings({
      circuits: visibleSystems.power ? electrical.circuits : [],
      dataRoute: visibleSystems.data ? electrical.dataRoute : undefined,
      plumbingRuns: plumbing.runs.filter(
        (r) => (r.system === "cold" && visibleSystems.cold) || (r.system === "hot" && visibleSystems.hot),
      ),
    });
    return all;
  }, [electrical.circuits, electrical.dataRoute, plumbing.runs, visibleSystems]);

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

  // Wall boxes, ceiling fixture assemblies & plumbing fixture nodes (with interactive tooltip metadata)
  const { boxGroups, plumbNodeGroups, ceilingFixtures } = useMemo(() => {
    const boxes = new Map<string, { matrices: THREE.Matrix4[]; items: MepTooltipInfo[]; dimmed: boolean }>();
    const pNodes = new Map<string, { matrices: THREE.Matrix4[]; items: MepTooltipInfo[]; dimmed: boolean }>();
    const ceilList: Array<{
      pt: ElecPoint;
      conduitY: number;
      color: string;
      dimmed: boolean;
      tooltip: MepTooltipInfo;
    }> = [];
    const push = (
      map: Map<string, { matrices: THREE.Matrix4[]; items: MepTooltipInfo[]; dimmed: boolean }>,
      col: string,
      dimmed: boolean,
      x: number,
      y: number,
      z: number,
      info: MepTooltipInfo,
    ) => {
      const k = `${col}|${dimmed ? 1 : 0}`;
      const m = new THREE.Matrix4().makeTranslation(x, y, z);
      const entry = map.get(k);
      if (entry) {
        entry.matrices.push(m);
        entry.items.push(info);
      } else {
        map.set(k, { matrices: [m], items: [info], dimmed });
      }
    };

    for (const pt of electrical.points) {
      if (pt.cls === "data" && !visibleSystems.data) continue;
      if (pt.cls !== "data" && !visibleSystems.power) continue;
      const hlMatch = highlightedCircuitId === (pt.cls === "data" ? "DATA" : pt.circuitId);
      const dimmed = anyHighlight && !hlMatch;
      const col = CLASS_COLOUR[pt.cls];
      if (pt.mount === "ceiling") {
        const conduitY = findCeilingConduitY(pt, electrical, wallH);
        const tooltip = buildElecTooltip(pt, lang, circuitById, roomNameMap, conduitY);
        ceilList.push({ pt, conduitY, color: col, dimmed, tooltip });
      } else {
        const tooltip = buildElecTooltip(pt, lang, circuitById, roomNameMap);
        push(boxes, col, dimmed, pt.at.x, pt.h, pt.at.z, tooltip);
      }
    }
    for (const f of plumbing.fixtures) {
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
      const col = hasHot && visibleSystems.hot ? "#EF4444" : hasCold && visibleSystems.cold ? "#2563EB" : "#64748B";
      const dimmed = anyHighlight && !highlightedRunId;
      const tooltip = buildPlumbTooltip(f, lang, roomNameMap, electrical.settings.ceilingH);
      push(pNodes, col, dimmed, f.at.x, f.h, f.at.z, tooltip);
    }
    return {
      boxGroups: [...boxes.entries()],
      plumbNodeGroups: [...pNodes.entries()],
      ceilingFixtures: ceilList,
    };
  }, [electrical, plumbing.fixtures, visibleSystems, highlightedCircuitId, highlightedRunId, anyHighlight, wallH, lang, circuitById, roomNameMap]);

  const boxOpacity = anyHighlight ? 0.35 : 1;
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

  return (
    <group name="mep-overlay-3d">
      <group name="mep-active-level" position={[0, activeOffsetY, 0]}>
      {/* Multi-lane conduits, pipes, 90° elbows, tees, and highlighted direction chevrons */}
      {routes.map((rt) => {
        const op = rt.isDimmed ? Math.min(0.14, rt.baseOpacity ?? 0.14) : (rt.baseOpacity ?? 1);
        const em = rt.isHighlighted ? 0.85 : rt.baseOpacity ? 0.08 : 0.34;
        const handleClick =
          rt.kind === "circuit" && onSelectCircuit
            ? () => onSelectCircuit(highlightedCircuitId === rt.highlightKey ? null : rt.highlightKey)
            : rt.kind === "run" && onSelectRun
              ? () => onSelectRun(highlightedRunId === rt.highlightKey ? null : rt.highlightKey)
              : undefined;
        return (
          <group key={rt.key}>
            <InstancedBatch
              geometry={unitCyl}
              color={rt.color}
              matrices={rt.pipeMatrices}
              opacity={op}
              emissiveIntensity={em}
              onClick={handleClick}
              onHoverIndex={(idx) => handleHoverIndexOnRoute(rt, rt.pipeSegments, idx)}
            />
            <InstancedBatch
              geometry={unitSph}
              color={rt.color}
              matrices={rt.elbowMatrices}
              opacity={op}
              emissiveIntensity={em}
            />
            <InstancedBatch
              geometry={unitSph}
              color={rt.color}
              matrices={rt.teeMatrices}
              opacity={op}
              emissiveIntensity={em * 1.15}
              metalness={0.48}
              roughness={0.25}
            />
            {rt.chevronMatrices.length > 0 && (
              <InstancedBatch
                geometry={unitCone}
                color="#FFFFFF"
                matrices={rt.chevronMatrices}
                opacity={1}
                emissiveIntensity={0.95}
              />
            )}
          </group>
        );
      })}

      {/* Crossing bridges (过桥弯) + 300mm aluminum foil sleeves (锡箔纸屏蔽) */}
      {crossings.map((cr) => {
        const dimmed = anyHighlight && highlightedCircuitId !== cr.circuitId && highlightedRunId !== cr.otherId;
        return <CrossingBridgeMesh key={cr.id} crossing={cr} dimmed={dimmed} unitCyl={unitCyl} />;
      })}

      {/* Wall outlet boxes, ceiling downlight assemblies & plumbing valve nodes */}
      {boxGroups.map(([k, grp]) => {
        const color = k.split("|")[0];
        return (
          <InstancedBatch
            key={`b-${k}`}
            geometry={unitBox}
            color={color}
            matrices={grp.matrices}
            opacity={grp.dimmed ? 0.14 : 1}
            emissiveIntensity={0.28}
            onHoverIndex={(idx) => handleHoverNode(idx === null ? null : (grp.items[idx] ?? null))}
            onClickIndex={(idx) => {
              const item = grp.items[idx];
              if (item) handleClickNode(item);
            }}
          />
        );
      })}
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
      {plumbNodeGroups.map(([k, grp]) => {
        const color = k.split("|")[0];
        return (
          <InstancedBatch
            key={`p-${k}`}
            geometry={unitNodeSph}
            color={color}
            matrices={grp.matrices}
            opacity={grp.dimmed ? 0.14 : 1}
            emissiveIntensity={0.32}
            onHoverIndex={(idx) => handleHoverNode(idx === null ? null : (grp.items[idx] ?? null))}
            onClickIndex={(idx) => {
              const item = grp.items[idx];
              if (item) handleClickNode(item);
            }}
          />
        );
      })}

      {/* Labeled 3D Equipment Boxes (interactive hover/click detail tooltips + regional plaques) */}
      {visibleSystems.power && electrical.panel && (() => {
        const dbPlaqueText =
          isHk
            ? zh ? "DB · HK 32A 环形" : "DB · HK 32A Ring"
            : isSg
              ? zh ? "DB · SG 明装线槽" : "DB · SG Trunking"
              : isMo
                ? zh ? "DB · CEM 220V" : "DB · MO CEM"
                : isJp
                  ? zh ? "分電盤 · 100V/200V" : "DB · JP 100/200V"
                  : zh ? "DB 强电箱" : "DB Panel";
        const panelTip: MepTooltipInfo = {
          id: "equip-db-panel",
          title: dbPlaqueText,
          subtitle: zh
            ? `${electrical.totals.circuits} 回路 · 估算 ${electrical.totals.demandA}A · ${electrical.voltage}V · ${electrical.standard.code}`
            : `${electrical.totals.circuits} circuits · ~${electrical.totals.demandA}A · ${electrical.voltage}V`,
          color: hasRingFinal ? "#10B981" : "#F59E0B",
          pos: [electrical.panel.at.x, electrical.panel.h + 0.36, electrical.panel.at.z],
        };
        return (
          <group
            position={[electrical.panel.at.x, electrical.panel.h, electrical.panel.at.z]}
            onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(panelTip); }}
            onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
            onClick={(e) => { e.stopPropagation(); handleClickNode(panelTip); }}
          >
            <mesh>
              <boxGeometry args={[0.3, 0.38, 0.1]} />
              <meshStandardMaterial color="#1E293B" emissive="#F59E0B" emissiveIntensity={0.28} roughness={0.38} metalness={0.35} transparent={boxOpacity < 1} opacity={boxOpacity} />
            </mesh>
            <mesh position={[0, 0.14, 0.052]}>
              <boxGeometry args={[0.24, 0.025, 0.008]} />
              <meshStandardMaterial color={hasRingFinal ? "#10B981" : "#F59E0B"} emissive={hasRingFinal ? "#10B981" : "#F59E0B"} emissiveIntensity={0.85} />
            </mesh>
            <EquipmentPlaque
              text={dbPlaqueText}
              bg={isSg ? "#991B1B" : hasRingFinal ? "#065F46" : "#0F172A"}
              fg={isSg ? "#FEE2E2" : "#FDE68A"}
              position={[0, 0.3, 0]}
              width={0.42}
              opacity={boxOpacity}
            />
          </group>
        );
      })()}

      {visibleSystems.data && electrical.networkBox && (() => {
        const netTip: MepTooltipInfo = {
          id: "equip-net-box",
          title: zh ? "NET 弱电箱" : "NET Box",
          subtitle: zh
            ? `${electrical.totals.dataPoints} 弱电网口 · Cat6 约 ${electrical.totals.cat6M}m`
            : `${electrical.totals.dataPoints} data points · Cat6 ${electrical.totals.cat6M}m`,
          color: "#7C3AED",
          pos: [electrical.networkBox.at.x, electrical.networkBox.h + 0.28, electrical.networkBox.at.z],
        };
        return (
          <group
            position={[electrical.networkBox.at.x, electrical.networkBox.h, electrical.networkBox.at.z]}
            onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(netTip); }}
            onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
            onClick={(e) => { e.stopPropagation(); handleClickNode(netTip); }}
          >
            <mesh>
              <boxGeometry args={[0.26, 0.26, 0.09]} />
              <meshStandardMaterial color="#5B21B6" emissive="#7C3AED" emissiveIntensity={0.36} roughness={0.38} transparent={boxOpacity < 1} opacity={boxOpacity} />
            </mesh>
            <EquipmentPlaque text={zh ? "NET 弱电箱" : "NET Box"} bg="#5B21B6" fg="#F5F3FF" position={[0, 0.22, 0]} opacity={boxOpacity} />
          </group>
        );
      })()}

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
          color: isJpHeader ? "#0EA5E9" : "#2563EB",
          pos: [plumbing.supply.at.x, plumbing.supply.h + 0.34, plumbing.supply.at.z],
        };
        return (
          <group
            position={[plumbing.supply.at.x, plumbing.supply.h, plumbing.supply.at.z]}
            onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(valveTip); }}
            onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
            onClick={(e) => { e.stopPropagation(); handleClickNode(valveTip); }}
          >
            {isJpHeader ? (
              <>
                {/* Japan さや管ヘッダー工法 Central Cold/Hot Header Box (集中分水器) */}
                <mesh>
                  <boxGeometry args={[0.38, 0.28, 0.12]} />
                  <meshStandardMaterial color="#1E293B" emissive="#0284C7" emissiveIntensity={0.28} roughness={0.32} metalness={0.4} transparent={boxOpacity < 1} opacity={boxOpacity} />
                </mesh>
                {/* Pink Hot Header bar (top: 热上冷下) */}
                <mesh position={[0, 0.058, 0.065]} rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[0.018, 0.018, 0.32, 12]} />
                  <meshStandardMaterial color="#F43F5E" emissive="#FB7185" emissiveIntensity={0.65} metalness={0.45} />
                </mesh>
                {/* Blue Cold Header bar (bottom: 热上冷下) */}
                <mesh position={[0, -0.058, 0.065]} rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[0.018, 0.018, 0.32, 12]} />
                  <meshStandardMaterial color="#0EA5E9" emissive="#38BDF8" emissiveIntensity={0.65} metalness={0.45} />
                </mesh>
                <EquipmentPlaque
                  text={valveLabel}
                  bg="#0369A1"
                  fg="#F0F9FF"
                  position={[0, 0.27, 0]}
                  width={0.48}
                  opacity={boxOpacity}
                />
              </>
            ) : (
              <>
                <mesh>
                  <cylinderGeometry args={[0.042, 0.042, 0.36, 12]} />
                  <meshStandardMaterial color="#2563EB" emissive="#2563EB" emissiveIntensity={0.42} roughness={0.3} transparent={boxOpacity < 1} opacity={boxOpacity} />
                </mesh>
                <mesh position={[0, 0.04, 0.05]} rotation={[0, 0, Math.PI / 2]}>
                  <boxGeometry args={[0.024, 0.12, 0.024]} />
                  <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={0.35} />
                </mesh>
                <EquipmentPlaque
                  text={valveLabel}
                  bg="#1D4ED8"
                  fg="#EFF6FF"
                  position={[0, 0.28, 0]}
                  width={isSg || isHk ? 0.44 : 0.3}
                  opacity={boxOpacity}
                />
              </>
            )}
          </group>
        );
      })()}

      {visibleSystems.drain &&
        plumbing.stacks.map((st, idx) => {
          const stackTip: MepTooltipInfo = {
            id: `equip-stack-${st.id}`,
            title: zh ? `主排污立管 S${idx + 1}` : `Drain Stack S${idx + 1}`,
            subtitle: zh
              ? `PVC DN110 · 支管 DN50 ${plumbing.totals.drain50M}m`
              : `PVC DN110 · DN50 branch ${plumbing.totals.drain50M}m`,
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
                <cylinderGeometry args={[0.056, 0.056, wallH, 14]} />
                <meshStandardMaterial color="#64748B" emissive="#475569" emissiveIntensity={0.28} roughness={0.42} transparent={boxOpacity < 1} opacity={boxOpacity} />
              </mesh>
              {[0.6, 1.4, 2.2].filter((y) => y < wallH - 0.1).map((y) => (
                <mesh key={y} position={[0, y, 0]}>
                  <cylinderGeometry args={[0.068, 0.068, 0.032, 14]} />
                  <meshStandardMaterial color="#94A3B8" metalness={0.75} roughness={0.3} transparent={boxOpacity < 1} opacity={boxOpacity} />
                </mesh>
              ))}
              <EquipmentPlaque
                text={zh ? `主立管 S${idx + 1}` : `Stack S${idx + 1}`}
                bg="#334155"
                fg="#F1F5F9"
                position={[0, Math.min(wallH - 0.25, 1.75), 0]}
                width={0.32}
                opacity={boxOpacity}
              />
            </group>
          );
        })}

      {visibleSystems.heating && heating?.enabled && heating.manifold && (() => {
        const ufhTip: MepTooltipInfo = {
          id: "equip-ufh-manifold",
          title: zh ? "UFH 地暖分集水器" : "UFH Manifold",
          subtitle: zh
            ? `${heating.loops.length} 回路水地暖 · 红供蓝回`
            : `${heating.loops.length} hydronic loops · Supply / Return`,
          color: "#EA580C",
          pos: [heating.manifold.at.x, 0.78, heating.manifold.at.z],
        };
        return (
          <group
            position={[heating.manifold.at.x, 0.45, heating.manifold.at.z]}
            onPointerOver={(e) => { e.stopPropagation(); handleHoverNode(ufhTip); }}
            onPointerOut={(e) => { e.stopPropagation(); handleHoverNode(null); }}
            onClick={(e) => { e.stopPropagation(); handleClickNode(ufhTip); }}
          >
            <mesh>
              <boxGeometry args={[0.36, 0.26, 0.1]} />
              <meshStandardMaterial color="#9A3412" emissive="#EA580C" emissiveIntensity={0.36} roughness={0.35} transparent={boxOpacity < 1} opacity={boxOpacity} />
            </mesh>
            {/* Twin supply (red) & return (blue) brass header bars */}
            <mesh position={[0, 0.055, 0.055]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.016, 0.016, 0.3, 10]} />
              <meshStandardMaterial color="#EA580C" emissive="#F97316" emissiveIntensity={0.55} metalness={0.5} />
            </mesh>
            <mesh position={[0, -0.055, 0.055]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.016, 0.016, 0.3, 10]} />
              <meshStandardMaterial color="#0284C7" emissive="#38BDF8" emissiveIntensity={0.55} metalness={0.5} />
            </mesh>
            <EquipmentPlaque text={zh ? "UFH 分集水器" : "UFH Manifold"} bg="#C2410C" fg="#FFF7ED" position={[0, 0.24, 0]} width={0.4} opacity={boxOpacity} />
          </group>
        );
      })()}

      {visibleSystems.hvac &&
        electrical.refrigerant &&
        electrical.acOutdoors.map((ac, idx) => {
          const acTip: MepTooltipInfo = {
            id: `equip-ac-${ac.id}`,
            title: zh ? `AC 空调外机 #${idx + 1}` : `AC Outdoor Unit #${idx + 1}`,
            subtitle: zh
              ? `冷媒管主干约 ${electrical.refrigerant!.lengthM}m`
              : `Refrigerant trunk ${electrical.refrigerant!.lengthM}m`,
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
                <meshStandardMaterial color="#0F766E" emissive="#14B8A6" emissiveIntensity={0.3} roughness={0.42} transparent={boxOpacity < 1} opacity={boxOpacity} />
              </mesh>
              <EquipmentPlaque text={zh ? `AC 外机 #${idx + 1}` : `AC Unit #${idx + 1}`} bg="#0F766E" fg="#CCFBF1" position={[0, 0.25, 0]} width={0.34} opacity={boxOpacity} />
            </group>
          );
        })}

      {/* Item #160: Dual-Way / Three-Way Switch Control Dashed Arc Links in 3D X-Ray */}
      {visibleSystems.power && (electrical.switchControls?.length ?? 0) > 0 && (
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
                        <cylinderGeometry args={[0.0085, 0.0085, segLen, 6]} />
                        <meshStandardMaterial color={col} emissive={col} emissiveIntensity={0.95} toneMapped={false} />
                      </mesh>
                    );
                  })}
                </group>
              );
            }),
          )}
        </group>
      )}

      {/* Item #160 + #165: Manual, Gas / Robot-Dock & Pet-Friendly Smart Outlet Highlight Halos in 3D X-Ray */}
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
            subtitle: `${Math.round(p.h * 1000)}mm · ${p.reason[lang]}`,
            color: haloCol,
            pos: [p.at.x, p.h + 0.16, p.at.z],
          };
          return (
            <group
              key={`manual-halo-${p.id}`}
              position={[p.at.x, p.h, p.at.z]}
              onPointerOver={isPetSocket ? (e) => { e.stopPropagation(); handleHoverNode(petTip); } : undefined}
              onPointerOut={isPetSocket ? (e) => { e.stopPropagation(); handleHoverNode(null); } : undefined}
              onClick={isPetSocket ? (e) => { e.stopPropagation(); handleClickNode(petTip); } : undefined}
            >
              <mesh>
                <sphereGeometry args={[isPetSocket ? 0.056 : 0.045, 16, 16]} />
                <meshStandardMaterial color={haloCol} emissive={haloCol} emissiveIntensity={isPetSocket ? 1.35 : 1.05} toneMapped={false} />
              </mesh>
              {isPetSocket && (
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -p.h + 0.03, 0]}>
                  <ringGeometry args={[0.11, 0.18, 24]} />
                  <meshBasicMaterial color={haloCol} transparent opacity={0.78} side={THREE.DoubleSide} depthWrite={false} />
                </mesh>
              )}
            </group>
          );
        })}

      {/* Blocked-Outlet Conflict Badges in X-Ray View */}
      {conflicts.length > 0 && (
        <group name="mep-xray-conflict-badges">
          {conflicts.map((c) => {
            const tip: MepTooltipInfo = {
              id: c.id,
              title: zh ? `⚠ 点位被遮挡 · ${c.pointLabel[lang]}` : `⚠ Blocked · ${c.pointLabel[lang]}`,
              subtitle: c.suggestion[lang],
              color: "#F59E0B",
              pos: [c.x, c.y + 0.2, c.z],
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
                  <octahedronGeometry args={[0.055, 0]} />
                  <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={0.85} roughness={0.25} />
                </mesh>
              </group>
            );
          })}
        </group>
      )}

      {/* Active Hover / Click Tooltip (zero permanent clutter when nothing is hovered/clicked) */}
      {activeTooltip && <MepNodeTooltip info={activeTooltip} />}

      </group>

      {/* Multi-level Vertical Inter-Floor Riser Trunks (Villas / Duplex / Ikkodate in stacked & exploded modes) */}
      {showMultiFloorRisers && riserSpan && risers.map((riser) => {
        const fromY = riserSpan.fromY;
        const toY = riserSpan.toY;
        const height = Math.max(0.5, toY - fromY);
        const midY = (fromY + toY) / 2;
        const dimmed = anyHighlight;
        const op = dimmed ? 0.24 : 0.94;
        return (
          <group key={riser.id} position={[riser.x, 0, riser.z]}>
            <mesh position={[0, midY, 0]}>
              <cylinderGeometry args={[riser.radiusM, riser.radiusM, height, 12]} />
              <meshStandardMaterial
                color={riser.color}
                emissive={riser.color}
                emissiveIntensity={dimmed ? 0.15 : 0.45}
                metalness={0.35}
                roughness={0.35}
                transparent={op < 1}
                opacity={op}
              />
            </mesh>
            {/* Floor slab penetration sleeves at each storey render elevation */}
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
