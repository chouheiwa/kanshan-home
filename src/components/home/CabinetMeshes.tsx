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

// Module-level cached procedural vertical-rib fluted glass CanvasTexture (长虹玻璃竖向波纹肌理)
let flutedGlassTex: THREE.CanvasTexture | null = null;
function getFlutedGlassTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (flutedGlassTex) return flutedGlassTex;
  const W = 128;
  const H = 64;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const ribs = 14;
  const ribW = W / ribs;
  for (let i = 0; i < ribs; i++) {
    const x0 = i * ribW;
    const grad = ctx.createLinearGradient(x0, 0, x0 + ribW, 0);
    grad.addColorStop(0, "rgba(110, 134, 152, 0.94)");
    grad.addColorStop(0.24, "rgba(245, 250, 254, 1.0)");
    grad.addColorStop(0.52, "rgba(196, 214, 226, 0.86)");
    grad.addColorStop(0.82, "rgba(96, 120, 138, 0.96)");
    grad.addColorStop(1, "rgba(110, 134, 152, 0.94)");
    ctx.fillStyle = grad;
    ctx.fillRect(x0, 0, ribW + 0.5, H);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  flutedGlassTex = tex;
  return tex;
}

// Soft vertical warm glow texture emitted downward from interior 3000K cabinet LED strips
let cabLedWashTex: THREE.CanvasTexture | null = null;
function getCabinetLedWashTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (cabLedWashTex) return cabLedWashTex;
  const W = 64;
  const H = 128;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(255, 222, 148, 0.78)");
  grad.addColorStop(0.32, "rgba(255, 204, 112, 0.36)");
  grad.addColorStop(0.75, "rgba(255, 196, 98, 0.08)");
  grad.addColorStop(1, "rgba(255, 196, 98, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cabLedWashTex = tex;
  return tex;
}

type AnimatedCabinetBoxProps = {
  box: BoxMesh3D;
  targetOpenRatio: number;
  highlighted?: boolean;
  isFlutedGlass?: boolean;
  nightMode?: boolean;
};

