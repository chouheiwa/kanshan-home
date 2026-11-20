// 入住日倒排：按「最慢一件的生产期 + 验货 + 集货装柜 + 船期 + 清关 + 派送安装」倒推每个节点的最晚日期。
// 没有入住日时，从今天往后排出最早能入住的日子。纯计算，可复现。
import { findMarket, shipDaysMax } from "./markets";
import { ORDER_STAGES, type Budget, type Lang, type OrderStage } from "./types";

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

// 订单进度节点 ↔ 时间线节点
export const STAGE_STEP: Record<OrderStage, TimelineStep | "quoted"> = {
  rfq_sent: "rfq", quoted: "quoted", deposit: "order", production: "production", qc: "qc", warehouse: "warehouse", shipped: "depart", arrived: "arrive", delivered: "deliver",
};

// ---------- 钥匙延期推演 ----------
// BTO 延期是常态。两条路：整单推迟（没下单时，零仓储成本）或货先做好存起来（已下单时，比仓储费）。
// 仓储费率为示意：工厂仓通常前 30 天免费，之后按体积按天收；货代仓从第一天收。
export const STORAGE = { factoryFreeDays: 30, factoryPerCbmDay: 3, forwarderPerCbmDay: 5 };

export type DelayScenario = {
  months: number;
  newMoveIn: string;
  timeline: Timeline; // 按新入住日重排
  storageDays: number; // 货做好到能发货之间要多存几天
  factoryCny: number;
  forwarderCny: number;
  canShift: boolean; // 还没下单且新时间线来得及 → 整单推迟，不用仓储
  advice: Record<Lang, string>;
};

