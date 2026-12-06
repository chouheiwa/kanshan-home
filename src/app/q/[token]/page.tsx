// 工厂在线回价（简体中文）：工厂打开询价单里的链接，逐项填单价、附加费和条件，提交后业主那边自动审阅。
// 链接里是这张询价单专用的 token，不是方案 id：工厂只能看到、只能回复这一张单。
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AUTH_COOKIE, resolveAuthToken } from "@/lib/auth";
import { factoryMatchesCatalog, resolveFactorySessionFromUser } from "@/lib/factoryAuth";
import { b2bT } from "@/lib/home/factoryI18n";
import { loadDesign, loadFactoryTemplate, resolveRfqToken } from "@/lib/home/store";
import { buildRfqs, diffRfqSnapshot, materialCN, mergeLineSpecs, rfqFromSnapshot } from "@/lib/home/rfq";
import { findMarket, CN_NAME } from "@/lib/home/markets";
import { resolveServerLang } from "@/lib/i18nServer";
import FactoryReply from "@/components/home/FactoryReply";
import { LangProvider } from "@/components/home/ui";

export const dynamic = "force-dynamic";

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ lang?: string }>;
}) {
  const { token } = await params;
  const sp = searchParams ? await searchParams : undefined;
  const initialLang = await resolveServerLang(sp?.lang, "zh-Hans");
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
  const matchedFactory = Boolean(facSession && factoryMatchesCatalog(facSession.factory, rfq.factory));
  const factoryAuth = {
    signedIn: Boolean(authUser),
    isFactoryMember: Boolean(facSession),
    matchedFactory,
    canQuote: Boolean(facSession?.permissions.canQuote),
    factoryName: facSession?.factory.name,
  };
  return (
    <LangProvider initialLang={initialLang}>
    <main className="export factory">
      <header className="ex-head">
        <div>
          <div className="muted small">{b2bT(initialLang, "replyKicker")}</div>
          <h1>{rfq.no}</h1>
          <div className="muted">致：{rfq.factory}（{rfq.city}）· 目的地 {CN_NAME[m.code] ?? m.code} · 共 {rfq.lines.reduce((s, l) => s + l.qty, 0)} 件</div>
        </div>
      </header>
      {diff && (
        <section className="fd-banner warn" role="status">
          <b>{diff.removedOrder ? "提示：业主已在方案中移除了贵厂款式" : "提示：业主在发单后更新了方案需求"}</b>
          <ul>
            {diff.changes.map((c, idx) => (
              <li key={`${c.kind}-${c.itemId}-${c.floorCode ?? idx}`}>
                {c.floorCode ? `[${c.floorCode}] ` : ""}
                {c.kind === "added" && `新增：${c.nameCN}（${c.itemId}）× ${c.newQty}`}
                {c.kind === "removed" && `移除：${c.nameCN}（${c.itemId}）原 × ${c.oldQty}`}
                {c.kind === "qty" && `数量变动：${c.nameCN}（${c.itemId}）由 ${c.oldQty} 件改为 ${c.newQty} 件`}
                {c.kind === "spec_changed" && `规格/工艺变更：${c.nameCN}（${c.itemId}）由「${c.oldSpec ?? "原规格"}」变更为「${c.newSpec ?? "新规格"}」`}
              </li>
            ))}
          </ul>
          {!diff.removedOrder && <p className="small muted">下方明细已按最新需求列出，重新提交报价后将同步更新单据快照。</p>}
        </section>
      )}
      <section>
        <h2>{b2bT(initialLang, "replyReqHeading")}</h2>
        <ol className="ex-steps">{rfq.requirements.filter((r) => !r.startsWith("在线回价")).map((r, i) => <li key={i}>{r}</li>)}</ol>
      </section>
      <FactoryReply
        token={token}
        market={m.code}
        leadDays={rfq.leadDays}
        electric={rfq.lines.some((l) => l.item.electric) ? m.electricCert : undefined}
        lines={rfq.lines.map((l) => ({
          id: l.item.id,
          name: l.nameCN,
          qty: l.qty,
          size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`,
          material: materialCN(l.item.material),
          color: l.item.color,
          specs: mergeLineSpecs(l, m, d.household, d.petHome),
          target: l.target,
          ...(l.floorCode ? { floorCode: l.floorCode } : {}),
          ...(l.packingMark ? { packingMark: l.packingMark } : {}),
          ...(l.packingMarks?.length ? { packingMarks: l.packingMarks } : {}),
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
                ecoGrade: existing.ecoGrade,
                ecoReportNo: existing.ecoReportNo,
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
    </LangProvider>
  );
}
