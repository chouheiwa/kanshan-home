"use client";

// 3D 5GHz Wi-Fi Signal Heatmap & Whole-Home Networking Overlay (Item #139):
// - Bilinear-interpolated CanvasTexture strictly clipped to interior room polygons (0 exterior bleed, 0 Z-fighting)
// - Semantic signal ramp: Emerald (#10B981, -35..-62 dBm) → Amber (#F59E0B, -63..-72 dBm) → Coral Red (#EF4444, < -73 dBm)
// - Distinct real-world 3D architectural equipment models:
//   * Ceiling AP: circular disc suspended at ceiling height (y ≈ 2.56–2.65m) + vertical translucent dashed guide line to floor projection ring
//   * 86 Wall-Plate AP: slim vertical white 86 faceplate flush on solid wall at y = 0.35m rotated to wall normal
//   * Main Router / Mesh Node: sleek desktop router / Mesh cylinder resting squarely on TV console / desk / nightstand top (y ≈ 0.50–0.75m)
//   * Weak-Current Box: wall-recessed rectangular enclosure flush on entrance solid wall (y = 0.45m)
// - Strictly orthogonal Manhattan Cat6A (purple) / FTTR optical fiber (cyan) runs with clean 90° joints
// - Safe Scene3D DOM labels layer (zero @react-three/drei <Html> unmount crashes)
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { WifiCoverageResult, WifiNode } from "@/lib/home/mep/wifiHeatmap";
import type { Floorplan, Lang } from "@/lib/home/types";

type Props = {
  floorplan: Floorplan;
  wifi: WifiCoverageResult;
  lang: Lang;
  /** Scene3D dedicated DOM label layer (avoids drei <Html> removeChild crashes) */
  labels: HTMLDivElement | null;
  top?: boolean;
  offsetY?: number;
};

type Rgb = [number, number, number];

const EMERALD_DEEP: Rgb = [16, 185, 129]; // #10B981 (-35..-55 dBm)
const EMERALD_LIME: Rgb = [132, 204, 22]; // #84CC16 (-62 dBm)
const AMBER: Rgb = [245, 158, 11]; // #F59E0B (-68 dBm)
const CORAL_RED: Rgb = [239, 68, 68]; // #EF4444 (-74 dBm)
const DEEP_RED: Rgb = [220, 38, 38]; // #DC2626 (<= -84 dBm)

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function dbmToRgb(dbm: number): Rgb {
  if (dbm >= -55) return EMERALD_DEEP;
  if (dbm >= -62) return lerpRgb(EMERALD_DEEP, EMERALD_LIME, (-55 - dbm) / 7);
  if (dbm >= -68) return lerpRgb(EMERALD_LIME, AMBER, (-62 - dbm) / 6);
  if (dbm >= -74) return lerpRgb(AMBER, CORAL_RED, (-68 - dbm) / 6);
  return lerpRgb(CORAL_RED, DEEP_RED, (-74 - dbm) / 12);
}

