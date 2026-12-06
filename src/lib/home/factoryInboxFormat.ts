// 零服务端/C端计算依赖的工厂收件箱纯类型与导出格式化工具（供 /factory 客户端组件安全导入，避免泄漏 ~1.1MB C 端代码）
import type { FactoryCraftContext } from "./factoryCatalog";
import type { GroupFactoryQuote, GroupQuoteEval } from "./groupQuote";
import type { RfqDiff } from "./rfq";
import type { TaxMode } from "./types";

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
  quote?: {
    totalCny: number;
    extrasTotal?: number;
    taxMode?: TaxMode;
    leadDays?: number;
    revision?: number;
    needsReconfirm?: boolean;
    ecoGrade?: string;
    ecoReportNo?: string;
    at: number;
  };
  diff?: RfqDiff; // 业主在签发 / 报价后改动了方案时的差异说明
  craftContext?: FactoryCraftContext; // P1-5: 脱敏工艺上下文（零业主 PII）
};

export type InboxStats = {
  total: number;
  new: number;
  quoted: number;
  accepted: number;
  targetCny: number;
  openTargetCny: number;
  items: number;
  dests: { dest: string; n: number }[];
};

export type InboxInsights = {
  topItems: { id: string; nameCN: string; qty: number; rfqs: number }[];
  styles: { style: string; share: number }[];
  families: { label: string; n: number }[];
};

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
  const header = [
    "询价单号",
    "状态",
    "目的地",
    "楼盘",
    "件数",
    "款数",
    "目标货值(元)",
    "已报总价(元)",
    "税票类型",
    "要求交期(天)",
    "最晚送仓日",
    "需求要点",
    "款号明细",
  ];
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
