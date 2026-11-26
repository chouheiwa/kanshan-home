// 入住日倒排：海外按「生产 + 验货 + 集货装柜 + 船期 + 清关 + 派送安装」，
// 中国大陆（CN）按「询价复尺 → 排产质检 → 国内专线发运 → 上门安装 → 环保通风入住」。
// 没有入住日时，从今天往后排出最早能入住的日子。纯计算，可复现。
import { findMarket, isDomesticMarket, shipDaysMax } from "./markets";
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
  market?: string;
};

// 各环节天数（示意）
export const DURATIONS = { quoting: 10, buffer: 7, qc: 2, trucking: 2, consolidate: 5, deliver: 3 };
// 中国大陆国内直采各环节天数：询价复尺 + 排产质检 + 打包发运 + 上门安装 + 环保通风入住
export const DOMESTIC_DURATIONS = { quoting: 5, buffer: 4, qc: 2, packing: 1, install: 2, ventilate: 7 };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const parse = (s: string) => Date.parse(`${s}T00:00:00Z`);
export const validDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(parse(s));

export function buildTimeline(b: Pick<Budget, "leadDays" | "market">, moveIn?: string, today = iso(Date.now())): Timeline {
  const m = findMarket(b.market);
  const domestic = isDomesticMarket(b.market);
  const ship = m ? shipDaysMax(m) : domestic ? 6 : 30;
  const clear = m?.clearDays ?? (domestic ? 0 : 5);
  // 从入住日往前每一段的天数
  const back: [TimelineStep, number][] = domestic
    ? [
        ["movein", 0],
        ["deliver", DOMESTIC_DURATIONS.ventilate], // 上门安装完工后留 7 天环保通风散味
        ["arrive", DOMESTIC_DURATIONS.install], // 专线到货入户后 2 天上门安装调平
        ["depart", ship], // 国内专线物流发运（3-6 天）
        ["warehouse", DOMESTIC_DURATIONS.packing], // 防撞打包出厂
        ["qc", 1], // 出厂质检核对
        ["production", DOMESTIC_DURATIONS.qc], // 生产完工
        ["order", b.leadDays], // 付定金排产
        ["rfq", DOMESTIC_DURATIONS.quoting + DOMESTIC_DURATIONS.buffer], // 询价与上门复尺
      ]
    : [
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
    market: b.market.toUpperCase(),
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

/** 中国大陆国内直采时间线节点标签：询价复尺 → 排产质检 → 专线发运 → 上门安装 → 环保通风入住 */
export const DOMESTIC_STEP_LABEL: Record<TimelineStep, Record<Lang, string>> = {
  rfq: { en: "Send RFQs & on-site measure (latest)", "zh-Hans": "询价复尺（最晚）", "zh-Hant": "詢價複尺（最遲）", ja: "見積・現地採寸（期限）" },
  order: { en: "Pay deposit, schedule production", "zh-Hans": "付定金、工厂排产", "zh-Hant": "俾訂金、工廠排產", ja: "手付金・工場生産開始" },
  production: { en: "Production complete", "zh-Hans": "排产完工", "zh-Hant": "排產完工", ja: "工場生産完了" },
  qc: { en: "Factory QC & photo sign-off", "zh-Hans": "出厂质检确认", "zh-Hant": "出廠質檢確認", ja: "工場検品・写真確認" },
  warehouse: { en: "Packed for domestic dispatch", "zh-Hans": "防撞打包出厂", "zh-Hant": "防撞打包出廠", ja: "国内向け梱包完了" },
  depart: { en: "Domestic dedicated-line dispatch", "zh-Hans": "专线发运", "zh-Hant": "專線發運", ja: "国内専用便出荷" },
  arrive: { en: "Arrives at home & carry-in", "zh-Hans": "送货上楼入户", "zh-Hant": "送貨上樓入戶", ja: "現地到着・搬入" },
  deliver: { en: "On-site installation & sign-off", "zh-Hans": "上门安装验收", "zh-Hant": "上門安裝驗收", ja: "現地組立・検収" },
  movein: { en: "Ventilated air-check & move-in", "zh-Hans": "环保通风入住", "zh-Hant": "環保通風入伙", ja: "換気・空気検査後入居" },
};

export function stepLabel(step: TimelineStep, lang: Lang, market?: string): string {
  return (isDomesticMarket(market) ? DOMESTIC_STEP_LABEL : STEP_LABEL)[step][lang];
}

export function timelineSummary(tl: Timeline, lang: Lang, market?: string): string {
  const domestic = isDomesticMarket(market ?? tl.market);
  const S: Record<Lang, Record<Timeline["status"], string>> = domestic
    ? {
        en: {
          ok: `To move in on ${tl.moveIn}, send RFQs & measure by ${tl.latestRfq} and confirm production by ${tl.latestOrder} (${tl.slackDays} days of slack, incl. 7-day ventilation).`,
          tight: `Tight: to move in on ${tl.moveIn}, RFQs & on-site measure must start by ${tl.latestRfq} — only ${tl.slackDays} days left.`,
          late: `Too late for ${tl.moveIn}: RFQs & measuring should have started on ${tl.latestRfq}. Pick shorter-lead or in-stock items for domestic express line, or shift the move-in date.`,
        },
        "zh-Hans": {
          ok: `想在 ${tl.moveIn} 环保通风入住：最晚 ${tl.latestRfq} 完成询价复尺、${tl.latestOrder} 付定金排产（还有 ${tl.slackDays} 天余量）。`,
          tight: `时间很紧：想在 ${tl.moveIn} 环保通风入住，${tl.latestRfq} 前必须启动询价复尺，只剩 ${tl.slackDays} 天。`,
          late: `来不及在 ${tl.moveIn} 入住：本应在 ${tl.latestRfq} 启动询价复尺。建议换短交期/现货款走国内专线直发，或推迟入住日。`,
        },
        "zh-Hant": {
          ok: `想喺 ${tl.moveIn} 環保通風入伙：最遲 ${tl.latestRfq} 完成詢價複尺、${tl.latestOrder} 俾訂金排產（仲有 ${tl.slackDays} 日餘裕）。`,
          tight: `時間好緊：想喺 ${tl.moveIn} 入伙，${tl.latestRfq} 前必須啟動詢價複尺，淨返 ${tl.slackDays} 日。`,
          late: `趕唔切 ${tl.moveIn} 入伙：本應 ${tl.latestRfq} 啟動詢價複尺。建議換短交期/現貨款直發，或延遲入伙。`,
        },
        ja: {
          ok: `${tl.moveIn} 入居には ${tl.latestRfq} までに見積・採寸、${tl.latestOrder} までに工場生産開始が必要です（余裕 ${tl.slackDays} 日）。`,
          tight: `日程がタイトです：${tl.moveIn} 入居には ${tl.latestRfq} までに見積・採寸が必要です（残り ${tl.slackDays} 日）。`,
          late: `${tl.moveIn} の入居に間に合いません（見積期限 ${tl.latestRfq}）。短納期品への切替や入居日変更をご検討ください。`,
        },
      }
    : {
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
    const E: Record<Lang, string> = domestic
      ? {
          en: `No move-in date yet. Starting today, the earliest ventilated move-in is about ${tl.moveIn} (${tl.totalDays} days total).`,
          "zh-Hans": `还没设入住日。如果今天启动询价复尺，含排产、专线入户、安装及 7 天环保通风，最早约 ${tl.moveIn} 入住（共 ${tl.totalDays} 天）。`,
          "zh-Hant": `未設入伙日。今日啟動詢價複尺，含排產、安裝及環保通風，最早約 ${tl.moveIn} 入伙（共 ${tl.totalDays} 日）。`,
          ja: `入居日は未設定です。今日開始すると換気期間込みで最短 ${tl.moveIn} ごろ入居できます（計 ${tl.totalDays} 日）。`,
        }
      : {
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
  const domestic = isDomesticMarket(b.market);
  const advice: Record<Lang, string> = canShift
    ? {
        en: `Not ordered yet — shift the whole chain: RFQs by ${tl.latestRfq}, deposits by ${tl.latestOrder}. No storage cost. Re-confirm quote validity and production slots with each factory, and watch the Chinese New Year shutdown.`,
        "zh-Hans": `还没下单，可以整单推迟：最晚 ${tl.latestRfq} 发询价、${tl.latestOrder} 付定金，不用仓储费。跟每家工厂重新确认报价有效期和生产排期，留意春节停工。`,
        "zh-Hant": `未落單，可以整單推遲：最遲 ${tl.latestRfq} 發詢價、${tl.latestOrder} 俾訂金，唔使倉租。同每間工廠重新確認報價有效期同生產排期，留意春節停工。`,
        ja: `まだ発注前なら全体を後ろ倒しできます：見積依頼は ${tl.latestRfq}、手付金は ${tl.latestOrder} まで。保管費用はかかりません。各工場に見積の有効期限と生産枠を再確認し、春節の休業に注意してください。`,
      }
    : opts.orderStarted
      ? domestic
        ? {
            en: `Already ordered — keep production and store at the factory warehouse for ${storageDays} extra days (≈ CNY ${factoryCny.toLocaleString("en")}, first ${STORAGE.factoryFreeDays} days free) vs local logistics depot (≈ CNY ${forwarderCny.toLocaleString("en")}). Confirm dry storage & re-inspect before domestic dispatch.`,
            "zh-Hans": `已经下单，建议照常排产、成品在工厂仓多存 ${storageDays} 天（约 ¥${factoryCny.toLocaleString("en")}，通常前 ${STORAGE.factoryFreeDays} 天免费，之后 ¥${STORAGE.factoryPerCbmDay}/m³/天）对比同城物流暂存仓（约 ¥${forwarderCny.toLocaleString("en")}）。书面约定防潮防压条件，发车前再拍一次验货照。`,
            "zh-Hant": `已經落單，建議成品喺工廠倉暫存 ${storageDays} 日（約 ¥${factoryCny.toLocaleString("en")}，首 ${STORAGE.factoryFreeDays} 日免費），對比物流倉約 ¥${forwarderCny.toLocaleString("en")}。書面約定防潮防壓條件，發車前再驗貨。`,
            ja: `発注済みなら生産を継続し、工場倉庫で ${storageDays} 日保管（約 ${factoryCny.toLocaleString("en")} 元）vs 国内物流倉庫（約 ${forwarderCny.toLocaleString("en")} 元）。発送前に再検品してください。`,
          }
        : {
            en: `Already ordered — keep production, store the goods ${storageDays} extra days. Factory warehouse ≈ CNY ${factoryCny.toLocaleString("en")} (first ${STORAGE.factoryFreeDays} days free, then ${STORAGE.factoryPerCbmDay}/m³/day) vs forwarder warehouse ≈ CNY ${forwarderCny.toLocaleString("en")} (${STORAGE.forwarderPerCbmDay}/m³/day). Agree storage conditions in writing (dry, covered, insured) and re-inspect before loading.`,
            "zh-Hans": `已经下单，建议照常生产、货做好多存 ${storageDays} 天：工厂仓约 ¥${factoryCny.toLocaleString("en")}（前 ${STORAGE.factoryFreeDays} 天免费，之后 ¥${STORAGE.factoryPerCbmDay}/m³/天），货代仓约 ¥${forwarderCny.toLocaleString("en")}（¥${STORAGE.forwarderPerCbmDay}/m³/天）。书面约定仓储条件（防潮、有盖、投保），装柜前再验一次货。`,
            "zh-Hant": `已經落單，建議照常生產、貨做好多存 ${storageDays} 日：工廠倉約 ¥${factoryCny.toLocaleString("en")}（首 ${STORAGE.factoryFreeDays} 日免費，之後 ¥${STORAGE.factoryPerCbmDay}/m³/日），貨代倉約 ¥${forwarderCny.toLocaleString("en")}（¥${STORAGE.forwarderPerCbmDay}/m³/日）。書面約定倉儲條件（防潮、有蓋、投保），裝櫃前再驗一次貨。`,
            ja: `発注済みなら生産は続け、完成品を ${storageDays} 日追加保管します。工場倉庫 約 ${factoryCny.toLocaleString("en")} 元（最初の ${STORAGE.factoryFreeDays} 日無料、以降 ${STORAGE.factoryPerCbmDay} 元/m³/日）vs フォワーダー倉庫 約 ${forwarderCny.toLocaleString("en")} 元（${STORAGE.forwarderPerCbmDay} 元/m³/日）。保管条件（防湿・屋根付き・保険）を書面で合意し、積込前に再検品してください。`,
          }
      : domestic
        ? {
            en: `Even shifted, the schedule is tight (RFQs & measure were due ${tl.latestRfq}). Consider shorter-lead / in-stock items for domestic dispatch; factory storage is the fallback (≈ CNY ${Math.min(factoryCny, forwarderCny).toLocaleString("en")} for ${storageDays} days).`,
            "zh-Hans": `推迟后时间仍然紧（询价复尺本应 ${tl.latestRfq} 启动）。可换交期短的现货款优先发国内专线；工厂暂存是兜底（${storageDays} 天约 ¥${Math.min(factoryCny, forwarderCny).toLocaleString("en")}）。`,
            "zh-Hant": `推遲後時間仍緊（詢價複尺本應 ${tl.latestRfq} 啟動）。可換短交期現貨優先走國內專線；工廠暫存作兜底（${storageDays} 日約 ¥${Math.min(factoryCny, forwarderCny).toLocaleString("en")}）。`,
            ja: `後ろ倒ししてもタイトです（見積期限 ${tl.latestRfq}）。短納期品への切替をご検討ください（保管目安 約 ${Math.min(factoryCny, forwarderCny).toLocaleString("en")} 元）。`,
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

export const DOMESTIC_STAGE_LABEL: Record<OrderStage, Record<Lang, string>> = {
  rfq_sent: { en: "Send RFQs & schedule measure", "zh-Hans": "发询价与预约复尺", "zh-Hant": "發詢價與預約複尺", ja: "見積依頼・採寸予約" },
  quoted: { en: "Compare factory quotes", "zh-Hans": "对比工厂直采报价", "zh-Hant": "對比工廠直採報價", ja: "工場見積の比較" },
  deposit: { en: "Pay deposit, start production", "zh-Hans": "付定金排产", "zh-Hant": "俾訂金排產", ja: "手付金・生産開始" },
  production: { en: "Production complete", "zh-Hans": "生产完工", "zh-Hant": "生產完工", ja: "生産完了" },
  qc: { en: "Factory QC & photo sign-off", "zh-Hans": "出厂质检拍照确认", "zh-Hant": "出廠質檢拍照確認", ja: "出荷前検品・写真確認" },
  warehouse: { en: "Packed for domestic dispatch", "zh-Hans": "防撞打包待发车", "zh-Hant": "防撞打包待發車", ja: "国内発送梱包完了" },
  shipped: { en: "Domestic freight departed", "zh-Hans": "国内专线发运", "zh-Hant": "國內專線發運", ja: "国内専用便出荷" },
  arrived: { en: "Arrived locally, book delivery", "zh-Hans": "到达同城、预约送装", "zh-Hant": "到達同城、預約送裝", ja: "現地到着・搬入予約" },
  delivered: { en: "Installed, inspect & ventilate", "zh-Hans": "上门安装与环保通风验收", "zh-Hant": "上門安裝與環保通風驗收", ja: "組立設置・換気検収" },
};

const DOMESTIC_STAGE_TIP: Record<OrderStage, Record<Lang, string>> = {
  rfq_sent: { en: "send each factory its RFQ and confirm on-site laser measuring slot", "zh-Hans": "把询价单发给源头工厂并预约定制件上门激光复尺", "zh-Hant": "把詢價單發給工廠並預約上門複尺", ja: "各工場へ見積依頼を送り現地採寸を予約する" },
  quoted: { en: "compare ex-factory prices, domestic freight & installation warranty", "zh-Hans": "核对出厂单价、国内专线入户费及上门安装质保条款", "zh-Hant": "核對出廠價、國內專線費與安裝質保", ja: "工場単価・国内配送料・設置保証を比較する" },
  deposit: { en: "pay the deposit (typically 30%) and lock ENF board & delivery dates", "zh-Hans": "付定金（一般 30%），在合同锁死 ENF 板材等级与交期", "zh-Hant": "俾訂金（一般 30%），鎖死 ENF 板材與交期", ja: "手付金（通常30%）を支払いENF等級と納期を確定する" },
  production: { en: "ask the factory for mid-production photos and board code checks", "zh-Hans": "让工厂发排产进度照并核对 ENF 板材喷码", "zh-Hant": "請工廠發進度照並核對板材噴碼", ja: "生産途中の写真と板材印字を確認する" },
  qc: { en: "check real QC photos before balance payment", "zh-Hans": "按出厂验货清单核对实拍照片与尺寸，书面确认后再付尾款", "zh-Hant": "按清單核對實拍相與尺寸，確認後付尾數", ja: "実物写真と寸法を確認し書面承認後に残金を支払う" },
  warehouse: { en: "confirm protective corner guards, wood frames & carton counts", "zh-Hans": "确认防撞护角、易碎件木框与总件数无误后装车", "zh-Hant": "確認防撞保護、木框與件數無誤後裝車", ja: "緩衝材・木枠・梱包数を確認して積込む" },
  shipped: { en: "track domestic freight waybill and confirm delivery window", "zh-Hans": "跟进国内专线物流单号，提前向物业报备货车进小区时段", "zh-Hant": "跟進物流單號並向物業報備貨車入場時段", ja: "国内便の追跡番号を確認し管理会社へ搬入届を出す" },
  arrived: { en: "book upstairs carry-in and installer arrival", "zh-Hans": "确认送货上楼入户与安装师傅同日衔接时间", "zh-Hant": "預約送貨上樓與安裝師傅到場時間", ja: "搬入と組立業者の同日スケジュールを確定する" },
  delivered: { en: "inspect before signing, test 220V/3C items, and ventilate per GB 50325", "zh-Hans": "签收前逐箱验货、通电试机，并按 GB 50325 充分通风检测达标后入住", "zh-Hant": "簽收前逐箱驗貨，並按 GB 50325 通風檢測達標後入伙", ja: "開梱検品・通電確認を行い、GB 50325準拠で換気後に入居する" },
};

export function stageLabel(stage: OrderStage, lang: Lang, market?: string): string {
  return (isDomesticMarket(market) ? DOMESTIC_STAGE_LABEL : STAGE_LABEL)[stage][lang];
}

export type Reminder = { stage: OrderStage; date: string; text: string };

/** 第一个没打勾的订单节点 + 计划日期 + 一段可直接粘贴的提醒文案 */
export function orderReminder(order: Partial<Record<OrderStage, string>> | undefined, tl: Timeline, lang: Lang, planName?: string, market?: string): Reminder | null {
  const stage = ORDER_STAGES.find((s) => !order?.[s]);
  if (!stage) return null;
  const domestic = isDomesticMarket(market ?? tl.market);
  const step = STAGE_STEP[stage];
  const quoteDays = domestic ? DOMESTIC_DURATIONS.quoting : DURATIONS.quoting;
  const date = step === "quoted"
    ? new Date(parse(tl.latestRfq) + quoteDays * DAY).toISOString().slice(0, 10)
    : stepDate(tl, step);
  const labels = domestic ? DOMESTIC_STAGE_LABEL : STAGE_LABEL;
  const tips = domestic ? DOMESTIC_STAGE_TIP : STAGE_TIP;
  const name = planName ? `「${planName}」` : "";
  const L: Record<Lang, string> = {
    en: `[Kanshan Home] Next step for your plan ${name}: ${labels[stage].en} — planned ${date}. To do: ${tips[stage].en}.`,
    "zh-Hans": `【看山家装】你的方案${name}下一步：${labels[stage]["zh-Hans"]}，计划 ${date}。要做：${tips[stage]["zh-Hans"]}。`,
    "zh-Hant": `【看山家裝】你嘅方案${name}下一步：${labels[stage]["zh-Hant"]}，計劃 ${date}。要做：${tips[stage]["zh-Hant"]}。`,
    ja: `【看山ホーム】プラン${name}の次のステップ：${labels[stage].ja}、予定 ${date}。やること：${tips[stage].ja}。`,
  };
  return { stage, date, text: L[lang] };
}