/** Build bilinearly-interpolated 5GHz heatmap CanvasTexture strictly clipped to interior room polygons. */
function buildHeatmapTexture(fp: Floorplan, wifi: WifiCoverageResult): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const { minX, maxX, minZ, maxZ, cols, rows, cells } = wifi.grid;
  const spanW = Math.max(0.5, maxX - minX);
  const spanD = Math.max(0.5, maxZ - minZ);

  const scale = Math.max(4, Math.min(8, Math.floor(320 / Math.max(cols, rows, 1))));
  const texW = Math.max(64, Math.min(512, cols * scale));
  const texH = Math.max(64, Math.min(512, rows * scale));

  // 1. Render smooth bilinearly-interpolated signal field onto rawCanvas (ignoring NaN neighbors so edges stay crisp)
  const rawCanvas = document.createElement("canvas");
  rawCanvas.width = texW;
  rawCanvas.height = texH;
  const rawCtx = rawCanvas.getContext("2d");
  if (!rawCtx) return null;

  const img = rawCtx.createImageData(texW, texH);
  const data = img.data;

  const sampleCell = (r: number, c: number): number => {
    const rr = Math.max(0, Math.min(rows - 1, r));
    const cc = Math.max(0, Math.min(cols - 1, c));
    return cells[rr * cols + cc];
  };

  for (let py = 0; py < texH; py++) {
    const gy = ((py + 0.5) / texH) * rows - 0.5;
    const r0 = Math.floor(gy);
    const r1 = r0 + 1;
    const fy = gy - r0;
    for (let px = 0; px < texW; px++) {
      const gx = ((px + 0.5) / texW) * cols - 0.5;
      const c0 = Math.floor(gx);
      const c1 = c0 + 1;
      const fx = gx - c0;

      const s00 = sampleCell(r0, c0);
      const s10 = sampleCell(r0, c1);
      const s01 = sampleCell(r1, c0);
      const s11 = sampleCell(r1, c1);

      let sum = 0;
      let wSum = 0;
      const add = (val: number, w: number) => {
        if (!Number.isNaN(val)) {
          sum += val * w;
          wSum += w;
        }
      };
      add(s00, (1 - fx) * (1 - fy));
      add(s10, fx * (1 - fy));
      add(s01, (1 - fx) * fy);
      add(s11, fx * fy);

      const idx = (py * texW + px) * 4;
      if (wSum <= 0) {
        data[idx + 3] = 0;
        continue;
      }
      const dbm = sum / wSum;
      const [r, g, b] = dbmToRgb(dbm);
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  rawCtx.putImageData(img, 0, 0);

  // 2. Clip strictly to exact interior room polygons so there is ZERO exterior bleed outside walls
  const outCanvas = document.createElement("canvas");
  outCanvas.width = texW;
  outCanvas.height = texH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) return null;

  ctx.save();
  ctx.beginPath();
  for (const room of fp.rooms) {
    if (room.kind === "void" || room.kind === "courtyard" || room.polygon.length < 3) continue;
    room.polygon.forEach((pt, i) => {
      const x = ((pt.x - minX) / spanW) * texW;
      const y = ((pt.z - minZ) / spanD) * texH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(rawCanvas, 0, 0);
  ctx.restore();

  const texture = new THREE.CanvasTexture(outCanvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

/** Safe 3D→screen projected DOM label on Scene3D's dedicated labels layer */
function WifiNodeLabel({
  layer,
  position,
  text,
  accent,
  testId,
}: {
  layer: HTMLDivElement;
  position: [number, number, number];
  text: string;
  accent: string;
  testId?: string;
}) {
  const anchor = useRef<THREE.Group>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const wrap = document.createElement("div");
    wrap.className = "scene-label";
    wrap.hidden = true;
    const pill = document.createElement("div");
    pill.className = "wifi-scene-pill";
    if (testId) pill.dataset.testid = testId;
    wrap.append(pill);
    layer.append(wrap);
    wrapRef.current = wrap;
    pillRef.current = pill;
    last.current = null;
    invalidate();
    return () => {
      wrapRef.current = null;
      pillRef.current = null;
      wrap.remove();
    };
  }, [layer, testId, invalidate]);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.setProperty("--wifi-accent", accent);
    pill.textContent = "";
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    pill.append(dot, document.createTextNode(text));
    invalidate();
  }, [text, accent, invalidate]);

  useFrame(({ camera, size }) => {
    const wrap = wrapRef.current;
    if (!wrap || !anchor.current) return;
    anchor.current.getWorldPosition(projected).project(camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = ((projected.x + 1) * size.width) / 2;
    const y = ((1 - projected.y) * size.height) / 2;
    const prev = last.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) return;
    last.current = { x, y, hidden };
    wrap.hidden = hidden;
    if (!hidden) wrap.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}

/** Vertical translucent dashed drop line from a Ceiling AP down to its floor projection circle */
function CeilingDropGuide({
  x,
  z,
  yBottom,
  yTop,
  color,
}: {
  x: number;
  z: number;
  yBottom: number;
  yTop: number;
  color: string;
}) {
  const dashes = useMemo(() => {
    const out: number[] = [];
    const step = 0.16;
    for (let y = yBottom + 0.08; y < yTop - 0.06; y += step) {
      out.push(y);
    }
    return out;
  }, [yBottom, yTop]);

  return (
    <group name="wifi-ceiling-drop-guide">
      {dashes.map((y, i) => (
        <mesh key={i} position={[x, y, z]} raycast={() => null} renderOrder={7}>
          <cylinderGeometry args={[0.0045, 0.0045, 0.075, 6]} />
          <meshBasicMaterial color={color} transparent opacity={0.58} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Architectural 3D Wi-Fi node beacon + concentric signal ripple rings (differentiates ceiling / wall_86 / furniture_top) */
function WifiNodeRipples({
  node,
  accent,
  offsetY,
  top,
  topoKey,
}: {
  node: WifiNode;
  accent: string;
  offsetY: number;
  top?: boolean;
  topoKey: string;
}) {
  const pulse1Ref = useRef<THREE.Mesh>(null);
  const pulse2Ref = useRef<THREE.Mesh>(null);
  const mat1Ref = useRef<THREE.MeshBasicMaterial>(null);
  const mat2Ref = useRef<THREE.MeshBasicMaterial>(null);
  const elapsedRef = useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    elapsedRef.current = 0;
    invalidate();
  }, [topoKey, node.id, invalidate]);

  useFrame((state, delta) => {
    if (elapsedRef.current < 3.2 && !prefersReducedMotion()) {
      elapsedRef.current += Math.min(delta, 0.05);
      const t1 = (elapsedRef.current * 0.65) % 1;
      const t2 = (elapsedRef.current * 0.65 + 0.5) % 1;
      if (pulse1Ref.current && mat1Ref.current) {
        const s = 0.45 + t1 * 1.45;
        pulse1Ref.current.scale.set(s, s, 1);
        mat1Ref.current.opacity = Math.max(0.06, (1 - t1) * 0.62);
      }
      if (pulse2Ref.current && mat2Ref.current) {
        const s = 0.45 + t2 * 1.45;
        pulse2Ref.current.scale.set(s, s, 1);
        mat2Ref.current.opacity = Math.max(0.06, (1 - t2) * 0.62);
      }
      state.invalidate();
    } else {
      if (pulse1Ref.current && mat1Ref.current) {
        pulse1Ref.current.scale.set(0.95, 0.95, 1);
        mat1Ref.current.opacity = 0.38;
      }
      if (pulse2Ref.current && mat2Ref.current) {
        pulse2Ref.current.scale.set(1.5, 1.5, 1);
        mat2Ref.current.opacity = 0.22;
      }
    }
  });

  const isCeiling = node.mountType === "ceiling";
  const isWall86 = node.mountType === "wall_86";
  const rotY = node.rotY ?? 0;

  // Offset floor ripple slightly inward for flush wall_86 so the ring never clips into the adjacent wall
  const rippleX = isWall86 ? node.x + Math.sin(rotY) * 0.14 : node.x;
  const rippleZ = isWall86 ? node.z + Math.cos(rotY) * 0.14 : node.z;
  const rippleScale = isCeiling ? 1.0 : 0.72;

  const floorRingY = offsetY + (top ? 2.28 : 0.046);
  const beaconY = offsetY + (top ? 2.35 : node.y);

  return (
    <group name={`wifi-node-${node.id}`}>
      {/* Concentric floor projection / ripple rings */}
      <group
        position={[rippleX, floorRingY, rippleZ]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[rippleScale, rippleScale, 1]}
      >
        <mesh raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.14, 0.20, 32]} />
          <meshBasicMaterial color={accent} transparent opacity={0.85} depthWrite={false} />
        </mesh>
        {isCeiling && (
          <mesh raycast={() => null} renderOrder={7}>
            <circleGeometry args={[0.045, 20]} />
            <meshBasicMaterial color={accent} transparent opacity={0.75} depthWrite={false} />
          </mesh>
        )}
        <mesh ref={pulse1Ref} raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.34, 0.39, 40]} />
          <meshBasicMaterial ref={mat1Ref} color={accent} transparent opacity={0.38} depthWrite={false} />
        </mesh>
        <mesh ref={pulse2Ref} raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.50, 0.54, 44]} />
          <meshBasicMaterial ref={mat2Ref} color={accent} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      </group>

      {/* Ceiling AP: vertical translucent dashed guide line down to floor projection ring */}
      {isCeiling && !top && (
        <CeilingDropGuide
          x={node.x}
          z={node.z}
          yBottom={floorRingY}
          yTop={beaconY}
          color={accent}
        />
      )}

      {/* Distinct 3D Equipment Model per Mount Type */}
      <group position={[node.x, beaconY, node.z]} rotation={[0, rotY, 0]}>
        {isCeiling ? (
          /* Ceiling AP: sleek circular saucer disc mounted at ceiling height (y ≈ 2.56–2.65m) */
          <group name={`wifi-beacon-ceiling-${node.id}`}>
            <mesh position={[0, 0.018, 0]} raycast={() => null} renderOrder={9}>
              <cylinderGeometry args={[0.06, 0.07, 0.02, 20]} />
              <meshStandardMaterial color="#E5E7EB" roughness={0.4} metalness={0.1} />
            </mesh>
            <mesh raycast={() => null} renderOrder={9}>
              <cylinderGeometry args={[0.155, 0.135, 0.036, 28]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.25} metalness={0.08} />
            </mesh>
            <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
              <torusGeometry args={[0.085, 0.011, 8, 28]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </group>
        ) : isWall86 ? (
          /* 86 Wall-Plate AP: slim vertical white square 86 faceplate flush on wall at y = 0.35m */
          <group name={`wifi-beacon-wall86-${node.id}`}>
            {/* Back 86 faceplate body flush to wall */}
            <mesh position={[0, 0, 0.008]} raycast={() => null} renderOrder={9}>
              <boxGeometry args={[0.14, 0.14, 0.024]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.26} metalness={0.06} />
            </mesh>
            {/* Subtle inner bevel */}
            <mesh position={[0, 0, 0.021]} raycast={() => null} renderOrder={9}>
              <boxGeometry args={[0.114, 0.114, 0.006]} />
              <meshStandardMaterial color="#F3F4F6" roughness={0.3} metalness={0.05} />
            </mesh>
            {/* Top status LED strip */}
            <mesh position={[0, 0.036, 0.026]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.072, 0.012, 0.006]} />
              <meshBasicMaterial color={accent} />
            </mesh>
            {/* Bottom RJ45 / optical pass-through port */}
            <mesh position={[0, -0.034, 0.026]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.026, 0.02, 0.006]} />
              <meshBasicMaterial color="#1F2937" />
            </mesh>
          </group>
        ) : node.kind === "mesh" ? (
          /* Desktop Mesh Node: sleek vertical cylindrical Mesh tower resting squarely on desk / nightstand top */
          <group name={`wifi-beacon-mesh-${node.id}`}>
            <mesh position={[0, 0.095, 0]} raycast={() => null} renderOrder={9}>
              <cylinderGeometry args={[0.058, 0.068, 0.19, 24]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.26} metalness={0.06} />
            </mesh>
            <mesh position={[0, 0.192, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
              <torusGeometry args={[0.048, 0.008, 8, 24]} />
              <meshBasicMaterial color={accent} />
            </mesh>
            <mesh position={[0, 0.04, 0.065]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.028, 0.008, 0.006]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </group>
        ) : (
          /* Desktop Main Router / FTTR TV-Console Gateway: flat architectural router chassis + rear fin antennas resting on TV stand top */
          <group name={`wifi-beacon-router-${node.id}`}>
            {/* Router flat body resting squarely on y = node.y */}
            <mesh position={[0, 0.028, 0]} raycast={() => null} renderOrder={9}>
              <boxGeometry args={[0.24, 0.052, 0.14]} />
              <meshStandardMaterial color="#F9FAFB" roughness={0.28} metalness={0.08} />
            </mesh>
            {/* Dark chamfered front bezel */}
            <mesh position={[0, 0.028, 0.071]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.21, 0.032, 0.004]} />
              <meshStandardMaterial color="#1F2937" roughness={0.4} metalness={0.2} />
            </mesh>
            {/* Front glowing status LED bar */}
            <mesh position={[0, 0.028, 0.075]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.085, 0.009, 0.005]} />
              <meshBasicMaterial color={accent} />
            </mesh>
            {/* 3 slim architectural rear antennas */}
            {[-0.08, 0, 0.08].map((ax) => (
              <mesh key={ax} position={[ax, 0.105, -0.052]} rotation={[-0.14, 0, 0]} raycast={() => null} renderOrder={9}>
                <boxGeometry args={[0.014, 0.145, 0.024]} />
                <meshStandardMaterial color="#374151" roughness={0.35} metalness={0.15} />
              </mesh>
            ))}
          </group>
        )}
      </group>
    </group>
  );
}

