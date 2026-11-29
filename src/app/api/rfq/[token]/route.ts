// 工厂凭询价单 token 在线回价。token 只对应一张询价单：只能提交这张单的报价，拿不到方案的其他内容。
// 分层安全保护：
// - 首次/未采纳的单次报价允许凭一次性 token 提交；
// - 保存为本厂全局默认条款模板（saveTemplate: true）或修订业主已采纳的正式报价，必须校验工厂登录态（requireFactorySession + canQuote）及归属匹配。
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { requireFactorySession } from "@/lib/factoryAuth";
import { factoryName } from "@/lib/home/factoryInbox";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign, resolveRfqToken, saveFactoryTemplate, saveRfqSnapshot } from "@/lib/home/store";
import { buildRfqs, rfqFromSnapshot, snapshotRfq } from "@/lib/home/rfq";
import { object } from "@/lib/home/importPlan";
import { BodyTooLarge, readBody } from "@/lib/requestBody";
import { QuoteInputError, submitQuote } from "@/lib/home/quoteSubmit";
import type { FactoryTemplate } from "@/lib/home/types";

function factoryMatchesRfq(sessionFactory: { name: string; catalogKey: string | null }, rfqFactory: string): boolean {
  const target = factoryName(rfqFactory);
  const candidates = [
    sessionFactory.catalogKey ? factoryName(sessionFactory.catalogKey) : "",
    factoryName(sessionFactory.name),
    sessionFactory.catalogKey ?? "",
    sessionFactory.name,
  ].filter(Boolean);
  return candidates.some((c) => c === target || c === rfqFactory);
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const token = (await ctx.params).token;
  const blocked = limited([LIMITS.factory, token], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;
  const ref = resolveRfqToken(token);
  const d = ref ? await loadDesign(ref.designId) : null;
  const currentRfq = d && ref ? buildRfqs(d).find((r) => r.no === ref.rfqNo) : undefined;
  const rfq = currentRfq && (!ref?.snapshot || currentRfq.factory === ref.snapshot.factory)
    ? currentRfq
    : ref?.snapshot
    ? rfqFromSnapshot(ref.snapshot)
    : undefined;
  if (!ref || !d || !rfq) return Response.json({ error: "询价单不存在或已失效。" }, { status: 404 });
  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const existingQuote = d.quotes?.find((q) => q.rfqNo === rfq.no);
  const wantsSaveTemplate = input.saveTemplate === true;
  const wantsReviseAccepted = Boolean(existingQuote?.accepted);

  if (wantsSaveTemplate || wantsReviseAccepted) {
    const authUser = resolveAuthSession(req);
    if (!authUser) {
      return authRequiredResponse(
        wantsSaveTemplate
          ? "保存为全厂默认条款模板需先登录对应合作工厂账号。"
          : "修订业主已采纳的正式报价需先登录对应合作工厂账号。",
        { action: wantsSaveTemplate ? "rfq_save_template" : "rfq_revise_accepted", tab: "factory" },
      );
    }
    const factoryAuth = requireFactorySession(req, "canQuote");
    if (!factoryAuth.ok) return factoryAuth.response;
    if (!factoryMatchesRfq(factoryAuth.session.factory, rfq.factory)) {
      return Response.json(
        { error: "权限不足：当前登录工厂与本询价单目标工厂不一致，无权执行此操作。" },
        { status: 403 },
      );
    }
  }

  try {
    const out = await submitQuote(ref.designId, rfq, input, "form", { allowRevision: input.allowRevision === true });
    if (!out) return Response.json({ error: "询价单不存在或已失效。" }, { status: 404 });
    // 如果按最新方案提交了报价，同步更新快照，避免下次继续报差异
    if (currentRfq && currentRfq.factory === rfq.factory) {
      saveRfqSnapshot(token, snapshotRfq(currentRfq, d.market, d.household));
    }
    // 可选：保存为本厂默认回价条款模板（跨单一键套用；已通过工厂身份与归属强校验）
    if (wantsSaveTemplate) {
      const q = out.quote;
      const tpl: FactoryTemplate = {
        ...(q.taxMode ? { taxMode: q.taxMode } : {}),
        ...(q.deposit !== undefined ? { deposit: Math.round(q.deposit * 100) } : {}),
        ...(q.packaging ? { packaging: q.packaging } : {}),
        ...(q.certs ? { certs: q.certs } : {}),
        ...(q.validDays ? { validDays: q.validDays } : {}),
        ...(q.notes ? { notes: q.notes } : {}),
      };
      saveFactoryTemplate(rfq.factory, tpl);
    }
    return Response.json({ ok: true, rfqNo: rfq.no, revision: out.quote.revision ?? 1, needsReconfirm: !!out.quote.needsReconfirm }); // 不回传方案、预算或审阅结果
  } catch (e) {
    if (e instanceof QuoteInputError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
