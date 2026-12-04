"use client";

// 3D 5GHz Wi-Fi Signal Heatmap & Whole-Home Networking Overlay (Item #139):
// - Bilinear-interpolated CanvasTexture strictly clipped to interior room polygons (0 exterior bleed, 0 Z-fighting)
// - Semantic signal ramp: Emerald (#10B981, -35..-62 dBm) → Amber (#F59E0B, -63..-72 dBm) → Coral Red (#EF4444, < -73 dBm)
// - Animated concentric translucent Wi-Fi ripple rings + sleek 3D node beacons
// - Crisp purple (Cat6A) / cyan (FTTR optical fiber) backhaul cable runs from Weak-Current Box (弱电箱) to every AP/Mesh node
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

/** Concentric animated Wi-Fi signal ripple rings around an active router / AP / Mesh / FTTR node */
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
    // Run smooth ripple burst for 3.2s after toggling or switching topology, then settle calmly for demand-loop efficiency
    if (elapsedRef.current < 3.2 && !prefersReducedMotion()) {
      elapsedRef.current += Math.min(delta, 0.05);
      const t1 = (elapsedRef.current * 0.65) % 1;
      const t2 = (elapsedRef.current * 0.65 + 0.5) % 1;
      if (pulse1Ref.current && mat1Ref.current) {
        const s = 0.45 + t1 * 1.45;
        pulse1Ref.current.scale.set(s, s, 1);
        mat1Ref.current.opacity = Math.max(0.06, (1 - t1) * 0.68);
      }
      if (pulse2Ref.current && mat2Ref.current) {
        const s = 0.45 + t2 * 1.45;
        pulse2Ref.current.scale.set(s, s, 1);
        mat2Ref.current.opacity = Math.max(0.06, (1 - t2) * 0.68);
      }
      state.invalidate();
    } else {
      if (pulse1Ref.current && mat1Ref.current) {
        pulse1Ref.current.scale.set(0.95, 0.95, 1);
        mat1Ref.current.opacity = 0.42;
      }
      if (pulse2Ref.current && mat2Ref.current) {
        pulse2Ref.current.scale.set(1.55, 1.55, 1);
        mat2Ref.current.opacity = 0.24;
      }
    }
  });

  const floorRingY = offsetY + (top ? 2.28 : 0.045);
  const beaconY = offsetY + (top ? 2.34 : node.kind === "ceiling_ap" ? Math.min(node.y, 2.35) : Math.max(0.45, node.y));

  return (
    <group name={`wifi-node-${node.id}`}>
      {/* Concentric floor ripple rings */}
      <group position={[node.x, floorRingY, node.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <mesh raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.16, 0.22, 32]} />
          <meshBasicMaterial color={accent} transparent opacity={0.86} depthWrite={false} />
        </mesh>
        <mesh ref={pulse1Ref} raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.38, 0.43, 40]} />
          <meshBasicMaterial ref={mat1Ref} color={accent} transparent opacity={0.42} depthWrite={false} />
        </mesh>
        <mesh ref={pulse2Ref} raycast={() => null} renderOrder={7}>
          <ringGeometry args={[0.56, 0.60, 44]} />
          <meshBasicMaterial ref={mat2Ref} color={accent} transparent opacity={0.24} depthWrite={false} />
        </mesh>
      </group>

      {/* Sleek 3D architectural node beacon */}
      <group position={[node.x, beaconY, node.z]}>
        {node.kind === "ceiling_ap" ? (
          <>
            <mesh raycast={() => null} renderOrder={9}>
              <cylinderGeometry args={[0.14, 0.13, 0.036, 24]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.3} metalness={0.08} />
            </mesh>
            <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
              <torusGeometry args={[0.075, 0.009, 8, 24]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </>
        ) : node.kind === "wall_ap" || node.kind === "fttr_sub" ? (
          <>
            <mesh raycast={() => null} renderOrder={9}>
              <boxGeometry args={[0.13, 0.13, 0.04]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.3} metalness={0.08} />
            </mesh>
            <mesh position={[0, 0.03, 0.022]} raycast={() => null} renderOrder={10}>
              <boxGeometry args={[0.075, 0.014, 0.008]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </>
        ) : (
          <>
            <mesh raycast={() => null} renderOrder={9}>
              <cylinderGeometry args={[0.095, 0.115, 0.22, 20]} />
              <meshStandardMaterial color="#FFFFFF" roughness={0.28} metalness={0.06} />
            </mesh>
            <mesh position={[0, 0.112, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
              <torusGeometry args={[0.075, 0.011, 8, 24]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </>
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

  if (len < 0.02) return null;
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
    if (node.kind === "ceiling_ap" || node.kind === "wall_ap") return "#0066FF";
    if (node.kind === "mesh") return "#7C3AED";
    return "#0066FF";
  };

  const netLabel =
    lang === "en" ? "NET Box" : lang === "ja" ? "弱電盤" : lang === "zh-Hant" ? "弱電箱" : "弱电箱";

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

      {/* 2. Weak-Current Box (弱电箱 NET) origin marker */}
      <group position={[wifi.networkBox.x, offsetY + (top ? 2.34 : 0.58), wifi.networkBox.z]}>
        <mesh raycast={() => null} renderOrder={9}>
          <boxGeometry args={[0.18, 0.14, 0.08]} />
          <meshBasicMaterial color="#7C3AED" />
        </mesh>
        <mesh position={[0, 0, 0.044]} raycast={() => null} renderOrder={10}>
          <boxGeometry args={[0.12, 0.025, 0.01]} />
          <meshBasicMaterial color="#FFFFFF" />
        </mesh>
      </group>
      {labels && (
        <WifiNodeLabel
          layer={labels}
          position={[wifi.networkBox.x, offsetY + (top ? 2.42 : 0.92), wifi.networkBox.z]}
          text={netLabel}
          accent="#7C3AED"
          testId="wifi-label-netbox"
        />
      )}

      {/* 3. Cat6A (purple) / FTTR Optical Fiber (cyan) Backhaul Cable Runs from Weak-Current Box */}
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
                <CableSegment
                  key={`${run.id}-${idx}`}
                  a={[prev.x, yA, prev.z]}
                  b={[pt.x, yB, pt.z]}
                  color={col}
                  radius={r}
                />
              );
            })}
          </group>
        );
      })}

      {/* 4. Active Wi-Fi Nodes: Animated Concentric Ripple Rings + 3D Beacons + Safe DOM Labels */}
      {activeNodes.map((node) => {
        const accent = nodeAccent(node);
        const labelY =
          offsetY +
          (top
            ? 2.44
            : node.kind === "ceiling_ap"
              ? Math.min(node.y, 2.38) + 0.16
              : Math.max(0.75, node.y + 0.34));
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
                text={node.shortLabel[lang]}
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
