"use client";

// Stage 3 + Stage 11: Standalone React Three Fiber 3D parametric custom cabinet meshes
// with smooth interactive `useFrame` door hinge rotation & drawer slide animation (`doorsOpen` / `doorOpenRatio`).
// Ready to mount inside Scene3D.tsx with 2 lines:
//   import { CabinetMeshes } from "./CabinetMeshes";
//   <CabinetMeshes cabinets={props.cabinets} floorplan={fp} doorsOpen={props.cabinetDoorsOpen} />
import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { decomposeCabinet } from "@/lib/home/cabinet/geometry";
import type { BoxMesh3D, CabinetSettings, CabinetSpec } from "@/lib/home/cabinet/types";
import { roomInterior } from "@/lib/home/geometry";
import type { PlacementArrivalSpec } from "@/lib/home/placementChoreography";
import type { Floorplan } from "@/lib/home/types";

type AnimatedCabinetBoxProps = {
  box: BoxMesh3D;
  targetOpenRatio: number;
  highlighted?: boolean;
  isFlutedGlass?: boolean;
};

const AnimatedCabinetBox = memo(function AnimatedCabinetBox({
  box,
  targetOpenRatio,
  highlighted,
  isFlutedGlass,
}: AnimatedCabinetBoxProps) {
  const animGroupRef = useRef<THREE.Group>(null);
  const ratioRef = useRef(0);

  useFrame((state, delta) => {
    const grp = animGroupRef.current;
    if (!grp || !box.anim) return;
    if (Math.abs(ratioRef.current - targetOpenRatio) < 0.0005 && ratioRef.current === targetOpenRatio) {
      return;
    }
    const next = THREE.MathUtils.damp(ratioRef.current, targetOpenRatio, 6.5, Math.min(delta, 0.1));
    if (Math.abs(next - targetOpenRatio) < 0.001) {
      ratioRef.current = targetOpenRatio;
    } else {
      ratioRef.current = next;
      state.invalidate();
    }
    const r = ratioRef.current;
    if (box.anim.kind === "hinged_door") {
      // Smooth 76° hinge swing around vertical hinge axis
      grp.rotation.y = (box.anim.swingSign ?? 1) * 1.32 * r;
    } else if (box.anim.kind === "sliding_door") {
      grp.position.x = (box.anim.slideDist ?? 0) * r;
    } else if (box.anim.kind === "drawer") {
      grp.position.z = (box.anim.slideDist ?? 0.3) * r;
    }
  });

  const isMetal = box.materialGroup === "metal";
  const isGlass = box.materialGroup === "glass";
  const isDoor = box.materialGroup === "door";
  const isLed = box.materialGroup === "led";

  const renderMaterial = () => (
    <meshStandardMaterial
      color={box.color}
      roughness={isLed ? 0.2 : isMetal ? 0.32 : isGlass ? 0.16 : isDoor ? 0.48 : 0.72}
      metalness={isLed ? 0 : isMetal ? 0.82 : isGlass ? 0.1 : 0.02}
      transparent={isGlass}
      opacity={isGlass ? (isFlutedGlass ? 0.58 : 0.42) : 1}
      emissive={isLed ? "#FDE047" : highlighted ? "#2563EB" : "#000000"}
      emissiveIntensity={isLed ? 1.55 : highlighted ? 0.18 : 0}
    />
  );

  // Stage 11: Hinged door pivots around [hingeX, 0, hingeZ]
  if (box.anim?.kind === "hinged_door" && box.anim.hingeX !== undefined && box.anim.hingeZ !== undefined) {
    const hx = box.anim.hingeX;
    const hz = box.anim.hingeZ;
    return (
      <group ref={animGroupRef} position={[hx, 0, hz]}>
        <mesh position={[box.cx - hx, box.cy, box.cz - hz]} castShadow={!isGlass} receiveShadow>
          <boxGeometry args={[box.sx, box.sy, box.sz]} />
          {renderMaterial()}
        </mesh>
      </group>
    );
  }

  // Stage 11: Sliding door or drawer slides smoothly along X or +Z
  if (box.anim?.kind === "sliding_door" || box.anim?.kind === "drawer") {
    return (
      <group ref={animGroupRef}>
        <mesh position={[box.cx, box.cy, box.cz]} castShadow={!isGlass} receiveShadow>
          <boxGeometry args={[box.sx, box.sy, box.sz]} />
          {renderMaterial()}
        </mesh>
      </group>
    );
  }

  // Static carcass / shelf / rod / LED strip
  return (
    <mesh position={[box.cx, box.cy, box.cz]} castShadow={!isGlass && !isLed} receiveShadow>
      <boxGeometry args={[box.sx, box.sy, box.sz]} />
      {renderMaterial()}
    </mesh>
  );
});

