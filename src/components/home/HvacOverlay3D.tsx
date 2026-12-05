"use client";

// Item #160: True 3D Central AC Multi-Split / Ducted Renderer + Whole-Home Fresh Air ERV Overlay.
// Renders:
// - Translucent soffit drops, realistic indoor AC fan-coil chassis (sized by room HP/area),
//   side linear supply grilles + cyan airflow arrows, bottom return grilles,
//   highlighted 350×350 mm maintenance access hatches (emerald when clear, pulsing RED when blocked by cabinets),
//   and sloped teal condensate drain pipes.
// - Whole-home ERV host unit (kitchen/balcony/bathroom ceiling) with outdoor intake/exhaust spacing indicator,
//   blue fresh-air supply ducts (round ceiling or flat floor ducts), warm-orange return ducts,
//   and vivid orange 3D beam-crossing / over-beam adapter warning rings.
import { memo, useMemo } from "react";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { CentralAcIndoorUnit, ErvDuctSegment, HvacPlan, P3 } from "@/lib/home/hvac/types";
import type { Lang } from "@/lib/home/types";

const UP = new THREE.Vector3(0, 1, 0);

function tubeTransform(a: P3, b: P3): { pos: [number, number, number]; quat: THREE.Quaternion; len: number } | null {
  const va = new THREE.Vector3(a.x, a.y, a.z);
  const vb = new THREE.Vector3(b.x, b.y, b.z);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  if (len < 0.015) return null;
  const mid = va.add(vb).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  return { pos: [mid.x, mid.y, mid.z], quat, len };
}

function DuctMesh({
  seg,
  color,
  emissive,
}: {
  seg: ErvDuctSegment;
  color: string;
  emissive: string;
}) {
  const tf = useMemo(() => tubeTransform(seg.a, seg.b), [seg.a, seg.b]);
  if (!tf) return null;
  const radius = Math.max(0.032, (seg.diameterMm / 1000) * 0.42);
  if (seg.flat) {
    return (
      <mesh position={tf.pos} quaternion={tf.quat}>
        <boxGeometry args={[radius * 2.4, tf.len, radius * 0.95]} />
        <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={0.32} roughness={0.32} metalness={0.18} />
      </mesh>
    );
  }
  return (
    <mesh position={tf.pos} quaternion={tf.quat}>
      <cylinderGeometry args={[radius, radius, tf.len, 12]} />
      <meshStandardMaterial color={color} emissive={emissive} emissiveIntensity={0.34} roughness={0.3} metalness={0.22} />
    </mesh>
  );
}

function CondensateTube({ a, b }: { a: P3; b: P3 }) {
  const tf = useMemo(() => tubeTransform(a, b), [a, b]);
  if (!tf) return null;
  return (
    <mesh position={tf.pos} quaternion={tf.quat}>
      <cylinderGeometry args={[0.016, 0.016, tf.len, 8]} />
      <meshStandardMaterial color="#0891B2" emissive="#06B6D4" emissiveIntensity={0.38} roughness={0.35} />
    </mesh>
  );
}

