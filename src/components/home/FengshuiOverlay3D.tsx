"use client";

// 格局风水 2D/3D 叠层：
// - 冲线虚线带 + 方向箭锥（2D 抬升至 2.25m 避免被床/沙发遮挡；3D 1.12m）
// - 床头/沙发靠背实墙靠山色带（严格位于室内床头/靠背正上方，零外墙穿模、零埋入床体）
// - 明财位翠金双层紧致光环（r=0.30m，零墙体穿模；已有绿植时悬浮树冠上方 1.75m，不插杆穿树）
// - 入户门 3D 蓝青箭头与门框标记 + 前景地面指北标
// - 所有浮标走 Scene3D 专用 DOM 标签层（零 drei <Html> 卸载 removeChild 风险）
import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { FengshuiReport } from "@/lib/home/fengshui";
import type { Lang, Pt } from "@/lib/home/types";
import { T } from "./i18n";

const COLORS = {
  warning: "#D97706",
  advisory: "#F59E0B",
  good: "#059669",
  wealth: "#059669",
  wealthGold: "#D9A441",
  entry: "#2563EB",
  north: "#2563EB",
};

type Props = {
  report: FengshuiReport;
  activeFindingId?: string | null;
  lang: Lang;
  /** Scene3D 的安全 DOM 标签层（替代 drei <Html> 防止卸载 removeChild 异常） */
  labels: HTMLDivElement;
  /** 2D 顶视模式 vs 3D 透视模式 */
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

/** 安全 3D→屏幕投影标签：挂载至 Scene3D 专用 labels 层，卸载时干净移除 */
function OverlayLabel({
  layer,
  position,
  className,
  text,
  testId,
  dot,
  dimmed,
}: {
  layer: HTMLDivElement;
  position: [number, number, number];
  className: string;
  text: string;
  testId?: string;
  dot?: boolean;
  dimmed?: boolean;
}) {
  const anchor = useRef<THREE.Group>(null);
  const element = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const wrap = document.createElement("div");
    wrap.className = "scene-label";
    wrap.hidden = true;
    const el = document.createElement("div");
    if (testId) el.dataset.testid = testId;
    wrap.append(el);
    layer.append(wrap);
    element.current = wrap;
    badge.current = el;
    last.current = null;
    invalidate();
    return () => {
      element.current = null;
      badge.current = null;
      wrap.remove();
    };
  }, [layer, testId, invalidate]);

  useLayoutEffect(() => {
    const el = badge.current;
    if (!el) return;
    el.className = dimmed ? `${className} is-dimmed` : className;
    el.textContent = "";
    if (dot) {
      const icon = document.createElement("i");
      icon.setAttribute("aria-hidden", "true");
      el.append(icon);
    }
    el.append(document.createTextNode(text));
    invalidate();
  }, [className, text, dot, dimmed, invalidate]);

  useFrame(({ camera, size }) => {
    const wrap = element.current;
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

export function FengshuiOverlay3D({ report, activeFindingId, lang, labels, top, offsetY = 0, bounds }: Props) {
  // 2D 顶视模式抬升至 2.25m（高于家具、低于顶板），彻底避免被床体/沙发遮挡
  const lineY = offsetY + (top ? 2.25 : 1.12);
  const t = (k: keyof typeof T) => T[k][lang];
  const hasActive = Boolean(activeFindingId);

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
            for (let s = 0.55; s < total - 0.25; s += 0.85) {
              chevrons.push({ p: { x: ov.a.x + (dx * s) / total, z: ov.a.z + (dz * s) / total }, ang: Math.atan2(dx, dz) });
            }
          }
          return {
            id: f.id,
            active,
            dimmed: hasActive && !active,
            color,
            dashes: dashSegments(ov.a, ov.b, active ? 0.3 : 0.22, active ? 0.11 : 0.14),
            chevrons,
            width: active ? 0.068 : 0.038,
          };
        }),
    [report, activeFindingId, hasActive, top],
  );

  const ribbons = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "ribbon")
        .map((f) => {
          const ov = f.overlay as { kind: "ribbon"; a: Pt; w: number; d: number; rot: number; h: number };
          const active = f.id === activeFindingId;
          return {
            id: f.id,
            ov,
            active,
            dimmed: hasActive && !active,
            isWarn: f.severity !== "good",
            color: COLORS[f.severity],
          };
        }),
    [report, activeFindingId, hasActive],
  );

  const zones = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "zone")
        .map((f) => {
          const active = f.id === activeFindingId;
          return {
            id: f.id,
            ov: f.overlay as { kind: "zone"; a: Pt; w: number; d: number; rot: number },
            active,
            dimmed: hasActive && !active,
            color: COLORS[f.severity],
          };
        }),
    [report, activeFindingId, hasActive],
  );

  const points = useMemo(
    () =>
      report.findings
        .filter((f) => f.overlay?.kind === "point" && f.ruleId !== "wealth_corner_spot")
        .map((f) => {
          const active = f.id === activeFindingId;
          return {
            id: f.id,
            ov: f.overlay as { kind: "point"; a: Pt; radius: number },
            active,
            dimmed: hasActive && !active,
            color: COLORS[f.severity],
          };
        }),
    [report, activeFindingId, hasActive],
  );

  const wc = report.wealthCorner;
  const wcActive = wc ? activeFindingId === `wealth_corner_spot:${wc.roomId}` : false;
  const wcDimmed = hasActive && !wcActive;
  const entry = report.entry;
  const entryAng = entry ? Math.atan2(entry.dirX, entry.dirZ) : 0;
  const entryActive = Boolean(
    activeFindingId && (activeFindingId.startsWith("through_draft:") || activeFindingId.startsWith("entry_faces_kitchen_bath:") || activeFindingId.startsWith("stair_faces_entry:")),
  );
  const entryDimmed = hasActive && !entryActive;

  // 3D 指北标移至默认 SE→NW 视角的前景南侧外缘中右位，100% 落入首屏视口且不被墙体遮挡
  const northRad = (report.compass.northDeg * Math.PI) / 180;
  const cxB = (bounds.minX + bounds.maxX) / 2;
  const northPos: [number, number, number] = [cxB + (bounds.maxX - cxB) * 0.28, offsetY + 0.04, bounds.maxZ + 0.48];

  return (
    <group name="fengshui-overlay">
      {/* 1. 冲线虚线带 + 方向箭锥 */}
      {lines.map((l) => (
        <group key={l.id}>
          {l.dashes.map((d, i) => (
            <mesh key={i} position={[d.mid.x, lineY, d.mid.z]} rotation={[0, -d.ang, 0]} raycast={() => null} renderOrder={9}>
              <boxGeometry args={[d.len, top ? 0.02 : l.active ? 0.048 : 0.032, l.width]} />
              <meshBasicMaterial color={l.color} transparent opacity={l.active ? 0.98 : l.dimmed ? 0.18 : 0.78} depthWrite={false} />
            </mesh>
          ))}
          {l.chevrons.map((c, i) => (
            <mesh key={`c${i}`} position={[c.p.x, lineY, c.p.z]} rotation={[Math.PI / 2, 0, -c.ang]} raycast={() => null} renderOrder={10}>
              <coneGeometry args={[l.active ? 0.088 : 0.056, l.active ? 0.2 : 0.16, 4]} />
              <meshBasicMaterial color={l.color} transparent opacity={l.active ? 1 : l.dimmed ? 0.2 : 0.85} depthWrite={false} />
            </mesh>
          ))}
        </group>
      ))}

      {/* 2. 床头/沙发靠背靠山色带（严格位于室内家具正上方，0 穿墙、0 埋地） */}
      {ribbons.map((r) => {
        const y = offsetY + (top ? r.ov.h + 0.08 : Math.max(0.95, r.ov.h + 0.08));
        const op = r.active ? 0.96 : r.dimmed ? 0.18 : 0.82;
        return (
          <group key={r.id} position={[r.ov.a.x, y, r.ov.a.z]} rotation={[0, (r.ov.rot * Math.PI) / 180, 0]}>
            <mesh raycast={() => null} renderOrder={8}>
              <boxGeometry args={[r.ov.w, r.active ? 0.068 : 0.048, r.ov.d]} />
              <meshBasicMaterial color={r.color} transparent opacity={op} depthWrite={false} />
            </mesh>
            <mesh position={[0, r.active ? 0.046 : 0.034, 0]} raycast={() => null} renderOrder={9}>
              <boxGeometry args={[r.ov.w * 0.94, 0.018, r.ov.d * 0.45]} />
              <meshBasicMaterial color="#FFFFFF" transparent opacity={r.active ? 0.9 : r.dimmed ? 0.1 : 0.55} depthWrite={false} />
            </mesh>
            {r.isWarn && !top && (
              <mesh position={[0, -0.11, -r.ov.d * 0.36]} raycast={() => null} renderOrder={7}>
                <boxGeometry args={[r.ov.w, 0.22, 0.025]} />
                <meshBasicMaterial color={r.color} transparent opacity={r.active ? 0.42 : r.dimmed ? 0.08 : 0.22} depthWrite={false} />
              </mesh>
            )}
          </group>
        );
      })}

      {/* 3. 兼容区域高亮 */}
      {zones.map((z) => (
        <mesh key={z.id} position={[z.ov.a.x, offsetY + 0.04, z.ov.a.z]} rotation={[0, (z.ov.rot * Math.PI) / 180, 0]} raycast={() => null}>
          <boxGeometry args={[z.ov.w, 0.018, z.ov.d]} />
          <meshBasicMaterial color={z.color} transparent opacity={z.active ? 0.48 : z.dimmed ? 0.1 : 0.24} depthWrite={false} />
        </mesh>
      ))}

      {/* 4. 兼容点位环 */}
      {points.map((p) => (
        <mesh key={p.id} position={[p.ov.a.x, offsetY + 0.04, p.ov.a.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[p.ov.radius * (p.active ? 0.78 : 0.62), p.ov.radius, 40]} />
          <meshBasicMaterial color={p.color} transparent opacity={p.active ? 0.94 : p.dimmed ? 0.16 : 0.58} depthWrite={false} />
        </mesh>
      ))}

      {/* 5. 入户门 3D 方向箭头与门框标记（一眼看清风水引擎判定的入户基准门） */}
      {entry && (
        <group position={[entry.x, offsetY, entry.z]} rotation={[0, entryAng, 0]}>
          {/* 门槛标线 */}
          <mesh position={[0, top ? 2.26 : 0.04, 0.03]} raycast={() => null} renderOrder={9}>
            <boxGeometry args={[0.84, 0.03, 0.065]} />
            <meshBasicMaterial color={COLORS.entry} transparent opacity={entryDimmed ? 0.25 : 0.9} depthWrite={false} />
          </mesh>
          {/* 进门箭杆 */}
          <mesh position={[0, top ? 2.27 : 0.05, 0.34]} raycast={() => null} renderOrder={9}>
            <boxGeometry args={[0.07, 0.025, 0.54]} />
            <meshBasicMaterial color={COLORS.entry} transparent opacity={entryDimmed ? 0.25 : 0.9} depthWrite={false} />
          </mesh>
          {/* 进门箭尖 */}
          <mesh position={[0, top ? 2.28 : 0.055, 0.68]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
            <coneGeometry args={[0.14, 0.24, 4]} />
            <meshBasicMaterial color={COLORS.entry} transparent opacity={entryDimmed ? 0.28 : 0.95} depthWrite={false} />
          </mesh>
          {/* 3D 立体悬空指示箭（视线高度更易读） */}
          {!top && (
            <mesh position={[0, 1.18, 0.42]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={10}>
              <coneGeometry args={[0.09, 0.2, 4]} />
              <meshBasicMaterial color={COLORS.entry} transparent opacity={entryDimmed ? 0.22 : 0.88} depthWrite={false} />
            </mesh>
          )}
          <OverlayLabel
            layer={labels}
            position={[0, top ? 2.38 : 1.44, 0.42]}
            className="fs-entry-badge"
            text={t("fsEntry")}
            testId="fs-entry-badge"
            dot
            dimmed={entryDimmed}
          />
        </group>
      )}

      {/* 6. 明财位：紧致翠金双层光环（r=0.30m 零穿墙）+ 悬浮信标（已有绿植时悬浮树冠上方 1.75m，不插杆穿树） */}
      {wc && (
        <group position={[wc.x, offsetY, wc.z]}>
          <mesh position={[0, 0.035, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={8}>
            <ringGeometry args={[0.18, 0.25, 48]} />
            <meshBasicMaterial color={COLORS.wealth} transparent opacity={wcActive ? 0.98 : wcDimmed ? 0.22 : 0.86} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={8}>
            <ringGeometry args={[0.265, 0.3, 48]} />
            <meshBasicMaterial color={COLORS.wealthGold} transparent opacity={wcActive ? 0.92 : wcDimmed ? 0.18 : 0.68} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={7}>
            <circleGeometry args={[0.17, 40]} />
            <meshBasicMaterial color={COLORS.wealth} transparent opacity={wcActive ? 0.28 : wcDimmed ? 0.06 : 0.15} depthWrite={false} />
          </mesh>
          {!top && wc.status === "adorned" && (
            <>
              {/* 已有绿植/橄榄树：无竖杆穿树，翠金光环与发光球悬浮树冠上方 1.75m */}
              <mesh position={[0, 1.75, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={9}>
                <ringGeometry args={[0.095, 0.14, 36]} />
                <meshBasicMaterial color={COLORS.wealthGold} transparent opacity={wcActive ? 0.95 : wcDimmed ? 0.22 : 0.8} depthWrite={false} />
              </mesh>
              <mesh position={[0, 1.75, 0]} raycast={() => null} renderOrder={10}>
                <sphereGeometry args={[wcActive ? 0.072 : 0.058, 20, 16]} />
                <meshStandardMaterial color={COLORS.wealthGold} emissive={COLORS.wealthGold} emissiveIntensity={wcActive ? 1.8 : 1.3} roughness={0.28} />
              </mesh>
            </>
          )}
          {!top && wc.status !== "adorned" && (
            <>
              <mesh position={[0, 0.62, 0]} raycast={() => null} renderOrder={8}>
                <cylinderGeometry args={[0.015, 0.015, 1.2, 10]} />
                <meshBasicMaterial color={COLORS.wealthGold} transparent opacity={wcActive ? 0.85 : wcDimmed ? 0.18 : 0.5} depthWrite={false} />
              </mesh>
              <mesh position={[0, 1.26, 0]} raycast={() => null} renderOrder={10}>
                <sphereGeometry args={[wcActive ? 0.072 : 0.058, 20, 16]} />
                <meshStandardMaterial color={COLORS.wealthGold} emissive={COLORS.wealthGold} emissiveIntensity={wcActive ? 1.8 : 1.3} roughness={0.28} />
              </mesh>
            </>
          )}
          <OverlayLabel
            layer={labels}
            position={[0, top ? (wc.status === "adorned" ? 1.85 : 0.35) : wc.status === "adorned" ? 1.96 : 1.44, 0]}
            className={`fs-wealth-badge${wcActive ? " is-active" : ""}`}
            text={t("fsWealth")}
            testId="fs-wealth-badge"
            dot
            dimmed={wcDimmed}
          />
        </group>
      )}

      {/* 7. 前景地面指北标（随 northDeg 旋转） */}
      <group position={northPos} rotation={[0, -northRad, 0]}>
        <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <ringGeometry args={[0.26, 0.3, 36]} />
          <meshBasicMaterial color={COLORS.north} transparent opacity={0.45} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.01, 0.09]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[0.048, 0.3]} />
          <meshBasicMaterial color={COLORS.north} transparent opacity={0.82} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.014, -0.14]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} raycast={() => null}>
          <circleGeometry args={[0.11, 3]} />
          <meshBasicMaterial color={COLORS.north} transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <OverlayLabel
          layer={labels}
          position={[0, 0.06, -0.34]}
          className="fs-north-badge"
          text="N"
          testId="fs-north-badge"
        />
      </group>
    </group>
  );
}
