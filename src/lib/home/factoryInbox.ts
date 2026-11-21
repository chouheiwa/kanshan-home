// 工厂工作台（纯计算）：把业主发给这家工厂的询价单整理成「收件箱」，再做一份海外需求洞察。
// 给工厂看的只有询价需要的信息：目的地、楼盘名、型号数量、目标价、交期、需求要点；
// 不出现方案 id、户型、业主姓名或联系方式。需求要点由程序从方案里推出来，不经过大模型。
import { findItem } from "./catalog";
import { groupRfqs, type GroupMember, type GroupOrder, groupStatus } from "./groupOrder";
import { findMarket, CN_NAME } from "./markets";
import { buildRfqs, materialCN, targetPrice, type RfqLine } from "./rfq";
import { buildTimeline } from "./timeline";
import type { Design } from "./types";

export type InboxStatus = "new" | "quoted" | "accepted";

export type InboxRfq = {
  no: string;
  token: string; // 回价链接 /q/<token>
  issuedAt: number;
  market: string;
  dest: string;
  estate?: string;
  qty: number;
  lines: { id: string; nameCN: string; qty: number; target: number; size: string; material: string }[];
  targetCny: number;
  leadDays: number;
  /** 按业主入住日倒排：最晚下定金、最晚交到集货仓；没填入住日时没有 */
  latestDeposit?: string;
  latestWarehouse?: string;
  urgency: "late" | "tight" | "ok" | "open";
  tags: string[];
  status: InboxStatus;
  quote?: { totalCny: number; leadDays?: number; at: number };
};

export type InboxSource = { design: Design; rfqNo: string; token: string; issuedAt: number; estate?: string; group?: { households: number; cutoff: string } };

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const lineValue = (lines: Pick<RfqLine, "qty" | "target">[]) => lines.reduce((s, l) => s + l.qty * l.target, 0);

/** 工厂名去掉示意标记，和询价单上的写法一致 */
export const factoryName = (raw: string) => raw.replace(" (sample)", "");

/** 目录里的全部工厂（去重），带城市和款数 */
export function catalogFactories(catalog: { factory: string; city: string }[]): { factory: string; city: string; items: number }[] {
  const out = new Map<string, { factory: string; city: string; items: number }>();
  for (const it of catalog) {
    const name = factoryName(it.factory);
    const row = out.get(name) ?? { factory: name, city: it.city, items: 0 };
    row.items++;
    out.set(name, row);
  }
  return [...out.values()];
}

/** 从方案推出给工厂看的需求要点 */
function tagsFor(d: Design, lines: RfqLine[], requirements: string[], group?: InboxSource["group"]): string[] {
  const m = findMarket(d.market)!;
  const tags: string[] = [];
  if (group) tags.push(`同楼盘拼单 ${group.households} 户`);
  if (lines.some((l) => l.item.electric)) tags.push(`带电：${m.electricCert} 认证 · ${m.voltage} · ${m.plug} 插头`);
  if (lines.some((l) => /oak|walnut|pine|beech|ash|wood/i.test(l.item.material))) tags.push("实木：含水率 10–12%");
  const members = d.household?.members ?? [];
  const cats = ["sofa", "armchair", "bed", "dining_chair"];
  if (members.some((x) => x.age === "senior") && lines.some((l) => cats.includes(l.item.category))) tags.push("家有长者：坐高 ≥45cm、带扶手");
  if (members.some((x) => x.mobility)) tags.push("家人用助行器 / 轮椅");
  if (members.some((x) => x.age === "infant" || x.age === "child")) tags.push("有小孩：防倾倒、圆角");
  if ((d.household?.cats ?? 0) > 0) tags.push("养猫：防抓面料");
  if ((d.household?.dogs ?? 0) > 0) tags.push("养狗：可拆洗套");
  if (requirements.some((r) => /STURDY/.test(r))) tags.push("美国 STURDY 防倾倒");
  if (requirements.some((r) => /CPC/.test(r))) tags.push("儿童产品证书 CPC");
  return tags;
}

