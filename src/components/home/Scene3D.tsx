"use client";

import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, OrbitControls, RoundedBox, useGLTF } from "@react-three/drei";
import type { ComponentRef } from "react";
import { EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { fabric, stripePaper, tiles, tilingTexture, woodFloor, woodGrain } from "./textures";
import { WALL_H, buildWallOpenings, photoCamera, type WallWithOpenings } from "@/lib/home/geometry";
import { footprint } from "@/lib/home/layout";
import { fmtArea, fmtDims } from "@/lib/home/units";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import { CLASS_COLOUR } from "@/lib/home/electric/labels";
import type { P3 } from "@/lib/home/electric/routing";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import { PLUMB_COLOUR } from "@/lib/home/plumbing/labels";
import { CabinetMeshes } from "./CabinetMeshes";
import { CeilingWallMeshes } from "./CeilingWallMeshes"; // Stage 5
import { LightingRig } from "./LightingRig"; // Stage 6
import { OpeningsLevelsMeshes } from "./OpeningsLevelsMeshes"; // Stage 8
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5
import type { LightingSettings } from "@/lib/home/lighting/types"; // Stage 6
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Stage 8
import type { LevelsSettings } from "@/lib/home/levels/types"; // Stage 8
import type { RoomFloorTiling, TilingSettings } from "@/lib/home/tiling/types";
import type { CatalogItem, Finishes, Floorplan, Household, Lang, Placement, Pt, Room, Units } from "@/lib/home/types";

const WALL_T = 0.12;
const CUTAWAY_H = 1.08; // Stage 2: Low-Wall Cutaway / Dollhouse view height (m)

type Props = {
  floorplan: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  currency: { code: string; perCny: number };
  highlight?: string | null;
  top?: boolean;
  cutaway?: boolean; // Stage 2: 低墙剖视 / 鸟瞰模式
  finishes?: Finishes;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings; // Stage 3: 3D 参数化定制柜
  ceilingWall?: CeilingWallSettings; // Stage 5: 3D 吊顶与背景墙
  lighting?: LightingSettings; // Stage 6: 动态光影与全年日照
  openings?: OpeningsSettings; // Stage 8: 参数化门窗与封阳台
  levels?: LevelsSettings; // Stage 8: 多楼层楼板与参数化楼梯
  market?: string;
  north?: number;
  household?: Household;
  panoramaRoom?: Room;
  onMove?: (uid: string, x: number, z: number) => void;
  units?: Units;
  focusRooms?: string[]; // 对话限定的房间：地面加一层高亮
  xray?: boolean; // 3D 水电透视模式
  mep?: { electrical: ElectricalPlan; plumbing: PlumbingPlan; heating?: HeatingPlan | null } | null;
  ceilingH?: number; // 实际层高（米），缺省 WALL_H (2.6m)
};

function Scene3DInner(props: Props) {
  const { floorplan: fp, top, panoramaRoom, finishes, placements, catalog } = props;
  const wallH = props.ceilingH ?? props.mep?.electrical.settings.ceilingH ?? WALL_H;
  const [labels, setLabels] = useState<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleOrbit = useCallback((active: boolean) => {
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    if (active) setOrbiting(true);
    else settleTimer.current = setTimeout(() => setOrbiting(false), 180);
  }, []);
  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
  }, []);
  const cx = (fp.bounds.minX + fp.bounds.maxX) / 2;
  const cz = (fp.bounds.minZ + fp.bounds.maxZ) / 2;
  const span = Math.max(fp.bounds.maxX - fp.bounds.minX, fp.bounds.maxZ - fp.bounds.minZ);
  const eye = useMemo(() => {
    if (!panoramaRoom) return null;
    const furniture = placements.flatMap((p) => {
      const item = catalog.get(p.itemId);
      if (!item || item.shape === "rug" || p.roomId !== panoramaRoom.id) return [];
      const { minX, minZ, maxX, maxZ } = footprint(item, p.x, p.z, p.rot);
      return [[{ x: minX, z: minZ }, { x: maxX, z: minZ }, { x: maxX, z: maxZ }, { x: minX, z: maxZ }]];
    });
    const cam = photoCamera(panoramaRoom, placements, fp.rooms.map((room) => room.polygon), furniture, furniture, fp.doors);
    return { ...cam, pos: [cam.pos[0], 1.55, cam.pos[2]] as const };
  }, [catalog, fp, panoramaRoom, placements]);
  const lookTarget = eye ? new THREE.Vector3(...eye.pos) : null;
  const lookVector = eye ? new THREE.Vector3(eye.pos[0] - eye.target[0], 0, eye.pos[2] - eye.target[2]) : null;
  if (lookVector?.lengthSq() === 0) lookVector.z = 1;
  const cameraPosition = lookTarget && lookVector ? lookTarget.clone().add(lookVector.setLength(0.002)) : null;
  return (
    <div className="scene-surface">
    <div className="scene-labels" ref={setLabels} />
    {labels && <Canvas
      key={`${fp.id}-${panoramaRoom ? `pano-${panoramaRoom.id}` : "scene"}`}
      frameloop="demand"
      shadows
      dpr={orbiting || dragging ? 1 : [1, 1.75]}
      gl={{ antialias: false, toneMapping: THREE.NoToneMapping, powerPreference: "high-performance" }}
      camera={{
        position: cameraPosition ?? (top ? [cx, span * 1.7, cz + 0.001] : [cx + span * 0.58, span * 0.95, cz + span * 0.84]),
        fov: eye ? 68 : 38,
        near: eye ? 0.015 : 0.05,
        far: 100,
      }}
    >
      <DemandSync trigger={[fp, placements, finishes, props.tiling, props.cabinets, props.ceilingWall, props.lighting, props.openings, props.levels, props.north, top, props.cutaway, props.highlight, props.xray, props.mep, wallH, props.focusRooms, panoramaRoom, orbiting, dragging]} />
      <color attach="background" args={["#EEF2F6"]} />
      <Environment files="/hdri/lebombo_1k.hdr" environmentIntensity={0.45} />
      <LightingRig
        floorplan={fp}
        lighting={props.lighting}
        market={props.market ?? "SG"}
        northDeg={props.north}
        household={props.household}
        finishes={finishes}
        placements={placements}
        catalog={catalog}
        electrical={props.mep?.electrical}
        wallH={wallH}
        panorama={!!eye}
      />
      {/* 地基：接住阴影 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.02, cz]} receiveShadow>
        <planeGeometry args={[span * 4, span * 4]} />
        <meshStandardMaterial color="#E2E8F0" roughness={1} />
      </mesh>
      {fp.rooms.map((r) => (
        <RoomFloor key={r.id} room={r} lang={props.lang} label={!eye} ceiling={!!eye} wallH={wallH} finishes={finishes} roomTiling={props.tiling?.rooms?.[r.id]} labels={labels} units={props.units ?? "metric"} focus={!eye && !!props.focusRooms?.includes(r.id)} />
      ))}
      <Walls fp={fp} top={!!top} cutaway={!!props.cutaway && !eye && !top} panorama={!!eye} xray={!!props.xray && !eye} wallH={wallH} center={{ x: cx, z: cz }} finishes={finishes} />
      {props.xray && !eye && props.mep && <MepOverlay electrical={props.mep.electrical} plumbing={props.mep.plumbing} heating={props.mep.heating} wallH={wallH} />}
      {props.placements.map((p) => {
        const it = props.catalog.get(p.itemId);
        return it ? <Furniture key={p.uid} p={p} item={it} lang={props.lang} currency={props.currency} highlight={!eye && props.highlight === p.uid} still={!!eye} labels={labels} onMove={eye ? undefined : props.onMove} setDragging={setDragging} units={props.units ?? "metric"} /> : null;
      })}
      <CabinetMeshes cabinets={props.cabinets} floorplan={fp} />
      <CeilingWallMeshes ceilingWall={props.ceilingWall} floorplan={fp} wallH={wallH} showCeiling={!!eye || (!top && !props.cutaway)} />
      <OpeningsLevelsMeshes openings={props.openings} levels={props.levels} floorplan={fp} household={props.household} />
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <N8AO halfRes aoRadius={0.7} distanceFalloff={0.8} intensity={4.5} quality="medium" />
        <SMAA />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.25} darkness={0.35} />
      </EffectComposer>
      {lookTarget
        ? <OrbitControls makeDefault target={lookTarget} enablePan={false} enableZoom={false} minDistance={0.002} maxDistance={0.002} enableDamping rotateSpeed={-0.48} minPolarAngle={0.1} maxPolarAngle={Math.PI - 0.1} onStart={() => handleOrbit(true)} onEnd={() => handleOrbit(false)} />
        : <SceneOrbitControls top={!!top} cx={cx} cz={cz} span={span} dragging={dragging} onInteract={handleOrbit} />}

    </Canvas>}
    </div>
  );
}

const Scene3D = memo(Scene3DInner);
export default Scene3D;

/** 按需渲染同步器：状态变化时主动请求一帧重绘，静止后 GPU 占用归零 */
function DemandSync({ trigger }: { trigger: unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [invalidate, trigger]);
  return null;
}

/** 3D / 俯视共用同一个 WebGL 上下文：切视图时直接调整相机与控制器，不重建 Canvas */
function SceneOrbitControls({ top, cx, cz, span, dragging, onInteract }: { top: boolean; cx: number; cz: number; span: number; dragging: boolean; onInteract: (active: boolean) => void }) {
  const { camera, invalidate } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (top) camera.position.set(cx, span * 1.7, cz + 0.001);
    else camera.position.set(cx + span * 0.58, span * 0.95, cz + span * 0.84);
    if (controls.current) {
      controls.current.target.set(cx, 0.4, cz);
      controls.current.update();
    } else {
      camera.lookAt(cx, 0.4, cz);
    }
    invalidate();
  }, [top, cx, cz, span, camera, invalidate]);
  return <OrbitControls ref={controls} makeDefault enabled={!dragging} target={[cx, 0.4, cz]} maxPolarAngle={Math.PI / 2.2} minDistance={3} maxDistance={span * 2.6} enableDamping onStart={() => onInteract(true)} onEnd={() => onInteract(false)} />;
}

/** Project labels into a dedicated overlay so they can be removed safely during view changes. */
function SceneLabel({ layer, position, title, details }: { layer: HTMLDivElement; position: [number, number, number]; title: string; details?: string }) {
  const anchor = useRef<THREE.Group>(null);
  const element = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean } | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const label = document.createElement("div");
    label.className = "scene-label";
    label.hidden = true;
    const content = document.createElement("div");
    content.className = details ? "item-tip" : "room-label";
    if (details) {
      const heading = document.createElement("b");
      const description = document.createElement("span");
      heading.textContent = title;
      description.textContent = details;
      content.append(heading, description);
    } else {
      content.textContent = title;
    }
    label.append(content);
    layer.append(label);
    element.current = label;
    last.current = null;
    invalidate();
    return () => {
      element.current = null;
      label.remove();
    };
  }, [layer, title, details, invalidate]);

  useFrame(({ camera, size }) => {
    const label = element.current;
    if (!label || !anchor.current) return;
    anchor.current.getWorldPosition(projected).project(camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = (projected.x + 1) * size.width / 2;
    const y = (1 - projected.y) * size.height / 2;
    const prev = last.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) return;
    last.current = { x, y, hidden };
    label.hidden = hidden;
    if (!hidden) label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  return <group ref={anchor} position={position} />;
}

// ---------------- 房间与墙 ----------------

function RoomFloor({ room, lang, label, ceiling, wallH, finishes, roomTiling, labels, units, focus }: { room: Room; lang: Lang; label: boolean; ceiling: boolean; wallH: number; finishes?: Finishes; roomTiling?: RoomFloorTiling; labels: HTMLDivElement; units: Units; focus: boolean }) {
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => new THREE.ShapeGeometry(new THREE.Shape(room.polygon.map((p) => new THREE.Vector2(p.x, -p.z)))), [room]);
  useEffect(() => () => geo.dispose(), [geo]);
  const map = useMemo(() => {
    if (roomTiling) return tilingTexture(roomTiling, gl);
    if (room.kind === "living" || room.kind === "bedroom" || room.kind === "other") {
      if (finishes?.floor === "tile") return tiles("#d8d3c9", 0.6, gl);
      return woodFloor(finishes?.floor === "walnut" ? "#8f6245" : room.kind === "bedroom" ? "#cfa77c" : "#c9a27a", gl);
    }
    if (room.kind === "balcony") return tiles("#bdb8ae", 0.3, gl);
    return tiles(room.kind === "bathroom" ? "#e6e8e8" : "#ece8e1", 0.6, gl);
  }, [room.kind, finishes?.floor, roomTiling, gl]);
  const roughness = roomTiling
    ? roomTiling.material === "wood"
      ? 0.65
      : roomTiling.material === "stone"
      ? 0.48
      : 0.36
    : room.kind === "bathroom" || room.kind === "kitchen"
    ? 0.35
    : 0.7;
  const c = room.polygon.reduce((a, p) => ({ x: a.x + p.x / room.polygon.length, z: a.z + p.z / room.polygon.length }), { x: 0, z: 0 });
  return (
    <group>
      <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial map={map} roughness={roughness} envMapIntensity={0.6} />
      </mesh>
      {ceiling && <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, wallH, 0]}>
        <meshStandardMaterial color="#f8f5ec" side={THREE.BackSide} roughness={1} />
      </mesh>}
      {focus && (
        <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
          <meshBasicMaterial color="#2563EB" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
      {label && (
        <SceneLabel layer={labels} position={[c.x, 0.03, c.z]} title={`${focus ? "● " : ""}${room.name[lang]} · ${fmtArea(room.area, units)}`} />
      )}
    </group>
  );
}

