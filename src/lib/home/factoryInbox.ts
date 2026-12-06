// 工厂工作台（纯计算）：把业主发给这家工厂的询价单整理成「收件箱」，再做一份海外需求洞察。
// 给工厂看的只有询价需要的信息：目的地、楼盘名、型号数量、目标价、交期、需求要点；
// 不出现方案 id、户型、业主姓名或联系方式。需求要点由程序从方案里推出来，不经过大模型。
import { buildCabinetBom } from "./cabinet";
import { computeDesignCabinetMepSummary } from "./cabinet/mepBridge";
import { findItem } from "./catalog";
import { buildConstructionGantt } from "./constructionTracker";
import type { FactoryCraftContext } from "./factoryCatalog";
import { groupRfqs, type GroupMember, type GroupOrder, groupStatus } from "./groupOrder";
import { evaluateGroupQuote, type GroupFactoryQuote, type GroupQuoteEval } from "./groupQuote";
import { findMarket, CN_NAME } from "./markets";
import { extrasTotalOf } from "./quotes";
import { buildRfqs, diffRfqSnapshot, materialCN, mergeLineSpecs, rfqFromSnapshot, targetPrice, type RfqDiff, type RfqLine } from "./rfq";
import { buildTimeline } from "./timeline";
import type { Design, RfqSnapshot, TaxMode } from "./types";

export type InboxStatus = "new" | "quoted" | "accepted";

export type InboxLine = {
  id: string;
  nameCN: string;
  qty: number;
  target: number;
  size: string;
  material: string;
  color: string;
  specs: string[];
  levelIndex?: number;
  floorCode?: string;
  packingMark?: string;
  packingMarks?: string[];
  customSizeNote?: string;
};

export type InboxRfq = {
  no: string;
  token: string; // 回价链接 /q/<token>
  issuedAt: number;
  market: string;
  dest: string;
  estate?: string;
  qty: number;
  lines: InboxLine[];
  targetCny: number;
  leadDays: number;
  /** 按业主入住日倒排：最晚下定金、最晚交到集货仓；没填入住日时没有 */
  latestDeposit?: string;
  latestWarehouse?: string;
  urgency: "late" | "tight" | "ok" | "open";
  tags: string[];
  status: InboxStatus;
  quote?: { totalCny: number; extrasTotal?: number; taxMode?: TaxMode; leadDays?: number; revision?: number; needsReconfirm?: boolean; ecoGrade?: string; ecoReportNo?: string; at: number };
  diff?: RfqDiff; // 业主在签发 / 报价后改动了方案时的差异说明
  craftContext?: FactoryCraftContext; // P1-5: 脱敏工艺上下文（零业主 PII）
};