type CabinetUnitProps = {
  spec: CabinetSpec;
  floorplan?: Floorplan;
  highlighted?: boolean;
  targetOpenRatio: number;
  arrival?: PlacementArrivalSpec;
  settleSeq?: number;
};

/** Showroom-grade countertop slab, undermount sink + gooseneck faucet, induction cooktop & slim range hood for kitchen_base units. */
const KitchenBaseFixtures = memo(function KitchenBaseFixtures({ spec }: { spec: CabinetSpec }) {
  const w = spec.widthMm / 1000;
  const h = spec.heightMm / 1000;
  const d = spec.depthMm / 1000;
  if (w < 0.7 || d < 0.35) return null;

  const counterH = 0.032;
  const topY = h + counterH;

  // Compute zone X centers from zone widthRatios so sink & hob align with the cabinet bays
  const zones = spec.zones?.length ? spec.zones : [];
  const totalRatio = zones.reduce((s, z) => s + (z.widthRatio || 1), 0) || 1;
  let cursorX = -w / 2;
  let sinkX = -w * 0.3;
  let hobX = w * 0.3;
  let prepX = 0;
  let hasSinkZone = false;
  let hasHobZone = false;
  for (const z of zones) {
    const zw = (w * (z.widthRatio || 1)) / totalRatio;
    const zcx = cursorX + zw / 2;
    if (z.applianceLabel === "sink") {
      sinkX = zcx;
      hasSinkZone = true;
    } else if (z.applianceLabel === "hob") {
      hobX = zcx;
      hasHobZone = true;
    } else {
      prepX = zcx;
    }
    cursorX += zw;
  }
  const showBoth = w >= 1.5;
  if (!hasSinkZone && showBoth) sinkX = -w * 0.32;
  if (!hasHobZone && showBoth) hobX = w * 0.32;
  const sinkW = Math.min(0.58, w * 0.28);
  const sinkD = Math.min(0.4, d * 0.66);
  const hobW = Math.min(0.66, w * 0.3);
  const hobD = Math.min(0.44, d * 0.72);

  return (
    <group name={`kitchen-fixtures-${spec.id}`}>
      {/* Veined quartz countertop slab */}
      <mesh position={[0, h + counterH / 2, 0.008]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.012, counterH, d + 0.022]} />
        <meshStandardMaterial color="#f3f0ea" roughness={0.22} metalness={0.04} envMapIntensity={1.1} />
      </mesh>
      {/* Rear quartz backsplash upstand */}
      <mesh position={[0, topY + 0.035, -d / 2 + 0.012]} receiveShadow>
        <boxGeometry args={[w + 0.012, 0.07, 0.018]} />
        <meshStandardMaterial color="#ede9e1" roughness={0.25} />
      </mesh>

      {/* Undermount stainless steel sink + brushed matte-black gooseneck faucet */}
      {(showBoth || hasSinkZone) && (
        <group position={[sinkX, topY, 0.02]}>
          {/* Stainless rim */}
          <mesh position={[0, 0.004, 0]}>
            <boxGeometry args={[sinkW + 0.03, 0.008, sinkD + 0.03]} />
            <meshStandardMaterial color="#c4c8cc" metalness={0.85} roughness={0.26} />
          </mesh>
          {/* Recessed dark brushed stainless bowl interior */}
          <mesh position={[0, 0.009, 0]}>
            <boxGeometry args={[sinkW - 0.01, 0.004, sinkD - 0.01]} />
            <meshStandardMaterial color="#585e64" metalness={0.82} roughness={0.34} />
          </mesh>
          {/* Drain strainer disc */}
          <mesh position={[0, 0.012, -0.02]}>
            <cylinderGeometry args={[0.036, 0.036, 0.004, 16]} />
            <meshStandardMaterial color="#d2d6da" metalness={0.9} roughness={0.22} />
          </mesh>
          {/* Gooseneck faucet stem + horizontal spout + lever */}
          <mesh position={[0, 0.14, -sinkD / 2 - 0.045]} castShadow>
            <cylinderGeometry args={[0.013, 0.016, 0.28, 12]} />
            <meshStandardMaterial color="#2a2d32" metalness={0.82} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.28, -sinkD / 2 + 0.025]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.011, 0.15, 10]} />
            <meshStandardMaterial color="#2a2d32" metalness={0.82} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.255, -sinkD / 2 + 0.092]} castShadow>
            <cylinderGeometry args={[0.01, 0.012, 0.055, 10]} />
            <meshStandardMaterial color="#2a2d32" metalness={0.82} roughness={0.28} />
          </mesh>
          <mesh position={[0.032, 0.075, -sinkD / 2 - 0.045]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.006, 0.006, 0.055, 8]} />
            <meshStandardMaterial color="#2a2d32" metalness={0.82} roughness={0.28} />
          </mesh>
        </group>
      )}

      {/* Glass-ceramic dual-zone induction cooktop + slim under-cabinet range hood */}
      {(showBoth || hasHobZone) && (
        <group position={[hobX, topY, 0.02]}>
          <mesh position={[0, 0.006, 0]} castShadow>
            <boxGeometry args={[hobW, 0.012, hobD]} />
            <meshStandardMaterial color="#181a1e" roughness={0.1} metalness={0.25} envMapIntensity={1.4} />
          </mesh>
          {/* Dual burner rings */}
          {[-hobW * 0.24, hobW * 0.24].map((bx, idx) => (
            <group key={idx} position={[bx, 0.0135, -0.01]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[idx === 0 ? 0.08 : 0.065, idx === 0 ? 0.095 : 0.08, 24]} />
                <meshStandardMaterial color="#7d8490" emissive="#c45c3c" emissiveIntensity={0.22} roughness={0.3} />
              </mesh>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.025, 0.035, 18]} />
                <meshStandardMaterial color="#606670" roughness={0.4} />
              </mesh>
            </group>
          ))}
          {/* Slim under-cabinet range hood nestled cleanly below kitchen_wall (y = 1.48m) */}
          <group position={[0, 1.43 - topY, -d / 2 + 0.2]}>
            <mesh castShadow>
              <boxGeometry args={[hobW + 0.08, 0.055, 0.4]} />
              <meshStandardMaterial color="#2a2d32" metalness={0.55} roughness={0.32} />
            </mesh>
            {/* Warm under-hood task LED strip */}
            <mesh position={[0, -0.029, -0.08]}>
              <boxGeometry args={[hobW * 0.72, 0.006, 0.04]} />
              <meshStandardMaterial color="#fff4dc" emissive="#ffe2b0" emissiveIntensity={1.35} />
            </mesh>
          </group>
        </group>
      )}

      {/* Middle prep zone styling: solid oak cutting board + ceramic utensil crock */}
      {showBoth && (
        <group position={[prepX, topY, 0.02]}>
          <mesh position={[-0.04, 0.01, 0.02]} castShadow receiveShadow>
            <boxGeometry args={[0.3, 0.02, 0.22]} />
            <meshStandardMaterial color="#b98e5e" roughness={0.62} />
          </mesh>
          <mesh position={[0.16, 0.07, -0.08]} castShadow>
            <cylinderGeometry args={[0.048, 0.044, 0.14, 16]} />
            <meshStandardMaterial color="#e8e2d7" roughness={0.45} />
          </mesh>
        </group>
      )}
    </group>
  );
});

