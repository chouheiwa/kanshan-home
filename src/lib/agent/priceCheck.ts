// 回合结束时强制算价格：本轮改了家具，但最后一次改动之后没有算过到岸价（模型忘了，或者步数用完），
// 由系统补算，并在回复末尾附一段程序生成的价格小结。数字全部来自 report()，不经过模型。
import { computeBudget } from "../home/budget";
import { buildTimeline } from "../home/timeline";
import type { Design, Lang, ToolTrace } from "../home/types";

/** 会改变家具清单（从而改变价格）的工具；移动位置、换墙色不影响价格 */
export const PRICE_TOOLS = ["place_item", "place_items", "replace_item", "remove_item", "clear_room"];

/** 最后一次成功改动家具之后，有没有成功算过价格 */
export function needsPriceCheck(traces: Pick<ToolTrace, "name" | "ok">[]): boolean {
  let lastEdit = -1;
  let lastBudget = -1;
  traces.forEach((t, i) => {
    if (!t.ok) return;
    if (PRICE_TOOLS.includes(t.name)) lastEdit = i;
    if (t.name === "get_budget") lastBudget = i;
  });
  return lastEdit >= 0 && lastBudget < lastEdit;
}

const isCn = (code?: string | null) => String(code ?? "").trim().toUpperCase() === "CN";
const money = (currency: string, n: number) => `${currency} ${Math.round(n).toLocaleString("en")}`;

/** 价格小结（四种语言）：合计、件数、可能区间、比本地零售省多少、入住日倒排的最晚询价日 */
export function priceFooter(d: Pick<Design, "placements" | "market" | "quotes" | "moveIn">, lang: Lang, today?: string): string | null {
  if (!d.placements.length) return null;
  const b = computeBudget(d.placements, d.market, d.quotes);
  if (!b.lines.length) return null;
  const cn = isCn(d.market);
  const c = b.currency;
  const total = cn ? `¥${Math.round(b.totalLocal).toLocaleString("en")}` : money(c, b.totalLocal);
  const range = cn
    ? `¥${Math.round(b.lowLocal).toLocaleString("en")}–${Math.round(b.highLocal).toLocaleString("en")}`
    : `${money(c, b.lowLocal)}–${Math.round(b.highLocal).toLocaleString("en")}`;
  const n = b.lines.length;
  const save = b.savingPct > 0 ? b.savingPct : 0;
  const tl = d.moveIn ? buildTimeline(b, d.moveIn, today) : null;
  const late = tl && tl.slackDays < 0 ? -tl.slackDays : 0;
  if (cn) {
    const cnParts: Record<Lang, string[]> = {
      en: [
        `**Domestic factory-direct total (system checked, incl. dedicated-line delivery & in-home installation):** ${total} (CNY) for ${n} items (likely ${range})${save ? `, about ${save}% less than domestic showrooms` : ""}.`,
        tl ? (late ? `Counting back from your move-in date you are ${late} days past the latest factory order date (${tl.latestRfq}) — send RFQs now or adjust the delivery date.` : `Send factory RFQs by ${tl.latestRfq} to make your move-in date.`) : "",
      ],
      "zh-Hans": [
        `**国内工厂直采总价（系统核算，含专线物流入户与上门安装）**：${total}，共 ${n} 件（可能区间 ${range}）${save ? `，比本地卖场同类约省 ${save}%` : ""}。`,
        tl ? (late ? `按入住日倒排，已比最晚发询价日（${tl.latestRfq}）晚了 ${late} 天，建议尽快发单排产或适当延后入住。` : `要赶上入住日，建议最晚 ${tl.latestRfq} 向佛山工厂发询价单。`) : "",
      ],
      "zh-Hant": [
        `**國內工廠直採總價（系統核算，含專線物流入戶與上門安裝）**：${total}，共 ${n} 件（可能區間 ${range}）${save ? `，比本地賣場同類約慳 ${save}%` : ""}。`,
        tl ? (late ? `按入伙日倒排，已比最遲詢價日（${tl.latestRfq}）遲咗 ${late} 日，請盡快發單排產。` : `要趕及入伙，建議最遲 ${tl.latestRfq} 向工廠發詢價單。`) : "",
      ],
      ja: [
        `**中国国内工場直買総額（システム試算・専用便搬入および設置込み）**：${total}、計 ${n} 点（想定範囲 ${range}）${save ? `。国内量販店より約 ${save}% 節約できます` : ""}。`,
        tl ? (late ? `入居日から逆算すると見積依頼期限（${tl.latestRfq}）を ${late} 日過ぎています。早めに発注するか日程を調整してください。` : `入居日に間に合わせるには、${tl.latestRfq} までに工場へ見積依頼を送ってください。`) : "",
      ],
    };
    return cnParts[lang].filter(Boolean).join(" ");
  }
  const parts: Record<Lang, string[]> = {
    en: [
      `**Landed cost (checked by the system):** ${total} for ${n} items (likely ${range})${save ? `, about ${save}% less than buying the same set locally` : ""}.`,
      tl ? (late ? `Counting back from your move-in date you are ${late} days past the latest RFQ date (${tl.latestRfq}) — send RFQs now or plan for a later delivery.` : `Send RFQs by ${tl.latestRfq} to make your move-in date.`) : "",
    ],
    "zh-Hans": [
      `**到岸价（系统核算）**：${total}，共 ${n} 件（可能区间 ${range}）${save ? `，比在本地买同样一套约省 ${save}%` : ""}。`,
      tl ? (late ? `按入住日倒排，已经比最晚询价日（${tl.latestRfq}）晚了 ${late} 天，请尽快发询价单，或者考虑晚一点送货。` : `要赶上入住日，最晚 ${tl.latestRfq} 发询价单。`) : "",
    ],
    "zh-Hant": [
      `**到岸價（系統核算）**：${total}，共 ${n} 件（可能區間 ${range}）${save ? `，比喺本地買同一套大約慳 ${save}%` : ""}。`,
      tl ? (late ? `按入伙日倒排，已經比最遲詢價日（${tl.latestRfq}）遲咗 ${late} 日，請盡快發詢價單，或者考慮遲啲送貨。` : `要趕得切入伙，最遲 ${tl.latestRfq} 發詢價單。`) : "",
    ],
    ja: [
      `**到着価格（システム試算）**：${total}、計 ${n} 点（想定範囲 ${range}）${save ? `。同じセットを現地で買うより約 ${save}% 安くなります` : ""}。`,
      tl ? (late ? `入居日から逆算すると、見積依頼の期限（${tl.latestRfq}）を ${late} 日過ぎています。すぐに見積依頼を送るか、配送を遅らせることを検討してください。` : `入居日に間に合わせるには、${tl.latestRfq} までに見積依頼を送ってください。`) : "",
    ],
  };
  return parts[lang].filter(Boolean).join(" ");
}
