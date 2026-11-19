// 如视 Work（VR 实景）数据。
// - 与设计户型同一套的样板间（DEMO_WORK）来自 npm 包 @realsee/open-works；
// - 其余公开样板间从如视官方 GitHub 仓库 realsee-developer/dnalogel 的 open-works 目录读取，缓存在 data/realsee-cache（不入库）。
// 注意：公开数据集仅供开发调试，部分样板间的 CDN 资源已下线。
import fs from "node:fs/promises";
import path from "node:path";
import { DEMO_WORK } from "@/lib/home/floorplan";

// 已核实 VR 资源仍可访问的公开样板间
const LIVE: Record<string, string> = {
  "80o024DE2xyva3j5BE": "real/80o024DE2xyva3j5BE",
  "80o2183onbPJ4DwKvy": "real/80o2183onbPJ4DwKvy",
  "81RojBlJQdVTglNNMr": "virtual/81RojBlJQdVTglNNMr",
};
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "work ID is required" }, { status: 400 });
  if (id === DEMO_WORK) {
    const file = path.join(process.cwd(), "node_modules/@realsee/open-works/virtual", DEMO_WORK, "work.json");
    return new Response(await fs.readFile(file), { headers: { "Content-Type": "application/json" } });
  }
  if (!Object.hasOwn(LIVE, id)) return Response.json({ error: "unknown work" }, { status: 404 });
  const rel = LIVE[id];
  const cache = path.join(process.cwd(), "data/realsee-cache", `${id}.json`);
  try {
    return new Response(await fs.readFile(cache), { headers: { "Content-Type": "application/json" } });
  } catch {}
  const res = await fetch(`https://raw.githubusercontent.com/realsee-developer/dnalogel/main/open-works/${rel}/work.json`);
  if (!res.ok) return Response.json({ error: `upstream ${res.status}` }, { status: 502 });
  const body = await res.text();
  await fs.mkdir(path.dirname(cache), { recursive: true });
  await fs.writeFile(cache, body);
  return new Response(body, { headers: { "Content-Type": "application/json" } });
}
