"use client";

// Stage 8: Standalone React Three Fiber 3D component for Parametric Openings,
// Balcony Enclosures, Multi-Level Stacked Floor Slabs & Parametric 3D Staircases.
// Ready to mount cleanly inside Scene3D.tsx during unified Phase II merge with 2 lines:
//   import { OpeningsLevelsMeshes } from "./OpeningsLevelsMeshes";
//   <OpeningsLevelsMeshes openings={props.openings} levels={props.levels} floorplan={fp} household={props.household} />
import { memo, useEffect, useMemo } from "react";
import * as THREE from "three";
import { computeMullionCells } from "@/lib/home/openings/calc";
import type { OpeningConfig, OpeningsSettings } from "@/lib/home/openings/types";
import { computeStairGeometry } from "@/lib/home/levels/stairs";
import type { FloorLevel, LevelsSettings } from "@/lib/home/levels/types";
import { roomInterior, windowFor } from "@/lib/home/geometry";
import type { Floorplan, Household } from "@/lib/home/types";

const GLASS_TINT: Record<OpeningConfig["glass"], { color: string; opacity: number }> = {
  double_clear: { color: "#cfe5f2", opacity: 0.34 },
  double_lowe: { color: "#a8d2dc", opacity: 0.44 },
  triple_lowe: { color: "#90c1cf", opacity: 0.48 },
  laminated_soundproof: { color: "#b6cfd8", opacity: 0.42 },
  fluted_tempered: { color: "#e5eff2", opacity: 0.62 },
};