export type InboxSource = { design: Design; rfqNo: string; token: string; issuedAt: number; estate?: string; group?: { households: number; cutoff: string }; snapshot?: RfqSnapshot };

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
function tagsFor(d: Design, lines: RfqLine[], requirements: string[], group?: InboxSource["group"], today?: string): string[] {
  const m = findMarket(d.market)!;
  const tags: string[] = [];
  if (group) tags.push(`同楼盘拼单 ${group.households} 户`);
  if (lines.some((l) => l.item.electric)) tags.push(`带电：${m.electricCert} 认证 · ${m.voltage} · ${m.plug} 插头`);
  if (lines.some((l) => /oak|walnut|pine|beech|ash|wood/i.test(l.item.material))) {
    tags.push(m.code === "CN" ? "实木/ENF：GB/T 39600 环保 · 南北气候含水率控制" : "实木：含水率 10–12%");
  }
  const members = d.household?.members ?? [];
  const cats = ["sofa", "armchair", "bed", "dining_chair"];
  if (members.some((x) => x.age === "senior") && lines.some((l) => cats.includes(l.item.category))) tags.push("家有长者：坐高 ≥45cm、带扶手");
  if (members.some((x) => x.mobility)) tags.push("家人用助行器 / 轮椅");
  if (members.some((x) => x.age === "infant" || x.age === "child")) tags.push("有小孩：防倾倒、圆角");
  if (d.kidsRoom?.enabled) tags.push("成长儿童房：ENF + R15圆角");
  if ((d.household?.cats ?? 0) > 0) tags.push("养猫：防抓面料");
  if ((d.household?.dogs ?? 0) > 0) tags.push("养狗：可拆洗套");
  if (d.petHome?.enabled) {
    tags.push("宠物友好住宅：防抓耐磨/可拆洗");
  }
  if (d.petHome?.enabled && d.petHome.litterBox?.enabled && d.petHome.litterBox.location === "cabinet_embedded") {
    tags.push("嵌入式猫砂柜：Ø220mm猫洞+透气孔");
  }
  if (lines.some((l) => l.item.id === "PET-CAT-TREE" || l.item.category === "pet_cat_tree")) {
    tags.push("宠物爬架高件：防倾倒锚固");
  }
  if (
    d.wholeHomeSafety?.ecoMaterialsChecked?.includes("enf_boards") ||
    d.airQuality?.records?.some((r) => r.hchoMgM3 > 0.05 || r.tvocMgM3 > 0.4)
  ) {
    tags.push(m.code === "JP" ? "高标环保：F☆☆☆☆ / ENF + 检测号" : m.code === "US" ? "高标环保：CARB-P2 / ENF + 检测号" : "高标环保：ENF 级 + CMA检测号");
  }
  if (lines.some((l) => Boolean(l.customSizeNote))) tags.push("含非标改尺件");
  if (d.construction?.schedule) {
    try {
      const gantt = buildConstructionGantt(d, undefined, { asOfDate: today });
      const carp = gantt.stages.find((st) => st.id === "carpentry_cabinet_measure");
      const inst = gantt.stages.find((st) => st.id === "install_grout");
      if (inst?.startDate) {
        tags.push(
          carp?.status === "passed"
            ? `木工已复尺 · 预计进场 ${inst.startDate}`
            : `施工甘特排期 · 预计进场 ${inst.startDate}`,
        );
      }
    } catch {
      // ignore invalid schedule
    }
  }
  if (requirements.some((r) => /STURDY/.test(r))) tags.push("美国 STURDY 防倾倒");
  if (requirements.some((r) => /CPC/.test(r))) tags.push("儿童产品证书 CPC");
  return tags;
}

