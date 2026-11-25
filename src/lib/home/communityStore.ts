// 从数据库取同楼盘的房屋和各自最近的方案（纯计算在 community.ts）
import { homeDesignsBatch, homesInEstate } from "./store";
import { latestPlan, type EstateMember } from "./community";

export async function estateMembers(estateId: string): Promise<EstateMember[]> {
  const homes = await homesInEstate(estateId);
  const byHome = await homeDesignsBatch(homes.map((h) => h.id));
  return homes.map((home) => ({ home, plan: latestPlan(byHome.get(home.id) ?? []) }));
}

// ---------- 社群画廊（自愿、匿名） ----------
// 业主把自己方案的效果图分享进同楼盘画廊：只出现效果图、户型和取整预算，没有名字、方案 id 或链接。
import { listJobs } from "./aiRender/store"; // Stage 10
import { computeBudget } from "./budget";
import { designFloorplan } from "./floorplan";
import type { Estate } from "./estates";
import type { I18n } from "./types";

export type GalleryEntry = { jobId: string; roomId: string; flatType: I18n | null; fpName: I18n; budgetRounded: number; currency: string; sharedAt: number };

export function galleryEntries(members: EstateMember[], estate: Estate, limit = 6): GalleryEntry[] {
  const out: GalleryEntry[] = [];
  for (const m of members) {
    const d = m.plan;
    if (!d?.gallery) continue;
    const job = listJobs(d.id)
      .filter((j) => j.status === "done" && j.quality !== "panorama")
      .sort((a, b) => (a.quality === b.quality ? b.createdAt - a.createdAt : a.quality === "final" ? -1 : 1))[0];
    if (!job) continue;
    const b = computeBudget(d.placements, d.market, d.quotes);
    const layout = estate.layouts.find((l) => l.floorplanId === d.floorplanId);
    out.push({
      jobId: job.id, roomId: job.roomId,
      flatType: layout?.flatType ?? null, fpName: designFloorplan(d).name,
      budgetRounded: Math.round(b.totalLocal / 500) * 500, currency: b.currency,
      sharedAt: d.gallery.sharedAt,
    });
    if (out.length >= limit) break;
  }
  return out.sort((a, b) => b.sharedAt - a.sharedAt);
}
