"use client";

// Stage 3: Standalone React Three Fiber 3D parametric custom cabinet meshes.
// Ready to mount inside Scene3D.tsx during final Stage 2+3 integration with 2 lines:
//   import { CabinetMeshes } from "./CabinetMeshes";
//   <CabinetMeshes cabinets={props.cabinets} floorplan={fp} />
import { memo, useMemo } from "react";
import { decomposeCabinet } from "@/lib/home/cabinet/geometry";
import type { CabinetSettings, CabinetSpec } from "@/lib/home/cabinet/types";
import { roomInterior } from "@/lib/home/geometry";
import type { Floorplan } from "@/lib/home/types";

type CabinetUnitProps = {
  spec: CabinetSpec;
  floorplan?: Floorplan;
  highlighted?: boolean;
};

const CabinetMeshUnit = memo(function CabinetMeshUnit({ spec, floorplan, highlighted }: CabinetUnitProps) {
  const dec = useMemo(() => decomposeCabinet(spec), [spec]);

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
      {dec.meshes.map((box) => {
        const isMetal = box.materialGroup === "metal";
        const isGlass = box.materialGroup === "glass";
        const isDoor = box.materialGroup === "door";
        return (
          <mesh
            key={box.id}
            position={[box.cx, box.cy, box.cz]}
            castShadow={!isGlass}
            receiveShadow
          >
            <boxGeometry args={[box.sx, box.sy, box.sz]} />
            <meshStandardMaterial
              color={box.color}
              roughness={isMetal ? 0.32 : isGlass ? 0.14 : isDoor ? 0.48 : 0.72}
              metalness={isMetal ? 0.82 : isGlass ? 0.1 : 0.02}
              transparent={isGlass}
              opacity={isGlass ? 0.42 : 1}
              emissive={highlighted ? "#3d5a40" : "#000000"}
              emissiveIntensity={highlighted ? 0.18 : 0}
            />
          </mesh>
        );
      })}
    </group>
  );
});

export type CabinetMeshesProps = {
  cabinets?: CabinetSettings;
  floorplan?: Floorplan;
  highlightId?: string | null;
};

/**
 * Renders all configured custom cabinets in world space inside an R3F `<Canvas>`.
 */
export const CabinetMeshes = memo(function CabinetMeshes({ cabinets, floorplan, highlightId }: CabinetMeshesProps) {
  if (!cabinets?.items?.length) return null;
  return (
    <group name="custom-cabinets-root">
      {cabinets.items.map((spec) => (
        <CabinetMeshUnit
          key={spec.id}
          spec={spec}
          floorplan={floorplan}
          highlighted={highlightId === spec.id}
        />
      ))}
    </group>
  );
});

export default CabinetMeshes;