const AnimatedCabinetBox = memo(function AnimatedCabinetBox({
  box,
  targetOpenRatio,
  highlighted,
  isFlutedGlass,
  nightMode = false,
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
  const isGola = box.role === "gola_profile";
  const useFlutedTex = isGlass && (box.surfaceCraft === "fluted_glass" || isFlutedGlass);
  const flutedTex = useMemo(() => (useFlutedTex ? getFlutedGlassTexture() : null), [useFlutedTex]);
  const ledWashTex = useMemo(() => (isLed ? getCabinetLedWashTexture() : null), [isLed]);

  const renderMaterial = () => (
    <meshStandardMaterial
      color={box.color}
      map={flutedTex ?? undefined}
      roughness={isLed ? 0.15 : isGola ? 0.22 : isMetal ? 0.3 : isGlass ? (useFlutedTex ? 0.2 : 0.14) : isDoor ? 0.46 : 0.72}
      metalness={isLed ? 0 : isGola ? 0.88 : isMetal ? 0.82 : isGlass ? 0.18 : 0.02}
      transparent={isGlass}
      opacity={isGlass ? (useFlutedTex ? 0.64 : 0.44) : 1}
      depthWrite={!isGlass}
      emissive={isLed ? (nightMode ? "#ffc966" : "#fde047") : highlighted ? "#2563EB" : "#000000"}
      emissiveIntensity={isLed ? (nightMode ? 2.8 : 1.75) : highlighted ? 0.18 : 0}
      toneMapped={!isLed}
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

  // Static carcass / shelf / rod / LED strip (LED strips cast a warm downward interior wash)
  return (
    <group>
      <mesh position={[box.cx, box.cy, box.cz]} castShadow={!isGlass && !isLed} receiveShadow>
        <boxGeometry args={[box.sx, box.sy, box.sz]} />
        {renderMaterial()}
      </mesh>
      {isLed && ledWashTex && (
        <mesh position={[box.cx, box.cy - 0.18, box.cz - 0.04]} raycast={() => null}>
          <planeGeometry args={[Math.max(0.18, box.sx * 1.04), 0.36]} />
          <meshBasicMaterial
            map={ledWashTex}
            color="#ffd480"
            transparent
            opacity={nightMode ? 0.85 : 0.48}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
});

type CabinetUnitProps = {
  spec: CabinetSpec;
  floorplan?: Floorplan;
  highlighted?: boolean;
  targetOpenRatio: number;
  nightMode?: boolean;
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

      {/* Item #161: Optional golden high-low countertop visual raised deck on the prep/sink half */}
      {spec.highLowStepMm && spec.highLowStepMm >= 40 && showBoth && (
        <mesh position={[-w * 0.22, topY + (spec.highLowStepMm / 2000), 0.008]} castShadow receiveShadow>
          <boxGeometry args={[w * 0.56, spec.highLowStepMm / 1000, d + 0.022]} />
          <meshStandardMaterial color="#f5f2ec" roughness={0.2} metalness={0.04} />
        </mesh>
      )}
    </group>
  );
});

/** Item #161: Dining Sideboard — water bar countertop, recessed power track rail, instant hot water dispenser, espresso machine & upper tinted-glass display cabinets. */
const SideboardFixtures = memo(function SideboardFixtures({ spec }: { spec: CabinetSpec }) {
  const w = spec.widthMm / 1000;
  const h = spec.heightMm / 1000;
  const d = spec.depthMm / 1000;
  if (w < 0.8 || h < 1.5) return null;

  const counterY = Math.min(0.88, h * 0.42);
  const alcoveTopY = Math.min(1.48, h * 0.68);
  const zones = spec.zones?.length ? spec.zones : [];
  const totalRatio = zones.reduce((s, z) => s + (z.widthRatio || 1), 0) || 1;
  let wbX = -w * 0.15;
  let wbW = w * 0.62;
  let cursor = -w / 2;
  for (const z of zones) {
    const zw = (w * (z.widthRatio || 1)) / totalRatio;
    if (z.kind === "water_bar") {
      wbX = cursor + zw / 2;
      wbW = zw;
      break;
    }
    cursor += zw;
  }
  const usableW = Math.max(0.55, wbW - 0.06);

  return (
    <group name={`sideboard-fixtures-${spec.id}`}>
      {/* Sintered stone water-bar countertop */}
      <mesh position={[wbX, counterY, 0.01]} castShadow receiveShadow>
        <boxGeometry args={[usableW, 0.028, d + 0.015]} />
        <meshStandardMaterial color="#f1ede6" roughness={0.22} metalness={0.05} />
      </mesh>
      {/* Warm wood slatted back panel inside water-bar alcove */}
      <mesh position={[wbX, (counterY + alcoveTopY) / 2, -d / 2 + 0.032]} receiveShadow>
        <boxGeometry args={[usableW - 0.02, alcoveTopY - counterY - 0.03, 0.016]} />
        <meshStandardMaterial color="#c9a87c" roughness={0.62} />
      </mesh>
      {/* Matte-black recessed power track rail (轨道插座) + 3 round adapter pucks */}
      <group position={[wbX, counterY + 0.17, -d / 2 + 0.048]}>
        <mesh castShadow>
          <boxGeometry args={[Math.min(usableW * 0.72, 0.65), 0.058, 0.02]} />
          <meshStandardMaterial color="#23262b" roughness={0.35} metalness={0.65} />
        </mesh>
        {[-0.18, 0, 0.18].map((px, i) => (
          <mesh key={i} position={[px * Math.min(1, usableW / 0.8), 0, 0.014]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.022, 0.022, 0.016, 16]} />
            <meshStandardMaterial color="#383c44" metalness={0.75} roughness={0.28} />
          </mesh>
        ))}
      </group>
      {/* Wall-mounted instant-hot water dispenser (管线机) */}
      <group position={[wbX - usableW * 0.25, counterY + 0.28, -d / 2 + 0.085]}>
        <mesh castShadow>
          <boxGeometry args={[0.17, 0.29, 0.095]} />
          <meshStandardMaterial color="#f6f7f9" roughness={0.2} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0.05, 0.049]}>
          <boxGeometry args={[0.11, 0.06, 0.004]} />
          <meshStandardMaterial color="#181b20" emissive="#38bdf8" emissiveIntensity={0.35} roughness={0.12} />
        </mesh>
      </group>
      {/* Compact espresso coffee machine (咖啡机) + ceramic cup */}
      <group position={[wbX + usableW * 0.22, counterY + 0.014, 0.02]}>
        <mesh position={[0, 0.14, -0.02]} castShadow>
          <boxGeometry args={[0.21, 0.28, 0.24]} />
          <meshStandardMaterial color="#2f3237" roughness={0.32} metalness={0.48} />
        </mesh>
        <mesh position={[0, 0.21, 0.1]} castShadow>
          <boxGeometry args={[0.09, 0.05, 0.05]} />
          <meshStandardMaterial color="#c8ccd2" metalness={0.85} roughness={0.22} />
        </mesh>
        <mesh position={[0, 0.04, 0.08]} castShadow>
          <cylinderGeometry args={[0.028, 0.024, 0.065, 14]} />
          <meshStandardMaterial color="#ede8df" roughness={0.35} />
        </mesh>
      </group>
      {/* Warm under-upper-cabinet LED task strip */}
      <mesh position={[wbX, alcoveTopY - 0.014, -d / 2 + 0.08]}>
        <boxGeometry args={[usableW - 0.06, 0.012, 0.022]} />
        <meshStandardMaterial color="#fff3d6" emissive="#fde047" emissiveIntensity={1.55} />
      </mesh>
      {/* Upper narrow-frame tinted glass display doors (玻璃展示吊柜) */}
      {h - alcoveTopY > 0.45 && (
        <group position={[wbX, (alcoveTopY + h - 0.02) / 2, d / 2 - 0.012]}>
          <mesh>
            <boxGeometry args={[usableW - 0.02, h - alcoveTopY - 0.06, 0.014]} />
            <meshStandardMaterial color="#b49a78" transparent opacity={0.38} roughness={0.14} metalness={0.18} />
          </mesh>
          {/* Slim dark aluminum frame bars */}
          {[-usableW / 2 + 0.015, 0, usableW / 2 - 0.015].map((fx, i) => (
            <mesh key={i} position={[fx, 0, 0.004]}>
              <boxGeometry args={[0.018, h - alcoveTopY - 0.05, 0.018]} />
              <meshStandardMaterial color="#2a2d32" metalness={0.78} roughness={0.3} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
});

/** Item #161: Balcony Laundry Housekeeping Unit — 600×650mm stacked washer/dryer, hand-wash sink, bottom robot vacuum auto-wash dock & tall broom bay. */
const BalconyLaundryFixtures = memo(function BalconyLaundryFixtures({ spec }: { spec: CabinetSpec }) {
  const w = spec.widthMm / 1000;
  const h = spec.heightMm / 1000;
  const d = spec.depthMm / 1000;
  if (w < 0.9 || d < 0.45) return null;

  const zones = spec.zones?.length ? spec.zones : [];
  const totalRatio = zones.reduce((s, z) => s + (z.widthRatio || 1), 0) || 1;
  let stackX = -w * 0.3;
  let stackW = Math.min(0.64, w * 0.36);
  let sinkX = 0;
  let sinkW = Math.min(0.62, w * 0.34);
  let dockX = w * 0.32;
  let dockW = Math.min(0.5, w * 0.28);
  let cursor = -w / 2;
  for (const z of zones) {
    const zw = (w * (z.widthRatio || 1)) / totalRatio;
    const zcx = cursor + zw / 2;
    if (z.kind === "washer_dryer_stack") {
      stackX = zcx;
      stackW = Math.min(0.62, zw - 0.03);
    } else if (z.kind === "vanity_basin") {
      sinkX = zcx;
      sinkW = zw - 0.03;
    } else if (z.kind === "cleaning_tall") {
      dockX = zcx;
      dockW = zw - 0.03;
    }
    cursor += zw;
  }

  const machineD = Math.min(0.62, d - 0.04);
  const machineZ = d / 2 - machineD / 2 - 0.01;

  return (
    <group name={`balcony-laundry-fixtures-${spec.id}`}>
      {/* Stacked 600×650mm Front-Load Washer (bottom) + Heat-Pump Dryer (top) */}
      <group position={[stackX, 0, machineZ]}>
        {[0.44, 1.32].map((my, idx) => (
          <group key={idx} position={[0, my, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[stackW, 0.83, machineD]} />
              <meshStandardMaterial color={idx === 0 ? "#f2f4f7" : "#eef1f5"} roughness={0.28} metalness={0.12} />
            </mesh>
            {/* Dark tinted circular porthole drum door */}
            <mesh position={[0, -0.04, machineD / 2 + 0.008]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[stackW * 0.34, stackW * 0.34, 0.024, 24]} />
              <meshStandardMaterial color="#1f242c" roughness={0.12} metalness={0.35} />
            </mesh>
            {/* Chrome drum bezel ring */}
            <mesh position={[0, -0.04, machineD / 2 + 0.022]}>
              <ringGeometry args={[stackW * 0.31, stackW * 0.35, 24]} />
              <meshStandardMaterial color="#cfd5dc" metalness={0.85} roughness={0.2} />
            </mesh>
            {/* Upper control panel fascia */}
            <mesh position={[0, 0.31, machineD / 2 + 0.004]}>
              <boxGeometry args={[stackW * 0.88, 0.11, 0.01]} />
              <meshStandardMaterial color="#252930" roughness={0.25} />
            </mesh>
          </group>
        ))}
        {/* Pull-out laundry folding tray between washer & dryer */}
        <mesh position={[0, 0.88, 0.02]} castShadow>
          <boxGeometry args={[stackW, 0.028, machineD]} />
          <meshStandardMaterial color="#d8c3a5" roughness={0.55} />
        </mesh>
      </group>

      {/* Side hand-wash laundry sink (手洗搓衣台) + high-arc faucet */}
      {w >= 1.2 && (
        <group position={[sinkX, 0.88, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[sinkW, 0.032, d + 0.015]} />
            <meshStandardMaterial color="#f5f3ef" roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.018, 0.02]}>
            <boxGeometry args={[sinkW * 0.78, 0.008, d * 0.62]} />
            <meshStandardMaterial color="#d9dee4" roughness={0.32} />
          </mesh>
          {/* High-arc chrome laundry faucet */}
          <mesh position={[0, 0.14, -d * 0.28]} castShadow>
            <cylinderGeometry args={[0.012, 0.014, 0.24, 12]} />
            <meshStandardMaterial color="#bcc3cc" metalness={0.85} roughness={0.22} />
          </mesh>
        </group>
      )}

      {/* Bottom recessed robot vacuum auto-wash base station (扫地机上下水基站) */}
      {w >= 1.4 && (
        <group position={[dockX, 0, d / 2 - 0.22]}>
          {/* Auto-wash water-plumbed tower */}
          <mesh position={[0, 0.24, -0.06]} castShadow receiveShadow>
            <boxGeometry args={[Math.min(0.38, dockW * 0.82), 0.46, 0.26]} />
            <meshStandardMaterial color="#f7f8fa" roughness={0.24} metalness={0.08} />
          </mesh>
          {/* Circular robot vacuum docked cleanly at floor */}
          <mesh position={[0, 0.05, 0.09]} castShadow>
            <cylinderGeometry args={[0.16, 0.16, 0.09, 24]} />
            <meshStandardMaterial color="#e5e8ec" roughness={0.26} metalness={0.2} />
          </mesh>
          {/* LiDAR turret dome */}
          <mesh position={[0, 0.105, 0.09]}>
            <cylinderGeometry args={[0.045, 0.048, 0.024, 16]} />
            <meshStandardMaterial color="#2a2f38" metalness={0.6} roughness={0.25} />
          </mesh>
        </group>
      )}
    </group>
  );
});

/** Item #161: Bathroom Floating Vanity + Illuminated Mirror Cabinet + Hairdryer Cubby + Optional Wall-Hung Toilet & Wet/Dry Curb. */
const BathVanityFixtures = memo(function BathVanityFixtures({ spec }: { spec: CabinetSpec }) {
  const w = spec.widthMm / 1000;
  const h = spec.heightMm / 1000;
  const d = spec.depthMm / 1000;
  const elev = spec.worldPos?.elevationM ?? 0.3;
  const opts = spec.bathOptions ?? {
    wallHungToilet: true,
    wetDryShowerCurb: true,
    underVanityLed: true,
    wallDrainCutout: true,
  };

  return (
    <group name={`bath-vanity-fixtures-${spec.id}`}>
      {/* Sintered stone vanity top + ceramic integrated basin + gunmetal faucet */}
      <mesh position={[0, h + 0.016, 0.008]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.015, 0.032, d + 0.02]} />
        <meshStandardMaterial color="#f5f4f0" roughness={0.18} metalness={0.05} />
      </mesh>
      <mesh position={[-w * 0.1, h + 0.035, 0.02]}>
        <boxGeometry args={[Math.min(0.48, w * 0.48), 0.008, d * 0.62]} />
        <meshStandardMaterial color="#e8ecef" roughness={0.15} />
      </mesh>
      <mesh position={[-w * 0.1, h + 0.11, -d * 0.24]} castShadow>
        <cylinderGeometry args={[0.013, 0.015, 0.16, 12]} />
        <meshStandardMaterial color="#373c44" metalness={0.82} roughness={0.26} />
      </mesh>
      <mesh position={[-w * 0.1, h + 0.17, -d * 0.17]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.01, 0.01, 0.12, 10]} />
        <meshStandardMaterial color="#373c44" metalness={0.82} roughness={0.26} />
      </mesh>

      {/* Under-vanity anti-splash warm motion-sensor LED strip (下沿防溅感应灯带) */}
      {opts.underVanityLed !== false && (
        <mesh position={[0, -0.012, -d * 0.12]}>
          <boxGeometry args={[w * 0.86, 0.014, 0.026]} />
          <meshStandardMaterial color="#fff3d6" emissive="#fde68a" emissiveIntensity={1.65} />
        </mesh>
      )}

      {/* Wall-drain PVC pipe clearance sleeve tucked cleanly beneath rear (墙排下水避让) */}
      {opts.wallDrainCutout !== false && (
        <mesh position={[-w * 0.1, -0.08, -d * 0.32]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.028, 0.028, 0.14, 12]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.45} metalness={0.25} />
        </mesh>
      )}

      {/* Upper Illuminated Mirror Cabinet (镜柜) + Half-Open Hairdryer Cubby (半开放吹风机格) */}
      <group position={[0, h + 0.72, -d / 2 + 0.095]}>
        {/* Mirror cabinet body */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[w, 0.68, 0.17]} />
          <meshStandardMaterial color={spec.carcassColor} roughness={0.55} />
        </mesh>
        {/* Mirrored door front (left 75%) */}
        <mesh position={[-w * 0.12, 0, 0.09]}>
          <boxGeometry args={[w * 0.74, 0.66, 0.012]} />
          <meshStandardMaterial color="#dde6ef" metalness={0.88} roughness={0.08} envMapIntensity={1.5} />
        </mesh>
        {/* Backlit warm LED halo behind mirror cabinet */}
        <mesh position={[0, 0, -0.088]}>
          <boxGeometry args={[w + 0.04, 0.72, 0.008]} />
          <meshStandardMaterial color="#fff8e8" emissive="#fef08a" emissiveIntensity={1.25} />
        </mesh>
        {/* Right side half-open hairdryer cubby (半开放吹风机格) + hairdryer prop */}
        <group position={[w * 0.37, -0.08, 0.02]}>
          <mesh position={[0, 0, 0]}>
            <boxGeometry args={[w * 0.22, 0.42, 0.13]} />
            <meshStandardMaterial color="#c9a87c" roughness={0.62} />
          </mesh>
          {/* Miniature hairdryer barrel + handle */}
          <mesh position={[0, -0.05, 0.04]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.024, 0.02, 0.09, 10]} />
            <meshStandardMaterial color="#e11d48" roughness={0.3} metalness={0.4} />
          </mesh>
        </group>
      </group>

      {/* Optional Wall-Hung Toilet (壁挂马桶: concealed cistern false wall + chrome flush plate + floating bowl) */}
      {opts.wallHungToilet && (
        <group name={`wall-hung-toilet-${spec.id}`} position={[w / 2 + 0.44, -elev, -d / 2 + 0.1]}>
          {/* Concealed cistern false wall (隐藏式水箱假墙) */}
          <mesh position={[0, 0.58, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.68, 1.16, 0.2]} />
            <meshStandardMaterial color="#eae6df" roughness={0.42} />
          </mesh>
          {/* Chrome dual-flush inspection panel (检修面板) */}
          <mesh position={[0, 0.96, 0.104]}>
            <boxGeometry args={[0.22, 0.14, 0.01]} />
            <meshStandardMaterial color="#cfd5dc" metalness={0.85} roughness={0.18} />
          </mesh>
          {/* Floating rimless ceramic bowl (悬浮离地 14cm) */}
          <mesh position={[0, 0.36, 0.32]} castShadow receiveShadow>
            <boxGeometry args={[0.36, 0.3, 0.46]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.16} metalness={0.04} />
          </mesh>
          {/* Soft-close slim seat lid */}
          <mesh position={[0, 0.52, 0.32]}>
            <boxGeometry args={[0.35, 0.025, 0.44]} />
            <meshStandardMaterial color="#ffffff" roughness={0.12} />
          </mesh>
        </group>
      )}

      {/* Optional Wet/Dry Separation Shower Curb (干湿分离挡水条) + Frameless Glass Screen */}
      {opts.wetDryShowerCurb && (
        <group name={`wet-dry-curb-${spec.id}`} position={[-w / 2 - 0.18, -elev, 0.28]}>
          {/* Stone threshold water-retaining curb */}
          <mesh position={[0, 0.025, 0]} receiveShadow>
            <boxGeometry args={[0.06, 0.05, 1.05]} />
            <meshStandardMaterial color="#3b3f46" roughness={0.35} />
          </mesh>
          {/* Slim tempered shower glass partition */}
          <mesh position={[0, 1.02, -0.1]}>
            <boxGeometry args={[0.012, 1.95, 0.82]} />
            <meshStandardMaterial color="#d8eef5" transparent opacity={0.28} roughness={0.08} metalness={0.12} />
          </mesh>
        </group>
      )}
    </group>
  );
});

/** Item #161: Bay-Window Drawer & Cantilevered Study Desk — warm desktop slab, plush bay cushion & pillows, architect desk lamp. */
const BayWindowDeskFixtures = memo(function BayWindowDeskFixtures({ spec }: { spec: CabinetSpec }) {
  const w = spec.widthMm / 1000;
  const h = spec.heightMm / 1000;
  const d = spec.depthMm / 1000;
  if (w < 0.8) return null;

  return (
    <group name={`bay-window-desk-fixtures-${spec.id}`}>
      {/* Cantilevered oak desk top slab */}
      <mesh position={[0, h + 0.015, 0.035]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.02, 0.03, d + 0.09]} />
        <meshStandardMaterial color="#d6b992" roughness={0.48} />
      </mesh>
      {/* Bay-window linen bench cushion (left drawer zone) */}
      <mesh position={[-w * 0.22, h + 0.055, 0.02]} castShadow receiveShadow>
        <boxGeometry args={[w * 0.44, 0.05, d * 0.85]} />
        <meshStandardMaterial color="#e8e2d5" roughness={0.85} />
      </mesh>
      {/* Two cozy low-saturation accent throw pillows */}
      <mesh position={[-w * 0.34, h + 0.17, -d * 0.22]} rotation={[0.2, 0.25, 0]} castShadow>
        <boxGeometry args={[0.24, 0.22, 0.09]} />
        <meshStandardMaterial color="#a7b8a8" roughness={0.88} />
      </mesh>
      <mesh position={[-w * 0.21, h + 0.16, -d * 0.24]} rotation={[0.18, -0.15, 0]} castShadow>
        <boxGeometry args={[0.21, 0.19, 0.08]} />
        <meshStandardMaterial color="#dfd3c3" roughness={0.88} />
      </mesh>
      {/* Study desk lamp & open laptop on right desk zone */}
      <group position={[w * 0.16, h + 0.03, 0.02]}>
        <mesh position={[0, 0.008, 0.04]} castShadow>
          <boxGeometry args={[0.28, 0.014, 0.2]} />
          <meshStandardMaterial color="#9aa3af" metalness={0.7} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0.1, -0.05]} rotation={[-0.25, 0, 0]} castShadow>
          <boxGeometry args={[0.28, 0.18, 0.01]} />
          <meshStandardMaterial color="#272d36" emissive="#60a5fa" emissiveIntensity={0.28} roughness={0.2} />
        </mesh>
        {/* Minimalist architect lamp */}
        <mesh position={[0.2, 0.18, -0.1]} castShadow>
          <cylinderGeometry args={[0.008, 0.008, 0.34, 10]} />
          <meshStandardMaterial color="#c8a265" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[0.18, 0.35, -0.08]}>
          <coneGeometry args={[0.075, 0.09, 16]} />
          <meshStandardMaterial color="#fff4dc" emissive="#fde68a" emissiveIntensity={1.1} />
        </mesh>
      </group>
    </group>
  );
});

