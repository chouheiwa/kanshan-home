"use client";

// Item #168 (Kujiale Tier 1): 3D/2D Laser Distance Measure Ruler + Auto 4-Way Clearance Lines
// Uses Scene3D's dedicated DOM label projection layer (zero drei <Html> removeChild issues) & 60fps declarative R3F meshes.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  collectSnapTargets,
  computeLaserMeasurement,
  findSnapPoint,
  type ClearanceStatus,
  type FourWayClearanceResult,
  type LaserMeasureLine,
  type SnapResult,
} from "@/lib/home/measure";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { CatalogItem, Floorplan, Lang, Placement, Pt } from "@/lib/home/types";

const ZHIHU_BLUE = "#0066FF";
const CLEARANCE_COLORS: Record<ClearanceStatus, string> = {
  ok: "#38BDF8", // 清淡天蓝：通行顺畅 (>= 550mm)
  warn: "#F59E0B", // 琥珀提醒：过道偏窄 (< 550mm)
  danger: "#EF4444", // 朱红预警：严重局促/碰撞 (< 350mm)
};

function ProjectedPill({
  layer,
  position,
  className,
  primary,
  secondary,
  testId,
}: {
  layer: HTMLDivElement;
  position: [number, number, number];
  className: string;
  primary: string;
  secondary?: string;
  testId?: string;
}) {
  const anchor = useRef<THREE.Group>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const label = document.createElement("div");
    label.className = "scene-label";
    label.hidden = true;
    const pill = document.createElement("div");
    if (testId) pill.dataset.testid = testId;
    label.append(pill);
    layer.append(label);
    wrapRef.current = label;
    pillRef.current = pill;
    last.current = null;
    invalidate();
    return () => {
      wrapRef.current = null;
      pillRef.current = null;
      label.remove();
    };
  }, [layer, testId, invalidate]);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.className = className;
    pill.textContent = "";
    const strong = document.createElement("span");
    strong.className = "kujiale-pill-main";
    strong.textContent = primary;
    pill.append(strong);
    if (secondary) {
      const sub = document.createElement("span");
      sub.className = "kujiale-pill-sub";
      sub.textContent = secondary;
      pill.append(sub);
    }
    invalidate();
  }, [className, primary, secondary, invalidate]);

  useFrame(({ camera, size }) => {
    const label = wrapRef.current;
    if (!label || !anchor.current) return;
    anchor.current.getWorldPosition(projected).project(camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = ((projected.x + 1) * size.width) / 2;
    const y = ((1 - projected.y) * size.height) / 2;
    const prev = last.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) {
      return;
    }
    last.current = { x, y, hidden };
    label.hidden = hidden;
    if (!hidden) label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}

/** Single Zhihu-blue laser dimension beam with perpendicular end ticks and floating mm/m + ΔX/ΔZ badge. */
function LaserBeamMesh({
  line,
  y,
  labels,
  top,
  preview = false,
  index = 0,
}: {
  line: LaserMeasureLine;
  y: number;
  labels: HTMLDivElement;
  top: boolean;
  preview?: boolean;
  index?: number;
}) {
  const len = Math.max(0.01, line.distanceM);
  const color = preview ? "#38BDF8" : ZHIHU_BLUE;
  const tickLen = 0.28;

  return (
    <group name={preview ? "laser-measure-preview" : `laser-measure-${line.id}`}>
      {/* Subtle outer halo beam */}
      <mesh
        position={[line.mid.x, y, line.mid.z]}
        rotation={[0, -line.angleRad, 0]}
        raycast={() => null}
        renderOrder={20}
      >
        <boxGeometry args={[len, 0.012, 0.085]} />
        <meshBasicMaterial color="#60A5FA" transparent opacity={preview ? 0.28 : 0.4} depthWrite={false} depthTest={false} />
      </mesh>
      {/* Crisp core Zhihu-blue laser beam */}
      <mesh
        position={[line.mid.x, y + 0.004, line.mid.z]}
        rotation={[0, -line.angleRad, 0]}
        raycast={() => null}
        renderOrder={21}
      >
        <boxGeometry args={[len, 0.016, 0.034]} />
        <meshBasicMaterial color={color} transparent opacity={preview ? 0.88 : 1} depthWrite={false} depthTest={false} />
      </mesh>
      {/* Perpendicular end-cap ticks & anchor dots at both ends */}
      {[line.a, line.b].map((pt, i) => (
        <group key={i} position={[pt.x, y + 0.005, pt.z]}>
          <mesh rotation={[0, -line.angleRad, 0]} raycast={() => null} renderOrder={21}>
            <boxGeometry args={[0.028, 0.016, tickLen]} />
            <meshBasicMaterial color={color} transparent opacity={0.98} depthWrite={false} depthTest={false} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} raycast={() => null} renderOrder={22}>
            <ringGeometry args={[0.04, 0.085, 20]} />
            <meshBasicMaterial color="#FFFFFF" transparent opacity={0.98} depthWrite={false} depthTest={false} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} raycast={() => null} renderOrder={23}>
            <circleGeometry args={[0.046, 16]} />
            <meshBasicMaterial color={color} transparent opacity={1} depthWrite={false} depthTest={false} />
          </mesh>
        </group>
      ))}
      {line.distanceMm >= 10 && (
        <ProjectedPill
          layer={labels}
          position={[line.mid.x, y + (top ? 0.14 : 0.36), line.mid.z]}
          className={`laser-measure-pill${preview ? " is-preview" : ""}`}
          primary={line.labelPrimary}
          secondary={line.labelDelta}
          testId={preview ? "laser-measure-preview-pill" : `laser-measure-pill-${index}`}
        />
      )}
    </group>
  );
}

