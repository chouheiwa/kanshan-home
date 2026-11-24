// 同楼盘社群页：同一个 BTO / 公寓项目的业主放在一起看。只显示匿名聚合，少于 2 户的统计不显示。
import { notFound } from "next/navigation";
import { suggestedMoveIn } from "@/lib/home/estates";
import { findEstate } from "@/lib/home/estateStore";
import { estateMembers, galleryEntries } from "@/lib/home/communityStore";
import { estateInsights, MIN_SHOWN } from "@/lib/home/community";
import { loadFloorplan } from "@/lib/home/floorplan";
import { findItem } from "@/lib/home/catalog";
import { findMarket } from "@/lib/home/markets";
import { LANGS, type Lang } from "@/lib/home/types";
import { groupMembersBatch, listGroups, loadGroupQuotes } from "@/lib/home/store";
import { groupRfqs, summarise } from "@/lib/home/groupOrder";
import { factoryName } from "@/lib/home/factoryInbox";
import { discountLabelCN, evaluateGroupQuote, type GroupQuoteEval } from "@/lib/home/groupQuote";
import { factoryStats, memberFactories, type FactoryStats, type ReviewTag } from "@/lib/home/factoryReviews";
import { T } from "@/components/home/i18n";

export const dynamic = "force-dynamic";

