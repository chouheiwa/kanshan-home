"use client";

import { Component, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Html, Lightformer, OrbitControls, RoundedBox, useGLTF } from "@react-three/drei";
import type { ComponentRef } from "react";
import * as THREE from "three";
import {
  contactShadowTexture,
  pbrBareConcreteFloor,
  pbrBareConcreteWall,
  pbrFabricSet,
  pbrPlasterWall,
  pbrSurfaceMaterial,
  pbrTileFloor,
  pbrTilingSet,
  pbrWoodFloor,
  pbrWoodGrainSet,
} from "./textures";
import { WALL_H, buildWallOpenings, photoCamera, type WallWithOpenings } from "@/lib/home/geometry";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";
import { footprint, pointInPolygon, resolveMovedPlacement, type MoveResolution } from "@/lib/home/layout";
import { boundsOf } from "@/lib/home/presets";
import { fmtArea, fmtDims } from "@/lib/home/units";
import type { ElectricalPlan } from "@/lib/home/electric/plan";
import type { HeatingPlan } from "@/lib/home/heating/types";
import type { PlumbingPlan } from "@/lib/home/plumbing/plan";
import { CabinetMeshes } from "./CabinetMeshes";
import { CeilingWallMeshes } from "./CeilingWallMeshes"; // Stage 5
import { LightingRig } from "./LightingRig"; // Stage 6
import { LightingOverlay3D } from "./LightingOverlay3D"; // Item #169: Free ceiling lighting & IES wall-wash scallops
import { MepFinishedTerminals3D } from "./MepFinishedTerminals3D";
import { DEFAULT_MEP_VISIBLE, type MepVisibleSystems } from "@/lib/home/mep/visibility";
import { MepGhostContext, XrayGhostWrapper } from "./MepGhostContext";
import type { HvacPlan } from "@/lib/home/hvac/types";
import { detectMepFurnitureConflicts } from "@/lib/home/mep/conflicts";
import type { HeightRulerTarget, PowerConduitStyle } from "@/lib/home/mep/parallelRouting";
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
import type { AirQualitySummary } from "@/lib/home/airQuality";
import type { PetAuditCheck } from "@/lib/home/petHome";
import type { WholeHomeSafetyCheck } from "@/lib/home/wholeHomeChildSafety";
import { computeFourWayClearance, type LaserMeasureLine } from "@/lib/home/measure";
import { findSurfaceMaterial, wallSurfaceKey, type SurfaceFinishesState, type SurfaceTargetKind } from "@/lib/home/surfaceBrush";
import type { FengshuiReport } from "@/lib/home/fengshui";
import { getEffectivePlacementSize, type FurnitureFitReport } from "@/lib/home/furnitureSizing";
import type { CabinetSettings } from "@/lib/home/cabinet/types";
import type { CeilingWallSettings } from "@/lib/home/ceilingWall/types"; // Stage 5
import type { KidsRoomPalette, KidsStage } from "@/lib/home/kidsRoom"; // Growable Kids Room 3D Engine
import { resolveCeilingVisibility } from "@/lib/home/ceilingWall/renderGeometry"; // Stage 5 Z-fighting / bird's-eye lid guards
import type { LightingSettings } from "@/lib/home/lighting/types"; // Stage 6
import type { OpeningsSettings } from "@/lib/home/openings/types"; // Stage 8
import {
  BUILD_ANIM_SPEC,
  evaluateBuildAnim,
  evaluateRoomFloorReveal,
  evaluateWallExtrude,
  interpolateBuildCamera,
  type BuildAnimPhase,
} from "@/lib/home/buildAnim";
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
import {
  getHouseStageLayerPolicy,
  isPlacementVisibleInStage,
  type HouseStage,
} from "@/lib/home/renovationStages";
import { resolveWallMaterialFlags } from "@/lib/home/wallOpacity";
import {
  resolveDemoCameraWorld,
  type DemoAnimationKind,
  type DemoCameraTarget,
} from "@/lib/home/demoScript";
import {
  buildPlacementChoreography,
  diffNewPlacementIds,
  type PlacementArrivalSpec,
} from "@/lib/home/placementChoreography";
import type { CanvasSelection } from "./CanvasContextBar";
import { checkWallDemolitionGuard, type StructuralWallKind } from "@/lib/home/structuralGuard";
import { extractEditableWalls } from "@/lib/home/wallEdit";
import type {
  VirtualPadState,
  WalkSpawnRequest,
  WalkTelemetry,
} from "./FirstPersonController";
import { computeInteriorPhotoCamera, hasMeaningfulPixels } from "@/lib/home/aiRender";
import { buildRoomMaterialAnnotations, buildTourGraph } from "@/lib/home/tour"; // Item #170: 3D 720° hotspots & material tags
import type { WholeHouseTourRoomPlan } from "@/lib/home/wholeHouseTourPlanner";

// Lazy-load heavy optional 3D overlays & postprocessing so the initial Scene3D chunk renders Frame 1 fast on slow networks.
const ScenePostProcessing = lazy(() => import("./ScenePostProcessing"));
const MepOverlay3D = lazy(() => import("./MepOverlay3D").then((m) => ({ default: m.MepOverlay3D })));
const HvacOverlay3D = lazy(() => import("./HvacOverlay3D").then((m) => ({ default: m.HvacOverlay3D })));
const FengshuiOverlay3D = lazy(() => import("./FengshuiOverlay3D").then((m) => ({ default: m.FengshuiOverlay3D })));
const WifiHeatmapOverlay3D = lazy(() => import("./WifiHeatmapOverlay3D").then((m) => ({ default: m.WifiHeatmapOverlay3D })));
const SafetyAirOverlay3D = lazy(() => import("./SafetyAirOverlay3D").then((m) => ({ default: m.SafetyAirOverlay3D })));
const FurnitureFitOverlay3D = lazy(() => import("./FurnitureFitOverlay3D").then((m) => ({ default: m.FurnitureFitOverlay3D })));
const LaserMeasureOverlay3D = lazy(() => import("./LaserMeasureOverlay3D").then((m) => ({ default: m.LaserMeasureOverlay3D })));
const FirstPersonController = lazy(() => import("./FirstPersonController").then((m) => ({ default: m.FirstPersonController })));

export type LiveCameraPose = {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
};

export type RoomSnapshotCaptureFn = (
  roomId?: string,
  opts?: { width?: number; height?: number; customCamera?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } },
) => string | null;

export type WholeHouseTourCaptureProgress = {
  roomIndex: number;
  totalRooms: number;
  roomId: string;
  roomName: string;
  firstFrameDataUrl: string | null;
  lastFrameDataUrl: string | null;
};

export type WholeHouseTourCaptureFrame = {
  id: string;
  roomId: string;
  firstFrameDataUrl: string | null;
  lastFrameDataUrl: string | null;
};

export type WholeHouseTourCaptureFn = (
  rooms: WholeHouseTourRoomPlan[],
  opts?: {
    width?: number;
    height?: number;
    lang?: Lang;
    chainMode?: "fl2v_chain" | "xfade";
    onProgress?: (progress: WholeHouseTourCaptureProgress) => void;
  },
) => Promise<WholeHouseTourCaptureFrame[]>;

const WALL_T = 0.12;
const CUTAWAY_H = 1.08; // Stage 2: Low-Wall Cutaway / Dollhouse view height (m)

export type CameraFocusTarget = {
  x: number;
  y?: number;
  z: number;
  /** Item #170: Optional exact camera position for bookmark / wall-elevation head-on fly-to. */
  fromPos?: [number, number, number];
  fov?: number;
  distance?: number;
  label?: string;
  color?: string;
  radius?: number;
  seq: number;
};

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
  shelterRoomId?: string;
  north?: number;
  household?: Household;
  panoramaRoom?: Room;
  onMove?: (uid: string, x: number, z: number) => void;
  onMoveBlocked?: (reason: string) => void;
  units?: Units;
  focusRooms?: string[]; // 对话限定的房间：地面加一层高亮
  /** 4-Stage Renovation pure view-layer switch: bare | hard | soft | furnish (never mutates design data). */
  houseStage?: HouseStage;
  xray?: boolean; // 3D 水电透视模式
  showHvacOverlay?: boolean; // Item #160: 空调与全屋新风 ERV 3D 透视开关
  mep?: { electrical: ElectricalPlan; plumbing: PlumbingPlan; heating?: HeatingPlan | null; hvac?: HvacPlan | null } | null;
  mepVisibleSystems?: MepVisibleSystems;
  highlightedCircuitId?: string | null;
  highlightedRunId?: string | null;
  selectedMepPointId?: string | null;
  onSelectCircuit?: (circuitId: string | null) => void;
  onSelectRun?: (runId: string | null) => void;
  onSelectMepPoint?: (pointId: string | null, circuitId?: string | null) => void;
  /** Item #166: Raw-shell X-Ray stage mode (hides/ghosts furniture to 0.08, translucent concrete walls 0.28 + architectural grid floor). */
  mepRawXray?: boolean;
  /** Item #166: Strong-power PVC conduit color style ("red" | "yellow"). */
  mepPowerStyle?: PowerConduitStyle;
  /** Item #166: Show 3D vertical laser height dimension rulers. */
  mepShowHeightRuler?: boolean;
  /** Item #166: Active height ruler targets for isolated circuit/point. */
  mepHeightRulerTargets?: HeightRulerTarget[];
  ceilingH?: number; // 实际层高（米），缺省 WALL_H (2.6m)
  fengshui?: FengshuiReport | null; // 格局风水确定性报告
  showFengshuiOverlay?: boolean; // 2D/3D 冲线与明财位叠层开关
  activeFengshuiFindingId?: string | null; // 面板选中的发现条目高亮
  showWifiHeatmap?: boolean; // 3D/2D 5GHz Wi-Fi 信号热力图叠层开关
  /** 面板联动 3D 平滑飞镜 + 脉冲聚光高亮目标（点哪一栏、点哪一条，3D 立刻飞镜指给你看） */
  cameraFocus?: CameraFocusTarget | null;
  /** 成长型儿童房实时风格/配色材质联动（墙面、床品、爬行垫、书桌木饰面与衣柜门板） */
  kidsRoomVisual?: { roomId: string; stage: KidsStage; palette: KidsRoomPalette } | null;
  /** Item #161: 全屋适娃安全 3D 飞镜信标与完工环保空气 3D 热力标 */
  showWholeHomeSafetyBeacons?: boolean;
  wholeHomeSafetyChecks?: WholeHomeSafetyCheck[];
  activeWholeHomeSafetyId?: string | null;
  /** Optional persisted original floorplan underlay image for 2D plan comparison */
  underlayImageUrl?: string;
  underlaySourceCrop?: { x: number; y: number; w: number; h: number };
  underlayOpacity?: number;
  /** Item #165: 宠物友好 & 童宠共存 6 项 3D 飞镜信标 */
  showPetAuditBeacons?: boolean;
  petAuditChecks?: PetAuditCheck[];
  activePetAuditId?: string | null;
  showAirQualityOverlay?: boolean;
  airQualitySummary?: AirQualitySummary | null;
  activeAirRoomId?: string | null;
  // 家具卖场尺码模拟器：点选家具（只读示范屋 / 演示模式也能用），并把匹配度报告交给 3D 叠层渲染
  selectedPlacementId?: string | null;
  onSelectPlacement?: (uid: string | null) => void;
  furnitureFit?: { placement: Placement; report: FurnitureFitReport } | null;
  // Demo Mode: smooth 3D camera choreography & live step animations
  demoActive?: boolean;
  demoStepKey?: string;
  demoCameraTarget?: DemoCameraTarget | null;
  demoAnimation?: DemoAnimationKind | null;
  // Shared Staggered Placement Choreography (used across Demo, Formal AI Chat & Manual Add)
  placementArrivals?: ReadonlyMap<string, PlacementArrivalSpec>;
  placementSettleSeq?: number;
  choreographyFocus?: { x: number; z: number; seq: number } | null;
  // True Interactive First-Person Walkthrough Mode
  walkMode?: boolean;
  walkSpawnRequest?: WalkSpawnRequest | null;
  walkVirtualPadRef?: React.MutableRefObject<VirtualPadState>;
  walkWakeCanvasRef?: React.MutableRefObject<(() => void) | null>;
  onWalkTelemetry?: (telemetry: WalkTelemetry) => void;
  // On-demand synchronous interior 3D snapshot capture for AI Render Studio
  photoCaptureMode?: boolean;
  captureRef?: React.MutableRefObject<RoomSnapshotCaptureFn | null>;
  tourCaptureRef?: React.MutableRefObject<WholeHouseTourCaptureFn | null>;
  // 2D Blueprint -> 3D Extrusion Build Animation (after floorplan import / replay)
  buildAnimSeq?: number;
  buildAnimSkipSeq?: number;
  onBuildAnimState?: (state: { active: boolean; phase: BuildAnimPhase; progress: number }) => void;
  // Item #168 (Kujiale Tier 1): 3D/2D Laser Distance Ruler + Single-Surface Material Brush & Eyedropper
  measureActive?: boolean;
  measureLines?: LaserMeasureLine[];
  onAddMeasureLine?: (line: LaserMeasureLine) => void;
  onMeasurePendingChange?: (pending: Pt | null) => void;
  surfaceFinishes?: SurfaceFinishesState;
  brushMode?: "brush" | "eyedropper" | null;
  activeBrushTarget?: SurfaceTargetKind;
  onBrushWall?: (roomId: string, wallIndex: number) => void;
  onBrushFloor?: (roomId: string) => void;
  onEyedropWall?: (roomId: string, wallIndex: number) => void;
  onEyedropFloor?: (roomId: string) => void;
  // Item #169: Free Ceiling Lighting Editor & IES Wall-Wash interaction
  selectedLightId?: string | null;
  onSelectLight?: (id: string | null) => void;
  freeLightPlaceActive?: boolean;
  onPlaceLightAt?: (roomId: string, pt: Pt) => void;
  // Item #170: Multi-Camera Bookmark readback, live Keyframe Trajectory playback, WebGL canvas ref, and 720° 3D hotspots + material tags
  cameraReadRef?: React.MutableRefObject<(() => LiveCameraPose | null) | null>;
  webglCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  trajectoryPose?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } | null;
  onSelectPanoramaRoom?: (roomId: string) => void;
  showTourAnnotations?: boolean;
  // Item #207: Slow-network progressive loading lifecycle callbacks
  onCanvasCreated?: () => void;
  onFirstFrameReady?: () => void;
  onWebGLError?: (reason: string) => void;
};

type BuildAnimRuntime = {
  active: boolean;
  seq: number;
  elapsedSec: number;
  phase: BuildAnimPhase;
  cameraYielded: boolean;
};

