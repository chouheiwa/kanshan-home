"use client";

// 工厂工作台交互区（简体中文）：
// 1. 询价单列表：按状态 / 目的地 / 关键词筛选、导出 CSV、查看款式色块与单品工艺要求、一键复制车间核价单、提示业主需求变更。
// 2. 同楼盘拼单：支持直接提交 / 修改满户阶梯报价（实时预览当前户数与下一档折后价），同步反哺业主同楼盘社群促成团。
import { useMemo, useState } from "react";
import { inboxToCsv, workshopCopyText, type FactoryGroup, type InboxRfq } from "@/lib/home/factoryInbox";
import { discountLabelCN, type GroupFactoryQuote, type GroupQuoteEval, type GroupTier } from "@/lib/home/groupQuote";

const STATUS: Record<InboxRfq["status"], [string, string]> = { new: ["待回价", "warn"], quoted: ["已回价", "plain"], accepted: ["业主已采用", "ok"] };
const yuan = (n: number) => `¥${Math.round(n).toLocaleString("en")}`;
const date = (t: number) => new Date(t).toISOString().slice(0, 10);

type StatusFilter = "all" | "new" | "quoted" | "accepted" | "urgent";

const DEFAULT_TIERS = (households: number): GroupTier[] => [
  { minHouseholds: Math.max(2, Math.min(households, 2)), discountPct: 5 },
  { minHouseholds: Math.max(4, households + 1), discountPct: 10, freeDelivery: true },
  { minHouseholds: Math.max(6, households + 3), discountPct: 15, freeCrating: true, freeDelivery: true },
];

