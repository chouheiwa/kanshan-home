"use client";

// True Interactive First-Person Walkthrough Camera Controller inside R3F <Canvas>.
// Supports:
//  - Human eye height (floorElevation + 1.62m), FOV 68 deg, near 0.08
//  - WASD & Arrow keys (2.3 m/s, Shift 3.4 m/s) relative to camera yaw, ignoring text inputs
//  - Left-mouse / touch drag look (360 deg yaw, -65 deg..+75 deg pitch, zero Pointer Lock)
//  - Click / tap on floor (< 5px drag) smooth walk-to with animated #2563EB floor ring indicator
//  - Smooth wall-sliding collision via walkCollision.ts (never clips walls or exits into void)
//  - External spawnRequest (room teleport + smooth ceiling look-up pitch preset)
//  - 60fps virtual D-pad input ref for mobile/touch without React re-renders
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  DEFAULT_WALK_RADIUS_M,
  extractWalkCollisionSegments,
  findRoomAtPoint,
  getRoomInitialYaw,
  getRoomSpawnPoint,
  resolveWalkMovement,
} from "@/lib/home/walkCollision";
import type { CatalogItem, Floorplan, Lang, Placement, Pt } from "@/lib/home/types";

export const FP_EYE_HEIGHT_M = 1.62;
export const FP_FOV_DEG = 68;
export const FP_NEAR_M = 0.08;
export const FP_WALK_SPEED_MPS = 2.3;
export const FP_RUN_SPEED_MPS = 3.4;
export const FP_CEILING_PITCH_RAD = 0.40; // ~23 deg upward look at ceiling, coves & downlights
const MIN_PITCH_RAD = THREE.MathUtils.degToRad(-65);
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(75);
const LOOK_SENSITIVITY_RAD_PER_PX = 0.0046;
const CLICK_MAX_DRAG_PX = 5;

export type WalkSpawnRequest = {
  id: number;
  roomId?: string;
  x?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  ceilingLookUp?: boolean;
  /** Adjust pitch smoothly in-place without changing player position. */
  pitchOnly?: boolean;
};

export type WalkTelemetry = {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  roomId: string | null;
  roomName: string;
  lookingUp: boolean;
};

export type VirtualPadState = {
  forward: number; // -1..1
  strafe: number; // -1..1
};

export type FirstPersonControllerProps = {
  floorplan: Floorplan;
  placements: Placement[];
  catalog: Map<string, CatalogItem>;
  lang: Lang;
  floorElevation?: number;
  spawnRequest?: WalkSpawnRequest | null;
  virtualPadRef?: React.MutableRefObject<VirtualPadState>;
  wakeCanvasRef?: React.MutableRefObject<(() => void) | null>;
  onTelemetry?: (t: WalkTelemetry) => void;
};

function isEditableTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (el.closest?.('[contenteditable="true"], [contenteditable=""]')) return true;
  return false;
}