const CabinetMeshUnit = memo(function CabinetMeshUnit({
  spec,
  floorplan,
  highlighted,
  targetOpenRatio,
  nightMode = false,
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
    const defaultElev = spec.kind === "kitchen_wall" ? 1.48 : spec.kind === "bath_vanity" ? 0.3 : 0;
    if (spec.worldPos) {
      return {
        x: spec.worldPos.x,
        y: spec.worldPos.elevationM ?? defaultElev,
        z: spec.worldPos.z,
        rotY: (spec.worldPos.rot * Math.PI) / 180,
      };
    }
    const room = spec.roomId && floorplan ? floorplan.rooms.find((r) => r.id === spec.roomId) : undefined;
    const c = room ? roomInterior(room.polygon) : { x: 0, z: 0 };
    return {
      x: c.x,
      y: defaultElev,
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
            nightMode={nightMode}
          />
        ))}
        {spec.kind === "kitchen_base" && <KitchenBaseFixtures spec={spec} />}
        {spec.kind === "sideboard" && <SideboardFixtures spec={spec} />}
        {spec.kind === "balcony_laundry" && <BalconyLaundryFixtures spec={spec} />}
        {spec.kind === "bath_vanity" && <BathVanityFixtures spec={spec} />}
        {spec.kind === "bay_window_desk" && <BayWindowDeskFixtures spec={spec} />}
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
  /** Item #169: Night mode boosts interior 3000K cabinet sensor LEDs. */
  nightMode?: boolean;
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
  nightMode = false,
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
          nightMode={nightMode}
          arrival={arrivalMap?.get(spec.id)}
          settleSeq={settleSeq}
        />
      ))}
    </group>
  );
});

export default CabinetMeshes;
