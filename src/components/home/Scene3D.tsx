"use client";

import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, OrbitControls, RoundedBox, useGLTF } from "@react-three/drei";
import type { ComponentRef } from "react";
import { EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import {
  contactShadowTexture,
  pbrFabricSet,
  pbrPlasterWall,
  pbrTileFloor,
  pbrTilingSet,
  pbrWoodFloor,
  pbrWoodGrainSet,
} from "./textures";
import { WALL_H, buildWallOpenings, photoCamera, type WallWithOpenings } from "@/lib/home/geometry";
import { footprint, pointInPolygon } from "@/lib/home/layout";
import { boundsOf } from "@/lib/home/presets";
import { fmtArea, fmtDims } from "@/lib/home/units";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import { CabinetMeshes } from "./CabinetMeshes";
import { CeilingWallMeshes } from "./CeilingWallMeshes"; // Stage 5
import { LightingRig } from "./LightingRig"; // Stage 6
import {
  DEFAULT_MEP_VISIBLE,
  MepGhostContext,
  MepOverlay3D,
  XrayGhostWrapper,
  type MepVisibleSystems,
} from "./MepOverlay3D";
import {
  GuardrailMeshes,
  OpeningsLevelsMeshes,
  StaircaseMeshUnit,
  buildRoomFloorShape,
  computeGuardrailSegments,
  computeLevelRenderOffsetY,
  computeRoofBounds,
  getSlabCutoutPolygonsForLevel,
  isOpenAtriumGalleryEdge,
  resolveLevelViewMode,
  type CutoutOpening,
} from "./OpeningsLevelsMeshes"; // Stage 8 + Villa Stage B-1
import { RenovationMeshes } from "./RenovationMeshes"; // Stage 11
import { FengshuiOverlay3D } from "./FengshuiOverlay3D"; // 格局风水 2D/3D 冲线与明财位叠层
import type { FengshuiReport } from "@/lib/home/fengshui";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5
import { resolveCeilingVisibility } from "@/lib/home/ceilingWall/renderGeometry"; // Stage 5 Z-fighting / bird's-eye lid guards
import type { LightingSettings } from "@/lib/home/lighting/types"; // Stage 6
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Stage 8
import type { FloorLevel, LevelsSettings, LevelViewMode } from "@/lib/home/levels/types"; // Stage 8
import {
  filterCabinetsForLevel,
  filterPlacementsForLevel,
  resolveLevelFloorplan,
} from "@/lib/home/levels/multiLevel"; // Villa Stage B-1
import type { RenovationSettings } from "@/lib/home/renovation/types"; // Stage 11
import type { RoomFloorTiling, TilingSettings } from "@/lib/home/tiling/types";
import type { CatalogItem, Finishes, Floorplan, Household, Lang, Placement, Pt, Room, Units } from "@/lib/home/types";
// Stage 9: PBR assets, Sky Dome palette, Custom Showroom Textures & Direct Manipulation selection
import { resolveSkyDomePalette, type SkyDomePalette } from "@/lib/home/pbrAssets";
import { customAssetUrl, type CustomAssetsState, type CustomSurfaceBinding } from "@/lib/home/customAssets";
import { resolveWallMaterialFlags } from "@/lib/home/wallOpacity";
import {
  resolveDemoCameraWorld,
  type DemoAnimationKind,
  type DemoCameraTarget,
} from "@/lib/home/demoScript";
import type { CanvasSelection } from "./CanvasContextBar";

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
  renovation?: RenovationSettings; // Stage 11: 红蓝拆砌墙、结构柱/烟道/拱门/壁龛、波打线与磁吸轨道
  cabinetDoorsOpen?: boolean; // Stage 11: 3D 柜门/抽屉互动开合动画
  designId?: string; // Stage 9: design ID for custom texture URL resolution
  customAssets?: CustomAssetsState; // Stage 9: custom floor/wall showroom textures
  selection?: CanvasSelection | null; // Stage 9: active direct manipulation selection
  onSelect?: (sel: CanvasSelection | null) => void; // Stage 9: raycast selection callback (undefined in Demo Mode)
  market?: string;
  north?: number;
  household?: Household;
  panoramaRoom?: Room;
  onMove?: (uid: string, x: number, z: number) => void;
  units?: Units;
  focusRooms?: string[]; // 对话限定的房间：地面加一层高亮
  xray?: boolean; // 3D 水电透视模式
  mep?: { electrical: ElectricalPlan; plumbing: PlumbingPlan; heating?: HeatingPlan | null } | null;
  mepVisibleSystems?: MepVisibleSystems;
  highlightedCircuitId?: string | null;
  highlightedRunId?: string | null;
  onSelectCircuit?: (circuitId: string | null) => void;
  onSelectRun?: (runId: string | null) => void;
  ceilingH?: number; // 实际层高（米），缺省 WALL_H (2.6m)
  fengshui?: FengshuiReport | null; // 格局风水确定性报告
  showFengshuiOverlay?: boolean; // 2D/3D 冲线与明财位叠层开关
  activeFengshuiFindingId?: string | null; // 面板选中的发现条目高亮
  // Demo Mode: smooth 3D camera choreography & live step animations
  demoActive?: boolean;
  demoStepKey?: string;
  demoCameraTarget?: DemoCameraTarget | null;
  demoAnimation?: DemoAnimationKind | null;
};

