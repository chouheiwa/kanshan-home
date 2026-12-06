"use client";

// Item #169: 3D Free Ceiling Lighting Fixtures + Procedural IES "Little Hill" Wall-Wash Scallops
// + Soft Floor Light Pools + Interactive Click-to-Select & Click-to-Place Overlay.
import { memo, useMemo } from "react";
import * as THREE from "three";
import { WALL_H } from "@/lib/home/geometry";
import { pointInPolygon } from "@/lib/home/layout";
import {
  computeWallWashProjections,
  kelvinToHex,
  type CustomLightFixture,
  type WallWashProjection,
} from "@/lib/home/lighting";
import type { Floorplan, Pt } from "@/lib/home/types";

export type LightingOverlay3DProps = {
  floorplan: Floorplan;
  lights: CustomLightFixture[];
  nightMode: boolean;
  wallH?: number;
  selectedLightId?: string | null;
  onSelectLight?: (id: string | null) => void;
  freePlaceActive?: boolean;
  onPlaceAt?: (roomId: string, pt: Pt) => void;
};

// Module-level shared procedural CanvasTexture caches (zero per-frame allocation, 60fps with 20+ lights)
const iesScallopCache = new Map<number, THREE.CanvasTexture>();
let sconceWashTex: THREE.CanvasTexture | null = null;
let floorPoolTex: THREE.CanvasTexture | null = null;

/**
 * Procedural optical IES "Little Hill" (小山丘) parabolic wall-wash scallop texture.
 * Top of UV (v=0) sits just beneath the ceiling; creates an authentic parabolic cutoff crest
 * with a bright upper-arch core and smooth vertical/lateral falloff driven by beamAngleDeg.
 */