/** Stage 2: 墙体真实门窗开洞 + 参数化门套/窗框/窗台板/玻璃 + 低墙剖视（Dollhouse）模式 */
function Walls({ fp, top, cutaway, center, panorama, xray, wallH, finishes }: { fp: Floorplan; top: boolean; cutaway: boolean; center: Pt; panorama: boolean; xray?: boolean; wallH: number; finishes?: Finishes }) {
  const effectiveH = cutaway ? Math.min(wallH, CUTAWAY_H) : wallH;
  const walls = useMemo(
    () => buildWallOpenings(fp, wallH, center, cutaway ? CUTAWAY_H : undefined),
    [fp, wallH, center.x, center.z, cutaway],
  );
  return (
    <group>
      {walls.map((w, i) => (
        <Wall
          key={i}
          w={w}
          solid={top || panorama || cutaway}
          cutaway={cutaway}
          xray={!!xray}
          effectiveH={effectiveH}
          finishes={finishes}
        />
      ))}
    </group>
  );
}

const FRAME_T = 0.045;
const DOOR_FRAME_COLOR = "#d4c4ae";
const WIN_FRAME_COLOR = "#46494e";
const WIN_SILL_COLOR = "#ebe6dc";
const CUT_CAP_COLOR = "#6f675c";

function Wall({ w, solid, cutaway, xray, effectiveH, finishes }: { w: WallWithOpenings; solid: boolean; cutaway: boolean; xray: boolean; effectiveH: number; finishes?: Finishes }) {
  const gl = useThree((s) => s.gl);
  const color = finishes?.wallColor ?? "#f6f3ee";
  const pattern = finishes?.wallpaper;
  const texture = useMemo(() => pattern === "linen" ? fabric(color, true, gl) : pattern === "stripe" ? stripePaper(color, Math.max(1, Math.round(w.len / 0.45)), gl) : null, [color, pattern, w.len, gl]);
  const groupRef = useRef<THREE.Group>(null);
  const opacityRef = useRef(1);

  useFrame(({ camera, invalidate }) => {
    if (!groupRef.current) return;
    const vx = camera.position.x - w.mid.x;
    const vz = camera.position.z - w.mid.z;
    const facing = (w.n.x * vx + w.n.z * vz) / (Math.hypot(vx, vz) || 1);
    const target = xray ? 0.16 : solid ? 1 : facing > 0.05 ? 0.06 : 1;
    const cur = opacityRef.current;
    const diff = target - cur;
    const next = Math.abs(diff) < 0.005 ? target : cur + diff * 0.18;
    if (next === cur) return;
    opacityRef.current = next;
    groupRef.current.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (obj.userData.glass) {
        mat.opacity = next * 0.24;
      } else {
        mat.opacity = next;
        mat.depthWrite = next > 0.9;
      }
      if (obj.userData.wallPanel) m.castShadow = next > 0.6;
    });
    if (next !== target) invalidate();
  });

  return (
    <group ref={groupRef} position={[w.mid.x, 0, w.mid.z]} rotation={[0, -w.ang, 0]}>
      {w.panels.map((p, idx) => (
        <group key={`p-${idx}`}>
          <mesh position={[p.cx, p.y0 + p.h / 2, 0]} castShadow receiveShadow userData={{ wallPanel: true }}>
            <boxGeometry args={[p.w + (w.openings.length ? 0.01 : WALL_T), p.h, WALL_T]} />
            <meshStandardMaterial color={texture ? "#ffffff" : color} map={texture} roughness={0.92} transparent />
          </mesh>
          {/* Low-wall cutaway architectural top section cap */}
          {cutaway && p.y0 + p.h >= effectiveH - 0.02 && (
            <mesh position={[p.cx, effectiveH + 0.008, 0]}>
              <boxGeometry args={[p.w + (w.openings.length ? 0.012 : WALL_T), 0.016, WALL_T + 0.008]} />
              <meshStandardMaterial color={CUT_CAP_COLOR} roughness={0.85} transparent />
            </mesh>
          )}
        </group>
      ))}
      {w.skirting.map((sk, idx) => (
        <mesh key={`sk-${idx}`} position={[sk.cx, 0.045, 0]}>
          <boxGeometry args={[sk.w + (w.openings.length ? 0.01 : WALL_T), 0.09, WALL_T + 0.018]} />
          <meshStandardMaterial color="#e3ddd3" roughness={0.6} transparent />
        </mesh>
      ))}
      {/* Parametric door casings & window frames / sills / mullions / glass */}
      {w.openings.map((op, idx) => {
        const cx = (op.s0 + op.s1) / 2 - w.len / 2;
        const ow = op.s1 - op.s0;
        const visTop = Math.min(op.top, effectiveH);
        const visH = Math.max(0, visTop - op.bottom);
        if (visH <= 0.03) return null;

        if (op.kind === "door") {
          const hasHeader = effectiveH >= op.top - 0.02;
          return (
            <group key={`op-${idx}`}>
              {/* Left & right door jamb casings */}
              <mesh position={[cx - ow / 2 + FRAME_T / 2, visH / 2, 0]} castShadow>
                <boxGeometry args={[FRAME_T, visH, WALL_T + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.55} transparent />
              </mesh>
              <mesh position={[cx + ow / 2 - FRAME_T / 2, visH / 2, 0]} castShadow>
                <boxGeometry args={[FRAME_T, visH, WALL_T + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.55} transparent />
              </mesh>
              {hasHeader && (
                <mesh position={[cx, op.top - FRAME_T / 2, 0]} castShadow>
                  <boxGeometry args={[ow, FRAME_T, WALL_T + 0.022]} />
                  <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.55} transparent />
                </mesh>
              )}
            </group>
          );
        }

        // Window: sill ledge + outer frame + center mullion + tinted glass pane
        const hasTopBar = effectiveH >= op.top - 0.02;
        const cy = op.bottom + visH / 2;
        return (
          <group key={`op-${idx}`}>
            {/* Protruding stone/wood window sill ledge */}
            <mesh position={[cx, op.bottom + 0.015, 0]} castShadow receiveShadow>
              <boxGeometry args={[ow + 0.06, 0.032, WALL_T + 0.055]} />
              <meshStandardMaterial color={WIN_SILL_COLOR} roughness={0.45} transparent />
            </mesh>
            {/* Left & right window jamb frames */}
            <mesh position={[cx - ow / 2 + FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, WALL_T * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.35} roughness={0.4} transparent />
            </mesh>
            <mesh position={[cx + ow / 2 - FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, WALL_T * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.35} roughness={0.4} transparent />
            </mesh>
            {/* Center vertical mullion for wider windows */}
            {ow >= 1.1 && (
              <mesh position={[cx, cy, 0]}>
                <boxGeometry args={[FRAME_T * 0.7, visH, WALL_T * 0.55]} />
                <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.35} roughness={0.4} transparent />
              </mesh>
            )}
            {hasTopBar && (
              <mesh position={[cx, op.top - FRAME_T / 2, 0]}>
                <boxGeometry args={[ow, FRAME_T, WALL_T * 0.72]} />
                <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.35} roughness={0.4} transparent />
              </mesh>
            )}
            {/* Semi-transparent glass pane */}
            <mesh position={[cx, cy, 0]} userData={{ glass: true }}>
              <boxGeometry args={[Math.max(0.05, ow - FRAME_T * 2), Math.max(0.05, visH - FRAME_T), 0.012]} />
              <meshStandardMaterial color="#cce4f2" roughness={0.1} metalness={0.15} transparent opacity={0.24} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// ---------------- 3D 水电透视叠加层（按颜色分组的 InstancedMesh，大幅降低 draw call） ----------------

type PipeSeg = { a: P3; b: P3; color: string; radius: number };

function InstancedPipes({ geometry, color, matrices }: { geometry: THREE.BufferGeometry; color: string; matrices: THREE.Matrix4[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);
  if (!matrices.length) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, matrices.length]} frustumCulled={false}>
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.32} roughness={0.35} />
    </instancedMesh>
  );
}

function MepOverlay({ electrical, plumbing, heating, wallH }: { electrical: ElectricalPlan; plumbing: PlumbingPlan; heating?: HeatingPlan | null; wallH: number }) {
  const unitCyl = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 8), []);
  const unitBox = useMemo(() => new THREE.BoxGeometry(0.08, 0.08, 0.04), []);
  const unitSph = useMemo(() => new THREE.SphereGeometry(0.055, 12, 12), []);
  useEffect(() => () => { unitCyl.dispose(); unitBox.dispose(); unitSph.dispose(); }, [unitCyl, unitBox, unitSph]);

  // 按颜色分组构造变换矩阵，每组只需 1 次 draw call
  const pipeGroups = useMemo(() => {
    const out: PipeSeg[] = [];
    for (const c of electrical.circuits) {
      const col = CLASS_COLOUR[c.cls];
      for (const s of c.segments) out.push({ a: s.a, b: s.b, color: col, radius: 0.011 });
    }
    if (electrical.dataRoute) {
      for (const s of electrical.dataRoute.segments) out.push({ a: s.a, b: s.b, color: CLASS_COLOUR.data, radius: 0.010 });
    }
    if (electrical.refrigerant) {
      for (const s of electrical.refrigerant.segments) out.push({ a: s.a, b: s.b, color: "#0f766e", radius: 0.016 });
    }
    for (const r of plumbing.runs) {
      const col = PLUMB_COLOUR[r.system];
      for (const s of r.segments) {
        const rad = r.system === "drain" ? ((s.dn ?? r.pipeMm) >= 110 ? 0.032 : 0.019) : 0.014;
        out.push({ a: s.a, b: s.b, color: col, radius: rad });
      }
    }
    // Stage 2: optional underfloor heating loops rendered at floor level (y = 0.024)
    if (heating?.enabled && heating.loops.length) {
      for (const loop of heating.loops) {
        for (const s of loop.segments) {
          out.push({
            a: { x: s.a.x, y: 0.024, z: s.a.z },
            b: { x: s.b.x, y: 0.024, z: s.b.z },
            color: "#ea580c",
            radius: 0.012,
          });
        }
      }
    }
    const up = new THREE.Vector3(0, 1, 0);
    const byColor = new Map<string, THREE.Matrix4[]>();
    for (const seg of out) {
      const va = new THREE.Vector3(seg.a.x, seg.a.y, seg.a.z);
      const vb = new THREE.Vector3(seg.b.x, seg.b.y, seg.b.z);
      const dir = vb.clone().sub(va);
      const len = dir.length();
      if (len < 0.01) continue;
      const mid = va.clone().add(vb).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
      const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(seg.radius, len, seg.radius));
      const list = byColor.get(seg.color);
      if (list) list.push(mat);
      else byColor.set(seg.color, [mat]);
    }
    return [...byColor.entries()];
  }, [electrical, plumbing, heating]);

  // 点位同样按几何 + 颜色合批
  const { boxGroups, sphGroups } = useMemo(() => {
    const boxes = new Map<string, THREE.Matrix4[]>();
    const sphs = new Map<string, THREE.Matrix4[]>();
    const push = (map: Map<string, THREE.Matrix4[]>, col: string, x: number, y: number, z: number) => {
      const m = new THREE.Matrix4().makeTranslation(x, y, z);
      const arr = map.get(col);
      if (arr) arr.push(m);
      else map.set(col, [m]);
    };
    for (const pt of electrical.points) {
      push(pt.mount === "ceiling" ? sphs : boxes, CLASS_COLOUR[pt.cls], pt.at.x, pt.h, pt.at.z);
    }
    for (const f of plumbing.fixtures) {
      const col = f.systems.includes("hot") ? PLUMB_COLOUR.hot : f.systems.includes("cold") ? PLUMB_COLOUR.cold : PLUMB_COLOUR.drain;
      push(sphs, col, f.at.x, f.h, f.at.z);
    }
    return { boxGroups: [...boxes.entries()], sphGroups: [...sphs.entries()] };
  }, [electrical.points, plumbing.fixtures]);

  return (
    <group>
      {pipeGroups.map(([color, matrices]) => (
        <InstancedPipes key={`p-${color}`} geometry={unitCyl} color={color} matrices={matrices} />
      ))}
      {boxGroups.map(([color, matrices]) => (
        <InstancedPipes key={`b-${color}`} geometry={unitBox} color={color} matrices={matrices} />
      ))}
      {sphGroups.map(([color, matrices]) => (
        <InstancedPipes key={`s-${color}`} geometry={unitSph} color={color} matrices={matrices} />
      ))}
      {electrical.panel && (
        <mesh position={[electrical.panel.at.x, electrical.panel.h, electrical.panel.at.z]}>
          <boxGeometry args={[0.26, 0.34, 0.09]} />
          <meshStandardMaterial color="#1f2937" emissive="#f59e0b" emissiveIntensity={0.25} roughness={0.4} />
        </mesh>
      )}
      {electrical.networkBox && (
        <mesh position={[electrical.networkBox.at.x, electrical.networkBox.h, electrical.networkBox.at.z]}>
          <boxGeometry args={[0.24, 0.24, 0.08]} />
          <meshStandardMaterial color={CLASS_COLOUR.data} emissive={CLASS_COLOUR.data} emissiveIntensity={0.35} roughness={0.4} />
        </mesh>
      )}
      {plumbing.supply && (
        <mesh position={[plumbing.supply.at.x, plumbing.supply.h, plumbing.supply.at.z]}>
          <cylinderGeometry args={[0.04, 0.04, 0.4, 12]} />
          <meshStandardMaterial color={PLUMB_COLOUR.cold} emissive={PLUMB_COLOUR.cold} emissiveIntensity={0.45} />
        </mesh>
      )}
      {plumbing.stacks.map((st) => (
        <mesh key={st.id} position={[st.at.x, wallH / 2, st.at.z]}>
          <cylinderGeometry args={[0.055, 0.055, wallH, 12]} />
          <meshStandardMaterial color={PLUMB_COLOUR.drain} emissive="#64748b" emissiveIntensity={0.35} />
        </mesh>
      ))}
      {heating?.enabled && heating.manifold && (
        <mesh position={[heating.manifold.at.x, 0.45, heating.manifold.at.z]}>
          <boxGeometry args={[0.32, 0.24, 0.09]} />
          <meshStandardMaterial color="#ea580c" emissive="#f97316" emissiveIntensity={0.45} roughness={0.35} />
        </mesh>
      )}
    </group>
  );
}