function Scene3DInner(props: Props) {
  const { floorplan: fp, top, panoramaRoom, finishes, placements, catalog } = props;
  const wallH = props.ceilingH ?? props.mep?.electrical.settings.ceilingH ?? WALL_H;
  const surfaceRef = useRef<HTMLDivElement>(null);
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
  const isMultiLevel = Boolean(props.levels?.enabled && props.levels.levels.length > 1);
  const viewMode: LevelViewMode = resolveLevelViewMode(props.levels);
  const activeLevelIndex = props.levels?.activeLevelIndex ?? 0;

  type RenderedLevel = {
    key: string;
    level?: FloorLevel;
    levelIndex: number;
    offsetY: number;
    slabThicknessM: number;
    wallH: number;
    fp: Floorplan;
    placements: Placement[];
    cabinets?: CabinetSettings;
    cutouts: CutoutOpening[];
    guardrails: ReturnType<typeof computeGuardrailSegments>;
    isActive: boolean;
    isUpperFloor: boolean;
  };

  const renderedLevels: RenderedLevel[] = useMemo(() => {
    if (!isMultiLevel || !props.levels) {
      const singleLvl = props.levels?.levels?.[0];
      return [
        {
          key: singleLvl?.id ?? "lvl-0",
          level: singleLvl,
          levelIndex: singleLvl?.levelIndex ?? 0,
          offsetY: 0,
          slabThicknessM: singleLvl?.slabThicknessM ?? 0.18,
          wallH,
          fp,
          placements,
          cabinets: props.cabinets,
          cutouts: [],
          guardrails: [],
          isActive: true,
          isUpperFloor: false,
        },
      ];
    }

    const sorted = [...props.levels.levels].sort((a, b) => a.levelIndex - b.levelIndex);
    const minLevelIndex = sorted[0].levelIndex;
    const targets =
      panoramaRoom || viewMode === "single"
        ? [sorted.find((l) => l.levelIndex === activeLevelIndex) ?? sorted[0]]
        : sorted;

    return targets.map((lvl) => {
      const lvlFp = resolveLevelFloorplan(fp, props.levels, lvl.levelIndex);
      const offsetY = panoramaRoom ? 0 : computeLevelRenderOffsetY(props.levels!, lvl.levelIndex, viewMode);
      const lvlPlacements = filterPlacementsForLevel(placements, lvl.levelIndex);
      const lvlCabItems = filterCabinetsForLevel(props.cabinets, lvl.levelIndex);
      const lvlCabinets =
        props.cabinets && lvlCabItems.length ? { ...props.cabinets, items: lvlCabItems } : undefined;
      const cutouts = getSlabCutoutPolygonsForLevel(props.levels, lvl.levelIndex);
      const guardrails = computeGuardrailSegments(lvlFp, cutouts);
      return {
        key: lvl.id,
        level: lvl,
        levelIndex: lvl.levelIndex,
        offsetY,
        slabThicknessM: lvl.slabThicknessM ?? 0.18,
        wallH: lvl.ceilingHeightM || wallH,
        fp: lvlFp,
        placements: lvlPlacements,
        cabinets: lvlCabinets,
        cutouts,
        guardrails,
        isActive: lvl.levelIndex === activeLevelIndex,
        isUpperFloor: lvl.levelIndex > minLevelIndex,
      };
    });
  }, [isMultiLevel, props.levels, props.cabinets, fp, placements, wallH, viewMode, activeLevelIndex, panoramaRoom]);

  const activeRendered = renderedLevels.find((l) => l.isActive) ?? renderedLevels[0];

  const { cx, cz, cy, span, effectiveSpan, groundY } = useMemo(() => {
    const allRooms = renderedLevels.flatMap((l) => l.fp.rooms);
    const bb = allRooms.length ? boundsOf(allRooms) : fp.bounds;
    const centerX = (bb.minX + bb.maxX) / 2;
    const centerZ = (bb.minZ + bb.maxZ) / 2;
    const hSpan = Math.max(4, bb.maxX - bb.minX, bb.maxZ - bb.minZ);
    const minY = Math.min(...renderedLevels.map((l) => l.offsetY));
    let maxY = Math.max(...renderedLevels.map((l) => l.offsetY + l.wallH));
    if (isMultiLevel && props.levels && (viewMode === "stacked" || viewMode === "exploded") && props.levels.showExteriorShell !== false) {
      const rb = computeRoofBounds(fp, props.levels, viewMode);
      if (rb) maxY = Math.max(maxY, rb.ridgeY);
    }
    const vSpan = Math.max(2.6, maxY - minY);
    const multiVisible = isMultiLevel && viewMode !== "single" && !panoramaRoom;
    const effSpan = multiVisible ? Math.max(hSpan * 1.15, vSpan * 1.28) : hSpan;
    const targetY = multiVisible ? (minY + maxY) * 0.44 : 0.4;
    return {
      cx: centerX,
      cz: centerZ,
      cy: targetY,
      span: hSpan,
      effectiveSpan: effSpan,
      groundY: Math.min(0, minY) - 0.04,
    };
  }, [renderedLevels, fp, isMultiLevel, props.levels, viewMode, panoramaRoom]);

  const skyPalette = useMemo(() => resolveSkyDomePalette(props.lighting), [props.lighting]);
  const selectable = !!props.onSelect && !panoramaRoom;
  const selectedCabinetId = props.selection?.kind === "cabinet" ? props.selection.cabinetId : null;

  // Smart focus target for Step 3 (3D Custom Cabinet door-opening animation): pick primary wardrobe or TV/living cabinet
  const primaryCabinetFocus = useMemo(() => {
    const items = activeRendered.cabinets?.items;
    if (!items?.length) return null;
    const preferred =
      items.find((c) => c.worldPos && (c.kind === "wardrobe" || c.kind === "tv_wall")) ??
      items.find((c) => c.worldPos) ??
      items[0];
    if (!preferred) return null;
    if (preferred.worldPos) {
      return {
        x: preferred.worldPos.x,
        y: (preferred.worldPos.elevationM ?? 0) + activeRendered.offsetY,
        z: preferred.worldPos.z,
        rotY: (preferred.worldPos.rot * Math.PI) / 180,
      };
    }
    return null;
  }, [activeRendered.cabinets, activeRendered.offsetY]);

  const eye = useMemo(() => {
    if (!panoramaRoom) return null;
    const activeFp = activeRendered.fp;
    const activePl = activeRendered.placements;
    const furniture = activePl.flatMap((p) => {
      const item = catalog.get(p.itemId);
      if (!item || item.shape === "rug" || p.roomId !== panoramaRoom.id) return [];
      const { minX, minZ, maxX, maxZ } = footprint(item, p.x, p.z, p.rot);
      return [[{ x: minX, z: minZ }, { x: maxX, z: minZ }, { x: maxX, z: maxZ }, { x: minX, z: maxZ }]];
    });
    const cam = photoCamera(panoramaRoom, activePl, activeFp.rooms.map((room) => room.polygon), furniture, furniture, activeFp.doors);
    return { ...cam, pos: [cam.pos[0], 1.55, cam.pos[2]] as const };
  }, [catalog, activeRendered, panoramaRoom]);
  const lookTarget = eye ? new THREE.Vector3(...eye.pos) : null;
  const lookVector = eye ? new THREE.Vector3(eye.pos[0] - eye.target[0], 0, eye.pos[2] - eye.target[2]) : null;
  if (lookVector?.lengthSq() === 0) lookVector.z = 1;
  const cameraPosition = lookTarget && lookVector ? lookTarget.clone().add(lookVector.setLength(0.002)) : null;

  return (
    <div className="scene-surface" ref={surfaceRef} data-demo-active={props.demoActive ? "true" : undefined}>
    <div className="scene-labels" ref={setLabels} />
    {labels && <Canvas
      key={`${fp.id}-${panoramaRoom ? `pano-${panoramaRoom.id}` : "scene"}`}
      frameloop="demand"
      shadows={{ enabled: true, type: THREE.PCFShadowMap }}
      dpr={orbiting || dragging ? 1 : [1, 1.75]}
      gl={{ antialias: false, toneMapping: THREE.NoToneMapping, powerPreference: "high-performance" }}
      camera={{
        position: cameraPosition ?? (top ? [cx, effectiveSpan * 1.7 + cy, cz + 0.001] : [cx + effectiveSpan * 0.62, effectiveSpan * 0.92 + cy * 0.65, cz + effectiveSpan * 0.88]),
        fov: eye ? 68 : 38,
        near: eye ? 0.015 : 0.05,
        far: 220,
      }}
      onPointerMissed={() => {
        if (selectable) props.onSelect?.(null);
      }}
    >
      <DemandSync trigger={[fp, placements, finishes, props.tiling, props.cabinets, props.cabinetDoorsOpen, props.ceilingWall, props.lighting, props.openings, props.levels, props.renovation, props.customAssets, props.selection, props.north, top, props.cutaway, props.highlight, props.xray, props.mep, props.mepVisibleSystems, props.highlightedCircuitId, props.highlightedRunId, wallH, props.focusRooms, panoramaRoom, orbiting, dragging, viewMode, activeLevelIndex, props.demoActive, props.demoStepKey, props.demoAnimation, props.fengshui, props.showFengshuiOverlay, props.activeFengshuiFindingId]} />
      <color attach="background" args={[skyPalette.backgroundHex]} />
      {/* Stage 9: Outdoor Horizon & Sky Environment Dome driven by LightingSettings hour/mood */}
      <OutdoorSkyDome center={[cx, 0, cz]} radius={Math.max(54, effectiveSpan * 4.8)} palette={skyPalette} />
      <Environment files="/hdri/lebombo_1k.hdr" environmentIntensity={skyPalette.envIntensity} />
      <LightingRig
        floorplan={activeRendered.fp}
        lighting={props.lighting}
        market={props.market ?? "SG"}
        northDeg={props.north}
        household={props.household}
        finishes={finishes}
        placements={activeRendered.placements}
        catalog={catalog}
        electrical={props.mep?.electrical}
        wallH={activeRendered.wallH}
        panorama={!!eye}
      />
      {/* 地基：接住阴影（点击空白处清除选中） */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[cx, groundY, cz]}
        receiveShadow
        onClick={(e) => {
          if (!selectable) return;
          e.stopPropagation();
          props.onSelect?.(null);
        }}
      >
        <planeGeometry args={[effectiveSpan * 5, effectiveSpan * 5]} />
        <meshStandardMaterial color={skyPalette.groundHex} roughness={0.95} />
      </mesh>
      {/* Kujiale-Grade 3D X-Ray MEP Overlay (active floor conduits/pipes + multi-level inter-floor vertical risers) */}
      {props.xray && !eye && props.mep && (
        <MepOverlay3D
          electrical={props.mep.electrical}
          plumbing={props.mep.plumbing}
          heating={props.mep.heating}
          levels={props.levels}
          activeLevelIndex={activeLevelIndex}
          viewMode={viewMode}
          activeOffsetY={activeRendered.offsetY}
          wallH={activeRendered.wallH}
          lang={props.lang}
          visibleSystems={props.mepVisibleSystems ?? DEFAULT_MEP_VISIBLE}
          highlightedCircuitId={props.highlightedCircuitId}
          highlightedRunId={props.highlightedRunId}
          onSelectCircuit={props.onSelectCircuit}
          onSelectRun={props.onSelectRun}
        />
      )}

      {/* 格局风水叠层：冲线虚线带 + 明财位翠金信标 + 指北标（2D 顶视贴地 / 3D 抬升视线高度） */}
      {props.showFengshuiOverlay && props.fengshui && !eye && (
        <FengshuiOverlay3D
          report={props.fengshui}
          activeFindingId={props.activeFengshuiFindingId}
          lang={props.lang}
          top={!!top}
          offsetY={activeRendered.offsetY}
          bounds={activeRendered.fp.bounds}
        />
      )}

      {/* Multi-Level 3D Orchestrator: Single / Stacked / Exploded Floors + X-Ray Ghosting */}
      <MepGhostContext.Provider value={{ xrayGhost: Boolean(props.xray && !eye), ghostOpacity: 0.18 }}>
        {renderedLevels.map((rl) => {
          const showFloorLabels = !eye && (!isMultiLevel || rl.isActive || viewMode === "single");
          const isPrimaryDecorFloor = isMultiLevel ? rl.isActive : true;
          return (
            <group
              key={rl.key}
              name={`villa-level-${rl.levelIndex}`}
              position={[0, rl.offsetY, 0]}
            >
              {rl.fp.rooms.map((r) => (
                <RoomFloor
                  key={r.id}
                  room={r}
                  lang={props.lang}
                  label={showFloorLabels}
                  ceiling={!!eye}
                  wallH={rl.wallH}
                  finishes={finishes}
                  roomTiling={props.tiling?.rooms?.[r.id]}
                  designId={props.designId}
                  customFloor={props.customAssets?.roomFloors?.[r.id]}
                  labels={labels}
                  units={props.units ?? "metric"}
                  focus={!eye && !!props.focusRooms?.includes(r.id)}
                  selected={props.selection?.kind === "room" && props.selection.roomId === r.id}
                  onSelect={selectable ? () => props.onSelect?.({ kind: "room", roomId: r.id }) : undefined}
                  cutouts={rl.cutouts}
                  isUpperFloor={rl.isUpperFloor}
                  slabThicknessM={rl.slabThicknessM}
                />
              ))}
              <DemoWallRiseGroup
                active={Boolean(props.demoActive && props.demoAnimation === "wall_rise" && !eye)}
                stepKey={props.demoStepKey}
              >
                <Walls
                  fp={rl.fp}
                  lang={props.lang}
                  top={!!top}
                  cutaway={!!props.cutaway && !eye && !top}
                  panorama={!!eye}
                  xray={!!props.xray && !eye}
                  wallH={rl.wallH}
                  center={{ x: cx, z: cz }}
                  finishes={finishes}
                  designId={props.designId}
                  customWalls={props.customAssets?.roomWalls}
                  glassReflectivity={skyPalette.glassReflectivity}
                  selectedWallIdx={rl.isActive && props.selection?.kind === "wall" ? props.selection.wallIdx : null}
                  onSelectWall={selectable && rl.isActive ? (sel) => props.onSelect?.(sel) : undefined}
                  cutouts={rl.cutouts}
                />
              </DemoWallRiseGroup>
              <XrayGhostWrapper active={Boolean(props.xray && !eye)} opacity={0.18}>
                {rl.placements.map((p) => {
                  const it = props.catalog.get(p.itemId);
                  const isSel = props.selection?.kind === "furniture" && props.selection.uid === p.uid;
                  return it ? (
                    <Furniture
                      key={p.uid}
                      p={p}
                      item={it}
                      lang={props.lang}
                      currency={props.currency}
                      highlight={!eye && (props.highlight === p.uid || isSel)}
                      selected={isSel}
                      still={!!eye}
                      labels={labels}
                      onMove={eye ? undefined : props.onMove}
                      onSelect={selectable ? () => props.onSelect?.({ kind: "furniture", uid: p.uid }) : undefined}
                      setDragging={setDragging}
                      units={props.units ?? "metric"}
                      levelOffsetY={rl.offsetY}
                    />
                  ) : null;
                })}
                {/* Stage 9: Raycast selection wrapper around CabinetMeshes (zero modification to CabinetMeshes.tsx!) */}
                <group
                  onClick={(e) => {
                    if (!selectable) return;
                    let obj: THREE.Object3D | null = e.object;
                    while (obj) {
                      if (obj.name.startsWith("custom-cabinet-")) {
                        e.stopPropagation();
                        props.onSelect?.({ kind: "cabinet", cabinetId: obj.name.slice("custom-cabinet-".length) });
                        return;
                      }
                      obj = obj.parent;
                    }
                  }}
                >
                  <CabinetMeshes
                    cabinets={rl.cabinets}
                    floorplan={rl.fp}
                    highlightId={selectedCabinetId}
                    doorsOpen={props.cabinetDoorsOpen}
                  />
                </group>
                {isPrimaryDecorFloor && (() => {
                  // Kujiale / Coohom standard: opaque ceiling slabs ONLY in 720° panorama; Demo Step 4
                  // (hardfinish_pulse) gets an underside-only preview so bird's-eye never sees an opaque lid.
                  const ceilingVis = resolveCeilingVisibility({
                    eye: !!eye,
                    top: !!top,
                    cutaway: !!props.cutaway,
                    demoHardfinishPulse: Boolean(props.demoActive && props.demoAnimation === "hardfinish_pulse"),
                  });
                  return (
                    <CeilingWallMeshes
                      ceilingWall={props.ceilingWall}
                      floorplan={rl.fp}
                      wallH={rl.wallH}
                      showCeiling={ceilingVis.show}
                      undersideOnly={ceilingVis.undersideOnly}
                      covePulse={Boolean(props.demoActive && props.demoAnimation === "hardfinish_pulse")}
                    />
                  );
                })()}
              </XrayGhostWrapper>
              {isPrimaryDecorFloor && (
                <RenovationMeshes renovation={props.renovation} floorplan={rl.fp} ceilingH={rl.wallH} />
              )}
              {/* Parametric 3D Staircase & Upper-Floor Glass/Timber Safety Guardrails */}
              {rl.level?.stairSpec && (
                <StaircaseMeshUnit level={rl.level} household={props.household} elevationOffsetY={0} />
              )}
              {rl.guardrails.length > 0 && <GuardrailMeshes segments={rl.guardrails} />}
            </group>
          );
        })}

        {/* Parametric Openings + Architectural Exterior Shell (ghosted in X-Ray so multi-floor MEP risers stay crisp) */}
        <XrayGhostWrapper active={Boolean(props.xray && !eye)} opacity={0.18}>
          <OpeningsLevelsMeshes
            openings={props.openings}
            levels={props.levels}
            floorplan={fp}
            household={props.household}
            sceneManagesLevels
          />
        </XrayGhostWrapper>
      </MepGhostContext.Provider>
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <N8AO halfRes aoRadius={0.7} distanceFalloff={0.8} intensity={4.5} quality="medium" />
        <SMAA />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <Vignette offset={0.25} darkness={0.28} />
      </EffectComposer>
      {lookTarget
        ? <OrbitControls makeDefault target={lookTarget} enablePan={false} enableZoom={false} minDistance={0.002} maxDistance={0.002} enableDamping rotateSpeed={-0.48} minPolarAngle={0.1} maxPolarAngle={Math.PI - 0.1} onStart={() => handleOrbit(true)} onEnd={() => handleOrbit(false)} />
        : (
          <SceneOrbitControls
            top={!!top}
            cx={cx}
            cy={cy}
            cz={cz}
            span={effectiveSpan}
            viewMode={viewMode}
            dragging={dragging}
            onInteract={handleOrbit}
            demoActive={Boolean(props.demoActive)}
            demoStepKey={props.demoStepKey}
            demoCameraTarget={props.demoCameraTarget ?? null}
            cabinetFocus={primaryCabinetFocus}
            surfaceRef={surfaceRef}
          />
        )}

    </Canvas>}
    </div>
  );
}

