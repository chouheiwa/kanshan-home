// data/reviews/<id>/ 存運行時生成的審閱；data/demo/<id>/ 是隨倉庫提交的示例
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import type { Review } from "./types";

const ROOT = path.join(process.cwd(), "data");
const DIRS = [path.join(ROOT, "reviews"), path.join(ROOT, "demo")];

export const safeId = (id: string) => /^[a-z0-9-]{1,40}$/.test(id);
export const newId = () => crypto.randomBytes(5).toString("hex");
export const reviewDir = (id: string) => path.join(DIRS[0], id);

export async function findDir(id: string): Promise<string | null> {
  if (!safeId(id)) return null;
  for (const d of DIRS) {
    try {
      await fs.access(path.join(d, id, "review.json"));
      return path.join(d, id);
    } catch {}
  }
  return null;
}

export async function saveReview(r: Review) {
  await fs.mkdir(reviewDir(r.id), { recursive: true });
  await fs.writeFile(path.join(reviewDir(r.id), "review.json"), JSON.stringify(r, null, 2));
}

export async function loadReview(id: string): Promise<Review | null> {
  const dir = await findDir(id);
  return dir ? JSON.parse(await fs.readFile(path.join(dir, "review.json"), "utf8")) : null;
}

export type ReviewMeta = { id: string; title: string; summary: string; risks: number; demo: boolean; createdAt: number };

export async function listReviews(): Promise<ReviewMeta[]> {
  const out: ReviewMeta[] = [];
  for (const d of DIRS) {
    let ids: string[] = [];
    try {
      ids = await fs.readdir(d);
    } catch {
      continue;
    }
    for (const id of ids) {
      try {
        const r: Review = JSON.parse(await fs.readFile(path.join(d, id, "review.json"), "utf8"));
        out.push({
          id,
          title: [r.meta.address, r.meta.area ? `${r.meta.area}㎡` : ""].filter(Boolean).join(" · ") || "報價單",
          summary: r.summary,
          risks: r.risks.length,
          demo: d.endsWith("demo"),
          createdAt: r.createdAt,
        });
      } catch {}
    }
  }
  return out.sort((a, b) => Number(a.demo) - Number(b.demo) || b.createdAt - a.createdAt);
}