function Scene3DInner(props: Props) {
  const { floorplan: fp, top, panoramaRoom, finishes, placements, catalog } = props;
  const wallH = props.ceilingH ?? props.mep?.electrical.settings.ceilingH ?? WALL_H;
  const surfaceRef = useRef<HTMLDivElement>(null);
  const buildAnimRef = useRef<BuildAnimRuntime>({
    active: false,
    seq: 0,
    elapsedSec: BUILD_ANIM_SPEC.totalSec,
    phase: "idle",
    cameraYielded: false,
  });
  const [labels, setLabels] = useState<HTMLDivElement | null>(null);
  const [firstFramePainted, setFirstFramePainted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const canvasKey = `${fp.id}-${panoramaRoom ? `pano-${panoramaRoom.id}` : "scene"}`;
  const onFirstFrameReadyRef = useRef(props.onFirstFrameReady);
  onFirstFrameReadyRef.current = props.onFirstFrameReady;
  const onCanvasCreatedRef = useRef(props.onCanvasCreated);
  onCanvasCreatedRef.current = props.onCanvasCreated;
  const onWebGLErrorRef = useRef(props.onWebGLError);
  onWebGLErrorRef.current = props.onWebGLError;

  useEffect(() => {
    setFirstFramePainted(false);
  }, [canvasKey]);

  const handleFirstFramePainted = useCallback(() => {
    setFirstFramePainted(true);
    onFirstFrameReadyRef.current?.();
  }, []);
  const [liveDragPos, setLiveDragPos] = useState<{ uid: string; x: number; z: number } | null>(null);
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
  const isWalk = Boolean(props.walkMode && !panoramaRoom);
  const isMultiLevel = Boolean(props.levels?.enabled && props.levels.levels.length > 1);
  const viewMode: LevelViewMode = resolveLevelViewMode(props.levels);
  const activeLevelIndex = props.levels?.activeLevelIndex ?? 0;

  // Built-in incremental placement/cabinet diff fallback so staggered one-by-one 3D arrival works
  // universally in Scene3D even when called without external Studio-synchronized arrival schedules.
  const prevDesignKeyRef = useRef<string>("");
  const prevSeenPlacementIdsRef = useRef<Set<string> | null>(null);
  const prevSeenCabinetIdsRef = useRef<Set<string> | null>(null);
  const internalArrivalsRef = useRef<Map<string, PlacementArrivalSpec>>(new Map());
  const designKey = `${props.designId ?? ""}:${fp.id}`;

  const effectiveArrivalMap = useMemo<ReadonlyMap<string, PlacementArrivalSpec>>(() => {
    if (props.placementArrivals) return props.placementArrivals;
    const allCabItems = props.cabinets?.items ?? [];
    const nextPIds = placements.map((p) => p.uid);
    const nextCIds = allCabItems.map((c) => c.id);

    if (prevDesignKeyRef.current !== designKey || prevSeenPlacementIdsRef.current === null) {
      prevDesignKeyRef.current = designKey;
      prevSeenPlacementIdsRef.current = new Set(nextPIds);
      prevSeenCabinetIdsRef.current = new Set(nextCIds);
      internalArrivalsRef.current = new Map();
      return internalArrivalsRef.current;
    }

    const addedPIds = new Set(diffNewPlacementIds(prevSeenPlacementIdsRef.current, nextPIds));
    const addedCIds = new Set(diffNewPlacementIds(prevSeenCabinetIdsRef.current ?? new Set(), nextCIds));
    prevSeenPlacementIdsRef.current = new Set(nextPIds);
    prevSeenCabinetIdsRef.current = new Set(nextCIds);

    if (addedPIds.size === 0 && addedCIds.size === 0) {
      return internalArrivalsRef.current;
    }

    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const plan = buildPlacementChoreography({
      newPlacements: placements.filter((p) => addedPIds.has(p.uid)),
      allPlacements: placements,
      newCabinets: allCabItems.filter((c) => addedCIds.has(c.id)),
      catalog,
      floorplan: fp,
      market: props.market,
      lang: props.lang,
      speed: "1x",
      nowMs,
      immediate: Boolean(panoramaRoom || prefersReducedMotion()),
    });
    const merged = new Map(internalArrivalsRef.current);
    for (const [k, v] of plan.arrivalMap) merged.set(k, v);
    internalArrivalsRef.current = merged;
    return merged;
  }, [props.placementArrivals, designKey, placements, props.cabinets, catalog, fp, props.market, props.lang, panoramaRoom]);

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
      panoramaRoom || isWalk || viewMode === "single"
        ? [sorted.find((l) => l.levelIndex === activeLevelIndex) ?? sorted[0]]
        : sorted;

    return targets.map((lvl) => {
      const lvlFp = resolveLevelFloorplan(fp, props.levels, lvl.levelIndex);
      const offsetY = panoramaRoom || isWalk ? 0 : computeLevelRenderOffsetY(props.levels!, lvl.levelIndex, viewMode);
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
  }, [isMultiLevel, props.levels, props.cabinets, fp, placements, wallH, viewMode, activeLevelIndex, panoramaRoom, isWalk]);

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
  const selectable = !!props.onSelect && !panoramaRoom && !isWalk && !props.measureActive && !props.brushMode;
  const selectedCabinetId = props.selection?.kind === "cabinet" ? props.selection.cabinetId : null;

  // Item #168: Real-time Kujiale 4-way clearance laser lines for any selected or actively dragged furniture / custom cabinet
  const activeFourWayClearance = useMemo(() => {
    if (panoramaRoom || isWalk || props.photoCaptureMode) return null;
    const rawXray = Boolean(props.xray && (props.mepRawXray ?? true));
    if (rawXray) return null;

    const activeUid =
      liveDragPos?.uid ??
      props.selectedPlacementId ??
      (props.selection?.kind === "furniture" ? props.selection.uid : null);
    if (activeUid) {
      const selP = activeRendered.placements.find((p) => p.uid === activeUid);
      if (selP) {
        return computeFourWayClearance({
          fp: activeRendered.fp,
          placements: activeRendered.placements,
          catalog,
          cabinets: activeRendered.cabinets,
          selectedPlacement: selP,
          livePos: liveDragPos && liveDragPos.uid === selP.uid ? { x: liveDragPos.x, z: liveDragPos.z } : null,
        });
      }
    }
    if (selectedCabinetId) {
      const selCab = activeRendered.cabinets?.items?.find((c) => c.id === selectedCabinetId);
      if (selCab) {
        return computeFourWayClearance({
          fp: activeRendered.fp,
          placements: activeRendered.placements,
          catalog,
          cabinets: activeRendered.cabinets,
          selectedCabinet: selCab,
        });
      }
    }
    return null;
  }, [
    panoramaRoom,
    isWalk,
    props.photoCaptureMode,
    props.xray,
    props.mepRawXray,
    liveDragPos,
    props.selectedPlacementId,
    props.selection,
    selectedCabinetId,
    activeRendered.fp,
    activeRendered.placements,
    activeRendered.cabinets,
    catalog,
  ]);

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

  const panoEye = useMemo(() => {
    if (!panoramaRoom) return null;
    const activeFp = activeRendered.fp;
    const activePl = activeRendered.placements;
    const furniture = activePl.flatMap((p) => {
      const item = catalog.get(p.itemId);
      if (!item || item.shape === "rug" || p.roomId !== panoramaRoom.id) return [];
      const { minX, minZ, maxX, maxZ } = footprint(item, p.x, p.z, p.rot, p.customSize);
      return [[{ x: minX, z: minZ }, { x: maxX, z: minZ }, { x: maxX, z: maxZ }, { x: minX, z: maxZ }]];
    });
    const cam = photoCamera(panoramaRoom, activePl, activeFp.rooms.map((room) => room.polygon), furniture, furniture, activeFp.doors);
    return { ...cam, pos: [cam.pos[0], 1.62, cam.pos[2]] as const };
  }, [catalog, activeRendered, panoramaRoom]);
  /** Interior eye-level view: true for 720° panorama, First-Person Walk, and AI Render interior capture (full ceilings + opaque walls). */
  const eye = Boolean(panoEye || isWalk || props.photoCaptureMode);
  const mepConflicts = useMemo(() => {
    if (!props.mep) return [];
    return detectMepFurnitureConflicts(
      activeRendered.fp,
      activeRendered.placements,
      activeRendered.cabinets,
      props.mep.electrical,
      props.mep.plumbing,
      (id) => catalog.get(id),
    );
  }, [activeRendered.fp, activeRendered.placements, activeRendered.cabinets, props.mep, catalog]);
  const lookTarget = panoEye ? new THREE.Vector3(...panoEye.pos) : null;
  const lookVector = panoEye ? new THREE.Vector3(panoEye.pos[0] - panoEye.target[0], 0, panoEye.pos[2] - panoEye.target[2]) : null;
  if (lookVector?.lengthSq() === 0) lookVector.z = 1;
  const cameraPosition = lookTarget && lookVector ? lookTarget.clone().add(lookVector.setLength(0.002)) : null;

  return (
    <div
      className="scene-surface"
      ref={surfaceRef}
      data-demo-active={props.demoActive ? "true" : undefined}
      data-walk-mode={isWalk ? "true" : undefined}
      data-first-frame-ready={firstFramePainted ? "true" : "false"}
    >
    <div className="scene-labels" ref={setLabels} />
    {labels && <Canvas
      key={canvasKey}
      frameloop="demand"
      shadows={{ enabled: true, type: THREE.PCFShadowMap }}
      dpr={orbiting || dragging ? 1 : [1, 1.75]}
      gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, powerPreference: "high-performance" }}
      camera={{
        position: cameraPosition ?? (top ? [cx, effectiveSpan * 1.7 + cy, cz + 0.001] : [cx + effectiveSpan * 0.62, effectiveSpan * 0.92 + cy * 0.65, cz + effectiveSpan * 0.88]),
        fov: eye ? 68 : 38,
        near: isWalk ? 0.08 : panoEye ? 0.015 : 0.05,
        far: 220,
      }}
      onCreated={({ gl, invalidate }) => {
        onCanvasCreatedRef.current?.();
        const canvasEl = gl.domElement;
        const handleContextLost = (ev: Event) => {
          ev.preventDefault();
          onWebGLErrorRef.current?.("webgl_context_lost");
        };
        canvasEl.addEventListener("webglcontextlost", handleContextLost, { once: true });
        invalidate();
      }}
      onPointerMissed={() => {
        if (props.measureActive || props.brushMode) return;
        if (selectable) props.onSelect?.(null);
        props.onSelectPlacement?.(null);
      }}
    >
      <FirstFrameNotifier canvasKey={canvasKey} onFirstFrameReady={handleFirstFramePainted} />
      <DemandSync trigger={[fp, placements, finishes, props.surfaceFinishes, props.brushMode, props.activeBrushTarget, props.measureActive, props.measureLines, liveDragPos, props.tiling, props.cabinets, props.cabinetDoorsOpen, props.ceilingWall, props.lighting, props.selectedLightId, props.freeLightPlaceActive, props.openings, props.levels, props.renovation, props.customAssets, props.selection, props.north, top, props.cutaway, props.highlight, props.houseStage, props.xray, props.mepRawXray, props.mepPowerStyle, props.mepShowHeightRuler, props.selectedMepPointId, props.showHvacOverlay, props.mep, props.mepVisibleSystems, props.highlightedCircuitId, props.highlightedRunId, wallH, props.focusRooms, panoramaRoom, props.showTourAnnotations, props.trajectoryPose, isWalk, props.photoCaptureMode, props.walkSpawnRequest, orbiting, dragging, viewMode, activeLevelIndex, props.demoActive, props.demoStepKey, props.demoAnimation, props.fengshui, props.showFengshuiOverlay, props.activeFengshuiFindingId, props.showWifiHeatmap, props.cameraFocus, props.selectedPlacementId, props.furnitureFit, props.kidsRoomVisual, props.showWholeHomeSafetyBeacons, props.activeWholeHomeSafetyId, props.showAirQualityOverlay, props.airQualitySummary, props.activeAirRoomId, props.buildAnimSeq, props.buildAnimSkipSeq, props.underlayImageUrl, props.underlayOpacity]} />
      <FloorplanBuildDriver
        buildAnimRef={buildAnimRef}
        buildAnimSeq={props.buildAnimSeq ?? 0}
        buildAnimSkipSeq={props.buildAnimSkipSeq ?? 0}
        disabled={Boolean(eye || props.demoActive)}
        bounds={activeRendered.fp.bounds}
        offsetY={activeRendered.offsetY}
        onBuildAnimState={props.onBuildAnimState}
        surfaceRef={surfaceRef}
      />
      <RoomSnapshotBridge
        captureRef={props.captureRef}
        tourCaptureRef={props.tourCaptureRef}
        webglCanvasRef={props.webglCanvasRef}
        floorplan={activeRendered.fp}
        placements={activeRendered.placements}
        catalog={catalog}
        levelOffsetY={activeRendered.offsetY}
        wallH={activeRendered.wallH}
      />
      <color attach="background" args={[props.xray && !eye && (props.mepRawXray ?? true) ? "#E8EDF3" : skyPalette.backgroundHex]} />
      {/* Stage 9: Outdoor Horizon & Sky Environment Dome driven by LightingSettings hour/mood */}
      {!(props.xray && !eye && (props.mepRawXray ?? true)) && (
        <OutdoorSkyDome center={[cx, 0, cz]} radius={Math.max(54, effectiveSpan * 4.8)} palette={skyPalette} />
      )}
      {/* Zero-network procedural studio IBL environment (replaces 1.44 MB HDRI download, 0ms latency, never suspends Scene3D) */}
      <Suspense fallback={null}>
        <ProceduralStudioEnvironment palette={skyPalette} />
      </Suspense>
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
        top={!!top}
      />
      {/* Item #169: Custom Ceiling Lights + Procedural IES "Little Hill" Wall-Wash Scallops */}
      {!props.xray && ((props.lighting?.customLights?.length ?? 0) > 0 || props.freeLightPlaceActive) && (
        <group position={[0, activeRendered.offsetY, 0]}>
          <LightingOverlay3D
            floorplan={activeRendered.fp}
            lights={props.lighting?.customLights ?? []}
            nightMode={Boolean(props.lighting?.nightMode)}
            wallH={activeRendered.wallH}
            selectedLightId={props.selectedLightId}
            onSelectLight={props.onSelectLight}
            freePlaceActive={Boolean(props.freeLightPlaceActive)}
            onPlaceAt={props.onPlaceLightAt}
          />
        </group>
      )}
      {/* 地基：接住阴影（点击空白处清除选中） */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[cx, groundY, cz]}
        receiveShadow={!top}
        onClick={(e) => {
          if (props.measureActive || props.brushMode) return;
          e.stopPropagation();
          props.onSelectPlacement?.(null);
          if (!selectable) return;
          props.onSelect?.(null);
        }}
      >
        <planeGeometry args={[effectiveSpan * 5, effectiveSpan * 5]} />
        <meshStandardMaterial color={props.xray && !eye && (props.mepRawXray ?? true) ? "#DCE3EC" : skyPalette.groundHex} roughness={0.95} />
      </mesh>
      {/* 2D 平面视图下的原始上传户型图对照底图（按 sourceCrop 像素对齐，仅在开启叠底时渲染） */}
      {top && !eye && props.underlayImageUrl && (props.underlayOpacity ?? 0) > 0.01 && (
        <FloorplanUnderlayPlane
          url={props.underlayImageUrl}
          bounds={activeRendered.fp.bounds}
          sourceCrop={props.underlaySourceCrop}
          opacity={props.underlayOpacity ?? 0.45}
          y={activeRendered.offsetY + 0.018}
        />
      )}
      {/* 3D X-Ray MEP Overlay (lazy-loaded only when X-Ray is enabled) */}
      {props.xray && !eye && props.mep && (
        <Suspense fallback={null}>
          <MepOverlay3D
            floorplan={activeRendered.fp}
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
            selectedPointId={props.selectedMepPointId}
            onSelectCircuit={props.onSelectCircuit}
            onSelectRun={props.onSelectRun}
            onSelectPoint={props.onSelectMepPoint}
            conflicts={mepConflicts}
            powerConduitStyle={props.mepPowerStyle ?? "red"}
            showHeightRuler={Boolean(props.mepShowHeightRuler)}
            heightRulerTargets={props.mepHeightRulerTargets}
          />
        </Suspense>
      )}

      {/* Item #160: True 3D Central AC Multi-Split + Whole-Home ERV Ducts (lazy-loaded on demand) */}
      {(props.showHvacOverlay || (props.xray && (props.mepVisibleSystems ?? DEFAULT_MEP_VISIBLE).hvac)) && !eye && props.mep?.hvac && (
        <Suspense fallback={null}>
          <HvacOverlay3D
            hvac={props.mep.hvac}
            lang={props.lang}
            offsetY={activeRendered.offsetY}
            showLabels={labels && !top}
          />
        </Suspense>
      )}

      {/* 格局风水叠层（按需懒加载） */}
      {props.showFengshuiOverlay && props.fengshui && !eye && (
        <Suspense fallback={null}>
          <FengshuiOverlay3D
            report={props.fengshui}
            activeFindingId={props.activeFengshuiFindingId}
            lang={props.lang}
            labels={labels}
            top={!!top}
            offsetY={activeRendered.offsetY}
            bounds={activeRendered.fp.bounds}
          />
        </Suspense>
      )}

      {/* 全屋 5GHz Wi-Fi 信号热力图（按需懒加载） */}
      {props.showWifiHeatmap && props.mep?.electrical.wifi && !eye && (
        <Suspense fallback={null}>
          <WifiHeatmapOverlay3D
            floorplan={activeRendered.fp}
            wifi={props.mep.electrical.wifi}
            lang={props.lang}
            labels={labels}
            top={!!top}
            offsetY={activeRendered.offsetY}
          />
        </Suspense>
      )}

      {/* 面板联动 3D 聚光灯焦点环 + 悬浮指示徽标 */}
      {props.cameraFocus && !eye && (
        <FocusSpotlight3D
          focus={props.cameraFocus}
          labels={labels}
          offsetY={activeRendered.offsetY}
          top={!!top}
        />
      )}

      {/* Item #161 + #165: 全屋适娃安全 / 宠物友好 6 项 3D 信标 & 完工甲醛/TVOC 分房间 3D 状态标注（按需懒加载） */}
      {(props.showWholeHomeSafetyBeacons || props.showPetAuditBeacons || props.showAirQualityOverlay) && !eye && (
        <Suspense fallback={null}>
          <SafetyAirOverlay3D
            fp={activeRendered.fp}
            lang={props.lang}
            labels={labels}
            offsetY={activeRendered.offsetY}
            showSafetyBeacons={props.showWholeHomeSafetyBeacons}
            safetyChecks={props.wholeHomeSafetyChecks}
            activeSafetyId={props.activeWholeHomeSafetyId}
            showPetBeacons={props.showPetAuditBeacons}
            petAuditChecks={props.petAuditChecks}
            activePetAuditId={props.activePetAuditId}
            showAirOverlay={props.showAirQualityOverlay}
            airSummary={props.airQualitySummary}
            activeAirRoomId={props.activeAirRoomId}
          />
        </Suspense>
      )}

      {/* Multi-Level 3D Orchestrator: Single / Stacked / Exploded Floors + 4-Stage Layers + Raw/Standard X-Ray Ghosting */}
      {(() => {
        const rawXrayActive = Boolean(props.xray && !eye && (props.mepRawXray ?? true));
        const activeHouseStage: HouseStage = props.houseStage ?? "furnish";
        const stagePolicy = getHouseStageLayerPolicy(activeHouseStage);
        const bareShellActive = stagePolicy.floorMaterial === "bare_concrete";
        return (
      <MepGhostContext.Provider value={{ xrayGhost: Boolean(props.xray && !eye), rawXrayMode: rawXrayActive, ghostOpacity: rawXrayActive ? 0.08 : 0.18 }}>
        {renderedLevels.map((rl) => {
          const showFloorLabels = !eye && (!isMultiLevel || rl.isActive || viewMode === "single");
          const isPrimaryDecorFloor = isMultiLevel ? rl.isActive : true;
          const visibleStagePlacements = rl.placements.filter((p) => {
            const it = props.catalog.get(p.itemId);
            return Boolean(it && isPlacementVisibleInStage(it.category, activeHouseStage));
          });
          return (
            <group
              key={rl.key}
              name={`villa-level-${rl.levelIndex}`}
              position={[0, rl.offsetY, 0]}
            >
              {rl.fp.rooms.map((r, roomIdx) => (
                <RoomFloor
                  key={r.id}
                  room={r}
                  roomIndex={roomIdx}
                  totalRooms={rl.fp.rooms.length}
                  buildAnimRef={buildAnimRef}
                  lang={props.lang}
                  label={showFloorLabels}
                  ceiling={!!eye}
                  wallH={rl.wallH}
                  finishes={finishes}
                  roomTiling={props.tiling?.rooms?.[r.id]}
                  designId={props.designId}
                  customFloor={props.customAssets?.roomFloors?.[r.id]}
                  surfaceFloorMaterialId={props.surfaceFinishes?.floors?.[r.id]}
                  brushMode={!eye && !rawXrayActive && !bareShellActive && rl.isActive ? props.brushMode : null}
                  activeBrushTarget={props.activeBrushTarget}
                  onBrushFloor={props.onBrushFloor}
                  onEyedropFloor={props.onEyedropFloor}
                  labels={labels}
                  units={props.units ?? "metric"}
                  focus={!eye && !!props.focusRooms?.includes(r.id)}
                  selected={props.selection?.kind === "room" && props.selection.roomId === r.id}
                  onSelect={selectable ? () => props.onSelect?.({ kind: "room", roomId: r.id }) : undefined}
                  cutouts={rl.cutouts}
                  isUpperFloor={rl.isUpperFloor}
                  slabThicknessM={rl.slabThicknessM}
                  rawXray={rawXrayActive}
                  bareShell={bareShellActive}
                />
              ))}
              <DemoWallRiseGroup
                active={Boolean(props.demoActive && props.demoAnimation === "wall_rise" && !eye)}
                stepKey={props.demoStepKey}
              >
                <Walls
                  fp={rl.fp}
                  lang={props.lang}
                  market={props.market}
                  shelterRoomId={props.shelterRoomId}
                  top={!!top}
                  cutaway={!!props.cutaway && !eye && !top}
                  panorama={!!eye}
                  xray={!!props.xray && !eye}
                  rawXray={rawXrayActive}
                  bareShell={bareShellActive}
                  allowCurtains={stagePolicy.showCurtains}
                  wallH={rl.wallH}
                  center={{ x: cx, z: cz }}
                  finishes={finishes}
                  designId={props.designId}
                  customWalls={props.customAssets?.roomWalls}
                  surfaceWalls={props.surfaceFinishes?.walls}
                  brushMode={!eye && !rawXrayActive && !bareShellActive && rl.isActive ? props.brushMode : null}
                  activeBrushTarget={props.activeBrushTarget}
                  onBrushWall={props.onBrushWall}
                  onEyedropWall={props.onEyedropWall}
                  glassReflectivity={skyPalette.glassReflectivity}
                  selectedWallIdx={rl.isActive && props.selection?.kind === "wall" ? props.selection.wallIdx : null}
                  onSelectWall={selectable && rl.isActive ? (sel) => props.onSelect?.(sel) : undefined}
                  cutouts={rl.cutouts}
                  kidsRoomVisual={rl.isActive ? props.kidsRoomVisual : null}
                  buildAnimRef={buildAnimRef}
                />
              </DemoWallRiseGroup>
              {/* Furniture & soft decor: cleanly filtered by houseStage & hidden in Raw X-Ray (0-delay view-only restore) */}
              <group visible={!rawXrayActive}>
              <XrayGhostWrapper
                active={Boolean(props.xray && !eye && !rawXrayActive)}
                opacity={0.18}
              >
                {visibleStagePlacements.map((p) => {
                  const it = props.catalog.get(p.itemId);
                  const isSel = props.selection?.kind === "furniture" && props.selection.uid === p.uid;
                  const isSized = props.selectedPlacementId === p.uid;
                  return it ? (
                    <Furniture
                      key={p.uid}
                      p={p}
                      item={it}
                      lang={props.lang}
                      currency={props.currency}
                      highlight={!eye && !rawXrayActive && (props.highlight === p.uid || isSel || isSized)}
                      selected={!rawXrayActive && (isSel || isSized)}
                      hideLabel={rawXrayActive || Boolean(props.measureActive) || Boolean(props.brushMode) || Boolean(isSized && props.furnitureFit && !eye)}
                      still={!!eye}
                      labels={labels}
                      onMove={eye || rawXrayActive || props.measureActive || Boolean(props.brushMode) ? undefined : props.onMove}
                      onMoveBlocked={eye || rawXrayActive || props.measureActive || Boolean(props.brushMode) ? undefined : props.onMoveBlocked}
                      resolveDrag={
                        !eye && !rawXrayActive && props.onMove
                          ? (nx: number, nz: number) =>
                              resolveMovedPlacement(rl.fp, rl.placements, p, nx, nz, {
                                ...(rl.cabinets?.items?.length ? { cabinets: rl.cabinets } : {}),
                                ...(props.levels?.enabled ? { levels: props.levels, levelIndex: p.levelIndex ?? rl.levelIndex } : {}),
                              })
                          : undefined
                      }
                      onSelect={selectable && !rawXrayActive ? () => props.onSelect?.({ kind: "furniture", uid: p.uid }) : undefined}
                      onPick={props.onSelectPlacement && !rawXrayActive && !props.measureActive && !props.brushMode ? () => props.onSelectPlacement?.(p.uid) : undefined}
                      setDragging={setDragging}
                      onDragLive={setLiveDragPos}
                      units={props.units ?? "metric"}
                      levelOffsetY={rl.offsetY}
                      arrival={effectiveArrivalMap.get(p.uid)}
                      settleSeq={props.placementSettleSeq ?? 0}
                      kidsPalette={rl.isActive && props.kidsRoomVisual?.roomId === p.roomId ? props.kidsRoomVisual.palette : undefined}
                    />
                  ) : null;
                })}
                {/* Magazine Showroom Details: Framed minimalist wall art & dining pendants (visible in soft & furnish stages) */}
                {stagePolicy.showWallArt && !top && !props.cutaway && !rawXrayActive && (
                  <ShowroomWallArt
                    fp={rl.fp}
                    placements={rl.placements}
                    catalog={props.catalog}
                    ceilingWall={props.ceilingWall}
                    wallH={rl.wallH}
                  />
                )}
                {stagePolicy.showDiningPendants && !!eye && (
                  <DiningPendantFixtures
                    placements={rl.placements}
                    catalog={props.catalog}
                    wallH={rl.wallH}
                  />
                )}
              </XrayGhostWrapper>
              </group>
              {/* Custom Cabinets, Ceilings & Finished MEP Terminals (visible from Hard Finish stage onwards) */}
              <XrayGhostWrapper
                active={Boolean(props.xray && !eye)}
                opacity={rawXrayActive ? 0.16 : 0.18}
                disableRaycast={rawXrayActive}
              >
                {/* Stage 9: Raycast selection wrapper around CabinetMeshes (zero modification to CabinetMeshes.tsx!) */}
                {stagePolicy.showCabinets && (
                <group
                  onClick={(e) => {
                    if (!selectable || rawXrayActive) return;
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
                    cabinets={
                      rl.isActive && props.kidsRoomVisual && rl.cabinets?.items?.length
                        ? {
                            ...rl.cabinets,
                            items: rl.cabinets.items.map((cab) =>
                              cab.roomId === props.kidsRoomVisual!.roomId
                                ? { ...cab, doorColor: props.kidsRoomVisual!.palette.wardrobeDoorColor }
                                : cab,
                            ),
                          }
                        : rl.cabinets
                    }
                    floorplan={rl.fp}
                    highlightId={rawXrayActive ? null : selectedCabinetId}
                    doorsOpen={props.cabinetDoorsOpen}
                    nightMode={Boolean(props.lighting?.nightMode)}
                    arrivalMap={effectiveArrivalMap}
                    settleSeq={props.placementSettleSeq ?? 0}
                  />
                </group>
                )}
                {isPrimaryDecorFloor && (stagePolicy.showCeilingAndFeatureWalls || stagePolicy.showMepFinishedTerminals) && (() => {
                  // Opaque ceiling slabs ONLY in 720° panorama; Demo Step 4 (hardfinish_pulse)
                  // gets an underside-only preview so bird's-eye never sees an opaque lid.
                  const ceilingVis = resolveCeilingVisibility({
                    eye: !!eye,
                    top: !!top,
                    cutaway: !!props.cutaway,
                    demoHardfinishPulse: Boolean(props.demoActive && props.demoAnimation === "hardfinish_pulse"),
                  });
                  return (
                    <>
                      {stagePolicy.showCeilingAndFeatureWalls && (
                        <CeilingWallMeshes
                          ceilingWall={props.ceilingWall}
                          floorplan={rl.fp}
                          wallH={rl.wallH}
                          acType={props.mep?.electrical.settings.acType}
                          electrical={props.mep?.electrical}
                          plumbing={props.mep?.plumbing}
                          showCeiling={ceilingVis.show}
                          undersideOnly={ceilingVis.undersideOnly}
                          covePulse={Boolean(props.demoActive && props.demoAnimation === "hardfinish_pulse")}
                        />
                      )}
                      {/* Finished 3D Architectural MEP Terminals (Birdseye 3D + First-Person Walk + 720° Eye) */}
                      {stagePolicy.showMepFinishedTerminals && !props.xray && props.mep && (
                        <MepFinishedTerminals3D
                          floorplan={rl.fp}
                          electrical={props.mep.electrical}
                          plumbing={props.mep.plumbing}
                          ceilingWall={props.ceilingWall}
                          wallH={rl.wallH}
                          cutaway={!!props.cutaway && !eye && !top}
                          cutawayH={CUTAWAY_H}
                          top={!!top}
                          showCeiling={ceilingVis.show}
                          solidWalls={!!top || !!eye || (!!props.cutaway && !eye && !top)}
                          wallCenter={{ x: cx, z: cz }}
                          conflicts={mepConflicts}
                        />
                      )}
                    </>
                  );
                })()}
              </XrayGhostWrapper>
              {/* 家具卖场尺码模拟器：选中家具的净距 / 匹配度叠层（按需懒加载） */}
              {props.furnitureFit && !eye && !rawXrayActive && visibleStagePlacements.some((q) => q.uid === props.furnitureFit!.placement.uid) && (
                <Suspense fallback={null}>
                  <FurnitureFitOverlay3D
                    placement={props.furnitureFit.placement}
                    report={props.furnitureFit.report}
                    labels={labels}
                    top={!!top}
                    hideClearanceLines={Boolean(activeFourWayClearance)}
                  />
                </Suspense>
              )}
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
        <XrayGhostWrapper active={Boolean(props.xray && !eye)} opacity={rawXrayActive ? 0.12 : 0.18} disableRaycast={rawXrayActive}>
          <OpeningsLevelsMeshes
            openings={props.openings}
            levels={props.levels}
            floorplan={fp}
            household={props.household}
            wallColor={bareShellActive ? "#c7c4be" : finishes?.wallColor}
            surfaceFinishes={bareShellActive ? undefined : props.surfaceFinishes}
            sceneManagesLevels
          />
        </XrayGhostWrapper>
        {/* Item #170: 720° 3D Glowing Floor Room-Switch Hotspot Rings & Floating Material/Budget Cards */}
        {panoramaRoom && (
          <PanoramaHotspots3D
            floorplan={activeRendered.fp}
            room={panoramaRoom}
            placements={activeRendered.placements}
            catalog={catalog}
            finishes={finishes}
            surfaceFinishes={props.surfaceFinishes}
            tiling={props.tiling}
            cabinets={activeRendered.cabinets}
            lang={props.lang}
            labels={labels}
            showAnnotations={Boolean(props.showTourAnnotations)}
            onSelectRoom={props.onSelectPanoramaRoom}
          />
        )}
      </MepGhostContext.Provider>
        );
      })()}
      {/* Item #168: 3D/2D Laser Distance Measure Ruler + Auto 4-Way Clearance Lines (lazy-loaded on demand) */}
      {!eye && (props.measureActive || (props.measureLines?.length ?? 0) > 0 || activeFourWayClearance) && (
        <Suspense fallback={null}>
          <LaserMeasureOverlay3D
            floorplan={activeRendered.fp}
            placements={activeRendered.placements}
            catalog={catalog}
            cabinets={activeRendered.cabinets}
            labels={labels}
            lang={props.lang}
            offsetY={activeRendered.offsetY}
            top={!!top}
            measureActive={Boolean(props.measureActive)}
            measureLines={props.measureLines ?? []}
            onAddMeasureLine={props.onAddMeasureLine}
            onMeasurePendingChange={props.onMeasurePendingChange}
            fourWayClearance={activeFourWayClearance}
          />
        </Suspense>
      )}
      {/* Deferred Postprocessing (N8AO + SMAA + ACES Filmic + Vignette): mounts lazily after Frame 1 paints */}
      {firstFramePainted && (
        <Suspense fallback={null}>
          <ScenePostProcessing />
        </Suspense>
      )}
      {isWalk ? (
        <Suspense fallback={null}>
          <FirstPersonController
            floorplan={activeRendered.fp}
            placements={activeRendered.placements}
            catalog={catalog}
            lang={props.lang}
            floorElevation={activeRendered.offsetY}
            spawnRequest={props.walkSpawnRequest}
            virtualPadRef={props.walkVirtualPadRef}
            wakeCanvasRef={props.walkWakeCanvasRef}
            onTelemetry={props.onWalkTelemetry}
          />
        </Suspense>
      ) : lookTarget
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
            cameraFocus={props.cameraFocus ?? null}
            choreographyFocus={props.choreographyFocus ?? null}
            focusOffsetY={activeRendered.offsetY}
            surfaceRef={surfaceRef}
            buildAnimRef={buildAnimRef}
            buildAnimSeq={props.buildAnimSeq ?? 0}
            buildAnimSkipSeq={props.buildAnimSkipSeq ?? 0}
            cameraReadRef={props.cameraReadRef}
            trajectoryPose={props.trajectoryPose ?? null}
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

/** 2D 平面图模式下的像素对齐原图对照底图（与 PlanTools sourceCrop 公式完全一致） */
function FloorplanUnderlayPlane({
  url,
  bounds,
  sourceCrop,
  opacity,
  y,
}: {
  url: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  sourceCrop?: { x: number; y: number; w: number; h: number };
  opacity: number;
  y: number;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const [tex, setTex] = useState<THREE.Texture | null>(null);

  useEffect(() => {
    let alive = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (loaded) => {
        if (!alive) {
          loaded.dispose();
          return;
        }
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
  }, [url, invalidate]);

  useEffect(() => () => { tex?.dispose(); }, [tex]);

  const rect = useMemo(() => {
    const w = Math.max(0.5, bounds.maxX - bounds.minX);
    const h = Math.max(0.5, bounds.maxZ - bounds.minZ);
    if (sourceCrop && sourceCrop.w > 0.05 && sourceCrop.h > 0.05) {
      const imgW = w / sourceCrop.w;
      const imgH = h / sourceCrop.h;
      const x0 = bounds.minX - sourceCrop.x * imgW;
      const z0 = bounds.minZ - sourceCrop.y * imgH;
      return { cx: x0 + imgW / 2, cz: z0 + imgH / 2, w: imgW, h: imgH };
    }
    return { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2, w, h };
  }, [bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ, sourceCrop]);

  if (!tex) return null;
  return (
    <mesh position={[rect.cx, y, rect.cz]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} raycast={() => null}>
      <planeGeometry args={[rect.w, rect.h]} />
      <meshBasicMaterial map={tex} transparent opacity={Math.max(0.05, Math.min(0.9, opacity))} depthWrite={false} toneMapped={false} />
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

/**
 * Fires `onFirstFrameReady` strictly after Three.js executes its first real WebGL render pass
 * AND the browser completes the following animation frame paint, guaranteeing zero blank-white flash.
 */
function FirstFrameNotifier({
  canvasKey,
  onFirstFrameReady,
}: {
  canvasKey: string;
  onFirstFrameReady?: () => void;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const firedRef = useRef(false);
  const cbRef = useRef(onFirstFrameReady);
  cbRef.current = onFirstFrameReady;

  useEffect(() => {
    firedRef.current = false;
    invalidate();
  }, [canvasKey, invalidate]);

  useFrame(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    requestAnimationFrame(() => {
      cbRef.current?.();
    });
  });

  return null;
}

/**
 * Zero-network procedural architectural studio environment (replaces 1.44 MB HDRI download).
 * Renders crisp overhead softbox + warm sun key + cool sky fill + subtle ground bounce in 0ms.
 */
const ProceduralStudioEnvironment = memo(function ProceduralStudioEnvironment({
  palette,
}: {
  palette: SkyDomePalette;
}) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [palette.phase, palette.envIntensity, invalidate]);

  const isNight = palette.phase === "twilight";
  const isGolden = palette.phase === "golden_hour";
  const keyColor = isNight ? "#60a5fa" : isGolden ? "#ffcf86" : "#fff7ea";
  const fillColor = isNight ? "#1e3a8a" : palette.horizonHex;
  const zenithColor = isNight ? "#1e293b" : palette.zenithHex;

  return (
    <Environment key={palette.phase} resolution={128} frames={1} environmentIntensity={palette.envIntensity}>
      {/* Overhead architectural daylight skylight */}
      <Lightformer
        form="rect"
        intensity={isNight ? 0.8 : 2.1}
        position={[0, 10, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[18, 18, 1]}
        color={zenithColor}
      />
      {/* Primary warm window / sun bounce panel */}
      <Lightformer
        form="rect"
        intensity={isNight ? 0.9 : isGolden ? 2.8 : 2.3}
        position={[10, 5, 8]}
        rotation={[0, -Math.PI / 3, 0]}
        scale={[10, 7, 1]}
        color={keyColor}
      />
      {/* Secondary cool sky fill on opposite wall */}
      <Lightformer
        form="rect"
        intensity={isNight ? 0.65 : 1.35}
        position={[-10, 4, -7]}
        rotation={[0, (Math.PI * 2) / 3, 0]}
        scale={[12, 6, 1]}
        color={fillColor}
      />
      {/* Warm architectural floor bounce */}
      <Lightformer
        form="rect"
        intensity={isNight ? 0.35 : 0.75}
        position={[0, -6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[20, 20, 1]}
        color={palette.groundHex}
      />
    </Environment>
  );
});

/**
 * Synchronous on-demand interior 3D snapshot capturer.
 * Without enabling `preserveDrawingBuffer` permanently (preserving 60fps performance),
 * temporarily renders from an architectural interior camera with ACESFilmicToneMapping,
 * extracts a crisp PNG data URL in the exact same frame, and restores the live camera with zero UI jump.
 */
function RoomSnapshotBridge({
  captureRef,
  tourCaptureRef,
  webglCanvasRef,
  floorplan,
  placements,
  catalog,
  levelOffsetY,
  wallH,
}: {
  captureRef?: React.MutableRefObject<RoomSnapshotCaptureFn | null>;
  tourCaptureRef?: React.MutableRefObject<WholeHouseTourCaptureFn | null>;
  webglCanvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
  floorplan: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  levelOffsetY: number;
  wallH: number;
}) {
  const { gl, scene, camera, invalidate } = useThree();
  const stateRef = useRef({ floorplan, placements, catalog, levelOffsetY, wallH });
  stateRef.current = { floorplan, placements, catalog, levelOffsetY, wallH };

  useEffect(() => {
    if (!webglCanvasRef) return;
    webglCanvasRef.current = gl.domElement;
    return () => {
      if (webglCanvasRef.current === gl.domElement) webglCanvasRef.current = null;
    };
  }, [webglCanvasRef, gl]);

  useEffect(() => {
    if (!captureRef) return;
    const capture: RoomSnapshotCaptureFn = (roomId, opts) => {
      try {
        const ctx = gl.getContext();
        if (!ctx || ctx.isContextLost()) return null;

        const targetW = Math.min(1344, Math.max(320, Math.round(opts?.width ?? 1280)));
        const targetH = Math.min(832, Math.max(200, Math.round(opts?.height ?? 800)));

        const cur = stateRef.current;
        const customCam = opts?.customCamera;
        const camSpec = customCam
          ? null
          : computeInteriorPhotoCamera({
              floorplan: cur.floorplan,
              roomId,
              placements: cur.placements,
              catalog: cur.catalog,
              levelOffsetY: cur.levelOffsetY,
              ceilingH: cur.wallH,
            });

        const captureCam = new THREE.PerspectiveCamera(
          customCam?.fov ?? camSpec?.fov ?? 64,
          targetW / targetH,
          0.05,
          220,
        );
        if (customCam) {
          captureCam.position.set(...customCam.pos);
          captureCam.lookAt(...customCam.target);
        } else if (camSpec && !camSpec.fallbackToCurrentView) {
          captureCam.position.set(...camSpec.pos);
          captureCam.lookAt(...camSpec.target);
        } else {
          captureCam.position.copy(camera.position);
          captureCam.quaternion.copy(camera.quaternion);
          if (camera instanceof THREE.PerspectiveCamera) {
            captureCam.fov = camera.fov;
          }
        }
        captureCam.aspect = targetW / targetH;
        captureCam.updateProjectionMatrix();
        captureCam.updateMatrixWorld(true);

        // Temporarily guarantee solid opaque walls (in case capture fires before Wall useFrame/layout settles)
        const savedWalls: Array<{
          mat: THREE.MeshStandardMaterial;
          opacity: number;
          transparent: boolean;
          depthWrite: boolean;
        }> = [];
        scene.traverse((obj) => {
          if (!obj.userData?.wallGroup) return;
          obj.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || !mesh.material || child.userData?.glass) return;
            const mat = mesh.material as THREE.MeshStandardMaterial;
            if (mat.opacity < 0.99 || mat.transparent) {
              savedWalls.push({
                mat,
                opacity: mat.opacity,
                transparent: mat.transparent,
                depthWrite: mat.depthWrite,
              });
              mat.opacity = 1;
              mat.transparent = false;
              mat.depthWrite = true;
              mat.needsUpdate = true;
            }
          });
        });

        const prevSize = new THREE.Vector2();
        gl.getSize(prevSize);
        const prevDpr = gl.getPixelRatio();
        const prevToneMapping = gl.toneMapping;
        const prevExposure = gl.toneMappingExposure;
        const prevTarget = gl.getRenderTarget();
        const prevAutoClear = gl.autoClear;

        let dataUrl: string | null = null;
        try {
          gl.setRenderTarget(null);
          gl.autoClear = true;
          gl.setPixelRatio(1);
          gl.setSize(targetW, targetH, false);
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.04;
          gl.clear(true, true, true);
          gl.render(scene, captureCam);

          // Fast synchronous pixel sanity verification (64x40 downsampled check) before PNG encoding
          let valid = true;
          if (typeof document !== "undefined") {
            const probe = document.createElement("canvas");
            probe.width = 64;
            probe.height = 40;
            const pctx = probe.getContext("2d");
            if (pctx) {
              pctx.drawImage(gl.domElement, 0, 0, 64, 40);
              valid = hasMeaningfulPixels(pctx.getImageData(0, 0, 64, 40).data);
            }
          }
          if (valid) {
            const encoded = gl.domElement.toDataURL("image/png");
            if (encoded && encoded.startsWith("data:image/png;base64,") && encoded.length > 256) {
              dataUrl = encoded;
            }
          }
        } finally {
          for (const s of savedWalls) {
            s.mat.opacity = s.opacity;
            s.mat.transparent = s.transparent;
            s.mat.depthWrite = s.depthWrite;
            s.mat.needsUpdate = true;
          }
          gl.toneMapping = prevToneMapping;
          gl.toneMappingExposure = prevExposure;
          gl.autoClear = prevAutoClear;
          gl.setPixelRatio(prevDpr);
          if (prevSize.x > 0 && prevSize.y > 0) {
            gl.setSize(prevSize.x, prevSize.y, false);
          }
          gl.setRenderTarget(prevTarget);
          gl.render(scene, camera);
          invalidate();
        }
        return dataUrl;
      } catch {
        return null;
      }
    };

    captureRef.current = capture;
    return () => {
      if (captureRef.current === capture) {
        captureRef.current = null;
      }
    };
  }, [captureRef, gl, scene, camera, invalidate]);

  // Item #206: Automatic multi-room Start/End unobstructed interior capture for Whole-House AI Video Walkthrough
  useEffect(() => {
    if (!tourCaptureRef) return;
    const captureWholeHouseTour: WholeHouseTourCaptureFn = async (rooms, opts) => {
      const results: WholeHouseTourCaptureFrame[] = [];
      if (!rooms.length) return results;

      const ctx = gl.getContext();
      if (!ctx || ctx.isContextLost()) {
        return rooms.map((r) => ({ id: r.id, roomId: r.roomId, firstFrameDataUrl: null, lastFrameDataUrl: null }));
      }

      const targetW = Math.min(1280, Math.max(480, Math.round(opts?.width ?? 960)));
      const targetH = Math.min(720, Math.max(272, Math.round(opts?.height ?? 544)));
      const lang: Lang = opts?.lang ?? "zh-Hans";

      // Save user's exact camera & renderer state so `finally` always restores cleanly
      const savedCamPos = camera.position.clone();
      const savedCamQuat = camera.quaternion.clone();
      const savedCamFov = camera instanceof THREE.PerspectiveCamera ? camera.fov : null;

      const savedWalls: Array<{
        mat: THREE.MeshStandardMaterial;
        opacity: number;
        transparent: boolean;
        depthWrite: boolean;
      }> = [];
      scene.traverse((obj) => {
        if (!obj.userData?.wallGroup) return;
        obj.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh || !mesh.material || child.userData?.glass) return;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat.opacity < 0.99 || mat.transparent) {
            savedWalls.push({
              mat,
              opacity: mat.opacity,
              transparent: mat.transparent,
              depthWrite: mat.depthWrite,
            });
            mat.opacity = 1;
            mat.transparent = false;
            mat.depthWrite = true;
            mat.needsUpdate = true;
          }
        });
      });

      const prevSize = new THREE.Vector2();
      gl.getSize(prevSize);
      const prevDpr = gl.getPixelRatio();
      const prevToneMapping = gl.toneMapping;
      const prevExposure = gl.toneMappingExposure;
      const prevTarget = gl.getRenderTarget();
      const prevAutoClear = gl.autoClear;

      const renderPoseDataUrl = (pose: { pos: [number, number, number]; target: [number, number, number]; fov: number }): string | null => {
        const capCam = new THREE.PerspectiveCamera(pose.fov || 62, targetW / targetH, 0.05, 220);
        capCam.position.set(...pose.pos);
        capCam.lookAt(...pose.target);
        capCam.aspect = targetW / targetH;
        capCam.updateProjectionMatrix();
        capCam.updateMatrixWorld(true);

        gl.setRenderTarget(null);
        gl.autoClear = true;
        gl.setPixelRatio(1);
        gl.setSize(targetW, targetH, false);
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.04;
        gl.clear(true, true, true);
        gl.render(scene, capCam);

        let valid = true;
        if (typeof document !== "undefined") {
          const probe = document.createElement("canvas");
          probe.width = 64;
          probe.height = 40;
          const pctx = probe.getContext("2d");
          if (pctx) {
            pctx.drawImage(gl.domElement, 0, 0, 64, 40);
            valid = hasMeaningfulPixels(pctx.getImageData(0, 0, 64, 40).data);
          }
        }
        if (!valid) return null;
        const encoded = gl.domElement.toDataURL("image/jpeg", 0.92);
        return encoded && encoded.startsWith("data:image/jpeg;base64,") && encoded.length > 256 ? encoded : null;
      };

      try {
        const chainMode = opts?.chainMode ?? "fl2v_chain";
        for (let i = 0; i < rooms.length; i++) {
          const room = rooms[i];
          const firstFrameDataUrl = renderPoseDataUrl(room.startPose);
          // In FL2VA First-Last-Frame Chaining, intermediate rooms chain directly to the next room's hero frame,
          // and the final room (or single-room tour) supplies its smooth end pose to close the continuous chain.
          const needLastFrame = chainMode === "xfade" || i === rooms.length - 1;
          const lastFrameDataUrl = needLastFrame ? renderPoseDataUrl(room.endPose) : null;
          const frame: WholeHouseTourCaptureFrame = {
            id: room.id,
            roomId: room.roomId,
            firstFrameDataUrl,
            lastFrameDataUrl,
          };
          results.push(frame);
          opts?.onProgress?.({
            roomIndex: i,
            totalRooms: rooms.length,
            roomId: room.roomId,
            roomName: room.name[lang] ?? room.name["zh-Hans"] ?? room.name.en,
            firstFrameDataUrl,
            lastFrameDataUrl,
          });
          // Yield a short tick between rooms so the progress UI & preview strip paint smoothly
          if (i + 1 < rooms.length) {
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
        }
      } finally {
        for (const s of savedWalls) {
          s.mat.opacity = s.opacity;
          s.mat.transparent = s.transparent;
          s.mat.depthWrite = s.depthWrite;
          s.mat.needsUpdate = true;
        }
        camera.position.copy(savedCamPos);
        camera.quaternion.copy(savedCamQuat);
        if (savedCamFov !== null && camera instanceof THREE.PerspectiveCamera) {
          camera.fov = savedCamFov;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld(true);
        gl.toneMapping = prevToneMapping;
        gl.toneMappingExposure = prevExposure;
        gl.autoClear = prevAutoClear;
        gl.setPixelRatio(prevDpr);
        if (prevSize.x > 0 && prevSize.y > 0) {
          gl.setSize(prevSize.x, prevSize.y, false);
        }
        gl.setRenderTarget(prevTarget);
        gl.render(scene, camera);
        invalidate();
      }
      return results;
    };

    tourCaptureRef.current = captureWholeHouseTour;
    return () => {
      if (tourCaptureRef.current === captureWholeHouseTour) {
        tourCaptureRef.current = null;
      }
    };
  }, [tourCaptureRef, gl, scene, camera, invalidate]);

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

/**
 * 2D Blueprint -> 3D Extrusion Build Animation Driver:
 * Runs in a single 60fps useFrame under frameloop="demand" with zero geometry rebuilds.
 * Drives the Stage-1 glowing Zhihu-blue blueprint scan beam & floor grid, advances shared `buildAnimRef`
 * for RoomFloor / Wall / SceneLabel / SceneOrbitControls, and reports throttled phase/progress to Studio HUD.
 */
function FloorplanBuildDriver({
  buildAnimRef,
  buildAnimSeq,
  buildAnimSkipSeq,
  disabled,
  bounds,
  offsetY,
  onBuildAnimState,
  surfaceRef,
}: {
  buildAnimRef: React.MutableRefObject<BuildAnimRuntime>;
  buildAnimSeq: number;
  buildAnimSkipSeq: number;
  disabled: boolean;
  bounds: Floorplan["bounds"];
  offsetY: number;
  onBuildAnimState?: (state: { active: boolean; phase: BuildAnimPhase; progress: number }) => void;
  surfaceRef: React.RefObject<HTMLDivElement | null>;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const lastHandledSeqRef = useRef(0);
  const lastHandledSkipRef = useRef(0);
  const lastReportedTimeRef = useRef(0);
  const lastReportedPhaseRef = useRef<BuildAnimPhase>("idle");
  const cbRef = useRef(onBuildAnimState);
  cbRef.current = onBuildAnimState;

  const gridRef = useRef<THREE.Mesh>(null);
  const gridMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const beamGroupRef = useRef<THREE.Group>(null);
  const beamCoreMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const beamTrailMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const w = Math.max(2, bounds.maxX - bounds.minX);
  const d = Math.max(2, bounds.maxZ - bounds.minZ);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  const gridTex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "rgba(239, 246, 255, 0.35)";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(0, 102, 255, 0.28)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(256, i + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(0, 102, 255, 0.52)";
    ctx.lineWidth = 1.8;
    ctx.strokeRect(0.5, 0.5, 255, 255);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(2, Math.round((w + 1.4) / 1.5)), Math.max(2, Math.round((d + 1.4) / 1.5)));
    return tex;
  }, [w, d]);
  useEffect(() => () => { gridTex?.dispose(); }, [gridTex]);

  useEffect(() => {
    if (buildAnimSeq <= 0 || buildAnimSeq === lastHandledSeqRef.current) return;
    lastHandledSeqRef.current = buildAnimSeq;
    const rt = buildAnimRef.current;

    if (disabled || prefersReducedMotion()) {
      rt.active = false;
      rt.seq = buildAnimSeq;
      rt.elapsedSec = BUILD_ANIM_SPEC.totalSec;
      rt.phase = "done";
      rt.cameraYielded = false;
      lastReportedPhaseRef.current = "done";
      if (surfaceRef.current) {
        surfaceRef.current.dataset.buildAnim = "done";
        surfaceRef.current.dataset.buildProgress = "1.00";
      }
      cbRef.current?.({ active: false, phase: "done", progress: 1 });
      invalidate();
      return;
    }

    rt.active = true;
    rt.seq = buildAnimSeq;
    rt.elapsedSec = 0;
    rt.phase = "scan";
    rt.cameraYielded = false;
    lastReportedTimeRef.current = 0;
    lastReportedPhaseRef.current = "scan";
    if (surfaceRef.current) {
      surfaceRef.current.dataset.buildAnim = "scan";
      surfaceRef.current.dataset.buildProgress = "0.00";
    }
    cbRef.current?.({ active: true, phase: "scan", progress: 0 });
    invalidate();
  }, [buildAnimSeq, disabled, buildAnimRef, invalidate, surfaceRef]);

  useEffect(() => {
    if (buildAnimSkipSeq <= 0 || buildAnimSkipSeq === lastHandledSkipRef.current) return;
    lastHandledSkipRef.current = buildAnimSkipSeq;
    const rt = buildAnimRef.current;
    if (!rt.active) return;
    rt.active = false;
    rt.elapsedSec = BUILD_ANIM_SPEC.totalSec;
    rt.phase = "done";
    lastReportedPhaseRef.current = "done";
    if (gridRef.current) gridRef.current.visible = false;
    if (beamGroupRef.current) beamGroupRef.current.visible = false;
    if (surfaceRef.current) {
      surfaceRef.current.dataset.buildAnim = "done";
      surfaceRef.current.dataset.buildProgress = "1.00";
    }
    cbRef.current?.({ active: false, phase: "done", progress: 1 });
    invalidate();
  }, [buildAnimSkipSeq, buildAnimRef, invalidate, surfaceRef]);

  useFrame((state, delta) => {
    const rt = buildAnimRef.current;
    if (!rt.active) {
      if (gridRef.current?.visible) gridRef.current.visible = false;
      if (beamGroupRef.current?.visible) beamGroupRef.current.visible = false;
      return;
    }

    rt.elapsedSec = Math.min(BUILD_ANIM_SPEC.totalSec, rt.elapsedSec + Math.min(delta, 0.05));
    const snap = evaluateBuildAnim(rt.elapsedSec);
    rt.phase = snap.phase;

    if (gridRef.current && gridMatRef.current) {
      const showGrid = snap.blueprintGridOpacity > 0.006;
      gridRef.current.visible = showGrid;
      if (showGrid) gridMatRef.current.opacity = snap.blueprintGridOpacity;
    }

    if (beamGroupRef.current && beamCoreMatRef.current && beamTrailMatRef.current) {
      beamGroupRef.current.visible = snap.scanActive;
      if (snap.scanActive) {
        const zSweep = bounds.minZ - 0.35 + (d + 0.7) * snap.scanProgress;
        beamGroupRef.current.position.z = zSweep;
        const fade = Math.sin(Math.min(1, snap.scanProgress) * Math.PI);
        beamCoreMatRef.current.opacity = 0.92 * Math.max(0.25, fade);
        beamTrailMatRef.current.opacity = 0.28 * fade;
      }
    }

    const now = performance.now();
    if (
      snap.done ||
      snap.phase !== lastReportedPhaseRef.current ||
      now - lastReportedTimeRef.current >= 65
    ) {
      lastReportedTimeRef.current = now;
      lastReportedPhaseRef.current = snap.phase;
      if (surfaceRef.current) {
        surfaceRef.current.dataset.buildAnim = snap.phase;
        surfaceRef.current.dataset.buildProgress = snap.progress.toFixed(2);
      }
      cbRef.current?.({ active: !snap.done, phase: snap.phase, progress: snap.progress });
    }

    if (snap.done) {
      rt.active = false;
      if (gridRef.current) gridRef.current.visible = false;
      if (beamGroupRef.current) beamGroupRef.current.visible = false;
    }
    state.invalidate();
  });

  const padW = w + 1.4;
  const padD = d + 1.4;
  const trailDepth = Math.min(1.8, Math.max(0.75, d * 0.22));

  return (
    <group>
      <mesh
        ref={gridRef}
        visible={false}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[cx, offsetY + 0.012, cz]}
        raycast={() => null}
      >
        <planeGeometry args={[padW, padD]} />
        <meshBasicMaterial
          ref={gridMatRef}
          map={gridTex}
          color="#2563EB"
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>
      <group ref={beamGroupRef} visible={false} position={[cx, offsetY + 0.036, bounds.minZ]}>
        <mesh raycast={() => null}>
          <boxGeometry args={[padW, 0.032, 0.09]} />
          <meshBasicMaterial ref={beamCoreMatRef} color="#0066FF" transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, -trailDepth / 2]} raycast={() => null}>
          <planeGeometry args={[padW, trailDepth]} />
          <meshBasicMaterial ref={beamTrailMatRef} color="#60A5FA" transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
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

/**
 * Portrait narrow-screen (aspect < 0.85 or width <= 768) 3D bird's-eye framing:
 * Because PerspectiveCamera locks vertical FOV (38°), a tall portrait viewport cuts horizontal FOV in half.
 * Smoothly pulls camera back so the entire apartment fits horizontally, and nudges lookAt downward
 * so the 3D home floats cleanly in the upper ~65% golden viewing zone above the mobile dock.
 */
function applyPortraitCameraFraming(
  pos: THREE.Vector3,
  lookAt: THREE.Vector3,
  viewportW: number,
  viewportH: number,
  opts?: { top?: boolean; demoActive?: boolean; gentle?: boolean },
) {
  const aspect = viewportH > 0 ? viewportW / viewportH : 1.5;
  const isPortraitNarrow = aspect < 0.85 || viewportW <= 768;
  if (!isPortraitNarrow) return;

  const rawScale = aspect < 0.85 ? 1.12 / Math.max(aspect, 0.42) : 1.12;
  const maxScale = opts?.gentle ? 1.56 : 2.15;
  const distScale = Math.min(maxScale, Math.max(1.12, rawScale));

  const offset = pos.clone().sub(lookAt);
  const origDist = offset.length();
  offset.multiplyScalar(distScale);
  pos.copy(lookAt).add(offset);

  const newDist = origDist * distScale;
  if (opts?.top) {
    const zShift = Math.min(2.8, newDist * (opts.demoActive ? 0.068 : 0.04));
    lookAt.z += zShift;
    pos.z += zShift;
  } else {
    const yShift = Math.min(2.6, newDist * (opts?.demoActive ? 0.065 : 0.042));
    lookAt.y -= yShift;
  }
}

/** 3D / 俯视共用同一个 WebGL 上下文：支持普通切视图 + 面板点选飞镜（cameraFocus）+ Demo Mode 平滑相机运镜 */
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
  cameraFocus,
  choreographyFocus,
  focusOffsetY = 0,
  surfaceRef,
  buildAnimRef,
  buildAnimSeq = 0,
  buildAnimSkipSeq = 0,
  cameraReadRef,
  trajectoryPose,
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
  cameraFocus?: CameraFocusTarget | null;
  choreographyFocus?: { x: number; z: number; seq: number } | null;
  focusOffsetY?: number;
  surfaceRef?: React.RefObject<HTMLDivElement | null>;
  buildAnimRef?: React.MutableRefObject<BuildAnimRuntime>;
  buildAnimSeq?: number;
  buildAnimSkipSeq?: number;
  cameraReadRef?: React.MutableRefObject<(() => LiveCameraPose | null) | null>;
  trajectoryPose?: { pos: [number, number, number]; target: [number, number, number]; fov?: number } | null;
}) {
  const { camera, size, invalidate } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const first = useRef(true);
  const userDraggedRef = useRef(false);
  const lastTelemetryRef = useRef(0);
  const lastFocusSeqRef = useRef<number | null>(null);
  const lastBuildSeqRef = useRef(0);
  const lastBuildSkipRef = useRef(0);
  const buildCamArcRef = useRef<{
    topPos: THREE.Vector3;
    birdPos: THREE.Vector3;
    target: THREE.Vector3;
  } | null>(null);
  const cabinetFocusRef = useRef(cabinetFocus);
  cabinetFocusRef.current = cabinetFocus;
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const isPortraitViewport = size.height > 0 && (size.width / size.height < 0.85 || size.width <= 768);
  const choreoTargetRef = useRef<{ x: number; z: number } | null>(null);
  const lastChoreoSeqRef = useRef<number | null>(null);

  useEffect(() => {
    if (!choreographyFocus || top || prefersReducedMotion()) {
      choreoTargetRef.current = null;
      return;
    }
    if (choreographyFocus.seq === lastChoreoSeqRef.current) return;
    lastChoreoSeqRef.current = choreographyFocus.seq;
    // Restrained gentle focus bias toward active room zone (keeps whole apartment framed; stops if user drags)
    const bias = isPortraitViewport ? 0.12 : 0.2;
    choreoTargetRef.current = {
      x: cx + (choreographyFocus.x - cx) * bias,
      z: cz + (choreographyFocus.z - cz) * bias,
    };
    invalidate();
  }, [choreographyFocus, top, cx, cz, isPortraitViewport, invalidate]);
  const flyRef = useRef<{
    active: boolean;
    elapsed: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromLook: THREE.Vector3;
    toLook: THREE.Vector3;
  } | null>(null);
  const focusFlyRef = useRef<{
    active: boolean;
    elapsed: number;
    duration: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromLook: THREE.Vector3;
    toLook: THREE.Vector3;
    seq: number;
  } | null>(null);

  // Standard (non-demo) camera snap on top / floorplan / viewMode changes & clean restore after First-Person walk
  useEffect(() => {
    if (demoActive) return;
    flyRef.current = null;
    focusFlyRef.current = null;
    const persp = camera as THREE.PerspectiveCamera;
    if ("fov" in persp && (persp.fov !== 38 || persp.near !== 0.05)) {
      persp.fov = 38;
      persp.near = 0.05;
      persp.updateProjectionMatrix();
    }
    camera.rotation.order = "XYZ";
    const basePos = top
      ? new THREE.Vector3(cx, span * 1.7 + cy, cz + 0.001)
      : new THREE.Vector3(cx + span * 0.62, span * 0.92 + cy * 0.65, cz + span * 0.88);
    const baseLook = new THREE.Vector3(cx, cy, cz);
    applyPortraitCameraFraming(basePos, baseLook, sizeRef.current.width, sizeRef.current.height, {
      top,
      demoActive: false,
    });
    if (first.current) {
      first.current = false;
      // Restore exact bird's-eye / top camera when mounting after First-Person mode
      // (skip snapping to bird's-eye if a 2D->3D build animation is starting on mount)
      if (!(buildAnimSeq > 0 && !top && !prefersReducedMotion())) {
        camera.position.copy(basePos);
        if (controls.current) {
          controls.current.target.copy(baseLook);
          controls.current.update();
        } else {
          camera.lookAt(baseLook);
        }
        invalidate();
      }
      return;
    }
    if (buildAnimRef?.current.active && !buildAnimRef.current.cameraYielded && !top) {
      return;
    }
    camera.position.copy(basePos);
    if (controls.current) {
      controls.current.target.copy(baseLook);
      controls.current.update();
    } else {
      camera.lookAt(baseLook);
    }
    invalidate();
  }, [demoActive, top, cx, cy, cz, span, viewMode, isPortraitViewport, camera, invalidate, buildAnimSeq, buildAnimRef]);

  // 2D -> 3D Build Animation Camera Initialization (Stage 1 starts near-top-down 2D, Stage 3 tilts to 45° 3D)
  useEffect(() => {
    if (demoActive || top || buildAnimSeq <= 0 || buildAnimSeq === lastBuildSeqRef.current) return;
    lastBuildSeqRef.current = buildAnimSeq;
    const birdPos = new THREE.Vector3(cx + span * 0.62, span * 0.92 + cy * 0.65, cz + span * 0.88);
    const birdTarget = new THREE.Vector3(cx, cy, cz);
    applyPortraitCameraFraming(birdPos, birdTarget, sizeRef.current.width, sizeRef.current.height, {
      top: false,
      demoActive: false,
    });
    if (prefersReducedMotion()) {
      buildCamArcRef.current = null;
      camera.position.copy(birdPos);
      if (controls.current) {
        controls.current.target.copy(birdTarget);
        controls.current.update();
      } else {
        camera.lookAt(birdTarget);
      }
      invalidate();
      return;
    }
    const topPos = new THREE.Vector3(cx + span * 0.04, span * 1.62 + cy, cz + span * 0.14);
    const topTarget = new THREE.Vector3(cx, cy, cz);
    applyPortraitCameraFraming(topPos, topTarget, sizeRef.current.width, sizeRef.current.height, {
      top: true,
      demoActive: false,
    });
    buildCamArcRef.current = { topPos, birdPos, target: birdTarget };
    camera.position.copy(topPos);
    if (controls.current) {
      controls.current.target.copy(birdTarget);
      controls.current.update();
    } else {
      camera.lookAt(birdTarget);
    }
    invalidate();
  }, [buildAnimSeq, demoActive, top, cx, cy, cz, span, camera, invalidate]);

  // Snap cleanly to final 45° 3D bird's-eye when user clicks "Skip" (unless user already grabbed camera)
  useEffect(() => {
    if (buildAnimSkipSeq <= 0 || buildAnimSkipSeq === lastBuildSkipRef.current) return;
    lastBuildSkipRef.current = buildAnimSkipSeq;
    const arc = buildCamArcRef.current;
    if (!arc || top || demoActive || buildAnimRef?.current.cameraYielded) return;
    camera.position.copy(arc.birdPos);
    if (controls.current) {
      controls.current.target.copy(arc.target);
      controls.current.update();
    } else {
      camera.lookAt(arc.target);
    }
    buildCamArcRef.current = null;
    invalidate();
  }, [buildAnimSkipSeq, top, demoActive, buildAnimRef, camera, invalidate]);

  // Expose live 3D camera pose reader for "+ 收藏当前机位"
  useEffect(() => {
    if (!cameraReadRef) return;
    const reader = (): LiveCameraPose | null => {
      const tgt = controls.current ? controls.current.target : new THREE.Vector3(cx, cy, cz);
      const fov = camera instanceof THREE.PerspectiveCamera ? Math.round(camera.fov) : 45;
      const r3 = (n: number) => Math.round(n * 1000) / 1000;
      return {
        pos: [r3(camera.position.x), r3(camera.position.y), r3(camera.position.z)],
        target: [r3(tgt.x), r3(tgt.y), r3(tgt.z)],
        fov,
      };
    };
    cameraReadRef.current = reader;
    return () => {
      if (cameraReadRef.current === reader) cameraReadRef.current = null;
    };
  }, [cameraReadRef, camera, cx, cy, cz]);

  // Live Keyframe Trajectory Playback driver (smoothly drives camera along Catmull-Rom path)
  useEffect(() => {
    if (!trajectoryPose) return;
    focusFlyRef.current = null;
    camera.position.set(...trajectoryPose.pos);
    if (controls.current) {
      controls.current.target.set(...trajectoryPose.target);
      controls.current.update();
    } else {
      camera.lookAt(...trajectoryPose.target);
    }
    if (trajectoryPose.fov && camera instanceof THREE.PerspectiveCamera) {
      camera.fov = trajectoryPose.fov;
      camera.updateProjectionMatrix();
    }
    invalidate();
  }, [trajectoryPose, camera, invalidate]);

  // Panel-to-3D Smooth Birdseye / Bookmark / Wall-Elevation Focus Fly-To (~450ms, yields immediately on user drag)
  useEffect(() => {
    if (demoActive) return;
    if (!cameraFocus) {
      focusFlyRef.current = null;
      if (surfaceRef?.current) delete surfaceRef.current.dataset.focusCam;
      return;
    }
    if (cameraFocus.seq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = cameraFocus.seq;

    const toLook = new THREE.Vector3(
      cameraFocus.x,
      top ? focusOffsetY : (cameraFocus.y ?? 0.85) + focusOffsetY,
      cameraFocus.z,
    );
    let toPos: THREE.Vector3;
    if (top) {
      const h = Math.max(7.2, Math.min(13.5, (cameraFocus.distance ?? 5.0) * 1.85));
      toPos = new THREE.Vector3(toLook.x, h + focusOffsetY, toLook.z + 0.001);
    } else if (cameraFocus.fromPos) {
      toPos = new THREE.Vector3(
        cameraFocus.fromPos[0],
        cameraFocus.fromPos[1] + focusOffsetY,
        cameraFocus.fromPos[2],
      );
    } else {
      const curTarget = controls.current ? controls.current.target : new THREE.Vector3(cx, cy, cz);
      let hx = camera.position.x - curTarget.x;
      let hz = camera.position.z - curTarget.z;
      const hLen = Math.hypot(hx, hz);
      if (hLen < 0.35) {
        hx = 0.58;
        hz = 0.81;
      } else {
        hx /= hLen;
        hz /= hLen;
      }
      const d = Math.max(4.6, Math.min(8.5, (cameraFocus.distance ?? 5.2) + 0.6));
      // 舒适高俯角建筑鸟瞰（~58°）：既清晰拉近聚焦目标点，又干净越过 2.6m 室内隔墙零遮挡
      toPos = new THREE.Vector3(
        toLook.x + hx * d * 0.52,
        Math.max(focusOffsetY + 4.4, toLook.y + d * 0.85),
        toLook.z + hz * d * 0.52,
      );
    }

    if (prefersReducedMotion()) {
      camera.position.copy(toPos);
      if (controls.current) {
        controls.current.target.copy(toLook);
        controls.current.update();
      } else {
        camera.lookAt(toLook);
      }
      focusFlyRef.current = null;
      if (surfaceRef?.current) {
        surfaceRef.current.dataset.focusCam = `${cameraFocus.seq}:${toPos.x.toFixed(2)},${toPos.y.toFixed(2)},${toPos.z.toFixed(2)}`;
      }
      invalidate();
      return;
    }

    const fromPos = camera.position.clone();
    const fromLook = controls.current ? controls.current.target.clone() : new THREE.Vector3(cx, cy, cz);
    focusFlyRef.current = {
      active: true,
      elapsed: 0,
      duration: 0.45,
      fromPos,
      toPos,
      fromLook,
      toLook,
      seq: cameraFocus.seq,
    };
    invalidate();
  }, [cameraFocus, demoActive, top, focusOffsetY, cx, cy, cz, camera, invalidate, surfaceRef]);

  // Demo Mode: launch smooth cubicEaseInOut fly-to choreography on every step change
  useEffect(() => {
    if (!demoActive || !demoCameraTarget) {
      flyRef.current = null;
      if (surfaceRef?.current) delete surfaceRef.current.dataset.demoCam;
      return;
    }
    focusFlyRef.current = null;
    userDraggedRef.current = false;
    const reduced = prefersReducedMotion();
    const bounds = { cx, cy, cz, span };
    const dest = resolveDemoCameraWorld(demoCameraTarget, bounds, { cabinetFocus: cabinetFocusRef.current });
    const toPos = new THREE.Vector3(...dest.pos);
    const toLook = new THREE.Vector3(...dest.lookAt);
    applyPortraitCameraFraming(toPos, toLook, sizeRef.current.width, sizeRef.current.height, {
      top,
      demoActive: true,
      gentle: demoCameraTarget.focusHint === "cabinet",
    });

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
      applyPortraitCameraFraming(fromPos, fromLook, sizeRef.current.width, sizeRef.current.height, {
        top,
        demoActive: true,
        gentle: demoCameraTarget.focusHint === "cabinet",
      });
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
  }, [demoActive, demoStepKey, demoCameraTarget, top, cx, cy, cz, span, isPortraitViewport, camera, invalidate, surfaceRef]);

  // 60fps AnimationDriver under frameloop="demand" — drives Panel Focus Fly-To & Demo Mode, sleeps cleanly at rest
  useFrame((state, delta) => {
    const ctrl = controls.current;
    const dt = Math.min(delta, 0.05);

    if (!demoActive) {
      const rt = buildAnimRef?.current;
      const arc = buildCamArcRef.current;
      if (rt && rt.active && arc && !rt.cameraYielded && !top && !prefersReducedMotion()) {
        const snap = evaluateBuildAnim(rt.elapsedSec);
        const pos = interpolateBuildCamera(snap.cameraTilt, arc.topPos, arc.birdPos, arc.target);
        camera.position.set(pos.x, pos.y, pos.z);
        if (ctrl) {
          ctrl.target.copy(arc.target);
          ctrl.update();
        } else {
          camera.lookAt(arc.target);
        }
        if (snap.done) buildCamArcRef.current = null;
        state.invalidate();
        return;
      }

      const ffly = focusFlyRef.current;
      if (ffly && ffly.active) {
        ffly.elapsed += dt;
        const t = Math.min(1, ffly.elapsed / ffly.duration);
        const e = cubicEaseInOut(t);
        camera.position.lerpVectors(ffly.fromPos, ffly.toPos, e);
        if (ctrl) {
          ctrl.target.lerpVectors(ffly.fromLook, ffly.toLook, e);
          ctrl.update();
        } else {
          const curLook = new THREE.Vector3().lerpVectors(ffly.fromLook, ffly.toLook, e);
          camera.lookAt(curLook);
        }
        if (t >= 1) {
          ffly.active = false;
          if (surfaceRef?.current) {
            surfaceRef.current.dataset.focusCam = `${ffly.seq}:${camera.position.x.toFixed(2)},${camera.position.y.toFixed(2)},${camera.position.z.toFixed(2)}`;
          }
        }
        state.invalidate();
        return;
      }
      // Gentle restrained zone hint during formal AI chat / batch placement (yields immediately on user drag)
      const ct = choreoTargetRef.current;
      if (ct && ctrl && !userDraggedRef.current && !prefersReducedMotion()) {
        const dx = ct.x - ctrl.target.x;
        const dz = ct.z - ctrl.target.z;
        if (Math.hypot(dx, dz) > 0.015) {
          const alpha = 1 - Math.exp(-3.2 * dt);
          ctrl.target.x += dx * alpha;
          ctrl.target.z += dz * alpha;
          ctrl.update();
          state.invalidate();
        } else {
          choreoTargetRef.current = null;
        }
      }
      return;
    }

    if (!demoCameraTarget) return;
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
      const ct = choreoTargetRef.current;
      if (ct && ctrl) {
        const dx = ct.x - ctrl.target.x;
        const dz = ct.z - ctrl.target.z;
        if (Math.hypot(dx, dz) > 0.015) {
          const alpha = 1 - Math.exp(-2.8 * dt);
          ctrl.target.x += dx * alpha;
          ctrl.target.z += dz * alpha;
        }
      }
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
      maxDistance={Math.max(32, span * 4.4)}
      enableDamping
      onStart={() => {
        if (focusFlyRef.current) focusFlyRef.current.active = false;
        choreoTargetRef.current = null;
        userDraggedRef.current = true;
        if (buildAnimRef?.current) {
          buildAnimRef.current.cameraYielded = true;
          buildCamArcRef.current = null;
        }
        if (demoActive) {
          if (flyRef.current) flyRef.current.active = false;
        }
        onInteract(true);
      }}
      onEnd={() => onInteract(false)}
    />
  );
}

/** 面板点选 3D 聚光灯焦点环 + 脉冲波纹 + 安全 DOM 浮标（零 drei <Html>） */
function FocusSpotlight3D({
  focus,
  labels,
  offsetY = 0,
  top,
}: {
  focus: CameraFocusTarget;
  labels: HTMLDivElement;
  offsetY?: number;
  top?: boolean;
}) {
  const color = focus.color ?? "#2563EB";
  const r = focus.radius ?? 0.42;
  const targetY = focus.y ?? 0.85;
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const pulseMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const elapsedRef = useRef(0);
  const lastSeqRef = useRef(focus.seq);
  const invalidate = useThree((s) => s.invalidate);

  // DOM 浮标安全投影
  const anchorRef = useRef<THREE.Group>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const lastPosRef = useRef<{ x: number; y: number; hidden: boolean } | null>(null);

  useEffect(() => {
    lastSeqRef.current = focus.seq;
    elapsedRef.current = 0;
    invalidate();
  }, [focus.seq, invalidate]);

  useLayoutEffect(() => {
    if (!focus.label) return;
    const wrap = document.createElement("div");
    wrap.className = "scene-label";
    wrap.hidden = true;
    const pill = document.createElement("div");
    pill.className = "scene-focus-badge";
    pill.dataset.testid = "scene-focus-badge";
    wrap.append(pill);
    labels.append(wrap);
    wrapRef.current = wrap;
    pillRef.current = pill;
    lastPosRef.current = null;
    invalidate();
    return () => {
      wrapRef.current = null;
      pillRef.current = null;
      wrap.remove();
    };
  }, [labels, focus.label, invalidate]);

  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill || !focus.label) return;
    pill.style.setProperty("--focus-color", color);
    pill.textContent = "";
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    pill.append(dot, document.createTextNode(focus.label));
    invalidate();
  }, [focus.label, color, invalidate]);

  useFrame((state, delta) => {
    // 1. 脉冲波纹动画（约 2.6 秒后平稳停驻，不长期占用 demand 帧率）
    if (elapsedRef.current < 2.6 && !prefersReducedMotion()) {
      elapsedRef.current += Math.min(delta, 0.05);
      const cycle = (elapsedRef.current * 1.15) % 1;
      if (pulseRingRef.current) {
        const s = 1 + cycle * 0.72;
        pulseRingRef.current.scale.set(s, s, 1);
      }
      if (pulseMatRef.current) {
        pulseMatRef.current.opacity = Math.max(0.08, (1 - cycle) * 0.72);
      }
      state.invalidate();
    } else if (pulseRingRef.current && pulseMatRef.current) {
      pulseRingRef.current.scale.set(1.18, 1.18, 1);
      pulseMatRef.current.opacity = 0.28;
    }

    // 2. 更新屏幕投影浮标
    const wrap = wrapRef.current;
    if (!wrap || !anchorRef.current) return;
    anchorRef.current.getWorldPosition(projected).project(state.camera);
    const hidden = projected.z < -1 || projected.z > 1;
    const x = ((projected.x + 1) * state.size.width) / 2;
    const y = ((1 - projected.y) * state.size.height) / 2;
    const prev = lastPosRef.current;
    if (prev && prev.hidden === hidden && (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))) return;
    lastPosRef.current = { x, y, hidden };
    wrap.hidden = hidden;
    if (!hidden) wrap.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
  });

  const ringY = top ? 2.3 : Math.max(0.05, Math.min(targetY, 1.8));
  const badgeY = top ? 2.42 : Math.max(1.38, targetY + 0.52);

  return (
    <group name="scene-focus-spotlight" position={[focus.x, offsetY, focus.z]}>
      {/* 实心聚焦主环 */}
      <mesh position={[0, ringY, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={11}>
        <ringGeometry args={[r * 0.76, r, 48]} />
        <meshBasicMaterial color={color} transparent opacity={0.92} depthWrite={false} />
      </mesh>
      {/* 外扩脉冲波纹环 */}
      <mesh ref={pulseRingRef} position={[0, ringY + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={11}>
        <ringGeometry args={[r * 0.94, r * 1.12, 48]} />
        <meshBasicMaterial ref={pulseMatRef} color={color} transparent opacity={0.68} depthWrite={false} />
      </mesh>
      {/* 3D 精确定位竖向光针 + 顶珠 */}
      {!top && (
        <>
          <mesh position={[0, Math.max(0.55, targetY + 0.16) / 2, 0]} raycast={() => null} renderOrder={10}>
            <cylinderGeometry args={[0.012, 0.012, Math.max(0.55, targetY + 0.16), 10]} />
            <meshBasicMaterial color={color} transparent opacity={0.52} depthWrite={false} />
          </mesh>
          <mesh position={[0, Math.max(0.62, targetY + 0.22), 0]} raycast={() => null} renderOrder={12}>
            <sphereGeometry args={[0.068, 20, 16]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.6} roughness={0.25} />
          </mesh>
        </>
      )}
      <group ref={anchorRef} position={[0, badgeY, 0]} />
    </group>
  );
}

/** Project labels into a dedicated overlay so they can be removed safely during view changes. */
function SceneLabel({
  layer,
  position,
  title,
  details,
  buildAnimRef,
}: {
  layer: HTMLDivElement;
  position: [number, number, number];
  title: string;
  details?: string;
  buildAnimRef?: React.MutableRefObject<BuildAnimRuntime>;
}) {
  const anchor = useRef<THREE.Group>(null);
  const element = useRef<HTMLDivElement>(null);
  const projected = useMemo(() => new THREE.Vector3(), []);
  const last = useRef<{ x: number; y: number; hidden: boolean; opacity: number } | null>(null);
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
    const rt = buildAnimRef?.current;
    const opacity = rt && rt.active ? evaluateBuildAnim(rt.elapsedSec).openingReveal : 1;
    const hidden = projected.z < -1 || projected.z > 1 || opacity < 0.02;
    const x = (projected.x + 1) * size.width / 2;
    const y = (1 - projected.y) * size.height / 2;
    const prev = last.current;
    if (
      prev &&
      prev.hidden === hidden &&
      Math.abs(prev.opacity - opacity) < 0.02 &&
      (hidden || (Math.abs(x - prev.x) < 0.5 && Math.abs(y - prev.y) < 0.5))
    ) return;
    last.current = { x, y, hidden, opacity };
    label.hidden = hidden;
    if (!hidden) {
      label.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      label.style.opacity = opacity < 0.99 ? opacity.toFixed(2) : "";
    }
  });

  return <group ref={anchor} position={position} />;
}

// ---------------- 房间与墙 ----------------

let _blueprintGridTex: THREE.CanvasTexture | null = null;
function getBlueprintGridFloorTex(gl: THREE.WebGLRenderer): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (_blueprintGridTex) return _blueprintGridTex;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // Clean bare concrete / architectural drafting grid floor
  ctx.fillStyle = "#EEF2F6";
  ctx.fillRect(0, 0, size, size);
  // Subtle concrete micro-grain speckles
  ctx.fillStyle = "rgba(148, 163, 184, 0.08)";
  for (let i = 0; i < 180; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    ctx.fillRect(x, y, 2, 2);
  }
  // Minor 0.25m sub-grid lines
  ctx.strokeStyle = "#DDE4EE";
  ctx.lineWidth = 1;
  for (let k = 1; k < 4; k++) {
    const p = Math.round((size * k) / 4) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  // Major 1.0m architectural layout grid lines
  ctx.strokeStyle = "#B8C5D6";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _blueprintGridTex = tex;
  return tex;
}

function RawWallPanelEdges({ w, h, d }: { w: number; h: number; d: number }) {
  const edgesGeo = useMemo(() => {
    const box = new THREE.BoxGeometry(w, h, d);
    const edges = new THREE.EdgesGeometry(box, 20);
    box.dispose();
    return edges;
  }, [w, h, d]);
  useEffect(() => () => edgesGeo.dispose(), [edgesGeo]);
  return (
    <lineSegments geometry={edgesGeo} raycast={() => null} userData={{ rawEdge: true }}>
      <lineBasicMaterial color="#64748B" transparent opacity={0.55} depthWrite={false} />
    </lineSegments>
  );
}

function RoomFloor({
  room,
  roomIndex = 0,
  totalRooms = 1,
  buildAnimRef,
  lang,
  label,
  ceiling,
  wallH,
  finishes,
  roomTiling,
  designId,
  customFloor,
  surfaceFloorMaterialId,
  brushMode,
  activeBrushTarget,
  onBrushFloor,
  onEyedropFloor,
  labels,
  units,
  focus,
  selected,
  onSelect,
  cutouts,
  isUpperFloor,
  slabThicknessM,
  rawXray,
  bareShell,
}: {
  room: Room;
  roomIndex?: number;
  totalRooms?: number;
  buildAnimRef?: React.MutableRefObject<BuildAnimRuntime>;
  lang: Lang;
  label: boolean;
  ceiling: boolean;
  wallH: number;
  finishes?: Finishes;
  roomTiling?: RoomFloorTiling;
  designId?: string;
  customFloor?: CustomSurfaceBinding;
  surfaceFloorMaterialId?: string;
  brushMode?: "brush" | "eyedropper" | null;
  activeBrushTarget?: SurfaceTargetKind;
  onBrushFloor?: (roomId: string) => void;
  onEyedropFloor?: (roomId: string) => void;
  labels: HTMLDivElement;
  units: Units;
  focus: boolean;
  selected?: boolean;
  onSelect?: () => void;
  cutouts?: CutoutOpening[];
  isUpperFloor?: boolean;
  slabThicknessM?: number;
  rawXray?: boolean;
  bareShell?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const [brushHover, setBrushHover] = useState(false);
  const floorBrushInteractive =
    !rawXray &&
    !bareShell &&
    (brushMode === "eyedropper" || (brushMode === "brush" && activeBrushTarget === "floor"));
  const blueprintTex = useMemo(() => (rawXray ? getBlueprintGridFloorTex(gl) : null), [rawXray, gl]);
  const bareFloorPbr = useMemo(() => (bareShell && !rawXray ? pbrBareConcreteFloor(gl) : null), [bareShell, rawXray, gl]);
  const floorGroupRef = useRef<THREE.Group>(null);
  const scanOverlayRef = useRef<THREE.Mesh>(null);
  const scanOverlayMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const geo = useMemo(() => {
    const built = buildRoomFloorShape(room.polygon, cutouts ?? []);
    return built ? new THREE.ShapeGeometry(built.shape) : null;
  }, [room, cutouts]);
  useEffect(() => () => { geo?.dispose(); }, [geo]);

  // Stage 9 + Item #168: Matched procedural PBR texture triplet (single-room brush override -> tiling -> finishes -> default)
  const pbr = useMemo(() => {
    if (surfaceFloorMaterialId) {
      const spec = findSurfaceMaterial(surfaceFloorMaterialId);
      if (spec) return pbrSurfaceMaterial(spec, 1, 1, gl);
    }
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
  }, [room.kind, finishes?.floor, roomTiling, surfaceFloorMaterialId, gl]);

  // Optional custom uploaded showroom texture override
  const customMap = useCustomSurfaceTexture(designId, customFloor, 1, 1);

  const c = room.polygon.reduce((a, p) => ({ x: a.x + p.x / room.polygon.length, z: a.z + p.z / room.polygon.length }), { x: 0, z: 0 });

  useFrame(() => {
    const grp = floorGroupRef.current;
    const ov = scanOverlayRef.current;
    const ovMat = scanOverlayMatRef.current;
    const rt = buildAnimRef?.current;
    if (!grp) return;
    if (!rt || !rt.active) {
      if (grp.position.y !== 0) grp.position.y = 0;
      if (!grp.visible) grp.visible = true;
      if (ov && ov.visible) ov.visible = false;
      return;
    }
    const rev = evaluateRoomFloorReveal(rt.elapsedSec, roomIndex, totalRooms);
    grp.visible = rev > 0.01;
    grp.position.y = -0.025 * (1 - rev);
    if (ov && ovMat) {
      const pulse = Math.sin(rev * Math.PI) * 0.34;
      ov.visible = pulse > 0.01;
      if (ov.visible) ovMat.opacity = pulse;
    }
  });

  if (!geo) {
    // Open upper-floor double-height void or stairwell hole: omit solid slab!
    return label ? (
      <SceneLabel layer={labels} position={[c.x, 0.05, c.z]} title={room.name[lang]} buildAnimRef={buildAnimRef} />
    ) : null;
  }

  return (
    <group ref={floorGroupRef}>
      <mesh
        geometry={geo}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow={!rawXray}
        onPointerOver={(e) => {
          if (!floorBrushInteractive) return;
          e.stopPropagation();
          setBrushHover(true);
          invalidate();
        }}
        onPointerOut={() => {
          if (brushHover) {
            setBrushHover(false);
            invalidate();
          }
        }}
        onClick={(e) => {
          if (floorBrushInteractive) {
            e.stopPropagation();
            if (brushMode === "eyedropper") onEyedropFloor?.(room.id);
            else onBrushFloor?.(room.id);
            return;
          }
          if (!onSelect || rawXray) return;
          e.stopPropagation();
          onSelect();
        }}
      >
        {rawXray ? (
          <meshStandardMaterial
            key="raw-blueprint-floor"
            color="#F4F7FA"
            map={blueprintTex}
            roughness={0.94}
            metalness={0.02}
            envMapIntensity={0.2}
          />
        ) : bareFloorPbr ? (
          <meshStandardMaterial
            key="bare-concrete-floor"
            map={bareFloorPbr.map}
            bumpMap={bareFloorPbr.bumpMap}
            bumpScale={bareFloorPbr.bumpScale}
            roughnessMap={bareFloorPbr.roughnessMap}
            roughness={bareFloorPbr.roughness}
            metalness={bareFloorPbr.metalness}
            envMapIntensity={bareFloorPbr.envMapIntensity}
          />
        ) : (
          <meshStandardMaterial
            key="finished-floor"
            map={customMap ?? pbr.map}
            bumpMap={customMap ? null : pbr.bumpMap}
            bumpScale={customMap ? 0 : pbr.bumpScale}
            roughnessMap={customMap ? null : pbr.roughnessMap}
            roughness={customMap ? 0.52 : pbr.roughness}
            metalness={pbr.metalness}
            envMapIntensity={pbr.envMapIntensity}
          />
        )}
      </mesh>
      {/* Stage-1 blueprint floor scan highlight overlay (zero geometry rebuilds; hidden at rest) */}
      <mesh ref={scanOverlayRef} visible={false} geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]} raycast={() => null}>
        <meshBasicMaterial ref={scanOverlayMatRef} color="#0066FF" transparent opacity={0} depthWrite={false} />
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
      {(focus || selected || (floorBrushInteractive && brushHover)) && (
        <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} raycast={() => null}>
          <meshBasicMaterial
            color={floorBrushInteractive && brushHover ? "#0066FF" : "#2563EB"}
            transparent
            opacity={floorBrushInteractive && brushHover ? 0.28 : selected ? 0.16 : 0.22}
            depthWrite={false}
          />
        </mesh>
      )}
      {label && (
        <SceneLabel layer={labels} position={[c.x, 0.03, c.z]} title={`${focus || selected ? "● " : ""}${room.name[lang]} · ${fmtArea(room.area, units)}`} buildAnimRef={buildAnimRef} />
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

function wallOwnerInfo(
  w: WallWithOpenings,
  fp: Floorplan,
  lang: Lang,
): { roomId?: string; roomKind?: Room["kind"]; inwardLocalZ: 1 | -1; label: string } {
  const probeA = { x: w.mid.x - w.n.x * 0.22, z: w.mid.z - w.n.z * 0.22 };
  const probeB = { x: w.mid.x + w.n.x * 0.22, z: w.mid.z + w.n.z * 0.22 };
  const room = fp.rooms.find((r) => pointInPolygon(probeA, r.polygon)) ?? fp.rooms.find((r) => pointInPolygon(probeB, r.polygon));
  // Local +Z of <group rotation={[0, -w.ang, 0]}> points in world (-sin(ang), 0, cos(ang))
  const lzX = -Math.sin(w.ang);
  const lzZ = Math.cos(w.ang);
  const probePlusZ = { x: w.mid.x + lzX * 0.22, z: w.mid.z + lzZ * 0.22 };
  const inwardLocalZ: 1 | -1 = room && pointInPolygon(probePlusZ, room.polygon) ? 1 : -1;
  const dir: "N" | "S" | "E" | "W" =
    Math.abs(w.n.z) >= Math.abs(w.n.x) ? (w.n.z < 0 ? "N" : "S") : w.n.x >= 0 ? "E" : "W";
  const dirText = DIR_LABELS[dir][lang];
  return {
    roomId: room?.id,
    roomKind: room?.kind,
    inwardLocalZ,
    label: room ? `${room.name[lang]} · ${dirText}` : dirText,
  };
}

function matchRoomWallEdgeIndex(w: WallWithOpenings, room: Room): number {
  const poly = room.polygon;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((w.mid.x - a.x) * dx + (w.mid.z - a.z) * dz) / lenSq));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(w.mid.x - px, w.mid.z - pz);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

type WallSurfaceFaceSpec = {
  localZ: 1 | -1;
  roomId: string;
  wallIndex: number;
  materialId?: string;
};

/** Stage 2 + Stage 9 + Villa B-1 + Item #168: 墙体真实门窗开洞 + 单面材质刷 PBR + 挑空观景廊自动敞开 */
function Walls({
  fp,
  lang,
  market,
  shelterRoomId,
  top,
  cutaway,
  center,
  panorama,
  xray,
  rawXray,
  bareShell,
  allowCurtains = true,
  wallH,
  finishes,
  designId,
  customWalls,
  surfaceWalls,
  brushMode,
  activeBrushTarget,
  onBrushWall,
  onEyedropWall,
  glassReflectivity,
  selectedWallIdx,
  onSelectWall,
  cutouts,
  kidsRoomVisual,
  buildAnimRef,
}: {
  fp: Floorplan;
  lang: Lang;
  market?: string;
  shelterRoomId?: string;
  top: boolean;
  cutaway: boolean;
  center: Pt;
  panorama: boolean;
  xray?: boolean;
  rawXray?: boolean;
  bareShell?: boolean;
  allowCurtains?: boolean;
  wallH: number;
  finishes?: Finishes;
  designId?: string;
  customWalls?: Record<string, CustomSurfaceBinding>;
  surfaceWalls?: Record<string, string>;
  brushMode?: "brush" | "eyedropper" | null;
  activeBrushTarget?: SurfaceTargetKind;
  onBrushWall?: (roomId: string, wallIndex: number) => void;
  onEyedropWall?: (roomId: string, wallIndex: number) => void;
  glassReflectivity: number;
  selectedWallIdx: number | null;
  onSelectWall?: (sel: Extract<CanvasSelection, { kind: "wall" }>) => void;
  cutouts?: CutoutOpening[];
  kidsRoomVisual?: { roomId: string; stage: KidsStage; palette: KidsRoomPalette } | null;
  buildAnimRef?: React.MutableRefObject<BuildAnimRuntime>;
}) {
  const effectiveH = cutaway ? Math.min(wallH, CUTAWAY_H) : wallH;
  const kidsRoomObj = useMemo(
    () => (kidsRoomVisual ? fp.rooms.find((r) => r.id === kidsRoomVisual.roomId) ?? null : null),
    [fp.rooms, kidsRoomVisual],
  );
  const walls = useMemo(() => {
    const raw = buildWallOpenings(fp, wallH, center, cutaway ? CUTAWAY_H : undefined);
    if (!cutouts?.length) return raw;
    return raw.filter((w) => !isOpenAtriumGalleryEdge(w.mid, w.n, fp, cutouts));
  }, [fp, wallH, center.x, center.z, cutaway, cutouts]);
  const editableWalls = useMemo(
    () => extractEditableWalls(fp, { shelterRoomId, market: market ?? fp.market }),
    [fp, shelterRoomId, market],
  );
  return (
    <group>
      {walls.map((w, i) => {
        const owner = wallOwnerInfo(w, fp, lang);
        const guard = checkWallDemolitionGuard(fp, { a: w.a, b: w.b }, { shelterRoomId, market: market ?? fp.market });
        const matchedEditable = editableWalls.find(
          (ew) => Math.hypot(ew.mid.x - w.mid.x, ew.mid.z - w.mid.z) < 0.25,
        );
        const wallBinding = (owner.roomId ? customWalls?.[owner.roomId] : undefined) ?? customWalls?.["*"];
        // Item #168: Resolve independent interior wall faces (+Z and -Z) mapped to canonical `roomId:wallIndex`
        const lzX = -Math.sin(w.ang);
        const lzZ = Math.cos(w.ang);
        const surfaceFaces: WallSurfaceFaceSpec[] = [];
        for (const side of [1, -1] as const) {
          const probe = { x: w.mid.x + side * lzX * 0.22, z: w.mid.z + side * lzZ * 0.22 };
          const room = fp.rooms.find((r) => pointInPolygon(probe, r.polygon));
          if (!room) continue;
          const edgeIdx = matchRoomWallEdgeIndex(w, room);
          const key = wallSurfaceKey(room.id, edgeIdx);
          surfaceFaces.push({
            localZ: side,
            roomId: room.id,
            wallIndex: edgeIdx,
            materialId: surfaceWalls?.[key],
          });
        }
        let kidsWallFace: { localZ: 1 | -1; color: string; wainscotColor: string } | undefined;
        if (kidsRoomVisual && kidsRoomObj) {
          const lzX = -Math.sin(w.ang);
          const lzZ = Math.cos(w.ang);
          const plusInKids = pointInPolygon({ x: w.mid.x + lzX * 0.22, z: w.mid.z + lzZ * 0.22 }, kidsRoomObj.polygon);
          const minusInKids = pointInPolygon({ x: w.mid.x - lzX * 0.22, z: w.mid.z - lzZ * 0.22 }, kidsRoomObj.polygon);
          if (plusInKids !== minusInKids) {
            kidsWallFace = {
              localZ: plusInKids ? 1 : -1,
              color: kidsRoomVisual.palette.wallColor,
              wainscotColor: kidsRoomVisual.palette.accentWallColor,
            };
          }
        }
        const showCurtains =
          allowCurtains &&
          !top &&
          (owner.roomKind === "living" ||
            owner.roomKind === "bedroom" ||
            owner.roomKind === "dining" ||
            owner.roomKind === "study");
        return (
          <Wall
            key={i}
            w={w}
            wallIndex={i}
            totalWalls={walls.length}
            buildAnimRef={buildAnimRef}
            top={top}
            isLoadBearing={guard.isLoadBearing}
            structuralKind={guard.kind}
            solid={top || panorama || cutaway}
            cutaway={cutaway}
            xray={!!xray}
            rawXray={!!rawXray}
            bareShell={!!bareShell}
            effectiveH={effectiveH}
            finishes={finishes}
            designId={designId}
            customWall={wallBinding}
            surfaceFaces={surfaceFaces}
            brushMode={brushMode}
            activeBrushTarget={activeBrushTarget}
            onBrushWall={onBrushWall}
            onEyedropWall={onEyedropWall}
            kidsWallFace={kidsWallFace}
            glassReflectivity={glassReflectivity}
            selected={selectedWallIdx === i}
            showCurtains={showCurtains}
            inwardLocalZ={owner.inwardLocalZ}
            onSelect={
              onSelectWall
                ? () =>
                    onSelectWall({
                      kind: "wall",
                      wallIdx: i,
                      wallId: matchedEditable?.id,
                      roomId: owner.roomId,
                      roomIds: matchedEditable?.roomIds ?? guard.classification.adjacentRoomIds,
                      label: matchedEditable ? matchedEditable.label[lang] : owner.label,
                      lenM: w.len,
                      isLoadBearing: guard.isLoadBearing,
                      structuralKind: guard.kind,
                      canMerge: Boolean(matchedEditable?.canMerge && !guard.isLoadBearing),
                      reason: guard.reason[lang],
                      legalWarning: guard.legalWarning?.[lang],
                    })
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
  wallIndex = 0,
  totalWalls = 1,
  buildAnimRef,
  top = false,
  isLoadBearing = false,
  structuralKind = "partition",
  solid,
  cutaway,
  xray,
  rawXray,
  bareShell,
  effectiveH,
  finishes,
  designId,
  customWall,
  surfaceFaces,
  brushMode,
  activeBrushTarget,
  onBrushWall,
  onEyedropWall,
  kidsWallFace,
  glassReflectivity,
  selected,
  showCurtains,
  inwardLocalZ = 1,
  onSelect,
}: {
  w: WallWithOpenings;
  wallIndex?: number;
  totalWalls?: number;
  buildAnimRef?: React.MutableRefObject<BuildAnimRuntime>;
  top?: boolean;
  isLoadBearing?: boolean;
  structuralKind?: StructuralWallKind;
  solid: boolean;
  cutaway: boolean;
  xray: boolean;
  rawXray: boolean;
  bareShell?: boolean;
  effectiveH: number;
  finishes?: Finishes;
  designId?: string;
  customWall?: CustomSurfaceBinding;
  surfaceFaces?: WallSurfaceFaceSpec[];
  brushMode?: "brush" | "eyedropper" | null;
  activeBrushTarget?: SurfaceTargetKind;
  onBrushWall?: (roomId: string, wallIndex: number) => void;
  onEyedropWall?: (roomId: string, wallIndex: number) => void;
  kidsWallFace?: { localZ: 1 | -1; color: string; wainscotColor: string };
  glassReflectivity: number;
  selected?: boolean;
  showCurtains?: boolean;
  inwardLocalZ?: 1 | -1;
  onSelect?: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const wallT = isLoadBearing ? 0.22 : WALL_T;
  const [hoveredFaceZ, setHoveredFaceZ] = useState<1 | -1 | null>(null);
  const wallBrushInteractive =
    !rawXray &&
    !xray &&
    !bareShell &&
    (brushMode === "eyedropper" || (brushMode === "brush" && activeBrushTarget === "wall"));
  const color = finishes?.wallColor ?? "#f6f3ee";
  const pattern = finishes?.wallpaper ?? "plain";
  const pbr = useMemo(() => pbrPlasterWall(color, pattern, w.len, gl), [color, pattern, w.len, gl]);
  const bareWallPbr = useMemo(() => (bareShell && !rawXray ? pbrBareConcreteWall(w.len, gl) : null), [bareShell, rawXray, w.len, gl]);
  const facePbrMap = useMemo(() => {
    const out = new Map<1 | -1, ReturnType<typeof pbrSurfaceMaterial>>();
    for (const face of surfaceFaces ?? []) {
      if (!face.materialId) continue;
      const spec = findSurfaceMaterial(face.materialId);
      if (spec) out.set(face.localZ, pbrSurfaceMaterial(spec, Math.max(0.6, w.len), Math.max(0.6, effectiveH), gl));
    }
    return out;
  }, [surfaceFaces, w.len, effectiveH, gl]);
  const customMap = useCustomSurfaceTexture(designId, customWall, Math.max(0.5, w.len), Math.max(0.5, effectiveH));
  const groupRef = useRef<THREE.Group>(null);
  const ridgeRef = useRef<THREE.Group>(null);
  const ridgeCoreMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ridgeHaloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const openingsRef = useRef<THREE.Group>(null);
  const opacityRef = useRef(1);

  useLayoutEffect(() => {
    if (!groupRef.current) return;
    if (rawXray) {
      opacityRef.current = 0.28;
      groupRef.current.traverse((obj) => {
        if (obj.userData.buildGlow || obj.userData.rawEdge) return;
        const m = obj as THREE.Mesh;
        if (!m.isMesh || !m.material) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.opacity = obj.userData.glass ? 0.08 : 0.28;
        mat.transparent = true;
        mat.depthWrite = false;
        mat.needsUpdate = true;
        if (obj.userData.wallPanel) m.castShadow = false;
      });
      return;
    }
    if (xray) return;
    opacityRef.current = 1;
    groupRef.current.traverse((obj) => {
      if (obj.userData.buildGlow || obj.userData.rawEdge) return;
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (obj.userData.glass) {
        mat.opacity = 0.28;
      } else {
        mat.opacity = 1;
        if (mat.transparent) {
          mat.transparent = false;
          mat.needsUpdate = true;
        }
        mat.depthWrite = true;
      }
      if (obj.userData.wallPanel) m.castShadow = !top;
    });
    invalidate();
  }, [solid, top, xray, rawXray, bareShell, invalidate]);

  useFrame(({ camera, invalidate }) => {
    const grp = groupRef.current;
    if (!grp) return;

    // 2D -> 3D Wall Extrusion Animation (scaleY 0.02 -> 1.0 anchored at y=0 + glowing blue top ridge)
    const rt = buildAnimRef?.current;
    const buildActive = Boolean(rt && rt.active);
    if (buildActive && rt) {
      const { scaleY, glowOpacity } = evaluateWallExtrude(rt.elapsedSec, wallIndex, totalWalls);
      grp.scale.y = scaleY;
      if (ridgeRef.current && ridgeCoreMatRef.current && ridgeHaloMatRef.current) {
        const showGlow = glowOpacity > 0.01;
        ridgeRef.current.visible = showGlow;
        if (showGlow) {
          // Counter-scale Y so the glowing crest keeps a crisp constant ~4cm ribbon thickness while rising
          ridgeRef.current.scale.y = 1 / Math.max(0.14, scaleY);
          ridgeCoreMatRef.current.opacity = glowOpacity;
          ridgeHaloMatRef.current.opacity = glowOpacity * 0.36;
        }
      }
      if (openingsRef.current) {
        const opRev = evaluateBuildAnim(rt.elapsedSec).openingReveal;
        openingsRef.current.visible = opRev > 0.03;
      }
    } else {
      if (grp.scale.y !== 1) grp.scale.y = 1;
      if (ridgeRef.current?.visible) ridgeRef.current.visible = false;
      if (openingsRef.current && !openingsRef.current.visible) openingsRef.current.visible = true;
    }

    const vx = camera.position.x - w.mid.x;
    const vz = camera.position.z - w.mid.z;
    const facing = (w.n.x * vx + w.n.z * vz) / (Math.hypot(vx, vz) || 1);
    const keepSolidDuringRise = buildActive && rt && rt.elapsedSec < 1.55;
    const target = rawXray ? 0.28 : xray ? 0.16 : (solid || keepSolidDuringRise) ? 1 : facing > 0.05 ? 0.06 : 1;
    const cur = opacityRef.current;
    const diff = target - cur;
    const next = (solid || keepSolidDuringRise) && !xray ? 1 : Math.abs(diff) < 0.005 ? target : cur + diff * 0.18;
    if (next === cur) return;
    opacityRef.current = next;
    grp.traverse((obj) => {
      if (obj.userData.buildGlow || obj.userData.rawEdge) return;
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
      if (obj.userData.wallPanel) m.castShadow = !top && next > 0.6;
    });
    if (next !== target) invalidate();
  });

  return (
    <group ref={groupRef} userData={{ wallGroup: true }} position={[w.mid.x, 0, w.mid.z]} rotation={[0, -w.ang, 0]}>
      {w.panels.map((p, idx) => (
        <group key={`p-${idx}`}>
          <mesh
            position={[p.cx, p.y0 + p.h / 2, 0]}
            castShadow={!rawXray && !top}
            receiveShadow={!rawXray && !top}
            userData={{ wallPanel: true }}
            onClick={(e) => {
              if (!onSelect || rawXray || opacityRef.current < 0.5) return;
              e.stopPropagation();
              onSelect();
            }}
          >
            <boxGeometry args={[p.w + (w.openings.length ? 0.01 : wallT), p.h, wallT]} />
            {rawXray ? (
              <meshStandardMaterial
                key="raw-concrete-wall"
                color={isLoadBearing ? "#94A3B8" : "#CBD5E1"}
                roughness={0.92}
                metalness={0.04}
                transparent
                opacity={0.28}
                depthWrite={false}
              />
            ) : bareWallPbr ? (
              <meshStandardMaterial
                key="bare-plaster-wall"
                color={isLoadBearing ? "#B0B7C3" : "#ECE8E1"}
                map={bareWallPbr.map}
                bumpMap={bareWallPbr.bumpMap}
                bumpScale={bareWallPbr.bumpScale}
                roughnessMap={bareWallPbr.roughnessMap}
                roughness={bareWallPbr.roughness}
                metalness={bareWallPbr.metalness}
                envMapIntensity={bareWallPbr.envMapIntensity}
                emissive={selected ? (isLoadBearing ? "#DC2626" : "#2563EB") : "#000000"}
                emissiveIntensity={selected ? 0.18 : 0}
              />
            ) : (
              <meshStandardMaterial
                key="finished-wall"
                color="#ffffff"
                map={customMap ?? pbr.map}
                bumpMap={customMap ? null : pbr.bumpMap}
                bumpScale={customMap ? 0 : pbr.bumpScale}
                roughnessMap={customMap ? null : pbr.roughnessMap}
                roughness={customMap ? 0.78 : pbr.roughness}
                envMapIntensity={pbr.envMapIntensity}
                emissive={selected ? (isLoadBearing ? "#DC2626" : "#2563EB") : "#000000"}
                emissiveIntensity={selected ? 0.18 : 0}
              />
            )}
          </mesh>
          {rawXray && (
            <group position={[p.cx, p.y0 + p.h / 2, 0]}>
              <RawWallPanelEdges w={p.w + (w.openings.length ? 0.01 : wallT)} h={p.h} d={wallT} />
            </group>
          )}
          {/* Item #168: Per-face single-wall PBR finish (`roomId:wallIndex`) + translucent brush/eyedropper hover highlight */}
          {!xray && !rawXray && !bareShell && (surfaceFaces ?? []).map((face) => {
            const facePbr = facePbrMap.get(face.localZ);
            const isFaceHovered = wallBrushInteractive && hoveredFaceZ === face.localZ;
            if (!facePbr && !wallBrushInteractive) return null;
            return (
              <group key={`sf-${face.localZ}`}>
                {facePbr && (
                  <mesh
                    position={[p.cx, p.y0 + p.h / 2, face.localZ * (wallT / 2 + 0.0045)]}
                    receiveShadow
                    raycast={wallBrushInteractive ? undefined : () => null}
                    onPointerOver={
                      wallBrushInteractive
                        ? (e) => {
                            if (opacityRef.current < 0.4) return;
                            e.stopPropagation();
                            setHoveredFaceZ(face.localZ);
                            invalidate();
                          }
                        : undefined
                    }
                    onPointerOut={
                      wallBrushInteractive
                        ? () => {
                            setHoveredFaceZ((cur) => (cur === face.localZ ? null : cur));
                            invalidate();
                          }
                        : undefined
                    }
                    onClick={
                      wallBrushInteractive
                        ? (e) => {
                            if (opacityRef.current < 0.4) return;
                            e.stopPropagation();
                            if (brushMode === "eyedropper") onEyedropWall?.(face.roomId, face.wallIndex);
                            else onBrushWall?.(face.roomId, face.wallIndex);
                          }
                        : undefined
                    }
                  >
                    <boxGeometry args={[Math.max(0.02, p.w + (w.openings.length ? 0.004 : wallT - 0.01)), p.h, 0.007]} />
                    <meshStandardMaterial
                      color="#ffffff"
                      map={facePbr.map}
                      bumpMap={facePbr.bumpMap}
                      bumpScale={facePbr.bumpScale}
                      roughnessMap={facePbr.roughnessMap}
                      roughness={facePbr.roughness}
                      metalness={facePbr.metalness}
                      envMapIntensity={facePbr.envMapIntensity}
                    />
                  </mesh>
                )}
                {wallBrushInteractive && (
                  <mesh
                    position={[p.cx, p.y0 + p.h / 2, face.localZ * (wallT / 2 + 0.011)]}
                    userData={{ rawEdge: true }}
                    onPointerOver={(e) => {
                      if (opacityRef.current < 0.4) return;
                      e.stopPropagation();
                      setHoveredFaceZ(face.localZ);
                      invalidate();
                    }}
                    onPointerOut={() => {
                      setHoveredFaceZ((cur) => (cur === face.localZ ? null : cur));
                      invalidate();
                    }}
                    onClick={(e) => {
                      if (opacityRef.current < 0.4) return;
                      e.stopPropagation();
                      if (brushMode === "eyedropper") onEyedropWall?.(face.roomId, face.wallIndex);
                      else onBrushWall?.(face.roomId, face.wallIndex);
                    }}
                  >
                    <boxGeometry args={[Math.max(0.02, p.w), p.h, 0.003]} />
                    <meshBasicMaterial
                      color="#0066FF"
                      transparent
                      opacity={isFaceHovered ? 0.28 : 0.001}
                      depthWrite={false}
                    />
                  </mesh>
                )}
              </group>
            );
          })}
          {/* Growable Kids Room interior wall finish (harmonized low-saturation paint + subtle dado band on kids-room side only) */}
          {kidsWallFace && !xray && !bareShell && (
            <>
              <mesh
                position={[p.cx, p.y0 + p.h / 2, kidsWallFace.localZ * (wallT / 2 + 0.004)]}
                receiveShadow
                raycast={() => null}
              >
                <boxGeometry args={[Math.max(0.02, p.w - 0.01), p.h, 0.006]} />
                <meshStandardMaterial color={kidsWallFace.color} roughness={0.88} />
              </mesh>
              {p.y0 < 1.0 && p.h > 0.35 && (
                <mesh
                  position={[
                    p.cx,
                    p.y0 + Math.min(1.05, p.y0 + p.h) / 2,
                    kidsWallFace.localZ * (wallT / 2 + 0.0085),
                  ]}
                  receiveShadow
                  raycast={() => null}
                >
                  <boxGeometry args={[Math.max(0.02, p.w - 0.015), Math.max(0.04, Math.min(1.05, p.y0 + p.h) - p.y0), 0.004]} />
                  <meshStandardMaterial color={kidsWallFace.wainscotColor} roughness={0.86} />
                </mesh>
              )}
            </>
          )}
          {/* Item #197: Sales-office 2D top-down architectural section cap:
              - Load-bearing / exterior / shelter / counterweight: solid thick charcoal-black (#0F172A, ~0.24m)
              - Non-load-bearing partition: crisp hollow double-line (white core + twin dark outline rails, ~0.125m) */}
          {top && !rawXray && p.y0 + p.h >= effectiveH - 0.02 && (
            isLoadBearing ? (
              <group userData={{ rawEdge: true }}>
                <mesh position={[p.cx, effectiveH + 0.02, 0]} raycast={() => null}>
                  <boxGeometry args={[p.w + (w.openings.length ? 0.016 : wallT + 0.02), 0.026, wallT + 0.02]} />
                  <meshBasicMaterial color={selected ? "#DC2626" : "#0F172A"} toneMapped={false} />
                </mesh>
                {(structuralKind === "shelter" || structuralKind === "counterweight") && (
                  <>
                    <mesh position={[p.cx, effectiveH + 0.036, (wallT + 0.02) / 2 - 0.012]} raycast={() => null}>
                      <boxGeometry args={[p.w + (w.openings.length ? 0.016 : wallT + 0.02), 0.012, 0.024]} />
                      <meshBasicMaterial color="#DC2626" toneMapped={false} />
                    </mesh>
                    <mesh position={[p.cx, effectiveH + 0.036, -((wallT + 0.02) / 2 - 0.012)]} raycast={() => null}>
                      <boxGeometry args={[p.w + (w.openings.length ? 0.016 : wallT + 0.02), 0.012, 0.024]} />
                      <meshBasicMaterial color="#DC2626" toneMapped={false} />
                    </mesh>
                  </>
                )}
              </group>
            ) : (
              <group userData={{ rawEdge: true }}>
                {/* White hollow core */}
                <mesh position={[p.cx, effectiveH + 0.022, 0]} raycast={() => null}>
                  <boxGeometry args={[p.w + (w.openings.length ? 0.012 : wallT), 0.022, 0.074]} />
                  <meshBasicMaterial color={selected ? "#DBEAFE" : "#FFFFFF"} toneMapped={false} />
                </mesh>
                {/* Twin crisp dark outline rails */}
                <mesh position={[p.cx, effectiveH + 0.026, 0.05]} raycast={() => null}>
                  <boxGeometry args={[p.w + (w.openings.length ? 0.012 : wallT + 0.008), 0.026, 0.026]} />
                  <meshBasicMaterial color={selected ? "#2563EB" : "#334155"} toneMapped={false} />
                </mesh>
                <mesh position={[p.cx, effectiveH + 0.026, -0.05]} raycast={() => null}>
                  <boxGeometry args={[p.w + (w.openings.length ? 0.012 : wallT + 0.008), 0.026, 0.026]} />
                  <meshBasicMaterial color={selected ? "#2563EB" : "#334155"} toneMapped={false} />
                </mesh>
              </group>
            )
          )}
          {/* Low-wall cutaway architectural top section cap */}
          {cutaway && p.y0 + p.h >= effectiveH - 0.02 && (
            <mesh position={[p.cx, effectiveH + 0.008, 0]}>
              <boxGeometry args={[p.w + (w.openings.length ? 0.012 : wallT), 0.016, wallT + 0.008]} />
              <meshStandardMaterial color={isLoadBearing ? "#334155" : CUT_CAP_COLOR} roughness={0.85} />
            </mesh>
          )}
        </group>
      ))}
      {!bareShell && w.skirting.map((sk, idx) => (
        <mesh key={`sk-${idx}`} position={[sk.cx, 0.045, 0]}>
          <boxGeometry args={[sk.w + (w.openings.length ? 0.01 : wallT), 0.09, wallT + 0.018]} />
          <meshStandardMaterial color="#e3ddd3" roughness={0.55} />
        </mesh>
      ))}
      {/* Glowing Zhihu-blue top ridge crest during 2D -> 3D wall extrusion (hidden at rest) */}
      <group ref={ridgeRef} visible={false} position={[0, effectiveH + 0.008, 0]} userData={{ buildGlow: true }}>
        <mesh userData={{ buildGlow: true }} raycast={() => null}>
          <boxGeometry args={[w.len + wallT + 0.015, 0.042, wallT + 0.036]} />
          <meshBasicMaterial ref={ridgeCoreMatRef} color="#0066FF" transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.018, 0]} userData={{ buildGlow: true }} raycast={() => null}>
          <boxGeometry args={[w.len + wallT + 0.05, 0.075, wallT + 0.085]} />
          <meshBasicMaterial ref={ridgeHaloMatRef} color="#60A5FA" transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
      {/* Parametric door casings & window frames / sills / mullions / physical reflective glass */}
      <group ref={openingsRef}>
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
                <boxGeometry args={[FRAME_T, visH, wallT + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.52} />
              </mesh>
              <mesh position={[cx + ow / 2 - FRAME_T / 2, visH / 2, 0]} castShadow>
                <boxGeometry args={[FRAME_T, visH, wallT + 0.022]} />
                <meshStandardMaterial color={DOOR_FRAME_COLOR} roughness={0.52} />
              </mesh>
              {hasHeader && (
                <mesh position={[cx, op.top - FRAME_T / 2, 0]} castShadow>
                  <boxGeometry args={[ow, FRAME_T, wallT + 0.022]} />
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
              <boxGeometry args={[ow + 0.06, 0.032, wallT + 0.055]} />
              <meshStandardMaterial color={WIN_SILL_COLOR} roughness={0.42} envMapIntensity={0.8} />
            </mesh>
            <mesh position={[cx - ow / 2 + FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, wallT * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
            </mesh>
            <mesh position={[cx + ow / 2 - FRAME_T / 2, cy, 0]}>
              <boxGeometry args={[FRAME_T, visH, wallT * 0.72]} />
              <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
            </mesh>
            {ow >= 1.1 && (
              <mesh position={[cx, cy, 0]}>
                <boxGeometry args={[FRAME_T * 0.7, visH, wallT * 0.55]} />
                <meshStandardMaterial color={WIN_FRAME_COLOR} metalness={0.45} roughness={0.34} />
              </mesh>
            )}
            {hasTopBar && (
              <mesh position={[cx, op.top - FRAME_T / 2, 0]}>
                <boxGeometry args={[ow, FRAME_T, wallT * 0.72]} />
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
            {/* Soft architectural linen + sheer side drapes flanking exterior living/bedroom windows */}
            {showCurtains && ow >= 0.85 && !xray && (() => {
              const rodTopY = Math.min(effectiveH - 0.04, op.top + 0.14);
              const drapeBotY = 0.05;
              const drapeH = rodTopY - drapeBotY;
              if (drapeH < 0.6) return null;
              const drapeW = Math.min(0.42, ow * 0.23);
              const zIn = inwardLocalZ * (wallT / 2 + 0.075);
              const rodW = Math.min(w.len - 0.12, ow + drapeW * 1.45);
              const leftX = cx - ow / 2 + drapeW * 0.18;
              const rightX = cx + ow / 2 - drapeW * 0.18;
              return (
                <group>
                  {hasTopBar && (
                    <group>
                      <mesh position={[cx, rodTopY, zIn]} rotation={[0, 0, Math.PI / 2]}>
                        <cylinderGeometry args={[0.012, 0.012, rodW, 10]} />
                        <meshStandardMaterial color="#33302d" metalness={0.68} roughness={0.32} />
                      </mesh>
                      {[-rodW / 2, rodW / 2].map((fx, i) => (
                        <mesh key={i} position={[cx + fx, rodTopY, zIn]}>
                          <sphereGeometry args={[0.022, 12, 10]} />
                          <meshStandardMaterial color="#33302d" metalness={0.72} roughness={0.3} />
                        </mesh>
                      ))}
                    </group>
                  )}
                  {[leftX, rightX].map((dx, sideIdx) => (
                    <group key={sideIdx} position={[dx, drapeBotY + drapeH / 2, zIn]}>
                      {/* Pleated warm-linen main side drape (4 sculpted vertical folds) */}
                      {[-0.105, -0.035, 0.035, 0.105].map((fx, fi) => (
                        <mesh key={fi} position={[fx, 0, (fi % 2) * inwardLocalZ * 0.015]} castShadow receiveShadow>
                          <cylinderGeometry args={[0.044, 0.05, drapeH, 8]} />
                          <meshStandardMaterial color={fi % 2 === 0 ? "#d2c7b4" : "#c4b7a2"} roughness={0.9} />
                        </mesh>
                      ))}
                      {/* Delicate sheer inner veil edge */}
                      <mesh position={[(sideIdx === 0 ? 1 : -1) * (drapeW * 0.48), 0, -inwardLocalZ * 0.02]} userData={{ glass: true }}>
                        <boxGeometry args={[drapeW * 0.52, drapeH - 0.02, 0.008]} />
                        <meshStandardMaterial color="#faf8f3" roughness={0.95} transparent opacity={0.36} depthWrite={false} />
                      </mesh>
                    </group>
                  ))}
                </group>
              );
            })()}
          </group>
        );
      })}
      </group>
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
  hideLabel,
  still,
  labels,
  onMove,
  onMoveBlocked,
  resolveDrag,
  onSelect,
  onPick,
  setDragging,
  onDragLive,
  units,
  levelOffsetY = 0,
  arrival,
  settleSeq = 0,
  kidsPalette,
}: {
  p: Placement;
  item: CatalogItem;
  lang: Lang;
  currency: { code: string; perCny: number };
  highlight: boolean;
  selected?: boolean;
  hideLabel?: boolean;
  still?: boolean;
  labels: HTMLDivElement;
  onMove?: (uid: string, x: number, z: number) => void;
  onMoveBlocked?: (reason: string) => void;
  resolveDrag?: (x: number, z: number) => MoveResolution;
  onSelect?: () => void;
  /** 家具卖场尺码模拟器：点选即打开尺码面板（与只读 / 演示模式无关，始终可用） */
  onPick?: () => void;
  setDragging: (v: boolean) => void;
  onDragLive?: (pos: { uid: string; x: number; z: number } | null) => void;
  units: Units;
  levelOffsetY?: number;
  arrival?: PlacementArrivalSpec;
  settleSeq?: number;
  kidsPalette?: KidsRoomPalette;
}) {
  const gl = useThree((s) => s.gl);
  const ref = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const shadowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const [hover, setHover] = useState(false);
  const [drag, setDrag] = useState(false);
  const dragPos = useRef<{
    dx: number;
    dz: number;
    x: number;
    z: number;
    startClientX: number;
    startClientY: number;
    blocked: boolean;
    blockReason?: string;
  } | null>(null);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -levelOffsetY), [levelOffsetY]);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const shadowTex = useMemo(() => contactShadowTexture(gl), [gl]);
  const invalidate = useThree((s) => s.invalidate);

  const reduced = prefersReducedMotion();
  const isImmediateArrival = Boolean(still || reduced || !arrival || arrival.immediate);
  const arrivalSettledRef = useRef<boolean>(isImmediateArrival);

  useEffect(() => {
    if (isImmediateArrival) {
      arrivalSettledRef.current = true;
      if (bodyRef.current) {
        bodyRef.current.visible = true;
        bodyRef.current.position.y = 0;
        bodyRef.current.scale.set(1, 1, 1);
      }
      if (shadowMatRef.current) shadowMatRef.current.opacity = 0.44;
      if (haloRef.current) haloRef.current.visible = false;
      invalidate();
      return;
    }
    arrivalSettledRef.current = false;
    invalidate();
  }, [arrival, isImmediateArrival, settleSeq, invalidate]);

  const local = Math.round(item.priceCny * currency.perCny).toLocaleString();
  // 家具卖场尺码模拟器：用户改过尺码的家具按 customSize 实时缩放（缺省 = 目录原尺，sx/sy/sz 全为 1）
  const size = getEffectivePlacementSize(p, item);

  useFrame(({ invalidate: inv }) => {
    const g = ref.current;
    if (!g) return;

    let needsFrame = false;

    // 1. Apple Keynote-grade staggered one-by-one landing (Y +0.26m -> 0 easeOutCubic, scale 0.88 -> 1.0, Zhihu-blue ground halo)
    if (!arrivalSettledRef.current && arrival && !isImmediateArrival) {
      const body = bodyRef.current;
      const now = performance.now();
      const dur = Math.max(120, arrival.durationMs);
      const elapsed = now - arrival.startAtMs;
      if (elapsed < 0) {
        if (body) body.visible = false;
        if (shadowMatRef.current) shadowMatRef.current.opacity = 0;
        if (haloRef.current) haloRef.current.visible = false;
        needsFrame = true;
      } else {
        const t = Math.min(1, elapsed / dur);
        const e = 1 - Math.pow(1 - t, 3);
        if (body) {
          body.visible = true;
          body.position.y = t >= 1 ? 0 : (1 - e) * 0.26;
          const sc = t >= 1 ? 1 : 0.88 + 0.12 * e;
          body.scale.set(sc, sc, sc);
        }
        if (shadowMatRef.current) {
          shadowMatRef.current.opacity = 0.44 * e;
        }

        const ringStart = dur * 0.56;
        const ringDur = 460;
        const ringT = (elapsed - ringStart) / ringDur;
        if (haloRef.current && haloMatRef.current) {
          if (ringT >= 0 && ringT < 1) {
            const re = 1 - Math.pow(1 - ringT, 3);
            const rScale = 0.82 + 0.44 * re;
            const opacity = Math.sin(ringT * Math.PI) * 0.52;
            haloRef.current.visible = true;
            haloRef.current.scale.set(
              Math.max(0.55, size.w * 1.1) * rScale,
              Math.max(0.55, size.d * 1.1) * rScale,
              1,
            );
            haloMatRef.current.opacity = opacity;
          } else {
            haloRef.current.visible = false;
          }
        }

        if (t >= 1 && ringT >= 1) {
          arrivalSettledRef.current = true;
          if (body) {
            body.visible = true;
            body.position.y = 0;
            body.scale.set(1, 1, 1);
          }
          if (shadowMatRef.current) shadowMatRef.current.opacity = 0.44;
          if (haloRef.current) haloRef.current.visible = false;
        } else {
          needsFrame = true;
        }
      }
    }

    // 2. Smooth X/Z position interpolation for drag-to-move & move_item
    const activeDrag = dragPos.current;
    const tx = activeDrag?.x ?? p.x;
    const tz = activeDrag?.z ?? p.z;
    const dx = tx - g.position.x;
    const dz = tz - g.position.z;
    if (Math.abs(dx) < 0.002 && Math.abs(dz) < 0.002) {
      g.position.x = tx;
      g.position.z = tz;
    } else {
      const k = activeDrag ? 0.55 : 0.22;
      g.position.x += dx * k;
      g.position.z += dz * k;
      needsFrame = true;
    }

    // 3. Live drag collision halo feedback (blue = valid/wall-clamped, red = blocked by door/furniture/wall)
    if (haloRef.current && haloMatRef.current && arrivalSettledRef.current) {
      if (activeDrag && Math.hypot(activeDrag.x - p.x, activeDrag.z - p.z) >= 0.03) {
        haloRef.current.visible = true;
        haloRef.current.scale.set(Math.max(0.55, size.w * 1.12), Math.max(0.55, size.d * 1.12), 1);
        haloMatRef.current.color.set(activeDrag.blocked ? "#EF4444" : "#2563EB");
        haloMatRef.current.opacity = activeDrag.blocked ? 0.68 : 0.45;
      } else if (!activeDrag && haloRef.current.visible) {
        haloRef.current.visible = false;
        haloMatRef.current.color.set("#2563EB");
        haloMatRef.current.opacity = 0;
      }
    }

    if (needsFrame || activeDrag) inv();
  });
  const pick = () => {
    onSelect?.();
    onPick?.();
  };
  return (
    <group
      ref={ref}
      position={[p.x, 0, p.z]}
      rotation={[0, (p.rot * Math.PI) / 180, 0]}
      onPointerOver={(e) => (e.stopPropagation(), !still && setHover(true))}
      onPointerOut={() => setHover(false)}
      onPointerDown={(e) => {
        if ((!onMove && !onSelect && !onPick) || still) return;
        if (typeof e.button === "number" && e.button !== 0) return;
        e.stopPropagation();
        if (!onMove) {
          pick();
          return;
        }
        try {
          (e.target as Element & { setPointerCapture: (id: number) => void }).setPointerCapture(e.pointerId);
        } catch {}
        if (!e.ray.intersectPlane(plane, hit)) return;
        dragPos.current = {
          dx: p.x - hit.x,
          dz: p.z - hit.z,
          x: p.x,
          z: p.z,
          startClientX: e.clientX,
          startClientY: e.clientY,
          blocked: false,
        };
        setDrag(true);
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (!dragPos.current) return;
        e.stopPropagation();
        if (e.ray.intersectPlane(plane, hit)) {
          const rawX = hit.x + dragPos.current.dx;
          const rawZ = hit.z + dragPos.current.dz;
          if (resolveDrag) {
            const res = resolveDrag(rawX, rawZ);
            if (res.ok) {
              dragPos.current.x = res.placement.x;
              dragPos.current.z = res.placement.z;
              dragPos.current.blocked = false;
              dragPos.current.blockReason = undefined;
            } else {
              dragPos.current.x = rawX;
              dragPos.current.z = rawZ;
              dragPos.current.blocked = true;
              dragPos.current.blockReason = res.reason;
            }
          } else {
            dragPos.current.x = rawX;
            dragPos.current.z = rawZ;
          }
          onDragLive?.({ uid: p.uid, x: dragPos.current.x, z: dragPos.current.z });
          invalidate();
        }
      }}
      onPointerUp={(e) => {
        if (!dragPos.current || !onMove) return;
        e.stopPropagation();
        try {
          (e.target as Element & { releasePointerCapture: (id: number) => void }).releasePointerCapture(e.pointerId);
        } catch {}
        const { x, z, startClientX, startClientY, blocked, blockReason } = dragPos.current;
        dragPos.current = null;
        setDrag(false);
        setDragging(false);
        onDragLive?.(null);
        const nx = Math.round(x * 100) / 100;
        const nz = Math.round(z * 100) / 100;
        const pxMoved = Math.hypot(e.clientX - startClientX, e.clientY - startClientY);
        const worldMoved = Math.hypot(nx - p.x, nz - p.z);
        if (pxMoved < 6 && worldMoved < 0.06) {
          // Stage 9: clean click without dragging selects this furniture item for the floating context bar
          pick();
        } else if (blocked) {
          onMoveBlocked?.(blockReason ?? "That spot is blocked by a wall, a door or another piece.");
          invalidate();
        } else if (worldMoved >= 0.015) {
          onMove(p.uid, nx, nz);
        } else {
          pick();
        }
      }}
      onPointerCancel={() => {
        if (!dragPos.current) return;
        dragPos.current = null;
        setDrag(false);
        setDragging(false);
        onDragLive?.(null);
      }}
    >
      {/* Stage 9: Subtle contact grounding shadow decal under furniture (softly fades in on touchdown) */}
      {item.shape !== "rug" && (
        <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[size.w * 1.18, size.d * 1.18]} />
          <meshBasicMaterial ref={shadowMatRef} map={shadowTex} transparent opacity={isImmediateArrival ? 0.44 : 0} depthWrite={false} />
        </mesh>
      )}
      {/* Precision Zhihu-blue ground landing footprint halo (expands & fades smoothly ~460ms on touchdown) */}
      <mesh
        ref={haloRef}
        visible={false}
        position={[0, 0.009, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        raycast={() => null}
      >
        <ringGeometry args={[0.45, 0.53, 40]} />
        <meshBasicMaterial ref={haloMatRef} color="#2563EB" transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* Animated body wrapper (Y +0.26m -> 0 easeOutCubic, scale 0.88 -> 1.0) */}
      <group ref={bodyRef} visible={isImmediateArrival}>
        {/* 尺码模拟器：整件家具（含写实模型 / 程序化外形 / 软装点缀）按自定义尺码等比拉伸 */}
        <group scale={[size.sx, size.sy, size.sz]}>
          {item.model ? (
            <ModelErrorBoundary fallback={<Procedural item={item} kidsPalette={kidsPalette} />}>
              <Suspense fallback={<Procedural item={item} kidsPalette={kidsPalette} />}>
                <ModelFit id={item.model} w={item.w} d={item.d} h={item.h} />
              </Suspense>
            </ModelErrorBoundary>
          ) : (
            <Procedural item={item} kidsPalette={kidsPalette} />
          )}
          <FurnitureStylingAccents item={item} />
        </group>
      </group>
      {(hover || highlight || drag || selected) && (
        <>
          <mesh position={[0, 0.007, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[size.w + 0.12, size.d + 0.12]} />
            <meshBasicMaterial color={drag ? "#e07b2a" : "#2563EB"} transparent opacity={selected ? 0.28 : 0.2} depthWrite={false} />
          </mesh>
          {!hideLabel && (
            <SceneLabel layer={labels} position={[0, size.h + 0.3, 0]} title={item.name[lang]} details={`${item.priceCny > 0 ? `${currency.code} ${local} · ` : ""}${fmtDims([size.w, size.d, size.h], units)} · ${item.city}`} />
          )}
        </>
      )}
    </group>
  );
}

/** Per-item ErrorBoundary so a failed/timed-out GLB fetch falls back cleanly to procedural furniture without crashing the 3D Canvas. */
class ModelErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const configureGltfLoader: NonNullable<Parameters<typeof useGLTF>[3]> = (loader) => {
  loader.setCrossOrigin("anonymous");
};

/** 写实模型（支持内置 /models/<id>/model.glb 与用户自定义上传 /api/designs/.../assets/...）：按目录尺寸逐轴缩放，底部落地、居中 */
function ModelFit({ id, w, d, h }: { id: string; w: number; d: number; h: number }) {
  const rawUrl = id.startsWith("/") || id.startsWith("http") ? id : `/models/${id}/model.glb`;
  const url = resolvePublicAssetUrl(rawUrl);
  const { scene } = useGLTF(url, true, true, configureGltfLoader);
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

// ---- Magazine Showroom Styling Accents (works seamlessly on BOTH GLTF & Procedural furniture) ----

const FurnitureStylingAccents = memo(function FurnitureStylingAccents({ item }: { item: CatalogItem }) {
  const { w, d, h } = item;

  if (item.category === "tv_cabinet") {
    const tvW = Math.min(1.42, Math.max(1.05, w * 0.72));
    const tvH = tvW * 0.56;
    const tvZ = -d * 0.12;
    const standBaseY = h + 0.006;
    const screenCenterY = h + 0.075 + tvH / 2;
    return (
      <group name="showroom-tv-accent">
        {/* Tabletop OLED TV slim aluminum base & neck */}
        <mesh position={[0, standBaseY, tvZ]} castShadow>
          <boxGeometry args={[tvW * 0.34, 0.012, 0.16]} />
          <meshStandardMaterial color="#25282d" metalness={0.75} roughness={0.28} />
        </mesh>
        <mesh position={[0, h + 0.045, tvZ - 0.02]} castShadow>
          <boxGeometry args={[0.09, 0.08, 0.03]} />
          <meshStandardMaterial color="#25282d" metalness={0.75} roughness={0.28} />
        </mesh>
        {/* Ultra-thin matte-black anodized TV chassis */}
        <mesh position={[0, screenCenterY, tvZ - 0.025]} castShadow>
          <boxGeometry args={[tvW + 0.024, tvH + 0.024, 0.024]} />
          <meshStandardMaterial color="#181a1f" metalness={0.55} roughness={0.32} />
        </mesh>
        {/* Glossy OLED panel with calm architectural gallery screensaver sheen */}
        <mesh position={[0, screenCenterY, tvZ - 0.011]}>
          <planeGeometry args={[tvW - 0.01, tvH - 0.01]} />
          <meshPhysicalMaterial
            color="#151922"
            roughness={0.07}
            metalness={0.18}
            clearcoat={0.9}
            clearcoatRoughness={0.06}
            envMapIntensity={1.4}
            emissive="#263142"
            emissiveIntensity={0.22}
          />
        </mesh>
        {/* Minimalist ceramic bud vase & art books flanking console deck */}
        <mesh position={[w * 0.39, h + 0.085, 0.02]} castShadow>
          <cylinderGeometry args={[0.028, 0.044, 0.17, 16]} />
          <meshStandardMaterial color="#e5dfd3" roughness={0.55} />
        </mesh>
        <mesh position={[-w * 0.37, h + 0.016, 0.03]} castShadow>
          <boxGeometry args={[0.2, 0.024, 0.15]} />
          <meshStandardMaterial color="#3c464f" roughness={0.82} />
        </mesh>
        <mesh position={[-w * 0.36, h + 0.038, 0.02]} rotation={[0, 0.14, 0]} castShadow>
          <boxGeometry args={[0.17, 0.02, 0.13]} />
          <meshStandardMaterial color="#d8cbb8" roughness={0.85} />
        </mesh>
      </group>
    );
  }

  if (item.category === "coffee_table") {
    return (
      <group name="showroom-coffee-accent" position={[0, h, 0]}>
        {/* Round travertine decorative tray */}
        <mesh position={[0.14, 0.008, -0.05]} castShadow receiveShadow>
          <cylinderGeometry args={[0.14, 0.13, 0.016, 24]} />
          <meshStandardMaterial color="#e6dfd2" roughness={0.62} />
        </mesh>
        {/* Sculptural matte ceramic vase + tiny candle */}
        <mesh position={[0.12, 0.085, -0.06]} castShadow>
          <cylinderGeometry args={[0.026, 0.045, 0.14, 16]} />
          <meshStandardMaterial color="#c9b498" roughness={0.58} />
        </mesh>
        <mesh position={[0.2, 0.04, -0.01]} castShadow>
          <cylinderGeometry args={[0.028, 0.028, 0.055, 14]} />
          <meshStandardMaterial color="#f5efe3" emissive="#ffdba3" emissiveIntensity={0.28} roughness={0.5} />
        </mesh>
        {/* Stacked minimalist hardcover art books */}
        <mesh position={[-0.14, 0.014, 0.06]} rotation={[0, 0.16, 0]} castShadow>
          <boxGeometry args={[0.24, 0.026, 0.18]} />
          <meshStandardMaterial color="#e8e2d6" roughness={0.85} />
        </mesh>
        <mesh position={[-0.13, 0.036, 0.055]} rotation={[0, 0.05, 0]} castShadow>
          <boxGeometry args={[0.2, 0.02, 0.15]} />
          <meshStandardMaterial color="#7b5c47" roughness={0.82} />
        </mesh>
      </group>
    );
  }

  if (item.category === "dining_table") {
    const isRound = Math.abs(w - d) < 0.05;
    return (
      <group name="showroom-dining-accent" position={[0, h, 0]}>
        {/* Soft woven linen table runner (no Z-fighting via clean offset + polygonOffset) */}
        {!isRound && (
          <mesh position={[0, 0.004, 0]} receiveShadow>
            <boxGeometry args={[w * 0.78, 0.005, Math.min(0.32, d * 0.36)]} />
            <meshStandardMaterial color="#e9e2d5" roughness={0.94} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
        )}
        {/* Sculptural ceramic centerpiece bowl + botanical sprigs */}
        <mesh position={[0, 0.068, 0]} castShadow>
          <cylinderGeometry args={[0.055, 0.075, 0.13, 18]} />
          <meshStandardMaterial color="#e6e0d5" roughness={0.48} />
        </mesh>
        {[
          [-0.04, 0.19, 0.02, 0.055],
          [0.045, 0.18, -0.02, 0.05],
          [0.0, 0.22, 0.01, 0.048],
        ].map(([x, y, z, r], idx) => (
          <mesh key={idx} position={[x, y, z]} castShadow>
            <dodecahedronGeometry args={[r, 0]} />
            <meshStandardMaterial color={idx === 1 ? "#6e8762" : "#56704e"} roughness={0.86} />
          </mesh>
        ))}
      </group>
    );
  }

  if (item.category === "nightstand") {
    return (
      <group name="showroom-bedside-lamp" position={[0, h, -d * 0.08]}>
        {/* Minimalist ceramic base + warm glowing linen shade */}
        <mesh position={[0, 0.09, 0]} castShadow>
          <cylinderGeometry args={[0.048, 0.068, 0.18, 18]} />
          <meshStandardMaterial color="#dfd7c9" roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.24, 0]} castShadow>
          <cylinderGeometry args={[0.085, 0.115, 0.15, 22]} />
          <meshStandardMaterial
            color="#f7efe0"
            emissive="#ffd699"
            emissiveIntensity={0.82}
            roughness={0.9}
          />
        </mesh>
      </group>
    );
  }

  return null;
});

/** Framed minimalist wall art cleanly mounted behind smooth wall-backed sofas & bed headboards (skips slatted feature walls to prevent Z-fighting). */
const ShowroomWallArt = memo(function ShowroomWallArt({
  fp,
  placements,
  catalog,
  ceilingWall,
  wallH,
}: {
  fp: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  ceilingWall?: CeilingWallSettings;
  wallH: number;
}) {
  const frames = useMemo(() => {
    if (wallH < 1.9) return [];
    const wallOpenings = buildWallOpenings(fp, wallH);
    const out: {
      key: string;
      x: number;
      y: number;
      z: number;
      rotY: number;
      diptych: boolean;
      palette: [string, string, string];
    }[] = [];

    for (const p of placements) {
      const it = catalog.get(p.itemId);
      if (!it || (it.shape !== "sofa" && it.shape !== "bed") || it.infant) continue;
      const room = fp.rooms.find((r) => r.id === p.roomId);
      if (!room) continue;
      const rad = (p.rot * Math.PI) / 180;
      const fx = Math.sin(rad);
      const fz = Math.cos(rad);
      // Back center of the sofa/bed sits at (-fx, -fz) * (d/2 + 0.065)
      const backX = p.x - fx * (it.d / 2 + 0.065);
      const backZ = p.z - fz * (it.d / 2 + 0.065);

      // Verify a solid (non-window, non-door) wall sits directly behind this sofa/bed
      let hasSolidBacking = false;
      for (const w of wallOpenings) {
        const ux = Math.cos(w.ang);
        const uz = Math.sin(w.ang);
        const dx = backX - w.mid.x;
        const dz = backZ - w.mid.z;
        const along = dx * ux + dz * uz;
        const perp = Math.abs(-dx * uz + dz * ux);
        if (perp > 0.16 || Math.abs(along) > w.len / 2 - 0.35) continue;
        const s = along + w.len / 2;
        const hitsOpening = w.openings.some((op) => s >= op.s0 - 0.3 && s <= op.s1 + 0.3);
        if (!hitsOpening) {
          hasSolidBacking = true;
          break;
        }
      }
      if (!hasSolidBacking) continue;

      // Skip if any custom 3D feature wall (wood slats, stone panels, etc.) sits on this exact backing wall (ZERO Z-fighting!)
      const hasAnyFeatureOnSameWall = (ceilingWall?.featureWalls ?? []).some((fw) => {
        if (fw.roomId !== room.id) return false;
        const poly = room.polygon;
        const eA = poly[fw.wallIndex % poly.length];
        const eB = poly[(fw.wallIndex + 1) % poly.length];
        if (!eA || !eB) return false;
        const el = Math.hypot(eB.x - eA.x, eB.z - eA.z) || 1;
        const perpDist = Math.abs((backX - eA.x) * -(eB.z - eA.z) + (backZ - eA.z) * (eB.x - eA.x)) / el;
        return perpDist < 0.28;
      });
      if (hasAnyFeatureOnSameWall) continue;

      const artX = p.x - fx * (it.d / 2 - 0.01);
      const artZ = p.z - fz * (it.d / 2 - 0.01);
      const isLiving = room.kind === "living";
      out.push({
        key: `art-${p.uid}`,
        x: artX,
        y: Math.min(wallH - 0.55, Math.max(it.h + 0.52, 1.62)),
        z: artZ,
        rotY: rad,
        diptych: it.w >= 1.55,
        palette: isLiving ? ["#e8dfd2", "#c4845a", "#3d464a"] : ["#ebe6dc", "#97a58e", "#5b554e"],
      });
    }
    return out;
  }, [fp, placements, catalog, ceilingWall, wallH]);

  if (!frames.length) return null;

  return (
    <group name="showroom-wall-art">
      {frames.map((f) => {
        const panels = f.diptych ? [-0.34, 0.34] : [0];
        const pw = f.diptych ? 0.54 : 0.62;
        const ph = f.diptych ? 0.68 : 0.72;
        return (
          <group key={f.key} position={[f.x, f.y, f.z]} rotation={[0, f.rotY, 0]}>
            {panels.map((px, idx) => (
              <group key={idx} position={[px, 0, 0]}>
                {/* Slim oak gallery frame */}
                <mesh castShadow>
                  <boxGeometry args={[pw, ph, 0.026]} />
                  <meshStandardMaterial color="#8c6a48" roughness={0.58} />
                </mesh>
                {/* Warm gallery mat */}
                <mesh position={[0, 0, 0.014]}>
                  <planeGeometry args={[pw - 0.045, ph - 0.045]} />
                  <meshStandardMaterial color="#f6f2ea" roughness={0.92} />
                </mesh>
                {/* Minimalist abstract geometric canvas */}
                <mesh position={[0, 0, 0.016]}>
                  <planeGeometry args={[pw - 0.11, ph - 0.12]} />
                  <meshStandardMaterial color={f.palette[0]} roughness={0.88} />
                </mesh>
                <mesh position={[idx === 0 ? -0.05 : 0.05, -0.06, 0.018]}>
                  <circleGeometry args={[pw * 0.24, 24]} />
                  <meshStandardMaterial color={idx === 0 ? f.palette[1] : f.palette[2]} roughness={0.86} />
                </mesh>
                <mesh position={[idx === 0 ? 0.07 : -0.06, 0.09, 0.019]}>
                  <planeGeometry args={[pw * 0.28, ph * 0.18]} />
                  <meshStandardMaterial color={idx === 0 ? f.palette[2] : f.palette[1]} roughness={0.86} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}
    </group>
  );
});

/** Sleek designer overhead dining pendant rendered only in 720° eye-level panorama (never obstructs bird's-eye). */
const DiningPendantFixtures = memo(function DiningPendantFixtures({
  placements,
  catalog,
  wallH,
}: {
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  wallH: number;
}) {
  const tables = useMemo(
    () =>
      placements
        .map((p) => ({ p, it: catalog.get(p.itemId) }))
        .filter((x): x is { p: Placement; it: CatalogItem } => x.it?.category === "dining_table"),
    [placements, catalog],
  );
  if (!tables.length) return null;
  const fixtureY = Math.min(wallH - 0.55, 1.98);
  const cordH = Math.max(0.25, wallH - fixtureY);

  return (
    <group name="showroom-dining-pendants">
      {tables.map(({ p, it }) => (
        <group key={`pend-${p.uid}`} position={[p.x, 0, p.z]} rotation={[0, (p.rot * Math.PI) / 180, 0]}>
          {/* Ceiling canopy */}
          <mesh position={[0, wallH - 0.015, 0]}>
            <cylinderGeometry args={[0.09, 0.09, 0.03, 18]} />
            <meshStandardMaterial color="#2b2d30" metalness={0.65} roughness={0.35} />
          </mesh>
          {/* Slim suspension cable */}
          <mesh position={[0, fixtureY + cordH / 2, 0]}>
            <cylinderGeometry args={[0.005, 0.005, cordH, 8]} />
            <meshStandardMaterial color="#2b2d30" metalness={0.7} roughness={0.35} />
          </mesh>
          {/* Warm designer dome / linear shade */}
          {it.w > it.d + 0.15 ? (
            <group position={[0, fixtureY, 0]}>
              <mesh castShadow>
                <boxGeometry args={[Math.min(1.05, it.w * 0.72), 0.045, 0.065]} />
                <meshStandardMaterial color="#2f3136" metalness={0.7} roughness={0.3} />
              </mesh>
              <mesh position={[0, -0.026, 0]}>
                <boxGeometry args={[Math.min(0.98, it.w * 0.66), 0.01, 0.048]} />
                <meshStandardMaterial color="#fff7e6" emissive="#ffd99e" emissiveIntensity={1.65} />
              </mesh>
            </group>
          ) : (
            <mesh position={[0, fixtureY, 0]} castShadow>
              <sphereGeometry args={[0.21, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
              <meshStandardMaterial color="#d8c39e" emissive="#ffd99e" emissiveIntensity={0.65} roughness={0.4} side={THREE.DoubleSide} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
});

function Procedural({ item, kidsPalette }: { item: CatalogItem; kidsPalette?: KidsRoomPalette }) {
  const { w, d, h } = item;
  const color = kidsPalette
    ? item.shape === "rug"
      ? kidsPalette.rugColor
      : item.shape === "wardrobe"
        ? kidsPalette.wardrobeDoorColor
        : item.shape === "desk"
          ? kidsPalette.deskTopColor
          : item.category === "kids_lounge" || item.id === "KID-CHR-ERGO"
            ? kidsPalette.accentColor
            : isWoody(item.material)
              ? kidsPalette.woodColor
              : kidsPalette.accentColor
    : item.color;
  const legC = isWoody(item.material) ? (kidsPalette ? darker(kidsPalette.woodColor, 0.88) : "#9b7650") : "#2e2e30";

  // ---------- 成长型儿童房专属程序化 3D 模型（防摔护栏床 / 柔软爬行垫 / 绘本架 / 升降护眼桌 / 锚固高书柜 / 积木小桌 / 阅读单椅） ----------
  if (item.category === "kids_bed") {
    const isLowGuard = item.id === "KID-BED-LOW";
    const frameH = isLowGuard ? 0.16 : 0.26;
    const duvetColor = kidsPalette?.beddingDuvet ?? "#dce4d7";
    const throwColor = kidsPalette?.beddingThrow ?? "#8fa28a";
    const pillowColor = kidsPalette?.beddingPillow ?? "#c9b395";
    const woodTone = kidsPalette?.woodColor ?? color;
    const isSingle = w < 1.35;
    return (
      <group>
        {/* R15 rounded wooden bed base */}
        <RB size={[w, frameH, d]} pos={[0, frameH / 2, 0]} r={0.032}>
          <Wood color={woodTone} />
        </RB>
        {/* Breathable kids mattress */}
        <RB size={[w - 0.08, isLowGuard ? 0.14 : 0.2, d - 0.12]} pos={[0, frameH + (isLowGuard ? 0.07 : 0.095), 0.03]} r={0.06}>
          <meshStandardMaterial color="#faf8f3" roughness={0.95} />
        </RB>
        {/* Harmonized low-saturation bedding duvet + throw blanket */}
        <RB size={[w - 0.02, 0.075, d * 0.62]} pos={[0, frameH + (isLowGuard ? 0.16 : 0.215), d * 0.15]} r={0.036}>
          <Fabric color={duvetColor} />
        </RB>
        <RB size={[w + 0.01, 0.038, d * 0.22]} pos={[0, frameH + (isLowGuard ? 0.195 : 0.252), d * 0.34]} r={0.018}>
          <Fabric color={throwColor} coarse />
        </RB>
        {/* Rounded headboard */}
        <RB size={[w + 0.03, h, 0.08]} pos={[0, h / 2, -d / 2 + 0.04]} r={0.038}>
          <Wood color={darker(woodTone, 0.94)} />
        </RB>
        {/* Soft upholstered headboard cushion pad */}
        <RB size={[w - 0.1, Math.max(0.24, h - frameH - 0.18), 0.045]} pos={[0, frameH + 0.14 + Math.max(0.24, h - frameH - 0.18) / 2, -d / 2 + 0.095]} r={0.025}>
          <Fabric color={kidsPalette?.wardrobeDoorColor ?? "#f2ede5"} />
        </RB>
        {/* Preschool 0-6y rounded safety guard rails (left + foot + half right leaving easy climb-in gap) */}
        {isLowGuard && (
          <group>
            {/* Left full safety rail */}
            <RB size={[0.035, 0.045, d - 0.1]} pos={[-w / 2 + 0.02, 0.56, 0]} r={0.015}>
              <Wood color={woodTone} />
            </RB>
            {[-0.62, -0.36, -0.1, 0.16, 0.42, 0.66].map((rz, idx) => (
              <mesh key={`gl-${idx}`} position={[-w / 2 + 0.02, 0.36, rz]} castShadow>
                <cylinderGeometry args={[0.013, 0.013, 0.4, 10]} />
                <Wood color={woodTone} />
              </mesh>
            ))}
            {/* Right half-length safety rail (open entry near foot) */}
            <RB size={[0.035, 0.045, d * 0.56]} pos={[w / 2 - 0.02, 0.56, -d * 0.18]} r={0.015}>
              <Wood color={woodTone} />
            </RB>
            {[-0.62, -0.38, -0.14, 0.1].map((rz, idx) => (
              <mesh key={`gr-${idx}`} position={[w / 2 - 0.02, 0.36, rz]} castShadow>
                <cylinderGeometry args={[0.013, 0.013, 0.4, 10]} />
                <Wood color={woodTone} />
              </mesh>
            ))}
            {/* Footboard rail */}
            <RB size={[w, 0.045, 0.035]} pos={[0, 0.56, d / 2 - 0.02]} r={0.015}>
              <Wood color={woodTone} />
            </RB>
          </group>
        )}
        {/* Pillows */}
        {(isSingle ? [0] : [-1, 1]).map((sx) => (
          <group key={sx}>
            <RB size={[isSingle ? w * 0.56 : w * 0.38, 0.12, 0.32]} pos={[sx * w * 0.22, frameH + (isLowGuard ? 0.18 : 0.24), -d / 2 + 0.3]} r={0.055}>
              <meshStandardMaterial color="#ffffff" roughness={0.95} />
            </RB>
            <group position={[sx * w * 0.18, frameH + (isLowGuard ? 0.22 : 0.28), -d / 2 + 0.44]} rotation={[-0.32, sx * -0.08, 0]}>
              <RB size={[isSingle ? w * 0.36 : w * 0.24, 0.2, 0.09]} pos={[0, 0, 0]} r={0.042}>
                <Fabric color={pillowColor} />
              </RB>
            </group>
          </group>
        ))}
      </group>
    );
  }

  if (item.category === "kids_rug") {
    const baseC = kidsPalette?.rugColor ?? color;
    const borderC = kidsPalette?.rugBorder ?? darker(color, 0.88);
    const tileC = kidsPalette?.beddingDuvet ?? darker(baseC, 0.96);
    return (
      <group>
        <RB size={[w, 0.022, d]} pos={[0, 0.011, 0]} r={0.012}>
          <Fabric color={borderC} coarse />
        </RB>
        <RB size={[Math.max(0.2, w - 0.14), 0.008, Math.max(0.2, d - 0.14)]} pos={[0, 0.022, 0]} r={0.004}>
          <Fabric color={baseC} coarse />
        </RB>
        {/* Subtle low-saturation quilted play-mat grid tiles */}
        {[
          [-w * 0.2, -d * 0.2],
          [w * 0.2, d * 0.2],
        ].map(([tx, tz], idx) => (
          <mesh key={idx} position={[tx, 0.027, tz]} receiveShadow>
            <boxGeometry args={[w * 0.36, 0.003, d * 0.36]} />
            <Fabric color={tileC} />
          </mesh>
        ))}
      </group>
    );
  }

  if (item.category === "kids_desk") {
    const isGrow = item.id === "KID-DSK-GROW";
    const topC = kidsPalette?.deskTopColor ?? color;
    const woodC = kidsPalette?.woodColor ?? "#c7a77c";
    const glowC = kidsPalette?.lampGlow ?? "#fff4db";
    return (
      <group>
        {/* R15 rounded anti-glare matte desktop */}
        <RB size={[w, 0.036, d]} pos={[0, h - 0.018, 0]} r={0.014}>
          {isGrow ? <meshStandardMaterial color={topC} roughness={0.48} /> : <Wood color={topC} />}
        </RB>
        {/* Dual height-adjustable lift columns + stable sled feet */}
        {[-1, 1].map((sx) => (
          <group key={sx} position={[sx * (w * 0.41), 0, 0]}>
            <RB size={[0.055, h - 0.04, 0.075]} pos={[0, (h - 0.04) / 2 + 0.02, -0.02]} r={0.012}>
              <meshStandardMaterial color={isGrow ? "#e5e3de" : darker(woodC, 0.85)} roughness={0.42} metalness={isGrow ? 0.18 : 0.05} />
            </RB>
            <RB size={[0.06, 0.03, d * 0.86]} pos={[0, 0.015, 0]} r={0.01}>
              <meshStandardMaterial color={isGrow ? "#d8d6d0" : darker(woodC, 0.8)} roughness={0.45} />
            </RB>
          </group>
        ))}
        {/* Under-desk rounded book drawer */}
        <RB size={[w * 0.72, 0.09, d * 0.68]} pos={[0, h - 0.085, 0.03]} r={0.012}>
          <Wood color={woodC} />
        </RB>
        {isGrow ? (
          /* Built-in 4000K Ra>=95 RG0 eye-care study lamp + low bookstand hutch */
          <group>
            <RB size={[w * 0.84, 0.16, 0.14]} pos={[0, h + 0.08, -d / 2 + 0.08]} r={0.012}>
              <Wood color={woodC} />
            </RB>
            <group position={[-w * 0.34, h, -d / 2 + 0.12]}>
              <mesh position={[0, 0.22, 0]} castShadow>
                <cylinderGeometry args={[0.012, 0.015, 0.44, 12]} />
                <meshStandardMaterial color="#f0eee9" roughness={0.35} />
              </mesh>
              <RB size={[0.34, 0.022, 0.07]} pos={[0.14, 0.43, 0.09]} r={0.008}>
                <meshStandardMaterial color="#f5f3ee" roughness={0.32} />
              </RB>
              <mesh position={[0.14, 0.415, 0.09]}>
                <boxGeometry args={[0.3, 0.006, 0.048]} />
                <meshStandardMaterial color="#fff9eb" emissive={glowC} emissiveIntensity={1.55} />
              </mesh>
              <pointLight position={[0.14, 0.36, 0.12]} intensity={0.75} distance={2.2} decay={2} color={glowC} />
            </group>
          </group>
        ) : (
          /* Teen 140cm study/PC desk: slim matte display + desk lamp */
          <group>
            <RB size={[0.52, 0.31, 0.024]} pos={[0.05, h + 0.25, -d / 2 + 0.14]} r={0.01}>
              <meshStandardMaterial color="#2a2d33" roughness={0.32} metalness={0.35} />
            </RB>
            <mesh position={[0.05, h + 0.06, -d / 2 + 0.13]} castShadow>
              <cylinderGeometry args={[0.018, 0.024, 0.12, 12]} />
              <meshStandardMaterial color="#454952" metalness={0.6} roughness={0.35} />
            </mesh>
            <mesh position={[0.05, h + 0.008, -d / 2 + 0.14]}>
              <boxGeometry args={[0.18, 0.014, 0.12]} />
              <meshStandardMaterial color="#454952" metalness={0.6} roughness={0.35} />
            </mesh>
            {/* Slim study lamp on left */}
            <mesh position={[-w * 0.36, h + 0.2, -d / 2 + 0.14]} castShadow>
              <cylinderGeometry args={[0.01, 0.013, 0.4, 10]} />
              <meshStandardMaterial color="#3b3e44" metalness={0.5} roughness={0.35} />
            </mesh>
            <mesh position={[-w * 0.28, h + 0.39, -d / 2 + 0.2]}>
              <boxGeometry args={[0.24, 0.016, 0.05]} />
              <meshStandardMaterial color="#fff7e6" emissive={glowC} emissiveIntensity={1.25} />
            </mesh>
          </group>
        )}
      </group>
    );
  }

  if (item.category === "kids_shelf") {
    const woodC = kidsPalette?.woodColor ?? color;
    const accentC = kidsPalette?.accentColor ?? "#8fa28a";
    const pillowC = kidsPalette?.beddingPillow ?? "#c9b395";
    const isTall = h >= 1.1;
    const tiers = isTall ? 5 : 3;
    return (
      <group>
        {Array.from({ length: tiers + 1 }).map((_, i) => (
          <RB key={i} size={[w, 0.024, d]} pos={[0, 0.02 + (i * (h - 0.04)) / tiers, 0]} r={0.008}>
            <Wood color={woodC} />
          </RB>
        ))}
        {[-1, 1].map((sx) => (
          <RB key={sx} size={[0.026, h, d]} pos={[(sx * (w - 0.026)) / 2, h / 2, 0]} r={0.01}>
            <Wood color={darker(woodC, 0.92)} />
          </RB>
        ))}
        {/* Back panel */}
        <mesh position={[0, h / 2, -d / 2 + 0.01]}>
          <boxGeometry args={[w - 0.03, h - 0.04, 0.014]} />
          <meshStandardMaterial color={kidsPalette?.wardrobeDoorColor ?? "#f0ebe2"} roughness={0.72} />
        </mesh>
        {/* Curated muted picture books & study books */}
        {Array.from({ length: tiers }).map((_, ti) =>
          Array.from({ length: isTall ? 5 : 4 }).map((__, bi) => {
            const bookColors = [accentC, pillowC, "#d9cfc1", "#93a3b1", "#c7a38c"];
            const stepY = (h - 0.04) / tiers;
            return (
              <mesh
                key={`${ti}-${bi}`}
                position={[-w * 0.34 + bi * (w * 0.17), 0.035 + ti * stepY + Math.min(0.11, stepY * 0.36), 0.02]}
                castShadow
              >
                <boxGeometry args={[isTall ? 0.045 : 0.11, Math.min(0.2, stepY * 0.68), isTall ? d * 0.65 : 0.04]} />
                <meshStandardMaterial color={bookColors[(ti + bi) % bookColors.length]} roughness={0.82} />
              </mesh>
            );
          }),
        )}
        {/* Wall L-bracket anti-tip anchor hardware at top-back of tall bookcase */}
        {isTall && (
          [-w * 0.32, w * 0.32].map((ax, idx) => (
            <mesh key={idx} position={[ax, h + 0.015, -d / 2 + 0.02]}>
              <boxGeometry args={[0.05, 0.03, 0.04]} />
              <meshStandardMaterial color="#6b7280" metalness={0.82} roughness={0.28} />
            </mesh>
          ))
        )}
      </group>
    );
  }

  if (item.category === "kids_table") {
    const woodC = kidsPalette?.woodColor ?? color;
    const accentC = kidsPalette?.accentColor ?? "#8fa28a";
    const pillowC = kidsPalette?.beddingPillow ?? "#c9b395";
    return (
      <group>
        <RB size={[w, 0.032, d]} pos={[0, h - 0.016, 0]} r={0.02}>
          <Wood color={woodC} />
        </RB>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <Leg key={i} pos={[(sx * (w - 0.1)) / 2, (sz * (d - 0.1)) / 2]} h={h - 0.032} color={darker(woodC, 0.92)} r={0.02} />
        ))}
        {/* Tiny muted wooden blocks & drawing paper sheet on activity table */}
        <mesh position={[-0.08, h + 0.004, 0.02]}>
          <boxGeometry args={[0.26, 0.005, 0.19]} />
          <meshStandardMaterial color="#fbfaf6" roughness={0.92} />
        </mesh>
        <mesh position={[0.16, h + 0.025, -0.06]} castShadow>
          <boxGeometry args={[0.05, 0.05, 0.05]} />
          <meshStandardMaterial color={accentC} roughness={0.68} />
        </mesh>
        <mesh position={[0.21, h + 0.025, 0.02]} castShadow>
          <boxGeometry args={[0.045, 0.045, 0.045]} />
          <meshStandardMaterial color={pillowC} roughness={0.68} />
        </mesh>
      </group>
    );
  }

  if (item.category === "kids_nightstand") {
    const woodC = kidsPalette?.woodColor ?? color;
    const glowC = kidsPalette?.lampGlow ?? "#ffe6bd";
    return (
      <group>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <Leg key={i} pos={[(sx * (w - 0.07)) / 2, (sz * (d - 0.07)) / 2]} h={0.09} color={darker(woodC, 0.9)} r={0.014} />
        ))}
        <RB size={[w, h - 0.09, d]} pos={[0, 0.09 + (h - 0.09) / 2, 0]} r={0.022}>
          <Wood color={woodC} />
        </RB>
        {/* Warm soft night-light globe on top */}
        <mesh position={[0, h + 0.075, -0.02]}>
          <sphereGeometry args={[0.068, 20, 16]} />
          <meshStandardMaterial color="#fff9ed" emissive={glowC} emissiveIntensity={1.15} roughness={0.35} />
        </mesh>
      </group>
    );
  }

  if (item.category === "kids_lounge") {
    const fabC = kidsPalette?.accentColor ?? color;
    const woodC = kidsPalette?.woodColor ?? "#c7a77c";
    return (
      <group>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <Leg key={i} pos={[(sx * (w - 0.12)) / 2, (sz * (d - 0.12)) / 2]} h={0.22} color={woodC} r={0.02} />
        ))}
        <RB size={[w * 0.92, 0.2, d * 0.88]} pos={[0, 0.32, 0.02]} r={0.07}>
          <Fabric color={fabC} coarse />
        </RB>
        <RB size={[w * 0.88, h - 0.36, 0.16]} pos={[0, 0.36 + (h - 0.36) / 2, -d / 2 + 0.1]} r={0.07}>
          <Fabric color={fabC} coarse />
        </RB>
        {[-1, 1].map((sx) => (
          <RB key={sx} size={[0.1, 0.24, d * 0.72]} pos={[sx * (w * 0.42), 0.44, -0.02]} r={0.045}>
            <Fabric color={darker(fabC, 0.94)} coarse />
          </RB>
        ))}
      </group>
    );
  }

  if (item.category === "kids_chair") {
    const isErgo = item.id === "KID-CHR-ERGO";
    const fabC = kidsPalette?.accentColor ?? color;
    const woodC = kidsPalette?.woodColor ?? "#d4b792";
    const seatY = item.seatH ?? 0.32;
    return (
      <group>
        {isErgo ? (
          <>
            <mesh position={[0, seatY / 2, 0]} castShadow>
              <cylinderGeometry args={[0.024, 0.03, seatY, 12]} />
              <meshStandardMaterial color="#d8d6d0" metalness={0.3} roughness={0.4} />
            </mesh>
            <mesh position={[0, 0.02, 0]} castShadow>
              <cylinderGeometry args={[w * 0.42, w * 0.44, 0.03, 18]} />
              <meshStandardMaterial color="#d8d6d0" roughness={0.45} />
            </mesh>
            <RB size={[w * 0.84, 0.07, d * 0.82]} pos={[0, seatY, 0.01]} r={0.03}>
              <Fabric color={fabC} />
            </RB>
            <RB size={[w * 0.78, h - seatY - 0.06, 0.06]} pos={[0, seatY + (h - seatY) / 2, -d / 2 + 0.06]} r={0.028}>
              <Fabric color={fabC} />
            </RB>
          </>
        ) : (
          <>
            {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
              <Leg key={i} pos={[(sx * (w - 0.08)) / 2, (sz * (d - 0.08)) / 2]} h={seatY} color={darker(woodC, 0.92)} r={0.015} />
            ))}
            <RB size={[w, 0.036, d * 0.88]} pos={[0, seatY, 0.01]} r={0.018}>
              <Wood color={woodC} />
            </RB>
            <RB size={[w * 0.88, h - seatY - 0.04, 0.032]} pos={[0, seatY + (h - seatY) / 2, -d / 2 + 0.03]} r={0.016}>
              <Wood color={woodC} />
            </RB>
          </>
        )}
      </group>
    );
  }

  // ---------- Item #165: 宠物友好型专属 3D 模型（智能插电 ⚡ vs 非插电经典双模式，肉眼清晰可辨） ----------
  if (item.category === "pet_litter_auto") {
    const baseH = 0.16;
    const drumR = Math.min(w, d) * 0.44;
    const drumY = baseH + drumR * 0.94;
    return (
      <group>
        {/* Front honeycomb litter-trapping mat */}
        <RB size={[w * 0.92, 0.012, 0.24]} pos={[0, 0.006, d / 2 + 0.06]} r={0.005}>
          <meshStandardMaterial color="#3c434d" roughness={0.9} />
        </RB>
        {/* Smart base housing & pull-out odor-sealed waste drawer */}
        <RB size={[w * 0.88, baseH, d * 0.88]} pos={[0, baseH / 2, -0.01]} r={0.03}>
          <meshStandardMaterial color="#e8e5df" roughness={0.38} />
        </RB>
        <RB size={[w * 0.62, baseH * 0.52, 0.024]} pos={[0, baseH * 0.44, d * 0.44]} r={0.008}>
          <meshStandardMaterial color="#d5d1c8" roughness={0.42} />
        </RB>
        {/* Rotating spherical-cylindrical drum cabin */}
        <mesh position={[0, drumY, -0.02]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[drumR, drumR, d * 0.84, 28]} />
          <meshStandardMaterial color="#f6f5f2" roughness={0.28} metalness={0.04} />
        </mesh>
        {/* Warm champagne front entry bezel ring */}
        <mesh position={[0, drumY - 0.02, d * 0.4]} castShadow>
          <torusGeometry args={[drumR * 0.56, 0.026, 12, 28]} />
          <meshStandardMaterial color="#d8cbb8" roughness={0.35} metalness={0.12} />
        </mesh>
        {/* Dark recessed circular cat entrance tunnel */}
        <mesh position={[0, drumY - 0.02, d * 0.39]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[drumR * 0.52, drumR * 0.48, 0.08, 24]} />
          <meshStandardMaterial color="#252930" roughness={0.85} />
        </mesh>
        {/* Top odor-seal control deck + glowing blue LED status bar (powered signature) */}
        <RB size={[w * 0.38, 0.045, d * 0.34]} pos={[0, Math.min(h - 0.025, drumY + drumR - 0.01), -0.04]} r={0.014}>
          <meshStandardMaterial color="#ecebe7" roughness={0.3} />
        </RB>
        <mesh position={[0, Math.min(h, drumY + drumR + 0.016), 0.08]}>
          <boxGeometry args={[0.11, 0.014, 0.02]} />
          <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
        <mesh position={[0.075, Math.min(h, drumY + drumR + 0.016), 0.08]}>
          <sphereGeometry args={[0.011, 12, 12]} />
          <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={1.5} toneMapped={false} />
        </mesh>
        {/* Rear anti-chew braided power cord stub */}
        <mesh position={[0.12, 0.12, -d / 2 - 0.015]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.008, 0.008, 0.05, 8]} />
          <meshStandardMaterial color="#334155" roughness={0.6} />
        </mesh>
      </group>
    );
  }

  if (item.category === "pet_litter_basic") {
    const trayH = h * 0.42;
    const hoodH = h * 0.56;
    return (
      <group>
        {/* Front classic litter-trapping mat */}
        <RB size={[w * 0.9, 0.01, 0.2]} pos={[0, 0.005, d / 2 + 0.05]} r={0.004}>
          <meshStandardMaterial color="#64748b" roughness={0.92} />
        </RB>
        {/* Deep matte resin bottom tray (unpowered) */}
        <RB size={[w, trayH, d]} pos={[0, trayH / 2 + 0.005, 0]} r={0.032}>
          <meshStandardMaterial color="#d8d4ca" roughness={0.62} />
        </RB>
        {/* Semi-transparent frosted polycarbonate hood */}
        <RB size={[w * 0.97, hoodH, d * 0.96]} pos={[0, trayH + hoodH / 2 - 0.01, 0]} r={0.055}>
          <meshStandardMaterial color="#eef2f6" roughness={0.35} transparent opacity={0.74} />
        </RB>
        {/* Hinged translucent front flap curtain door */}
        <RB size={[w * 0.42, h * 0.5, 0.016]} pos={[0, h * 0.4, d / 2 + 0.002]} r={0.008}>
          <meshStandardMaterial color="#dbe4ee" roughness={0.28} transparent opacity={0.62} />
        </RB>
        {/* Top recessed carry handle (zero LEDs, zero cords) */}
        <RB size={[0.14, 0.022, 0.032]} pos={[0, h - 0.006, 0]} r={0.008}>
          <meshStandardMaterial color="#9aa3ad" roughness={0.5} />
        </RB>
      </group>
    );
  }

  if (item.category === "pet_water_auto") {
    const bodyH = h * 0.78;
    return (
      <group>
        {/* Rounded matte-white smart water fountain body */}
        <RB size={[w, bodyH, d]} pos={[0, bodyH / 2, 0]} r={0.045}>
          <meshStandardMaterial color="#f6f7f9" roughness={0.26} metalness={0.04} />
        </RB>
        {/* Shimmering pale-blue circulating water basin */}
        <mesh position={[0, bodyH + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[Math.min(w, d) * 0.38, 24]} />
          <meshStandardMaterial color="#7dd3fc" emissive="#38bdf8" emissiveIntensity={0.22} roughness={0.1} metalness={0.08} transparent opacity={0.86} />
        </mesh>
        {/* Stainless silent water fountain spout + flowing dome */}
        <mesh position={[0, bodyH + 0.02, -0.02]} castShadow>
          <cylinderGeometry args={[0.016, 0.022, 0.04, 16]} />
          <meshStandardMaterial color="#d1d5db" metalness={0.82} roughness={0.2} />
        </mesh>
        <mesh position={[0, bodyH + 0.04, -0.02]}>
          <sphereGeometry args={[0.018, 14, 14]} />
          <meshStandardMaterial color="#bae6fd" roughness={0.08} transparent opacity={0.85} />
        </mesh>
        {/* Silent pump glowing cyan LED indicator */}
        <mesh position={[0, bodyH * 0.55, d / 2 + 0.003]}>
          <sphereGeometry args={[0.009, 10, 10]} />
          <meshStandardMaterial color="#22d3ee" emissive="#06b6d4" emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
        {/* Rear anti-chew power cord stub */}
        <mesh position={[0, 0.04, -d / 2 - 0.014]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.005, 0.005, 0.032, 8]} />
          <meshStandardMaterial color="#334155" roughness={0.6} />
        </mesh>
      </group>
    );
  }

  if (item.category === "pet_feeder_auto") {
    const baseH = h * 0.44;
    const hopH = h * 0.52;
    return (
      <group>
        {/* Matte white smart dispenser base */}
        <RB size={[w, baseH, d * 0.62]} pos={[0, baseH / 2, -d * 0.16]} r={0.028}>
          <meshStandardMaterial color="#f3f4f6" roughness={0.3} />
        </RB>
        {/* Translucent sealed kibble hopper with visible golden kibble inside */}
        <RB size={[w * 0.9, hopH, d * 0.54]} pos={[0, baseH + hopH / 2 - 0.01, -d * 0.16]} r={0.032}>
          <meshStandardMaterial color="#e2e8f0" roughness={0.22} transparent opacity={0.5} />
        </RB>
        <RB size={[w * 0.76, hopH * 0.65, d * 0.44]} pos={[0, baseH + hopH * 0.34, -d * 0.16]} r={0.02}>
          <meshStandardMaterial color="#9a6b3a" roughness={0.85} />
        </RB>
        {/* Top desiccant lid */}
        <RB size={[w * 0.94, 0.026, d * 0.58]} pos={[0, h - 0.013, -d * 0.16]} r={0.01}>
          <meshStandardMaterial color="#e5e7eb" roughness={0.32} />
        </RB>
        {/* Front OLED panel + emerald timer LED */}
        <mesh position={[0, baseH * 0.68, d * 0.155]}>
          <boxGeometry args={[w * 0.48, 0.038, 0.008]} />
          <meshStandardMaterial color="#1f2937" roughness={0.25} />
        </mesh>
        <mesh position={[w * 0.12, baseH * 0.68, d * 0.162]}>
          <sphereGeometry args={[0.007, 10, 10]} />
          <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
        {/* Front stainless steel feeding bowl + tray */}
        <RB size={[w * 0.88, 0.042, d * 0.44]} pos={[0, 0.021, d * 0.27]} r={0.014}>
          <meshStandardMaterial color="#eceef1" roughness={0.35} />
        </RB>
        <mesh position={[0, 0.046, d * 0.27]} castShadow>
          <cylinderGeometry args={[w * 0.36, w * 0.3, 0.036, 20]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.86} roughness={0.18} />
        </mesh>
        <mesh position={[0, 0.056, d * 0.27]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[w * 0.28, 16]} />
          <meshStandardMaterial color="#8c5d30" roughness={0.9} />
        </mesh>
      </group>
    );
  }

  if (item.category === "pet_bowl_basic") {
    return (
      <group>
        {/* Solid oak elevated 15-deg neck-saving frame */}
        <RB size={[0.022, h * 0.72, d * 0.86]} pos={[-w / 2 + 0.025, h * 0.36, 0]} r={0.006}>
          <Wood color={color} />
        </RB>
        <RB size={[0.022, h * 0.72, d * 0.86]} pos={[w / 2 - 0.025, h * 0.36, 0]} r={0.006}>
          <Wood color={color} />
        </RB>
        <group position={[0, h * 0.66, 0]} rotation={[0.18, 0, 0]}>
          <RB size={[w, 0.02, d * 0.92]} pos={[0, 0, 0]} r={0.008}>
            <Wood color={color} />
          </RB>
          {/* Left glazed ceramic water bowl */}
          <mesh position={[-w * 0.23, 0.022, 0]} castShadow>
            <cylinderGeometry args={[0.072, 0.06, 0.048, 20]} />
            <meshStandardMaterial color="#fbfaf7" roughness={0.14} metalness={0.03} />
          </mesh>
          <mesh position={[-w * 0.23, 0.042, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.062, 18]} />
            <meshStandardMaterial color="#bae6fd" roughness={0.1} transparent opacity={0.85} />
          </mesh>
          {/* Right glazed ceramic food bowl */}
          <mesh position={[w * 0.23, 0.022, 0]} castShadow>
            <cylinderGeometry args={[0.072, 0.06, 0.048, 20]} />
            <meshStandardMaterial color="#f5efe6" roughness={0.16} metalness={0.03} />
          </mesh>
          <mesh position={[w * 0.23, 0.042, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.06, 18]} />
            <meshStandardMaterial color="#9a6b3a" roughness={0.9} />
          </mesh>
        </group>
      </group>
    );
  }

  if (item.category === "pet_cat_tree") {
    const postColor = "#c8a878"; // natural woven sisal
    return (
      <group>
        {/* Heavy solid oak floor base */}
        <RB size={[w, 0.036, d]} pos={[0, 0.018, 0]} r={0.012}>
          <Wood color={color} />
        </RB>
        {/* Two sisal-wrapped scratching columns */}
        <mesh position={[-w * 0.24, h * 0.42, -d * 0.14]} castShadow receiveShadow>
          <cylinderGeometry args={[0.048, 0.048, h * 0.8, 16]} />
          <meshStandardMaterial color={postColor} roughness={0.94} />
        </mesh>
        <mesh position={[w * 0.22, h * 0.5, d * 0.08]} castShadow receiveShadow>
          <cylinderGeometry args={[0.052, 0.052, h * 0.96, 16]} />
          <meshStandardMaterial color={postColor} roughness={0.94} />
        </mesh>
        {/* Tier 1 jumping step */}
        <RB size={[w * 0.56, 0.028, d * 0.52]} pos={[-w * 0.16, h * 0.28, d * 0.12]} r={0.01}>
          <Wood color={color} />
        </RB>
        {/* Tier 2 cozy cat condo box */}
        <RB size={[w * 0.52, 0.34, d * 0.54]} pos={[-w * 0.18, h * 0.56, -d * 0.1]} r={0.022}>
          <Wood color={color} />
        </RB>
        <mesh position={[-w * 0.18, h * 0.54, d * 0.175]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 0.02, 20]} />
          <meshStandardMaterial color="#2a2826" roughness={0.9} />
        </mesh>
        {/* Tier 3 clear acrylic space capsule with wooden ring */}
        <group position={[w * 0.14, h * 0.72, d * 0.06]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[0.17, 0.018, 10, 24]} />
            <Wood color={color} />
          </mesh>
          <mesh position={[0, -0.02, 0]}>
            <sphereGeometry args={[0.165, 22, 14, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55]} />
            <meshStandardMaterial color="#e0f2fe" roughness={0.08} metalness={0.08} transparent opacity={0.44} side={THREE.DoubleSide} />
          </mesh>
        </group>
        {/* Top lookout perch + soft cream pad */}
        <RB size={[w * 0.62, 0.028, d * 0.56]} pos={[w * 0.1, h - 0.04, 0]} r={0.012}>
          <Wood color={color} />
        </RB>
        <RB size={[w * 0.52, 0.045, d * 0.46]} pos={[w * 0.1, h - 0.005, 0]} r={0.02}>
          <Fabric color="#ebe5da" coarse />
        </RB>
      </group>
    );
  }

  if (item.category === "pet_bed") {
    const rimH = h;
    const wallT = 0.11;
    return (
      <group>
        {/* Non-slip base */}
        <RB size={[w, 0.04, d]} pos={[0, 0.02, 0]} r={0.02}>
          <meshStandardMaterial color="#3f464e" roughness={0.88} />
        </RB>
        {/* Plush inner cushion */}
        <RB size={[w - wallT * 1.4, h * 0.55, d - wallT * 1.3]} pos={[0, 0.04 + h * 0.25, 0.02]} r={0.055}>
          <Fabric color="#eae5dc" coarse />
        </RB>
        {/* Scratch-resistant bolstered U-shaped rim */}
        <RB size={[w, rimH, wallT]} pos={[0, rimH / 2, -d / 2 + wallT / 2]} r={0.052}>
          <Fabric color={color} />
        </RB>
        <RB size={[wallT, rimH, d]} pos={[-w / 2 + wallT / 2, rimH / 2, 0]} r={0.052}>
          <Fabric color={color} />
        </RB>
        <RB size={[wallT, rimH, d]} pos={[w / 2 - wallT / 2, rimH / 2, 0]} r={0.052}>
          <Fabric color={color} />
        </RB>
        {/* Low step-in front bolster */}
        <RB size={[w * 0.64, rimH * 0.46, wallT * 0.85]} pos={[0, rimH * 0.23, d / 2 - wallT * 0.42]} r={0.036}>
          <Fabric color={color} />
        </RB>
      </group>
    );
  }

  // ---------- 卫浴洁具（悬空浴室柜+LED背光镜 / 一体陶瓷马桶 / 极简玻璃淋浴房+顶喷花洒） ----------
  if (item.category === "bath_vanity") {
    const cabBot = 0.34;
    const cabH = 0.46;
    const topY = cabBot + cabH;
    const counterH = 0.032;
    const mirrorH = Math.min(0.74, h - topY - 0.34);
    const mirrorW = Math.min(w * 0.88, 0.68);
    const mirrorY = topY + 0.24 + mirrorH / 2;
    const darkSlate = !isWoody(item.material);
    return (
      <group>
        {/* Floating vanity cabinet carcass */}
        <RB size={[w, cabH, d - 0.02]} pos={[0, cabBot + cabH / 2, 0.01]} r={0.012}>
          {darkSlate ? <meshStandardMaterial color={color} roughness={0.55} /> : <Wood color={color} />}
        </RB>
        {/* Recessed drawer split groove & slim handle bar */}
        <mesh position={[0, cabBot + cabH * 0.5, d / 2 + 0.002]}>
          <planeGeometry args={[w - 0.03, 0.008]} />
          <meshStandardMaterial color={darker(color, 0.55)} />
        </mesh>
        <mesh position={[0, cabBot + cabH * 0.78, d / 2 + 0.008]}>
          <boxGeometry args={[w * 0.36, 0.01, 0.014]} />
          <meshStandardMaterial color="#27292e" metalness={0.82} roughness={0.28} />
        </mesh>
        {/* White quartz vanity countertop */}
        <RB size={[w + 0.01, counterH, d]} pos={[0, topY + counterH / 2, 0]} r={0.006}>
          <meshStandardMaterial color="#f6f5f2" roughness={0.18} metalness={0.04} envMapIntensity={1.15} />
        </RB>
        {/* Sculpted white ceramic countertop vessel basin */}
        <RB size={[Math.min(0.46, w * 0.62), 0.11, Math.min(0.32, d * 0.72)]} pos={[0, topY + counterH + 0.05, 0.025]} r={0.04}>
          <meshStandardMaterial color="#fcfcfa" roughness={0.12} metalness={0.04} envMapIntensity={1.3} />
        </RB>
        <mesh position={[0, topY + counterH + 0.106, 0.025]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[Math.min(0.16, w * 0.2), 20]} />
          <meshStandardMaterial color="#e8eaec" roughness={0.25} />
        </mesh>
        <mesh position={[0, topY + counterH + 0.108, 0.015]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.022, 14]} />
          <meshStandardMaterial color="#383c42" metalness={0.85} roughness={0.25} />
        </mesh>
        {/* Brushed matte-black gooseneck basin faucet */}
        <mesh position={[0, topY + counterH + 0.11, -d / 2 + 0.075]} castShadow>
          <cylinderGeometry args={[0.012, 0.015, 0.22, 12]} />
          <meshStandardMaterial color="#23262b" metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[0, topY + counterH + 0.21, -d / 2 + 0.13]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 0.12, 10]} />
          <meshStandardMaterial color="#23262b" metalness={0.85} roughness={0.25} />
        </mesh>
        {/* Soap dispenser & ceramic tumbler */}
        <mesh position={[w * 0.33, topY + counterH + 0.06, -0.02]} castShadow>
          <cylinderGeometry args={[0.028, 0.03, 0.12, 14]} />
          <meshStandardMaterial color="#d8cec0" roughness={0.45} />
        </mesh>
        {/* Wall-mounted Backlit LED Mirror (emissive warm-white halo + silvered mirror face + soft warm vanity glow) */}
        <mesh position={[0, mirrorY, -d / 2 + 0.016]}>
          <boxGeometry args={[mirrorW + 0.048, mirrorH + 0.048, 0.014]} />
          <meshStandardMaterial color="#fff3d6" emissive="#ffe5b4" emissiveIntensity={1.7} roughness={0.3} />
        </mesh>
        <pointLight position={[0, mirrorY, -d / 2 + 0.22]} intensity={0.55} distance={2.2} decay={2} color="#ffebc7" />
        <RB size={[mirrorW, mirrorH, 0.022]} pos={[0, mirrorY, -d / 2 + 0.034]} r={0.02}>
          <meshStandardMaterial color="#2a2d32" metalness={0.6} roughness={0.35} />
        </RB>
        <mesh position={[0, mirrorY, -d / 2 + 0.047]}>
          <planeGeometry args={[mirrorW - 0.032, mirrorH - 0.032]} />
          <meshStandardMaterial color="#dce6f0" metalness={0.96} roughness={0.05} envMapIntensity={2.1} />
        </mesh>
        {/* Soft woven cotton bath mat tucked cleanly beneath vanity footprint */}
        <RB size={[w * 0.86, 0.012, d * 0.88]} pos={[0, 0.008, 0.01]} r={0.005}>
          <Fabric color="#dfd8cc" coarse />
        </RB>
      </group>
    );
  }

  if (item.category === "toilet") {
    const tankD = Math.min(0.2, d * 0.32);
    const tankZ = -d / 2 + tankD / 2 + 0.01;
    const bowlD = d - tankD - 0.03;
    const bowlZ = -d / 2 + tankD + bowlD / 2;
    return (
      <group>
        {/* Sculpted ceramic cistern */}
        <RB size={[w, h * 0.96, tankD]} pos={[0, (h * 0.96) / 2, tankZ]} r={0.035}>
          <meshStandardMaterial color="#fafaf7" roughness={0.14} metalness={0.04} envMapIntensity={1.25} />
        </RB>
        {/* Dual chrome flush button on cistern top */}
        <mesh position={[0, h * 0.965, tankZ]} castShadow>
          <cylinderGeometry args={[0.028, 0.028, 0.012, 16]} />
          <meshStandardMaterial color="#d6dade" metalness={0.92} roughness={0.16} />
        </mesh>
        {/* Pedestal skirt + sculpted one-piece ceramic bowl */}
        <mesh position={[0, 0.19, bowlZ - 0.02]} castShadow receiveShadow>
          <cylinderGeometry args={[w * 0.44, w * 0.36, 0.38, 22]} />
          <meshStandardMaterial color="#fafaf7" roughness={0.14} metalness={0.04} envMapIntensity={1.25} />
        </mesh>
        <RB size={[w * 0.96, 0.14, bowlD]} pos={[0, 0.34, bowlZ]} r={0.065}>
          <meshStandardMaterial color="#fafaf7" roughness={0.13} metalness={0.04} envMapIntensity={1.25} />
        </RB>
        {/* Recessed seat shadow seam + contoured soft-close ceramic lid */}
        <RB size={[w * 0.88, 0.022, bowlD * 0.92]} pos={[0, 0.418, bowlZ + 0.005]} r={0.01}>
          <meshStandardMaterial color="#e4e6e8" roughness={0.35} />
        </RB>
        <RB size={[w * 0.92, 0.03, bowlD * 0.94]} pos={[0, 0.442, bowlZ + 0.005]} r={0.014}>
          <meshStandardMaterial color="#ffffff" roughness={0.12} metalness={0.04} envMapIntensity={1.3} />
        </RB>
      </group>
    );
  }

  if (item.category === "shower_enclosure") {
    const frameC = color;
    const glassH = h - 0.04;
    const frameT = 0.024;
    return (
      <group>
        {/* Waterproof stone shower base curb tray + brushed steel linear drain */}
        <RB size={[w, 0.036, d]} pos={[0, 0.018, 0]} r={0.008}>
          <meshStandardMaterial color="#d8d6d0" roughness={0.68} />
        </RB>
        <mesh position={[0, 0.038, -d / 2 + 0.14]} receiveShadow>
          <boxGeometry args={[w * 0.62, 0.004, 0.055]} />
          <meshStandardMaterial color="#a6acb2" metalness={0.85} roughness={0.28} />
        </mesh>

        {/* Front tempered glass screen + slim matte-black perimeter profile + door pull bar */}
        <mesh position={[0, 0.036 + glassH / 2, d / 2 - 0.014]}>
          <boxGeometry args={[w - frameT * 2, glassH - frameT, 0.01]} />
          <meshPhysicalMaterial
            color="#d8eef5"
            roughness={0.05}
            metalness={0.06}
            clearcoat={1}
            clearcoatRoughness={0.05}
            envMapIntensity={1.5}
            transparent
            opacity={0.28}
            depthWrite={false}
          />
        </mesh>
        {/* Right-side return tempered glass screen */}
        <mesh position={[w / 2 - 0.014, 0.036 + glassH / 2, 0]}>
          <boxGeometry args={[0.01, glassH - frameT, d - frameT * 2]} />
          <meshPhysicalMaterial
            color="#d8eef5"
            roughness={0.05}
            metalness={0.06}
            clearcoat={1}
            clearcoatRoughness={0.05}
            envMapIntensity={1.5}
            transparent
            opacity={0.28}
            depthWrite={false}
          />
        </mesh>
        {/* Slim architectural frame posts & top rail */}
        {[
          [-w / 2 + frameT / 2, d / 2 - frameT / 2],
          [w / 2 - frameT / 2, d / 2 - frameT / 2],
          [w / 2 - frameT / 2, -d / 2 + frameT / 2],
        ].map(([px, pz], i) => (
          <mesh key={i} position={[px, 0.036 + glassH / 2, pz]} castShadow>
            <boxGeometry args={[frameT, glassH, frameT]} />
            <meshStandardMaterial color={frameC} metalness={0.75} roughness={0.32} />
          </mesh>
        ))}
        <mesh position={[0, h - frameT / 2, d / 2 - frameT / 2]}>
          <boxGeometry args={[w, frameT, frameT]} />
          <meshStandardMaterial color={frameC} metalness={0.75} roughness={0.32} />
        </mesh>
        <mesh position={[w / 2 - frameT / 2, h - frameT / 2, 0]}>
          <boxGeometry args={[frameT, frameT, d]} />
          <meshStandardMaterial color={frameC} metalness={0.75} roughness={0.32} />
        </mesh>
        {/* Vertical glass door handle / towel bar */}
        <mesh position={[-w * 0.18, 1.05, d / 2 + 0.018]} castShadow>
          <cylinderGeometry args={[0.008, 0.008, 0.34, 10]} />
          <meshStandardMaterial color={frameC} metalness={0.85} roughness={0.25} />
        </mesh>

        {/* Architectural rain shower column mounted on back wall */}
        <group position={[0, 0, -d / 2 + 0.055]}>
          {/* Thermostatic mixer bar valve */}
          <mesh position={[0, 1.02, 0.025]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.022, 0.022, 0.24, 14]} />
            <meshStandardMaterial color={frameC} metalness={0.85} roughness={0.26} />
          </mesh>
          {/* Vertical riser pipe */}
          <mesh position={[0, 1.5, 0.015]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, 0.98, 12]} />
            <meshStandardMaterial color={frameC} metalness={0.85} roughness={0.26} />
          </mesh>
          {/* Overhead arm + wide rain showerhead */}
          <mesh position={[0, 1.98, 0.16]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.011, 0.3, 10]} />
            <meshStandardMaterial color={frameC} metalness={0.85} roughness={0.26} />
          </mesh>
          <mesh position={[0, 1.95, 0.29]} castShadow>
            <cylinderGeometry args={[0.125, 0.125, 0.018, 24]} />
            <meshStandardMaterial color={frameC} metalness={0.85} roughness={0.24} />
          </mesh>
          {/* Handheld shower wand on slide bracket */}
          <mesh position={[0.14, 1.32, 0.05]} rotation={[0.25, 0, 0]} castShadow>
            <cylinderGeometry args={[0.016, 0.011, 0.2, 12]} />
            <meshStandardMaterial color={frameC} metalness={0.82} roughness={0.28} />
          </mesh>
          {/* Compact shower caddy shelf with amber & cream shampoo bottles */}
          <mesh position={[-0.22, 1.15, 0.055]}>
            <boxGeometry args={[0.22, 0.014, 0.095]} />
            <meshStandardMaterial color={frameC} metalness={0.7} roughness={0.35} />
          </mesh>
          <mesh position={[-0.26, 1.22, 0.055]} castShadow>
            <cylinderGeometry args={[0.022, 0.024, 0.13, 12]} />
            <meshStandardMaterial color="#8f5b38" roughness={0.35} />
          </mesh>
          <mesh position={[-0.19, 1.21, 0.055]} castShadow>
            <cylinderGeometry args={[0.022, 0.022, 0.11, 12]} />
            <meshStandardMaterial color="#ebe5da" roughness={0.45} />
          </mesh>
        </group>
      </group>
    );
  }

  // ---------- 厨房电器与独立厨台（双开门冰箱 / 一体厨房操作台 / 咖啡备餐台） ----------
  if (item.category === "fridge") {
    return (
      <group>
        {/* Main matte-steel insulated refrigerator body */}
        <RB size={[w, h - 0.03, d]} pos={[0, 0.03 + (h - 0.03) / 2, 0]} r={0.018}>
          <meshStandardMaterial color={color} metalness={0.38} roughness={0.32} envMapIntensity={1.15} />
        </RB>
        {/* Dark base plinth */}
        <mesh position={[0, 0.016, 0]}>
          <boxGeometry args={[w - 0.04, 0.032, d - 0.04]} />
          <meshStandardMaterial color="#2c2f34" roughness={0.75} />
        </mesh>
        {/* Vertical French-door split seam + horizontal bottom freezer seam */}
        <mesh position={[0, h * 0.65, d / 2 + 0.002]}>
          <planeGeometry args={[0.012, h * 0.64]} />
          <meshStandardMaterial color="#3c3f45" />
        </mesh>
        <mesh position={[0, h * 0.34, d / 2 + 0.002]}>
          <planeGeometry args={[w - 0.02, 0.014]} />
          <meshStandardMaterial color="#3c3f45" />
        </mesh>
        {/* Slim recessed vertical handle accents */}
        {[-0.032, 0.032].map((hx, idx) => (
          <mesh key={idx} position={[hx, h * 0.52, d / 2 + 0.008]} castShadow>
            <boxGeometry args={[0.012, 0.42, 0.014]} />
            <meshStandardMaterial color="#4a4e56" metalness={0.75} roughness={0.28} />
          </mesh>
        ))}
        {/* Minimalist water dispenser recess & subtle status LED */}
        <mesh position={[-w * 0.24, h * 0.64, d / 2 + 0.003]}>
          <boxGeometry args={[0.14, 0.24, 0.01]} />
          <meshStandardMaterial color="#282b30" roughness={0.35} />
        </mesh>
        <mesh position={[-w * 0.24, h * 0.78, d / 2 + 0.004]}>
          <boxGeometry args={[0.05, 0.014, 0.004]} />
          <meshStandardMaterial color="#9ad5ff" emissive="#7bc5ff" emissiveIntensity={1.1} />
        </mesh>
      </group>
    );
  }

  if (item.category === "kitchen_counter") {
    const baseH = 0.82;
    const counterH = 0.034;
    const topY = baseH + counterH;
    const isFullStation = h >= 1.7;
    return (
      <group>
        {/* Toe-kick + base cabinet carcass */}
        <mesh position={[0, 0.045, -0.02]}>
          <boxGeometry args={[w - 0.02, 0.09, d - 0.05]} />
          <meshStandardMaterial color="#3a3d42" roughness={0.78} />
        </mesh>
        <RB size={[w, baseH - 0.09, d - 0.02]} pos={[0, 0.09 + (baseH - 0.09) / 2, 0]} r={0.01}>
          {isWoody(item.material) ? <Wood color={color} /> : <meshStandardMaterial color={color} roughness={0.45} />}
        </RB>
        {/* Cabinet bay door seams */}
        {[-w * 0.2, w * 0.2].map((sx, idx) => (
          <mesh key={idx} position={[sx, 0.45, d / 2 - 0.006]}>
            <planeGeometry args={[0.007, baseH - 0.14]} />
            <meshStandardMaterial color={darker(color, 0.6)} />
          </mesh>
        ))}
        {/* Quartz countertop + rear backsplash lip */}
        <RB size={[w + 0.014, counterH, d + 0.018]} pos={[0, baseH + counterH / 2, 0.006]} r={0.005}>
          <meshStandardMaterial color="#f4f1eb" roughness={0.2} metalness={0.04} envMapIntensity={1.1} />
        </RB>
        <mesh position={[0, topY + 0.035, -d / 2 + 0.012]}>
          <boxGeometry args={[w + 0.014, 0.07, 0.018]} />
          <meshStandardMaterial color="#ede9e1" roughness={0.25} />
        </mesh>

        {isFullStation ? (
          <>
            {/* Undermount stainless sink + gooseneck faucet (left bay) */}
            <group position={[-w * 0.25, topY, 0.02]}>
              <mesh position={[0, 0.004, 0]}>
                <boxGeometry args={[0.52, 0.008, 0.38]} />
                <meshStandardMaterial color="#c4c8cc" metalness={0.85} roughness={0.26} />
              </mesh>
              <mesh position={[0, 0.009, 0]}>
                <boxGeometry args={[0.48, 0.004, 0.34]} />
                <meshStandardMaterial color="#585e64" metalness={0.82} roughness={0.34} />
              </mesh>
              <mesh position={[0, 0.13, -0.22]} castShadow>
                <cylinderGeometry args={[0.012, 0.015, 0.26, 12]} />
                <meshStandardMaterial color="#272a2f" metalness={0.84} roughness={0.26} />
              </mesh>
              <mesh position={[0, 0.255, -0.15]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.01, 0.01, 0.14, 10]} />
                <meshStandardMaterial color="#272a2f" metalness={0.84} roughness={0.26} />
              </mesh>
            </group>
            {/* Dual induction cooktop + overhead slim chimney range hood (right bay) */}
            <group position={[w * 0.24, topY, 0.02]}>
              <mesh position={[0, 0.006, 0]} castShadow>
                <boxGeometry args={[0.62, 0.012, 0.42]} />
                <meshStandardMaterial color="#181a1e" roughness={0.1} metalness={0.25} envMapIntensity={1.4} />
              </mesh>
              {[-0.15, 0.15].map((bx, i) => (
                <mesh key={i} position={[bx, 0.0135, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.068, 0.082, 22]} />
                  <meshStandardMaterial color="#7e8592" emissive="#c45c3c" emissiveIntensity={0.22} />
                </mesh>
              ))}
              {/* Slim matte-black chimney range hood */}
              <mesh position={[0, 0.72, -d / 2 + 0.22]} castShadow>
                <boxGeometry args={[0.68, 0.075, 0.42]} />
                <meshStandardMaterial color="#282b30" metalness={0.58} roughness={0.32} />
              </mesh>
              <mesh position={[0, 0.96, -d / 2 + 0.12]} castShadow>
                <boxGeometry args={[0.26, 0.42, 0.22]} />
                <meshStandardMaterial color="#2e3137" metalness={0.55} roughness={0.34} />
              </mesh>
              <mesh position={[0, 0.68, -d / 2 + 0.16]}>
                <boxGeometry args={[0.48, 0.006, 0.036]} />
                <meshStandardMaterial color="#fff5dd" emissive="#ffe2ad" emissiveIntensity={1.35} />
              </mesh>
            </group>
          </>
        ) : (
          <>
            {/* Coffee bar / prep console: matte-black espresso machine + oak cutting board + canisters */}
            <group position={[-w * 0.24, topY, -0.02]}>
              <RB size={[0.26, 0.3, 0.26]} pos={[0, 0.15, 0]} r={0.015}>
                <meshStandardMaterial color="#26292e" metalness={0.55} roughness={0.32} />
              </RB>
              <mesh position={[0, 0.08, 0.14]} castShadow>
                <cylinderGeometry args={[0.034, 0.03, 0.07, 14]} />
                <meshStandardMaterial color="#f2ece2" roughness={0.4} />
              </mesh>
            </group>
            <mesh position={[w * 0.08, topY + 0.01, 0.04]} castShadow receiveShadow>
              <boxGeometry args={[0.3, 0.02, 0.22]} />
              <meshStandardMaterial color="#bc9261" roughness={0.62} />
            </mesh>
            {[0.32, 0.41].map((rx, idx) => (
              <mesh key={idx} position={[w * rx, topY + (idx === 0 ? 0.075 : 0.058), -0.05]} castShadow>
                <cylinderGeometry args={[0.042, 0.042, idx === 0 ? 0.15 : 0.115, 16]} />
                <meshStandardMaterial color={idx === 0 ? "#e6dfd3" : "#c7b299"} roughness={0.48} />
              </mesh>
            ))}
          </>
        )}
      </group>
    );
  }

  // ---------- 阳台休闲家具与花箱 ----------
  if (item.category === "planter_box") {
    return (
      <group>
        <RB size={[w, h * 0.44, d]} pos={[0, (h * 0.44) / 2, 0]} r={0.016}>
          <meshStandardMaterial color="#dfd8cc" roughness={0.62} />
        </RB>
        <mesh position={[0, h * 0.44, 0]}>
          <boxGeometry args={[w - 0.05, 0.014, d - 0.05]} />
          <meshStandardMaterial color="#4a3a2c" roughness={1} />
        </mesh>
        {[-0.28, -0.1, 0.08, 0.26].map((rx, idx) => (
          <mesh key={idx} position={[w * rx, h * (0.64 + (idx % 2) * 0.1), (idx % 2 ? 0.03 : -0.02)]} castShadow>
            <dodecahedronGeometry args={[0.11 + (idx % 2) * 0.025, 1]} />
            <meshStandardMaterial color={idx % 2 ? "#5e7d55" : color} roughness={0.84} />
          </mesh>
        ))}
      </group>
    );
  }

  if (item.category === "outdoor_chair") {
    return (
      <group>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
          <Leg key={i} pos={[(sx * (w - 0.1)) / 2, (sz * (d - 0.1)) / 2]} h={0.38} color="#2e3136" r={0.015} />
        ))}
        {/* Woven rattan shell seat & curved armrests */}
        <RB size={[w, 0.06, d * 0.88]} pos={[0, 0.39, 0.01]} r={0.022}>
          <Wood color={color} />
        </RB>
        <RB size={[w * 0.86, 0.065, d * 0.78]} pos={[0, 0.45, 0.03]} r={0.028}>
          <Fabric color="#f0eadf" />
        </RB>
        <RB size={[w * 0.92, h - 0.42, 0.05]} pos={[0, 0.42 + (h - 0.42) / 2, -d / 2 + 0.05]} r={0.022}>
          <Wood color={color} />
        </RB>
        {[-1, 1].map((sx) => (
          <RB key={sx} size={[0.045, 0.22, d * 0.74]} pos={[(sx * (w - 0.05)) / 2, 0.51, -0.02]} r={0.016}>
            <Wood color={darker(color, 0.92)} />
          </RB>
        ))}
      </group>
    );
  }

  if (item.category === "outdoor_table") {
    return (
      <group>
        <mesh position={[0, h - 0.018, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[w / 2, w / 2, 0.032, 32]} />
          <Wood color="#b88e5e" />
        </mesh>
        <mesh position={[0, (h - 0.032) / 2, 0]} castShadow>
          <cylinderGeometry args={[0.024, 0.032, h - 0.032, 14]} />
          <meshStandardMaterial color={color} metalness={0.55} roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.015, 0]} castShadow>
          <cylinderGeometry args={[w * 0.32, w * 0.36, 0.026, 24]} />
          <meshStandardMaterial color={color} metalness={0.55} roughness={0.4} />
        </mesh>
        {/* Tiny cafe espresso cup on balcony side table */}
        <mesh position={[0.06, h + 0.032, 0.03]} castShadow>
          <cylinderGeometry args={[0.032, 0.026, 0.06, 14]} />
          <meshStandardMaterial color="#f5f0e6" roughness={0.35} />
        </mesh>
      </group>
    );
  }

  // 格局化解件：玄关格栅屏风 / 造型绿植 / 穿衣镜（专属程序化外形）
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
    const scaleY = h / 1.45;
    const potH = 0.32 * Math.min(1.15, scaleY);
    return (
      <group>
        {/* Fluted matte warm-stone ceramic planter */}
        <mesh position={[0, potH / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.15, 0.115, potH, 24]} />
          <meshStandardMaterial color="#e6dfd4" roughness={0.56} />
        </mesh>
        <mesh position={[0, potH + 0.006, 0]}>
          <cylinderGeometry args={[0.135, 0.135, 0.014, 24]} />
          <meshStandardMaterial color="#4a3a2c" roughness={1} />
        </mesh>
        {/* Sculptural natural forked olive/ficus trunk + side branches */}
        <mesh position={[0, potH + 0.34 * scaleY, 0]} rotation={[0.04, 0, -0.05]} castShadow>
          <cylinderGeometry args={[0.016, 0.024, 0.72 * scaleY, 10]} />
          <meshStandardMaterial color="#6e563f" roughness={0.92} />
        </mesh>
        <mesh position={[0.08, potH + 0.56 * scaleY, 0.04]} rotation={[0.25, 0, -0.45]} castShadow>
          <cylinderGeometry args={[0.009, 0.013, 0.34 * scaleY, 8]} />
          <meshStandardMaterial color="#6e563f" roughness={0.92} />
        </mesh>
        <mesh position={[-0.08, potH + 0.52 * scaleY, -0.04]} rotation={[-0.22, 0, 0.42]} castShadow>
          <cylinderGeometry args={[0.009, 0.013, 0.32 * scaleY, 8]} />
          <meshStandardMaterial color="#6e563f" roughness={0.92} />
        </mesh>
        {/* Organic multi-tier botanical foliage canopy (3 nuanced greens) */}
        {[
          [0, potH + 0.94 * scaleY, 0, 0.19, color],
          [0.15, potH + 0.76 * scaleY, 0.08, 0.15, "#68825d"],
          [-0.14, potH + 0.74 * scaleY, -0.06, 0.16, "#4d6946"],
          [0.06, potH + 1.06 * scaleY, -0.09, 0.13, "#7a946e"],
          [-0.08, potH + 0.96 * scaleY, 0.11, 0.135, "#5c7554"],
          [0.12, potH + 0.56 * scaleY, -0.1, 0.12, "#4a6443"],
          [-0.12, potH + 0.58 * scaleY, 0.09, 0.125, "#68825d"],
        ].map(([x, y, z, r, leafCol], i) => (
          <mesh key={i} position={[x as number, y as number, z as number]} castShadow>
            <dodecahedronGeometry args={[r as number, 1]} />
            <meshStandardMaterial color={leafCol as string} roughness={0.84} />
          </mesh>
        ))}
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
      const pillowAccentA = "#c4805c"; // warm terracotta accent pillow
      const pillowAccentB = "#ece5d8"; // warm bouclé cream pillow
      const pillowAccentC = "#8da087"; // muted sage accent pillow
      return (
        <group>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <Leg key={i} pos={[(sx * (w - 0.12)) / 2, (sz * (d - 0.12)) / 2]} h={legH} color={legC} />
          ))}
          <RB size={[w, 0.2, d]} pos={[0, legH + 0.1, 0]} r={0.04}>
            <Fabric color={darker(color, 0.9)} />
          </RB>
          {Array.from({ length: n }).map((_, i) => (
            <RB key={i} size={[cw - 0.02, 0.17, d - 0.22]} pos={[-seatW / 2 + cw * (i + 0.5), legH + 0.285, 0.1]} r={0.065}>
              <Fabric color={color} />
            </RB>
          ))}
          {Array.from({ length: n }).map((_, i) => (
            <RB key={`b${i}`} size={[cw - 0.03, h - legH - 0.28, 0.21]} pos={[-seatW / 2 + cw * (i + 0.5), legH + 0.2 + (h - legH - 0.28) / 2 + 0.08, -d / 2 + 0.17]} r={0.085}>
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
          {/* Contrasting designer accent throw pillows angled naturally in sofa corners */}
          <group position={[-seatW / 2 + 0.2, legH + 0.5, -d / 2 + 0.34]} rotation={[-0.18, 0.36, 0.08]}>
            <RB size={[0.36, 0.34, 0.12]} pos={[0, 0, 0]} r={0.055}>
              <Fabric color={pillowAccentA} />
            </RB>
          </group>
          <group position={[seatW / 2 - 0.2, legH + 0.5, -d / 2 + 0.34]} rotation={[-0.18, -0.34, -0.07]}>
            <RB size={[0.36, 0.34, 0.12]} pos={[0, 0, 0]} r={0.055}>
              <Fabric color={pillowAccentB} />
            </RB>
          </group>
          {n >= 3 && (
            <group position={[seatW / 2 - 0.42, legH + 0.47, -d / 2 + 0.39]} rotation={[-0.22, -0.15, 0.05]}>
              <RB size={[0.3, 0.28, 0.1]} pos={[0, 0, 0]} r={0.048}>
                <Fabric color={pillowAccentC} />
              </RB>
            </group>
          )}
          {/* Cozy woven throw blanket draped casually across left armrest */}
          <RB size={[arm + 0.03, 0.035, d * 0.44]} pos={[-(w - arm) / 2, legH + 0.49, 0.06]} r={0.015}>
            <Fabric color="#dfd3c0" coarse />
          </RB>
        </group>
      );
    }
    case "bed": {
      const frameH = 0.28;
      const duvetColor = isWoody(item.material) ? "#e2dad0" : "#d8dce0";
      const throwColor = isWoody(item.material) ? "#b88a68" : "#7e8a88";
      const accentPillowColor = isWoody(item.material) ? "#c8a989" : "#a9b4ad";
      const isSingle = w < 1.2;
      return (
        <group>
          {/* Bed base frame */}
          <RB size={[w, frameH, d]} pos={[0, frameH / 2, 0]} r={0.024}>
            {isWoody(item.material) ? <Wood color={color} /> : <Fabric color={color} />}
          </RB>
          {/* Thick plush hotel-grade white mattress */}
          <RB size={[w - 0.08, 0.23, d - 0.12]} pos={[0, frameH + 0.105, 0.03]} r={0.075}>
            <meshStandardMaterial color="#f8f6f1" roughness={0.96} />
          </RB>
          {/* Main layered duvet + crisp turned-back white top sheet cuff */}
          <RB size={[w - 0.01, 0.085, d * 0.64]} pos={[0, frameH + 0.245, d * 0.16]} r={0.04}>
            <Fabric color={duvetColor} />
          </RB>
          <RB size={[w + 0.005, 0.035, 0.18]} pos={[0, frameH + 0.282, -d * 0.12]} r={0.016}>
            <meshStandardMaterial color="#faf8f4" roughness={0.94} />
          </RB>
          {/* Folded textured throw blanket draped across foot of bed */}
          <RB size={[w + 0.025, 0.045, d * 0.22]} pos={[0, frameH + 0.285, d * 0.34]} r={0.02}>
            <Fabric color={throwColor} coarse />
          </RB>
          {/* Padded upholstered / solid-wood headboard + soft bolster panel */}
          <RB size={[w + 0.05, h, 0.11]} pos={[0, h / 2, -d / 2 + 0.055]} r={0.045}>
            {isWoody(item.material) ? <Wood color={darker(color, 0.92)} /> : <Fabric color={color} />}
          </RB>
          <RB size={[w - 0.06, Math.max(0.32, h - frameH - 0.24), 0.06]} pos={[0, frameH + 0.22 + Math.max(0.32, h - frameH - 0.24) / 2, -d / 2 + 0.12]} r={0.028}>
            <Fabric color="#ebe5da" />
          </RB>
          {/* Sleeping pillows + angled contrasting accent throw pillows */}
          {(isSingle ? [0] : [-1, 1]).map((sx) => (
            <group key={sx}>
              <RB size={[isSingle ? w * 0.62 : w * 0.39, 0.14, 0.36]} pos={[sx * w * 0.225, frameH + 0.275, -d / 2 + 0.34]} r={0.065}>
                <meshStandardMaterial color="#ffffff" roughness={0.95} />
              </RB>
              <group position={[sx * w * 0.21, frameH + 0.32, -d / 2 + 0.5]} rotation={[-0.36, sx * -0.1, 0]}>
                <RB size={[isSingle ? w * 0.42 : w * 0.26, 0.24, 0.1]} pos={[0, 0, 0]} r={0.045}>
                  <Fabric color={accentPillowColor} />
                </RB>
              </group>
            </group>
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
          <RB size={[w, 0.012, d]} pos={[0, 0.008, 0]} r={0.005}>
            <Fabric color={darker(color, 0.92)} coarse />
          </RB>
          <mesh position={[0, 0.0145, 0]} receiveShadow>
            <boxGeometry args={[Math.max(0.2, w - 0.14), 0.003, Math.max(0.2, d - 0.14)]} />
            <Fabric color={color} coarse />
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

/**
 * Item #170: Real 3D WebGL 720° Panorama Glowing Ground Hotspot Rings & Floating Material/Budget Cards.
 */
function PanoramaHotspots3D({
  floorplan,
  room,
  placements,
  catalog,
  finishes,
  surfaceFinishes,
  tiling,
  cabinets,
  lang,
  labels,
  showAnnotations,
  onSelectRoom,
}: {
  floorplan: Floorplan;
  room: Room;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  finishes?: Finishes;
  surfaceFinishes?: SurfaceFinishesState;
  tiling?: TilingSettings;
  cabinets?: CabinetSettings;
  lang: Lang;
  labels: HTMLElement | null;
  showAnnotations: boolean;
  onSelectRoom?: (roomId: string) => void;
}) {
  const graph = useMemo(
    () => buildTourGraph(floorplan, { placements, eyeHeightM: 1.62 }),
    [floorplan, placements],
  );
  const activeNode = graph.nodeById[room.id];

  const annotations = useMemo(() => {
    if (!showAnnotations) return [];
    return buildRoomMaterialAnnotations({
      fp: floorplan,
      roomId: room.id,
      placements,
      catalog,
      finishes,
      surfaceFinishes,
      tiling,
      cabinets,
      eyeHeightM: 1.62,
    });
  }, [showAnnotations, floorplan, room.id, placements, catalog, finishes, surfaceFinishes, tiling, cabinets]);

  const portalRef = useRef<HTMLElement>(labels!);
  portalRef.current = labels!;

  if (!activeNode) return null;

  return (
    <group name="panorama-720-hotspots-3d">
      {activeNode.hotspots.map((hs) => {
        const vx = activeNode.center.x - hs.doorAt.x;
        const vz = activeNode.center.z - hs.doorAt.z;
        const vLen = Math.hypot(vx, vz) || 1;
        const pull = Math.min(0.45, vLen * 0.28);
        const rx = hs.doorAt.x + (vx / vLen) * pull;
        const rz = hs.doorAt.z + (vz / vLen) * pull;
        const labelPrefix = lang === "en" ? "→ Go to " : lang === "ja" ? "→ " : "→ 前往";

        return (
          <group key={hs.id} position={[rx, 0.032, rz]}>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelectRoom?.(hs.toRoomId);
              }}
            >
              <ringGeometry args={[0.24, 0.34, 36]} />
              <meshStandardMaterial
                color="#38BDF8"
                emissive="#0EA5E9"
                emissiveIntensity={1.65}
                transparent
                opacity={0.92}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh
              rotation={[-Math.PI / 2, 0, 0]}
              position={[0, 0.002, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelectRoom?.(hs.toRoomId);
              }}
            >
              <circleGeometry args={[0.22, 32]} />
              <meshStandardMaterial
                color="#E0F2FE"
                emissive="#38BDF8"
                emissiveIntensity={0.95}
                transparent
                opacity={0.48}
                side={THREE.DoubleSide}
              />
            </mesh>
            {labels && (
              <Html position={[0, 0.36, 0]} center portal={portalRef} distanceFactor={5.2} zIndexRange={[20, 0]}>
                <button
                  type="button"
                  className="pano3d-hotspot-pill"
                  data-testid={`tour-3d-hotspot-${hs.toRoomId}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRoom?.(hs.toRoomId);
                  }}
                >
                  <span className="pano3d-hotspot-dot" aria-hidden="true" />
                  <span>{labelPrefix}{hs.toRoomName[lang]}</span>
                </button>
              </Html>
            )}
          </group>
        );
      })}

      {showAnnotations &&
        labels &&
        annotations.map((ann) => (
          <Html
            key={ann.id}
            position={[ann.pos.x, ann.pos.y, ann.pos.z]}
            center
            portal={portalRef}
            distanceFactor={5.5}
            zIndexRange={[18, 0]}
          >
            <div className="pano3d-mat-card" data-testid={`tour-3d-annotation-${ann.category}`}>
              <div className="pano3d-mat-top">
                <i className="pano3d-mat-swatch" style={{ background: ann.swatchHex }} />
                <span className="pano3d-mat-badge">{ann.badge[lang]}</span>
              </div>
              <b>{ann.title[lang]}</b>
              <small>{ann.spec[lang]}</small>
            </div>
          </Html>
        ))}
    </group>
  );
}
