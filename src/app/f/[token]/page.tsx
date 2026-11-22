// 工厂工作台（简体中文）：平台发给入驻工厂的专用链接。凭 token 只能看这家工厂收到的询价单、拼单和需求洞察，
// 看不到方案 id、户型和业主信息；每张询价单点进去就是在线回价页 /q/<token>，同楼盘拼单可直接提交满户阶梯报价。
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Kanshan } from "@/components/home/Kanshan";
import FactoryDeskClient from "@/components/home/FactoryDeskClient";
import { T } from "@/components/home/i18n";
import { loadFactoryDesk } from "@/lib/home/factoryDesk";
import { resolveFactoryToken } from "@/lib/home/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "工厂工作台 · 看山家装", robots: { index: false, follow: false } };

const TAG_KEY = { onTime: "tagOnTime", goodPack: "tagGoodPack", asDescribed: "tagAsDescribed", responsive: "tagResponsive", fairPrice: "tagFairPrice" } as const;
const yuan = (n: number) => `¥${Math.round(n).toLocaleString("en")}`;

export default async function FactoryDesk({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const factory = resolveFactoryToken(token);
  if (!factory) notFound();
  const desk = await loadFactoryDesk(factory);
  const { stats, insights } = desk;

  return (
    <main className="export factory-desk">
      <header className="ex-head">
        <div className="ex-brand">
          <Kanshan mood="wave" size={72} className="ex-kanshan" alt="刘看山" />
          <div>
            <div className="muted small">看山家装 · 工厂工作台</div>
            <h1>{desk.factory}</h1>
            <div className="muted">
              {desk.city ?? "大湾区"} · 目录在售 {desk.catalogItems} 款
              {desk.reviews ? ` · 业主口碑 ★${desk.reviews.avg}（${desk.reviews.count} 条）` : ""}
            </div>
          </div>
        </div>
      </header>

      <section className="fd-brief" aria-label="看山师傅提醒">
        <Kanshan mood="idle" size={40} className="fd-brief-avatar" />
        <div>
          <b>看山师傅帮你整理</b>
          {desk.brief.map((s, i) => <p key={i}>{s}</p>)}
        </div>
      </section>

      <section className="fd-kpis" aria-label="概览">
        <div><small>待回价</small><b>{stats.new}</b><span>{yuan(stats.openTargetCny)}</span></div>
        <div><small>已回价</small><b>{stats.quoted}</b></div>
        <div><small>业主已采用</small><b>{stats.accepted}</b></div>
        <div><small>询价货值（目标价）</small><b>{yuan(stats.targetCny)}</b><span>共 {stats.items} 件</span></div>
        <div><small>目的地</small><b className="fd-dests">{stats.dests.length ? stats.dests.map((d) => `${d.dest} ${d.n}`).join(" · ") : "—"}</b></div>
      </section>

      <FactoryDeskClient token={token} factory={desk.factory} rfqs={desk.rfqs} initialGroups={desk.groups} />

      {desk.rfqs.length > 0 && (
        <>
          <h2>海外需求洞察</h2>
          <div className="fd-insights">
            <div>
              <h3>热门款</h3>
              <ol>{insights.topItems.map((x) => <li key={x.id}>{x.nameCN}<span className="muted"> · {x.qty} 件 / {x.rfqs} 单</span></li>)}</ol>
            </div>
            <div>
              <h3>风格偏好</h3>
              {insights.styles.map((s) => (
                <div key={s.style} className="fd-bar"><span>{s.style}</span><i style={{ width: `${Math.max(4, s.share)}%` }} /><small>{s.share}%</small></div>
              ))}
            </div>
            <div>
              <h3>家庭特征</h3>
              {insights.families.length ? <ul>{insights.families.map((f) => <li key={f.label}>{f.label}<span className="muted"> · {f.n} 单</span></li>)}</ul> : <p className="muted small">业主没有填写家庭成员。</p>}
            </div>
          </div>
        </>
      )}

      {desk.reviews && desk.reviews.tags.length > 0 && (
        <>
          <h2>业主评价</h2>
          <div className="chip-row">{desk.reviews.tags.map((t) => <span key={t.tag} className="chip ok">{T[TAG_KEY[t.tag]]["zh-Hans"]} × {t.n}</span>)}</div>
          {desk.reviews.comments.length > 0 && <ul className="fd-comments">{desk.reviews.comments.map((c, i) => <li key={i}>★{c.rating} · {c.text}</li>)}</ul>}
        </>
      )}

      <p className="muted tiny ex-foot">
        本页由看山家装生成，只显示询价需要的信息：目的地、楼盘、型号数量、目标价和交期，不含业主姓名、联系方式、方案和户型。目录、目标价和工厂名为示意数据。请妥善保管本链接，不要转发。
      </p>
    </main>
  );
}
