"use client";

// Stage 5: Standalone React Three Fiber 3D meshes for Ceilings & Feature Walls.
// Mounted by Scene3D.tsx via resolveCeilingVisibility(): opaque slabs render only in 720° panorama;
// Demo Step 4 passes undersideOnly=true so overhead bird's-eye cameras never see an opaque lid.
import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ceilingWallPlan } from "@/lib/home/ceilingWall";
import { computeCeilingSlabs } from "@/lib/home/ceilingWall/renderGeometry";
import type {
  CeilingWallSettings,
  FeatureWallGeometry,
  RoomCeilingGeometry,
} from "@/lib/home/ceilingWall/types";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { WALL_H } from "@/lib/home/geometry";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import type { ElectricSettings, Floorplan, Pt } from "@/lib/home/types";

const WALL_HALF_T = 0.06;

function shapeFromPolygon(poly: Pt[], hole?: Pt[]): THREE.Shape {
  const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, -p.z)));
  if (hole && hole.length >= 3) {
    shape.holes.push(new THREE.Path(hole.map((p) => new THREE.Vector2(p.x, -p.z))));
  }
  return shape;
}

const RoomCeilingMesh = memo(function RoomCeilingMesh({
  room,
  slabH,
  covePulse = false,
  undersideOnly = false,
}: {
  room: RoomCeilingGeometry;
  slabH: number;
  covePulse?: boolean;
  /** Render slab/ring extrusions underside-only (BackSide) so overhead cameras never see an opaque lid. */
  undersideOnly?: boolean;
}) {
  const { config, polygon, curtainBox, coveSegments, downlights } = room;
  const coveGroupRef = useRef<THREE.Group>(null);
  const pulsePhaseRef = useRef(0);

  useFrame((state, delta) => {
    const grp = coveGroupRef.current;
    if (!grp) return;
    let targetIntensity = 1.6;
    if (covePulse) {
      const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        targetIntensity = 2.25;
      } else {
        pulsePhaseRef.current += Math.min(delta, 0.08) * 2.6;
        targetIntensity = 1.35 + 1.35 * (0.5 + 0.5 * Math.sin(pulsePhaseRef.current));
        state.invalidate();
      }
    }
    let changed = false;
    grp.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && Math.abs(mat.emissiveIntensity - targetIntensity) > 0.01) {
        mat.emissiveIntensity = targetIntensity;
        changed = true;
      }
    });
    if (changed && !covePulse) state.invalidate();
  });
  const color = config.accentColor ?? "#f8f6f1";

  const geometries = useMemo(() => {
    const out: { key: string; geo: THREE.BufferGeometry; y: number; color: string }[] = [];
    if (polygon.length < 3) return out;
    for (const slab of computeCeilingSlabs(room, slabH)) {
      out.push({
        key: slab.key,
        geo: new THREE.ExtrudeGeometry(
          shapeFromPolygon(slab.outer, slab.hole ?? undefined),
          { depth: slab.depthM, bevelEnabled: false },
        ),
        y: slab.y,
        color: slab.key === "eyelid-step" ? "#f1ede4" : slab.key === "ac-soffit" ? "#f3efe7" : color,
      });
    }
    return out;
  }, [room, polygon, slabH, color]);

  useEffect(() => {
    return () => {
      for (const g of geometries) g.geo.dispose();
    };
  }, [geometries]);

  return (
    <group name={`ceiling-${room.roomId}`}>
      {geometries.map((g) => (
        <mesh
          key={g.key}
          geometry={g.geo}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, g.y, 0]}
          receiveShadow
        >
          <meshStandardMaterial
            color={g.color}
            roughness={0.9}
            side={undersideOnly ? THREE.BackSide : THREE.FrontSide}
          />
        </mesh>
      ))}

      {/* Curtain box baffle along window wall */}
      {curtainBox && (() => {
        const len = Math.hypot(curtainBox.b.x - curtainBox.a.x, curtainBox.b.z - curtainBox.a.z);
        if (len < 0.1) return null;
        const ang = Math.atan2(curtainBox.b.z - curtainBox.a.z, curtainBox.b.x - curtainBox.a.x);
        const depthM = curtainBox.depthMm / 1000;
        const boxDropM = curtainBox.dropMm / 1000;
        const mx = (curtainBox.a.x + curtainBox.b.x) / 2 + curtainBox.inward.x * depthM;
        const mz = (curtainBox.a.z + curtainBox.b.z) / 2 + curtainBox.inward.z * depthM;
        return (
          <mesh
            position={[mx, slabH - boxDropM / 2, mz]}
            rotation={[0, -ang, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[len, boxDropM, 0.036]} />
            <meshStandardMaterial
              color={color}
              roughness={0.88}
              side={undersideOnly ? THREE.BackSide : THREE.FrontSide}
            />
          </mesh>
        );
      })()}

      {/* Glowing recessed linear LED cove strips */}
      <group ref={coveGroupRef}>
        {coveSegments.map((seg, idx) => {
          const len = Math.hypot(seg.b.x - seg.a.x, seg.b.z - seg.a.z);
          if (len < 0.05) return null;
          const ang = Math.atan2(seg.b.z - seg.a.z, seg.b.x - seg.a.x);
          const mx = (seg.a.x + seg.b.x) / 2;
          const mz = (seg.a.z + seg.b.z) / 2;
          return (
            <mesh key={`cove-${idx}`} position={[mx, seg.elevationM, mz]} rotation={[0, -ang, 0]}>
              <boxGeometry args={[len, 0.016, 0.018]} />
              <meshStandardMaterial
                color="#fff3d6"
                emissive="#ffd58a"
                emissiveIntensity={covePulse ? 2.15 : 1.6}
                roughness={0.25}
                toneMapped={false}
              />
            </mesh>
          );
        })}
      </group>

      {/* Recessed anti-glare downlight bezels + warm glowing lenses */}
      {downlights.map((dl) => (
        <group key={dl.id} position={[dl.x, dl.y - 0.004, dl.z]}>
          <mesh>
            <cylinderGeometry args={[0.052, 0.052, 0.008, 16]} />
            <meshStandardMaterial color="#2c2a27" roughness={0.5} metalness={0.25} />
          </mesh>
          <mesh position={[0, -0.004, 0]}>
            <cylinderGeometry args={[0.036, 0.036, 0.004, 16]} />
            <meshStandardMaterial
              color="#fff6e3"
              emissive="#ffe2aa"
              emissiveIntensity={1.4}
              toneMapped={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
});

const FeatureWallMeshUnit = memo(function FeatureWallMeshUnit({ fw }: { fw: FeatureWallGeometry }) {
  const ang = Math.atan2(fw.wallU.z, fw.wallU.x);
  // Local +Z after rotation [0, -ang, 0] equals (-wallU.z, 0, wallU.x). Ensure extrusion faces inward.
  const localZDotInward = -fw.wallU.z * fw.inward.x + fw.wallU.x * fw.inward.z;
  const side = localZDotInward >= 0 ? 1 : -1;
  const baseZ = side * (WALL_HALF_T + 0.004);

  return (
    <group
      name={`feature-wall-${fw.config.id}`}
      position={[fw.wallA.x, 0, fw.wallA.z]}
      rotation={[0, -ang, 0]}
    >
      {/* Accent panels (sintered stone / painted backdrop / acoustic backing) */}
      {fw.panels.map((p, idx) => {
        const w = p.s1 - p.s0;
        const h = p.y1 - p.y0;
        if (w < 0.02 || h < 0.02) return null;
        const depth = p.role === "stone" ? 0.018 : p.role === "backing" ? 0.008 : 0.006;
        return (
          <mesh
            key={`panel-${idx}`}
            position={[(p.s0 + p.s1) / 2, (p.y0 + p.y1) / 2, baseZ + side * (depth / 2)]}
            castShadow={p.role === "stone"}
            receiveShadow
          >
            <boxGeometry args={[w, h, depth]} />
            <meshStandardMaterial
              color={p.color}
              roughness={p.role === "stone" ? 0.35 : 0.85}
              metalness={p.role === "stone" ? 0.05 : 0}
            />
          </mesh>
        );
      })}

      {/* 3D Vertical wood slats */}
      {fw.slats.map((sl, idx) => {
        const w = sl.s1 - sl.s0;
        const h = sl.y1 - sl.y0;
        const depth = 0.024;
        return (
          <mesh
            key={`slat-${idx}`}
            position={[(sl.s0 + sl.s1) / 2, (sl.y0 + sl.y1) / 2, baseZ + side * (0.008 + depth / 2)]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w, h, depth]} />
            <meshStandardMaterial color={fw.config.accentColor} roughness={0.62} />
          </mesh>
        );
      })}

      {/* 3D French PU / gypsum molding frames (4 relief bars per frame) */}
      {fw.moldingFrames.map((f, idx) => {
        const w = f.s1 - f.s0;
        const h = f.y1 - f.y0;
        const bar = 0.024;
        const depth = 0.015;
        const z = baseZ + side * (0.006 + depth / 2);
        const cx = (f.s0 + f.s1) / 2;
        const cy = (f.y0 + f.y1) / 2;
        return (
          <group key={`mold-${idx}`}>
            <mesh position={[cx, f.y1 - bar / 2, z]} castShadow>
              <boxGeometry args={[w, bar, depth]} />
              <meshStandardMaterial color="#f6f3ed" roughness={0.55} />
            </mesh>
            <mesh position={[cx, f.y0 + bar / 2, z]} castShadow>
              <boxGeometry args={[w, bar, depth]} />
              <meshStandardMaterial color="#f6f3ed" roughness={0.55} />
            </mesh>
            <mesh position={[f.s0 + bar / 2, cy, z]} castShadow>
              <boxGeometry args={[bar, h, depth]} />
              <meshStandardMaterial color="#f6f3ed" roughness={0.55} />
            </mesh>
            <mesh position={[f.s1 - bar / 2, cy, z]} castShadow>
              <boxGeometry args={[bar, h, depth]} />
              <meshStandardMaterial color="#f6f3ed" roughness={0.55} />
            </mesh>
          </group>
        );
      })}

      {/* Cantilevered floating TV console + optional under-console LED wash */}
      {fw.floatingConsole && (
        <group>
          <mesh
            position={[
              (fw.floatingConsole.s0 + fw.floatingConsole.s1) / 2,
              fw.floatingConsole.elevationM + fw.floatingConsole.heightM / 2,
              baseZ + side * (fw.floatingConsole.depthM / 2 + 0.012),
            ]}
            castShadow
            receiveShadow
          >
            <boxGeometry
              args={[
                fw.floatingConsole.widthM,
                fw.floatingConsole.heightM,
                fw.floatingConsole.depthM,
              ]}
            />
            <meshStandardMaterial color={fw.floatingConsole.color} roughness={0.46} />
          </mesh>
          {fw.config.ledBacklight && (
            <mesh
              position={[
                (fw.floatingConsole.s0 + fw.floatingConsole.s1) / 2,
                fw.floatingConsole.elevationM - 0.006,
                baseZ + side * (fw.floatingConsole.depthM * 0.45),
              ]}
            >
              <boxGeometry args={[fw.floatingConsole.widthM * 0.92, 0.01, 0.014]} />
              <meshStandardMaterial
                color="#fff3d6"
                emissive="#ffd58a"
                emissiveIntensity={1.5}
                toneMapped={false}
              />
            </mesh>
          )}
        </group>
      )}
    </group>
  );
});

export type CeilingWallMeshesProps = {
  ceilingWall?: CeilingWallSettings;
  floorplan: Floorplan;
  wallH?: number;
  /** Optional MEP context so ducted AC rooms automatically render a real 3D AC soffit plenum box. */
  acType?: ElectricSettings["acType"];
  electrical?: ElectricalPlan | null;
  plumbing?: PlumbingPlan | null;
  /** Toggle ceiling geometry (e.g. hide in top-down or low-wall cutaway mode). */
  showCeiling?: boolean;
  /**
   * Render ceilings underside-only (BackSide) for explicit ceiling inspection outside 720° panorama:
   * the overhead camera never sees an opaque lid, while interiors keep cove glow & downlight layout.
   */
  undersideOnly?: boolean;
  /** Toggle feature wall geometry. */
  showFeatureWalls?: boolean;
  /** Demo Mode Step 4: gently pulse recessed LED cove strips to highlight indirect ceiling lighting. */
  covePulse?: boolean;
};

/**
 * Renders configured dropped ceilings, double-eyelid borders, local AC soffit boxes, recessed LED coves,
 * downlights, and feature walls (wood slats, stone split, French molding, floating TV console) inside R3F.
 */
export const CeilingWallMeshes = memo(function CeilingWallMeshes({
  ceilingWall,
  floorplan,
  wallH = WALL_H,
  acType,
  electrical,
  plumbing,
  showCeiling = true,
  undersideOnly = false,
  showFeatureWalls = true,
  covePulse = false,
}: CeilingWallMeshesProps) {
  const effectiveAcType = acType ?? electrical?.settings.acType;
  const plan = useMemo(() => {
    // Even if user hasn't customized ceilingWall yet, ducted AC needs its 3D perimeter soffit box!
    if (!ceilingWall && effectiveAcType !== "ducted") return null;
    return ceilingWallPlan({
      fp: floorplan,
      settings: ceilingWall,
      ceilingH: wallH,
      acType: effectiveAcType,
      elecPlan: electrical,
      plumbPlan: plumbing,
    });
  }, [ceilingWall, floorplan, wallH, effectiveAcType, electrical, plumbing]);

  if (!plan) return null;

  return (
    <group name="ceiling-wall-root">
      {showCeiling &&
        plan.rooms.map((r) => (
          <RoomCeilingMesh key={r.roomId} room={r} slabH={plan.slabHeightM} covePulse={covePulse} undersideOnly={undersideOnly} />
        ))}      {showFeatureWalls &&
        plan.featureWalls.map((fw) => <FeatureWallMeshUnit key={fw.config.id} fw={fw} />)}
    </group>
  );
});

export default CeilingWallMeshes;