/** Magnetic blue crosshair reticle shown while hovering in laser-measure mode. */
function SnapCrosshairMesh({
  snap,
  y,
  labels,
  top,
}: {
  snap: SnapResult;
  y: number;
  labels: HTMLDivElement;
  top: boolean;
}) {
  const color = snap.snapped ? ZHIHU_BLUE : "#38BDF8";
  return (
    <group position={[snap.x, y + 0.012, snap.z]} name="laser-snap-crosshair">
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={24}>
        <ringGeometry args={[0.085, 0.13, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.98} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} raycast={() => null} renderOrder={24}>
        <circleGeometry args={[0.036, 16]} />
        <meshBasicMaterial color="#FFFFFF" transparent opacity={0.98} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh raycast={() => null} renderOrder={24}>
        <boxGeometry args={[0.36, 0.01, 0.02]} />
        <meshBasicMaterial color={color} transparent opacity={0.94} depthWrite={false} depthTest={false} />
      </mesh>
      <mesh raycast={() => null} renderOrder={24}>
        <boxGeometry args={[0.02, 0.01, 0.36]} />
        <meshBasicMaterial color={color} transparent opacity={0.94} depthWrite={false} depthTest={false} />
      </mesh>
      {snap.snapped && snap.label && (
        <ProjectedPill
          layer={labels}
          position={[0, top ? 0.12 : 0.28, 0]}
          className="laser-snap-pill"
          primary={`⊕ ${snap.label}`}
          testId="laser-snap-pill"
        />
      )}
    </group>
  );
}