const Scene3D = memo(Scene3DInner);
export default Scene3D;

// ---------------- Stage 9: Outdoor Sky & Horizon Environment Dome ----------------

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunHalo;
  uniform vec3 uSunDir;
  varying vec3 vWorldDir;
  void main() {
    vec3 d = normalize(vWorldDir);
    float h = d.y;
    vec3 col;
    if (h >= 0.0) {
      float t = pow(clamp(h, 0.0, 1.0), 0.58);
      col = mix(uHorizon, uZenith, t);
    } else {
      float t = pow(clamp(-h * 2.2, 0.0, 1.0), 0.7);
      col = mix(uHorizon, uGround, t);
    }
    // Soft horizon atmospheric glow & golden-hour solar halo
    float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
    float halo = pow(sunDot, 12.0) * 0.38 + pow(sunDot, 96.0) * 0.55;
    float horizonBand = exp(-abs(h) * 14.0) * 0.14;
    col = mix(col, uSunHalo, clamp(halo + horizonBand * max(sunDot, 0.25), 0.0, 0.85));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function OutdoorSkyDome({ center, radius, palette }: { center: [number, number, number]; radius: number; palette: SkyDomePalette }) {
  const mat = useMemo(() => {
    const elev = palette.sunElevationNorm * (Math.PI * 0.45);
    const sunDir = new THREE.Vector3(
      Math.cos(elev) * Math.sin(palette.sunAzimuthRad),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(palette.sunAzimuthRad),
    ).normalize();
    return new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(palette.zenithHex) },
        uHorizon: { value: new THREE.Color(palette.horizonHex) },
        uGround: { value: new THREE.Color(palette.groundHex) },
        uSunHalo: { value: new THREE.Color(palette.sunHaloHex) },
        uSunDir: { value: sunDir },
      },
    });
  }, [palette]);

  useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh position={center} material={mat} renderOrder={-10} raycast={() => null}>
      <sphereGeometry args={[radius, 32, 20]} />
    </mesh>
  );
}

