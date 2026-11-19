// 入住日倒排：按「最慢一件的生产期 + 验货 + 集货装柜 + 船期 + 清关 + 派送安装」倒推每个节点的最晚日期。
// 没有入住日时，从今天往后排出最早能入住的日子。纯计算，可复现。
import { findMarket, shipDaysMax } from "./markets";
import type { Budget, Lang } from "./types";

export const TIMELINE_STEPS = ["rfq", "order", "production", "qc", "warehouse", "depart", "arrive", "deliver", "movein"] as const;
export type TimelineStep = (typeof TIMELINE_STEPS)[number];
export type Milestone = { step: TimelineStep; date: string };
export type Timeline = {
  moveIn: string;
  fromMoveIn: boolean; // true = 按用户的入住日倒排；false = 从今天往后排
  milestones: Milestone[];
  latestOrder: string; // 最晚下定金的日子
  latestRfq: string; // 最晚发询价的日子
  slackDays: number; // 今天到最晚发询价还有几天（负数 = 已经晚了）
  status: "ok" | "tight" | "late";
  totalDays: number;
};

// 各环节天数（示意）
export const DURATIONS = { quoting: 10, buffer: 7, qc: 2, trucking: 2, consolidate: 5, deliver: 3 };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const parse = (s: string) => Date.parse(`${s}T00:00:00Z`);
export const validDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(parse(s));

export function buildTimeline(b: Pick<Budget, "leadDays" | "market">, moveIn?: string, today = iso(Date.now())): Timeline {
  const m = findMarket(b.market);
  const ship = m ? shipDaysMax(m) : 30;
  const clear = m?.clearDays ?? 5;
  // 从入住日往前每一段的天数
  const back: [TimelineStep, number][] = [
    ["movein", 0],
    ["deliver", DURATIONS.deliver],
    ["arrive", clear],
    ["depart", ship],
    ["warehouse", DURATIONS.consolidate],
    ["qc", DURATIONS.trucking],
    ["production", DURATIONS.qc],
    ["order", b.leadDays],
    ["rfq", DURATIONS.quoting + DURATIONS.buffer],
  ];
  const totalDays = back.reduce((s, [, d]) => s + d, 0);
  const fromMoveIn = validDate(moveIn);
  const end = fromMoveIn ? parse(moveIn) : parse(today) + totalDays * DAY;
  let t = end;
  const dates = new Map<TimelineStep, string>();
  for (const [step, d] of back) {
    t -= d * DAY;
    dates.set(step, iso(t));
  }
  const milestones = TIMELINE_STEPS.map((step) => ({ step, date: dates.get(step)! }));
  const slackDays = Math.round((parse(dates.get("rfq")!) - parse(today)) / DAY);
  return {
    moveIn: iso(end),
    fromMoveIn,
    milestones,
    latestOrder: dates.get("order")!,
    latestRfq: dates.get("rfq")!,
    slackDays,
    status: slackDays < 0 ? "late" : slackDays < 7 ? "tight" : "ok",
    totalDays,
  };
}

export const STEP_LABEL: Record<TimelineStep, Record<Lang, string>> = {
  rfq: { en: "Send RFQs (latest)", "zh-Hans": "最晚发询价", "zh-Hant": "最遲發詢價", ja: "見積依頼の期限" },
  order: { en: "Pay deposits, start production", "zh-Hans": "付定金、开工", "zh-Hant": "俾訂金、開工", ja: "手付金・生産開始" },
  production: { en: "Production done", "zh-Hans": "生产完成", "zh-Hant": "生產完成", ja: "生産完了" },
  qc: { en: "Inspection passed", "zh-Hans": "验货通过", "zh-Hant": "驗貨通過", ja: "検品完了" },
  warehouse: { en: "At consolidation warehouse", "zh-Hans": "进集货仓", "zh-Hant": "入集貨倉", ja: "混載倉庫に搬入" },
  depart: { en: "Ship departs", "zh-Hans": "开船", "zh-Hant": "開船", ja: "出港" },
  arrive: { en: "Arrives at port", "zh-Hans": "到港", "zh-Hant": "到港", ja: "到着港" },
  deliver: { en: "Customs cleared, delivered", "zh-Hans": "清关派送", "zh-Hant": "清關派送", ja: "通関・配送" },
  movein: { en: "Move in", "zh-Hans": "入住", "zh-Hant": "入伙", ja: "入居" },
};

export function timelineSummary(tl: Timeline, lang: Lang): string {
  const S: Record<Lang, Record<Timeline["status"], string>> = {
    en: {
      ok: `To move in on ${tl.moveIn}, send RFQs by ${tl.latestRfq} and pay deposits by ${tl.latestOrder} (${tl.slackDays} days of slack).`,
      tight: `Tight: to move in on ${tl.moveIn}, RFQs must go out by ${tl.latestRfq} — only ${tl.slackDays} days left.`,
      late: `Too late for ${tl.moveIn}: the RFQs should have gone out on ${tl.latestRfq}. Pick faster items, ship LCL right away, or move the date.`,
    },
    "zh-Hans": {
      ok: `想在 ${tl.moveIn} 入住：最晚 ${tl.latestRfq} 发询价、${tl.latestOrder} 付定金开工（还有 ${tl.slackDays} 天余量）。`,
      tight: `时间很紧：想在 ${tl.moveIn} 入住，${tl.latestRfq} 前必须发出询价，只剩 ${tl.slackDays} 天。`,
      late: `来不及在 ${tl.moveIn} 入住：本应在 ${tl.latestRfq} 发询价。可以换交期短的款、马上拼箱发货，或者推迟入住日。`,
    },
    "zh-Hant": {
      ok: `想喺 ${tl.moveIn} 入伙：最遲 ${tl.latestRfq} 發詢價、${tl.latestOrder} 俾訂金開工（仲有 ${tl.slackDays} 日餘裕）。`,
      tight: `時間好緊：想喺 ${tl.moveIn} 入伙，${tl.latestRfq} 前一定要發詢價，淨返 ${tl.slackDays} 日。`,
      late: `趕唔切 ${tl.moveIn} 入伙：本應 ${tl.latestRfq} 發詢價。可以換交期短啲嘅款、即刻拼箱出貨，或者延遲入伙。`,
    },
    ja: {
      ok: `${tl.moveIn} に入居するには、${tl.latestRfq} までに見積依頼、${tl.latestOrder} までに手付金の支払いが必要です（余裕 ${tl.slackDays} 日）。`,
      tight: `日程がタイトです：${tl.moveIn} 入居には ${tl.latestRfq} までに見積依頼が必要で、残り ${tl.slackDays} 日です。`,
      late: `${tl.moveIn} の入居には間に合いません（見積依頼の期限は ${tl.latestRfq}）。納期の短い商品に替える、すぐ混載で出荷する、入居日をずらすなどを検討してください。`,
    },
  };
  if (!tl.fromMoveIn) {
    const E: Record<Lang, string> = {
      en: `No move-in date yet. Starting today, the earliest move-in is about ${tl.moveIn} (${tl.totalDays} days).`,
      "zh-Hans": `还没设入住日。如果今天开始，最早约 ${tl.moveIn} 可以入住（${tl.totalDays} 天）。`,
      "zh-Hant": `未設入伙日。如果今日開始，最早大約 ${tl.moveIn} 可以入伙（${tl.totalDays} 日）。`,
      ja: `入居日は未設定です。今日始めると、最短で ${tl.moveIn} ごろ入居できます（${tl.totalDays} 日）。`,
    };
    return E[lang];
  }
  return S[lang][tl.status];
}
