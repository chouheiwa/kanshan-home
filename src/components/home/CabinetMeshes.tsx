"use client";

// Stage 3 + Stage 11: Standalone React Three Fiber 3D parametric custom cabinet meshes
// with smooth interactive `useFrame` door hinge rotation & drawer slide animation (`doorsOpen` / `doorOpenRatio`).
// Ready to mount inside Scene3D.tsx with 2 lines:
//   import { CabinetMeshes } from "./CabinetMeshes";
//   <CabinetMeshes cabinets={props.cabinets} floorplan={fp} doorsOpen={props.cabinetDoorsOpen} />
import { memo, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { decomposeCabinet } from "@/lib/home/cabinet/geometry";
import type { BoxMesh3D, CabinetSettings, CabinetSpec } from "@/lib/home/cabinet/types";
import { roomInterior } from "@/lib/home/geometry";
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
};

const CabinetMeshUnit = memo(function CabinetMeshUnit({
  spec,
  floorplan,
  highlighted,
  targetOpenRatio,
}: CabinetUnitProps) {
  const dec = useMemo(() => decomposeCabinet(spec), [spec]);
  const isFlutedGlass = spec.doorStyle === "fluted_glass";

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
      {dec.meshes.map((box) => (
        <AnimatedCabinetBox
          key={box.id}
          box={box}
          targetOpenRatio={targetOpenRatio}
          highlighted={highlighted}
          isFlutedGlass={isFlutedGlass}
        />
      ))}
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
        />
      ))}
    </group>
  );
});

export default CabinetMeshes;
