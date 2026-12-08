"use client";
// 开发用：预览 public/models 里的模型，检查外观和朝向（红色箭头 = +z，即家具应该朝向的正面）
import { Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Environment, Lightformer, OrbitControls, Text, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { resolvePublicAssetUrl } from "@/lib/home/assetUrl";

const configureGltfLoader: NonNullable<Parameters<typeof useGLTF>[3]> = (loader) => {
  loader.setCrossOrigin("anonymous");
};

const ALL = ["modern_wooden_cabinet", "coffee_table_round_01", "dining_chair_02", "modern_arm_chair_01", "Shelf_01"];

const IDS = typeof window !== "undefined" && new URLSearchParams(location.search).get("ids") ? new URLSearchParams(location.search).get("ids")!.split(",") : ALL;

function Model({ id, x, z }: { id: string; x: number; z: number }) {
  const { scene } = useGLTF(resolvePublicAssetUrl(`/models/${id}/model.glb`), true, true, configureGltfLoader);
  const { obj, size } = useMemo(() => {
    const o = scene.clone(true);
    const b = new THREE.Box3().setFromObject(o);
    const s = b.getSize(new THREE.Vector3());
    const c = b.getCenter(new THREE.Vector3());
    o.position.set(-c.x, -b.min.y, -c.z);
    (window as unknown as { __sizes?: Record<string, number[]> }).__sizes = { ...((window as unknown as { __sizes?: Record<string, number[]> }).__sizes ?? {}), [id]: [s.x, s.z, s.y].map((v) => Math.round(v * 100) / 100) };
    return { obj: o, size: s };
  }, [scene, id]);
  const k = 1.4 / Math.max(size.x, size.z, size.y);
  return (
    <group position={[x, 0, z]}>
      <group scale={k}>
        <primitive object={obj} />
      </group>
      <arrowHelper args={[new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.02, 0), 1, 0xff0000]} />
      <Text position={[0, 0.02, -1]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.12} color="#222">
        {`${id}  ${size.x.toFixed(2)}×${size.z.toFixed(2)}×${size.y.toFixed(2)}`}
      </Text>
    </group>
  );
}

export default function DevModelsClient() {
  return (
    <div style={{ height: "100vh" }}>
      <Canvas camera={{ position: IDS.length > 6 ? [6, 14, 16] : [0, 3.2, 6], fov: 45 }}>
        <color attach="background" args={["#eeeae3"]} />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={1.8} position={[0, 8, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 14, 1]} color="#f8fafc" />
          <Lightformer form="rect" intensity={2.2} position={[8, 4, 6]} rotation={[0, -Math.PI / 4, 0]} scale={[8, 6, 1]} color="#fff5e6" />
          <Lightformer form="rect" intensity={1.1} position={[-8, 3, -4]} rotation={[0, Math.PI / 3, 0]} scale={[8, 6, 1]} color="#dbeafe" />
        </Environment>
        <Suspense fallback={null}>
          {IDS.map((id, i) => (
            <Model key={id} id={id} x={(i % 6) * 2.6 - (Math.min(IDS.length, 6) - 1) * 1.3} z={Math.floor(i / 6) * 3 - 4} />
          ))}
        </Suspense>
        <OrbitControls />
      </Canvas>
    </div>
  );
}