/** Stage 9: Loads an uploaded custom showroom texture and calibrates RepeatWrapping to real-world mm dimensions. */
function useCustomSurfaceTexture(
  designId: string | undefined,
  binding: CustomSurfaceBinding | undefined,
  repeatScaleX = 1,
  repeatScaleY = 1,
): THREE.Texture | null {
  const invalidate = useThree((s) => s.invalidate);
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const url = designId && binding ? customAssetUrl(designId, binding.assetId) : null;
  const wMm = binding?.widthMm ?? 800;
  const hMm = binding?.heightMm ?? 800;

  useEffect(() => {
    if (!url) {
      setTex(null);
      return;
    }
    let alive = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (loaded) => {
        if (!alive) {
          loaded.dispose();
          return;
        }
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.RepeatWrapping;
        const rx = repeatScaleX / Math.max(0.05, wMm / 1000);
        const ry = repeatScaleY / Math.max(0.05, hMm / 1000);
        loaded.repeat.set(rx, ry);
        loaded.anisotropy = 8;
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.needsUpdate = true;
        setTex(loaded);
        invalidate();
      },
      undefined,
      () => {
        if (alive) setTex(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [url, wMm, hMm, repeatScaleX, repeatScaleY, invalidate]);

  useEffect(() => {
    return () => {
      tex?.dispose();
    };
  }, [tex]);

  return tex;
}

/** 按需渲染同步器：状态变化时主动请求一帧重绘，静止后 GPU 占用归零 */
function DemandSync({ trigger }: { trigger: unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [invalidate, trigger]);
  return null;
}

function cubicEaseInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function cubicEaseOut(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** Step 1 architectural reveal: walls gracefully rise from 2D blueprint (scaleY 0.14) to full 3D height. */
function DemoWallRiseGroup({
  active,
  stepKey,
  children,
}: {
  active: boolean;
  stepKey?: string;
  children: React.ReactNode;
}) {
  const grpRef = useRef<THREE.Group>(null);
  const progressRef = useRef(1);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const grp = grpRef.current;
    if (!active || prefersReducedMotion()) {
      progressRef.current = 1;
      if (grp) grp.scale.y = 1;
      invalidate();
      return;
    }
    progressRef.current = 0;
    if (grp) grp.scale.y = 0.14;
    invalidate();
  }, [active, stepKey, invalidate]);

  useFrame((state, delta) => {
    const grp = grpRef.current;
    if (!grp) return;
    if (!active || progressRef.current >= 1) {
      if (grp.scale.y !== 1) {
        grp.scale.y = 1;
        state.invalidate();
      }
      return;
    }
    progressRef.current = Math.min(1, progressRef.current + Math.min(delta, 0.05) / 1.35);
    const e = cubicEaseOut(progressRef.current);
    grp.scale.y = 0.14 + 0.86 * e;
    state.invalidate();
  });

  return <group ref={grpRef}>{children}</group>;
}

/** 3D / 俯视共用同一个 WebGL 上下文：支持普通切视图 + Demo Mode 平滑相机运镜（DemoCameraRig）与柔和巡航 */
function SceneOrbitControls({
  top,
  cx,
  cy,
  cz,
  span,
  viewMode,
  dragging,
  onInteract,
  demoActive,
  demoStepKey,
  demoCameraTarget,
  cabinetFocus,
  surfaceRef,
}: {
  top: boolean;
  cx: number;
  cy: number;
  cz: number;
  span: number;
  viewMode: LevelViewMode;
  dragging: boolean;
  onInteract: (active: boolean) => void;
  demoActive?: boolean;
  demoStepKey?: string;
  demoCameraTarget?: DemoCameraTarget | null;
  cabinetFocus?: { x: number; y: number; z: number; rotY?: number } | null;
  surfaceRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const { camera, invalidate } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const first = useRef(true);
  const userDraggedRef = useRef(false);
  const lastTelemetryRef = useRef(0);
  const cabinetFocusRef = useRef(cabinetFocus);
  cabinetFocusRef.current = cabinetFocus;
  const flyRef = useRef<{
    active: boolean;
    elapsed: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromLook: THREE.Vector3;
    toLook: THREE.Vector3;
  } | null>(null);

  // Standard (non-demo) camera snap on top / floorplan / viewMode changes
  useEffect(() => {
    if (demoActive) return;
    flyRef.current = null;
    if (first.current) {
      first.current = false;
      return;
    }
    if (top) camera.position.set(cx, span * 1.7 + cy, cz + 0.001);
    else camera.position.set(cx + span * 0.62, span * 0.92 + cy * 0.65, cz + span * 0.88);
    if (controls.current) {
      controls.current.target.set(cx, cy, cz);
      controls.current.update();
    } else {
      camera.lookAt(cx, cy, cz);
    }
    invalidate();
  }, [demoActive, top, cx, cy, cz, span, viewMode, camera, invalidate]);

  // Demo Mode: launch smooth cubicEaseInOut fly-to choreography on every step change
  useEffect(() => {
    if (!demoActive || !demoCameraTarget) {
      flyRef.current = null;
      if (surfaceRef?.current) delete surfaceRef.current.dataset.demoCam;
      return;
    }
    userDraggedRef.current = false;
    const reduced = prefersReducedMotion();
    const bounds = { cx, cy, cz, span };
    const dest = resolveDemoCameraWorld(demoCameraTarget, bounds, { cabinetFocus: cabinetFocusRef.current });
    const toPos = new THREE.Vector3(...dest.pos);
    const toLook = new THREE.Vector3(...dest.lookAt);

    if (reduced) {
      camera.position.copy(toPos);
      if (controls.current) {
        controls.current.target.copy(toLook);
        controls.current.update();
      } else {
        camera.lookAt(toLook);
      }
      flyRef.current = null;
      if (surfaceRef?.current) {
        surfaceRef.current.dataset.demoCam = `${toPos.x.toFixed(2)},${toPos.y.toFixed(2)},${toPos.z.toFixed(2)}`;
      }
      invalidate();
      return;
    }

    let fromPos: THREE.Vector3;
    let fromLook: THREE.Vector3;
    if (demoCameraTarget.introPos) {
      const intro = resolveDemoCameraWorld(demoCameraTarget, bounds, { useIntro: true });
      fromPos = new THREE.Vector3(...intro.pos);
      fromLook = new THREE.Vector3(...intro.lookAt);
      camera.position.copy(fromPos);
      if (controls.current) {
        controls.current.target.copy(fromLook);
        controls.current.update();
      } else {
        camera.lookAt(fromLook);
      }
    } else {
      fromPos = camera.position.clone();
      fromLook = controls.current ? controls.current.target.clone() : new THREE.Vector3(cx, cy, cz);
    }

    flyRef.current = {
      active: true,
      elapsed: 0,
      duration: Math.max(0.4, (demoCameraTarget.transitionMs ?? 1100) / 1000),
      fromPos,
      toPos,
      fromLook,
      toLook,
    };
    invalidate();
  }, [demoActive, demoStepKey, demoCameraTarget, cx, cy, cz, span, camera, invalidate, surfaceRef]);

  // 60fps DemoAnimationDriver under frameloop="demand" — stops immediately when demoActive exits
  useFrame((state, delta) => {
    if (!demoActive || !demoCameraTarget) return;
    const ctrl = controls.current;
    const dt = Math.min(delta, 0.05);
    let moved = false;

    const fly = flyRef.current;
    if (fly && fly.active && !userDraggedRef.current) {
      fly.elapsed += dt;
      const t = Math.min(1, fly.elapsed / fly.duration);
      const e = cubicEaseInOut(t);
      camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
      if (ctrl) {
        ctrl.target.lerpVectors(fly.fromLook, fly.toLook, e);
        ctrl.update();
      } else {
        const curLook = new THREE.Vector3().lerpVectors(fly.fromLook, fly.toLook, e);
        camera.lookAt(curLook);
      }
      if (t >= 1) fly.active = false;
      moved = true;
    } else if (
      demoCameraTarget.slowOrbitDegPerSec &&
      !userDraggedRef.current &&
      !prefersReducedMotion()
    ) {
      const pivot = ctrl ? ctrl.target : new THREE.Vector3(cx, cy, cz);
      const offset = camera.position.clone().sub(pivot);
      const rad = THREE.MathUtils.degToRad(demoCameraTarget.slowOrbitDegPerSec) * dt;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const nx = offset.x * cos - offset.z * sin;
      const nz = offset.x * sin + offset.z * cos;
      offset.x = nx;
      offset.z = nz;
      camera.position.copy(pivot).add(offset);
      if (ctrl) ctrl.update();
      else camera.lookAt(pivot);
      moved = true;
    }

    if (moved) {
      state.invalidate();
      const now = performance.now();
      if (surfaceRef?.current && now - lastTelemetryRef.current > 120) {
        lastTelemetryRef.current = now;
        surfaceRef.current.dataset.demoCam = `${camera.position.x.toFixed(2)},${camera.position.y.toFixed(2)},${camera.position.z.toFixed(2)}`;
      }
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={!dragging}
      target={[cx, cy, cz]}
      maxPolarAngle={Math.PI / 2.15}
      minDistance={2.2}
      maxDistance={Math.max(24, span * 3.2)}
      enableDamping
      onStart={() => {
        if (demoActive) {
          userDraggedRef.current = true;
          if (flyRef.current) flyRef.current.active = false;
        }
        onInteract(true);
      }}
      onEnd={() => onInteract(false)}
    />
  );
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

function RoomFloor({
  room,
  lang,
  label,
  ceiling,
  wallH,
  finishes,
  roomTiling,
  designId,
  customFloor,
  labels,
  units,
  focus,
  selected,
  onSelect,
  cutouts,
  isUpperFloor,
  slabThicknessM,
}: {
  room: Room;
  lang: Lang;
  label: boolean;
  ceiling: boolean;
  wallH: number;
  finishes?: Finishes;
  roomTiling?: RoomFloorTiling;
  designId?: string;
  customFloor?: CustomSurfaceBinding;
  labels: HTMLDivElement;
  units: Units;
  focus: boolean;
  selected?: boolean;
  onSelect?: () => void;
  cutouts?: CutoutOpening[];
  isUpperFloor?: boolean;
  slabThicknessM?: number;
}) {
  const gl = useThree((s) => s.gl);
  const geo = useMemo(() => {
    const built = buildRoomFloorShape(room.polygon, cutouts ?? []);
    return built ? new THREE.ShapeGeometry(built.shape) : null;
  }, [room, cutouts]);
  useEffect(() => () => { geo?.dispose(); }, [geo]);

  // Stage 9: Matched procedural PBR texture triplet (albedo + bumpMap + roughnessMap)
  const pbr = useMemo(() => {
    if (roomTiling) return pbrTilingSet(roomTiling, gl);
    if (room.kind === "courtyard") return pbrTileFloor("#b5c2a4", 0.45, "travertine", gl);
    if (room.kind === "terrace" || room.kind === "balcony") return pbrTileFloor("#bdb8ae", 0.3, "travertine", gl);
    if (room.kind === "garage" || room.kind === "basement") return pbrTileFloor("#c9ccd1", 0.6, "porcelain", gl);
    if (room.kind === "genkan") return pbrTileFloor("#cfc8bd", 0.45, "travertine", gl);
    if (room.kind === "washitsu") return pbrWoodFloor("oak", "#c9c497", gl);
    if (
      room.kind === "living" ||
      room.kind === "dining" ||
      room.kind === "bedroom" ||
      room.kind === "study" ||
      room.kind === "stairwell" ||
      room.kind === "void" ||
      room.kind === "other"
    ) {
      if (finishes?.floor === "tile") return pbrTileFloor("#dcd6cb", 0.6, "travertine", gl);
      if (finishes?.floor === "walnut") return pbrWoodFloor("walnut", "#84573b", gl);
      return pbrWoodFloor("oak", room.kind === "bedroom" ? "#cfa77c" : "#c9a27a", gl);
    }
    return pbrTileFloor(room.kind === "bathroom" || room.kind === "laundry" ? "#e6e8e8" : "#ece8e1", 0.6, "porcelain", gl);
  }, [room.kind, finishes?.floor, roomTiling, gl]);

  // Optional custom uploaded showroom texture override
  const customMap = useCustomSurfaceTexture(designId, customFloor, 1, 1);

  const c = room.polygon.reduce((a, p) => ({ x: a.x + p.x / room.polygon.length, z: a.z + p.z / room.polygon.length }), { x: 0, z: 0 });
  if (!geo) {
    // Open upper-floor double-height void or stairwell hole: omit solid slab!
    return label ? (
      <SceneLabel layer={labels} position={[c.x, 0.05, c.z]} title={room.name[lang]} />
    ) : null;
  }

  return (
    <group>
      <mesh
        geometry={geo}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          if (!onSelect) return;
          e.stopPropagation();
          onSelect();
        }}
      >
        <meshStandardMaterial
          map={customMap ?? pbr.map}
          bumpMap={customMap ? null : pbr.bumpMap}
          bumpScale={customMap ? 0 : pbr.bumpScale}
          roughnessMap={customMap ? null : pbr.roughnessMap}
          roughness={customMap ? 0.52 : pbr.roughness}
          metalness={pbr.metalness}
          envMapIntensity={pbr.envMapIntensity}
        />
      </mesh>
      {/* Upper-floor structural slab underside so atriums & exploded views show realistic slab thickness */}
      {isUpperFloor && (
        <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -(slabThicknessM ?? 0.18), 0]} receiveShadow>
          <meshStandardMaterial color="#d9d4cb" roughness={0.92} side={THREE.DoubleSide} />
        </mesh>
      )}
      {ceiling && <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, wallH, 0]}>
        <meshStandardMaterial color="#f8f5ec" side={THREE.BackSide} roughness={1} />
      </mesh>}
      {(focus || selected) && (
        <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
          <meshBasicMaterial color="#2563EB" transparent opacity={selected ? 0.16 : 0.22} depthWrite={false} />
        </mesh>
      )}
      {label && (
        <SceneLabel layer={labels} position={[c.x, 0.03, c.z]} title={`${focus || selected ? "● " : ""}${room.name[lang]} · ${fmtArea(room.area, units)}`} />
      )}
    </group>
  );
}

