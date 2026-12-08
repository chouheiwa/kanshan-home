"use client";

import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";

/**
 * Deferred Postprocessing Pipeline (N8AO + SMAA + ACES Filmic + Vignette).
 * Mounted lazily after the first WebGL frame paints so the initial 3D bundle stays lean
 * and Frame 1 renders instantaneously with native ACESFilmicToneMapping.
 */
export default function ScenePostProcessing() {
  const { gl, invalidate } = useThree();

  useLayoutEffect(() => {
    const prev = gl.toneMapping;
    // EffectComposer's ToneMapping pass handles ACES Filmic; disable renderer toneMapping while active.
    gl.toneMapping = THREE.NoToneMapping;
    invalidate();
    return () => {
      gl.toneMapping = prev;
      invalidate();
    };
  }, [gl, invalidate]);

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <N8AO halfRes aoRadius={0.7} distanceFalloff={0.8} intensity={4.5} quality="medium" />
      <SMAA />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.25} darkness={0.28} />
    </EffectComposer>
  );
}
