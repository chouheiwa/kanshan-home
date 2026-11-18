// 只在 Node 运行时执行：预热 Blender（编译 GPU 内核），让第一张效果图不用等几分钟。
import path from "node:path";
import { warmup } from "./lib/render/jobs";
import { buildRenderScene } from "./lib/render/scene";
import { loadFloorplan } from "./lib/home/floorplan";

if (process.env.RENDER_WARMUP !== "0") {
  const design = { id: "warmup", createdAt: 0, market: "SG", lang: "en" as const, floorplanId: "sg-condo-2br", placements: [], messages: [], notes: [] };
  const living = loadFloorplan(design.floorplanId).rooms.find((r) => r.kind === "living")!.id;
  const scene = buildRenderScene(design, living, "preview", path.join(process.cwd(), "data/renders/_warmup.png"));
  scene.quality = { samples: 8, width: 320, height: 200 };
  warmup(scene);
}