const DIR_LABELS: Record<"N" | "S" | "E" | "W", Record<Lang, string>> = {
  N: { en: "North wall", "zh-Hans": "北墙", "zh-Hant": "北牆", ja: "北壁" },
  S: { en: "South wall", "zh-Hans": "南墙", "zh-Hant": "南牆", ja: "南壁" },
  E: { en: "East wall", "zh-Hans": "东墙", "zh-Hant": "東牆", ja: "東壁" },
  W: { en: "West wall", "zh-Hans": "西墙", "zh-Hant": "西牆", ja: "西壁" },
};

function wallOwnerInfo(w: WallWithOpenings, fp: Floorplan, lang: Lang): { roomId?: string; label: string } {
  const probeA = { x: w.mid.x - w.n.x * 0.22, z: w.mid.z - w.n.z * 0.22 };
  const probeB = { x: w.mid.x + w.n.x * 0.22, z: w.mid.z + w.n.z * 0.22 };
  const room = fp.rooms.find((r) => pointInPolygon(probeA, r.polygon)) ?? fp.rooms.find((r) => pointInPolygon(probeB, r.polygon));
  const dir: "N" | "S" | "E" | "W" =
    Math.abs(w.n.z) >= Math.abs(w.n.x) ? (w.n.z < 0 ? "N" : "S") : w.n.x >= 0 ? "E" : "W";
  const dirText = DIR_LABELS[dir][lang];
  return {
    roomId: room?.id,
    label: room ? `${room.name[lang]} · ${dirText}` : dirText,
  };
}

