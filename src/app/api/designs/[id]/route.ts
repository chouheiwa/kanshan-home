import { loadDesign, saveDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import { findMarket } from "@/lib/home/markets";
import { listFloorplans } from "@/lib/home/floorplan";
import { DEFAULT_ACCESS, LANGS, type Access, type Lang } from "@/lib/home/types";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ design: d, ...report(d) });
}

/** 用户在界面上切换市场 / 语言 / 户型，或填写入户门和电梯尺寸 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const d = await loadDesign((await ctx.params).id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const body = (await req.json()) as { market?: string; lang?: string; floorplanId?: string; access?: Partial<Access>; placements?: unknown };
  const { market, lang, floorplanId, access } = body;
  if (market && findMarket(market)) d.market = market.toUpperCase();
  if (lang && LANGS.includes(lang as Lang)) d.lang = lang as Lang;
  // 换户型：原来的摆放坐标不再有效，清空摆放（对话记录保留）
  if (floorplanId && floorplanId !== d.floorplanId && listFloorplans().some((f) => f.id === floorplanId)) {
    d.floorplanId = floorplanId;
    d.placements = [];
  }
  if (access) {
    const a = { ...DEFAULT_ACCESS, ...d.access };
    for (const k of Object.keys(DEFAULT_ACCESS) as (keyof Access)[]) {
      const v = Number(access[k]);
      if (Number.isFinite(v) && v > 0.3 && v < 5) a[k] = Math.round(v * 100) / 100;
    }
    d.access = a;
  }
  await saveDesign(d);
  return Response.json({ design: d, ...report(d) });
}
