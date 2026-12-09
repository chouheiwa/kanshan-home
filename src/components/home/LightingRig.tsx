"use client";

// Stage 6: Standalone R3F 3D Lighting & Sun Rig (dynamic solar directional light, mood-adjusted interior Kelvin lights,
// and optional toggleable 3D floor illuminance heatmap mesh). Ready to mount inside Scene3D.tsx during Wave 1 merge.
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { WALL_H } from "@/lib/home/geometry";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import {
  analyzeLighting,
  kelvinToHex,
  type IlluminanceCell,
  type LightingSettings,
} from "@/lib/home/lighting";
import type { CatalogItem, Finishes, Floorplan, Household, Placement } from "@/lib/home/types";

export type LightingRigProps = {
  floorplan: Floorplan;
  lighting?: LightingSettings;
  market: string;
  northDeg?: number;
  household?: Household;
  finishes?: Finishes;
  placements?: Placement[];
  catalog?: Map<string, CatalogItem>;
  electrical?: ElectricalPlan | null;
  wallH?: number;
  panorama?: boolean;
  /** True in 2D top-down plan mode: suppresses oblique directional wall shadows and uses flat overhead illumination. */
  top?: boolean;
};

/** Map normalized Lux ratio (0..1.5) into a perceptual floor heatmap color: indigo (dark) -> emerald (pass) -> amber/red (glare). */
export function heatmapColorFor(normalized: number): THREE.Color {
  const t = Math.max(0, Math.min(1.5, normalized));
  const c = new THREE.Color();
  if (t < 0.35) {
    // Dark corner: deep indigo -> blue
    c.lerpColors(new THREE.Color("#1e3a8a"), new THREE.Color("#2563eb"), t / 0.35);
  } else if (t < 0.85) {
    // Healthy residential range: teal -> emerald green
    c.lerpColors(new THREE.Color("#0d9488"), new THREE.Color("#22c55e"), (t - 0.35) / 0.5);
  } else if (t < 1.15) {
    // Bright: yellow-green -> warm gold
    c.lerpColors(new THREE.Color("#84cc16"), new THREE.Color("#f59e0b"), (t - 0.85) / 0.3);
  } else {
    // Glare risk: amber -> coral red
    c.lerpColors(new THREE.Color("#f59e0b"), new THREE.Color("#ef4444"), Math.min(1, (t - 1.15) / 0.35));
  }
  return c;
}

