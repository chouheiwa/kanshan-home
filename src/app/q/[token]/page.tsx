// 工厂在线回价（简体中文）：工厂打开询价单里的链接，逐项填单价、附加费和条件，提交后业主那边自动审阅。
// 链接里是这张询价单专用的 token，不是方案 id：工厂只能看到、只能回复这一张单。
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AUTH_COOKIE, resolveAuthToken } from "@/lib/auth";
import { resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { factoryName } from "@/lib/home/factoryInbox";
import { loadDesign, loadFactoryTemplate, resolveRfqToken } from "@/lib/home/store";
import { buildRfqs, diffRfqSnapshot, itemSpecsCN, materialCN, rfqFromSnapshot } from "@/lib/home/rfq";
import { findMarket, CN_NAME } from "@/lib/home/markets";
import FactoryReply from "@/components/home/FactoryReply";

export const dynamic = "force-dynamic";

export default async function QuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ref = resolveRfqToken(token);
  const d = ref ? await loadDesign(ref.designId) : null;
  if (!ref || !d) notFound();
  const currentRfq = buildRfqs(d).find((r) => r.no === ref.rfqNo);
  const rfq = currentRfq && (!ref.snapshot || currentRfq.factory === ref.snapshot.factory)
    ? currentRfq
    : ref.snapshot
    ? rfqFromSnapshot(ref.snapshot)
    : undefined;
  if (!rfq) notFound();
  const m = findMarket(d.market)!;
  const existing = d.quotes?.find((q) => q.rfqNo === rfq.no);
  const diff = ref.snapshot ? diffRfqSnapshot(ref.snapshot, currentRfq) : null;
  const template = loadFactoryTemplate(rfq.factory);
  const cookieStore = await cookies();
  const authUser = resolveAuthToken(cookieStore.get(AUTH_COOKIE)?.value);
  const facSession = resolveFactorySessionFromUser(authUser);
  const targetFac = factoryName(rfq.factory);
  const matchedFactory = Boolean(
    facSession &&
      [
        facSession.factory.catalogKey ? factoryName(facSession.factory.catalogKey) : "",
        factoryName(facSession.factory.name),
        facSession.factory.catalogKey ?? "",
        facSession.factory.name,
      ].some((c) => c && (c === targetFac || c === rfq.factory)),
  );
  const factoryAuth = {
    signedIn: Boolean(authUser),
    isFactoryMember: Boolean(facSession),
    matchedFactory,
    canQuote: Boolean(facSession?.permissions.canQuote),
    factoryName: facSession?.factory.name,
  };
  return (
    <main className="export factory">
      <header className="ex-head">
        <div>
          <div className="muted small">看山家装 · 工厂回价</div>
          <h1>{rfq.no}</h1>
          <div className="muted">致：{rfq.factory}（{rfq.city}）· 目的地 {CN_NAME[m.code] ?? m.code} · 共 {rfq.lines.reduce((s, l) => s + l.qty, 0)} 件</div>
        </div>
      </header>
      {diff && (
        <section className="fd-banner warn" role="status">
          <b>{diff.removedOrder ? "提示：业主已在方案中移除了贵厂款式" : "提示：业主在发单后更新了方案需求"}</b>
          <ul>
            {diff.changes.map((c) => (
              <li key={`${c.kind}-${c.itemId}`}>
                {c.kind === "added" && `新增：${c.nameCN}（${c.itemId}）× ${c.newQty}`}
                {c.kind === "removed" && `移除：${c.nameCN}（${c.itemId}）原 × ${c.oldQty}`}
                {c.kind === "qty" && `数量变动：${c.nameCN}（${c.itemId}）由 ${c.oldQty} 件改为 ${c.newQty} 件`}
              </li>
            ))}
          </ul>
          {!diff.removedOrder && <p className="small muted">下方明细已按最新需求列出，重新提交报价后将同步更新单据快照。</p>}
        </section>
      )}
      <section>
        <h2>询价要求</h2>
        <ol className="ex-steps">{rfq.requirements.filter((r) => !r.startsWith("在线回价")).map((r, i) => <li key={i}>{r}</li>)}</ol>
      </section>
      <FactoryReply
        token={token}
        leadDays={rfq.leadDays}
        electric={rfq.lines.some((l) => l.item.electric) ? m.electricCert : undefined}
        lines={rfq.lines.map((l) => ({
          id: l.item.id,
          name: l.nameCN,
          qty: l.qty,
          size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`,
          material: materialCN(l.item.material),
          color: l.item.color,
          specs: itemSpecsCN(l.item, m, d.household),
          target: l.target,
        }))}
        existing={
          existing
            ? {
                submittedAt: new Date(existing.createdAt).toISOString().slice(0, 16).replace("T", " "),
                lines: existing.lines,
                taxMode: existing.taxMode,
                extras: existing.extras,
                leadDays: existing.leadDays,
                deposit: existing.deposit,
                packaging: existing.packaging,
                certs: existing.certs,
                validDays: existing.validDays,
                notes: existing.notes,
                accepted: existing.accepted,
                revision: existing.revision,
                needsReconfirm: existing.needsReconfirm,
              }
            : undefined
        }
        template={template ?? undefined}
        factoryAuth={factoryAuth}
      />
      <p className="muted tiny ex-foot">本页由看山家装生成；目录与目标价为示意数据，以工厂正式报价为准。提交后业主会收到逐项核对结果。</p>
    </main>
  );
}