function addMonths(s: string, n: number): string {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

const stepDate = (tl: Timeline, step: TimelineStep) => tl.milestones.find((m) => m.step === step)!.date;

export function delayScenario(b: Pick<Budget, "leadDays" | "market" | "cbm">, moveIn: string, months: number, opts: { orderStarted?: boolean; today?: string } = {}): DelayScenario | null {
  if (!validDate(moveIn) || !Number.isFinite(months) || months <= 0 || b.cbm <= 0) return null;
  const today = opts.today ?? iso(Date.now());
  const base = buildTimeline(b, moveIn, today);
  const newMoveIn = addMonths(moveIn, Math.round(months));
  const tl = buildTimeline(b, newMoveIn, today);
  const storageDays = Math.max(0, Math.round((parse(stepDate(tl, "warehouse")) - parse(stepDate(base, "warehouse"))) / DAY));
  const factoryCny = Math.round(Math.max(0, storageDays - STORAGE.factoryFreeDays) * b.cbm * STORAGE.factoryPerCbmDay);
  const forwarderCny = Math.round(storageDays * b.cbm * STORAGE.forwarderPerCbmDay);
  const canShift = !opts.orderStarted && tl.slackDays >= 0;
  const advice: Record<Lang, string> = canShift
    ? {
        en: `Not ordered yet — shift the whole chain: RFQs by ${tl.latestRfq}, deposits by ${tl.latestOrder}. No storage cost. Re-confirm quote validity and production slots with each factory, and watch the Chinese New Year shutdown.`,
        "zh-Hans": `还没下单，可以整单推迟：最晚 ${tl.latestRfq} 发询价、${tl.latestOrder} 付定金，不用仓储费。跟每家工厂重新确认报价有效期和生产排期，留意春节停工。`,
        "zh-Hant": `未落單，可以整單推遲：最遲 ${tl.latestRfq} 發詢價、${tl.latestOrder} 俾訂金，唔使倉租。同每間工廠重新確認報價有效期同生產排期，留意春節停工。`,
        ja: `まだ発注前なら全体を後ろ倒しできます：見積依頼は ${tl.latestRfq}、手付金は ${tl.latestOrder} まで。保管費用はかかりません。各工場に見積の有効期限と生産枠を再確認し、春節の休業に注意してください。`,
      }
    : opts.orderStarted
      ? {
          en: `Already ordered — keep production, store the goods ${storageDays} extra days. Factory warehouse ≈ CNY ${factoryCny.toLocaleString("en")} (first ${STORAGE.factoryFreeDays} days free, then ${STORAGE.factoryPerCbmDay}/m³/day) vs forwarder warehouse ≈ CNY ${forwarderCny.toLocaleString("en")} (${STORAGE.forwarderPerCbmDay}/m³/day). Agree storage conditions in writing (dry, covered, insured) and re-inspect before loading.`,
          "zh-Hans": `已经下单，建议照常生产、货做好多存 ${storageDays} 天：工厂仓约 ¥${factoryCny.toLocaleString("en")}（前 ${STORAGE.factoryFreeDays} 天免费，之后 ¥${STORAGE.factoryPerCbmDay}/m³/天），货代仓约 ¥${forwarderCny.toLocaleString("en")}（¥${STORAGE.forwarderPerCbmDay}/m³/天）。书面约定仓储条件（防潮、有盖、投保），装柜前再验一次货。`,
          "zh-Hant": `已經落單，建議照常生產、貨做好多存 ${storageDays} 日：工廠倉約 ¥${factoryCny.toLocaleString("en")}（首 ${STORAGE.factoryFreeDays} 日免費，之後 ¥${STORAGE.factoryPerCbmDay}/m³/日），貨代倉約 ¥${forwarderCny.toLocaleString("en")}（¥${STORAGE.forwarderPerCbmDay}/m³/日）。書面約定倉儲條件（防潮、有蓋、投保），裝櫃前再驗一次貨。`,
          ja: `発注済みなら生産は続け、完成品を ${storageDays} 日追加保管します。工場倉庫 約 ${factoryCny.toLocaleString("en")} 元（最初の ${STORAGE.factoryFreeDays} 日無料、以降 ${STORAGE.factoryPerCbmDay} 元/m³/日）vs フォワーダー倉庫 約 ${forwarderCny.toLocaleString("en")} 元（${STORAGE.forwarderPerCbmDay} 元/m³/日）。保管条件（防湿・屋根付き・保険）を書面で合意し、積込前に再検品してください。`,
        }
      : {
          en: `Even shifted, the timeline is tight (RFQs were due ${tl.latestRfq}). Consider shorter-lead items or shipping LCL as soon as goods are ready; storage is the fallback (≈ CNY ${Math.min(factoryCny, forwarderCny).toLocaleString("en")} for ${storageDays} days).`,
          "zh-Hans": `推迟后时间仍然紧（询价本应 ${tl.latestRfq} 发出）。可以换交期短的款、货好即走拼箱；仓储是兜底（${storageDays} 天约 ¥${Math.min(factoryCny, forwarderCny).toLocaleString("en")}）。`,
          "zh-Hant": `推遲後時間仍然緊（詢價本應 ${tl.latestRfq} 發出）。可以換交期短啲嘅款、貨好即走拼箱；倉儲係兜底（${storageDays} 日約 ¥${Math.min(factoryCny, forwarderCny).toLocaleString("en")}）。`,
          ja: `後ろ倒ししても日程がタイトです（見積依頼の期限は ${tl.latestRfq} でした）。納期の短い商品に替える・完成次第すぐ混載出荷を検討してください。保管は最終手段（${storageDays} 日で約 ${Math.min(factoryCny, forwarderCny).toLocaleString("en")} 元）。`,
        };
  return { months: Math.round(months), newMoveIn, timeline: tl, storageDays, factoryCny, forwarderCny, canShift, advice };
}

// ---------- 下一步提醒（复制到 WhatsApp / 微信） ----------
export const STAGE_LABEL: Record<OrderStage, Record<Lang, string>> = {
  rfq_sent: { en: "Send RFQs", "zh-Hans": "发询价单", "zh-Hant": "發詢價單", ja: "見積依頼を送る" },
  quoted: { en: "Compare factory quotes", "zh-Hans": "比较工厂回价", "zh-Hant": "比較工廠回價", ja: "工場の見積を比較" },
  deposit: { en: "Pay deposits", "zh-Hans": "付定金开工", "zh-Hant": "俾訂金開工", ja: "手付金の支払い" },
  production: { en: "Production done", "zh-Hans": "生产完成", "zh-Hant": "生產完成", ja: "生産完了" },
  qc: { en: "Photo confirmation / inspection", "zh-Hans": "发货前照片确认 / 验货", "zh-Hant": "出貨前相片確認 / 驗貨", ja: "写真確認・検品" },
  warehouse: { en: "At consolidation warehouse", "zh-Hans": "进集货仓", "zh-Hant": "入集貨倉", ja: "混載倉庫に搬入" },
  shipped: { en: "Ship departs", "zh-Hans": "开船", "zh-Hant": "開船", ja: "出港" },
  arrived: { en: "Arrives, customs cleared", "zh-Hans": "到港清关", "zh-Hant": "到港清關", ja: "到着・通関" },
  delivered: { en: "Delivered, check before signing", "zh-Hans": "送货验收", "zh-Hant": "送貨驗收", ja: "配送・受領確認" },
};

const STAGE_TIP: Record<OrderStage, Record<Lang, string>> = {
  rfq_sent: { en: "send each factory its RFQ with the reply link", "zh-Hans": "把询价单连同回价链接发给每家工厂", "zh-Hant": "將詢價單連同回價連結發俾每間工廠", ja: "各工場に見積依頼書と返信リンクを送る" },
  quoted: { en: "compare the factory quotes and check the review flags", "zh-Hans": "比较工厂回价，核对审阅标出的问题", "zh-Hant": "比較工廠回價，核對審閱標出嘅問題", ja: "工場の見積を比較し、チェック項目を確認する" },
  deposit: { en: "pay the deposit (typically 30%) and confirm the production slot", "zh-Hans": "付定金（一般 30%），确认生产排期", "zh-Hant": "俾訂金（一般 30%），確認生產排期", ja: "手付金（通常30%）を支払い、生産枠を確認する" },
  production: { en: "ask the factory for a mid-production progress photo", "zh-Hans": "向工厂要一张生产中期进度照片", "zh-Hant": "問工廠攞一張生產中期進度相", ja: "工場に生産途中の写真を依頼する" },
  qc: { en: "ask for real photos per the inspection checklist, confirm in writing before the balance", "zh-Hans": "按验货清单要实拍照片，书面确认后再付尾款", "zh-Hant": "按驗貨清單要實拍相，書面確認後再俾尾數", ja: "検品チェックリストに沿った実物写真を依頼し、書面確認後に残金を支払う" },
  warehouse: { en: "confirm cartons and packing list at the consolidation warehouse", "zh-Hans": "在集货仓核对箱数和装箱单", "zh-Hant": "喺集貨倉核對箱數同裝箱單", ja: "混載倉庫で箱数とパッキングリストを確認する" },
  shipped: { en: "confirm the sailing and get the bill of lading from the forwarder", "zh-Hans": "跟货代确认开船，拿到提单", "zh-Hant": "同貨代確認開船，攞到提單", ja: "フォワーダーに出港を確認し、B/Lを受け取る" },
  arrived: { en: "prepare GST payment and customs documents", "zh-Hans": "准备缴 GST 和清关文件", "zh-Hant": "準備繳 GST 同清關文件", ja: "GST納付と通関書類を準備する" },
  delivered: { en: "check every carton against the arrival checklist before signing", "zh-Hans": "签收前按到货验收清单逐箱检查", "zh-Hant": "簽收前按到貨驗收清單逐箱檢查", ja: "受領前に到着チェックリストで全箱を確認する" },
};

export type Reminder = { stage: OrderStage; date: string; text: string };

/** 第一个没打勾的订单节点 + 计划日期 + 一段可直接粘贴的提醒文案 */
export function orderReminder(order: Partial<Record<OrderStage, string>> | undefined, tl: Timeline, lang: Lang, planName?: string): Reminder | null {
  const stage = ORDER_STAGES.find((s) => !order?.[s]);
  if (!stage) return null;
  const step = STAGE_STEP[stage];
  const date = step === "quoted"
    ? new Date(parse(tl.latestRfq) + DURATIONS.quoting * DAY).toISOString().slice(0, 10)
    : stepDate(tl, step);
  const name = planName ? `「${planName}」` : "";
  const L: Record<Lang, string> = {
    en: `[Kanshan Home] Next step for your plan ${name}: ${STAGE_LABEL[stage].en} — planned ${date}. To do: ${STAGE_TIP[stage].en}.`,
    "zh-Hans": `【看山家装】你的方案${name}下一步：${STAGE_LABEL[stage]["zh-Hans"]}，计划 ${date}。要做：${STAGE_TIP[stage]["zh-Hans"]}。`,
    "zh-Hant": `【看山家裝】你嘅方案${name}下一步：${STAGE_LABEL[stage]["zh-Hant"]}，計劃 ${date}。要做：${STAGE_TIP[stage]["zh-Hant"]}。`,
    ja: `【看山ホーム】プラン${name}の次のステップ：${STAGE_LABEL[stage].ja}、予定 ${date}。やること：${STAGE_TIP[stage].ja}。`,
  };
  return { stage, date, text: L[lang] };
}