/** Stage 2 + Stage 9 + Villa B-1: 墙体真实门窗开洞 + 挑空观景廊自动敞开 + PBR 物理材质 + 点击选中墙面 */
function Walls({
  fp,
  lang,
  top,
  cutaway,
  center,
  panorama,
  xray,
  wallH,
  finishes,
  designId,
  customWalls,
  glassReflectivity,
  selectedWallIdx,
  onSelectWall,
  cutouts,
}: {
  fp: Floorplan;
  lang: Lang;
  top: boolean;
  cutaway: boolean;
  center: Pt;
  panorama: boolean;
  xray?: boolean;
  wallH: number;
  finishes?: Finishes;
  designId?: string;
  customWalls?: Record<string, CustomSurfaceBinding>;
  glassReflectivity: number;
  selectedWallIdx: number | null;
  onSelectWall?: (sel: Extract<CanvasSelection, { kind: "wall" }>) => void;
  cutouts?: CutoutOpening[];
}) {
  const effectiveH = cutaway ? Math.min(wallH, CUTAWAY_H) : wallH;
  const walls = useMemo(() => {
    const raw = buildWallOpenings(fp, wallH, center, cutaway ? CUTAWAY_H : undefined);
    if (!cutouts?.length) return raw;
    return raw.filter((w) => !isOpenAtriumGalleryEdge(w.mid, w.n, fp, cutouts));
  }, [fp, wallH, center.x, center.z, cutaway, cutouts]);
  return (
    <group>
      {walls.map((w, i) => {
        const owner = wallOwnerInfo(w, fp, lang);
        const wallBinding = (owner.roomId ? customWalls?.[owner.roomId] : undefined) ?? customWalls?.["*"];
        return (
          <Wall
            key={i}
            w={w}
            solid={top || panorama || cutaway}
            cutaway={cutaway}
            xray={!!xray}
            effectiveH={effectiveH}
            finishes={finishes}
            designId={designId}
            customWall={wallBinding}
            glassReflectivity={glassReflectivity}
            selected={selectedWallIdx === i}
            onSelect={
              onSelectWall
                ? () => onSelectWall({ kind: "wall", wallIdx: i, roomId: owner.roomId, label: owner.label, lenM: w.len })
                : undefined
            }
          />
        );
      })}
    </group>
  );
}