// ---------------- 家具 ----------------

function Furniture({ p, item, lang, currency, highlight, still, labels, onMove, setDragging, units }: { p: Placement; item: CatalogItem; lang: Lang; currency: { code: string; perCny: number }; highlight: boolean; still?: boolean; labels: HTMLDivElement; onMove?: (uid: string, x: number, z: number) => void; setDragging: (v: boolean) => void; units: Units }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef(performance.now());
  const [hover, setHover] = useState(false);
  const [drag, setDrag] = useState(false);
  const dragPos = useRef<{ dx: number; dz: number; x: number; z: number } | null>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const invalidate = useThree((s) => s.invalidate);
  useFrame(({ invalidate: inv }) => {
    const g = ref.current;
    if (!g) return;
    const t = still ? 1 : Math.min(1, (performance.now() - born.current) / 650);
    const tx = dragPos.current?.x ?? p.x;
    const tz = dragPos.current?.z ?? p.z;
    const dx = tx - g.position.x;
    const dz = tz - g.position.z;
    const settled = t >= 1 && !dragPos.current && Math.abs(dx) < 0.002 && Math.abs(dz) < 0.002 && g.position.y === 0;
    if (settled) return;
    const e = 1 - Math.pow(1 - t, 3);
    g.position.y = t >= 1 ? 0 : (1 - e) * 1.4;
    if (Math.abs(dx) < 0.002 && Math.abs(dz) < 0.002) {
      g.position.x = tx;
      g.position.z = tz;
    } else {
      const k = dragPos.current ? 0.55 : 0.22;
      g.position.x += dx * k;
      g.position.z += dz * k;
    }
    inv();
  });
  const local = Math.round(item.priceCny * currency.perCny).toLocaleString();
  return (
    <group
      ref={ref}
      position={[p.x, still ? 0 : 1.4, p.z]}
      rotation={[0, (p.rot * Math.PI) / 180, 0]}
      onPointerOver={(e) => (e.stopPropagation(), !still && setHover(true))}
      onPointerOut={() => setHover(false)}
      onPointerDown={(e) => {
        if (!onMove || still) return;
        e.stopPropagation();
        try {
          (e.target as Element & { setPointerCapture: (id: number) => void }).setPointerCapture(e.pointerId);
        } catch {}
        if (!e.ray.intersectPlane(plane, hit)) return;
        dragPos.current = { dx: p.x - hit.x, dz: p.z - hit.z, x: p.x, z: p.z };
        setDrag(true);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragPos.current) return;
        e.stopPropagation();
        if (e.ray.intersectPlane(plane, hit)) {
          dragPos.current.x = hit.x + dragPos.current.dx;
          dragPos.current.z = hit.z + dragPos.current.dz;
          invalidate();
        }
      }}
      onPointerUp={(e) => {
        if (!dragPos.current || !onMove) return;
        e.stopPropagation();
        try {
          (e.target as Element & { releasePointerCapture: (id: number) => void }).releasePointerCapture(e.pointerId);
        } catch {}
        const { x, z } = dragPos.current;
        dragPos.current = null;
        setDrag(false);
        setDragging(false);
        const nx = Math.round(x * 100) / 100;
        const nz = Math.round(z * 100) / 100;
        if (Math.hypot(nx - p.x, nz - p.z) >= 0.01) onMove(p.uid, nx, nz);
      }}
      onPointerCancel={() => {
        if (!dragPos.current) return;
        dragPos.current = null;
        setDrag(false);
        setDragging(false);
      }}
    >
      {item.model ? (
        <Suspense fallback={<Procedural item={item} />}>
          <ModelFit id={item.model} w={item.w} d={item.d} h={item.h} />
        </Suspense>
      ) : (
        <Procedural item={item} />
      )}
      {(hover || highlight || drag) && (
        <>
          <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[item.w + 0.1, item.d + 0.1]} />
            <meshBasicMaterial color={drag ? "#e07b2a" : "#1772f6"} transparent opacity={0.22} depthWrite={false} />
          </mesh>
          <SceneLabel layer={labels} position={[0, item.h + 0.3, 0]} title={item.name[lang]} details={`${currency.code} ${local} · ${fmtDims([item.w, item.d, item.h], units)} · ${item.city}`} />
        </>
      )}
    </group>
  );
}

