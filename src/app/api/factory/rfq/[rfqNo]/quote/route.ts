// POST /api/factory/rfq/[rfqNo]/quote：认证工厂（owner / estimator）直接对属于本厂的询价单提交或修订报价，支持保存为本厂常用条款模板。
// 严格租户隔离：只能回复归属本厂 catalog_key 的询价单，绝不向工厂泄露 design_id、home_id 或任何业主 PII。
import {
  DEMO_FACTORY_QUOTE_PROTECTED_ERROR,
  factoryMatchesCatalog,
  isProtectedDemoFactory,
  isProtectedDemoRfqTarget,
  requireFactorySession,
  resolveFactoryCatalogKeys,
} from "@/lib/factoryAuth";
import { object } from "@/lib/home/importPlan";
import { QuoteInputError, submitQuote } from "@/lib/home/quoteSubmit";
import { buildRfqs, rfqFromSnapshot, snapshotRfq } from "@/lib/home/rfq";
import {
  issuedRfqs,
  loadDesign,
  saveFactoryTemplate,
  saveRfqSnapshot,
} from "@/lib/home/store";
import type { FactoryTemplate } from "@/lib/home/types";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { BodyTooLarge, readBody } from "@/lib/requestBody";

export async function POST(req: Request, ctx: { params: Promise<{ rfqNo: string }> }) {
  const auth = requireFactorySession(req, "canQuote");
  if (!auth.ok) return auth.response;

  const blocked = limited([LIMITS.factory, auth.session.factory.id], [LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  const rfqNo = decodeURIComponent((await ctx.params).rfqNo || "").trim();
  if (!rfqNo || rfqNo.length > 64) {
    return Response.json({ error: "询价单号无效。" }, { status: 400 });
  }

  let input: Record<string, unknown>;
  try {
    input = object(JSON.parse((await readBody(req, 64 * 1024)).toString("utf8")));
  } catch (e) {
    return Response.json({ error: "提交内容无效。" }, { status: e instanceof BodyTooLarge ? 413 : 400 });
  }

  const catalogKeys = resolveFactoryCatalogKeys(auth.session.factory);
  const primaryCatalogFactory = catalogKeys[0] || auth.session.factory.name;
  const candidate = issuedRfqs(catalogKeys).find((t) => t.rfqNo === rfqNo);
  if (!candidate) {
    return Response.json({ error: "询价单不存在或不属于贵厂。" }, { status: 404 });
  }

  const d = await loadDesign(candidate.designId);
  if (!d) {
    return Response.json({ error: "询价单已失效。" }, { status: 404 });
  }

  if (isProtectedDemoRfqTarget(auth.session.factory.id, candidate.designId)) {
    return Response.json({ error: DEMO_FACTORY_QUOTE_PROTECTED_ERROR }, { status: 403 });
  }

  const currentRfq = buildRfqs(d).find((r) => r.no === rfqNo && factoryMatchesCatalog(auth.session.factory, r.factory));
  const snap = candidate.snapshot && factoryMatchesCatalog(auth.session.factory, candidate.snapshot.factory) ? candidate.snapshot : undefined;
  const rfq = currentRfq ?? (snap ? rfqFromSnapshot(snap) : undefined);
  if (!rfq) {
    return Response.json({ error: "无权操作其他工厂的询价单。" }, { status: 403 });
  }

  try {
    const out = await submitQuote(candidate.designId, rfq, input, "form", {
      allowRevision: input.allowRevision === true,
    });
    if (!out) return Response.json({ error: "询价单不存在或已失效。" }, { status: 404 });

    if (currentRfq) {
      saveRfqSnapshot(candidate.token, snapshotRfq(currentRfq, d.market, d.household));
    }
    if (input.saveTemplate === true && !isProtectedDemoFactory(auth.session.factory.id)) {
      const q = out.quote;
      const tpl: FactoryTemplate = {
        ...(q.taxMode ? { taxMode: q.taxMode } : {}),
        ...(q.deposit !== undefined ? { deposit: Math.round(q.deposit * 100) } : {}),
        ...(q.packaging ? { packaging: q.packaging } : {}),
        ...(q.certs ? { certs: q.certs } : {}),
        ...(q.ecoGrade ? { ecoGrade: q.ecoGrade } : {}),
        ...(q.ecoReportNo ? { ecoReportNo: q.ecoReportNo } : {}),
        ...(q.validDays ? { validDays: q.validDays } : {}),
        ...(q.notes ? { notes: q.notes } : {}),
      };
      saveFactoryTemplate(primaryCatalogFactory, tpl);
    }

    return Response.json({
      ok: true,
      rfqNo: rfq.no,
      revision: out.quote.revision ?? 1,
      needsReconfirm: !!out.quote.needsReconfirm,
      quotedBy: auth.session.user.displayName,
    });
  } catch (e) {
    if (e instanceof QuoteInputError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
