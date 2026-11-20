// 工厂匿名评价：采用过某厂报价的方案才能评该厂，每方案每厂一条。
// 社群页和询价单卡片显示聚合口碑（平均分、标签计数、最新留言），不出现户名、方案 id。
import crypto from "node:crypto";
import { db } from "../db";
import { findItem } from "./catalog";
import { REVIEW_TAGS, type ReviewTag } from "./reviewTags";
import { loadDesign } from "./store";
import type { Design } from "./types";

export { REVIEW_TAGS, type ReviewTag } from "./reviewTags";
export type FactoryStats = {
  factory: string;
  count: number;
  avg: number;
  tags: { tag: ReviewTag; n: number }[];
  comments: { text: string; rating: number; at: number }[];
};

export const hasAcceptedQuote = (d: Design, factory: string) => d.quotes?.some((q) => q.factory === factory && q.accepted) ?? false;

export class ReviewError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function submitReview(designId: string, factory: string, rating: number, tags: unknown, comment: unknown): Promise<{ ok: true }> {
  const d = await loadDesign(designId);
  if (!d) throw new ReviewError("not found", 404);
  if (!hasAcceptedQuote(d, factory)) throw new ReviewError("Accept a quote from this factory before reviewing it.", 403);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ReviewError("Rating must be 1–5.", 400);
  const cleanTags = [...new Set(Array.isArray(tags) ? tags.filter((t): t is ReviewTag => REVIEW_TAGS.includes(t as ReviewTag)) : [])].slice(0, 5);
  const text = typeof comment === "string" ? comment.trim().slice(0, 200) : "";
  const existing = db().prepare("SELECT id FROM factory_reviews WHERE factory = ? AND design_id = ?").get(factory, designId);
  if (existing) throw new ReviewError("This plan already reviewed this factory.", 409);
  db().prepare("INSERT INTO factory_reviews (id, factory, design_id, rating, tags, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(crypto.randomBytes(8).toString("hex"), factory, designId, rating, JSON.stringify(cleanTags), text, Date.now());
  return { ok: true };
}

export function factoryStats(factory: string): FactoryStats | null {
  const rows = db().prepare("SELECT rating, tags, comment, created_at FROM factory_reviews WHERE factory = ? ORDER BY created_at DESC").all(factory);
  if (!rows.length) return null;
  const tagCount = new Map<ReviewTag, number>();
  let sum = 0;
  for (const r of rows) {
    sum += Number(r.rating);
    for (const t of JSON.parse(String(r.tags)) as ReviewTag[]) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  }
  return {
    factory,
    count: rows.length,
    avg: Math.round((sum / rows.length) * 10) / 10,
    tags: [...tagCount.entries()].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n),
    comments: rows.filter((r) => String(r.comment)).slice(0, 5).map((r) => ({ text: String(r.comment), rating: Number(r.rating), at: Number(r.created_at) })),
  };
}

/** 社群成员用过的工厂：已采用报价的厂 + 方案里家具的产地厂 */
export function memberFactories(plans: (Design | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const d of plans) {
    if (!d) continue;
    for (const q of d.quotes ?? []) if (q.accepted) out.add(q.factory);
    for (const p of d.placements) {
      const it = findItem(p.itemId);
      if (it) out.add(it.factory);
    }
  }
  return [...out];
}