const FRAME_T = 0.045;
const DOOR_FRAME_COLOR = "#d4c4ae";
const WIN_FRAME_COLOR = "#383c42";
const WIN_SILL_COLOR = "#ebe6dc";
const CUT_CAP_COLOR = "#6f675c";

function Wall({
  w,
  solid,
  cutaway,
  xray,
  effectiveH,
  finishes,
  designId,
  customWall,
  glassReflectivity,
  selected,
  onSelect,
}: {
  w: WallWithOpenings;
  solid: boolean;
  cutaway: boolean;
  xray: boolean;
  effectiveH: number;
  finishes?: Finishes;
  designId?: string;
  customWall?: CustomSurfaceBinding;
  glassReflectivity: number;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const color = finishes?.wallColor ?? "#f6f3ee";
  const pattern = finishes?.wallpaper ?? "plain";
  const pbr = useMemo(() => pbrPlasterWall(color, pattern, w.len, gl), [color, pattern, w.len, gl]);
  const customMap = useCustomSurfaceTexture(designId, customWall, Math.max(0.5, w.len), Math.max(0.5, effectiveH));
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
        mat.opacity = next * 0.28;
      } else {
        mat.opacity = next;
        const flags = resolveWallMaterialFlags(next);
        if (mat.transparent !== flags.transparent) {
          mat.transparent = flags.transparent;
          mat.needsUpdate = true;
        }
        mat.depthWrite = flags.depthWrite;
      }
      if (obj.userData.wallPanel) m.castShadow = next > 0.6;
    });
    if (next !== target) invalidate();
  });

  return (
    <group ref={groupRef} position={[w.mid.x, 0, w.mid.z]} rotation={[0, -w.ang, 0]}>
      {w.panels.map((p, idx) => (
        <group key={`p-${idx}`}>
          <mesh
            position={[p.cx, p.y0 + p.h / 2, 0]}
            castShadow
            receiveShadow
            userData={{ wallPanel: true }}
            onClick={(e) => {
              if (!onSelect || opacityRef.current < 0.5) return;
              e.stopPropagation();
              onSelect();
            }}
          >
            <boxGeometry args={[p.w + (w.openings.length ? 0.01 : WALL_T), p.h, WALL_T]} />
            <meshStandardMaterial
              color="#ffffff"
              map={customMap ?? pbr.map}
              bumpMap={customMap ? null : pbr.bumpMap}
              bumpScale={customMap ? 0 : pbr.bumpScale}
              roughnessMap={customMap ? null : pbr.roughnessMap}
              roughness={customMap ? 0.78 : pbr.roughness}
              envMapIntensity={pbr.envMapIntensity}
              emissive={selected ? "#2563EB" : "#000000"}
              emissiveIntensity={selected ? 0.14 : 0}
            />
          </mesh>
          {/* Low-wall cutaway architectural top section cap */}
          {cutaway && p.y0 + p.h >= effectiveH - 0.02 && (
            <mesh position={[p.cx, effectiveH + 0.008, 0]}>
              <boxGeometry args={[p.w + (w.openings.length ? 0.012 : WALL_T), 0.016, WALL_T + 0.008]} />
              <meshStandardMaterial color={CUT_CAP_COLOR} roughness={0.85} />
            </mesh>
          )}
        </group>
      ))}
      {w.skirting.map((sk, idx) => (
        <mesh key={`sk-${idx}`} position={[sk.cx, 0.045, 0]}>
          <boxGeometry args={[sk.w + (w.openings.length ? 0.01 : WALL_T), 0.09, WALL_T + 0.018]} />
          <meshStandardMaterial color="#e3ddd3" roughness={0.55} />
        </mesh>
      ))}
      {/* Parametric door casings & window frames / sills / mullions / physical reflective glass */}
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
              <mesh position={[cx - ow / 2 + FRAME_T / 2, visH / 2, 0]} castShadow>
                <boxGeometry args={[FRAME_T, visH, WALL_T + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.52} />
              </mesh>
              <mesh position={[cx + ow / 2 - FRAME_T / 2, visH / 2, 0]} castShadow>
                <boxGeometry args={[FRAME_T, visH, WALL_T + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.52} />
              </mesh>
              {hasHeader && (
                <mesh position={[cx, op.top - FRAME_T / 2, 0]} castShadow>
                  <boxGeometry args={[ow, FRAME_T, WALL_T + 0.022]} />
                  <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.52} />
                </mesh>
              )}
            </group>
          );
        }

        // Window: sill ledge + outer anodized frame + center mullion + physical specular glass pane
        const hasTopBar = effectiveH >= op.top - 0.02;
        const cy = op.bottom + visH / 2;
        return (
          <group key={`op-${idx}`}>
            <mesh position={[cx, op.bottom + 0.015, 0]} castShadow receiveShadow>
              <boxGeometry args={[ow + 0.06, 0.032, WALL_T + 0.055]} />
              <meshStandardMaterial color={WIN_SILL_COLOR} roughness={0.42} envMapIntensity={0.8} />
            </mesh>
            <mesh position={[cx - ow / 2 + FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, WALL_T * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
            </mesh>
            <mesh position={[cx + ow / 2 - FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, WALL_T * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
            </mesh>
            {ow >= 1.1 && (
              <mesh position={[cx, cy, 0]}>
                <boxGeometry args={[FRAME_T * 0.7, visH, WALL_T * 0.55]} />
                <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
              </mesh>
            )}
            {hasTopBar && (
              <mesh position={[cx, op.top - FRAME_T / 2, 0]}>
                <boxGeometry args={[ow, FRAME_T, WALL_T * 0.72]} />
                <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
              </mesh>
            )}
            {/* Stage 9: Physical window glass pane with realistic clearcoat sheen & HDRI reflection */}
            <mesh position={[cx, cy, 0]} userData={{ glass: true }}>
              <boxGeometry args={[Math.max(0.05, ow - FRAME_T * 2), Math.max(0.05, visH - FRAME_T), 0.014]} />
              <meshPhysicalMaterial
                color="#d8eefc"
                roughness={0.05}
                metalness={0.08}
                reflectivity={glassReflectivity}
                clearcoat={1}
                clearcoatRoughness={0.04}
                ior={1.52}
                envMapIntensity={1.4}
                transparent
                opacity={0.28}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// ---------------- 家具 ----------------

function Furniture({
  p,
  item,
  lang,
  currency,
  highlight,
  selected,
  still,
  labels,
  onMove,
  onSelect,
  setDragging,
  units,
  levelOffsetY = 0,
}: {
  p: Placement;
  item: CatalogItem;
  lang: Lang;
  currency: { code: string; perCny: number };
  highlight: boolean;
  selected?: boolean;
  still?: boolean;
  labels: HTMLDivElement;
  onMove?: (uid: string, x: number, z: number) => void;
  onSelect?: () => void;
  setDragging: (v: boolean) => void;
  units: Units;
  levelOffsetY?: number;
}) {
  const gl = useThree((s) => s.gl);
  const ref = useRef<THREE.Group>(null);
  const born = useRef(performance.now());
  const [hover, setHover] = useState(false);
  const [drag, setDrag] = useState(false);
  const dragPos = useRef<{ dx: number; dz: number; x: number; z: number } | null>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -levelOffsetY), [levelOffsetY]);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const shadowTex = useMemo(() => contactShadowTexture(gl), [gl]);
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
        if ((!onMove && !onSelect) || still) return;
        e.stopPropagation();
        if (!onMove) {
          onSelect?.();
          return;
        }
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
        if (Math.hypot(nx - p.x, nz - p.z) >= 0.015) {
          onMove(p.uid, nx, nz);
        } else {
          // Stage 9: clean click without dragging selects this furniture item for the floating context bar
          onSelect?.();
        }
      }}
      onPointerCancel={() => {
        if (!dragPos.current) return;
        dragPos.current = null;
        setDrag(false);
        setDragging(false);
      }}
    >
      {/* Stage 9: Subtle contact grounding shadow decal under furniture */}
      {item.shape !== "rug" && (
        <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[item.w * 1.18, item.d * 1.18]} />
          <meshBasicMaterial map={shadowTex} transparent opacity={0.44} depthWrite={false} />
        </mesh>
      )}
      {item.model ? (
        <Suspense fallback={<Procedural item={item} />}>
          <ModelFit id={item.model} w={item.w} d={item.d} h={item.h} />
        </Suspense>
      ) : (
        <Procedural item={item} />
      )}
      {(hover || highlight || drag || selected) && (
        <>
          <mesh position={[0, 0.007, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[item.w + 0.12, item.d + 0.12]} />
            <meshBasicMaterial color={drag ? "#e07b2a" : "#2563EB"} transparent opacity={selected ? 0.28 : 0.2} depthWrite={false} />
          </mesh>
          <SceneLabel layer={labels} position={[0, item.h + 0.3, 0]} title={item.name[lang]} details={`${item.priceCny > 0 ? `${currency.code} ${local} · ` : ""}${fmtDims([item.w, item.d, item.h], units)} · ${item.city}`} />
        </>
      )}
    </group>
  );
}

