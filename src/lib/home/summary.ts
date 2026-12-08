// 房屋列表 / 房屋页用的摘要：不带对话全文和导入户型原图，只带卡片需要的数字。
import { report } from "./budget";
import { loadFloorplan } from "./floorplan";
import { listJobs } from "./aiRender/store"; // Stage 10
import { unitsOf } from "./units";
import type { Design, Home, Room, Units } from "./types";

export type PlanSummary = {
  id: string;
  title?: string;
  createdAt: number;
  updatedAt: number;
  items: number;
  messages: number;
  totalLocal: number;
  currency: string;
  risks: number;
  warns: number;
  cover?: string;
};

export type PlanOutline = { rooms: { kind: Room["kind"]; polygon: [number, number][] }[]; bounds: { minX: number; maxX: number; minZ: number; maxZ: number }; area: number };

export type HomeSummary = {
  id: string;
  name: string;
  market: string;
  units: Units;
  createdAt: number;
  updatedAt: number;
  awaitingFloorplan: boolean;
  planName?: Record<string, string>;
  rooms: number;
  bedrooms: number;
  outline?: PlanOutline;
  access?: Home["access"];
  north?: number;
  cover?: string;
  isDemo?: boolean;
  plans: PlanSummary[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function coverFor(designId: string): string | undefined {
  const job = listJobs(designId).find((j) => j.status === "done" && j.quality !== "panorama");
  return job ? (job.cdnUrl || `/api/renders/${job.id}/image`) : undefined;
}

export function planSummary(d: Design): PlanSummary {
  const { budget, compliance } = report(d);
  return {
    id: d.id, title: d.title, createdAt: d.createdAt, updatedAt: d.updatedAt ?? d.createdAt,
    items: d.placements.length, messages: d.messages.length,
    totalLocal: budget.totalLocal, currency: budget.currency,
    risks: compliance.filter((c) => c.level === "risk").length, warns: compliance.filter((c) => c.level === "warn").length,
    cover: coverFor(d.id),
  };
}

export function homeSummary(home: Home, designs: Design[]): HomeSummary {
  const plans = designs.map(planSummary);
  const fp = home.awaitingFloorplan ? null : home.importedFloorplan ?? loadFloorplan(home.floorplanId);
  const latest = [...plans].sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    id: home.id, name: home.name, market: home.market, units: unitsOf(home), createdAt: home.createdAt,
    updatedAt: Math.max(home.updatedAt ?? home.createdAt, ...plans.map((p) => p.updatedAt)),
    awaitingFloorplan: !fp,
    planName: fp?.name,
    rooms: fp?.rooms.length ?? 0,
    bedrooms: fp?.rooms.filter((r) => r.kind === "bedroom").length ?? 0,
    outline: fp ? { rooms: fp.rooms.map((r) => ({ kind: r.kind, polygon: r.polygon.map((p) => [r2(p.x), r2(p.z)] as [number, number]) })), bounds: fp.bounds, area: Math.round(fp.rooms.reduce((s, r) => s + r.area, 0)) } : undefined,
    access: home.access,
    ...(home.north !== undefined ? { north: home.north } : {}),
    cover: latest.find((p) => p.cover)?.cover,
    ...(home.isDemo ? { isDemo: true } : {}),
    plans,
  };
}
