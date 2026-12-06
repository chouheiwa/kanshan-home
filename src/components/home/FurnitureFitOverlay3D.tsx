"use client";

// 家具卖场尺码模拟器 · Sims 式 3D 净距与匹配度叠层。
// 选中任意一件家具时挂载：贴地光晕 + 人机活动区描边 + 四向激光尺（带端点刻度与距离胶囊）。
// 全部走 R3F JSX 声明式创建，卸载即自动 dispose（零泄漏）；所有网格不参与拾取（raycast 置空），
// 因此不会挡住「点谁改谁」的家具点选。
import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { ClearanceEntry, FitStatus, FurnitureFitReport } from "@/lib/home/furnitureSizing";
import type { Placement } from "@/lib/home/types";

export const FIT_COLORS: Record<FitStatus, string> = {
  fit: "#10B981", // 翠绿：完美匹配
  tight: "#F59E0B", // 琥珀：略显局促
  conflict: "#EF4444", // 朱红：超尺 / 碰撞
};

const SIDE_NAME: Record<ClearanceEntry["side"], string> = { front: "前", back: "后", left: "左", right: "右" };

/**
 * 距离胶囊：和 Scene3D 的 SceneLabel 一样，把 DOM 节点挂进专用标签层并逐帧投影
 * （不用 drei 的 <Html>：它在面板卸载 / 切换时会把节点重复摘除，抛出 removeChild 异常）。
 */
