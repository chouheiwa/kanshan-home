// 工厂回价：列出每张询价单的回价和审阅结果；提交（在线表单 / 粘贴微信回复）；采用或删除
import { requireOwnerSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { findIssuedRfqToken, loadDesign, updateDesign } from "@/lib/home/store";
import { buildRfqs } from "@/lib/home/rfq";
import { extrasTotalOf, reviewQuote } from "@/lib/home/quotes";
import { findMarket } from "@/lib/home/markets";
import type { ExpenseEntry } from "@/lib/home/constructionTypes";
import { QuoteInputError, submitQuote } from "@/lib/home/quoteSubmit";
import { report } from "@/lib/home/budget";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";
import type { Design } from "@/lib/home/types";

/** 纯只读列举：仅回显已显式签发的回价链接，绝不在 GET 阶段隐式向工厂收件箱写入 rfq_tokens。 */
function listing(d: Design) {
  return buildRfqs(d).map((r) => {
    const quote = d.quotes?.find((q) => q.rfqNo === r.no);
    const issued = findIssuedRfqToken(d.id, r.no);
    return {
      no: r.no, factory: r.factory, city: r.city, items: r.lines.length,
      issued: Boolean(issued),
      replyPath: issued ? `/q/${issued.token}` : null,
      quote, review: quote ? reviewQuote(quote, r, d.market) : undefined,
    };
  });
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ rfqs: listing(d) });
}

async function body(req: Request) {
  return object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
}

/** 提交回价：mode=form 直接是结构化字段；mode=text 是粘贴的微信回复，先解析 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireOwnerSession(req, "请先登录后再提交或解析工厂回价。", { action: "submit_quote" });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  const blocked = limited([LIMITS.llm, clientKey(req)]);
  if (blocked) return blocked;
  let input: Record<string, unknown>;
  try {
    input = await body(req);
  } catch (e) {
    return Response.json({ error: "Invalid quote." }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }
  const d0 = await loadDesign(id);
  if (!d0) return Response.json({ error: "not found" }, { status: 404 });
  const rfq = buildRfqs(d0).find((r) => r.no === input.rfqNo || r.no.endsWith(`-${input.rfqNo}`));
  if (!rfq) return Response.json({ error: "Unknown RFQ." }, { status: 400 });
  let out;
  try {
    out = await submitQuote(id, rfq, input, input.mode === "text" ? "text" : "form");
  } catch (e) {
    if (e instanceof QuoteInputError) return Response.json({ error: e.message, parser: e.parser }, { status: e.status });
    throw e;
  }
  if (!out) return Response.json({ error: "not found" }, { status: 404 });
  const { design: d, quote, parser } = out;
  return Response.json({ parser, quote, review: reviewQuote(quote, rfq, d.market), rfqs: listing(d), ...report(d) });
}

/** 采用 / 取消采用（采用后到岸价按报价单价算），或删除：采纳工厂报价属商业履约动作，要求 C 端登录。 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireOwnerSession(req, "请先登录后再采纳或变更工厂报价，以便同步追踪后续排产履约进度。", {
    action: "accept_quote",
  });
  if (!auth.ok) return auth.response;
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;
  let input: Record<string, unknown>;
  try {
    input = await body(req);
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const recordToLedger = input.recordToLedger === true;
  const ledgerPaymentKind = input.ledgerPaymentKind === "final" ? "final" : "deposit";
  let ledgerEntry: ExpenseEntry | undefined;
  const d = await updateDesign(id, (x) => {
    const quotes = (x.quotes ?? []).flatMap((q) => (q.rfqNo !== input.rfqNo ? [q] : input.remove ? [] : [{ ...q, accepted: !!input.accepted, ...(input.accepted ? { needsReconfirm: undefined } : {}) }]));
    let nextConstruction = x.construction;
    if (recordToLedger && input.accepted === true && typeof input.rfqNo === "string") {
      const adopted = quotes.find((q) => q.rfqNo === input.rfqNo);
      const rfq = buildRfqs(x).find((r) => r.no === input.rfqNo);
      if (adopted && rfq) {
        const byId = new Map(adopted.lines.map((l) => [l.itemId, l.unitCny]));
        const linesSum = rfq.lines.reduce((s, l) => s + (byId.get(l.item.id) ?? 0) * l.qty, 0);
        const totalCny = Math.round(linesSum + extrasTotalOf(adopted.extras));
        const depositRatio = adopted.deposit !== undefined && adopted.deposit > 0 && adopted.deposit < 1 ? adopted.deposit : 0.3;
        const payRatio = ledgerPaymentKind === "final" ? Math.max(0.05, 1 - depositRatio) : depositRatio;
        const m = findMarket(x.market);
        const rate = m?.perCny ?? 1;
        const amountLocal = Math.max(1, Math.round(totalCny * payRatio * rate));
        const isCabinetRfq = rfq.lines.some((l) => l.item.id.startsWith("CAB-CUSTOM-"));
        const entryId = `exp_rfq_${adopted.rfqNo.replace(/[^A-Za-z0-9]/g, "")}_${ledgerPaymentKind}`;
        const existingExpenses = x.construction?.ledger?.expenses ?? [];
        const entry: ExpenseEntry = {
          id: entryId,
          category: isCabinetRfq ? "custom_cabinets" : "furniture",
          amountLocal,
          paymentKind: ledgerPaymentKind,
          vendor: adopted.factory,
          date: new Date().toISOString().slice(0, 10),
          note: `${adopted.rfqNo} · ${ledgerPaymentKind === "final" ? `尾款 (${Math.round(payRatio * 100)}%)` : `定金 (${Math.round(payRatio * 100)}%)`} · 总价 ¥${totalCny}`,
          createdAt: Date.now(),
        };
        ledgerEntry = entry;
        nextConstruction = {
          ...(x.construction ?? {}),
          ledger: {
            ...(x.construction?.ledger ?? {}),
            expenses: [...existingExpenses.filter((e) => e.id !== entryId), entry],
          },
        };
      }
    }
    return { ...x, quotes, ...(nextConstruction ? { construction: nextConstruction } : {}) };
  });
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ rfqs: listing(d), design: d, ...(ledgerEntry ? { ledgerEntry } : {}), ...report(d) });
}
