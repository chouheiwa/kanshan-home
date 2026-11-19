// 设计会话存储：data/designs/<id>.json
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { DEFAULT_FLOORPLAN } from "./floorplan";
import type { Design, ImportedFloorplan, Lang } from "./types";

const DIR = path.join(process.cwd(), "data/designs");
const safe = (id: string) => /^[a-z0-9]{6,20}$/.test(id);

export async function createDesign(market: string, lang: Lang, floorplanId: string | null = DEFAULT_FLOORPLAN, importedFloorplan?: ImportedFloorplan): Promise<Design> {
  const d: Design = { id: crypto.randomBytes(10).toString("hex"), createdAt: Date.now(), market, lang, floorplanId: importedFloorplan?.id ?? floorplanId ?? undefined, awaitingFloorplan: floorplanId === null && !importedFloorplan ? true : undefined, importedFloorplan, placements: [], messages: [], notes: [] };
  await saveDesign(d);
  return d;
}

export async function saveDesign(d: Design) {
  await fs.mkdir(DIR, { recursive: true });
  const file = path.join(DIR, `${d.id}.json`);
  const temporary = path.join(DIR, `.${d.id}-${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, JSON.stringify(d, null, 2), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

export async function loadDesign(id: string): Promise<Design | null> {
  if (!safe(id)) return null;
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
}

// Serializes edits to the same design within the server, including streamed agent turns.
const processState = globalThis as typeof globalThis & { kanshanDesignWrites?: Map<string, Promise<Design | null>> };
const writes = (processState.kanshanDesignWrites ??= new Map());

export async function updateDesign(id: string, change: (design: Design) => Design | Promise<Design>): Promise<Design | null> {
  const previous = writes.get(id);
  const update = (async () => {
    await previous?.catch(() => {});
    const current = await loadDesign(id);
    if (!current) return null;
    const next = await change(current);
    await saveDesign(next);
    return next;
  })();
  writes.set(id, update);
  try {
    return await update;
  } finally {
    if (writes.get(id) === update) writes.delete(id);
  }
}
