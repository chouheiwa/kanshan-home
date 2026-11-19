// 方案导出页：给业主的采购清单（界面语言）+ 给工厂的询价单（简体中文）。可分享、可打印成 PDF。
import { notFound } from "next/navigation";
import { loadDesign } from "@/lib/home/store";
import { designFloorplan } from "@/lib/home/floorplan";
import { findItem } from "@/lib/home/catalog";
import { findMarket } from "@/lib/home/markets";
import { report } from "@/lib/home/budget";
import { explainBudget } from "@/lib/home/budgetExplain";
import { buildRfqs } from "@/lib/home/rfq";
import { listJobs } from "@/lib/render/jobs";
import { LANGS, type Lang } from "@/lib/home/types";
import { CopyButton, PrintButton, ShareButton } from "@/components/home/ExportActions";

export const dynamic = "force-dynamic";

const L = {
  title: { en: "Furnishing plan", "zh-Hant": "全屋傢俬方案", ja: "家具プラン" },
  print: { en: "Save as PDF", "zh-Hant": "存成 PDF", ja: "PDFで保存" },
  share: { en: "Copy share link", "zh-Hant": "複製分享連結", ja: "共有リンクをコピー" },
  copied: { en: "Copied ✓", "zh-Hant": "已複製 ✓", ja: "コピーしました ✓" },
  studio: { en: "Edit in studio", "zh-Hant": "返回設計", ja: "デザインを編集" },
  shipTo: { en: "Ship to", "zh-Hant": "送到", ja: "配送先" },
  total: { en: "Estimated landed cost", "zh-Hant": "預計到岸總價", ja: "到着までの概算費用" },
  goods: { en: "Furniture (ex-factory)", "zh-Hant": "傢俬出廠價", ja: "家具（工場出荷価格）" },
  freight: { en: "Sea freight + delivery", "zh-Hant": "海運 + 派送", ja: "海上輸送＋配送" },
  duty: { en: "Import duty", "zh-Hant": "進口關稅", ja: "輸入関税" },
  tax: { en: "Sales tax", "zh-Hant": "銷售稅", ja: "消費税等" },
  lead: { en: "Production + shipping", "zh-Hant": "生產 + 船期", ja: "生産＋輸送" },
  days: { en: "days", "zh-Hant": "日", ja: "日" },
  lcl: { en: "shared container (LCL)", "zh-Hant": "拼箱", ja: "混載（LCL）" },
  fcl: { en: "own 20ft container", "zh-Hant": "20 尺整櫃", ja: "20ftコンテナ貸切" },
  items: { en: "Shopping list", "zh-Hant": "採購清單", ja: "購入リスト" },
  item: { en: "Item", "zh-Hant": "品名", ja: "品名" },
  qty: { en: "Qty", "zh-Hant": "數量", ja: "数量" },
  size: { en: "Size (cm)", "zh-Hant": "尺寸（cm）", ja: "サイズ（cm）" },
  origin: { en: "Made in", "zh-Hant": "產地", ja: "産地" },
  unit: { en: "Unit", "zh-Hant": "單價", ja: "単価" },
  sub: { en: "Subtotal", "zh-Hant": "小計", ja: "小計" },
  renders: { en: "Renders", "zh-Hant": "效果圖", ja: "パース" },
  checks: { en: "Check before you order", "zh-Hant": "落單前要留意", ja: "発注前のチェック" },
  zhihu: { en: "Real experience from Zhihu", "zh-Hant": "知乎上嘅真實經驗", ja: "知乎の実体験" },
  steps: { en: "How to order", "zh-Hant": "點樣落單", ja: "発注の流れ" },
  rfq: { en: "Requests for quotation (to factories, in Chinese)", "zh-Hant": "詢價單（發俾工廠，簡體中文）", ja: "見積依頼書（工場向け・中国語）" },
  rfqHint: {
    en: "Copy each one and send it to the factory on WeChat or by email.",
    "zh-Hant": "逐張複製，用微信或者電郵發俾工廠。",
    ja: "それぞれコピーして、WeChatやメールで工場に送ってください。",
  },
  copy: { en: "Copy RFQ", "zh-Hant": "複製詢價單", ja: "コピー" },
  empty: { en: "No furniture yet — go back to the studio and design first.", "zh-Hant": "未有傢俬，返去設計先。", ja: "まだ家具がありません。先にデザインしてください。" },
  disclaimer: {
    en: "Catalog, factories, prices, exchange rates, freight, duty and tax are sample data for demonstration. Always confirm with the factory, your freight forwarder and local regulations.",
    "zh-Hant": "目錄、工廠、價格、匯率、運費、關稅、稅率均為示意數據，僅作演示。落單前請同工廠、貨代同當地法規確認。",
    ja: "カタログ・工場・価格・為替・送料・関税・税率はデモ用のサンプルです。発注前に工場・フォワーダー・現地規制で必ずご確認ください。",
  },
} satisfies Record<string, Record<Lang, string>>;

