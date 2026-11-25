"use client";

// Stage 11: Standalone React Three Fiber 3D component for Non-Standard Renovation:
// - Red translucent demolished walls (with amber/red Safety Lock bar for load-bearing walls)
// - Blue new partition / brick / glass walls
// - 3D structural columns, kitchen flues, acoustic pipe shafts, extruded arched doorways & glowing wall niches
// - Floor border inlays (波打线/双层铜条/玄关拼花/六角砖拼接) & ceiling magnetic tracks (无主灯磁吸轨道 + 弧形边吊)
//
// Ready for 2-line mount inside Scene3D.tsx during unified Phase III merge:
//   import { RenovationMeshes } from "./RenovationMeshes";
//   <RenovationMeshes renovation={props.renovation} floorplan={fp} ceilingH={wallH} />
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import { computeArchGeometry } from "@/lib/home/renovation/structural";
import type {
  FloorBorderSpec,
  MagneticTrackSpec,
  RenovationSettings,
  StructuralElement,
  WallModification,
} from "@/lib/home/renovation/types";
import { roomInterior } from "@/lib/home/geometry";
import type { Floorplan, Pt } from "@/lib/home/types";

const WallModMesh = memo(function WallModMesh({ wall }: { wall: WallModification }) {
  const dx = wall.p2.x - wall.p1.x;
  const dz = wall.p2.z - wall.p1.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) return null;

  const cx = (wall.p1.x + wall.p2.x) / 2;
  const cz = (wall.p1.z + wall.p2.z) / 2;
  const rotY = -Math.atan2(dz, dx);
  const thickM = Math.max(0.05, wall.thicknessMm / 1000);
  const hM = Math.max(0.6, wall.heightM);
  const isDemolish = wall.kind === "demolish";
  const isGlass = !isDemolish && wall.material === "glass_partition";

  return (
    <group
      name={`reno-wall-${wall.id}`}
      position={[cx, 0, cz]}
      rotation={[0, rotY, 0]}
    >
      <mesh position={[0, hM / 2, 0]} castShadow={!isDemolish && !isGlass} receiveShadow>
        <boxGeometry args={[len, hM, thickM]} />
        {isDemolish ? (
          <meshStandardMaterial
            color={wall.isLoadBearing ? "#DC2626" : "#EF4444"}
            roughness={0.55}
            transparent
            opacity={wall.isLoadBearing ? 0.48 : 0.32}
            depthWrite={false}
          />
        ) : isGlass ? (
          <meshStandardMaterial
            color="#60A5FA"
            roughness={0.12}
            metalness={0.1}
            transparent
            opacity={0.38}
          />
        ) : (
          <meshStandardMaterial
            color={wall.material === "brick" ? "#2563EB" : "#3B82F6"}
            roughness={0.52}
            metalness={0.04}
            transparent
            opacity={0.84}
          />
        )}
      </mesh>

      {/* Top cap line for crisp red/blue architectural contrast */}
      <mesh position={[0, hM + 0.015, 0]}>
        <boxGeometry args={[len + 0.02, 0.03, thickM + 0.02]} />
        <meshStandardMaterial
          color={isDemolish ? "#B91C1C" : "#1D4ED8"}
          roughness={0.35}
          emissive={isDemolish ? "#EF4444" : "#2563EB"}
          emissiveIntensity={0.25}
        />
      </mesh>

      {/* Safety Lock hazard bar for load-bearing wall flagged for demolition */}
      {isDemolish && wall.isLoadBearing && (
        <mesh position={[0, hM * 0.5, 0]}>
          <boxGeometry args={[len + 0.04, 0.14, thickM + 0.04]} />
          <meshStandardMaterial
            color="#F59E0B"
            roughness={0.35}
            emissive="#F59E0B"
            emissiveIntensity={0.45}
          />
        </mesh>
      )}

      {/* Slim black metal perimeter mullions for glass partition */}
      {isGlass && (
        <>
          <mesh position={[-len / 2 + 0.02, hM / 2, 0]}>
            <boxGeometry args={[0.04, hM, thickM + 0.01]} />
            <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.75} />
          </mesh>
          <mesh position={[len / 2 - 0.02, hM / 2, 0]}>
            <boxGeometry args={[0.04, hM, thickM + 0.01]} />
            <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.75} />
          </mesh>
          <mesh position={[0, hM / 2, 0]}>
            <boxGeometry args={[0.025, hM, thickM + 0.01]} />
            <meshStandardMaterial color="#0F172A" roughness={0.35} metalness={0.75} />
          </mesh>
        </>
      )}
    </group>
  );
});