/** Subtle animated #2563EB floor ring showing click-to-walk destination. */
function WalkTargetRing({ target, elevation }: { target: Pt; elevation: number }) {
  const outerRef = useRef<THREE.Mesh>(null);
  const pulseRef = useRef(0);

  useFrame((state, delta) => {
    const mesh = outerRef.current;
    if (!mesh) return;
    pulseRef.current += Math.min(delta, 0.05) * 4.2;
    const scale = 1 + 0.16 * Math.sin(pulseRef.current);
    mesh.scale.set(scale, scale, 1);
    state.invalidate();
  });

  return (
    <group position={[target.x, elevation + 0.018, target.z]} rotation={[-Math.PI / 2, 0, 0]} name="fp-walk-target-ring">
      <mesh ref={outerRef}>
        <ringGeometry args={[0.17, 0.22, 32]} />
        <meshBasicMaterial color="#2563EB" transparent opacity={0.85} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh>
        <circleGeometry args={[0.075, 24]} />
        <meshBasicMaterial color="#3B82F6" transparent opacity={0.35} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

export function FirstPersonController({
  floorplan,
  placements,
  catalog,
  lang,
  floorElevation = 0,
  spawnRequest,
  virtualPadRef,
  wakeCanvasRef,
  onTelemetry,
}: FirstPersonControllerProps) {
  const { camera, gl, invalidate } = useThree();
  const segments = useMemo(() => extractWalkCollisionSegments(floorplan), [floorplan]);

  const posRef = useRef<Pt>({ x: 0, z: 0 });
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const targetPitchRef = useRef<number | null>(null);
  const initializedRef = useRef(false);
  const lastSpawnIdRef = useRef<number>(-1);

  const keysRef = useRef<Set<string>>(new Set());
  const shiftRef = useRef(false);
  const walkToRef = useRef<Pt | null>(null);
  const stuckTimeRef = useRef(0);
  const [walkMarker, setWalkMarker] = useState<Pt | null>(null);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    totalDist: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    totalDist: 0,
  });

  const lastEmitRef = useRef<{ t: number; x: number; z: number; yaw: number; pitch: number; roomId: string | null }>({
    t: 0,
    x: NaN,
    z: NaN,
    yaw: NaN,
    pitch: NaN,
    roomId: null,
  });

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const floorPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorElevation), [floorElevation]);
  const hitVec = useMemo(() => new THREE.Vector3(), []);

  // Expose invalidate trigger to FirstPersonHUD so mobile D-pad wakes frameloop="demand" immediately
  useEffect(() => {
    if (wakeCanvasRef) wakeCanvasRef.current = () => invalidate();
    return () => {
      if (wakeCanvasRef) wakeCanvasRef.current = null;
    };
  }, [wakeCanvasRef, invalidate]);

  // Configure perspective camera optics for interior first-person walkthrough (FOV 68 deg, near 0.08)
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if ("fov" in cam) {
      cam.fov = FP_FOV_DEG;
      cam.near = FP_NEAR_M;
      cam.updateProjectionMatrix();
    }
    camera.rotation.order = "YXZ";
    invalidate();
  }, [camera, invalidate]);

  const emitTelemetry = (force = false) => {
    if (!onTelemetry) return;
    const now = performance.now();
    const pos = posRef.current;
    const yaw = yawRef.current;
    const pitch = pitchRef.current;
    const room = findRoomAtPoint(pos.x, pos.z, floorplan.rooms);
    const roomId = room?.id ?? null;
    const last = lastEmitRef.current;
    const moved = Math.hypot(pos.x - last.x, pos.z - last.z) > 0.025;
    const turned = Math.abs(yaw - last.yaw) > 0.025 || Math.abs(pitch - last.pitch) > 0.025;
    const roomChanged = roomId !== last.roomId;

    if (!force && !roomChanged && now - last.t < 60) return;
    if (!force && !roomChanged && !moved && !turned) return;

    lastEmitRef.current = { t: now, x: pos.x, z: pos.z, yaw, pitch, roomId };
    onTelemetry({
      x: pos.x,
      z: pos.z,
      yaw,
      pitch,
      roomId,
      roomName: room ? room.name[lang] : "",
      lookingUp: pitch > 0.22,
    });
  };

  // Apply initial spawn and any subsequent spawnRequest (room teleport / ceiling look-up / pitch toggle)
  useEffect(() => {
    const req = spawnRequest;
    const isNewReq = req != null && req.id !== lastSpawnIdRef.current;
    if (!isNewReq && initializedRef.current) return;

    if (req) lastSpawnIdRef.current = req.id;

    if (req?.pitchOnly && initializedRef.current) {
      const nextPitch = req.ceilingLookUp
        ? FP_CEILING_PITCH_RAD
        : req.pitch !== undefined
        ? THREE.MathUtils.clamp(req.pitch, MIN_PITCH_RAD, MAX_PITCH_RAD)
        : 0;
      targetPitchRef.current = nextPitch;
      invalidate();
      return;
    }

    const defaultRoom =
      (req?.roomId ? floorplan.rooms.find((r) => r.id === req.roomId) : undefined) ??
      floorplan.rooms.find((r) => r.kind === "living") ??
      floorplan.rooms[0];

    let nextPos: Pt = { x: 0, z: 0 };
    let nextYaw = 0;
    if (req?.x !== undefined && req?.z !== undefined) {
      nextPos = { x: req.x, z: req.z };
      nextYaw = req.yaw ?? yawRef.current;
    } else if (defaultRoom) {
      nextPos = getRoomSpawnPoint(defaultRoom, {
        placements,
        catalog,
        segments,
        radius: DEFAULT_WALK_RADIUS_M,
      });
      nextYaw = req?.yaw ?? getRoomInitialYaw(defaultRoom, nextPos);
    }

    posRef.current = nextPos;
    yawRef.current = nextYaw;
    if (req?.ceilingLookUp) {
      // Start near level if already initialized or tilt cleanly upward into ceiling
      if (!initializedRef.current) pitchRef.current = 0.08;
      targetPitchRef.current = req.pitch ?? FP_CEILING_PITCH_RAD;
    } else if (req?.pitch !== undefined) {
      pitchRef.current = THREE.MathUtils.clamp(req.pitch, MIN_PITCH_RAD, MAX_PITCH_RAD);
      targetPitchRef.current = null;
    } else {
      pitchRef.current = 0;
      targetPitchRef.current = null;
    }

    walkToRef.current = null;
    setWalkMarker(null);
    initializedRef.current = true;

    camera.position.set(posRef.current.x, floorElevation + FP_EYE_HEIGHT_M, posRef.current.z);
    camera.rotation.set(pitchRef.current, yawRef.current, 0, "YXZ");
    emitTelemetry(true);
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spawnRequest, floorplan, floorElevation]);

  // Keyboard listener (WASD + Arrow keys + Shift), strictly ignoring focused form inputs
  useEffect(() => {
    const normalizeKey = (code: string, key: string): string | null => {
      if (code === "KeyW" || key === "ArrowUp") return "forward";
      if (code === "KeyS" || key === "ArrowDown") return "backward";
      if (code === "KeyA" || key === "ArrowLeft") return "left";
      if (code === "KeyD" || key === "ArrowRight") return "right";
      return null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Shift") {
        shiftRef.current = true;
        return;
      }
      const action = normalizeKey(e.code, e.key);
      if (!action) return;
      e.preventDefault();
      keysRef.current.add(action);
      // Manual keyboard move cancels any active click-to-walk target
      if (walkToRef.current) {
        walkToRef.current = null;
        setWalkMarker(null);
      }
      invalidate();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        shiftRef.current = false;
        return;
      }
      const action = normalizeKey(e.code, e.key);
      if (action) keysRef.current.delete(action);
    };

    const onBlur = () => {
      keysRef.current.clear();
      shiftRef.current = false;
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [invalidate]);

  // Left-mouse / touch drag look + short click (<5px drag) click-to-walk on floor
  useEffect(() => {
    const dom = gl.domElement;
    const prevCursor = dom.style.cursor;
    dom.style.cursor = "grab";

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        totalDist: 0,
      };
      dom.style.cursor = "grabbing";
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d.active || d.pointerId !== e.pointerId) return;
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.totalDist += Math.hypot(dx, dy);

      if (d.totalDist >= 2) {
        // Dragging right rotates view right (natural panorama/Kujiale drag feel)
        yawRef.current += dx * LOOK_SENSITIVITY_RAD_PER_PX;
        pitchRef.current = THREE.MathUtils.clamp(
          pitchRef.current + dy * LOOK_SENSITIVITY_RAD_PER_PX,
          MIN_PITCH_RAD,
          MAX_PITCH_RAD,
        );
        targetPitchRef.current = null;
        invalidate();
      }
    };

    const finishPointer = (e: PointerEvent, allowClickToWalk: boolean) => {
      const d = dragRef.current;
      if (!d.active || d.pointerId !== e.pointerId) return;
      d.active = false;
      dom.style.cursor = "grab";
      try {
        if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }

      if (allowClickToWalk && d.totalDist < CLICK_MAX_DRAG_PX) {
        const rect = dom.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
          if (raycaster.ray.intersectPlane(floorPlane, hitVec)) {
            const targetPt: Pt = { x: hitVec.x, z: hitVec.z };
            const distFromPlayer = Math.hypot(targetPt.x - posRef.current.x, targetPt.z - posRef.current.z);
            if (distFromPlayer > 0.18 && distFromPlayer < 35 && findRoomAtPoint(targetPt.x, targetPt.z, floorplan.rooms)) {
              walkToRef.current = targetPt;
              stuckTimeRef.current = 0;
              setWalkMarker(targetPt);
              invalidate();
            }
          }
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, true);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, false);

    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerCancel);

    return () => {
      dom.style.cursor = prevCursor;
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [gl, camera, floorPlane, floorplan.rooms, raycaster, hitVec, invalidate]);

  // 60fps movement + collision + smooth pitch tween loop (wakes demand frameloop only while active)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    let active = false;

    // 1. Smooth pitch tween (e.g., ceiling look-up / level-view toggle)
    if (targetPitchRef.current !== null) {
      const diff = targetPitchRef.current - pitchRef.current;
      if (Math.abs(diff) < 0.004) {
        pitchRef.current = targetPitchRef.current;
        targetPitchRef.current = null;
      } else {
        pitchRef.current += diff * Math.min(1, dt * 8.5);
        active = true;
      }
    }

    // 2. Gather directional input from keyboard + mobile virtual pad
    const keys = keysRef.current;
    const pad = virtualPadRef?.current;
    let moveForward = (keys.has("forward") ? 1 : 0) - (keys.has("backward") ? 1 : 0);
    let moveStrafe = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
    if (pad) {
      if (Math.abs(pad.forward) > 0.01) moveForward += pad.forward;
      if (Math.abs(pad.strafe) > 0.01) moveStrafe += pad.strafe;
    }

    const inputMag = Math.hypot(moveForward, moveStrafe);
    if (inputMag > 0.01) {
      // Cancel click-to-walk when manual pad/keyboard drives movement
      if (walkToRef.current) {
        walkToRef.current = null;
        setWalkMarker(null);
      }
      const normF = moveForward / Math.max(1, inputMag);
      const normS = moveStrafe / Math.max(1, inputMag);
      const speed = shiftRef.current ? FP_RUN_SPEED_MPS : FP_WALK_SPEED_MPS;
      const yaw = yawRef.current;
      // Three.js YXZ forward = (-sin(yaw), -cos(yaw)), right = (cos(yaw), -sin(yaw))
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const desired: Pt = {
        x: posRef.current.x + (fx * normF + rx * normS) * speed * dt,
        z: posRef.current.z + (fz * normF + rz * normS) * speed * dt,
      };
      posRef.current = resolveWalkMovement(posRef.current, desired, segments, DEFAULT_WALK_RADIUS_M);
      active = true;
    } else if (walkToRef.current) {
      // 3. Smooth click-to-walk toward floor ring target
      const target = walkToRef.current;
      const dx = target.x - posRef.current.x;
      const dz = target.z - posRef.current.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.12) {
        walkToRef.current = null;
        setWalkMarker(null);
      } else {
        const step = Math.min(dist, FP_WALK_SPEED_MPS * dt);
        const desired: Pt = {
          x: posRef.current.x + (dx / dist) * step,
          z: posRef.current.z + (dz / dist) * step,
        };
        const prev = posRef.current;
        const next = resolveWalkMovement(prev, desired, segments, DEFAULT_WALK_RADIUS_M);
        const progress = Math.hypot(next.x - prev.x, next.z - prev.z);
        posRef.current = next;
        if (progress < step * 0.12) {
          stuckTimeRef.current += dt;
          if (stuckTimeRef.current > 0.35) {
            walkToRef.current = null;
            setWalkMarker(null);
          }
        } else {
          stuckTimeRef.current = 0;
        }
        active = true;
      }
    }

    camera.position.set(posRef.current.x, floorElevation + FP_EYE_HEIGHT_M, posRef.current.z);
    camera.rotation.set(pitchRef.current, yawRef.current, 0, "YXZ");

    emitTelemetry(false);

    if (active || dragRef.current.active) {
      state.invalidate();
    }
  });

  return walkMarker ? <WalkTargetRing target={walkMarker} elevation={floorElevation} /> : null;
}

export default FirstPersonController;