const STEPS: Record<Lang, string[]> = {
  en: [
    "Send each factory its RFQ below (WeChat or email). Ask for real photos and material samples.",
    "Compare quotes; confirm lead time, packaging and — for lamps — the local certification.",
    "Pay a deposit (typically 30%). Pick a freight forwarder for consolidation in Foshan / Guangzhou.",
    "Factories deliver to the consolidation warehouse; check the packing list and photos before loading.",
    "Pay the balance, ship, clear customs and arrange delivery + assembly at home.",
  ],
  "zh-Hant": [
    "將下面嘅詢價單逐張發俾對應工廠（微信或電郵），要求睇實拍同材料辦。",
    "比較報價，確認交期、包裝；燈具要確認當地認證。",
    "俾訂金（一般 30%），揀一間貨代喺佛山／廣州集貨拼櫃。",
    "工廠送貨去集貨倉，上櫃前核對裝箱單同相片。",
    "付尾數、出貨、清關，約好送貨同安裝。",
  ],
  ja: [
    "下の見積依頼書を各工場へ送付（WeChat・メール）。実物写真と素材サンプルを依頼。",
    "見積を比較し、納期・梱包・照明の現地認証を確認。",
    "手付金（通常30%）を支払い、仏山／広州で混載するフォワーダーを選定。",
    "工場から集荷倉庫へ納品。積込前にパッキングリストと写真を確認。",
    "残金支払い・出荷・通関の後、配送と組立を手配。",
  ],
};

