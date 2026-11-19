// 工厂在线回价（简体中文）：工厂打开询价单里的链接，逐项填单价和条件，提交后业主那边自动审阅。
// 链接里是这张询价单专用的 token，不是方案 id：工厂只能看到、只能回复这一张单。
import { notFound } from "next/navigation";
import { loadDesign, resolveRfqToken } from "@/lib/home/store";
import { buildRfqs } from "@/lib/home/rfq";
import { findMarket, CN_NAME } from "@/lib/home/markets";
import FactoryReply from "@/components/home/FactoryReply";

export const dynamic = "force-dynamic";

export default async function QuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ref = resolveRfqToken(token);
  const d = ref ? await loadDesign(ref.designId) : null;
  if (!ref || !d) notFound();
  const rfq = buildRfqs(d).find((r) => r.no === ref.rfqNo);
  if (!rfq) notFound();
  const m = findMarket(d.market)!;
  const existing = d.quotes?.find((q) => q.rfqNo === rfq.no);
  return (
    <main className="export factory">
      <header className="ex-head">
        <div>
          <div className="muted small">看山家装 · 工厂回价</div>
          <h1>{rfq.no}</h1>
          <div className="muted">致：{rfq.factory}（{rfq.city}）· 目的地 {CN_NAME[m.code] ?? m.code} · 共 {rfq.lines.reduce((s, l) => s + l.qty, 0)} 件</div>
        </div>
      </header>
      <section>
        <h2>询价要求</h2>
        <ol className="ex-steps">{rfq.requirements.filter((r) => !r.startsWith("在线回价")).map((r, i) => <li key={i}>{r}</li>)}</ol>
      </section>
      <FactoryReply
        token={token}
        leadDays={rfq.leadDays}
        electric={rfq.lines.some((l) => l.item.electric) ? m.electricCert : undefined}
        lines={rfq.lines.map((l) => ({ id: l.item.id, name: l.nameCN, qty: l.qty, size: `${Math.round(l.item.w * 100)}×${Math.round(l.item.d * 100)}×${Math.round(l.item.h * 100)}`, target: l.target }))}
        existing={existing ? { submittedAt: new Date(existing.createdAt).toISOString().slice(0, 16).replace("T", " ") } : undefined}
      />
      <p className="muted tiny ex-foot">本页由看山家装生成；目录与目标价为示意数据，以工厂正式报价为准。提交后业主会收到逐项核对结果。</p>
    </main>
  );
}