function CentralAcUnitMesh({
  unit,
  lang,
  showLabels,
}: {
  unit: CentralAcIndoorUnit;
  lang: Lang;
  showLabels: boolean;
}) {
  const w = unit.widthMm / 1000;
  const d = unit.depthMm / 1000;
  const h = unit.heightMm / 1000;
  const hatchBlocked = unit.accessHatch.blocked;
  const hatchColor = hatchBlocked ? "#EF4444" : "#10B981";

  return (
    <group>
      {/* Translucent soffit drop shell so user sees exact ceiling clearance volume */}
      <mesh position={[unit.soffit.center.x, unit.soffit.center.y, unit.soffit.center.z]} rotation={[0, unit.rotY, 0]}>
        <boxGeometry args={[unit.soffit.widthM, unit.soffit.heightM, unit.soffit.depthM]} />
        <meshStandardMaterial color="#CBD5E1" transparent opacity={0.22} depthWrite={false} roughness={0.5} />
      </mesh>

      {/* Realistic galvanized steel indoor fan-coil chassis */}
      <group position={[unit.center.x, unit.center.y, unit.center.z]} rotation={[0, unit.rotY, 0]}>
        <mesh>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#64748B" emissive="#334155" emissiveIntensity={0.28} metalness={0.62} roughness={0.36} />
        </mesh>
        {/* Top plenum collar */}
        <mesh position={[0, 0, d / 2 + 0.025]}>
          <boxGeometry args={[w * 0.88, h * 0.65, 0.05]} />
          <meshStandardMaterial color="#475569" metalness={0.5} roughness={0.4} />
        </mesh>
        {/* Copper refrigerant stub pair */}
        <mesh position={[w / 2 + 0.05, 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.012, 0.012, 0.1, 8]} />
          <meshStandardMaterial color="#D97706" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[w / 2 + 0.05, -0.025, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.009, 0.009, 0.1, 8]} />
          <meshStandardMaterial color="#B45309" metalness={0.85} roughness={0.25} />
        </mesh>
      </group>

      {/* Side linear supply grille + airflow indicator */}
      <group position={[unit.supplyGrille.center.x, unit.supplyGrille.center.y, unit.supplyGrille.center.z]} rotation={[0, unit.rotY, 0]}>
        <mesh>
          <boxGeometry args={[unit.supplyGrille.widthM, unit.supplyGrille.heightM, 0.024]} />
          <meshStandardMaterial color="#0F172A" roughness={0.45} metalness={0.3} />
        </mesh>
        {/* Airflow cyan louver glow bar */}
        <mesh position={[0, 0, 0.015]}>
          <boxGeometry args={[unit.supplyGrille.widthM * 0.92, 0.026, 0.008]} />
          <meshStandardMaterial color="#38BDF8" emissive="#0EA5E9" emissiveIntensity={0.9} toneMapped={false} />
        </mesh>
        {/* Direct-blow warning cone when blowing directly on bed/sofa */}
        {unit.directBlowTarget && (
          <mesh position={[0, -0.08, 0.45]} rotation={[Math.PI / 2 + 0.18, 0, 0]}>
            <coneGeometry args={[0.24, 0.75, 16, 1, true]} />
            <meshStandardMaterial color="#F59E0B" emissive="#F59E0B" emissiveIntensity={0.55} transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        )}
      </group>

      {/* Bottom return air grille */}
      <mesh
        position={[unit.returnGrille.center.x, unit.returnGrille.center.y, unit.returnGrille.center.z]}
        rotation={[0, unit.rotY, 0]}
      >
        <boxGeometry args={[unit.returnGrille.widthM, 0.016, unit.returnGrille.depthM]} />
        <meshStandardMaterial color="#1E293B" roughness={0.5} metalness={0.35} />
      </mesh>

      {/* Mandatory 350×350 mm Inspection Access Hatch (emerald clear / RED blocked) */}
      <group position={[unit.accessHatch.center.x, unit.accessHatch.center.y, unit.accessHatch.center.z]} rotation={[0, unit.rotY, 0]}>
        <mesh>
          <boxGeometry args={[unit.accessHatch.sizeM, 0.02, unit.accessHatch.sizeM]} />
          <meshStandardMaterial
            color={hatchColor}
            emissive={hatchColor}
            emissiveIntensity={hatchBlocked ? 1.15 : 0.72}
            transparent
            opacity={hatchBlocked ? 0.78 : 0.48}
            toneMapped={false}
          />
        </mesh>
        {/* Crisp outer frame */}
        <mesh position={[0, -0.014, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[unit.accessHatch.sizeM * 0.44, unit.accessHatch.sizeM * 0.56, 4]} />
          <meshStandardMaterial color={hatchColor} emissive={hatchColor} emissiveIntensity={1.1} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        {showLabels && (
          <Html center distanceFactor={9} zIndexRange={[8, 0]} position={[0, -0.14, 0]} style={{ pointerEvents: "none" }}>
            <div
              style={{
                background: hatchBlocked ? "rgba(185,28,28,0.92)" : "rgba(15,23,42,0.84)",
                color: "#fff",
                padding: "2px 6px",
                borderRadius: 5,
                fontSize: 10,
                fontWeight: 600,
                whiteSpace: "nowrap",
                border: `1px solid ${hatchColor}`,
                boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
              }}
            >
              {hatchBlocked
                ? (lang === "en" ? "⚠ Hatch 350×350 BLOCKED" : "⚠ 检修口被柜遮挡!")
                : (lang === "en" ? `${unit.hp}P AC · Hatch 350×350` : `${unit.hp}P 内机 · 检修口 350×350`)}
            </div>
          </Html>
        )}
      </group>

      {/* Sloped condensate drainage piping */}
      {unit.condensateSegments.map((seg, i) => (
        <CondensateTube key={`${unit.id}-cond-${i}`} a={seg.a} b={seg.b} />
      ))}
    </group>
  );
}