export default async function ExportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }) {
  const d = await loadDesign((await params).id);
  if (!d || d.awaitingFloorplan) notFound();
  const q = await searchParams;
  const lang: Lang = LANGS.includes(q.lang as Lang) ? (q.lang as Lang) : d.lang;
  const t = (k: keyof typeof L) => L[k][lang];
  const fp = designFloorplan(d);
  const m = findMarket(d.market)!;
  const { budget: b, compliance } = report(d);
  const money = (cny: number) => `${m.currency} ${Math.round(cny * m.perCny).toLocaleString("en")}`;
  const rfqs = buildRfqs(d);

  // 按房间分组、同款合并数量
  const rooms = fp.rooms
    .map((r) => {
      const counts = new Map<string, number>();
      for (const p of d.placements.filter((p) => p.roomId === r.id)) counts.set(p.itemId, (counts.get(p.itemId) ?? 0) + 1);
      return { room: r, lines: [...counts].map(([id, n]) => ({ it: findItem(id)!, n })).filter((l) => l.it) };
    })
    .filter((g) => g.lines.length);

  // 每个房间取最新的一张图（高清优先）
  const shots = new Map<string, { id: string; roomId: string }>();
  for (const j of listJobs(d.id).filter((j) => j.status === "done" && j.quality !== "panorama").sort((a, b) => (a.quality === b.quality ? b.createdAt - a.createdAt : a.quality === "final" ? -1 : 1)))
    if (!shots.has(j.roomId)) shots.set(j.roomId, j);
  const roomName = (id: string) => fp.rooms.find((r) => r.id === id)?.name[lang] ?? id;

  return (
    <main className="export">
      <header className="ex-head">
        <div>
          <div className="muted small">Kanshan Home · 看山家裝</div>
          <h1>{t("title")}</h1>
          <div className="muted">
            {fp.name[lang]} · {t("shipTo")} {m.name[lang]} · {new Date(d.createdAt).toISOString().slice(0, 10)} · #{d.id}
          </div>
        </div>
        <div className="ex-actions no-print">
          {LANGS.map((l) => (
            <a key={l} className={`btn small-btn ${l === lang ? "primary" : ""}`} href={`?lang=${l}`}>
              {l === "en" ? "EN" : l === "zh-Hant" ? "繁" : "日"}
            </a>
          ))}
          <ShareButton label={t("share")} done={t("copied")} />
          <PrintButton label={t("print")} />
          <a className="btn small-btn" href={d.homeId ? `/h/${d.homeId}?plan=${d.id}` : `/?d=${d.id}`}>
            {t("studio")}
          </a>
        </div>
      </header>

      {d.placements.length === 0 ? (
        <p className="muted">{t("empty")}</p>
      ) : (
        <>
          <section className="ex-summary">
            <div className="ex-total">
              <span className="muted small">{t("total")}</span>
              <b>
                {m.currency} {Math.round(b.totalLocal).toLocaleString("en")}
              </b>
            </div>
            <div className="lines2">
              {explainBudget(b, m, lang).map((row) => (
                <details key={row.key} open>
                  <summary>
                    <span>
                      {t(row.key)}
                      {row.key === "freight" && ` · ${b.cbm} m³ · ${b.freightMode === "FCL20" ? `${b.containers}× ${t("fcl")}` : t("lcl")}`}
                    </span>
                    <b>{row.cny !== undefined ? money(row.cny) : `${b.leadDays} + ${b.shipDays} ${t("days")}`}</b>
                  </summary>
                  <p>{row.how}</p>
                </details>
              ))}
            </div>
          </section>

          {shots.size > 0 && (
            <section>
              <h2>{t("renders")}</h2>
              <div className="ex-shots">
                {[...shots.values()].map((j) => (
                  <figure key={j.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/renders/${j.id}/image`} alt={roomName(j.roomId)} />
                    <figcaption className="muted small">{roomName(j.roomId)}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2>{t("items")}</h2>
            <table className="ex-table">
              <thead>
                <tr>
                  <th>{t("item")}</th>
                  <th>{t("qty")}</th>
                  <th>{t("size")}</th>
                  <th>{t("origin")}</th>
                  <th className="num">{t("unit")}</th>
                  <th className="num">{t("sub")}</th>
                </tr>
              </thead>
              {rooms.map(({ room, lines }) => (
                <tbody key={room.id}>
                  <tr className="ex-room">
                    <td colSpan={6}>
                      {room.name[lang]} · {room.area} m²
                    </td>
                  </tr>
                  {lines.map(({ it, n }) => (
                    <tr key={it.id}>
                      <td>
                        {it.name[lang]}
                        <div className="muted tiny">
                          {it.id} · {it.material}
                        </div>
                      </td>
                      <td>{n}</td>
                      <td>
                        {Math.round(it.w * 100)}×{Math.round(it.d * 100)}×{Math.round(it.h * 100)}
                      </td>
                      <td>{it.city}</td>
                      <td className="num">{money(it.priceCny)}</td>
                      <td className="num">{money(it.priceCny * n)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </section>

          {compliance.length > 0 && (
            <section>
              <h2>{t("checks")}</h2>
              <ul className="comp">
                {compliance.map((c, i) => (
                  <li key={i} className={c.level}>
                    {c.message[lang]}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.notes.length > 0 && (
            <section>
              <h2>{t("zhihu")}</h2>
              {d.notes.map((n, i) => (
                <a key={i} className="zh-note" href={n.url} target="_blank" rel="noreferrer">
                  <blockquote>{n.quote}</blockquote>
                  <span className="muted tiny">@{n.author} ↗</span>
                </a>
              ))}
            </section>
          )}

          <section>
            <h2>{t("steps")}</h2>
            <ol className="ex-steps">
              {STEPS[lang].map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>

          <section className="ex-rfqs">
            <h2>{t("rfq")}</h2>
            <p className="muted small">{t("rfqHint")}</p>
            {rfqs.map((r) => (
              <div key={r.no} className="ex-rfq">
                <div className="ex-rfq-head">
                  <b>
                    {r.no} · {r.factory}（{r.city}）
                  </b>
                  <CopyButton text={r.text} label={t("copy")} done={t("copied")} />
                </div>
                <pre>{r.text}</pre>
              </div>
            ))}
          </section>
        </>
      )}
      <p className="muted tiny ex-foot">{t("disclaimer")}</p>
    </main>
  );
}