/** Single-draw-call InstancedMesh rendering the 3D floor illuminance heatmap overlay at y = 0.014m. */
function IlluminanceHeatmapMesh({ cells, cellSizeM }: { cells: IlluminanceCell[]; cellSizeM: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.PlaneGeometry(cellSizeM * 0.96, cellSizeM * 0.96), [cellSizeM]);
  useEffect(() => () => geo.dispose(), [geo]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      dummy.position.set(cell.x, 0.014, cell.z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, heatmapColorFor(cell.normalized));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [cells]);

  if (!cells.length) return null;
  return (
    <instancedMesh ref={ref} args={[geo, undefined, cells.length]} frustumCulled={false}>
      <meshBasicMaterial transparent opacity={0.44} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

export type DirectionalLightingConfig = {
  target: [number, number, number];
  position: [number, number, number];
  intensity: number;
  castShadow: boolean;
  hemiIntensity: number;
};

/** Pure deterministic directional & hemisphere lighting solver for 3D vs 2D top-down plan mode. */
export function resolveDirectionalLightingConfig(input: {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  sunVector3D: [number, number, number];
  altitudeDeg: number;
  isDaylight: boolean;
  sunIntensityScale: number;
  ambientMultiplier: number;
  isNightMode: boolean;
  panorama: boolean;
  top: boolean;
}): DirectionalLightingConfig {
  const cx = (input.bounds.minX + input.bounds.maxX) / 2;
  const cz = (input.bounds.minZ + input.bounds.maxZ) / 2;
  const span = Math.max(8, input.bounds.maxX - input.bounds.minX, input.bounds.maxZ - input.bounds.minZ);
  const sunDist = Math.max(14, span * 1.5);
  const [sx, sy, sz] = input.sunVector3D;

  const position: [number, number, number] = input.top
    ? [cx, Math.max(18, span * 2), cz]
    : [cx + sx * sunDist, Math.max(2.5, sy * sunDist), cz + sz * sunDist];

  const altFactor = input.isDaylight
    ? Math.max(0.18, Math.sin((Math.max(4, input.altitudeDeg) * Math.PI) / 180))
    : 0.06;

  const intensity = input.top
    ? input.isNightMode
      ? 0.45
      : 1.35
    : input.isNightMode
      ? 0.08
      : Math.round(3.8 * altFactor * input.sunIntensityScale * 100) / 100;

  const castShadow = !input.top && intensity > 0.2;

  const hemiIntensity = input.top
    ? input.isNightMode
      ? 0.45
      : 0.95
    : input.isNightMode
      ? input.panorama
        ? 0.22
        : 0.1
      : input.panorama
        ? Math.max(0.45, 0.95 * input.ambientMultiplier)
        : Math.max(0.16, 0.34 * input.ambientMultiplier);

  return {
    target: [cx, 0, cz],
    position,
    intensity,
    castShadow,
    hemiIntensity,
  };
}

export function LightingRig(props: LightingRigProps) {
  const {
    floorplan: fp,
    lighting,
    market,
    northDeg,
    household,
    finishes,
    placements,
    catalog,
    electrical,
    wallH = WALL_H,
    panorama = false,
    top = false,
  } = props;

  const invalidate = useThree((s) => s.invalidate);
  const sunTarget = useMemo(() => new THREE.Object3D(), []);

  const analysis = useMemo(
    () =>
      analyzeLighting({
        fp,
        market,
        settings: lighting,
        northDeg,
        household,
        finishes,
        placements,
        lookup: catalog ? (id) => catalog.get(id) : undefined,
        elecPlan: electrical,
        ceilingH: wallH,
      }),
    [fp, market, lighting, northDeg, household, finishes, placements, catalog, electrical, wallH],
  );

  useEffect(() => {
    invalidate();
  }, [analysis, invalidate]);

  const cx = (fp.bounds.minX + fp.bounds.maxX) / 2;
  const cz = (fp.bounds.minZ + fp.bounds.maxZ) / 2;
  const span = Math.max(8, fp.bounds.maxX - fp.bounds.minX, fp.bounds.maxZ - fp.bounds.minZ);
  const shadowHalf = Math.max(9, span * 0.72);

  useLayoutEffect(() => {
    sunTarget.position.set(cx, 0, cz);
    sunTarget.updateMatrixWorld();
    invalidate();
  }, [sunTarget, cx, cz, invalidate]);

  const { sun } = analysis.sunStudy;
  const { preset } = analysis;
  const isNightMode = analysis.settings.nightMode === true;

  const dirCfg = resolveDirectionalLightingConfig({
    bounds: fp.bounds,
    sunVector3D: sun.sunVector3D,
    altitudeDeg: sun.altitudeDeg,
    isDaylight: sun.isDaylight,
    sunIntensityScale: preset.sunIntensityScale,
    ambientMultiplier: preset.ambientMultiplier,
    isNightMode,
    panorama,
    top,
  });
  const sunPos = dirCfg.position;
  const sunIntensity = dirCfg.intensity;
  const castDirectionalShadow = dirCfg.castShadow;
  const hemiIntensity = dirCfg.hemiIntensity;

  // Interior ceiling lights capped to top 10 brightest fixtures to keep WebGL shader uniforms lightweight
  const interiorLights = useMemo(() => {
    const all = analysis.rooms.flatMap((room) =>
      room.fixtures.map((f) => ({
        id: f.id,
        pos: [f.x, Math.min(wallH - 0.14, f.h - 0.12), f.z] as [number, number, number],
        color: kelvinToHex(f.kelvin),
        intensity: isNightMode
          ? Math.max(1.6, Math.min(10.5, (f.lumens / 260) * (panorama ? 1.35 : 0.92)))
          : Math.max(1.2, Math.min(22, (f.lumens / 220) * (panorama ? 1.35 : 0.75))),
        distance: Math.max(4.8, Math.sqrt(room.areaM2) * 1.65),
      })),
    );
    return all.sort((a, b) => b.intensity - a.intensity).slice(0, 10);
  }, [analysis.rooms, wallH, panorama, isNightMode]);

  return (
    <group name="stage6-lighting-rig">
      <primitive object={sunTarget} position={[cx, 0, cz]} />
      <hemisphereLight
        args={[
          top
            ? isNightMode
              ? "#3b4d70"
              : "#f8fafc"
            : isNightMode
              ? "#26334d"
              : sun.isDaylight
                ? sun.skyColorHex
                : preset.skyTintHex,
          top ? "#e2e8f0" : isNightMode ? "#3b2f24" : "#b9ad99",
          hemiIntensity,
        ]}
      />
      <directionalLight
        position={sunPos}
        target={sunTarget}
        intensity={sunIntensity}
        color={top ? "#ffffff" : isNightMode ? "#4b628c" : sun.isDaylight ? sun.sunColorHex : preset.skyTintHex}
        castShadow={castDirectionalShadow}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-camera-left={-shadowHalf}
        shadow-camera-right={shadowHalf}
        shadow-camera-top={shadowHalf}
        shadow-camera-bottom={-shadowHalf}
      />
      {interiorLights.map((l) => (
        <pointLight
          key={l.id}
          position={l.pos}
          color={l.color}
          intensity={l.intensity}
          distance={l.distance}
          decay={2}
        />
      ))}
      {analysis.settings.showHeatmap && !panorama && (
        <IlluminanceHeatmapMesh cells={analysis.grid} cellSizeM={analysis.cellSizeM} />
      )}
    </group>
  );
}