function GroupQuoteEditor({
  token,
  group,
  onSaved,
  onCancel,
}: {
  token: string;
  group: FactoryGroup;
  onSaved: (quote: GroupFactoryQuote, evaluation: GroupQuoteEval) => void;
  onCancel: () => void;
}) {
  const existing = group.quote;
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      group.lines.map((l) => {
        const hit = existing?.lines.find((x) => x.itemId === l.id);
        return [l.id, hit ? String(hit.baseUnitCny) : String(l.target)];
      }),
    ),
  );
  const [tiers, setTiers] = useState<GroupTier[]>(() =>
    existing?.tiers.length ? existing.tiers.map((t) => ({ ...t })) : DEFAULT_TIERS(group.households),
  );
  const [leadDays, setLeadDays] = useState(existing?.leadDays ? String(existing.leadDays) : String(group.leadDays));
  const [deposit, setDeposit] = useState(existing?.deposit !== undefined ? String(Math.round(existing.deposit * 100)) : "30");
  const [validDays, setValidDays] = useState(existing?.validDays ? String(existing.validDays) : "15");
  const [perHouseholdPack, setPerHouseholdPack] = useState(existing ? existing.perHouseholdPack : true);
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sortedTiers = [...tiers]
    .filter((t) => t.minHouseholds >= 2 && t.discountPct >= 1 && t.discountPct <= 50)
    .sort((a, b) => a.minHouseholds - b.minHouseholds);
  const activeTier = [...sortedTiers].reverse().find((t) => group.households >= t.minHouseholds) ?? null;
  const nextTier = sortedTiers.find((t) => t.minHouseholds > group.households) ?? null;
  const baseTotal = Math.round(group.lines.reduce((s, l) => s + (Number(prices[l.id]) || 0) * l.total, 0));
  const activeTotal = activeTier ? Math.round(baseTotal * (1 - activeTier.discountPct / 100)) : baseTotal;
  const nextTotal = nextTier ? Math.round(baseTotal * (1 - nextTier.discountPct / 100)) : null;

  function updateTier(idx: number, patch: Partial<GroupTier>) {
    setTiers((list) => list.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/factory/${token}/group-quotes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: group.id,
          lines: group.lines
            .filter((l) => Number(prices[l.id]) > 0)
            .map((l) => ({ itemId: l.id, baseUnitCny: Number(prices[l.id]) })),
          tiers,
          leadDays: Number(leadDays) || undefined,
          deposit: Number(deposit) || undefined,
          validDays: Number(validDays) || undefined,
          perHouseholdPack,
          notes,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      onSaved(j.quote, j.eval);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gq-form" onSubmit={submit}>
      <div className="row-between">
        <b>拼单阶梯报价（{group.estate} · 当前 {group.households} 户，合并 {group.qty} 件）</b>
        <button type="button" className="btn-pill ghost small" onClick={() => setPrices(Object.fromEntries(group.lines.map((l) => [l.id, String(l.target)])))}>
          按目标价填入基准价
        </button>
      </div>

      <table className="ex-table factory-table">
        <thead>
          <tr>
            <th>款式</th>
            <th>规格 / 材质</th>
            <th className="num">合并数量</th>
            <th className="num">目标价</th>
            <th className="num">单户基准出厂价（元）</th>
          </tr>
        </thead>
        <tbody>
          {group.lines.map((l) => (
            <tr key={l.id}>
              <td data-label="款式">
                <span className="fr-item">
                  <span className="swatch" style={{ background: l.color }} />
                  <span><b>{l.nameCN}</b> <small className="muted">{l.id}</small></span>
                </span>
              </td>
              <td data-label="规格 / 材质">{l.size} cm · <span className="muted">{l.material}</span></td>
              <td className="num" data-label="合并数量">{l.total} 件（{l.households} 户）</td>
              <td className="num" data-label="目标价">{yuan(l.target)}</td>
              <td className="num" data-label="单户基准出厂价">
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={prices[l.id] ?? ""}
                  onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))}
                  aria-label={`${l.nameCN} 基准价`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="gq-tiers">
        <div className="row-between">
          <span className="small"><b>满户阶梯优惠（将直接展示给同楼盘邻居，吸引拼团凑档）</b></span>
          {tiers.length < 4 && (
            <button
              type="button"
              className="btn-pill ghost small"
              onClick={() => {
                const last = tiers[tiers.length - 1];
                setTiers((t) => [...t, { minHouseholds: (last?.minHouseholds ?? 2) + 2, discountPct: Math.min(40, (last?.discountPct ?? 5) + 5) }]);
              }}
            >
              + 添加档位
            </button>
          )}
        </div>
        {tiers.map((t, idx) => (
          <div key={idx} className="gq-tier-row">
            <label>
              满 <input type="number" min={2} max={100} value={t.minHouseholds} onChange={(e) => updateTier(idx, { minHouseholds: Number(e.target.value) })} /> 户
            </label>
            <label>
              立减 <input type="number" min={1} max={50} value={t.discountPct} onChange={(e) => updateTier(idx, { discountPct: Number(e.target.value) })} /> %
              <span className="muted tiny">（{discountLabelCN(t.discountPct || 0)}）</span>
            </label>
            <label className="gq-chk">
              <input type="checkbox" checked={!!t.freeDelivery} onChange={(e) => updateTier(idx, { freeDelivery: e.target.checked })} /> 免送仓费
            </label>
            <label className="gq-chk">
              <input type="checkbox" checked={!!t.freeCrating} onChange={(e) => updateTier(idx, { freeCrating: e.target.checked })} /> 免木架费
            </label>
            {tiers.length > 1 && (
              <button type="button" className="link-btn" onClick={() => setTiers((list) => list.filter((_, i) => i !== idx))}>删除</button>
            )}
          </div>
        ))}
      </div>

      <div className="fr-total-bar">
        <span>基准总货值：<b>{yuan(baseTotal)}</b></span>
        <span>
          当前 {group.households} 户实收：<b>{yuan(activeTotal)}</b>
          {activeTier ? `（已享 ${discountLabelCN(activeTier.discountPct)}）` : "（暂未达最低档）"}
        </span>
        {nextTier && nextTotal !== null && (
          <span className="fr-grand">满 {nextTier.minHouseholds} 户（再差 {nextTier.minHouseholds - group.households} 户）：<b>{yuan(nextTotal)}</b>（{discountLabelCN(nextTier.discountPct)}）</span>
        )}
      </div>

      <div className="field-grid">
        <label className="field"><span>合并生产交期（天，要求 {group.leadDays} 天内）</span><input type="number" min={1} value={leadDays} onChange={(e) => setLeadDays(e.target.value)} /></label>
        <label className="field"><span>定金比例（%）</span><input type="number" min={0} max={100} value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        <label className="field"><span>报价有效期（天）</span><input type="number" min={1} value={validDays} onChange={(e) => setValidDays(e.target.value)} /></label>
      </div>
      <label className="fr-check">
        <input type="checkbox" checked={perHouseholdPack} onChange={(e) => setPerHouseholdPack(e.target.checked)} />
        <span>确认按户分开包装、每箱外箱贴匿名户号唛头（A / B / C…），装箱单按户分列</span>
      </label>
      <label className="field"><span>补充说明（可选）</span><input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} placeholder="例如：截单后统一付定金排产，可免费寄面料和木色小样" /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-gap">
        <button type="submit" className="btn-pill primary" disabled={busy}>{busy ? "提交中…" : "提交拼单阶梯价"}</button>
        <button type="button" className="btn-pill ghost" disabled={busy} onClick={onCancel}>取消</button>
      </div>
    </form>
  );
}