const L = {
  community: { en: "Estate community", "zh-Hans": "同楼盘社群", "zh-Hant": "同屋苑社群", ja: "同じ物件のコミュニティ" },
  sample: { en: "Sample estate — names, layouts and key dates are illustrative.", "zh-Hans": "示例楼盘：名称、户型和拿钥匙日期均为示意。", "zh-Hant": "示例屋苑：名稱、戶型同攞鎖匙日期都係示意。", ja: "サンプル物件：名称・間取り・鍵渡し日は例示です。" },
  sourceLabel: { en: "Floor plans: ", "zh-Hans": "户型来源：", "zh-Hant": "戶型來源：", ja: "間取りの出典：" },
  keys: { en: "Keys (est.)", "zh-Hans": "预计拿钥匙", "zh-Hant": "預計攞鎖匙", ja: "鍵渡し（予定）" },
  moveIn: { en: "Suggested move-in", "zh-Hans": "建议入住", "zh-Hant": "建議入住", ja: "入居目安" },
  households: { en: "Households on Kanshan", "zh-Hans": "在看山配家的户数", "zh-Hant": "喺看山配傢俬嘅戶數", ja: "看山を使っている世帯" },
  withPlan: { en: "with a furniture plan", "zh-Hans": "户已有家具方案", "zh-Hant": "戶已有傢俬方案", ja: "世帯が家具プランあり" },
  pool: { en: "Ship together", "zh-Hans": "全楼盘拼柜", "zh-Hant": "全屋苑拼櫃", ja: "まとめて輸送" },
  poolLine: {
    en: "{n} households, {cbm} m³ in total → {mode}. Freight {group} together vs {solo} separately: about {save} saved per household.",
    "zh-Hans": "{n} 户共 {cbm} 立方米 → {mode}。一起走 {group}，各自走合计 {solo}，每户约省 {save}。",
    "zh-Hant": "{n} 戶共 {cbm} 立方米 → {mode}。一齊走 {group}，各自走合共 {solo}，每戶約慳 {save}。",
    ja: "{n} 世帯・合計 {cbm} m³ → {mode}。まとめて {group}、別々なら {solo}。1 世帯あたり約 {save} の節約。",
  },
  poolLcl: {
    en: "{n} households, {cbm} m³ in total — still shared-container (LCL), which is priced per m³, so shipping together saves nothing yet. From about {fcl} m³ a full container is cheaper.",
    "zh-Hans": "{n} 户共 {cbm} 立方米，还是拼箱。拼箱按体积计价，一起走暂时省不了运费；凑到约 {fcl} 立方米，整柜就比拼箱便宜。",
    "zh-Hant": "{n} 戶共 {cbm} 立方米，仲係拼箱。拼箱按體積計價，一齊走暫時慳唔到運費；夠約 {fcl} 立方米，整櫃就平過拼箱。",
    ja: "{n} 世帯・合計 {cbm} m³。まだ混載（LCL）で容積課金のため、まとめても運賃は変わりません。約 {fcl} m³ からはコンテナ貸切の方が安くなります。",
  },
  poolNone: { en: "Shown once at least 2 households have a furniture plan.", "zh-Hans": "至少 2 户有家具方案后显示。", "zh-Hant": "至少 2 戶有傢俬方案之後顯示。", ja: "家具プランのある世帯が 2 つ以上になると表示されます。" },
  deadline: { en: "One shipment for the estate", "zh-Hans": "一起走一批货", "zh-Hant": "一齊走一批貨", ja: "物件まとめての出荷" },
  deadlineLine: {
    en: "To move in by {moveIn}, send RFQs by {rfq} and pay deposits by {order} (slowest lead time in the group: {lead} days).",
    "zh-Hans": "按 {moveIn} 入住倒推：最晚 {rfq} 发询价、{order} 付定金（全楼盘最慢的交期 {lead} 天）。",
    "zh-Hant": "按 {moveIn} 入住倒推：最遲 {rfq} 發詢價、{order} 俾訂金（全屋苑最慢交期 {lead} 日）。",
    ja: "{moveIn} 入居から逆算：見積依頼は {rfq} まで、手付金は {order} まで（グループ内で最長の納期 {lead} 日）。",
  },
  layouts: { en: "By flat type", "zh-Hans": "按户型", "zh-Hant": "按戶型", ja: "間取り別" },
  units: { en: "units", "zh-Hans": "套", "zh-Hant": "個單位", ja: "戸" },
  onKanshan: { en: "on Kanshan", "zh-Hans": "户在用", "zh-Hant": "戶喺度用", ja: "世帯が利用中" },
  median: { en: "Median landed cost", "zh-Hans": "到岸价中位数", "zh-Hant": "到岸價中位數", ja: "到着価格の中央値" },
  picks: { en: "Popular picks", "zh-Hans": "热门选款", "zh-Hant": "熱門款式", ja: "人気の選択" },
  pickLine: { en: "{count} of {of} households", "zh-Hans": "{of} 户里 {count} 户选了", "zh-Hant": "{of} 戶入面 {count} 戶揀咗", ja: "{of} 世帯中 {count} 世帯" },
  noPicks: { en: "Not enough plans yet (needs {n} households choosing the same piece).", "zh-Hans": "数据还不够（同一款至少 {n} 户选了才显示）。", "zh-Hant": "數據未夠（同一款至少 {n} 戶揀咗先顯示）。", ja: "まだデータが足りません（同じ品を {n} 世帯以上が選ぶと表示）。" },
  privacy: {
    en: "Only anonymous totals are shown. Nobody's name, plan or prices are visible to neighbours.",
    "zh-Hans": "这里只显示匿名汇总，邻居看不到任何一户的名字、方案或价格。",
    "zh-Hant": "呢度只顯示匿名總數，鄰居睇唔到任何一戶嘅名、方案或者價錢。",
    ja: "匿名の集計のみを表示します。近隣に個人の名前・プラン・価格は見えません。",
  },
  join: { en: "Add my home in this estate", "zh-Hans": "加入：在这个楼盘新增我的房屋", "zh-Hant": "加入：喺呢個屋苑新增我嘅屋", ja: "この物件で自宅を追加" },
  groups: { en: "Group orders", "zh-Hans": "拼单", "zh-Hant": "拼單", ja: "まとめ注文" },
  groupLine: {
    en: "{status} · {n} households · {cbm} m³ in total",
    "zh-Hans": "{status} · {n} 户 · 合计 {cbm} 立方米",
    "zh-Hant": "{status} · {n} 戶 · 合計 {cbm} 立方米",
    ja: "{status}・{n} 世帯・合計 {cbm} m³",
  },
  groupOpen: { en: "open until {date}", "zh-Hans": "{date} 截单", "zh-Hant": "{date} 截單", ja: "{date} 締切" },
  groupClosed: { en: "closed {date}", "zh-Hans": "已于 {date} 截单", "zh-Hant": "已喺 {date} 截單", ja: "{date} 締切済み" },
  groupHow: {
    en: "Join from your home's workspace (Group order card). Only the household count and total volume are shown here.",
    "zh-Hans": "在自己房屋的工作台（同楼盘拼单卡片）里加入。这里只显示户数和合计体积。",
    "zh-Hant": "喺自己屋嘅工作台（同屋苑拼單卡）入面加入。呢度只顯示戶數同合計體積。",
    ja: "自分の住まいのワークスペース（まとめ注文カード）から参加できます。ここには世帯数と合計容積のみ表示されます。",
  },
  tieredTitle: { en: "Factory tiered group offers", "zh-Hans": "工厂已给拼单阶梯价", "zh-Hant": "工廠已給拼單階梯價", ja: "工場のまとめ割見積" },
  tierUnlocked: {
    en: "Unlocked at {n} households: {off}% off (~{save} saved / household)",
    "zh-Hans": "当前 {n} 户已享 {zhe}（户均约省 {save}）",
    "zh-Hant": "目前 {n} 戶已享 {zhe}（戶均約慳 {save}）",
    ja: "現在 {n} 世帯で {off}% OFF（1世帯あたり約 {save} 節約）",
  },
  tierNext: {
    en: "{need} more household(s) to unlock {off}% off{perks} (+{extra} saved / household)",
    "zh-Hans": "再差 {need} 户解锁 {zhe}{perks}（户均再省约 {extra}）",
    "zh-Hant": "仲差 {need} 戶解鎖 {zhe}{perks}（戶均再慳約 {extra}）",
    ja: "あと {need} 世帯で {off}% OFF{perks}（1世帯あたりさらに約 {extra} 節約）",
  },
  perkDelivery: { en: " + free warehouse delivery", "zh-Hans": " + 免送仓费", "zh-Hant": " + 免送倉費", ja: "＋倉庫搬入無料" },
  perkCrating: { en: " + free crating", "zh-Hans": " + 免木架费", "zh-Hant": " + 免木架費", ja: "＋木枠無料" },
  perPack: { en: "Packed & labelled per household", "zh-Hans": "承诺按户分包贴标", "zh-Hant": "承諾按戶分包貼標", ja: "世帯別梱包・ラベル対応" },
  back: { en: "My homes", "zh-Hans": "我的房屋", "zh-Hant": "我嘅屋", ja: "マイホーム" },
  reputation: { en: "Factory reputation", "zh-Hans": "工厂口碑", "zh-Hant": "工廠口碑", ja: "工場の評判" },
  reputationHint: { en: "Anonymous reviews from owners who accepted quotes. Sample factories — for demonstration.", "zh-Hans": "采用过报价的业主的匿名评价。工厂为示意数据，仅作演示。", "zh-Hant": "採用過報價的業主的匿名評價。工廠為示意數據，僅作演示。", ja: "見積を採用したオーナーの匿名レビュー。工場はデモ用のサンプルです。" },
  reviewsN: { en: "reviews", "zh-Hans": "条评价", "zh-Hant": "條評價", ja: "件のレビュー" },
  gallery: { en: "Neighbors' homes (anonymous)", "zh-Hans": "邻居的家（匿名）", "zh-Hant": "鄰居的家（匿名）", ja: "近隣の家（匿名）" },
  galleryHint: { en: "Shared voluntarily by owners: only the render, flat type and a rounded budget. No names, no plan links.", "zh-Hans": "业主自愿分享：只有效果图、户型和取整后的预算，没有名字、没有方案链接。", "zh-Hant": "業主自願分享：只有效果圖、戶型和取整後的預算，沒有名字、沒有方案鏈接。", ja: "オーナーが自発的に共有：パース・間取り・丸めた予算のみ。名前もプランリンクもありません。" },
  galleryAbout: { en: "about", "zh-Hans": "约", "zh-Hant": "約", ja: "約" },
} satisfies Record<string, Record<Lang, string>>;