/** Cylindrical 3D cable segment connecting points a -> b (Cat6A purple / FTTR optical cyan) */
function CableSegment({
  a,
  b,
  color,
  radius = 0.014,
}: {
  a: [number, number, number];
  b: [number, number, number];
  color: string;
  radius?: number;
}) {
  const { mid, len, quat } = useMemo(() => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const length = dir.length();
    const center: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const q = new THREE.Quaternion();
    if (length > 1e-4) {
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    }
    return { mid: center, len: length, quat: q };
  }, [a, b]);

  if (len < 0.015) return null;
  return (
    <mesh position={mid} quaternion={quat} raycast={() => null} renderOrder={8}>
      <cylinderGeometry args={[radius, radius, len, 8]} />
      <meshBasicMaterial color={color} transparent opacity={0.92} depthWrite={false} />
    </mesh>
  );
}

export function WifiHeatmapOverlay3D({ floorplan, wifi, lang, labels, top, offsetY = 0 }: Props) {
  const texture = useMemo(() => buildHeatmapTexture(floorplan, wifi), [floorplan, wifi]);
  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  const { minX, maxX, minZ, maxZ } = wifi.grid;
  const spanW = Math.max(0.5, maxX - minX);
  const spanD = Math.max(0.5, maxZ - minZ);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  const activeNodes = useMemo(
    () => wifi.nodes.filter((n) => n.levelIndex === wifi.levelIndex),
    [wifi.nodes, wifi.levelIndex],
  );

  const nodeAccent = (node: WifiNode): string => {
    if (node.backhaul === "fiber") return "#06B6D4";
    if (node.mountType === "ceiling") return "#0066FF";
    if (node.mountType === "wall_86") return "#2563EB";
    if (node.kind === "mesh") return "#7C3AED";
    return "#0066FF";
  };

  const netLabel =
    lang === "en" ? "Weak-Current Box" : lang === "ja" ? "弱電盤" : lang === "zh-Hant" ? "弱電箱" : "弱电箱";
  const netRotY = wifi.networkBox.rotY ?? 0;

  return (
    <group name="wifi-heatmap-overlay-3d">
      {/* 1. Smooth room-clipped 5GHz dBm floor heatmap plane */}
      {texture && (
        <mesh
          name="wifi-heatmap-plane"
          position={[cx, offsetY + (top ? 2.22 : 0.024), cz]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={6}
          raycast={() => null}
        >
          <planeGeometry args={[spanW, spanD]} />
          <meshBasicMaterial
            map={texture}
            transparent
            opacity={top ? 0.56 : 0.52}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}

      {/* 2. Weak-Current Box (弱电箱 NET) recessed flush on entrance solid wall (y = 0.45m) */}
      <group
        name="wifi-weak-current-box"
        position={[wifi.networkBox.x, offsetY + (top ? 2.34 : wifi.networkBox.y), wifi.networkBox.z]}
        rotation={[0, netRotY, 0]}
      >
        {/* Outer recessed trim frame */}
        <mesh position={[0, 0, 0.012]} raycast={() => null} renderOrder={9}>
          <boxGeometry args={[0.26, 0.20, 0.032]} />
          <meshStandardMaterial color="#F3F4F6" roughness={0.35} metalness={0.12} />
        </mesh>
        {/* Violet low-voltage box faceplate */}
        <mesh position={[0, 0, 0.026]} raycast={() => null} renderOrder={9}>
          <boxGeometry args={[0.22, 0.16, 0.012]} />
          <meshBasicMaterial color="#7C3AED" />
        </mesh>
        {/* White front louver / indicator bars */}
        <mesh position={[0, 0.03, 0.034]} raycast={() => null} renderOrder={10}>
          <boxGeometry args={[0.13, 0.018, 0.006]} />
          <meshBasicMaterial color="#FFFFFF" />
        </mesh>
        <mesh position={[0, -0.02, 0.034]} raycast={() => null} renderOrder={10}>
          <boxGeometry args={[0.13, 0.012, 0.006]} />
          <meshBasicMaterial color="#DDD6FE" />
        </mesh>
      </group>
      {labels && (
        <WifiNodeLabel
          layer={labels}
          position={[wifi.networkBox.x, offsetY + (top ? 2.44 : wifi.networkBox.y + 0.34), wifi.networkBox.z]}
          text={netLabel}
          accent="#7C3AED"
          testId="wifi-label-netbox"
        />
      )}

      {/* 3. Strictly Orthogonal Cat6A (purple) / FTTR Optical Fiber (cyan) Backhaul Runs */}
      {wifi.backhaulRuns.map((run) => {
        const col = run.kind === "fiber" ? "#06B6D4" : "#7C3AED";
        const r = run.kind === "fiber" ? 0.011 : 0.015;
        return (
          <group key={run.id} name={run.id}>
            {run.points.slice(1).map((pt, idx) => {
              const prev = run.points[idx];
              const yA = offsetY + (top ? 2.3 : prev.y);
              const yB = offsetY + (top ? 2.3 : pt.y);
              return (
                <group key={`${run.id}-${idx}`}>
                  <CableSegment
                    a={[prev.x, yA, prev.z]}
                    b={[pt.x, yB, pt.z]}
                    color={col}
                    radius={r}
                  />
                  {/* Crisp 90° elbow joint sphere */}
                  {idx < run.points.length - 2 && (
                    <mesh position={[pt.x, yB, pt.z]} raycast={() => null} renderOrder={8}>
                      <sphereGeometry args={[r * 1.18, 8, 8]} />
                      <meshBasicMaterial color={col} transparent opacity={0.94} depthWrite={false} />
                    </mesh>
                  )}
                </group>
              );
            })}
          </group>
        );
      })}

      {/* 4. Active Wi-Fi Nodes: Distinct 3D Architectural Beacons + Floor Projections + Safe DOM Labels */}
      {activeNodes.map((node) => {
        const accent = nodeAccent(node);
        const labelY =
          offsetY +
          (top
            ? 2.46
            : node.mountType === "ceiling"
              ? node.y + 0.16
              : node.mountType === "wall_86"
                ? node.y + 0.30
                : node.y + 0.36);
        const labelText =
          node.mountType === "ceiling"
            ? `${node.shortLabel[lang]} · ${node.y.toFixed(2)}m`
            : node.shortLabel[lang];
        return (
          <group key={node.id}>
            <WifiNodeRipples
              node={node}
              accent={accent}
              offsetY={offsetY}
              top={top}
              topoKey={`${wifi.topology}-${activeNodes.length}`}
            />
            {labels && (
              <WifiNodeLabel
                layer={labels}
                position={[node.x, labelY, node.z]}
                text={labelText}
                accent={accent}
                testId={`wifi-label-${node.id}`}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}