export default function FactoryDeskClient({
  token,
  factory,
  rfqs,
  initialGroups,
}: {
  token: string;
  factory: string;
  rfqs: InboxRfq[];
  initialGroups: FactoryGroup[];
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [destFilter, setDestFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [copiedNo, setCopiedNo] = useState("");
  const [groups, setGroups] = useState<FactoryGroup[]>(initialGroups);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);

  const dests = useMemo(() => [...new Set(rfqs.map((r) => r.dest))], [rfqs]);
  const counts = useMemo(
    () => ({
      all: rfqs.length,
      new: rfqs.filter((r) => r.status === "new").length,
      quoted: rfqs.filter((r) => r.status === "quoted").length,
      accepted: rfqs.filter((r) => r.status === "accepted").length,
      urgent: rfqs.filter((r) => r.urgency === "late" || r.urgency === "tight").length,
    }),
    [rfqs],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rfqs.filter((r) => {
      if (statusFilter === "urgent" && r.urgency !== "late" && r.urgency !== "tight") return false;
      if (statusFilter !== "all" && statusFilter !== "urgent" && r.status !== statusFilter) return false;
      if (destFilter !== "all" && r.dest !== destFilter) return false;
      if (q) {
        const hay = `${r.no} ${r.dest} ${r.estate ?? ""} ${r.lines.map((l) => `${l.id} ${l.nameCN}`).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rfqs, statusFilter, destFilter, query]);

  function exportCsv() {
    const csv = inboxToCsv(filtered);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${factory}-询价单-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyWorkshop(r: InboxRfq) {
    await navigator.clipboard.writeText(workshopCopyText(r)).catch(() => {});
    setCopiedNo(r.no);
    setTimeout(() => setCopiedNo((cur) => (cur === r.no ? "" : cur)), 1800);
  }

  return (
    <>
      <div className="row-between fd-sec-head">
        <h2>询价单</h2>
        {rfqs.length > 0 && (
          <button type="button" className="btn-pill ghost small" onClick={exportCsv}>
            导出 CSV（{filtered.length} 单）
          </button>
        )}
      </div>

      {rfqs.length > 0 && (
        <div className="fd-filters" role="region" aria-label="筛选询价单">
          <div className="fd-tabs" role="tablist">
            {(
              [
                ["all", "全部", counts.all],
                ["new", "待回价", counts.new],
                ["quoted", "已回价", counts.quoted],
                ["accepted", "已采用", counts.accepted],
                ["urgent", "交期急", counts.urgent],
              ] as const
            ).map(([id, label, n]) => (
              <button key={id} type="button" role="tab" aria-selected={statusFilter === id} className={statusFilter === id ? "on" : ""} onClick={() => setStatusFilter(id)}>
                {label} <em>{n}</em>
              </button>
            ))}
          </div>
          <div className="fd-filter-inputs">
            {dests.length > 1 && (
              <select value={destFilter} onChange={(e) => setDestFilter(e.target.value)} aria-label="按目的地筛选">
                <option value="all">全部目的地</option>
                {dests.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            )}
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜单号 / 楼盘 / 型号 / 品名" aria-label="搜索询价单" />
          </div>
        </div>
      )}

      {rfqs.length === 0 ? (
        <p className="muted">还没有询价单。</p>
      ) : filtered.length === 0 ? (
        <p className="muted">当前筛选条件下没有询价单。</p>
      ) : (
        <div className="fd-list">
          {filtered.map((r) => (
            <article key={r.token} className={`fd-rfq ${r.status}`}>
              <div className="fd-rfq-head">
                <div>
                  <b>{r.no}</b>{" "}
                  <span className={`chip ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
                  {r.quote?.revision && r.quote.revision > 1 && <span className="chip plain">修订 v{r.quote.revision}</span>}
                  {r.quote?.needsReconfirm && <span className="chip warn">待业主重新确认</span>}
                  {r.diff && <span className="chip risk">{r.diff.removedOrder ? "方案已移除" : "需求有变动"}</span>}
                  <div className="muted small">送往{r.dest}{r.estate ? ` · ${r.estate}` : ""} · {date(r.issuedAt)} 发出</div>
                </div>
                <div className="row-gap">
                  <button type="button" className="btn-pill ghost small" onClick={() => void copyWorkshop(r)}>
                    {copiedNo === r.no ? "已复制车间单 ✓" : "复制车间核价单"}
                  </button>
                  <a className={`btn-pill ${r.status === "new" ? "primary" : "ghost"}`} href={`/q/${r.token}`}>
                    {r.status === "new" ? "去回价" : r.status === "accepted" ? "查看 / 修订报价" : "查看 / 修改报价"}
                  </a>
                </div>
              </div>

              {r.diff && (
                <div className="fd-diff-note">
                  <b>{r.diff.removedOrder ? "业主已将贵厂款式从方案移除：" : "业主发单后调整了需求："}</b>
                  {r.diff.changes
                    .map((c) =>
                      c.kind === "added"
                        ? `新增 ${c.nameCN}×${c.newQty}`
                        : c.kind === "removed"
                        ? `移除 ${c.nameCN}×${c.oldQty}`
                        : `${c.nameCN} ${c.oldQty}→${c.newQty} 件`,
                    )
                    .join("；")}
                </div>
              )}

              <dl className="fd-meta">
                <div><dt>件数</dt><dd>{r.qty} 件 · {r.lines.length} 款</dd></div>
                <div><dt>目标货值</dt><dd>{yuan(r.targetCny)}</dd></div>
                <div><dt>要求交期</dt><dd>{r.leadDays} 天内出货</dd></div>
                <div><dt>最晚交到集货仓</dt><dd className={r.urgency === "late" ? "risk" : r.urgency === "tight" ? "warn" : ""}>{r.latestWarehouse ?? "业主未定入住日"}</dd></div>
              </dl>

              {r.tags.length > 0 && (
                <div className="chip-row">
                  {r.tags.map((t) => <span key={t} className={`chip ${/加急|两周内/.test(t) ? "risk" : /认证|STURDY|CPC/.test(t) ? "warn" : "plain"}`}>{t}</span>)}
                </div>
              )}

              {r.quote && (
                <p className="muted small fd-quoted">
                  已报 <b>{yuan(r.quote.totalCny)}</b>
                  {r.quote.extrasTotal ? `（含附加费 ${yuan(r.quote.extrasTotal)}）` : ""}
                  {r.quote.taxMode ? ` · ${r.quote.taxMode === "vat13" ? "含13%专票" : "出厂未税"}` : ""}
                  {r.quote.leadDays ? ` · 交期 ${r.quote.leadDays} 天` : ""} · {date(r.quote.at)}
                </p>
              )}

              <details>
                <summary>明细与单品工艺要求（{r.lines.length} 款）</summary>
                <table className="ex-table">
                  <thead><tr><th>款式与工艺要求</th><th>规格 cm</th><th>材质</th><th className="num">数量</th><th className="num">目标价</th></tr></thead>
                  <tbody>
                    {r.lines.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <div className="fr-item">
                            <span className="swatch" style={{ background: l.color }} title={`色号 ${l.color}`} />
                            <div>
                              <b>{l.nameCN}</b> <span className="muted tiny">{l.id}</span>
                              {l.specs.length > 0 && (
                                <div className="chip-row fr-specs">
                                  {l.specs.map((sp) => (
                                    <span key={sp} className={`chip ${/带电|STURDY|CPC|易碎|建议改/.test(sp) ? "warn" : "plain"}`}>{sp}</span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>{l.size}</td>
                        <td>{l.material}</td>
                        <td className="num">{l.qty}</td>
                        <td className="num">{yuan(l.target)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </article>
          ))}
        </div>
      )}

      {groups.length > 0 && (
        <>
          <h2>同楼盘拼单 · 阶梯回价</h2>
          <p className="muted small">同一个楼盘的几户约好截单日，一起下单、一起走一批货。提交满户阶梯价后，优惠门槛会直接显示在业主的同楼盘社群页与工作台，帮你促成更多邻居入团。</p>
          <div className="fd-list">
            {groups.map((g) => {
              const ev = g.eval;
              const openEditor = editingGroup === g.id;
              return (
                <article key={g.id} className={`fd-rfq ${ev ? "accepted" : ""}`}>
                  <div className="fd-rfq-head">
                    <div>
                      <b>{g.estate}</b>{" "}
                      <span className={`chip ${g.status === "open" ? "ok" : "plain"}`}>{g.status === "open" ? "拼单中" : "已截单"}</span>
                      {ev ? <span className="chip ok">已报阶梯价</span> : <span className="chip warn">待报阶梯价</span>}
                      <div className="muted small">送往{g.dest} · {g.households} 户 · {g.cutoff} 截单 · 合并 {g.qty} 件 · 目标货值 {yuan(g.targetCny)}</div>
                    </div>
                    <button type="button" className={`btn-pill ${ev ? "ghost" : "primary"}`} onClick={() => setEditingGroup(openEditor ? null : g.id)}>
                      {openEditor ? "收起表单" : ev ? "修改阶梯价" : "报拼单阶梯价"}
                    </button>
                  </div>

                  <div className="chip-row">
                    {g.lines.map((l) => (
                      <span key={l.id} className="chip plain">
                        <i className="swatch inline-swatch" style={{ background: l.color }} />
                        {l.nameCN} × {l.total}（{l.households} 户）
                      </span>
                    ))}
                  </div>

                  {ev && !openEditor && (
                    <div className="gq-summary">
                      <div className="chip-row">
                        {ev.tiers.map((t) => {
                          const hit = ev.activeTier?.minHouseholds === t.minHouseholds;
                          return (
                            <span key={t.minHouseholds} className={`chip ${hit ? "ok" : "plain"}`}>
                              满 {t.minHouseholds} 户：{discountLabelCN(t.discountPct)}
                              {t.freeDelivery ? " + 免送仓" : ""}
                              {t.freeCrating ? " + 免木架" : ""}
                              {hit ? "（当前已达成）" : ""}
                            </span>
                          );
                        })}
                      </div>
                      <p className="small muted">
                        当前 {ev.households} 户合并折后 <b>{yuan(ev.currentTotalCny)}</b>（比单户基准省 {yuan(ev.currentSavingCny)}，户均省 {yuan(ev.savingPerHouseholdCny)}）
                        {ev.nextTier && ev.nextTotalCny !== undefined ? ` · 再差 ${ev.nextTier.householdsNeeded} 户解锁 ${discountLabelCN(ev.nextTier.discountPct)}（${yuan(ev.nextTotalCny)}）` : ""}
                        {ev.perHouseholdPack ? " · 承诺按户贴标分包" : ""}
                      </p>
                    </div>
                  )}

                  {openEditor && (
                    <GroupQuoteEditor
                      token={token}
                      group={g}
                      onCancel={() => setEditingGroup(null)}
                      onSaved={(quote, evaluation) => {
                        setGroups((list) => list.map((x) => (x.id === g.id ? { ...x, quote, eval: evaluation } : x)));
                        setEditingGroup(null);
                      }}
                    />
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
