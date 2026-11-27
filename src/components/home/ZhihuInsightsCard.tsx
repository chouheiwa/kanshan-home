"use client";

// 首页「知乎生态洞察」纯白卡片：诚实展示知乎黑客松 S3 全部 4 项官方开放能力的实时/离线状态、
// 严选过滤后的家装与出海避坑风向（绝不混入娱乐八卦热榜）、以及全网搜索跨境法规锚点核验。
import { useEffect, useState } from "react";
import type { Lang } from "@/lib/home/types";
import type { ZhihuEcosystemInsights } from "@/lib/zhihu";

const COPY = {
  sectionTitle: {
    en: "Zhihu Ecosystem Insights",
    "zh-Hans": "知乎生态洞察 · 真实风向与跨境法规核验",
    "zh-Hant": "知乎生態洞察 · 真實風向與跨境法規核驗",
    ja: "知乎エコシステム・インサイト",
  },
  sectionLead: {
    en: "Adapted for all 4 official Zhihu Hackathon S3 Open APIs — renovation & GBA export community pulse plus cross-border regulatory verification.",
    "zh-Hans": "适配知乎黑客松 S3 四大官方开放能力，聚合家装出海真实避坑风向与跨境法规官方信源核验。",
    "zh-Hant": "適配知乎黑客松 S3 四大官方開放能力，聚合家裝出海真實避坑風向與跨境法規官方信源核驗。",
    ja: "知乎ハッカソン S3 公式オープン API 4種に対応し、住まいトレンドと越境規制を検証。",
  },
  capBadgeLive: {
    en: "{total} Capabilities Wired · Live {live}/{total}",
    "zh-Hans": "{total} 项能力已接入 · 实时 {live}/{total}",
    "zh-Hant": "{total} 項能力已接入 · 實時 {live}/{total}",
    ja: "{total} 機能連携済 · ライブ {live}/{total}",
  },
  capBadgeOffline: {
    en: "{total} Capabilities Adapted · Offline Baseline",
    "zh-Hans": "{total} 项能力已适配 · 离线基线模式",
    "zh-Hant": "{total} 項能力已適配 · 離線基線模式",
    ja: "{total} 機能対応済 · オフライン基準モード",
  },
  capSub: {
    en: "Hot List · Zhihu Search · Global Search · Zhida Agent",
    "zh-Hans": "知乎热榜 · 知乎搜索 · 全网搜索 · 直答 Agent",
    "zh-Hant": "知乎熱榜 · 知乎搜索 · 全網搜索 · 直答 Agent",
    ja: "熱榜 · 知乎検索 · ウェブ検索 · 直答Agent",
  },
  hotHeading: {
    en: "Zhihu Community Pulse · Renovation & GBA Export",
    "zh-Hans": "知乎家装与出海避坑风向",
    "zh-Hant": "知乎家裝與出海避坑風向",
    ja: "知乎リフォーム・越境トレンド",
  },
  globalHeading: {
    en: "Global Search · Cross-Border Regulatory Anchors",
    "zh-Hans": "全网搜索 · 跨境法规锚点核验",
    "zh-Hant": "全網搜索 · 跨境法規錨點核驗",
    ja: "ウェブ検索 · 越境法規アンカー検証",
  },
  liveMode: {
    en: "Live API Connected",
    "zh-Hans": "实时接口已连通",
    "zh-Hant": "實時接口已連通",
    ja: "ライブAPI接続中",
  },
  offlineMode: {
    en: "Running in offline verification baseline mode; automatically switches to live retrieval once official Zhihu authorization is enabled",
    "zh-Hans": "当前运行于离线核验基准模式，接入知乎官方实时授权后自动切换在线检索",
    "zh-Hant": "當前運行於離線核驗基準模式，接入知乎官方實時授權後自動切換在線檢索",
    ja: "現在はオフライン検証基準モードで動作中です。公式知乎認証を有効化すると自動でライブ検索に切り替わります",
  },
  capLiveTag: {
    en: "Live",
    "zh-Hans": "实时已连通",
    "zh-Hant": "實時已連通",
    ja: "ライブ",
  },
  capOfflineTag: {
    en: "Offline baseline",
    "zh-Hans": "离线基线",
    "zh-Hant": "離線基線",
    ja: "オフライン基準",
  },
  sourceLink: {
    en: "Official source ↗",
    "zh-Hans": "查看官方信源 ↗",
    "zh-Hant": "查看官方信源 ↗",
    ja: "公式ソース ↗",
  },
  loading: {
    en: "Loading Zhihu ecosystem signals…",
    "zh-Hans": "正在拉取知乎热榜与全网法规核验…",
    "zh-Hant": "正在拉取知乎熱榜與全網法規核驗…",
    ja: "知乎トレンドと規制アンカーを読み込み中…",
  },
  countryLabel: {
    en: "Focus market",
    "zh-Hans": "核验市场",
    "zh-Hant": "核驗市場",
    ja: "対象市場",
  },
  countrySg: {
    en: "Singapore SG",
    "zh-Hans": "新加坡 SG",
    "zh-Hant": "新加坡 SG",
    ja: "シンガポール SG",
  },
  countryUs: {
    en: "United States US",
    "zh-Hans": "美国 US",
    "zh-Hant": "美國 US",
    ja: "アメリカ US",
  },
  liveCheckPill: {
    en: "✓ Live Verified",
    "zh-Hans": "✓ 全网实时核验",
    "zh-Hant": "✓ 全網實時核驗",
    ja: "✓ リアルタイム検証済",
  },
  offlineCheckPill: {
    en: "Offline Baseline",
    "zh-Hans": "离线基准锚点",
    "zh-Hant": "離線基準錨點",
    ja: "オフライン基準",
  },
} satisfies Record<string, Record<Lang, string>>;

function fmtVerifiedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

export function ZhihuInsightsCard({ lang }: { lang: Lang }) {
  const [country, setCountry] = useState<"SG" | "US">("SG");
  const [data, setData] = useState<ZhihuEcosystemInsights | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/api/zhihu/insights?country=${country}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: ZhihuEcosystemInsights | null) => {
        if (!ctrl.signal.aborted && json) {
          setData(json);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [country]);

  const totalCount = data?.capabilities.totalCount ?? 4;
  const liveCount = data?.capabilities.liveCount ?? 0;
  const isAnyLive = liveCount > 0;
  const capBadgeText = isAnyLive
    ? COPY.capBadgeLive[lang]
        .replace(/\{total\}/g, String(totalCount))
        .replace(/\{live\}/g, String(liveCount))
    : COPY.capBadgeOffline[lang].replace(/\{total\}/g, String(totalCount));

  return (
    <section
      id="zhihu-insights"
      className="kh-band kh-band-white s3-zhihu-band"
      aria-labelledby="s3-zhihu-insights-h"
      data-testid="zhihu-insights-section"
    >
      <div className="kh-container">
        <div className="s3-zhihu-card" data-testid="zhihu-insights-card">
          {/* Card Header */}
          <div className="s3-zhihu-head">
            <div className="s3-zhihu-head-copy">
              <div className="s3-zhihu-badge-row">
                <span
                  className="s3-zhihu-cap-badge"
                  data-testid="zhihu-4apis-badge"
                  data-mode={isAnyLive ? "live" : "offline_baseline"}
                >
                  <span
                    className="s3-zhihu-dot"
                    aria-hidden="true"
                    style={isAnyLive ? undefined : { background: "#94a3b8" }}
                  />
                  {capBadgeText}
                </span>
                <span className="s3-zhihu-cap-sub">{COPY.capSub[lang]}</span>
              </div>
              <h2 id="s3-zhihu-insights-h">{COPY.sectionTitle[lang]}</h2>
              <p className="s3-zhihu-lead">{COPY.sectionLead[lang]}</p>
            </div>

            <div className="s3-zhihu-head-controls">
              <div className="s3-zhihu-country-switch" role="group" aria-label={COPY.countryLabel[lang]}>
                {(["SG", "US"] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={country === code ? "on" : ""}
                    aria-pressed={country === code}
                    onClick={() => setCountry(code)}
                  >
                    {code === "SG" ? COPY.countrySg[lang] : COPY.countryUs[lang]}
                  </button>
                ))}
              </div>
              <span
                className={`s3-zhihu-mode-pill ${data?.mode === "live" ? "is-live" : "is-offline"}`}
                data-testid="zhihu-insights-mode"
              >
                {data?.mode === "live" ? COPY.liveMode[lang] : COPY.offlineMode[lang]}
              </span>
            </div>
          </div>

          {loading && !data ? (
            <div className="s3-zhihu-loading muted small">{COPY.loading[lang]}</div>
          ) : data ? (
            <>
              {/* Two-Column Ecosystem Grid */}
              <div className="s3-zhihu-grid">
                {/* Left Column: Zhihu Hot List / Search-Supplemented Renovation & Export Pulse */}
                <div className="s3-zhihu-col" data-testid="zhihu-hot-topics-col">
                  <div className="s3-zhihu-col-head">
                    <h3>{COPY.hotHeading[lang]}</h3>
                    <span className="s3-zhihu-api-tag">hot_list · 100/day</span>
                  </div>
                  <div className="s3-zhihu-topic-list">
                    {data.hotTopics.map((topic) => (
                      <a
                        key={`${topic.rank}-${topic.title}`}
                        href={topic.url}
                        target="_blank"
                        rel="noreferrer"
                        className="s3-zhihu-topic-item"
                      >
                        <div className="s3-zhihu-topic-top">
                          <span className="s3-zhihu-rank">#{topic.rank}</span>
                          <span className="s3-zhihu-topic-tag">{topic.tag}</span>
                          {topic.sourceLabel && (
                            <span
                              className={`s3-zhihu-status-pill ${topic.mode === "live" ? "live" : "offline"}`}
                              data-testid="zhihu-topic-source-label"
                            >
                              {topic.sourceLabel}
                            </span>
                          )}
                          <span className="s3-zhihu-topic-ext" aria-hidden="true">↗</span>
                        </div>
                        <b className="s3-zhihu-topic-title">{topic.title}</b>
                        <p className="s3-zhihu-topic-summary">{topic.summary}</p>
                      </a>
                    ))}
                  </div>
                </div>

                {/* Right Column: Global Search Regulatory Verification */}
                <div className="s3-zhihu-col" data-testid="zhihu-global-checks-col">
                  <div className="s3-zhihu-col-head">
                    <h3>{COPY.globalHeading[lang]}</h3>
                    <span className="s3-zhihu-api-tag">global_search · 5000/day</span>
                  </div>
                  <div className="s3-zhihu-check-list">
                    {data.globalChecks.map((chk) => (
                      <article key={chk.id} className="s3-zhihu-check-card">
                        <div className="s3-zhihu-check-head">
                          <div className="s3-zhihu-check-codes">
                            <span className="s3-zhihu-country-chip">{chk.country}</span>
                            <code className="s3-zhihu-anchor-code">{chk.code}</code>
                          </div>
                          <span className={`s3-zhihu-status-pill ${chk.mode === "live" ? "live" : "offline"}`}>
                            {chk.mode === "live" ? COPY.liveCheckPill[lang] : COPY.offlineCheckPill[lang]}
                          </span>
                        </div>
                        <b className="s3-zhihu-check-title">{chk.title}</b>
                        <p className="s3-zhihu-check-snippet">{chk.snippet}</p>
                        <div className="s3-zhihu-check-foot">
                          <a href={chk.sourceUrl} target="_blank" rel="noreferrer">
                            {chk.sourceName} · {COPY.sourceLink[lang]}
                          </a>
                          <span className="s3-zhihu-check-time">{fmtVerifiedTime(chk.verifiedAt)}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4 Official Capabilities Matrix Footer (per-capability truthful live vs offline status) */}
              <div className="s3-zhihu-cap-strip" data-testid="zhihu-capabilities-strip">
                {data.capabilities.capabilities.map((cap) => (
                  <div key={cap.id} className="s3-zhihu-cap-item" data-active={cap.active ? "true" : "false"}>
                    <div className="s3-zhihu-cap-item-top">
                      <b style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span
                          aria-hidden="true"
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: "50%",
                            display: "inline-block",
                            background: cap.active ? "#16a34a" : "#94a3b8",
                          }}
                        />
                        {lang === "en" ? cap.nameEn : cap.name}
                      </b>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span className={`s3-zhihu-status-pill ${cap.active ? "live" : "offline"}`}>
                          {cap.active ? COPY.capLiveTag[lang] : COPY.capOfflineTag[lang]}
                        </span>
                        <code>{cap.dailyQuota}</code>
                      </span>
                    </div>
                    <span className="s3-zhihu-cap-wired">{cap.wiredIn}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