/** 写实模型（支持内置 /models/<id>/model.glb 与用户自定义上传 /api/designs/.../assets/...）：按目录尺寸逐轴缩放，底部落地、居中 */
function ModelFit({ id, w, d, h }: { id: string; w: number; d: number; h: number }) {
  const url = id.startsWith("/") || id.startsWith("http") ? id : `/models/${id}/model.glb`;
  const { scene } = useGLTF(url);
  const invalidate = useThree((s) => s.invalidate);
  const obj = useMemo(() => {
    const o = scene.clone(true);
    const box = new THREE.Box3().setFromObject(o);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const wrap = new THREE.Group();
    o.position.set(-c.x, -box.min.y, -c.z);
    wrap.add(o);
    wrap.scale.set(
      size.x > 1e-4 ? w / size.x : 1,
      size.y > 1e-4 ? h / size.y : 1,
      size.z > 1e-4 ? d / size.z : 1,
    );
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

// ---- 程序化家具：圆角体块 + Stage 9 PBR 布料 / 木纹三贴图材质 ----

function Fabric({ color, coarse }: { color: string; coarse?: boolean }) {
  const gl = useThree((s) => s.gl);
  const pbr = useMemo(() => pbrFabricSet(color, coarse, gl), [color, coarse, gl]);
  return (
    <meshStandardMaterial
      map={pbr.map}
      bumpMap={pbr.bumpMap}
      bumpScale={pbr.bumpScale}
      roughnessMap={pbr.roughnessMap}
      roughness={pbr.roughness}
      envMapIntensity={pbr.envMapIntensity}
    />
  );
}
function Wood({ color }: { color: string }) {
  const gl = useThree((s) => s.gl);
  const pbr = useMemo(() => pbrWoodGrainSet(color, gl), [color, gl]);
  return (
    <meshStandardMaterial
      map={pbr.map}
      bumpMap={pbr.bumpMap}
      bumpScale={pbr.bumpScale}
      roughnessMap={pbr.roughnessMap}
      roughness={pbr.roughness}
      metalness={pbr.metalness}
      envMapIntensity={pbr.envMapIntensity}
    />
  );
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
  // 格局化解件：玄关格栅屏风 / 绿植 / 穿衣镜（专属程序化外形）
  if (item.category === "screen") {
    const slats = Math.max(5, Math.round(w / 0.09));
    return (
      <group>
        <RB size={[w, 0.06, d]} pos={[0, 0.03, 0]} r={0.01}>
          <Wood color={darker(color, 0.85)} />
        </RB>
        <RB size={[w, 0.05, d]} pos={[0, h - 0.025, 0]} r={0.01}>
          <Wood color={darker(color, 0.85)} />
        </RB>
        {Array.from({ length: slats }).map((_, i) => (
          <RB key={i} size={[0.045, h - 0.12, d * 0.6]} pos={[-w / 2 + 0.05 + (i * (w - 0.1)) / (slats - 1), h / 2, 0]} r={0.008}>
            <Wood color={color} />
          </RB>
        ))}
      </group>
    );
  }
  if (item.category === "plant") {
    return (
      <group>
        <mesh position={[0, 0.14, 0]} castShadow>
          <cylinderGeometry args={[0.13, 0.1, 0.28, 24]} />
          <meshStandardMaterial color="#e8e2d6" roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.285, 0]}>
          <cylinderGeometry args={[0.115, 0.115, 0.015, 24]} />
          <meshStandardMaterial color="#4a3a2c" roughness={1} />
        </mesh>
        {[
          [0, 0.72, 0, 0.2],
          [0.13, 0.58, 0.06, 0.15],
          [-0.12, 0.62, -0.05, 0.16],
          [0.05, 0.9, -0.08, 0.14],
          [-0.06, 0.86, 0.1, 0.13],
        ].map(([x, y, z, r], i) => (
          <mesh key={i} position={[x, y, z]} castShadow>
            <sphereGeometry args={[r, 18, 14]} />
            <meshStandardMaterial color={i % 2 ? darker(color, 1.15) : color} roughness={0.85} />
          </mesh>
        ))}
        <mesh position={[0, 0.5, 0]}>
          <cylinderGeometry args={[0.012, 0.018, 0.5, 8]} />
          <meshStandardMaterial color="#3d5a3a" roughness={0.9} />
        </mesh>
      </group>
    );
  }
  if (item.category === "mirror") {
    return (
      <group>
        <RB size={[w, h, 0.05]} pos={[0, h / 2, -d / 2 + 0.06]} r={0.015}>
          <Wood color={color} />
        </RB>
        <mesh position={[0, h / 2 + 0.02, -d / 2 + 0.09]}>
          <planeGeometry args={[w - 0.09, h - 0.14]} />
          <meshStandardMaterial color="#cfd8e3" metalness={1} roughness={0.06} envMapIntensity={2.2} />
        </mesh>
        {[-1, 1].map((sx) => (
          <Leg key={sx} pos={[sx * (w / 2 - 0.06), -d / 2 + 0.12]} h={0.1} color={legC} r={0.018} />
        ))}
      </group>
    );
  }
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
          <RB size={[w - 0.02, 0.07, d * 0.62]} pos={[0, frameH + 0.24, d * 0.17]} r={0.035}>
            <Fabric color={isWoody(item.material) ? "#d9d2c3" : "#cfd3d8"} />
          </RB>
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
              {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.25} envMapIntensity={1} />}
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