export const HvacOverlay3D = memo(function HvacOverlay3D({
  hvac,
  lang,
  offsetY = 0,
  showLabels = true,
}: {
  hvac: HvacPlan;
  lang: Lang;
  offsetY?: number;
  showLabels?: boolean;
}) {
  if (!hvac.isCentralAc && !hvac.erv.enabled) return null;
  const { erv } = hvac;

  return (
    <group position={[0, offsetY, 0]} name="hvac-erv-overlay-3d">
      {/* 1. Central AC Indoor Units, Soffits, Grilles, 350×350 Inspection Hatches & Condensate Pipes */}
      {hvac.acUnits.map((unit) => (
        <CentralAcUnitMesh key={unit.id} unit={unit} lang={lang} showLabels={showLabels} />
      ))}

      {/* 2. Whole-Home ERV Fresh Air Host, Blue Supply Ducts, Warm Orange Return Ducts & Beam-Crossing Rings */}
      {erv.enabled && erv.host && (
        <group>
          {/* ERV Heat-Recovery Host Machine */}
          <group position={[erv.host.center.x, erv.host.center.y, erv.host.center.z]} rotation={[0, erv.host.rotY, 0]}>
            <mesh>
              <boxGeometry args={[erv.host.widthM, erv.host.heightM, erv.host.depthM]} />
              <meshStandardMaterial color="#E2E8F0" emissive="#0F766E" emissiveIntensity={0.28} metalness={0.42} roughness={0.32} />
            </mesh>
            {/* Enthalpy core accent strip */}
            <mesh position={[0, 0, erv.host.depthM / 2 + 0.008]}>
              <boxGeometry args={[erv.host.widthM * 0.85, 0.045, 0.012]} />
              <meshStandardMaterial color="#0EA5E9" emissive="#0284C7" emissiveIntensity={0.8} toneMapped={false} />
            </mesh>
            {showLabels && (
              <Html center distanceFactor={10} zIndexRange={[8, 0]} position={[0, -0.22, 0]} style={{ pointerEvents: "none" }}>
                <div
                  style={{
                    background: "rgba(15,118,110,0.92)",
                    color: "#fff",
                    padding: "2px 7px",
                    borderRadius: 5,
                    fontSize: 10,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    border: "1px solid #5EEAD4",
                  }}
                >
                  {lang === "en"
                    ? `ERV Host ${erv.airflowM3h} m³/h`
                    : `新风 ERV 主机 ${erv.airflowM3h} m³/h`}
                </div>
              </Html>
            )}
          </group>

          {/* Outdoor intake (blue) & exhaust (orange) stubs */}
          <DuctMesh
            seg={{ a: erv.host.center, b: erv.host.outdoorIntake, diameterMm: 160, kind: "supply" }}
            color="#0284C7"
            emissive="#0369A1"
          />
          <DuctMesh
            seg={{ a: erv.host.center, b: erv.host.outdoorExhaust, diameterMm: 160, kind: "return" }}
            color="#EA580C"
            emissive="#C2410C"
          />

          {/* Blue Fresh-Air Supply Trunk & Branches */}
          {erv.supplySegments.map((seg, idx) => (
            <DuctMesh key={`erv-sup-seg-${idx}`} seg={seg} color="#0EA5E9" emissive="#0284C7" />
          ))}

          {/* Warm Orange Return / Exhaust Ducts */}
          {erv.returnSegments.map((seg, idx) => (
            <DuctMesh key={`erv-ret-seg-${idx}`} seg={seg} color="#FB923C" emissive="#EA580C" />
          ))}

          {/* Room Supply & Return Air Diffuser Terminals */}
          {erv.terminals
            .filter((t) => t.kind === "supply" || t.kind === "return")
            .map((term) => {
              const isSup = term.kind === "supply";
              const col = isSup ? "#0284C7" : "#F97316";
              return (
                <group key={term.id} position={[term.at.x, term.at.y - (term.mount === "ceiling" ? 0.05 : -0.02), term.at.z]}>
                  <mesh>
                    <cylinderGeometry args={[0.095, 0.085, 0.024, 20]} />
                    <meshStandardMaterial color="#F8FAFC" roughness={0.35} />
                  </mesh>
                  <mesh position={[0, -0.014, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <torusGeometry args={[0.068, 0.012, 8, 20]} />
                    <meshStandardMaterial color={col} emissive={col} emissiveIntensity={0.85} toneMapped={false} />
                  </mesh>
                </group>
              );
            })}

          {/* 3D Orange Beam-Crossing / Over-Beam Adapter Warning Rings */}
          {erv.beamCrossings.map((bc) => (
            <group key={bc.id} position={[bc.at.x, bc.at.y, bc.at.z]}>
              <mesh rotation={[0, Math.PI / 4, 0]}>
                <torusGeometry args={[0.145, 0.024, 12, 24]} />
                <meshStandardMaterial color="#F97316" emissive="#F97316" emissiveIntensity={1.15} toneMapped={false} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.145, 0.014, 10, 24]} />
                <meshStandardMaterial color="#FDBA74" emissive="#F59E0B" emissiveIntensity={0.95} toneMapped={false} />
              </mesh>
              {showLabels && (
                <Html center distanceFactor={10} zIndexRange={[8, 0]} position={[0, 0.22, 0]} style={{ pointerEvents: "none" }}>
                  <div
                    style={{
                      background: "rgba(194,65,12,0.92)",
                      color: "#fff",
                      padding: "2px 6px",
                      borderRadius: 5,
                      fontSize: 9.5,
                      fontWeight: 600,
                      whiteSpace: "nowrap",
                      border: "1px solid #FDBA74",
                    }}
                  >
                    {bc.adapterType === "over_beam_adapter"
                      ? (lang === "en" ? "⚠ Over-Beam Adapter" : "⚠ 过梁器节点")
                      : (lang === "en" ? `⚠ Beam Core Ø${bc.diameterMm}` : `⚠ 穿梁 Ø${bc.diameterMm}`)}
                  </div>
                </Html>
              )}
            </group>
          ))}
        </group>
      )}

      {/* 3. Red 3D Collision Beacons for Cross-Duct Headroom & Ceiling Drop Shortfalls */}
      {hvac.collisions
        .filter((c) => c.severity === "risk" && c.code !== "ac_hatch_blocked")
        .map((c) => (
          <group key={c.id} position={[c.at.x, c.at.y - 0.12, c.at.z]}>
            <mesh>
              <sphereGeometry args={[0.075, 16, 16]} />
              <meshStandardMaterial color="#EF4444" emissive="#EF4444" emissiveIntensity={1.25} toneMapped={false} />
            </mesh>
          </group>
        ))}
    </group>
  );
});
