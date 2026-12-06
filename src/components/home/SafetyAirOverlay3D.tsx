"use client";

// Item #161 Wave 3: 3D Whole-Home Child Safety Beacons + 3D Air Quality (HCHO / TVOC) Per-Room Heatmap & Badges.
// Uses Scene3D's dedicated DOM label layer (zero drei <Html> unmount removeChild risk).
import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { AirQualitySummary, RoomAirStatus } from "@/lib/home/airQuality";
import type { PetAuditCheck } from "@/lib/home/petHome";
import type { WholeHomeSafetyCheck } from "@/lib/home/wholeHomeChildSafety";
import type { Floorplan, Lang, Pt } from "@/lib/home/types";

const SAFETY_COLOR = {
  pass: "#059669",
  warn: "#D97706",
  risk: "#DC2626",
} as const;

const AIR_COLOR: Record<RoomAirStatus, string> = {
  pass: "#10B981",
  caution: "#F59E0B",
  fail: "#EF4444",
  untested: "#94A3B8",
};

function FloatingDomBadge({
  layer,
  position,
  className,
  title,
  sub,
  color,
  active,
  testId,
}: {
  layer: HTMLDivElement;
  position: [number, number, number];
  className: string;
  title: string;
  sub?: string;
  color: string;
  active?: boolean;
  testId?: string;
}) {
  const anchor = useRef<THREE.Group>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const wrap = document.createElement("div");
    wrap.className = "scene-label";
    wrap.hidden = true;
    const card = document.createElement("div");
    if (testId) card.dataset.testid = testId;
    wrap.append(card);
    layer.append(wrap);
    wrapRef.current = wrap;
    cardRef.current = card;
    last.current = null;
    invalidate();
    return () => {
      wrapRef.current = null;
      cardRef.current = null;
      wrap.remove();
    };
  }, [layer, testId, invalidate]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    card.className = `${className}${active ? " is-active" : ""}`;
    card.style.borderColor = color;
    card.textContent = "";

    const dot = document.createElement("i");
    dot.className = "sa3d-dot";
    dot.style.background = color;
    card.append(dot);

    const copy = document.createElement("span");
    copy.className = "sa3d-copy";
    const strong = document.createElement("strong");
    strong.textContent = title;
    copy.append(strong);
    if (sub) {
      const small = document.createElement("small");
      small.textContent = sub;
      copy.append(small);
    }
    card.append(copy);
    invalidate();
  }, [className, title, sub, color, active, invalidate]);

  useFrame(({ camera, size }) => {
    const wrap = wrapRef.current;
    if (!wrap || !anchor.current) return;
    anchor.current.getWorldPosition(projected).project(camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = ((projected.x + 1) * size.width) / 2;
    const y = ((1 - projected.y) * size.height) / 2;
    const prev = last.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) {
      return;
    }
    last.current = { x, y, hidden };
    wrap.hidden = hidden;
    if (!hidden) wrap.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}

function PulsingSafetyBeacon({
  check,
  active,
  offsetY,
  labels,
  lang,
  prefix = "safety",
}: {
  check: Pick<WholeHomeSafetyCheck, "id" | "status" | "title" | "roomName" | "focus3D"> | Pick<PetAuditCheck, "id" | "status" | "title" | "roomName" | "focus3D">;
  active: boolean;
  offsetY: number;
  labels: HTMLDivElement;
  lang: Lang;
  prefix?: "safety" | "pet";
}) {
  const ringRef = useRef<THREE.Mesh>(null);
  const color = SAFETY_COLOR[check.status];
  const { x, y, z } = check.focus3D;

  useFrame((state) => {
    if (!ringRef.current) return;
    const t = state.clock.getElapsedTime();
    const s = active ? 1 + Math.sin(t * 4.2) * 0.22 : 1 + Math.sin(t * 2.4) * 0.08;
    ringRef.current.scale.set(s, s, 1);
    if (active) state.invalidate();
  });

  return (
    <group name={`${prefix}-beacon-${check.id}`} position={[x, offsetY, z]}>
      {/* Concentric floor target ring */}
      <mesh ref={ringRef} position={[0, 0.032, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[active ? 0.2 : 0.14, active ? 0.32 : 0.22, 32]} />
        <meshBasicMaterial color={color} transparent opacity={active ? 0.88 : 0.55} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      {/* Vertical beacon stem */}
      <mesh position={[0, y * 0.5, 0]} raycast={() => null}>
        <cylinderGeometry args={[0.012, 0.012, Math.max(0.3, y), 10]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 1.2 : 0.45} transparent opacity={0.8} />
      </mesh>
      {/* Floating glowing marker sphere */}
      <mesh position={[0, y, 0]} raycast={() => null}>
        <sphereGeometry args={[active ? 0.09 : 0.065, 18, 18]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 1.5 : 0.75} roughness={0.25} />
      </mesh>
      {/* Only show floating pill when NOT active, because FocusSpotlight3D renders the active dark callout pill */}
      {!active && (
        <FloatingDomBadge
          layer={labels}
          position={[0, y + 0.28, 0]}
          className={`sa3d-badge ${prefix}`}
          title={check.title[lang]}
          sub={check.roomName[lang]}
          color={color}
          active={false}
          testId={`${prefix}-3d-badge-${check.id}`}
        />
      )}
    </group>
  );
}

function buildFloorShape(polygon: Pt[]): THREE.Shape {
  const shape = new THREE.Shape();
  polygon.forEach((p, idx) => {
    // ShapeGeometry lies in XY; when rotated -PI/2 around X, local Y maps to -Z, so use -p.z
    if (idx === 0) shape.moveTo(p.x, -p.z);
    else shape.lineTo(p.x, -p.z);
  });
  shape.closePath();
  return shape;
}

function AirRoomOverlayMesh({
  polygon,
  color,
  active,
  offsetY,
}: {
  polygon: Pt[];
  color: string;
  active: boolean;
  offsetY: number;
}) {
  const geom = useMemo(() => new THREE.ShapeGeometry(buildFloorShape(polygon)), [polygon]);
  return (
    <mesh geometry={geom} position={[0, offsetY + 0.026, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <meshBasicMaterial
        color={color}
        transparent
        opacity={active ? 0.34 : 0.2}
        side={THREE.DoubleSide}
        depthWrite={false}
      />
    </mesh>
  );
}

export type SafetyAirOverlay3DProps = {
  fp: Floorplan;
  lang: Lang;
  labels: HTMLDivElement;
  offsetY?: number;
  showSafetyBeacons?: boolean;
  safetyChecks?: WholeHomeSafetyCheck[];
  activeSafetyId?: string | null;
  showPetBeacons?: boolean;
  petAuditChecks?: PetAuditCheck[];
  activePetAuditId?: string | null;
  showAirOverlay?: boolean;
  airSummary?: AirQualitySummary | null;
  activeAirRoomId?: string | null;
};

export function SafetyAirOverlay3D({
  fp,
  lang,
  labels,
  offsetY = 0,
  showSafetyBeacons = false,
  safetyChecks = [],
  activeSafetyId = null,
  showPetBeacons = false,
  petAuditChecks = [],
  activePetAuditId = null,
  showAirOverlay = false,
  airSummary = null,
  activeAirRoomId = null,
}: SafetyAirOverlay3DProps) {
  const roomMap = useMemo(() => new Map(fp.rooms.map((r) => [r.id, r])), [fp.rooms]);

  return (
    <group name="safety-air-overlay-3d">
      {showSafetyBeacons &&
        safetyChecks.map((chk) => (
          <PulsingSafetyBeacon
            key={chk.id}
            check={chk}
            active={activeSafetyId === chk.id}
            offsetY={offsetY}
            labels={labels}
            lang={lang}
            prefix="safety"
          />
        ))}

      {showPetBeacons &&
        petAuditChecks.map((chk) => (
          <PulsingSafetyBeacon
            key={chk.id}
            check={chk}
            active={activePetAuditId === chk.id}
            offsetY={offsetY}
            labels={labels}
            lang={lang}
            prefix="pet"
          />
        ))}

      {showAirOverlay &&
        airSummary?.rooms.map((rSum) => {
          const room = roomMap.get(rSum.roomId);
          if (!room || room.polygon.length < 3) return null;
          const active = activeAirRoomId === rSum.roomId;
          // Show floor tint + badge only for tested rooms or the actively focused room so the 3D view stays clean
          if (!rSum.latest && !active) return null;
          const color = AIR_COLOR[rSum.status];
          const sub = rSum.latest
            ? `HCHO ${rSum.latest.hchoMgM3.toFixed(3)} · TVOC ${rSum.latest.tvocMgM3.toFixed(2)}`
            : rSum.statusLabel[lang];
          return (
            <group key={rSum.roomId} name={`air-room-${rSum.roomId}`}>
              <AirRoomOverlayMesh polygon={room.polygon} color={color} active={active} offsetY={offsetY} />
              <FloatingDomBadge
                layer={labels}
                position={[rSum.center3D.x, offsetY + 1.25, rSum.center3D.z]}
                className="sa3d-badge air"
                title={`${rSum.roomName[lang]} · ${rSum.statusLabel[lang]}`}
                sub={sub}
                color={color}
                active={active}
                testId={`air-3d-badge-${rSum.roomId}`}
              />
            </group>
          );
        })}
    </group>
  );
}

export default SafetyAirOverlay3D;
