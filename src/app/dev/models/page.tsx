// 内部 3D 模型调试页：生产环境严格返回 404，防止内部开发路由线上裸露。
import { notFound } from "next/navigation";
import DevModelsClient from "./DevModelsClient";

export const dynamic = "force-dynamic";

export function isDevModelsAllowed(nodeEnv: string | undefined = process.env.NODE_ENV): boolean {
  return nodeEnv !== "production";
}

export default function Page() {
  if (!isDevModelsAllowed()) notFound();
  return <DevModelsClient />;
}