/** Kujiale-style auto 4-way clearance laser lines around any selected or dragged furniture/cabinet. */
function FourWayClearanceOverlay({
  clearance,
  y,
  labels,
  lang,
  top,
}: {
  clearance: FourWayClearanceResult;
  y: number;
  labels: HTMLDivElement;
  lang: Lang;
  top: boolean;
}) {
  return (
    <group name="four-way-clearance-overlay">
      {clearance.rays.map((ray) => {
        const dx = ray.end.x - ray.start.x;
        const dz = ray.end.z - ray.start.z;
        const len = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx);
        const midX = (ray.start.x + ray.end.x) / 2;
        const midZ = (ray.start.z + ray.end.z) / 2;
        const color = CLEARANCE_COLORS[ray.status];
        const statusClass =
          ray.status === "danger"
            ? "is-danger"
            : ray.status === "warn"
              ? "is-warn"
              : "is-ok";
        const warnPrefix = ray.isWalkwayAlert ? "⚠ " : "";

        return (
          <group key={ray.side}>
            {len > 0.025 && (
              <>
                <mesh
                  position={[midX, y, midZ]}
                  rotation={[0, -ang, 0]}
                  raycast={() => null}
                  renderOrder={18}
                >
                  <boxGeometry args={[len, 0.01, 0.056]} />
                  <meshBasicMaterial color={color} transparent opacity={0.28} depthWrite={false} depthTest={false} />
                </mesh>
                <mesh
                  position={[midX, y + 0.003, midZ]}
                  rotation={[0, -ang, 0]}
                  raycast={() => null}
                  renderOrder={19}
                >
                  <boxGeometry args={[len, 0.014, 0.026]} />
                  <meshBasicMaterial color={color} transparent opacity={0.98} depthWrite={false} depthTest={false} />
                </mesh>
                {[ray.start, ray.end].map((pt, idx) => (
                  <mesh
                    key={idx}
                    position={[pt.x, y + 0.004, pt.z]}
                    rotation={[0, -ang, 0]}
                    raycast={() => null}
                    renderOrder={19}
                  >
                    <boxGeometry args={[0.024, 0.014, 0.24]} />
                    <meshBasicMaterial color={color} transparent opacity={0.98} depthWrite={false} depthTest={false} />
                  </mesh>
                ))}
              </>
            )}
            <ProjectedPill
              layer={labels}
              position={[midX, y + (top ? 0.14 : 0.34), midZ]}
              className={`clearance-pill ${statusClass}`}
              primary={`${warnPrefix}${ray.label[lang]}`}
              secondary={ray.isWalkwayAlert ? (lang === "en" ? "< 550mm" : "过道偏窄 <550mm") : undefined}
              testId={`clearance-pill-${ray.side}`}
            />
          </group>
        );
      })}
    </group>
  );
}

export type LaserMeasureOverlayProps = {
  floorplan: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  cabinets?: CabinetSettings;
  labels: HTMLDivElement;
  lang: Lang;
  offsetY?: number;
  top?: boolean;
  /** Toggle for interactive click-to-measure laser ruler mode */
  measureActive: boolean;
  measureLines: LaserMeasureLine[];
  onAddMeasureLine?: (line: LaserMeasureLine) => void;
  onMeasurePendingChange?: (pending: Pt | null) => void;
  /** Real-time 4-way clearance for currently selected or dragged furniture / cabinet */
  fourWayClearance?: FourWayClearanceResult | null;
};

