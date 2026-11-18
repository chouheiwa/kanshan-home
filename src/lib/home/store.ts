// 设计会话存储：data/designs/<id>.json
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_FLOORPLAN } from "./floorplan";
import type { Design, Lang } from "./types";

const DIR = path.join(process.cwd(), "data/designs");
const safe = (id: string) => /^[a-z0-9]{6,20}$/.test(id);

export async function createDesign(market: string, lang: Lang, floorplanId = DEFAULT_FLOORPLAN): Promise<Design> {
  const d: Design = { id: crypto.randomBytes(5).toString("hex"), createdAt: Date.now(), market, lang, floorplanId, placements: [], messages: [], notes: [] };
  await saveDesign(d);
  return d;
}

export async function saveDesign(d: Design) {
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(path.join(DIR, `${d.id}.json`), JSON.stringify(d, null, 2));
}

export async function loadDesign(id: string): Promise<Design | null> {
  if (!safe(id)) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}