const CabinetMeshUnit = memo(function CabinetMeshUnit({
  spec,
  floorplan,
  highlighted,
  targetOpenRatio,
  arrival,
  settleSeq = 0,
}: CabinetUnitProps) {
  const dec = useMemo(() => decomposeCabinet(spec), [spec]);
  const isFlutedGlass = spec.doorStyle === "fluted_glass";
  const bodyRef = useRef<THREE.Group>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const invalidate = useThree((s) => s.invalidate);
  const settledRef = useRef<boolean>(!arrival || arrival.immediate);

  const reducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  useEffect(() => {
    if (!arrival || arrival.immediate || reducedMotion) {
      settledRef.current = true;
      if (bodyRef.current) {
        bodyRef.current.visible = true;
        bodyRef.current.position.y = 0;
        bodyRef.current.scale.set(1, 1, 1);
      }
      if (haloRef.current) haloRef.current.visible = false;
      invalidate();
      return;
    }
    settledRef.current = false;
    invalidate();
  }, [arrival, reducedMotion, settleSeq, invalidate]);

  useFrame((state) => {
    if (settledRef.current || !arrival || arrival.immediate || reducedMotion) return;
    const body = bodyRef.current;
    if (!body) return;
    const now = performance.now();
    const dur = Math.max(120, arrival.durationMs);
    const elapsed = now - arrival.startAtMs;
    if (elapsed < 0) {
      body.visible = false;
      if (haloRef.current) haloRef.current.visible = false;
      state.invalidate();
      return;
    }
    const t = Math.min(1, elapsed / dur);
    const ease = 1 - Math.pow(1 - t, 3);
    body.visible = true;
    body.position.y = t >= 1 ? 0 : (1 - ease) * 0.26;
    const sc = t >= 1 ? 1 : 0.88 + 0.12 * ease;
    body.scale.set(sc, sc, sc);

    // Zhihu-blue ground footprint halo expanding softly upon touchdown (~460ms)
    const ringStart = dur * 0.58;
    const ringDur = 460;
    const ringT = (elapsed - ringStart) / ringDur;
    if (haloRef.current && haloMatRef.current) {
      if (ringT >= 0 && ringT < 1) {
        const re = 1 - Math.pow(1 - ringT, 3);
        const rScale = 0.82 + 0.42 * re;
        const opacity = Math.sin(ringT * Math.PI) * 0.48;
        haloRef.current.visible = true;
        haloRef.current.scale.set(
          Math.max(0.6, arrival.footprintW * 1.08) * rScale,
          Math.max(0.45, arrival.footprintD * 1.14) * rScale,
          1,
        );
        haloMatRef.current.opacity = opacity;
      } else {
        haloRef.current.visible = false;
      }
    }

    if (t >= 1 && ringT >= 1) {
      settledRef.current = true;
      body.position.y = 0;
      body.scale.set(1, 1, 1);
      if (haloRef.current) haloRef.current.visible = false;
      return;
    }
    state.invalidate();
  });

  // Resolve world transform: prefer explicit worldPos, else fall back to linked room interior
  const transform = useMemo(() => {
    if (spec.worldPos) {
      return {
        x: spec.worldPos.x,
        y: spec.worldPos.elevationM ?? (spec.kind === "kitchen_wall" ? 1.48 : 0),
        z: spec.worldPos.z,
        rotY: (spec.worldPos.rot * Math.PI) / 180,
      };
    }
    const room = spec.roomId && floorplan ? floorplan.rooms.find((r) => r.id === spec.roomId) : undefined;
    const c = room ? roomInterior(room.polygon) : { x: 0, z: 0 };
    return {
      x: c.x,
      y: spec.kind === "kitchen_wall" ? 1.48 : 0,
      z: c.z,
      rotY: 0,
    };
  }, [spec.worldPos, spec.roomId, spec.kind, floorplan]);

  return (
    <group
      name={`custom-cabinet-${spec.id}`}
      position={[transform.x, transform.y, transform.z]}
      rotation={[0, transform.rotY, 0]}
    >
      <group ref={bodyRef} visible={!arrival || arrival.immediate || reducedMotion}>
        {dec.meshes.map((box) => (
          <AnimatedCabinetBox
            key={box.id}
            box={box}
            targetOpenRatio={targetOpenRatio}
            highlighted={highlighted}
            isFlutedGlass={isFlutedGlass}
          />
        ))}
        {spec.kind === "kitchen_base" && <KitchenBaseFixtures spec={spec} />}
      </group>
      {/* Precision Zhihu-blue ground landing footprint halo */}
      <mesh
        ref={haloRef}
        visible={false}
        position={[0, Math.max(-transform.y + 0.009, 0.009), 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
      >
        <ringGeometry args={[0.45, 0.53, 40]} />
        <meshBasicMaterial ref={haloMatRef} color="#2563EB" transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
});

export type CabinetMeshesProps = {
  cabinets?: CabinetSettings;
  floorplan?: Floorplan;
  highlightId?: string | null;
  // Stage 11: Interactive 3D door & drawer open/close animation
  doorsOpen?: boolean;
  doorOpenRatio?: number;
  arrivalMap?: ReadonlyMap<string, PlacementArrivalSpec>;
  settleSeq?: number;
};

/**
 * Renders all configured custom cabinets in world space inside an R3F `<Canvas>`,
 * supporting smooth `useFrame` hinge rotation and drawer slide animation.
 */
export const CabinetMeshes = memo(function CabinetMeshes({
  cabinets,
  floorplan,
  highlightId,
  doorsOpen = false,
  doorOpenRatio,
  arrivalMap,
  settleSeq = 0,
}: CabinetMeshesProps) {
  if (!cabinets?.items?.length) return null;
  const targetRatio =
    typeof doorOpenRatio === "number" && Number.isFinite(doorOpenRatio)
      ? Math.max(0, Math.min(1, doorOpenRatio))
      : doorsOpen
        ? 1
        : 0;

  return (
    <group name="custom-cabinets-root">
      {cabinets.items.map((spec) => (
        <CabinetMeshUnit
          key={spec.id}
          spec={spec}
          floorplan={floorplan}
          highlighted={highlightId === spec.id}
          targetOpenRatio={targetRatio}
          arrival={arrivalMap?.get(spec.id)}
          settleSeq={settleSeq}
        />
      ))}
    </group>
  );
});

export default CabinetMeshes;
