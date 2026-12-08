"use client";

import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

export type MepGhostState = {
  xrayGhost: boolean;
  rawXrayMode: boolean;
  ghostOpacity: number;
};

export const MepGhostContext = createContext<MepGhostState>({
  xrayGhost: false,
  rawXrayMode: false,
  ghostOpacity: 0.18,
});

export function useMepGhost(): MepGhostState {
  return useContext(MepGhostContext);
}

type SavedMatState = {
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  wireframe: boolean;
};

const NOOP_RAYCAST: THREE.Object3D["raycast"] = () => {};

/**
 * Cleanly ghosts furniture, cabinets, and ceilings in X-Ray mode.
 * Extracted from MepOverlay3D.tsx so the 3,400-line MEP 3D mesh renderer can be lazy-loaded on demand.
 */
export function XrayGhostWrapper({
  active,
  opacity = 0.18,
  disableRaycast = false,
  wireframe = false,
  children,
}: {
  active: boolean;
  opacity?: number;
  disableRaycast?: boolean;
  wireframe?: boolean;
  children: ReactNode;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const savedMats = useRef<WeakMap<THREE.Material, SavedMatState>>(new WeakMap());
  const savedShadows = useRef<WeakMap<THREE.Object3D, boolean>>(new WeakMap());
  const savedRaycasts = useRef<WeakMap<THREE.Object3D, THREE.Object3D["raycast"]>>(new WeakMap());
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const grp = groupRef.current;
    if (!grp) return;

    const applyToMaterial = (mat: THREE.Material) => {
      const m = mat as THREE.MeshStandardMaterial;
      if (active) {
        if (!savedMats.current.has(mat)) {
          savedMats.current.set(mat, {
            transparent: Boolean(m.transparent),
            opacity: typeof m.opacity === "number" ? m.opacity : 1,
            depthWrite: m.depthWrite !== undefined ? Boolean(m.depthWrite) : true,
            wireframe: Boolean(m.wireframe),
          });
        }
        const orig = savedMats.current.get(mat)!;
        m.transparent = true;
        m.opacity = Math.min(orig.opacity, opacity);
        m.depthWrite = false;
        if ("wireframe" in m) m.wireframe = wireframe ? true : orig.wireframe;
        m.needsUpdate = true;
      } else {
        const orig = savedMats.current.get(mat);
        if (orig) {
          m.transparent = orig.transparent;
          m.opacity = orig.opacity;
          m.depthWrite = orig.depthWrite;
          if ("wireframe" in m) m.wireframe = orig.wireframe;
          m.needsUpdate = true;
          savedMats.current.delete(mat);
        }
      }
    };

    grp.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (active) {
        if (!savedShadows.current.has(obj)) savedShadows.current.set(obj, mesh.castShadow);
        mesh.castShadow = false;
        if (disableRaycast) {
          if (!savedRaycasts.current.has(obj)) savedRaycasts.current.set(obj, obj.raycast);
          obj.raycast = NOOP_RAYCAST;
        } else if (savedRaycasts.current.has(obj)) {
          obj.raycast = savedRaycasts.current.get(obj)!;
          savedRaycasts.current.delete(obj);
        }
      } else {
        if (savedShadows.current.has(obj)) {
          mesh.castShadow = savedShadows.current.get(obj)!;
          savedShadows.current.delete(obj);
        }
        if (savedRaycasts.current.has(obj)) {
          obj.raycast = savedRaycasts.current.get(obj)!;
          savedRaycasts.current.delete(obj);
        }
      }
      if (Array.isArray(mesh.material)) {
        for (const mat of mesh.material) applyToMaterial(mat);
      } else {
        applyToMaterial(mesh.material);
      }
    });
    invalidate();
  }, [active, opacity, disableRaycast, wireframe, children, invalidate]);

  return <group ref={groupRef}>{children}</group>;
}