/** 写实模型：按目录尺寸逐轴缩放（目录尺寸按模型原始比例设定，变形很小），底部落地、居中 */
function ModelFit({ id, w, d, h }: { id: string; w: number; d: number; h: number }) {
  const { scene } = useGLTF(`/models/${id}/model.glb`);
  const invalidate = useThree((s) => s.invalidate);
  const obj = useMemo(() => {
    const o = scene.clone(true);
    const box = new THREE.Box3().setFromObject(o);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    o.position.set(-c.x, -box.min.y, -c.z);
    wrap.add(o);
    wrap.scale.set(w / size.x, h / size.y, d / size.z);
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return wrap;
  }, [scene, w, d, h]);
  useLayoutEffect(() => {
    invalidate();
  }, [obj, invalidate]);
  return <primitive object={obj} />;
}

// ---- 程序化家具：圆角体块 + 布料 / 木纹材质 ----

function Fabric({ color, coarse }: { color: string; coarse?: boolean }) {
  const gl = useThree((s) => s.gl);
  const map = useMemo(() => fabric(color, coarse, gl), [color, coarse, gl]);
  return <meshStandardMaterial map={map} roughness={0.96} envMapIntensity={0.5} />;
}
function Wood({ color }: { color: string }) {
  const gl = useThree((s) => s.gl);
  const map = useMemo(() => woodGrain(color, gl), [color, gl]);
  return <meshStandardMaterial map={map} roughness={0.55} envMapIntensity={0.8} />;
}