function getIesScallopTexture(beamAngleDeg: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const key = beamAngleDeg <= 18 ? 15 : beamAngleDeg <= 28 ? 24 : beamAngleDeg <= 46 ? 36 : 60;
  const cached = iesScallopCache.get(key);
  if (cached) return cached;

  const W = 128;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(W, H);
  const data = img.data;

  // Parabolic arch sharpness & lateral beam tightness controlled by optical beam angle
  const archCurvature = key === 15 ? 1.55 : key === 24 ? 1.05 : key === 36 ? 0.72 : 0.48;
  const lateralPower = key === 15 ? 3.2 : key === 24 ? 2.15 : key === 36 ? 1.45 : 1.05;
  const verticalDecay = key === 15 ? 2.15 : key === 24 ? 2.35 : key === 36 ? 2.6 : 2.9;

  for (let py = 0; py < H; py++) {
    const v = py / (H - 1); // 0 = top (near ceiling), 1 = bottom (near floor)
    for (let px = 0; px < W; px++) {
      const u = (px / (W - 1)) * 2 - 1; // -1 .. +1
      const au = Math.abs(u);

      // Parabolic cutoff silhouette ("小山丘" arch)
      const crestY = 0.05 + archCurvature * u * u;
      let val = 0;
      if (v > crestY - 0.045) {
        // Soft optical penumbra across the parabolic arch edge
        const edge = Math.max(0, Math.min(1, (v - (crestY - 0.045)) / 0.11));
        const smoothEdge = edge * edge * (3 - 2 * edge);
        const depth = Math.max(0, v - crestY);
        // Bright hotspot right below crest + graceful long tail down the wall
        const core = Math.exp(-depth * verticalDecay * 1.4) * 0.72 + Math.exp(-depth * verticalDecay * 0.55) * 0.36;
        // Lateral cosine lobe + smooth zero at texture horizontal borders
        const edgeFadeX = Math.max(0, Math.cos(Math.min(1, au) * Math.PI * 0.5));
        const lobe = Math.pow(edgeFadeX, lateralPower);
        // Smooth fade to zero at bottom border
        const bottomFade = v > 0.78 ? Math.max(0, 1 - (v - 0.78) / 0.22) : 1;
        val = Math.min(1, smoothEdge * core * lobe * bottomFade * 1.18);
      }

      const idx = (py * W + px) * 4;
      // Rich warm optical IES scallop core with crisp parabolic contrast
      const hotCore = Math.pow(val, 1.8) * 58;
      data[idx] = Math.min(255, Math.round(244 + hotCore));
      data[idx + 1] = Math.min(255, Math.round(226 + hotCore * 0.85));
      data[idx + 2] = Math.min(255, Math.round(196 + hotCore * 0.65));
      data[idx + 3] = Math.min(255, Math.round(Math.min(1, val * 1.25) * 255));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  iesScallopCache.set(key, tex);
  return tex;
}

/** Procedural hourglass up-and-down wall-wash texture for bedside/corridor wall sconces. */
function getWallSconceTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (sconceWashTex) return sconceWashTex;

  const W = 128;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(W, H);
  const data = img.data;
  for (let py = 0; py < H; py++) {
    const v = (py / (H - 1)) * 2 - 1; // -1..+1 (0 = sconce body)
    const av = Math.abs(v);
    for (let px = 0; px < W; px++) {
      const u = (px / (W - 1)) * 2 - 1;
      const au = Math.abs(u);
      // Dual conical wash widening as distance from fixture center increases
      const coneHalfW = 0.16 + av * 0.72;
      const horiz = au < coneHalfW ? Math.cos((au / coneHalfW) * Math.PI * 0.5) : 0;
      const vert = av < 0.06 ? av / 0.06 : Math.exp(-(av - 0.06) * 2.4);
      const borderFade = (1 - Math.pow(av, 4)) * (1 - Math.pow(au, 4));
      const val = Math.max(0, Math.min(1, Math.pow(horiz, 1.8) * vert * borderFade * 1.15));
      const idx = (py * W + px) * 4;
      data[idx] = 255;
      data[idx + 1] = 244;
      data[idx + 2] = 228;
      data[idx + 3] = Math.min(255, Math.round(val * 235));
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  sconceWashTex = tex;
  return tex;
}

/** Soft radial Gaussian floor light pool texture. */
function getFloorPoolTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (floorPoolTex) return floorPoolTex;

  const S = 128;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  grad.addColorStop(0, "rgba(255, 250, 240, 0.78)");
  grad.addColorStop(0.35, "rgba(255, 244, 226, 0.42)");
  grad.addColorStop(0.7, "rgba(255, 238, 214, 0.12)");
  grad.addColorStop(1, "rgba(255, 238, 214, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  floorPoolTex = tex;
  return tex;
}

/** Single IES wall-wash scallop plane projected onto the room wall. */
const WallWashScallopMesh = memo(function WallWashScallopMesh({
  proj,
  nightMode,
}: {
  proj: WallWashProjection;
  nightMode: boolean;
}) {
  const tex = useMemo(
    () => (proj.kind === "wall_sconce" ? getWallSconceTexture() : getIesScallopTexture(proj.beamAngleDeg)),
    [proj.kind, proj.beamAngleDeg],
  );
  const tint = useMemo(() => kelvinToHex(proj.kelvin), [proj.kelvin]);
  if (!tex) return null;

  const opacity = nightMode ? Math.min(1.0, 0.96 * proj.intensity) : 0.18 * proj.intensity;

  return (
    <group position={proj.pos} rotation={[0, proj.rotY, 0]}>
      {/* Primary crisp IES parabolic "little hill" wall-wash scallop */}
      <mesh name={`ies-wallwash-${proj.lightId}`} raycast={() => null}>
        <planeGeometry args={[proj.widthM, proj.heightM]} />
        <meshBasicMaterial
          map={tex}
          color={tint}
          transparent
          opacity={opacity}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      {/* Secondary subtle warm bloom pass in Night mode so scallops read vividly even on light plaster walls */}
      {nightMode && (
        <mesh position={[0, 0.04, 0.004]} raycast={() => null}>
          <planeGeometry args={[proj.widthM * 1.12, proj.heightM * 0.96]} />
          <meshBasicMaterial
            map={tex}
            color={tint}
            transparent
            opacity={Math.min(0.62, opacity * 0.58)}
            blending={THREE.NormalBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
});

/** Single 3D ceiling/wall light fixture model + floor light pool. */
const CustomLightFixtureMesh = memo(function CustomLightFixtureMesh({
  light,
  wallH,
  nightMode,
  selected,
  onSelect,
}: {
  light: CustomLightFixture;
  wallH: number;
  nightMode: boolean;
  selected: boolean;
  onSelect?: (id: string) => void;
}) {
  const poolTex = useMemo(() => getFloorPoolTexture(), []);
  const hex = useMemo(() => kelvinToHex(light.kelvin), [light.kelvin]);
  const isOn = light.enabled !== false;
  const emissiveStrength = !isOn ? 0 : nightMode ? 2.4 : 0.55;
  const rotY = ((light.rotDeg ?? 0) * Math.PI) / 180;
  const ceilY = wallH - 0.045;

  const handleClick = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    onSelect?.(light.id);
  };

  // Floor light pool radius scaled by fixture type and beam angle
  const poolRadius =
    light.kind === "linear"
      ? Math.max(1.5, (light.lengthM ?? 1.6) * 1.1)
      : light.kind === "pendant"
      ? 1.55
      : light.kind === "downlight"
      ? 1.45
      : light.kind === "yuba"
      ? 1.35
      : 0.95 + (light.beamAngleDeg / 60) * 0.55;

  return (
    <group name={`custom-light-${light.id}`}>
      {/* Ceiling / wall fixture geometry */}
      <group
        position={[light.x, light.kind === "wall_sconce" ? 1.62 : ceilY, light.z]}
        rotation={[0, rotY, 0]}
        onClick={handleClick}
      >
        {light.kind === "downlight" && (
          <>
            {/* Matte white trim flange */}
            <mesh>
              <cylinderGeometry args={[0.056, 0.056, 0.016, 20]} />
              <meshStandardMaterial color="#f5f5f4" roughness={0.42} />
            </mesh>
            {/* Deep anti-glare dark baffle */}
            <mesh position={[0, -0.008, 0]}>
              <cylinderGeometry args={[0.04, 0.042, 0.014, 18]} />
              <meshStandardMaterial color="#1f242c" roughness={0.65} />
            </mesh>
            {/* Glowing LED lens */}
            <mesh position={[0, -0.014, 0]}>
              <cylinderGeometry args={[0.032, 0.032, 0.006, 18]} />
              <meshStandardMaterial
                color={isOn ? hex : "#9ca3af"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength}
                roughness={0.2}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {light.kind === "spotlight" && (
          <>
            {/* Sleek dark anodized anti-glare bezel */}
            <mesh>
              <cylinderGeometry args={[0.048, 0.048, 0.022, 20]} />
              <meshStandardMaterial color="#272a30" metalness={0.65} roughness={0.32} />
            </mesh>
            {/* Gimbal cup */}
            <mesh position={[0, -0.012, 0]}>
              <cylinderGeometry args={[0.034, 0.038, 0.016, 18]} />
              <meshStandardMaterial color="#181a1f" metalness={0.5} roughness={0.4} />
            </mesh>
            {/* High-intensity IES optical emitter */}
            <mesh position={[0, -0.019, 0]}>
              <cylinderGeometry args={[0.026, 0.026, 0.006, 16]} />
              <meshStandardMaterial
                color={isOn ? hex : "#9ca3af"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 1.15}
                roughness={0.15}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {light.kind === "linear" && (
          <>
            {/* Sleek architectural trimless linear channel — slim titanium bezel + top & bottom luminous opal diffuser */}
            <mesh>
              <boxGeometry args={[light.lengthM ?? 1.6, 0.018, 0.036]} />
              <meshStandardMaterial color={nightMode ? "#475569" : "#94a3b8"} metalness={0.55} roughness={0.35} />
            </mesh>
            {/* Luminous warm opal diffuser visible cleanly from both bird's-eye & eye-level */}
            <mesh position={[0, 0, 0]}>
              <boxGeometry args={[(light.lengthM ?? 1.6) - 0.02, 0.022, 0.022]} />
              <meshStandardMaterial
                color={isOn ? hex : "#cbd5e1"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 1.15}
                roughness={0.18}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {light.kind === "pendant" && (
          <>
            {/* Ceiling canopy */}
            <mesh>
              <cylinderGeometry args={[0.055, 0.055, 0.02, 18]} />
              <meshStandardMaterial color="#2a2d33" metalness={0.68} roughness={0.32} />
            </mesh>
            {/* Slender brass/black suspension stem */}
            <mesh position={[0, -0.34, 0]}>
              <cylinderGeometry args={[0.007, 0.007, 0.68, 10]} />
              <meshStandardMaterial color="#363940" metalness={0.75} roughness={0.28} />
            </mesh>
            {/* Sculptural designer dome shade */}
            <mesh position={[0, -0.68, 0]} castShadow>
              <cylinderGeometry args={[0.09, 0.24, 0.14, 24]} />
              <meshStandardMaterial color="#e6dfd3" roughness={0.42} metalness={0.08} />
            </mesh>
            {/* Warm diffuser globe */}
            <mesh position={[0, -0.74, 0]}>
              <sphereGeometry args={[0.082, 18, 14]} />
              <meshStandardMaterial
                color={isOn ? hex : "#cbd5e1"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 1.2}
                roughness={0.18}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {light.kind === "wall_sconce" && (
          <>
            {/* Minimalist architectural brass/black vertical wall cylinder */}
            <mesh>
              <cylinderGeometry args={[0.028, 0.028, 0.24, 16]} />
              <meshStandardMaterial color="#2c2f36" metalness={0.75} roughness={0.3} />
            </mesh>
            {/* Top & bottom glowing LED caps */}
            <mesh position={[0, 0.122, 0]}>
              <cylinderGeometry args={[0.025, 0.025, 0.01, 14]} />
              <meshStandardMaterial
                color={isOn ? hex : "#9ca3af"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 1.15}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[0, -0.122, 0]}>
              <cylinderGeometry args={[0.025, 0.025, 0.01, 14]} />
              <meshStandardMaterial
                color={isOn ? hex : "#9ca3af"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 1.15}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {light.kind === "yuba" && (
          <>
            {/* 300×600mm integrated bathroom ceiling body */}
            <mesh>
              <boxGeometry args={[0.6, 0.024, 0.3]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.32} metalness={0.18} />
            </mesh>
            {/* Warm-air vent louvers on right third */}
            <mesh position={[0.19, -0.013, 0]}>
              <boxGeometry args={[0.16, 0.006, 0.24]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.5} metalness={0.35} />
            </mesh>
            {/* Central damp-rated LED diffuser panel */}
            <mesh position={[-0.08, -0.014, 0]}>
              <boxGeometry args={[0.36, 0.006, 0.25]} />
              <meshStandardMaterial
                color={isOn ? hex : "#e2e8f0"}
                emissive={isOn ? hex : "#000000"}
                emissiveIntensity={emissiveStrength * 0.95}
                roughness={0.2}
                toneMapped={false}
              />
            </mesh>
          </>
        )}

        {/* Crisp selection ring around selected light fixture */}
        {selected && (
          <mesh position={[0, -0.022, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
            <ringGeometry args={[0.12, 0.165, 28]} />
            <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        )}
      </group>

      {/* Soft Additive Floor Light Pool (active in Night mode, zero extra WebGL pointLights!) */}
      {isOn && nightMode && poolTex && light.kind !== "wall_sconce" && (
        <mesh
          position={[light.x, 0.022, light.z]}
          rotation={[-Math.PI / 2, 0, rotY]}
          raycast={() => null}
        >
          <planeGeometry
            args={
              light.kind === "linear"
                ? [Math.max(1.6, (light.lengthM ?? 1.6) * 1.25), 1.55]
                : [poolRadius * 2, poolRadius * 2]
            }
          />
          <meshBasicMaterial
            map={poolTex}
            color={hex}
            transparent
            opacity={light.kind === "pendant" ? 0.42 : light.kind === "linear" ? 0.36 : 0.28}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
});

export const LightingOverlay3D = memo(function LightingOverlay3D({
  floorplan: fp,
  lights,
  nightMode,
  wallH = WALL_H,
  selectedLightId,
  onSelectLight,
  freePlaceActive = false,
  onPlaceAt,
}: LightingOverlay3DProps) {
  const projections = useMemo(
    () => computeWallWashProjections(lights, fp, wallH, 0.65),
    [lights, fp, wallH],
  );

  // Subtle ceiling-grid guide & click plane when Free-Lighting mode is active
  const cx = (fp.bounds.minX + fp.bounds.maxX) / 2;
  const cz = (fp.bounds.minZ + fp.bounds.maxZ) / 2;
  const spanX = Math.max(4, fp.bounds.maxX - fp.bounds.minX + 1.2);
  const spanZ = Math.max(4, fp.bounds.maxZ - fp.bounds.minZ + 1.2);

  return (
    <group name="tier2-lighting-overlay-3d">
      {/* Physical fixture models & night floor pools */}
      {lights.map((light) => (
        <CustomLightFixtureMesh
          key={light.id}
          light={light}
          wallH={wallH}
          nightMode={nightMode}
          selected={selectedLightId === light.id}
          onSelect={(id) => onSelectLight?.(id)}
        />
      ))}

      {/* Procedural IES "Little Hill" Wall-Wash Scallops */}
      {projections.map((proj) => (
        <WallWashScallopMesh key={`wash-${proj.lightId}`} proj={proj} nightMode={nightMode} />
      ))}

      {/* Interactive click-to-place ceiling catcher plane when freePlaceActive is enabled */}
      {freePlaceActive && onPlaceAt && (
        <mesh
          position={[cx, wallH - 0.08, cz]}
          rotation={[-Math.PI / 2, 0, 0]}
          onClick={(e) => {
            e.stopPropagation();
            const pt: Pt = {
              x: Math.round(e.point.x * 100) / 100,
              z: Math.round(e.point.z * 100) / 100,
            };
            const room = fp.rooms.find((r) => pointInPolygon(pt, r.polygon));
            if (room) {
              onPlaceAt(room.id, pt);
            }
          }}
        >
          <planeGeometry args={[spanX, spanZ]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.06} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
});