const ArchDoorwayMesh = memo(function ArchDoorwayMesh({ el, ceilingH }: { el: StructuralElement; ceilingH: number }) {
  const arch = useMemo(() => computeArchGeometry(el), [el]);
  const wM = Math.max(0.5, el.widthMm / 1000);
  const dM = Math.max(0.12, el.depthMm / 1000);
  const hM = Math.max(1.8, el.heightMm / 1000);
  const totalH = Math.max(ceilingH, hM + 0.28);
  const springM = Math.min(hM - 0.15, arch.springHeightMm / 1000);
  const jambW = 0.16;

  // Extruded arched spandrel header above spring line
  const archHeaderGeo = useMemo(() => {
    const halfOuter = wM / 2 + jambW;
    const halfClear = wM / 2;
    const topY = totalH - springM;
    const shape = new THREE.Shape();
    shape.moveTo(-halfOuter, 0);
    shape.lineTo(-halfClear, 0);
    // Semicircular/elliptical arch cutout curve from -halfClear to +halfClear
    const rise = Math.max(0.12, hM - springM);
    const segs = 20;
    for (let i = 1; i <= segs; i++) {
      const a = Math.PI - (Math.PI * i) / segs;
      shape.lineTo(Math.cos(a) * halfClear, Math.sin(a) * rise);
    }
    shape.lineTo(halfOuter, 0);
    shape.lineTo(halfOuter, topY);
    shape.lineTo(-halfOuter, topY);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: dM, bevelEnabled: false });
    geo.translate(0, 0, -dM / 2);
    return geo;
  }, [wM, dM, hM, springM, totalH]);

  useEffect(() => () => archHeaderGeo.dispose(), [archHeaderGeo]);

  return (
    <group
      name={`reno-arch-${el.id}`}
      position={[el.x, 0, el.z]}
      rotation={[0, ((el.rotDeg ?? 0) * Math.PI) / 180, 0]}
    >
      {/* Left & Right straight jamb piers */}
      <mesh position={[-wM / 2 - jambW / 2, springM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[jambW, springM, dM]} />
        <meshStandardMaterial color="#F1F5F9" roughness={0.68} />
      </mesh>
      <mesh position={[wM / 2 + jambW / 2, springM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[jambW, springM, dM]} />
        <meshStandardMaterial color="#F1F5F9" roughness={0.68} />
      </mesh>
      {/* Extruded curved arch header */}
      <mesh geometry={archHeaderGeo} position={[0, springM, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#F1F5F9" roughness={0.66} />
      </mesh>
    </group>
  );
});

const StructuralMesh = memo(function StructuralMesh({ el, ceilingH }: { el: StructuralElement; ceilingH: number }) {
  if (el.kind === "arch_doorway") {
    return <ArchDoorwayMesh el={el} ceilingH={ceilingH} />;
  }

  const wM = Math.max(0.12, el.widthMm / 1000);
  const dM = Math.max(0.1, el.depthMm / 1000);
  const hM = Math.max(0.25, el.heightMm / 1000);
  const rotY = ((el.rotDeg ?? 0) * Math.PI) / 180;

  if (el.kind === "wall_niche") {
    const sillM = (el.sillHeightMm ?? 1000) / 1000;
    const frameT = 0.03;
    const shelves = Math.max(0, Math.min(5, el.shelfCount ?? 2));
    return (
      <group name={`reno-niche-${el.id}`} position={[el.x, sillM, el.z]} rotation={[0, rotY, 0]}>
        {/* Outer architectural surround */}
        <mesh position={[0, hM / 2, -dM / 2]} receiveShadow>
          <boxGeometry args={[wM + frameT * 2, hM + frameT * 2, 0.025]} />
          <meshStandardMaterial color="#334155" roughness={0.75} />
        </mesh>
        {/* Top, Bottom, Left, Right frame cheeks */}
        <mesh position={[0, hM + frameT / 2, 0]} castShadow>
          <boxGeometry args={[wM + frameT * 2, frameT, dM]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
        </mesh>
        <mesh position={[0, -frameT / 2, 0]} castShadow>
          <boxGeometry args={[wM + frameT * 2, frameT, dM]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
        </mesh>
        <mesh position={[-wM / 2 - frameT / 2, hM / 2, 0]} castShadow>
          <boxGeometry args={[frameT, hM, dM]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
        </mesh>
        <mesh position={[wM / 2 + frameT / 2, hM / 2, 0]} castShadow>
          <boxGeometry args={[frameT, hM, dM]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.55} />
        </mesh>
        {/* Niche shelves */}
        {Array.from({ length: shelves }).map((_, i) => (
          <mesh key={i} position={[0, (hM * (i + 1)) / (shelves + 1), 0]}>
            <boxGeometry args={[wM, 0.022, dM * 0.92]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.4} />
          </mesh>
        ))}
        {/* Glowing warm LED backlight strip */}
        {el.ledBacklight && (
          <mesh position={[0, hM - 0.025, -dM * 0.35]}>
            <boxGeometry args={[wM - 0.03, 0.018, 0.018]} />
            <meshStandardMaterial color="#FEF08A" emissive="#FDE047" emissiveIntensity={1.8} roughness={0.2} />
          </mesh>
        )}
      </group>
    );
  }

  // column | flue | pipe_shaft
  const color = el.kind === "column" ? "#94A3B8" : el.kind === "flue" ? "#CBD5E1" : "#64748B";
  return (
    <group name={`reno-struct-${el.id}`} position={[el.x, 0, el.z]} rotation={[0, rotY, 0]}>
      <mesh position={[0, hM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, hM, dM]} />
        <meshStandardMaterial color={color} roughness={0.72} metalness={0.05} />
      </mesh>
      {el.kind === "pipe_shaft" && el.soundproofWrap !== false && (
        <mesh position={[0, hM * 0.45, 0]}>
          <boxGeometry args={[wM + 0.016, hM * 0.72, dM + 0.016]} />
          <meshStandardMaterial color="#3B82F6" roughness={0.8} transparent opacity={0.24} />
        </mesh>
      )}
      {el.kind === "flue" && (
        <mesh position={[0, hM - 0.28, dM / 2 + 0.008]}>
          <boxGeometry args={[Math.min(0.22, wM * 0.55), 0.22, 0.016]} />
          <meshStandardMaterial color="#1E293B" roughness={0.35} metalness={0.7} />
        </mesh>
      )}
    </group>
  );
});

const FloorBorderMesh = memo(function FloorBorderMesh({
  border,
  floorplan,
}: {
  border: FloorBorderSpec;
  floorplan?: Floorplan;
}) {
  const room = floorplan?.rooms.find((r) => r.id === border.roomId);
  if (!room || room.polygon.length < 3) return null;

  const center = roomInterior(room.polygon);
  const wM = Math.max(0.06, border.widthMm / 1000);

  if (border.style === "entryway_medallion") {
    const rM = Math.max(0.32, Math.min(1.1, wM * 0.55));
    return (
      <group name={`reno-border-${border.id}`} position={[center.x, 0.009, center.z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[rM, 8]} />
          <meshStandardMaterial color={border.color} roughness={0.35} metalness={0.12} />
        </mesh>
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[rM * 0.68, rM * 0.76, 8]} />
          <meshStandardMaterial color={border.accentColor ?? "#D4AF37"} roughness={0.28} metalness={0.75} />
        </mesh>
      </group>
    );
  }

  if (border.style === "hex_wood_transition") {
    const xs = room.polygon.map((p) => p.x);
    const span = Math.max(1.2, Math.min(3.8, (Math.max(...xs) - Math.min(...xs)) * 0.65));
    return (
      <group name={`reno-border-${border.id}`} position={[center.x, 0.009, center.z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[span, Math.max(0.32, Math.min(0.6, wM * 2.5))]} />
          <meshStandardMaterial color={border.color} roughness={0.42} />
        </mesh>
      </group>
    );
  }

  // border_line / double_border: inset perimeter strip segments along room polygon edges
  const insetM = Math.max(0.12, (border.insetMm ?? 300) / 1000);
  const insetPts: Pt[] = room.polygon.map((p) => {
    const dx = center.x - p.x;
    const dz = center.z - p.z;
    const dist = Math.hypot(dx, dz) || 1;
    const step = Math.min(insetM, dist * 0.35);
    return { x: p.x + (dx / dist) * step, z: p.z + (dz / dist) * step };
  });

  return (
    <group name={`reno-border-${border.id}`}>
      {insetPts.map((a, i) => {
        const b = insetPts[(i + 1) % insetPts.length];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        if (segLen < 0.15) return null;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        const rotY = -Math.atan2(b.z - a.z, b.x - a.x);
        return (
          <group key={i} position={[mx, 0.008, mz]} rotation={[0, rotY, 0]}>
            <mesh>
              <boxGeometry args={[segLen + wM, 0.005, wM]} />
              <meshStandardMaterial color={border.color} roughness={0.38} metalness={0.08} />
            </mesh>
            {border.style === "double_border" && (
              <mesh position={[0, 0.002, wM * 0.72]}>
                <boxGeometry args={[segLen, 0.004, 0.018]} />
                <meshStandardMaterial color={border.accentColor ?? "#C9A227"} roughness={0.28} metalness={0.8} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
});

const MagneticTrackMesh = memo(function MagneticTrackMesh({
  track,
  ceilingH,
}: {
  track: MagneticTrackSpec;
  ceilingH: number;
}) {
  if (track.path.length < 2) return null;
  const railY = ceilingH - (track.flushMount ? 0.016 : 0.036);
  const railW = track.flushMount ? 0.035 : 0.042;
  const railH = track.flushMount ? 0.025 : 0.045;

  // Distribute fixtures evenly along the total polyline length
  const segs: { a: Pt; b: Pt; len: number; accStart: number }[] = [];
  let totalLen = 0;
  for (let i = 0; i < track.path.length - 1; i++) {
    const a = track.path[i];
    const b = track.path[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 0.05) {
      segs.push({ a, b, len, accStart: totalLen });
      totalLen += len;
    }
  }
  if (!segs.length) return null;

  const fixtures: { x: number; z: number; rotY: number }[] = [];
  const fCount = Math.max(1, Math.min(20, track.fixtureCount));
  for (let fi = 0; fi < fCount; fi++) {
    const d = (totalLen * (fi + 0.5)) / fCount;
    const seg = segs.find((s) => d <= s.accStart + s.len) ?? segs[segs.length - 1];
    const t = Math.max(0, Math.min(1, (d - seg.accStart) / seg.len));
    fixtures.push({
      x: seg.a.x + (seg.b.x - seg.a.x) * t,
      z: seg.a.z + (seg.b.z - seg.a.z) * t,
      rotY: -Math.atan2(seg.b.z - seg.a.z, seg.b.x - seg.a.x),
    });
  }

  return (
    <group name={`reno-track-${track.id}`}>
      {segs.map((s, i) => {
        const mx = (s.a.x + s.b.x) / 2;
        const mz = (s.a.z + s.b.z) / 2;
        const rotY = -Math.atan2(s.b.z - s.a.z, s.b.x - s.a.x);
        return (
          <group key={i} position={[mx, railY, mz]} rotation={[0, rotY, 0]}>
            <mesh>
              <boxGeometry args={[s.len + 0.02, railH, railW]} />
              <meshStandardMaterial color="#0F172A" roughness={0.32} metalness={0.82} />
            </mesh>
            {track.curvedSoffit && (
              <mesh position={[0, -0.045, 0.09]}>
                <boxGeometry args={[s.len + 0.06, 0.09, 0.14]} />
                <meshStandardMaterial color="#F8FAFC" roughness={0.75} />
              </mesh>
            )}
          </group>
        );
      })}
      {fixtures.map((f, i) => (
        <group key={`fx-${i}`} position={[f.x, railY - railH * 0.55, f.z]} rotation={[0, f.rotY, 0]}>
          <mesh>
            <boxGeometry args={[0.18, 0.024, railW * 0.85]} />
            <meshStandardMaterial color="#1E293B" roughness={0.3} metalness={0.78} />
          </mesh>
          <mesh position={[0, -0.013, 0]}>
            <boxGeometry args={[0.15, 0.006, railW * 0.65]} />
            <meshStandardMaterial color="#FFFBEB" emissive="#FDE68A" emissiveIntensity={1.6} roughness={0.2} />
          </mesh>
        </group>
      ))}
    </group>
  );
});

export type RenovationMeshesProps = {
  renovation?: RenovationSettings;
  floorplan?: Floorplan;
  ceilingH?: number;
};

/**
 * Renders Stage 11 demolition/reconstruction walls (Red/Blue), structural elements,
 * floor border inlays, and recessed ceiling magnetic tracks inside an R3F `<Canvas>`.
 */
export const RenovationMeshes = memo(function RenovationMeshes({
  renovation,
  floorplan,
  ceilingH = 2.6,
}: RenovationMeshesProps) {
  if (!renovation) return null;
  const hasAny =
    renovation.walls.length > 0 ||
    renovation.structural.length > 0 ||
    renovation.floorBorders.length > 0 ||
    renovation.magneticTracks.length > 0;
  if (!hasAny) return null;

  return (
    <group name="stage11-renovation-root">
      {renovation.walls.map((w) => (
        <WallModMesh key={w.id} wall={w} />
      ))}
      {renovation.structural.map((el) => (
        <StructuralMesh key={el.id} el={el} ceilingH={ceilingH} />
      ))}
      {renovation.floorBorders.map((b) => (
        <FloorBorderMesh key={b.id} border={b} floorplan={floorplan} />
      ))}
      {renovation.magneticTracks.map((t) => (
        <MagneticTrackMesh key={t.id} track={t} ceilingH={ceilingH} />
      ))}
    </group>
  );
});

export default RenovationMeshes;