function RB({ size, pos, r = 0.03, children }: { size: [number, number, number]; pos: [number, number, number]; r?: number; children: React.ReactNode }) {
  return (
    <RoundedBox args={size} radius={Math.min(r, ...size.map((v) => v / 2 - 0.001))} smoothness={4} position={pos} castShadow receiveShadow>
      {children}
    </RoundedBox>
  );
}

function Leg({ pos, h, color, r = 0.022 }: { pos: [number, number]; h: number; color: string; r?: number }) {
  return (
    <mesh position={[pos[0], h / 2, pos[1]]} castShadow>
      <cylinderGeometry args={[r, r * 0.75, h, 12]} />
      <meshStandardMaterial color={color} roughness={0.5} />
    </mesh>
  );
}

const darker = (hex: string, k = 0.75) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
const isWoody = (m: string) => /oak|walnut|wood|bamboo|pine|veneer/i.test(m);

function Procedural({ item }: { item: CatalogItem }) {
  const { w, d, h, color } = item;
  const legC = isWoody(item.material) ? "#9b7650" : "#2e2e30";
  switch (item.shape) {
    case "sofa": {
      const legH = 0.1;
      const arm = 0.16;
      const seatW = w - arm * 2;
      const n = seatW > 1.6 ? 3 : 2;
      const cw = seatW / n;
      return (
        <group>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <Leg key={i} pos={[(sx * (w - 0.12)) / 2, (sz * (d - 0.12)) / 2]} h={legH} color={legC} />
          ))}
          <RB size={[w, 0.2, d]} pos={[0, legH + 0.1, 0]} r={0.04}>
            <Fabric color={darker(color, 0.9)} />
          </RB>
          {Array.from({ length: n }).map((_, i) => (
            <RB key={i} size={[cw - 0.02, 0.16, d - 0.24]} pos={[-seatW / 2 + cw * (i + 0.5), legH + 0.28, 0.1]} r={0.06}>
              <Fabric color={color} />
            </RB>
          ))}
          {Array.from({ length: n }).map((_, i) => (
            <RB key={`b${i}`} size={[cw - 0.03, h - legH - 0.3, 0.2]} pos={[-seatW / 2 + cw * (i + 0.5), legH + 0.2 + (h - legH - 0.3) / 2 + 0.08, -d / 2 + 0.16]} r={0.08}>
              <Fabric color={color} />
            </RB>
          ))}
          <RB size={[w, h - legH - 0.12, 0.14]} pos={[0, legH + (h - legH - 0.12) / 2 + 0.05, -d / 2 + 0.07]} r={0.05}>
            <Fabric color={darker(color, 0.92)} />
          </RB>
          {[-1, 1].map((sx) => (
            <RB key={sx} size={[arm, 0.42, d]} pos={[(sx * (w - arm)) / 2, legH + 0.21 + 0.06, 0]} r={0.06}>
              <Fabric color={darker(color, 0.95)} />
            </RB>
          ))}
        </group>
      );
    }
    case "bed": {
      const frameH = 0.28;
      return (
        <group>
          <RB size={[w, frameH, d]} pos={[0, frameH / 2, 0]} r={0.02}>
            {isWoody(item.material) ? <Wood color={color} /> : <Fabric color={color} />}
          </RB>
          <RB size={[w - 0.08, 0.22, d - 0.12]} pos={[0, frameH + 0.1, 0.03]} r={0.07}>
            <meshStandardMaterial color="#f7f5f0" roughness={1} />
          </RB>
          {/* 被子 */}
          <RB size={[w - 0.02, 0.07, d * 0.62]} pos={[0, frameH + 0.24, d * 0.17]} r={0.035}>
            <Fabric color={isWoody(item.material) ? "#d9d2c3" : "#cfd3d8"} />
          </RB>
          {/* 床头 */}
          <RB size={[w + 0.04, h, 0.1]} pos={[0, h / 2, -d / 2 + 0.05]} r={0.04}>
            {isWoody(item.material) ? <Wood color={darker(color, 0.92)} /> : <Fabric color={color} />}
          </RB>
          {[-1, 1].map((sx) => (
            <RB key={sx} size={[w * 0.38, 0.13, 0.36]} pos={[sx * w * 0.23, frameH + 0.27, -d / 2 + 0.34]} r={0.06}>
              <meshStandardMaterial color="#ffffff" roughness={1} />
            </RB>
          ))}
        </group>
      );
    }
    case "table":
    case "desk": {
      const round = item.shape === "table" && Math.abs(w - d) < 0.01;
      const top = 0.035;
      if (round)
        return (
          <group>
            <mesh position={[0, h - top / 2, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[w / 2, w / 2, top, 64]} />
              {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.25} />}
            </mesh>
            <mesh position={[0, (h - top) / 2, 0]} castShadow>
              <cylinderGeometry args={[0.05, 0.16, h - top, 32]} />
              <meshStandardMaterial color={legC} roughness={0.5} />
            </mesh>
          </group>
        );
      return (
        <group>
          <RB size={[w, top, d]} pos={[0, h - top / 2, 0]} r={0.008}>
            {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.4} />}
          </RB>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <Leg key={i} pos={[(sx * (w - 0.1)) / 2, (sz * (d - 0.1)) / 2]} h={h - top} color={isWoody(item.material) ? darker(color, 0.9) : legC} r={0.024} />
          ))}
        </group>
      );
    }
    case "chair":
      return (
        <group>
          <RB size={[w, 0.05, d * 0.9]} pos={[0, 0.45, 0.02]} r={0.02}>
            {isWoody(item.material) ? <Wood color={color} /> : <Fabric color={color} />}
          </RB>
          <RB size={[w * 0.9, h - 0.5, 0.04]} pos={[0, 0.5 + (h - 0.5) / 2, -d / 2 + 0.04]} r={0.02}>
            {isWoody(item.material) ? <Wood color={color} /> : <Fabric color={color} />}
          </RB>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <Leg key={i} pos={[(sx * (w - 0.08)) / 2, (sz * (d - 0.08)) / 2]} h={0.45} color={isWoody(item.material) ? darker(color, 0.9) : legC} r={0.018} />
          ))}
        </group>
      );
    case "wardrobe":
      return (
        <group>
          <RB size={[w, h, d]} pos={[0, h / 2, 0]} r={0.01}>
            {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.45} />}
          </RB>
          <mesh position={[0, h / 2, d / 2 + 0.001]}>
            <planeGeometry args={[0.006, h - 0.04]} />
            <meshStandardMaterial color={darker(color, 0.6)} />
          </mesh>
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * 0.05, h * 0.52, d / 2 + 0.02]} castShadow>
              <boxGeometry args={[0.012, 0.32, 0.02]} />
              <meshStandardMaterial color="#b9b4ab" metalness={0.8} roughness={0.3} />
            </mesh>
          ))}
        </group>
      );
    case "shelf":
      return (
        <group>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <RB key={i} size={[w, 0.025, d]} pos={[0, 0.0125 + (i * (h - 0.025)) / 5, 0]} r={0.004}>
              <Wood color={color} />
            </RB>
          ))}
          {[-1, 1].map((sx) => (
            <RB key={sx} size={[0.025, h, d]} pos={[(sx * (w - 0.025)) / 2, h / 2, 0]} r={0.004}>
              <Wood color={darker(color, 0.92)} />
            </RB>
          ))}
          {/* 书 */}
          {[1, 2, 3].map((i) =>
            Array.from({ length: 6 }).map((_, j) => (
              <mesh key={`${i}-${j}`} position={[-w / 2 + 0.08 + j * 0.06, (i * (h - 0.025)) / 5 + 0.13, 0]} castShadow>
                <boxGeometry args={[0.04, 0.22 + ((i * 7 + j * 3) % 5) * 0.015, d * 0.7]} />
                <meshStandardMaterial color={["#8a5a44", "#3f5a6b", "#c9b48c", "#6d7d5a", "#a8a39a"][(i + j) % 5]} roughness={0.9} />
              </mesh>
            )),
          )}
        </group>
      );
    case "lamp":
      if (item.h > 1) {
        const paper = /paper/i.test(item.material);
        return (
          <group>
            <mesh position={[0, 0.015, 0]} castShadow>
              <cylinderGeometry args={[0.16, 0.18, 0.03, 32]} />
              <meshStandardMaterial color={paper ? "#9b7650" : "#e8e4dc"} roughness={paper ? 0.6 : 0.3} />
            </mesh>
            <mesh position={[0, h / 2, 0]}>
              <cylinderGeometry args={[0.012, 0.012, h, 10]} />
              <meshStandardMaterial color={paper ? "#9b7650" : color} metalness={paper ? 0 : 0.8} roughness={0.35} />
            </mesh>
            <mesh position={[0, h - 0.2, 0]}>
              {paper ? <sphereGeometry args={[0.22, 32, 24]} /> : <coneGeometry args={[0.2, 0.22, 32, 1, true]} />}
              <meshStandardMaterial color={color} emissive="#ffd9a3" emissiveIntensity={0.9} roughness={1} side={THREE.DoubleSide} />
            </mesh>
            <pointLight position={[0, h - 0.2, 0]} intensity={1.2} distance={3} decay={2} color="#ffd29a" />
          </group>
        );
      }
      return (
        <group>
          <mesh position={[0, h * 0.25, 0]} castShadow>
            <cylinderGeometry args={[0.03, 0.08, h * 0.5, 24]} />
            <meshStandardMaterial color="#d8d2c6" roughness={0.4} />
          </mesh>
          <mesh position={[0, h * 0.7, 0]}>
            <sphereGeometry args={[w * 0.45, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color={color} emissive="#ffd9a3" emissiveIntensity={0.7} side={THREE.DoubleSide} />
          </mesh>
        </group>
      );
    case "cushion":
      return (
        <RB size={[w, h, d]} pos={[0, h / 2, 0]} r={Math.min(0.05, h / 2.2)}>
          <Fabric color={color} />
        </RB>
      );
    case "rug":
      return (
        <group>
          <RB size={[w, 0.014, d]} pos={[0, 0.008, 0]} r={0.006}>
            <Fabric color={color} coarse />
          </RB>
          <mesh position={[0, 0.016, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0, 0.001, 4]} />
            <meshBasicMaterial transparent opacity={0} />
          </mesh>
        </group>
      );
    case "nightstand":
    case "cabinet":
    default:
      return (
        <group>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <Leg key={i} pos={[(sx * (w - 0.06)) / 2, (sz * (d - 0.06)) / 2]} h={0.08} color={legC} r={0.015} />
          ))}
          <RB size={[w, h - 0.08, d]} pos={[0, 0.08 + (h - 0.08) / 2, 0]} r={0.012}>
            {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.45} />}
          </RB>
          <mesh position={[0, 0.08 + (h - 0.08) * 0.62, d / 2 + 0.001]}>
            <planeGeometry args={[w - 0.04, 0.005]} />
            <meshStandardMaterial color={darker(color, 0.55)} />
          </mesh>
        </group>
      );
  }
}