export function LaserMeasureOverlay3D({
  floorplan,
  placements,
  catalog,
  cabinets,
  labels,
  lang,
  offsetY = 0,
  top = false,
  measureActive,
  measureLines,
  onAddMeasureLine,
  onMeasurePendingChange,
  fourWayClearance,
}: LaserMeasureOverlayProps) {
  const { gl, camera, invalidate } = useThree();
  const [pendingStart, setPendingStart] = useState<Pt | null>(null);
  const [hoverSnap, setHoverSnap] = useState<SnapResult | null>(null);
  const downClientRef = useRef<{ x: number; y: number } | null>(null);
  const pendingRef = useRef<Pt | null>(null);
  pendingRef.current = pendingStart;

  const snapTargets = useMemo(
    () => (measureActive ? collectSnapTargets(floorplan, placements, catalog, cabinets) : []),
    [measureActive, floorplan, placements, catalog, cabinets],
  );

  // Clear pending point when measure mode turns off
  useEffect(() => {
    if (!measureActive) {
      setPendingStart(null);
      setHoverSnap(null);
      onMeasurePendingChange?.(null);
    }
  }, [measureActive, onMeasurePendingChange]);

  // Direct DOM pointer raycast onto mathematical floor plane (y = offsetY) so furniture/walls never occlude laser clicks
  // while preserving smooth OrbitControls dragging (drags > 6px are ignored as camera orbit).
  useEffect(() => {
    if (!measureActive) return;
    const dom = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -offsetY);
    const hit = new THREE.Vector3();

    const projectClientToFloor = (clientX: number, clientY: number): Pt | null => {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      if (!raycaster.ray.intersectPlane(floorPlane, hit)) return null;
      return { x: hit.x, z: hit.z };
    };

    const onMove = (e: PointerEvent) => {
      const pt = projectClientToFloor(e.clientX, e.clientY);
      if (!pt) return;
      setHoverSnap(findSnapPoint(pt, floorplan, snapTargets, 0.28));
      invalidate();
    };
    const onLeave = () => {
      setHoverSnap(null);
      invalidate();
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      downClientRef.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!downClientRef.current) return;
      const moveDist = Math.hypot(e.clientX - downClientRef.current.x, e.clientY - downClientRef.current.y);
      downClientRef.current = null;
      if (moveDist > 6) return; // Orbit drag
      const rawPt = projectClientToFloor(e.clientX, e.clientY);
      if (!rawPt) return;
      const snapped = findSnapPoint(rawPt, floorplan, snapTargets, 0.28);
      const pt: Pt = { x: snapped.x, z: snapped.z };
      const curStart = pendingRef.current;
      if (!curStart) {
        pendingRef.current = pt;
        setPendingStart(pt);
        onMeasurePendingChange?.(pt);
      } else {
        const dist = Math.hypot(pt.x - curStart.x, pt.z - curStart.z);
        if (dist >= 0.03) {
          const line = computeLaserMeasurement(
            curStart,
            pt,
            `lm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          );
          onAddMeasureLine?.(line);
        }
        pendingRef.current = null;
        setPendingStart(null);
        onMeasurePendingChange?.(null);
      }
      invalidate();
    };

    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerleave", onLeave);
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    return () => {
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerleave", onLeave);
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
    };
  }, [measureActive, gl, camera, offsetY, floorplan, snapTargets, onAddMeasureLine, onMeasurePendingChange, invalidate]);

  // ESC cancels pending point first
  useEffect(() => {
    if (!measureActive || !pendingStart) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingStart(null);
        onMeasurePendingChange?.(null);
        invalidate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [measureActive, pendingStart, onMeasurePendingChange, invalidate]);

  const previewLine = useMemo(() => {
    if (!measureActive || !pendingStart || !hoverSnap) return null;
    if (Math.hypot(hoverSnap.x - pendingStart.x, hoverSnap.z - pendingStart.z) < 0.02) return null;
    return computeLaserMeasurement(pendingStart, { x: hoverSnap.x, z: hoverSnap.z }, "preview");
  }, [measureActive, pendingStart, hoverSnap]);

  const y = offsetY + 0.032;

  return (
    <group name="kujiale-measure-and-clearance">
      {/* Pending first anchor beacon */}
      {measureActive && pendingStart && (
        <group position={[pendingStart.x, y + 0.01, pendingStart.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={22}>
            <ringGeometry args={[0.065, 0.115, 24]} />
            <meshBasicMaterial color={ZHIHU_BLUE} transparent opacity={0.98} depthWrite={false} depthTest={false} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} raycast={() => null} renderOrder={23}>
            <circleGeometry args={[0.05, 16]} />
            <meshBasicMaterial color="#FFFFFF" transparent opacity={0.98} depthWrite={false} depthTest={false} />
          </mesh>
        </group>
      )}

      {/* Magnetic snap hover crosshair */}
      {measureActive && hoverSnap && <SnapCrosshairMesh snap={hoverSnap} y={y} labels={labels} top={top} />}

      {/* Live rubber-band preview line */}
      {previewLine && <LaserBeamMesh line={previewLine} y={y} labels={labels} top={top} preview />}

      {/* All committed temporary laser measure lines */}
      {measureLines.map((line, i) => (
        <LaserBeamMesh key={line.id} line={line} y={y} labels={labels} top={top} index={i} />
      ))}

      {/* Auto 4-way real-time clearance laser lines around selected / dragged furniture or cabinet */}
      {fourWayClearance && (
        <FourWayClearanceOverlay
          clearance={fourWayClearance}
          y={offsetY + 0.028}
          labels={labels}
          lang={lang}
          top={top}
        />
      )}
    </group>
  );
}