/** 这家工厂收到的询价单：新的在前，同状态按交期紧迫程度、签发时间排 */
export function factoryInbox(factory: string, sources: InboxSource[], today: string): InboxRfq[] {
  const out: InboxRfq[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    if (seen.has(s.token)) continue;
    const rfq = buildRfqs(s.design).find((r) => r.no === s.rfqNo);
    // 方案改过以后这个单号可能换成了别的工厂，或者整张单没了
    if (!rfq || rfq.factory !== factory) continue;
    seen.add(s.token);
    const m = findMarket(s.design.market)!;
    const quote = s.design.quotes?.find((q) => q.rfqNo === rfq.no);
    const byId = new Map(quote?.lines.map((l) => [l.itemId, l.unitCny]) ?? []);
    let latestDeposit: string | undefined;
    let latestWarehouse: string | undefined;
    let urgency: InboxRfq["urgency"] = "open";
    if (s.design.moveIn) {
      const tl = buildTimeline({ leadDays: rfq.leadDays, market: s.design.market }, s.design.moveIn, today);
      latestDeposit = tl.latestOrder;
      latestWarehouse = tl.milestones.find((x) => x.step === "warehouse")?.date;
      const left = days(today, tl.latestOrder);
      urgency = left < 0 ? "late" : left <= 14 ? "tight" : "ok";
    }
    const tags = tagsFor(s.design, rfq.lines, rfq.requirements, s.group);
    if (urgency === "late") tags.unshift("交期已紧：需加急");
    else if (urgency === "tight") tags.unshift("两周内要下定金");
    out.push({
      no: rfq.no,
      token: s.token,
      issuedAt: s.issuedAt,
      market: m.code,
      dest: CN_NAME[m.code] ?? m.code,
      estate: s.estate,
      qty: rfq.lines.reduce((n, l) => n + l.qty, 0),
      lines: rfq.lines.map((l) => ({ id: l.item.id, nameCN: l.nameCN, qty: l.qty, target: l.target, size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`, material: materialCN(l.item.material) })),
      targetCny: lineValue(rfq.lines),
      leadDays: rfq.leadDays,
      latestDeposit,
      latestWarehouse,
      urgency,
      tags,
      status: quote?.accepted ? "accepted" : quote ? "quoted" : "new",
      quote: quote ? { totalCny: Math.round(rfq.lines.reduce((n, l) => n + (byId.get(l.item.id) ?? 0) * l.qty, 0)), leadDays: quote.leadDays, at: quote.createdAt } : undefined,
    });
  }
  const statusRank: Record<InboxStatus, number> = { new: 0, quoted: 1, accepted: 2 };
  const urgencyRank = { late: 0, tight: 1, ok: 2, open: 3 };
  return out.sort((a, b) => statusRank[a.status] - statusRank[b.status] || urgencyRank[a.urgency] - urgencyRank[b.urgency] || (a.latestDeposit ?? "9").localeCompare(b.latestDeposit ?? "9") || b.issuedAt - a.issuedAt);
}

export type InboxStats = { total: number; new: number; quoted: number; accepted: number; targetCny: number; openTargetCny: number; items: number; dests: { dest: string; n: number }[] };

export function inboxStats(rfqs: InboxRfq[]): InboxStats {
  const dests = new Map<string, number>();
  for (const r of rfqs) dests.set(r.dest, (dests.get(r.dest) ?? 0) + 1);
  return {
    total: rfqs.length,
    new: rfqs.filter((r) => r.status === "new").length,
    quoted: rfqs.filter((r) => r.status === "quoted").length,
    accepted: rfqs.filter((r) => r.status === "accepted").length,
    targetCny: rfqs.reduce((s, r) => s + r.targetCny, 0),
    openTargetCny: rfqs.filter((r) => r.status === "new").reduce((s, r) => s + r.targetCny, 0),
    items: rfqs.reduce((s, r) => s + r.qty, 0),
    dests: [...dests].map(([dest, n]) => ({ dest, n })).sort((a, b) => b.n - a.n),
  };
}

const STYLE_CN: Record<string, string> = { japandi: "日式原木", nordic: "北欧", modern: "现代简约", industrial: "工业风", classic: "经典", luxe: "轻奢", tropical: "热带度假" };

export type InboxInsights = {
  topItems: { id: string; nameCN: string; qty: number; rfqs: number }[];
  styles: { style: string; share: number }[];
  families: { label: string; n: number }[];
};

/** 海外需求洞察：热门款、风格偏好（按件数加权）、家庭特征（按询价单计） */
export function inboxInsights(rfqs: InboxRfq[]): InboxInsights {
  const items = new Map<string, { id: string; nameCN: string; qty: number; rfqs: number }>();
  const styles = new Map<string, number>();
  let styleTotal = 0;
  for (const r of rfqs)
    for (const l of r.lines) {
      const row = items.get(l.id) ?? { id: l.id, nameCN: l.nameCN, qty: 0, rfqs: 0 };
      row.qty += l.qty;
      row.rfqs++;
      items.set(l.id, row);
      for (const st of findItem(l.id)?.styles ?? []) {
        styles.set(st, (styles.get(st) ?? 0) + l.qty);
        styleTotal += l.qty;
      }
    }
  const family = ["家有长者", "家人用助行器", "有小孩", "养猫", "养狗", "同楼盘拼单"];
  return {
    topItems: [...items.values()].sort((a, b) => b.qty - a.qty || b.rfqs - a.rfqs).slice(0, 5),
    styles: [...styles].map(([s, n]) => ({ style: STYLE_CN[s] ?? s, share: Math.round((n / (styleTotal || 1)) * 100) })).sort((a, b) => b.share - a.share).slice(0, 4),
    families: family.map((label) => ({ label, n: rfqs.filter((r) => r.tags.some((t) => t.startsWith(label))).length })).filter((x) => x.n > 0),
  };
}

export type FactoryGroup = { id: string; estate: string; dest: string; households: number; cutoff: string; status: "open" | "closed"; lines: { id: string; nameCN: string; total: number; households: number }[]; qty: number; targetCny: number };

/** 同楼盘拼单里有这家工厂的款：只给户数和合并数量 */
export function factoryGroups(factory: string, groups: { g: GroupOrder; members: GroupMember[]; market: string; estate: string }[], today: string): FactoryGroup[] {
  return groups.flatMap(({ g, members, market, estate }) => {
    if (members.length < 2) return [];
    const mine = groupRfqs(g, members, market, estate).find((r) => factoryName(r.factory) === factory);
    if (!mine) return [];
    const lines = mine.lines.map((l) => ({ id: l.itemId, nameCN: l.nameCN, total: l.total, households: Object.keys(l.byHousehold).length }));
    return [{
      id: g.id, estate, dest: CN_NAME[market] ?? market, households: members.length, cutoff: g.cutoff, status: groupStatus(g, today), lines,
      qty: lines.reduce((s, l) => s + l.total, 0),
      targetCny: mine.lines.reduce((s, l) => s + l.total * targetPrice(findItem(l.itemId)!), 0),
    }];
  });
}

/** 看山师傅给工厂的一段话：今天先处理什么（程序拼出来的，不经过大模型） */
export function deskBrief(rfqs: InboxRfq[], groups: FactoryGroup[]): string[] {
  const out: string[] = [];
  const open = rfqs.filter((r) => r.status === "new");
  if (!rfqs.length && !groups.length) return ["还没有收到询价。海外业主在看山家装生成询价单后，会出现在这里。"];
  if (open.length) {
    const value = open.reduce((s, r) => s + r.targetCny, 0);
    out.push(`有 ${open.length} 张询价单等你回价，按目标价合计约 ¥${value.toLocaleString("en")}。`);
    const urgent = open.find((r) => r.urgency === "late" || r.urgency === "tight");
    if (urgent?.latestDeposit) out.push(`最急的是 ${urgent.no}（送往${urgent.dest}${urgent.estate ? `，${urgent.estate}` : ""}）：业主最晚 ${urgent.latestDeposit} 要下定金，请优先回价。`);
  } else if (rfqs.length) out.push("询价单都已经回过价了。业主采用后会在这里显示「已采用」。");
  const g = groups.find((x) => x.status === "open");
  if (g) out.push(`${g.estate} 有 ${g.households} 户在拼单，你家的款合计 ${g.qty} 件，${g.cutoff} 截单；可以按合并数量报阶梯价。`);
  const top = rfqs.flatMap((r) => r.tags).filter((t) => /^(带电|美国|儿童产品)/.test(t));
  if (top.length) {
    const list = [...new Set(top.map((t) => (t.startsWith("带电") ? "带电产品" : t.split("：")[0])))].join("、");
    out.push(`注意：请在报价里写明${list}${/[A-Za-z0-9]$/.test(list) ? " " : ""}的认证或测试要求。`);
  }
  return out;
}
