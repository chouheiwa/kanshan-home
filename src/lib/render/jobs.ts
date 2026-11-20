// 后端效果图任务队列：每个任务把设计导出成 scene.json，交给 Blender（Cycles）无界面渲染。
// 单并发（一张 GPU），任务状态放内存；同一份场景的结果按内容哈希缓存到 data/renders/。
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Design } from "../home/types";
import { buildRenderScene, type RenderQuality } from "./scene";

export type RenderJob = {
  id: string;
  designId: string;
  roomId: string;
  quality: RenderQuality;
  status: "queued" | "running" | "done" | "error";
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** 预计耗时（秒），按同档位最近一次实际耗时估计 */
  etaSec: number;
  cached?: boolean;
  error?: string;
};

const ROOT = process.cwd();
const outDir = () => process.env.KANSHAN_RENDERS || path.join(ROOT, "data/renders");
const SCRIPT = path.join(ROOT, "render/render_scene.py");
const BLENDER = process.env.BLENDER_BIN || "/Applications/Blender.app/Contents/MacOS/Blender";
const TIMEOUT_MS = 10 * 60 * 1000;

type Store = { jobs: Map<string, RenderJob>; queue: string[]; running: boolean; last: Record<RenderQuality, number> };
// 挂在 globalThis 上，开发模式热更新时不丢任务
const g = globalThis as unknown as { __renderStore?: Store; __renderWarm?: boolean };
const store: Store = (g.__renderStore ??= { jobs: new Map(), queue: [], running: false, last: { preview: 20, final: 60, panorama: 55 } });

export const imagePath = (jobId: string) => path.join(outDir(), `${jobId}.png`);

const metaPath = (jobId: string) => path.join(outDir(), `${jobId}.meta.json`);

/** 渲染完成的任务写一份元数据到磁盘，服务重启后导出页仍能找到这张图 */
function persist(job: RenderJob) {
  try {
    fs.writeFileSync(metaPath(job.id), JSON.stringify(job));
  } catch {}
}

export function getJob(id: string) {
  const mem = store.jobs.get(id);
  if (mem) return mem;
  try {
    const j = JSON.parse(fs.readFileSync(metaPath(id), "utf8")) as RenderJob;
    if (fs.existsSync(imagePath(id))) return j;
  } catch {}
  return null;
}

export function listJobs(designId: string) {
  const out = new Map<string, RenderJob>();
  try {
    for (const f of fs.readdirSync(outDir())) {
      if (!f.endsWith(".meta.json")) continue;
      const j = getJob(f.slice(0, -".meta.json".length));
      if (j?.designId === designId) out.set(j.id, j);
    }
  } catch {}
  for (const j of store.jobs.values()) if (j.designId === designId) out.set(j.id, j);
  return [...out.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function queuePosition(id: string) {
  return store.queue.indexOf(id);
}

export function blenderAvailable() {
  return fs.existsSync(BLENDER);
}

export function submitRender(design: Design, roomId: string, quality: RenderQuality): RenderJob {
  fs.mkdirSync(outDir(), { recursive: true });
  // 任务 id = 场景内容哈希：摆放没变就直接复用上一张图
  const probe = buildRenderScene(design, roomId, quality, "");
  // 渲染脚本本身也算进哈希：脚本改了，旧图自动失效
  const id = crypto.createHash("sha1").update(design.id).update(JSON.stringify(probe)).update(fs.readFileSync(SCRIPT)).digest("hex").slice(0, 16);
  const existing = store.jobs.get(id);
  if (existing && existing.status !== "error") return existing;
  const job: RenderJob = { id, designId: design.id, roomId, quality, status: "queued", createdAt: Date.now(), etaSec: store.last[quality] ?? 55 };
  if (fs.existsSync(imagePath(id))) {
    Object.assign(job, { status: "done", startedAt: job.createdAt, finishedAt: job.createdAt, cached: true });
    store.jobs.set(id, job);
    if (!fs.existsSync(metaPath(id))) persist(job);
    return job;
  }
  store.jobs.set(id, job);
  fs.writeFileSync(path.join(outDir(), `${id}.json`), JSON.stringify(buildRenderScene(design, roomId, quality, imagePath(id))));
  store.queue.push(id);
  pump();
  return job;
}

/** 服务启动时先用很低的采样跑一张小图：Blender 首次运行要编译 GPU 内核（约 4 分钟），提前做掉，演示时第一张图就快 */
export function warmup(scene: object) {
  if (g.__renderWarm || !blenderAvailable()) return;
  g.__renderWarm = true;
  fs.mkdirSync(outDir(), { recursive: true });
  const file = path.join(outDir(), "_warmup.json");
  fs.writeFileSync(file, JSON.stringify(scene));
  store.running = true;
  const started = Date.now();
  const child = spawn(BLENDER, ["-b", "--factory-startup", "-P", SCRIPT, "--", file], { stdio: "ignore" });
  const done = () => {
    store.running = false;
    console.log(`[render] warm-up finished in ${Math.round((Date.now() - started) / 1000)}s`);
    pump();
  };
  child.on("error", done);
  child.on("close", done);
}

function pump() {
  if (store.running) return;
  const id = store.queue.shift();
  if (!id) return;
  const job = store.jobs.get(id);
  if (!job) return pump();
  store.running = true;
  job.status = "running";
  job.startedAt = Date.now();
  const sceneFile = path.join(outDir(), `${id}.json`);
  const child = spawn(BLENDER, ["-b", "--factory-startup", "-P", SCRIPT, "--", sceneFile], { stdio: ["ignore", "pipe", "pipe"] });
  let tail = "";
  const keep = (b: Buffer) => {
    tail = (tail + b.toString()).slice(-4000);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  const timer = setTimeout(() => child.kill("SIGKILL"), TIMEOUT_MS);
  const finish = (err?: string) => {
    clearTimeout(timer);
    job.finishedAt = Date.now();
    if (!err && fs.existsSync(imagePath(id))) {
      job.status = "done";
      persist(job);
      store.last[job.quality] = Math.round((job.finishedAt - (job.startedAt ?? job.finishedAt)) / 1000);
    } else {
      job.status = "error";
      job.error = err || tail.split("\n").filter((l) => /Error|Traceback|kanshan/.test(l)).slice(-5).join("\n") || "render failed";
    }
    try {
      fs.unlinkSync(sceneFile);
    } catch {}
    store.running = false;
    pump();
  };
  child.on("error", (e) => finish(`cannot start Blender: ${e.message}`));
  child.on("close", (code) => finish(code === 0 ? undefined : `Blender exited with ${code}\n${tail.slice(-800)}`));
}
