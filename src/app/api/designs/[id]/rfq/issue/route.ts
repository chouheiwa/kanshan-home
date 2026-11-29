// POST /api/designs/[id]/rfq/issue
// 显式将方案询价单正式发送至佛山合作工厂收件箱并签发 /q/[token] 回价链接。
// 必须 C 端已登录（401 AUTH_REQUIRED），彻底切断打开 /d/[id] 即隐式灌水工厂收件箱的副作用。
import { authRequiredResponse, resolveAuthSession } from "@/lib/auth";
import { object } from "@/lib/home/importPlan";
import { buildRfqs, snapshotRfq } from "@/lib/home/rfq";
import { loadDesign, rfqToken } from "@/lib/home/store";
import { LIMITS, clientKey, limited } from "@/lib/rateLimit";
import { readBody } from "@/lib/requestBody";
import { assertDesignAccess } from "@/lib/session";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const denied = await assertDesignAccess(req, id, "write");
  if (denied) return denied;

  const authUser = resolveAuthSession(req);
  if (!authUser) {
    return authRequiredResponse("请先登录后再正式发送询价单给佛山工厂并生成回价链接。", {
      action: "rfq_issue",
    });
  }

  const blocked = limited([LIMITS.create, clientKey(req)]);
  if (blocked) return blocked;

  const d = await loadDesign(id);
  if (!d) return Response.json({ error: "not found" }, { status: 404 });

  let rfqNoFilter: string | undefined;
  try {
    const raw = await readBody(req, 8 * 1024);
    if (raw.length > 0) {
      const body = object(JSON.parse(raw.toString("utf8")));
      if (typeof body.rfqNo === "string" && body.rfqNo.trim()) {
        rfqNoFilter = body.rfqNo.trim();
      }
    }
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const baseRfqs = buildRfqs(d);
  const targets = rfqNoFilter ? baseRfqs.filter((r) => r.no === rfqNoFilter) : baseRfqs;
  if (!targets.length) {
    return Response.json({ error: "该方案暂无可发送的工厂询价单。" }, { status: 400 });
  }

  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(/:$/, "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost:3000";
  const origin = `${proto}://${host}`;

  const tokenByNo = new Map<string, string>();
  for (const r of targets) {
    const snap = snapshotRfq(r, d.market, d.household);
    const tok = rfqToken(d.id, r.no, snap);
    tokenByNo.set(r.no, tok);
  }

  const renderedWithLinks = buildRfqs(d, {
    replyUrl: (no) => {
      const tok = tokenByNo.get(no);
      return tok ? `${origin}/q/${tok}` : "";
    },
  });
  const textByNo = new Map(renderedWithLinks.map((r) => [r.no, r.text]));

  const issued = targets.map((r) => {
    const token = tokenByNo.get(r.no)!;
    return {
      no: r.no,
      factory: r.factory,
      city: r.city,
      token,
      replyPath: `/q/${token}`,
      replyUrl: `${origin}/q/${token}`,
      text: textByNo.get(r.no) ?? r.text,
    };
  });

  return Response.json({ ok: true, issued }, { headers: { "Cache-Control": "no-store" } });
}
