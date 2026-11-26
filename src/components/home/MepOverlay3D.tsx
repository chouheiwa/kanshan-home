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
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { CLASS_COLOUR } from "@/lib/home/electric/labels";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { P3 } from "@/lib/home/electric/routing";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { LevelsSettings, LevelViewMode } from "@/lib/home/levels/types";
import { detectMepCrossings, type MepCrossing, type MepVerticalRiser } from "@/lib/home/mep/crossings";
import { computeLevelRenderOffsetY } from "./OpeningsLevelsMeshes";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { Lang } from "@/lib/home/types";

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
}: {
  geometry: THREE.BufferGeometry;
  color: string;
  matrices: THREE.Matrix4[];
  opacity?: number;
  emissiveIntensity?: number;
  metalness?: number;
  roughness?: number;
  onClick?: () => void;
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
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, undefined, matrices.length]}
      frustumCulled={false}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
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
};

type RenderRoute = {
  key: string;
  color: string;
  highlightKey: string;
  kind: "circuit" | "run" | "aux";
  pipeMatrices: THREE.Matrix4[];
  elbowMatrices: THREE.Matrix4[];
  teeMatrices: THREE.Matrix4[];
  chevronMatrices: THREE.Matrix4[];
  isHighlighted: boolean;
  isDimmed: boolean;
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
}: MepOverlay3DProps) {
  const unitCyl = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 10), []);
  const unitSph = useMemo(() => new THREE.SphereGeometry(1, 10, 10), []);
  const unitBox = useMemo(() => new THREE.BoxGeometry(0.082, 0.082, 0.042), []);
  const unitNodeSph = useMemo(() => new THREE.SphereGeometry(0.052, 12, 12), []);
  const unitCone = useMemo(() => new THREE.ConeGeometry(0.55, 1, 8), []);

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

  const anyHighlight = Boolean(highlightedCircuitId || highlightedRunId);
  const zh = lang === "zh-Hans" || lang === "zh-Hant";
  const region = electrical.standardRegion;
  const isJp = region === "JP";
  const isSg = region === "SG";
  const isHk = region === "HK";
  const isMo = region === "MO";
  const hasRingFinal = electrical.circuits.some((c) => c.topology === "ring_final" && c.ringClosed);
  const isJpHeader = plumbing.standard?.plumbingTopology === "jp_header_star";

  const routes = useMemo<RenderRoute[]>(() => {
    const list: RenderRoute[] = [];

    const buildRoute = (
      key: string,
      highlightKey: string,
      kind: RenderRoute["kind"],
      color: string,
      rawSegs: { a: P3; b: P3; radius: number }[],
      isHighlighted: boolean,
      opts?: { skipTees?: boolean; baseOpacity?: number },
    ) => {
      if (!rawSegs.length) return;
      const radMult = isHighlighted ? 1.62 : 1;
      const scaled = rawSegs.map((s) => ({ ...s, radius: s.radius * radMult }));
      const pipeMatrices: THREE.Matrix4[] = [];
      for (const s of scaled) {
        const m = segmentMatrix(s.a, s.b, s.radius);
        if (m) pipeMatrices.push(m);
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
        elbowMatrices: elbows,
        teeMatrices: opts?.skipTees ? [] : tees,
        chevronMatrices,
        isHighlighted,
        isDimmed: anyHighlight && !isHighlighted,
        baseOpacity: opts?.baseOpacity,
      });
    };

    // 1. Strong Power Circuits (with HK/SG Ring Final return-leg highlight & SG surface trunking jacket)
    if (visibleSystems.power) {
      for (const c of electrical.circuits) {
        const isHl = highlightedCircuitId === c.id;
        buildRoute(
          `elec-${c.id}`,
          c.id,
          "circuit",
          CLASS_COLOUR[c.cls],
          c.segments.map((s) => ({ a: s.a, b: s.b, radius: 0.012 })),
          isHl,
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
          );
        }
      }
      // SG HDB Surface PVC Trunking casing (visual indicator for no RC wall chasing)
      if (isSg) {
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
          buildRoute("sg-surface-trunking", "SG-TRUNK", "aux", "#64748B", trunkSegs, false, {
            skipTees: true,
            baseOpacity: 0.28,
          });
        }
      }
    }

    // 2. Weak Power (Cat6 Data)
    if (visibleSystems.data && electrical.dataRoute) {
      const isHl = highlightedCircuitId === "DATA";
      buildRoute(
        "elec-data",
        "DATA",
        "circuit",
        CLASS_COLOUR.data,
        electrical.dataRoute.segments.map((s) => ({ a: s.a, b: s.b, radius: 0.011 })),
        isHl,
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
      );
    }

    // 4. Plumbing (Cold, Hot, Sloped Drain — JP Header Star uses iconic blue/pink sleeved PEX with ZERO mid-wall tees)
    for (const r of plumbing.runs) {
      if (r.system === "cold" && !visibleSystems.cold) continue;
      if (r.system === "hot" && !visibleSystems.hot) continue;
      if (r.system === "drain" && !visibleSystems.drain) continue;
      const isHl = highlightedRunId === r.id;
      const isStar = r.topology === "jp_header_star";
      const col =
        r.system === "hot"
          ? isStar ? "#F43F5E" : "#EF4444"
          : r.system === "cold"
            ? isStar ? "#0EA5E9" : "#2563EB"
            : "#64748B";
      buildRoute(
        `plumb-${r.id}`,
        r.id,
        "run",
        col,
        r.segments.map((s) => ({
          a: s.a,
          b: s.b,
          radius: r.system === "drain" ? ((s.dn ?? r.pipeMm) >= 110 ? 0.036 : 0.021) : isStar ? 0.014 : 0.015,
        })),
        isHl,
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
      buildRoute("ufh-supply", "UFH-S", "aux", "#EA580C", supplySegs, false);
      buildRoute("ufh-return", "UFH-R", "aux", "#0284C7", returnSegs, false);
    }

    return list;
  }, [electrical, plumbing, heating, visibleSystems, highlightedCircuitId, highlightedRunId, anyHighlight, isSg, wallH]);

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

  // Wall boxes & fixture nodes
  const { boxGroups, sphGroups } = useMemo(() => {
    const boxes = new Map<string, { matrices: THREE.Matrix4[]; dimmed: boolean }>();
    const sphs = new Map<string, { matrices: THREE.Matrix4[]; dimmed: boolean }>();
    const push = (
      map: Map<string, { matrices: THREE.Matrix4[]; dimmed: boolean }>,
      col: string,
      dimmed: boolean,
      x: number,
      y: number,
      z: number,
    ) => {
      const k = `${col}|${dimmed ? 1 : 0}`;
      const m = new THREE.Matrix4().makeTranslation(x, y, z);
      const entry = map.get(k);
      if (entry) entry.matrices.push(m);
      else map.set(k, { matrices: [m], dimmed });
    };

    for (const pt of electrical.points) {
      if (pt.cls === "data" && !visibleSystems.data) continue;
      if (pt.cls !== "data" && !visibleSystems.power) continue;
      const hlMatch = highlightedCircuitId === (pt.cls === "data" ? "DATA" : pt.circuitId);
      const dimmed = anyHighlight && !hlMatch;
      push(pt.mount === "ceiling" ? sphs : boxes, CLASS_COLOUR[pt.cls], dimmed, pt.at.x, pt.h, pt.at.z);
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
      push(sphs, col, dimmed, f.at.x, f.h, f.at.z);
    }
    return { boxGroups: [...boxes.entries()], sphGroups: [...sphs.entries()] };
  }, [electrical.points, plumbing.fixtures, visibleSystems, highlightedCircuitId, highlightedRunId, anyHighlight]);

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

      {/* Wall outlet boxes & plumbing fixture nodes */}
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
          />
        );
      })}
      {sphGroups.map(([k, grp]) => {
        const color = k.split("|")[0];
        return (
          <InstancedBatch
            key={`s-${k}`}
            geometry={unitNodeSph}
            color={color}
            matrices={grp.matrices}
            opacity={grp.dimmed ? 0.14 : 1}
            emissiveIntensity={0.32}
          />
        );
      })}

      {/* Regional Ceiling Light Connectors: JP 引掛シーリング (Rosette) vs CN Octagon Box vs HK/MO/SG Ceiling Rose */}
      {visibleSystems.power &&
        electrical.points
          .filter((pt) => pt.mount === "ceiling" && pt.device === "light")
          .map((pt, idx) => {
            const hlMatch = highlightedCircuitId === pt.circuitId;
            const dimmed = anyHighlight && !hlMatch;
            const op = dimmed ? 0.14 : 1;
            const isPrimaryLight = idx === 0;
            return (
              <group key={`ceil-conn-${pt.id}`} position={[pt.at.x, pt.h, pt.at.z]}>
                {isJp ? (
                  <>
                    {/* Iconic Japanese 引掛シーリング (Hikkake Ceiling Rosette) circular base right above flat lamp */}
                    <mesh position={[0, 0.014, 0]}>
                      <cylinderGeometry args={[0.072, 0.078, 0.026, 20]} />
                      <meshStandardMaterial color="#F8FAFC" emissive="#E2E8F0" emissiveIntensity={0.25} roughness={0.3} transparent={op < 1} opacity={op} />
                    </mesh>
                    {/* Twist-lock terminal slot collar */}
                    <mesh position={[0, -0.002, 0]}>
                      <cylinderGeometry args={[0.044, 0.044, 0.014, 16]} />
                      <meshStandardMaterial color="#334155" roughness={0.5} transparent={op < 1} opacity={op} />
                    </mesh>
                    {/* Compact flat Japanese LED ceiling lamp disc below rosette */}
                    <mesh position={[0, -0.022, 0]}>
                      <cylinderGeometry args={[0.16, 0.14, 0.024, 24]} />
                      <meshStandardMaterial color="#FFFBEB" emissive="#FEF3C7" emissiveIntensity={0.45} roughness={0.35} transparent={op < 1} opacity={op} />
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
                  </>
                ) : (
                  <>
                    {/* CN Octagon Box / HK-MO-SG Ceiling Rose directly under downward conduit drop */}
                    <mesh position={[0, 0.012, 0]}>
                      <cylinderGeometry args={[0.056, 0.056, 0.024, region === "CN" ? 8 : 16]} />
                      <meshStandardMaterial color={region === "CN" ? "#F59E0B" : "#F1F5F9"} emissive={region === "CN" ? "#D97706" : "#CBD5E1"} emissiveIntensity={0.28} roughness={0.38} transparent={op < 1} opacity={op} />
                    </mesh>
                    <mesh position={[0, -0.015, 0]}>
                      <cylinderGeometry args={[0.11, 0.1, 0.02, 18]} />
                      <meshStandardMaterial color="#FFFBEB" emissive="#FDE68A" emissiveIntensity={0.36} roughness={0.4} transparent={op < 1} opacity={op} />
                    </mesh>
                  </>
                )}
              </group>
            );
          })}

      {/* Labeled 3D Equipment Boxes */}
      {visibleSystems.power && electrical.panel && (
        <group position={[electrical.panel.at.x, electrical.panel.h, electrical.panel.at.z]}>
          <mesh>
            <boxGeometry args={[0.3, 0.38, 0.1]} />
            <meshStandardMaterial color="#1E293B" emissive="#F59E0B" emissiveIntensity={0.28} roughness={0.38} metalness={0.35} transparent={boxOpacity < 1} opacity={boxOpacity} />
          </mesh>
          <mesh position={[0, 0.14, 0.052]}>
            <boxGeometry args={[0.24, 0.025, 0.008]} />
            <meshStandardMaterial color={hasRingFinal ? "#10B981" : "#F59E0B"} emissive={hasRingFinal ? "#10B981" : "#F59E0B"} emissiveIntensity={0.85} />
          </mesh>
          <EquipmentPlaque
            text={
              isHk
                ? zh ? "DB · HK 32A 环形" : "DB · HK 32A Ring"
                : isSg
                  ? zh ? "DB · SG 明装线槽" : "DB · SG Trunking"
                  : isMo
                    ? zh ? "DB · CEM 220V" : "DB · MO CEM"
                    : isJp
                      ? zh ? "分電盤 · 100V/200V" : "DB · JP 100/200V"
                      : zh ? "DB 强电箱" : "DB Panel"
            }
            bg={isSg ? "#991B1B" : hasRingFinal ? "#065F46" : "#0F172A"}
            fg={isSg ? "#FEE2E2" : "#FDE68A"}
            position={[0, 0.3, 0]}
            width={0.42}
            opacity={boxOpacity}
          />
        </group>
      )}

      {visibleSystems.data && electrical.networkBox && (
        <group position={[electrical.networkBox.at.x, electrical.networkBox.h, electrical.networkBox.at.z]}>
          <mesh>
            <boxGeometry args={[0.26, 0.26, 0.09]} />
            <meshStandardMaterial color="#5B21B6" emissive="#7C3AED" emissiveIntensity={0.36} roughness={0.38} transparent={boxOpacity < 1} opacity={boxOpacity} />
          </mesh>
          <EquipmentPlaque text={zh ? "NET 弱电箱" : "NET Box"} bg="#5B21B6" fg="#F5F3FF" position={[0, 0.22, 0]} opacity={boxOpacity} />
        </group>
      )}

      {visibleSystems.cold && plumbing.supply && (
        <group position={[plumbing.supply.at.x, plumbing.supply.h, plumbing.supply.at.z]}>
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
                text={zh ? "さや管ヘッダー分水器" : "JP Header Box (PEX)"}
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
                text={
                  isSg
                    ? zh ? "PUB 检修口 600×600" : "PUB Hatch 600x600"
                    : isHk
                      ? zh ? "WSD 无铅铜喉总阀" : "WSD Lead-Free Valve"
                      : isMo
                        ? zh ? "DSSCU 给水总阀" : "DSSCU Water Valve"
                        : zh ? "总水阀" : "Main Valve"
                }
                bg="#1D4ED8"
                fg="#EFF6FF"
                position={[0, 0.28, 0]}
                width={isSg || isHk ? 0.44 : 0.3}
                opacity={boxOpacity}
              />
            </>
          )}
        </group>
      )}

      {visibleSystems.drain &&
        plumbing.stacks.map((st, idx) => (
          <group key={st.id} position={[st.at.x, 0, st.at.z]}>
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
        ))}

      {visibleSystems.heating && heating?.enabled && heating.manifold && (
        <group position={[heating.manifold.at.x, 0.45, heating.manifold.at.z]}>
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
      )}

      {visibleSystems.hvac &&
        electrical.refrigerant &&
        electrical.acOutdoors.map((ac, idx) => (
          <group key={ac.id} position={[ac.at.x, ac.h, ac.at.z]}>
            <mesh>
              <boxGeometry args={[0.42, 0.3, 0.18]} />
              <meshStandardMaterial color="#0F766E" emissive="#14B8A6" emissiveIntensity={0.3} roughness={0.42} transparent={boxOpacity < 1} opacity={boxOpacity} />
            </mesh>
            <EquipmentPlaque text={zh ? `AC 外机 #${idx + 1}` : `AC Unit #${idx + 1}`} bg="#0F766E" fg="#CCFBF1" position={[0, 0.25, 0]} width={0.34} opacity={boxOpacity} />
          </group>
        ))}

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