const TAG_KEY: Record<ReviewTag, keyof typeof T> = {
  onTime: "tagOnTime", goodPack: "tagGoodPack", asDescribed: "tagAsDescribed", responsive: "tagResponsive", fairPrice: "tagFairPrice",
};

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export default async function EstatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const estate = findEstate((await params).id);
  if (!estate) notFound();
  const q = await searchParams;
  const lang: Lang = LANGS.includes(q.lang as Lang) ? (q.lang as Lang) : "zh-Hans";
  const t = (k: keyof typeof L) => L[k][lang];
  const m = findMarket(estate.market)!;
  const members = await estateMembers(estate.id);
  const ins = estateInsights(estate, members);
  const reps = memberFactories(members.map((x) => x.plan)).map((f) => factoryStats(f)).filter((s): s is FactoryStats => !!s);
  const gallery = galleryEntries(members, estate);
  const today = new Date().toISOString().slice(0, 10);
  const rawGroups = listGroups(estate.id);
  const membersByGroup = await groupMembersBatch(rawGroups.map((g) => g.id));
  const groups = rawGroups.map((g) => {
    const gms = membersByGroup.get(g.id) ?? [];
    const summary = summarise(g, gms, estate.market, today);
    const rfqs = gms.length >= 2 ? groupRfqs(g, gms, estate.market, estate.name["zh-Hans"]) : [];
    const byFactory = new Map(rfqs.map((r) => [factoryName(r.factory), r]));
    const quotes: GroupQuoteEval[] = loadGroupQuotes(g.id).flatMap((q) => {
      const r = byFactory.get(q.factory);
      return r ? [evaluateGroupQuote(q, r, gms.length)] : [];
    });
    return { ...summary, quotes };
  });
  const cny = (v: number) => `${m.currency} ${Math.round(v * m.perCny).toLocaleString("en")}`;
  const local = (v: number) => `${m.currency} ${Math.round(v).toLocaleString("en")}`;

  return (
    <main className="export estate">
      <header className="ex-head">
        <div>
          <div className="muted small">Kanshan Home · {t("community")}</div>
          <h1>{estate.name[lang]}</h1>
          <div className="muted">
            {estate.town[lang]} · {estate.kind} · {t("keys")} {estate.keys} · {t("moveIn")} {suggestedMoveIn(estate)}
          </div>
        </div>
        <div className="ex-actions">
          {LANGS.map((l) => (
            <a key={l} className={`btn small-btn ${l === lang ? "primary" : ""}`} href={`?lang=${l}`}>
              {l === "en" ? "EN" : l === "zh-Hans" ? "简" : l === "zh-Hant" ? "繁" : "日"}
            </a>
          ))}
          <a className="btn small-btn" href="/">{t("back")}</a>
          <a className="btn small-btn primary" href={`/homes/new?estate=${estate.id}`}>{t("join")}</a>
        </div>
      </header>

      <section className="ex-summary">
        <div className="ex-total">
          <small className="muted">{t("households")}</small>
          <b>{ins.households}</b>
          <span className="muted small">{ins.withPlan} {t("withPlan")}</span>
        </div>
        <div>
          <h2>{t("pool")}</h2>
          <p>
            {ins.pool && ins.pool.savingPerHouseholdCny <= 0
              ? fill(t("poolLcl"), { n: ins.pool.households, cbm: ins.pool.cbm, fcl: ins.pool.fclFromCbm })
              : ins.pool
              ? fill(t("poolLine"), { n: ins.pool.households, cbm: ins.pool.cbm, mode: ins.pool.mode === "FCL" ? `${ins.pool.fcl20 ? `${ins.pool.fcl20}×20GP ` : ""}${ins.pool.fcl40 ? `${ins.pool.fcl40}×40HQ` : ""}`.trim() : "LCL", group: cny(ins.pool.groupCny), solo: cny(ins.pool.soloCny), save: cny(ins.pool.savingPerHouseholdCny) })
              : t("poolNone")}
          </p>
          {ins.groupDeadline && (
            <>
              <h2>{t("deadline")}</h2>
              <p>{fill(t("deadlineLine"), { moveIn: ins.groupDeadline.moveIn, rfq: ins.groupDeadline.latestRfq, order: ins.groupDeadline.latestOrder, lead: ins.groupDeadline.leadDays })}</p>
            </>
          )}
        </div>
      </section>

      {groups.length > 0 && (
        <>
          <h2>{t("groups")}</h2>
          {groups.map((g) => (
            <section key={g.id} className="ex-rfq">
              <div className="ex-rfq-head">
                <b>{fill(t("groupLine"), { status: fill(t(g.status === "open" ? "groupOpen" : "groupClosed"), { date: g.cutoff }), n: g.households, cbm: g.cbm })}</b>
                {g.quotes.length > 0 && <span className="chip ok">{t("tieredTitle")} · {g.quotes.length}</span>}
              </div>
              {g.quotes.length > 0 && (
                <div className="estate-gq-list">
                  {g.quotes.map((gq) => {
                    const perks = (tier: { freeDelivery?: boolean; freeCrating?: boolean }) =>
                      `${tier.freeDelivery ? t("perkDelivery") : ""}${tier.freeCrating ? t("perkCrating") : ""}`;
                    return (
                      <div key={gq.factory} className="estate-gq">
                        <div className="row-between">
                          <b>{gq.factory} <span className="muted small">· {gq.city}</span></b>
                          {gq.perHouseholdPack && <span className="chip plain">{t("perPack")}</span>}
                        </div>
                        {gq.activeTier && (
                          <p className="small">
                            <span className="chip ok">✓</span>{" "}
                            {fill(t("tierUnlocked"), {
                              n: gq.households,
                              off: gq.activeTier.discountPct,
                              zhe: discountLabelCN(gq.activeTier.discountPct),
                              save: cny(gq.savingPerHouseholdCny),
                            })}
                            {perks(gq.activeTier)}
                          </p>
                        )}
                        {gq.nextTier && (
                          <p className="small gq-nudge">
                            <b>
                              {fill(t("tierNext"), {
                                need: gq.nextTier.householdsNeeded,
                                off: gq.nextTier.discountPct,
                                zhe: discountLabelCN(gq.nextTier.discountPct),
                                perks: perks(gq.nextTier),
                                extra: cny(gq.extraSavingPerHouseholdAtNextCny ?? 0),
                              })}
                            </b>
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ))}
          <p className="muted small">{t("groupHow")}</p>
        </>
      )}

      {reps.length > 0 && (
        <>
          <h2>{t("reputation")}</h2>
          <p className="muted small">{t("reputationHint")}</p>
          {reps.map((s) => (
            <section key={s.factory} className="ex-rfq">
              <div className="ex-rfq-head">
                <b>{s.factory}</b>
                <span className="muted small">★ {s.avg} · {s.count} {t("reviewsN")}{s.tags.slice(0, 3).map((x) => ` · ${T[TAG_KEY[x.tag]][lang]}×${x.n}`).join("")}</span>
              </div>
              {s.comments.slice(0, 2).map((c, i) => (
                <p key={i} className="fb-comment" style={{ padding: "4px 12px" }}>「{c.text}」 <span className="muted tiny">★{c.rating}</span></p>
              ))}
            </section>
          ))}
        </>
      )}

      {gallery.length > 0 && (
        <>
          <h2>{t("gallery")}</h2>
          <p className="muted small">{t("galleryHint")}</p>
          <div className="ex-shots">
            {gallery.map((g) => (
              <figure key={g.jobId}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/renders/${g.jobId}/image`} alt={g.fpName[lang]} />
                <figcaption className="muted small">{g.flatType?.[lang] ?? g.fpName[lang]} · {t("galleryAbout")} {g.currency} {g.budgetRounded.toLocaleString("en")}</figcaption>
              </figure>
            ))}
          </div>
        </>
      )}

      <h2>{t("layouts")}</h2>
      {estate.layouts.map((l) => {
        const li = ins.layouts.find((x) => x.floorplanId === l.floorplanId)!;
        const fp = l.importedFloorplan ?? loadFloorplan(l.floorplanId);
        return (
          <section key={l.floorplanId} className="ex-rfq">
            <div className="ex-rfq-head">
              <b>{l.flatType[lang]} · {fp.name[lang]}</b>
              <span className="muted small">{l.units > 0 ? `${l.units} ${t("units")} · ` : ""}{li.households} {t("onKanshan")}{li.medianLocal ? ` · ${t("median")} ${local(li.medianLocal)}` : ""}</span>
            </div>
            {li.picks.length ? (
              <table className="ex-table">
                <thead><tr><th>{t("picks")}</th><th className="num"></th></tr></thead>
                <tbody>
                  {li.picks.map((p) => {
                    const it = findItem(p.itemId)!;
                    return (
                      <tr key={p.itemId}>
                        <td>{it.name[lang]} <span className="muted small">· {it.city}</span></td>
                        <td className="num">{fill(t("pickLine"), { count: p.count, of: p.of })}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="muted small" style={{ padding: "8px 12px" }}>{fill(t("noPicks"), { n: MIN_SHOWN })}</p>
            )}
          </section>
        );
      })}

      <p className="muted tiny ex-foot">{t("privacy")} {estate.sample ? t("sample") : estate.source ? `${t("sourceLabel")}${estate.source}` : ""}</p>
    </main>
  );
}