const OpeningMeshUnit = memo(function OpeningMeshUnit({
  cfg,
  floorplan,
  highlighted,
}: {
  cfg: OpeningConfig;
  floorplan?: Floorplan;
  highlighted?: boolean;
}) {
  const cells = useMemo(() => computeMullionCells(cfg), [cfg]);

  const transform = useMemo(() => {
    const sillM = cfg.sillHeightMm / 1000;
    if (cfg.worldPos) {
      return {
        x: cfg.worldPos.x,
        y: (cfg.worldPos.elevationM ?? 0) + sillM,
        z: cfg.worldPos.z,
        rotY: (-cfg.worldPos.rot * Math.PI) / 180,
      };
    }
    const room = cfg.roomId && floorplan ? floorplan.rooms.find((r) => r.id === cfg.roomId) : undefined;
    if (room && floorplan) {
      const win = windowFor(room, floorplan);
      if (win) {
        return {
          x: (win.a.x + win.b.x) / 2,
          y: sillM,
          z: (win.a.z + win.b.z) / 2,
          rotY: -Math.atan2(win.b.z - win.a.z, win.b.x - win.a.x),
        };
      }
      const c = roomInterior(room.polygon);
      return { x: c.x, y: sillM, z: c.z, rotY: 0 };
    }
    return { x: 0, y: sillM, z: 0, rotY: 0 };
  }, [cfg.worldPos, cfg.roomId, cfg.sillHeightMm, floorplan]);

  const wM = cfg.widthMm / 1000;
  const hM = cfg.heightMm / 1000;
  const frameDepth = cfg.profile === "al_108" ? 0.108 : cfg.profile === "al_80" ? 0.08 : cfg.profile === "al_70" ? 0.07 : 0.036;
  const frameFace = cfg.profile === "slim_16" ? 0.022 : 0.055;
  const glassStyle = GLASS_TINT[cfg.glass];
  const emissive = highlighted ? "#2563EB" : "#000000";
  const emissiveInt = highlighted ? 0.25 : 0;

  return (
    <group
      name={`parametric-opening-${cfg.id}`}
      position={[transform.x, transform.y, transform.z]}
      rotation={[0, transform.rotY, 0]}
    >
      {/* Outer perimeter frame: top, bottom, left, right */}
      <mesh position={[0, hM - frameFace / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, frameFace, frameDepth]} />
        <meshStandardMaterial color={cfg.frameColor} roughness={0.42} metalness={0.58} emissive={emissive} emissiveIntensity={emissiveInt} />
      </mesh>
      <mesh position={[0, frameFace / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[wM, frameFace, frameDepth]} />
        <meshStandardMaterial color={cfg.frameColor} roughness={0.42} metalness={0.58} emissive={emissive} emissiveIntensity={emissiveInt} />
      </mesh>
      <mesh position={[-wM / 2 + frameFace / 2, hM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[frameFace, hM, frameDepth]} />
        <meshStandardMaterial color={cfg.frameColor} roughness={0.42} metalness={0.58} emissive={emissive} emissiveIntensity={emissiveInt} />
      </mesh>
      <mesh position={[wM / 2 - frameFace / 2, hM / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[frameFace, hM, frameDepth]} />
        <meshStandardMaterial color={cfg.frameColor} roughness={0.42} metalness={0.58} emissive={emissive} emissiveIntensity={emissiveInt} />
      </mesh>

      {/* Mullion cells, glass panes, operable sash sub-frames & fluted ribs */}
      {cells.map((cell) => {
        const cw = cell.widthMm / 1000;
        const ch = cell.heightMm / 1000;
        const cx = -wM / 2 + (cell.xMm + cell.widthMm / 2) / 1000;
        // cell.yMm is measured from top in elevation; invert to Y-up
        const cy = hM - (cell.yMm + cell.heightMm / 2) / 1000;
        const isFluted = cfg.glass === "fluted_tempered";
        const ribCount = isFluted ? Math.max(4, Math.min(18, Math.round(cw * 22))) : 0;

        return (
          <group key={`${cell.col}-${cell.row}`} position={[cx, cy, 0]}>
            {/* Mullion separator on right edge of cell */}
            {cell.col < cfg.mullionCols - 1 && (
              <mesh position={[cw / 2, 0, 0]} castShadow>
                <boxGeometry args={[frameFace * 0.72, ch, frameDepth * 0.92]} />
                <meshStandardMaterial color={cfg.frameColor} roughness={0.44} metalness={0.56} />
              </mesh>
            )}
            {/* Operable sash inner frame + subtle offset for sliding/folding depth */}
            {cell.operable && (
              <group position={[0, 0, cfg.kind === "folding_door" ? 0.014 : 0.008]}>
                <mesh position={[0, ch / 2 - 0.02, 0]}>
                  <boxGeometry args={[cw - 0.02, 0.036, frameDepth * 0.6]} />
                  <meshStandardMaterial color={cfg.frameColor} roughness={0.4} metalness={0.62} />
                </mesh>
                <mesh position={[0, -ch / 2 + 0.02, 0]}>
                  <boxGeometry args={[cw - 0.02, 0.036, frameDepth * 0.6]} />
                  <meshStandardMaterial color={cfg.frameColor} roughness={0.4} metalness={0.62} />
                </mesh>
                {/* Handle indicator */}
                <mesh position={[cw / 2 - 0.045, 0, frameDepth * 0.42]}>
                  <boxGeometry args={[0.018, 0.13, 0.028]} />
                  <meshStandardMaterial color="#18191b" roughness={0.28} metalness={0.85} />
                </mesh>
              </group>
            )}
            {/* Glass pane */}
            <mesh position={[0, 0, 0]}>
              <boxGeometry args={[Math.max(0.08, cw - frameFace * 0.8), Math.max(0.08, ch - frameFace * 0.8), 0.016]} />
              <meshStandardMaterial
                color={glassStyle.color}
                roughness={isFluted ? 0.28 : 0.08}
                metalness={0.12}
                transparent
                opacity={glassStyle.opacity}
              />
            </mesh>
            {/* Fluted glass vertical ribs */}
            {isFluted &&
              Array.from({ length: ribCount }).map((_, ri) => {
                const rx = -cw / 2 + 0.05 + ((cw - 0.1) * ri) / Math.max(1, ribCount - 1);
                return (
                  <mesh key={ri} position={[rx, 0, 0.01]}>
                    <boxGeometry args={[0.008, Math.max(0.08, ch - frameFace), 0.008]} />
                    <meshStandardMaterial color="#f2f7f9" roughness={0.22} metalness={0.05} transparent opacity={0.45} />
                  </mesh>
                );
              })}
          </group>
        );
      })}

      {/* Structural corner posts for balcony enclosure / bay window */}
      {cfg.cornerPosts > 0 &&
        Array.from({ length: Math.min(2, cfg.cornerPosts) }).map((_, pi) => (
          <mesh key={`cp-${pi}`} position={[pi === 0 ? -wM / 2 : wM / 2, hM / 2, 0]} castShadow>
            <boxGeometry args={[frameDepth * 1.05, hM + 0.02, frameDepth * 1.05]} />
            <meshStandardMaterial color={cfg.frameColor} roughness={0.38} metalness={0.66} />
          </mesh>
        ))}

      {/* Bay window marble/quartz sill slab */}
      {cfg.kind === "bay_window" && (
        <mesh position={[0, -0.02, (cfg.bayDepthMm ?? 600) / 2000]} castShadow receiveShadow>
          <boxGeometry args={[wM + 0.06, 0.04, (cfg.bayDepthMm ?? 600) / 1000]} />
          <meshStandardMaterial color="#ece8e0" roughness={0.32} metalness={0.04} />
        </mesh>
      )}
    </group>
  );
});

const StackedLevelSlab = memo(function StackedLevelSlab({
  level,
  baseFloorplan,
  isActive,
}: {
  level: FloorLevel;
  baseFloorplan: Floorplan;
  isActive: boolean;
}) {
  const rooms = level.rooms?.length ? level.rooms : baseFloorplan.rooms;
  const slabThick = level.slabThicknessM ?? 0.18;

  const geometries = useMemo(
    () =>
      rooms.map((r) => ({
        id: r.id,
        geo: new THREE.ShapeGeometry(new THREE.Shape(r.polygon.map((p) => new THREE.Vector2(p.x, -p.z)))),
      })),
    [rooms],
  );

  useEffect(() => () => geometries.forEach((g) => g.geo.dispose()), [geometries]);

  // Level 0 slab is already drawn by Scene3D RoomFloor; render elevated/basement slabs cleanly
  if (Math.abs(level.elevationM) < 0.05) return null;

  return (
    <group name={`multi-level-slab-${level.id}`} position={[0, level.elevationM, 0]}>
      {geometries.map(({ id, geo }) => (
        <mesh key={id} geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
          <meshStandardMaterial
            color={isActive ? "#d9cfc0" : "#cfc7ba"}
            roughness={0.78}
            transparent
            opacity={isActive ? 0.85 : 0.42}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      {/* Subtle slab edge underside */}
      {geometries.map(({ id, geo }) => (
        <mesh key={`${id}-under`} geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -slabThick, 0]}>
          <meshStandardMaterial color="#b7afa2" roughness={0.9} transparent opacity={0.35} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
});

const StaircaseMeshUnit = memo(function StaircaseMeshUnit({
  level,
  household,
}: {
  level: FloorLevel;
  household?: Household;
}) {
  const geo = useMemo(
    () =>
      level.stairSpec
        ? computeStairGeometry(level.stairSpec, { household, ceilingHeightM: level.ceilingHeightM })
        : null,
    [level.stairSpec, level.ceilingHeightM, household],
  );
  if (!geo) return null;

  return (
    <group name={`parametric-stair-${geo.spec.id}`} position={[0, level.elevationM, 0]}>
      {geo.boxes.map((box) => {
        const isMetal = box.kind === "stringer" || box.kind === "post" || box.kind === "handrail";
        return (
          <mesh
            key={box.id}
            position={[box.cx, box.cy, box.cz]}
            rotation={[0, box.rotY, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[box.sx, box.sy, box.sz]} />
            <meshStandardMaterial
              color={box.color}
              roughness={isMetal ? 0.36 : 0.62}
              metalness={isMetal ? 0.7 : 0.04}
            />
          </mesh>
        );
      })}
    </group>
  );
});

export type OpeningsLevelsMeshesProps = {
  openings?: OpeningsSettings;
  levels?: LevelsSettings;
  floorplan?: Floorplan;
  household?: Household;
  highlightOpeningId?: string | null;
};

/**
 * Renders all configured parametric openings/balcony enclosures, multi-level stacked slabs,
 * and 3D staircases inside an R3F `<Canvas>`.
 */
export const OpeningsLevelsMeshes = memo(function OpeningsLevelsMeshes({
  openings,
  levels,
  floorplan,
  household,
  highlightOpeningId,
}: OpeningsLevelsMeshesProps) {
  const hasOpenings = Boolean(openings?.items?.length);
  const hasLevels = Boolean(levels?.enabled && levels.levels.length);
  if (!hasOpenings && !hasLevels) return null;

  return (
    <group name="stage8-openings-levels-root">
      {openings?.items?.map((cfg) => (
        <OpeningMeshUnit
          key={cfg.id}
          cfg={cfg}
          floorplan={floorplan}
          highlighted={highlightOpeningId === cfg.id}
        />
      ))}
      {hasLevels &&
        floorplan &&
        levels!.showStacked3D !== false &&
        levels!.levels.map((lvl) => (
          <group key={lvl.id}>
            <StackedLevelSlab
              level={lvl}
              baseFloorplan={floorplan}
              isActive={lvl.levelIndex === levels!.activeLevelIndex}
            />
            <StaircaseMeshUnit level={lvl} household={household} />
          </group>
        ))}
    </group>
  );
});

export default OpeningsLevelsMeshes;