function FitPill({ layer, position, text, status, testId }: { layer: HTMLDivElement; position: [number, number, number]; text: string; status: FitStatus; testId: string }) {
  const anchor = useRef<THREE.Group>(null);
  const element = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const label = document.createElement("div");
    label.className = "scene-label";
    label.hidden = true;
    const dot = document.createElement("div");
    dot.dataset.testid = testId;
    label.append(dot);
    layer.append(label);
    element.current = label;
    pill.current = dot;
    last.current = null;
    invalidate();
    return () => {
      element.current = null;
      pill.current = null;
      label.remove();
    };
  }, [layer, testId, invalidate]);

  useLayoutEffect(() => {
    if (!pill.current) return;
    pill.current.className = `fit-pill ${status}`;
    pill.current.textContent = text;
    invalidate();
  }, [text, status, invalidate]);

  useFrame(({ camera, size }) => {
    const label = element.current;
    if (!label || !anchor.current) return;
    anchor.current.getWorldPosition(projected).project(camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = ((projected.x + 1) * size.width) / 2;
    const y = ((1 - projected.y) * size.height) / 2;
    const prev = last.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) return;
    last.current = { x, y, hidden };
    label.hidden = hidden;
    if (!hidden) label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}

type Props = {
  placement: Placement;
  report: FurnitureFitReport;
  /** Scene3D 的标签层：距离胶囊挂在这里 */
  labels: HTMLDivElement;
  /** 所在楼层的渲染抬升（米） */
  offsetY?: number;
  /** 2D 顶视模式：标签贴地更近 */
  top?: boolean;
  /** 当 Item #168 酷家乐实时四向净距标尺接管净距线与胶囊时，避免重复叠字 */
  hideClearanceLines?: boolean;
};

function pillText(c: ClearanceEntry): string {
  const cm = Math.round(c.clearanceM * 100);
  if (cm < 0) return `${SIDE_NAME[c.side]} 冲突 ${cm}cm`;
  return `${SIDE_NAME[c.side]} ${cm}cm`;
}

export function FurnitureFitOverlay3D({ placement, report, labels, offsetY = 0, top, hideClearanceLines }: Props) {
  const size = report.size;
  const color = FIT_COLORS[report.status];
  const rotRad = (placement.rot * Math.PI) / 180;

  // 人机活动区：家具占地向四向各外扩「建议净距」（上限 1.2m，避免小房间里铺满）
  const zone = useMemo(() => {
    const pad = (side: ClearanceEntry["side"]) => {
      const c = report.clearances.find((x) => x.side === side);
      return c ? Math.min(1.2, Math.max(0, c.recommendedM)) : 0;
    };
    const front = pad("front");
    const back = pad("back");
    const left = pad("left");
    const right = pad("right");
    return { w: size.w + left + right, d: size.d + front + back, cx: (right - left) / 2, cz: (front - back) / 2, front, back, left, right };
  }, [report.clearances, size.w, size.d]);

  const lines = useMemo(
    () =>
      report.clearances.map((c) => {
        const dx = c.lineEnd[0] - c.lineStart[0];
        const dz = c.lineEnd[1] - c.lineStart[1];
        const len = Math.hypot(dx, dz);
        const ang = Math.atan2(dz, dx);
        return {
          c,
          len,
          ang,
          mid: [(c.lineStart[0] + c.lineEnd[0]) / 2, (c.lineStart[1] + c.lineEnd[1]) / 2] as [number, number],
          color: FIT_COLORS[c.status],
        };
      }),
    [report.clearances],
  );

  const y = offsetY + 0.018;
  const border = 0.035;

  return (
    <group name="furniture-fit-overlay">
      {/* 贴地光晕 + 人机活动区（随家具朝向旋转） */}
      <group position={[placement.x, y, placement.z]} rotation={[0, rotRad, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={4}>
          <planeGeometry args={[zone.w, zone.d]} />
          <meshBasicMaterial color={color} transparent opacity={0.12} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[zone.cx, 0.002, zone.cz]} raycast={() => null} renderOrder={5}>
          <planeGeometry args={[zone.w + 0.1, zone.d + 0.1]} />
          <meshBasicMaterial color={color} transparent opacity={0.07} depthWrite={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-3} />
        </mesh>
        {/* 活动区描边（四条细边） */}
        {[
          { pos: [zone.cx, 0.004, zone.cz - zone.d / 2] as [number, number, number], args: [zone.w + border, 0.006, border] as [number, number, number] },
          { pos: [zone.cx, 0.004, zone.cz + zone.d / 2] as [number, number, number], args: [zone.w + border, 0.006, border] as [number, number, number] },
          { pos: [zone.cx - zone.w / 2, 0.004, zone.cz] as [number, number, number], args: [border, 0.006, zone.d + border] as [number, number, number] },
          { pos: [zone.cx + zone.w / 2, 0.004, zone.cz] as [number, number, number], args: [border, 0.006, zone.d + border] as [number, number, number] },
        ].map((b, i) => (
          <mesh key={i} position={b.pos} raycast={() => null} renderOrder={6}>
            <boxGeometry args={b.args} />
            <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} />
          </mesh>
        ))}
        {/* 家具占地本身的描边（Sims 式选中光圈） */}
        {[
          { pos: [0, 0.006, -size.d / 2] as [number, number, number], args: [size.w, 0.006, 0.022] as [number, number, number] },
          { pos: [0, 0.006, size.d / 2] as [number, number, number], args: [size.w, 0.006, 0.022] as [number, number, number] },
          { pos: [-size.w / 2, 0.006, 0] as [number, number, number], args: [0.022, 0.006, size.d] as [number, number, number] },
          { pos: [size.w / 2, 0.006, 0] as [number, number, number], args: [0.022, 0.006, size.d] as [number, number, number] },
        ].map((b, i) => (
          <mesh key={`f${i}`} position={b.pos} raycast={() => null} renderOrder={7}>
            <boxGeometry args={b.args} />
            <meshBasicMaterial color="#FFFFFF" transparent opacity={0.95} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* 四向净距激光尺（世界坐标） */}
      {!hideClearanceLines && lines.map((l) => (
        <group key={l.c.side}>
          {l.len > 0.01 && (
            <mesh position={[l.mid[0], y + 0.012, l.mid[1]]} rotation={[0, -l.ang, 0]} raycast={() => null} renderOrder={8}>
              <boxGeometry args={[l.len, 0.01, 0.028]} />
              <meshBasicMaterial color={l.color} transparent opacity={0.95} depthWrite={false} />
            </mesh>
          )}
          {[
            [l.c.lineStart[0], l.c.lineStart[1]],
            [l.c.lineEnd[0], l.c.lineEnd[1]],
          ].map(([px, pz], i) => (
            <mesh key={i} position={[px, y + 0.012, pz]} rotation={[0, -l.ang, 0]} raycast={() => null} renderOrder={8}>
              <boxGeometry args={[0.026, 0.012, 0.24]} />
              <meshBasicMaterial color={l.color} transparent opacity={0.95} depthWrite={false} />
            </mesh>
          ))}
          <FitPill layer={labels} position={[l.mid[0], y + (top ? 0.12 : 0.32), l.mid[1]]} text={pillText(l.c)} status={l.c.status} testId={`fit-pill-${l.c.side}`} />
        </group>
      ))}
    </group>
  );
}