/** 这家工厂收到的询价单（支持单工厂名或多 catalogKeys 数组）：新的在前，同状态按交期紧迫程度、签发时间排 */
export function factoryInbox(factory: string | string[], sources: InboxSource[], today: string): InboxRfq[] {
  const keySet = new Set(
    (Array.isArray(factory) ? factory : [factory])
      .map((f) => factoryName(f).trim())
      .filter(Boolean),
  );
  const matchesKey = (f: string | undefined) => Boolean(f && (keySet.has(f) || keySet.has(factoryName(f))));
  const out: InboxRfq[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    if (seen.has(s.token)) continue;
    const currentRfq = buildRfqs(s.design).find((r) => r.no === s.rfqNo);
    const snap = s.snapshot && matchesKey(s.snapshot.factory) ? s.snapshot : undefined;
    const rfq = currentRfq && matchesKey(currentRfq.factory) ? currentRfq : snap ? rfqFromSnapshot(snap) : undefined;
    if (!rfq) continue;
    seen.add(s.token);
    const diff = snap ? diffRfqSnapshot(snap, currentRfq) ?? undefined : undefined;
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
    const tags = tagsFor(s.design, rfq.lines, rfq.requirements, s.group, today);
    if (urgency === "late") tags.unshift("交期已紧：需加急");
    else if (urgency === "tight") tags.unshift("两周内要下定金");
    const extrasTotal = quote ? extrasTotalOf(quote.extras) : 0;
    const quoteLinesSum = quote ? rfq.lines.reduce((n, l) => n + (byId.get(l.item.id) ?? 0) * l.qty, 0) : 0;

    // P1-5: 组装脱敏工艺上下文（零业主 PII）
    const isCabinetRfq = rfq.lines.some((l) => l.item.id.startsWith("CAB-CUSTOM-"));
    const mepSummary = isCabinetRfq && s.design.cabinets?.items?.length ? computeDesignCabinetMepSummary(s.design) : null;
    const exactSheetCount =
      isCabinetRfq && s.design.cabinets?.items?.length
        ? buildCabinetBom(s.design.cabinets, s.design.market).totalSheets
        : undefined;
    let targetInstallDate: string | undefined;
    let carpentryMeasured: boolean | undefined;
    if (s.design.construction?.schedule) {
      try {
        const gantt = buildConstructionGantt(s.design, undefined, { asOfDate: today });
        targetInstallDate = gantt.stages.find((st) => st.id === "install_grout")?.startDate;
        carpentryMeasured = gantt.stages.find((st) => st.id === "carpentry_cabinet_measure")?.status === "passed";
      } catch {
        // non-fatal
      }
    }
    const floorSummary = [...new Set(rfq.lines.map((l) => l.floorCode).filter((x): x is string => Boolean(x)))];
    const hasEmbeddedCatLitter = Boolean(
      s.design.petHome?.enabled &&
        s.design.petHome.litterBox?.enabled &&
        s.design.petHome.litterBox.location === "cabinet_embedded",
    );
    const craftContext: FactoryCraftContext = {
      ...(mepSummary && mepSummary.totalCutouts > 0 ? { mepCutoutCount: mepSummary.totalCutouts } : {}),
      ...(mepSummary?.hasGasCutout ? { hasGasCutout: true } : {}),
      ...(mepSummary?.hasHvacHatchConflict ? { hasHvacHatchConflict: true } : {}),
      ...(s.design.petHome?.enabled ? { hasPetSafeReq: true } : {}),
      ...(hasEmbeddedCatLitter ? { hasEmbeddedCatLitter: true } : {}),
      ...(s.design.wholeHomeSafety?.ecoMaterialsChecked?.includes("enf_boards") ||
      s.design.airQuality?.records?.some((r) => r.hchoMgM3 > 0.05 || r.tvocMgM3 > 0.4) ||
      m.code === "CN"
        ? { ecoGradeTarget: m.code === "JP" ? "F4_STAR" : m.code === "US" ? "CARB_P2" : "ENF" }
        : {}),
      ...(floorSummary.length ? { floorSummary } : {}),
      ...(targetInstallDate ? { targetInstallDate } : {}),
      ...(carpentryMeasured !== undefined ? { carpentryMeasured } : {}),
      ...(exactSheetCount !== undefined ? { exactSheetCount } : {}),
      ...(rfq.lines.some((l) => Boolean(l.customSizeNote)) ? { hasCustomResizedItems: true } : {}),
    };

    out.push({
      no: rfq.no,
      token: s.token,
      issuedAt: s.issuedAt,
      market: m.code,
      dest: CN_NAME[m.code] ?? m.code,
      estate: s.estate,
      qty: rfq.lines.reduce((n, l) => n + l.qty, 0),
      lines: rfq.lines.map((l) => ({
        id: l.item.id,
        nameCN: l.nameCN,
        qty: l.qty,
        target: l.target,
        size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`,
        material: materialCN(l.item.material),
        color: l.item.color,
        specs: mergeLineSpecs(l, m, s.design.household, s.design.petHome),
        ...(l.levelIndex !== undefined ? { levelIndex: l.levelIndex } : {}),
        ...(l.floorCode ? { floorCode: l.floorCode } : {}),
        ...(l.packingMark ? { packingMark: l.packingMark } : {}),
        ...(l.packingMarks?.length ? { packingMarks: l.packingMarks } : {}),
        ...(l.customSizeNote ? { customSizeNote: l.customSizeNote } : {}),
      })),
      targetCny: lineValue(rfq.lines),
      leadDays: rfq.leadDays,
      latestDeposit,
      latestWarehouse,
      urgency,
      tags,
      status: quote?.accepted ? "accepted" : quote ? "quoted" : "new",
      quote: quote
        ? {
            totalCny: Math.round(quoteLinesSum + extrasTotal),
            ...(extrasTotal > 0 ? { extrasTotal } : {}),
            ...(quote.taxMode ? { taxMode: quote.taxMode } : {}),
            ...(quote.ecoGrade ? { ecoGrade: quote.ecoGrade } : {}),
            ...(quote.ecoReportNo ? { ecoReportNo: quote.ecoReportNo } : {}),
            leadDays: quote.leadDays,
            revision: quote.revision,
            needsReconfirm: quote.needsReconfirm,
            at: quote.createdAt,
          }
        : undefined,
      ...(diff ? { diff } : {}),
      ...(Object.keys(craftContext).length > 0 ? { craftContext } : {}),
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

export type FactoryGroupLine = {
  id: string;
  nameCN: string;
  total: number;
  households: number;
  size: string;
  material: string;
  color: string;
  target: number;
};

export type FactoryGroup = {
  id: string;
  estate: string;
  dest: string;
  households: number;
  cutoff: string;
  status: "open" | "closed";
  leadDays: number;
  lines: FactoryGroupLine[];
  qty: number;
  targetCny: number;
  quote?: GroupFactoryQuote;
  eval?: GroupQuoteEval;
};

/** 同楼盘拼单里有这家工厂的款（支持单工厂名或多 catalogKeys）：只给户数和合并数量，附已提交的拼单阶梯报价及计算结果 */
export function factoryGroups(
  factory: string | string[],
  groups: { g: GroupOrder; members: GroupMember[]; market: string; estate: string }[],
  today: string,
  quotes: GroupFactoryQuote[] = [],
): FactoryGroup[] {
  const keySet = new Set(
    (Array.isArray(factory) ? factory : [factory])
      .map((f) => factoryName(f).trim())
      .filter(Boolean),
  );
  const matchesKey = (f: string | undefined) => Boolean(f && (keySet.has(f) || keySet.has(factoryName(f))));
  const quoteByGroup = new Map(quotes.filter((q) => matchesKey(q.factory)).map((q) => [q.groupId, q]));
  return groups.flatMap(({ g, members, market, estate }) => {
    if (members.length < 2) return [];
    const mineList = groupRfqs(g, members, market, estate).filter((r) => matchesKey(r.factory));
    if (!mineList.length) return [];
    const mine = mineList[0];
    const lines: FactoryGroupLine[] = mine.lines.map((l) => {
      const it = findItem(l.itemId);
      const fallbackTarget = l.targetCny ?? 1500;
      return {
        id: l.itemId,
        nameCN: l.nameCN,
        total: l.total,
        households: Object.keys(l.byHousehold).length,
        size: it ? `${Math.round(it.w * 100)}×${Math.round(it.d * 100)}×${Math.round(it.h * 100)}` : l.size ?? "120×60×240",
        material: it ? materialCN(it.material) : l.material ?? "ENF 多层实木板",
        color: it?.color ?? l.color ?? "#e6e0d4",
        target: it ? targetPrice(it) : fallbackTarget,
      };
    });
    const leadDays = Math.max(...mine.lines.map((l) => findItem(l.itemId)?.leadDays ?? 25));
    const q = quoteByGroup.get(g.id);
    const ev = q ? evaluateGroupQuote(q, mine, members.length) : undefined;
    return [{
      id: g.id,
      estate,
      dest: CN_NAME[market] ?? market,
      households: members.length,
      cutoff: g.cutoff,
      status: groupStatus(g, today),
      leadDays,
      lines,
      qty: lines.reduce((s, l) => s + l.total, 0),
      targetCny: lines.reduce((s, l) => s + l.total * l.target, 0),
      ...(q ? { quote: q } : {}),
      ...(ev ? { eval: ev } : {}),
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
  const changed = rfqs.filter((r) => r.diff);
  if (changed.length) {
    out.push(`有 ${changed.length} 张单（如 ${changed[0].no}）在发单后业主改动了方案，请核对明细变动后再排产或重报。`);
  }
  const g = groups.find((x) => x.status === "open");
  if (g) {
    out.push(
      g.quote
        ? `${g.estate} 有 ${g.households} 户拼单（合计 ${g.qty} 件，${g.cutoff} 截单），你已提交阶梯价，可随时调整档位促成团。`
        : `${g.estate} 有 ${g.households} 户在拼单，你家的款合计 ${g.qty} 件，${g.cutoff} 截单；可以直接在下方提交满户阶梯价，吸引邻居进团。`,
    );
  }
  const top = rfqs.flatMap((r) => r.tags).filter((t) => /^(带电|美国|儿童产品)/.test(t));
  if (top.length) {
    const list = [...new Set(top.map((t) => (t.startsWith("带电") ? "带电产品" : t.split("：")[0])))].join("、");
    out.push(`注意：请在报价里写明${list}${/[A-Za-z0-9]$/.test(list) ? " " : ""}的认证或测试要求。`);
  }
  return out;
}

/** 一键复制给车间师傅 / 财务的简体中文核价与排产单（不含任何业主隐私和方案 id） */
export function workshopCopyText(r: InboxRfq): string {
  const isDomestic = r.market === "CN";
  const head = [
    `【车间核价 / 排产单】${r.no}`,
    `${isDomestic ? "国内直发目的地" : "出口目的地"}：${r.dest}${r.estate ? `（${r.estate}）` : ""} | 总计：${r.qty} 件 / ${r.lines.length} 款`,
    `要求交期：${r.leadDays} 天内${isDomestic ? "发货" : "出货"}${r.latestWarehouse ? ` | ${isDomestic ? "预计最晚专线发出" : "最晚交集货仓"}：${r.latestWarehouse}` : ""}`,
    ...(r.tags.length ? [`整单注意点：${r.tags.join("；")}`] : []),
    "",
    "明细：",
    ...r.lines.map((l, i) => {
      const floorPrefix = l.packingMark ? `[${l.packingMark}] ` : l.floorCode ? `[${l.floorCode}] ` : "";
      return `${i + 1}. ${floorPrefix}[${l.id}] ${l.nameCN} × ${l.qty} | ${l.size}cm | ${l.material} | 色号 ${l.color} | 目标价 ¥${l.target}${l.specs.length ? `\n   工艺要求：${l.specs.join("；")}` : ""}`;
    }),
  ];
  return head.join("\n");
}

const csvCell = (v: string | number | undefined) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** 导出工作台询价列表为 CSV（带 UTF-8 BOM，Excel 直接打开不乱码，不含业主隐私和方案 id） */
export function inboxToCsv(rfqs: InboxRfq[]): string {
  const statusCN: Record<InboxStatus, string> = { new: "待回价", quoted: "已回价", accepted: "业主已采用" };
  const header = ["询价单号", "状态", "目的地", "楼盘", "件数", "款数", "目标货值(元)", "已报总价(元)", "税票类型", "要求交期(天)", "最晚送仓日", "需求要点", "款号明细"];
  const rows = rfqs.map((r) => [
    r.no,
    statusCN[r.status],
    r.dest,
    r.estate ?? "",
    r.qty,
    r.lines.length,
    r.targetCny,
    r.quote?.totalCny ?? "",
    r.quote?.taxMode === "vat13" ? "含13%专票" : r.quote?.taxMode === "ex_tax" ? "出厂未税" : "",
    r.leadDays,
    r.latestWarehouse ?? "",
    r.tags.join(" / "),
    r.lines.map((l) => `${l.packingMark ? `[${l.packingMark}]` : l.floorCode ? `[${l.floorCode}]` : ""}${l.id} ${l.nameCN}×${l.qty}`).join("；"),
  ]);
  return "\uFEFF" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
