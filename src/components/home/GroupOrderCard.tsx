"use client";

// 工作台右栏：同楼盘拼单。发起（定截单日）/ 加入 / 退出；成员可以看到合并询价单（按工厂汇总、匿名户号）。
import { useCallback, useEffect, useState } from "react";
import type { GroupRfq, GroupSummary } from "@/lib/home/groupOrder";
import { discountLabelCN, type GroupQuoteEval } from "@/lib/home/groupQuote";
import type { Lang, Market } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";

type View = { summary: GroupSummary; member: boolean; myCode?: string; myDesignId?: string; rfqs?: GroupRfq[]; groupQuotes?: GroupQuoteEval[] };

const L = {
  title: { en: "Group order with neighbours", "zh-Hans": "同楼盘拼单", "zh-Hant": "同屋苑拼單", ja: "近隣とまとめて注文" },
  lead: {
    en: "Agree a cut-off date with neighbours in the estate. At cut-off, everyone's pieces are merged into one RFQ per factory (anonymous household codes) and shipped together.",
    "zh-Hans": "和同楼盘的邻居约一个截单日。到期后把各户的家具按工厂合并成一份询价单（匿名户号），一起生产、一起走货。",
    "zh-Hant": "同屋苑鄰居約個截單日。到期之後將各戶傢俬按工廠合併成一份詢價單（匿名戶號），一齊生產、一齊走貨。",
    ja: "同じ物件の近隣と締切日を決めます。締切後、各世帯の家具を工場ごとに 1 枚の見積依頼（匿名の世帯番号）にまとめ、一緒に生産・輸送します。",
  },
  cutoff: { en: "Cut-off date", "zh-Hans": "截单日", "zh-Hant": "截單日", ja: "締切日" },
  start: { en: "Start a group order", "zh-Hans": "发起拼单", "zh-Hant": "發起拼單", ja: "まとめ注文を始める" },
  join: { en: "Join with this plan", "zh-Hans": "用当前方案加入", "zh-Hant": "用而家個方案加入", ja: "このプランで参加" },
  switchPlan: { en: "Use this plan instead", "zh-Hans": "改用当前方案", "zh-Hant": "改用而家個方案", ja: "このプランに切り替え" },
  otherPlan: { en: "You joined with another plan of this home.", "zh-Hans": "你家是用另一个方案加入的。", "zh-Hant": "你屋企係用另一個方案加入。", ja: "この住まいの別のプランで参加中です。" },
  leave: { en: "Leave", "zh-Hans": "退出", "zh-Hant": "退出", ja: "抜ける" },
  open: { en: "Open until {date}", "zh-Hans": "{date} 截单", "zh-Hant": "{date} 截單", ja: "{date} 締切" },
  closed: { en: "Closed on {date}", "zh-Hans": "已于 {date} 截单", "zh-Hant": "已喺 {date} 截單", ja: "{date} に締切" },
  stats: {
    en: "{n} households · {cbm} m³ · freight {group} together vs {solo} separately",
    "zh-Hans": "{n} 户 · {cbm} 立方米 · 一起走运费 {group}，各自走合计 {solo}",
    "zh-Hant": "{n} 戶 · {cbm} 立方米 · 一齊走運費 {group}，各自走合共 {solo}",
    ja: "{n} 世帯・{cbm} m³・まとめて {group}／別々なら合計 {solo}",
  },
  lcl: {
    en: "Still shared-container freight (priced per m³), so no saving yet. From about {fcl} m³ a full container is cheaper.",
    "zh-Hans": "体积还不够，仍按拼箱计价（按立方米），暂时省不了运费；凑到约 {fcl} 立方米，整柜就比拼箱便宜。",
    "zh-Hant": "體積未夠，仲係按拼箱計（按立方米），暫時慳唔到運費；夠約 {fcl} 立方米，整櫃就平過拼箱。",
    ja: "まだ混載（m³ 課金）のため節約になりません。約 {fcl} m³ からはコンテナ貸切の方が安くなります。",
  },
  you: { en: "Your household code: {code}", "zh-Hans": "你的户号：{code}", "zh-Hant": "你嘅戶號：{code}", ja: "あなたの世帯番号：{code}" },
  rfq: { en: "Merged RFQs (one per factory)", "zh-Hans": "合并询价单（每间工厂一份）", "zh-Hant": "合併詢價單（每間工廠一份）", ja: "まとめた見積依頼（工場ごと）" },
  copy: { en: "Copy", "zh-Hans": "复制", "zh-Hant": "複製", ja: "コピー" },
  privacy: {
    en: "Neighbours see only the household count and total volume. Factories see totals and anonymous codes.",
    "zh-Hans": "邻居只看到户数和合计体积；工厂只看到合计数量和匿名户号。",
    "zh-Hant": "鄰居只睇到戶數同合計體積；工廠只睇到合計數量同匿名戶號。",
    ja: "近隣に見えるのは世帯数と合計容積のみ。工場には合計数量と匿名の世帯番号だけが伝わります。",
  },
  tieredTitle: { en: "Factory tiered offers", "zh-Hans": "工厂拼单阶梯价", "zh-Hant": "工廠拼單階梯價", ja: "工場のまとめ割見積" },
  tierNow: {
    en: "{off}% off now (~{save}/home)",
    "zh-Hans": "当前已享 {zhe}（户均省约 {save}）",
    "zh-Hant": "目前己享 {zhe}（戶均慳約 {save}）",
    ja: "現在 {off}% OFF（1世帯約 {save} 節約）",
  },
  tierNext: {
    en: "{need} more home(s) → {off}% off{perks}",
    "zh-Hans": "再差 {need} 户解锁 {zhe}{perks}",
    "zh-Hant": "仲差 {need} 戶解鎖 {zhe}{perks}",
    ja: "あと {need} 世帯で {off}% OFF{perks}",
  },
  perkDel: { en: " + free delivery", "zh-Hans": "+免送仓", "zh-Hant": "+免送倉", ja: "+搬入無料" },
  perkCrate: { en: " + free crating", "zh-Hans": "+免木架", "zh-Hant": "+免木架", ja: "+木枠無料" },
} satisfies Record<string, Record<Lang, string>>;

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export function GroupOrderCard({ designId, estateId, market, lang, locked }: { designId: string; estateId: string; market: Market; lang: Lang; locked: boolean }) {
  const { handleAuthRequired } = useAuth();
  const [view, setView] = useState<View | null>(null);
  const [gid, setGid] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [cutoff, setCutoff] = useState(inDays(21));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const t = (k: keyof typeof L) => L[k][lang];
  const money = (cny: number) => `${market.currency} ${Math.round(cny * market.perCny).toLocaleString("en")}`;

  const load = useCallback(async () => {
    try {
      const list = (await (await fetch(`/api/estates/${estateId}/groups`)).json()).groups as GroupSummary[];
      const g = list.find((x) => x.status === "open") ?? list[0];
      setGid(g?.id ?? null);
      setView(g ? await (await fetch(`/api/groups/${g.id}?designId=${designId}`)).json() : null);
    } catch {
      setView(null);
    } finally {
      setLoaded(true);
    }
  }, [designId, estateId]);
  useEffect(() => void load(), [load]);

  async function act(url: string, init: RequestInit) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, init);
      const j = await res.json().catch(() => ({}));
      if (
        handleAuthRequired(res, j, {
          actionLabel: t("title"),
          onAuthed: () => {
            void act(url, init);
          },
        })
      ) {
        return;
      }
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return null;
  const s = view?.summary;
  const open = s?.status === "open";
  return (
    <div className="soft-card group-card">
      <h3 className="serif">{t("title")}</h3>
      <p className="muted small">{t("lead")}</p>
      {s && (
        <div className="group-summary">
          <span className={`chip ${open ? "ok" : "plain"}`}>{fill(t(open ? "open" : "closed"), { date: s.cutoff })}</span>
          <p className="small">{fill(t("stats"), { n: s.households, cbm: s.cbm, group: money(s.groupCny), solo: money(s.soloCny) })}</p>
          {s.savingPerHouseholdCny <= 0 && s.households > 0 && <p className="small muted">{fill(t("lcl"), { fcl: s.fclFromCbm })}</p>}
          {view?.member && <p className="small"><b>{fill(t("you"), { code: view.myCode ?? "" })}</b></p>}
          {view?.member && view.myDesignId !== designId && open && (
            <p className="small muted">{t("otherPlan")} <button type="button" className="link-btn" disabled={locked || busy} onClick={() => act(`/api/groups/${gid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId }) })}>{t("switchPlan")}</button></p>
          )}
        </div>
      )}
      <div className="row-gap">
        {!s || !open ? (
          <>
            <label className="field compact"><span className="muted small">{t("cutoff")}</span><input type="date" value={cutoff} min={inDays(0)} onChange={(e) => setCutoff(e.target.value)} disabled={locked || busy} /></label>
            <button type="button" className="btn-pill primary" disabled={locked || busy} onClick={() => act(`/api/estates/${estateId}/groups`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId, cutoff }) })}>{t("start")}</button>
          </>
        ) : view?.member ? (
          <button type="button" className="btn-pill ghost" disabled={locked || busy} onClick={() => act(`/api/groups/${gid}?designId=${designId}`, { method: "DELETE" })}>{t("leave")}</button>
        ) : (
          <button type="button" className="btn-pill primary" disabled={locked || busy} onClick={() => act(`/api/groups/${gid}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ designId }) })}>{t("join")}</button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {view?.groupQuotes && view.groupQuotes.length > 0 && (
        <div className="gq-card-list">
          <b className="small">{t("tieredTitle")}</b>
          {view.groupQuotes.map((gq) => {
            const perks = (tier: { freeDelivery?: boolean; freeCrating?: boolean }) =>
              `${tier.freeDelivery ? t("perkDel") : ""}${tier.freeCrating ? t("perkCrate") : ""}`;
            return (
              <div key={gq.factory} className="gq-mini">
                <div className="row-between">
                  <b className="small">{gq.factory}</b>
                  {gq.activeTier && (
                    <span className="chip ok">
                      {fill(t("tierNow"), { off: gq.activeTier.discountPct, zhe: discountLabelCN(gq.activeTier.discountPct), save: money(gq.savingPerHouseholdCny) })}
                    </span>
                  )}
                </div>
                {gq.nextTier && (
                  <p className="tiny gq-nudge">
                    {fill(t("tierNext"), {
                      need: gq.nextTier.householdsNeeded,
                      off: gq.nextTier.discountPct,
                      zhe: discountLabelCN(gq.nextTier.discountPct),
                      perks: perks(gq.nextTier),
                    })}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {view?.member && view.rfqs && view.rfqs.length > 0 && (
        <details>
          <summary className="small">{t("rfq")} · {view.rfqs.length}</summary>
          {view.rfqs.map((r) => (
            <div key={r.factory} className="group-rfq">
              <div className="row-between"><b className="small">{r.factory}</b><button type="button" className="link-btn" onClick={() => navigator.clipboard.writeText(r.text).catch(() => {})}>{t("copy")}</button></div>
              <pre>{r.text}</pre>
            </div>
          ))}
        </details>
      )}
      <p className="muted tiny">{t("privacy")}</p>
    </div>
  );
}
