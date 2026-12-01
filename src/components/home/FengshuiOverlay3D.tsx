"use client";

// 格局风水 2D/3D 叠层：冲线虚线带 + 方向箭锥 + 明财位翠金光环信标 + 地面指北标。
// 仅在 showFengshuiOverlay 激活时挂载；所有几何/材质走 R3F JSX 声明式创建，卸载即自动 dispose（零泄漏）。
import { useMemo } from "react";
import { Html } from "@react-three/drei";
import type { FengshuiReport } from "@/lib/home/fengshui";
import type { Lang, Pt } from "@/lib/home/types";
import { T } from "./i18n";

const COLORS = {
  warning: "#D97706",
  advisory: "#F59E0B",
  good: "#059669",
  wealth: "#059669",
  wealthGold: "#D9A441",
  north: "#2563EB",
};

type Props = {
  report: FengshuiReport;
  activeFindingId?: string | null;
  lang: Lang;
  /** 2D 顶视模式：贴地扁平虚线；3D 模式：抬升至视线高度的管线 */
  top?: boolean;
  offsetY?: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

function dashSegments(a: Pt, b: Pt, dash = 0.22, gap = 0.14): { mid: Pt; len: number; ang: number }[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const total = Math.hypot(dx, dz);
  if (total < 0.05) return [];
  const ang = Math.atan2(dz, dx);
  const out: { mid: Pt; len: number; ang: number }[] = [];
  for (let t = 0; t < total; t += dash + gap) {
    const l = Math.min(dash, total - t);
    if (l < 0.04) break;
    out.push({ mid: { x: a.x + (dx * (t + l / 2)) / total, z: a.z + (dz * (t + l / 2)) / total }, len: l, ang });
  }
  return out;
}

export function FengshuiOverlay3D({ report, activeFindingId, lang, top, offsetY = 0, bounds }: Props) {
  const y = offsetY + (top ? 0.045 : 1.12);
  const t = (k: keyof typeof T) => T[k][lang];

  const lines = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "line" && f.severity !== "good")
        .map((f) => {
          const ov = f.overlay as { kind: "line"; a: Pt; b: Pt };
          const active = f.id === activeFindingId;
          const color = COLORS[f.severity];
          const dx = ov.b.x - ov.a.x;
          const dz = ov.b.z - ov.a.z;
          const total = Math.hypot(dx, dz) || 1;
          const chevrons: { p: Pt; ang: number }[] = [];
          if (!top) {
            for (let s = 0.6; s < total - 0.3; s += 0.9) {
              chevrons.push({ p: { x: ov.a.x + (dx * s) / total, z: ov.a.z + (dz * s) / total }, ang: Math.atan2(dx, dz) });
            }
          }
          return { id: f.id, active, color, dashes: dashSegments(ov.a, ov.b, active ? 0.3 : 0.22, active ? 0.12 : 0.14), chevrons, width: active ? 0.055 : 0.035 };
        }),
    [report, activeFindingId, top],
  );

  const zones = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "zone")
        .map((f) => ({ id: f.id, ov: f.overlay as { kind: "zone"; a: Pt; w: number; d: number; rot: number }, active: f.id === activeFindingId, color: COLORS[f.severity] })),
    [report, activeFindingId],
  );

  const points = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "point" && f.ruleId !== "wealth_corner_spot")
        .map((f) => ({ id: f.id, ov: f.overlay as { kind: "point"; a: Pt; radius: number }, active: f.id === activeFindingId, color: COLORS[f.severity] })),
    [report, activeFindingId],
  );

  const wc = report.wealthCorner;
  const northRad = (report.compass.northDeg * Math.PI) / 180;
  const northPos: [number, number, number] = [bounds.minX - 0.55, offsetY + 0.03, bounds.minZ - 0.55];

  return (
    <group name="fengshui-overlay">
      {/* 冲线虚线带 */}
      {lines.map((l) => (
        <group key={l.id}>
          {l.dashes.map((d, i) => (
            <mesh key={i} position={[d.mid.x, y, d.mid.z]} rotation={[0, -d.ang, 0]}>
              <boxGeometry args={[d.len, top ? 0.012 : 0.03, l.width]} />
              <meshBasicMaterial color={l.color} transparent opacity={l.active ? 0.98 : 0.72} depthWrite={false} />
            </mesh>
          ))}
          {l.chevrons.map((c, i) => (
            <mesh key={`c${i}`} position={[c.p.x, y, c.p.z]} rotation={[Math.PI / 2, 0, -c.ang]}>
              <coneGeometry args={[l.active ? 0.075 : 0.055, 0.16, 4]} />
              <meshBasicMaterial color={l.color} transparent opacity={l.active ? 1 : 0.8} depthWrite={false} />
            </mesh>
          ))}
        </group>
      ))}

      {/* 沙发背后等区域高亮 */}
      {zones.map((z) => (
        <mesh key={z.id} position={[z.ov.a.x, offsetY + 0.03, z.ov.a.z]} rotation={[0, (z.ov.rot * Math.PI) / 180, 0]}>
          <boxGeometry args={[z.ov.w, 0.015, z.ov.d]} />
          <meshBasicMaterial color={z.color} transparent opacity={z.active ? 0.4 : 0.22} depthWrite={false} />
        </mesh>
      ))}

      {/* 床头/沙发靠背点位环 */}
      {points.map((p) => (
        <mesh key={p.id} position={[p.ov.a.x, offsetY + 0.035, p.ov.a.z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[p.ov.radius * (p.active ? 0.8 : 0.62), p.ov.radius, 40]} />
          <meshBasicMaterial color={p.color} transparent opacity={p.active ? 0.9 : 0.55} depthWrite={false} />
        </mesh>
      ))}

      {/* 明财位：翠金双层光环 + 悬浮信标 */}
      {wc && (
        <group position={[wc.x, offsetY, wc.z]}>
          <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.3, 0.4, 48]} />
            <meshBasicMaterial color={COLORS.wealth} transparent opacity={0.85} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.42, 0.46, 48]} />
            <meshBasicMaterial color={COLORS.wealthGold} transparent opacity={0.6} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.28, 40]} />
            <meshBasicMaterial color={COLORS.wealth} transparent opacity={0.14} depthWrite={false} />
          </mesh>
          {!top && (
            <>
              <mesh position={[0, 0.62, 0]}>
                <cylinderGeometry args={[0.016, 0.016, 1.2, 10]} />
                <meshBasicMaterial color={COLORS.wealthGold} transparent opacity={0.5} depthWrite={false} />
              </mesh>
              <mesh position={[0, 1.26, 0]}>
                <sphereGeometry args={[0.06, 20, 16]} />
                <meshStandardMaterial color={COLORS.wealthGold} emissive={COLORS.wealthGold} emissiveIntensity={1.4} roughness={0.3} />
              </mesh>
            </>
          )}
          <Html position={[0, top ? 0.1 : 1.42, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="fs-wealth-badge" data-testid="fs-wealth-badge">
              <i aria-hidden="true" />
              {t("fsWealth")}
            </div>
          </Html>
        </group>
      )}

      {/* 地面指北标（随 northDeg 旋转） */}
      <group position={northPos} rotation={[0, -northRad, 0]}>
        <mesh position={[0, 0.01, 0.18]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.05, 0.36]} />
          <meshBasicMaterial color={COLORS.north} transparent opacity={0.75} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.012, -0.08]} rotation={[-Math.PI / 2, 0, Math.PI / 2]}>
          <circleGeometry args={[0.12, 3]} />
          <meshBasicMaterial color={COLORS.north} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <Html position={[0, 0.05, -0.3]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="fs-north-badge">N</div>
        </Html>
      </group>
    </group>
  );
}