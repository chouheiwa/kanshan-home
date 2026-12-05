// 知乎信号：?signals=1 每类提示的知乎讨论 + 原话逐字核对审计遥测；?questions=1 可以回答的知乎问题。
// 无知乎凭证时仍运行确定性逐字核对闸门自检（auditSource: "gate_self_check"），清晰标示核对通过与拦截条数。
import { isFactoryOnlyUser, resolveAuthSession } from "@/lib/auth";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { loadDesign } from "@/lib/home/store";
import { report } from "@/lib/home/budget";
import {
  OFFLINE_GATE_SELF_CHECK_NOTICE,
  offlineSampleQuestionsFor,
  questionsFor,
  runCitationGateSelfCheck,
  signalsWithAuditFor,
  zhihuAvailable,
} from "@/lib/zhihuSignals";
import { assertDesignAccess } from "@/lib/session";

export const maxDuration = 120;

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "read");
  if (denied) return denied;
  const blocked = limited([LIMITS.zhihu, clientKey(req)]);
  if (blocked) return blocked;
  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });
  const u = new URL(req.url).searchParams;
  const wantSignals = Boolean(u.get("signals"));
  const wantQuestions = Boolean(u.get("questions"));
  const authUser = resolveAuthSession(req);
  const demoReadOnly = u.get("demo") === "1" || !authUser || isFactoryOnlyUser(authUser);
  if (demoReadOnly || !zhihuAvailable()) {
    const audit = wantSignals ? runCitationGateSelfCheck(report(d).compliance, d.market) : undefined;
    const questions = wantQuestions ? offlineSampleQuestionsFor(d) : [];
    return Response.json({
      available: false,
      signals: [],
      questions,
      ...(audit
        ? {
            audit,
            auditSource: "gate_self_check" as const,
            auditNotice: OFFLINE_GATE_SELF_CHECK_NOTICE,
          }
        : {}),
    });
  }
  const [sigRes, questions] = await Promise.all([
    wantSignals ? signalsWithAuditFor(report(d).compliance, d.market) : Promise.resolve(null),
    wantQuestions ? questionsFor(d) : Promise.resolve([]),
  ]);
  return Response.json(
    {
      available: true,
      signals: sigRes?.signals ?? [],
      ...(sigRes ? { audit: sigRes.audit, auditSource: sigRes.auditSource, auditNotice: sigRes.auditNotice } : {}),
      questions,
    },
    {
      headers: {
        "Cache-Control": "private, max-age=60",
      },
    },
  );
}
