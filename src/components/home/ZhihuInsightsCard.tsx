"use client";

// 首页「知乎家装洞察」纯白卡片：以克制的 C 端产品语言呈现知乎真实家装与出海避坑风向、
// 以及跨境官方政策核验信源（绝不向终端用户暴露内部接口 ID、配额或缓存技术词）。
import { useEffect, useState } from "react";
import type { Lang } from "@/lib/home/types";
import type {
  InsightRegionCode,
  ZhihuCapabilityId,
  ZhihuEcosystemInsights,
  ZhihuHotTopicCard,
} from "@/lib/zhihu";

const INSIGHT_REGIONS: readonly InsightRegionCode[] = ["SG", "US", "HK", "JP", "CN"] as const;

const REGION_LABELS: Record<InsightRegionCode, Record<Lang, string>> = {
  SG: {
    en: "Singapore SG",
    "zh-Hans": "新加坡 SG",
    "zh-Hant": "新加坡 SG",
    ja: "シンガポール SG",
  },
  US: {
    en: "US",
    "zh-Hans": "美国 US",
    "zh-Hant": "美國 US",
    ja: "米国 US",
  },
  HK: {
    en: "Hong Kong HK",
    "zh-Hans": "香港 HK",
    "zh-Hant": "香港 HK",
    ja: "香港 HK",
  },
  JP: {
    en: "Japan JP",
    "zh-Hans": "日本 JP",
    "zh-Hant": "日本 JP",
    ja: "日本 JP",
  },
  CN: {
    en: "Mainland CN",
    "zh-Hans": "内地 CN",
    "zh-Hant": "內地 CN",
    ja: "中国本土 CN",
  },
};

const COPY = {
  sectionTitle: {
    en: "Zhihu Home Insights · Real Pitfalls & Policy Checks",
    "zh-Hans": "知乎家装洞察 · 真实避坑与跨境政策核验",
    "zh-Hant": "知乎家裝洞察 · 真實避坑與跨境政策核驗",
    ja: "知乎住まいインサイト · 実体験と越境ルール照合",
  },
  sectionLead: {
    en: "Powered by real Zhihu renovation discussions and verified official cross-border regulations.",
    "zh-Hans": "源自知乎真实装修讨论与官方政策信源核验，助你提前规避预算、尺寸与跨境合规盲区。",
    "zh-Hant": "源自知乎真實裝修討論與官方政策信源核驗，助你提前規避預算、尺寸與跨境合規盲區。",
    ja: "知乎のリアルな住まい議論と公式規制ソースの照合で、予算・寸法・越境ルールの盲点を事前に回避。",
  },
  capBadgeLive: {
    en: "Live Zhihu Insights",
    "zh-Hans": "知乎实时内容驱动",
    "zh-Hant": "知乎實時內容驅動",
    ja: "知乎リアルタイム連携",
  },
  capBadgeOffline: {
    en: "Curated Zhihu Reference",
    "zh-Hans": "知乎精选案例参考",
    "zh-Hant": "知乎精選案例參考",
    ja: "知乎厳選リファレンス",
  },
  capSub: {
    en: "Real Owner Discussions · Official Policy Verification",
    "zh-Hans": "源自知乎真实讨论与跨境政策核验",
    "zh-Hant": "源自知乎真實討論與跨境政策核驗",
    ja: "実体験の議論 · 越境ルール照合",
  },
  hotHeading: {
    en: "Zhihu Community Pulse · Renovation & Direct Sourcing",
    "zh-Hans": "知乎家装与出海避坑风向",
    "zh-Hant": "知乎家裝與出海避坑風向",
    ja: "知乎リフォーム・越境トレンド",
  },
  globalHeading: {
    en: "Cross-Border Policy & Compliance Checks",
    "zh-Hans": "跨境法规与政策核验",
    "zh-Hant": "跨境法規與政策核驗",
    ja: "越境法規・コンプライアンス照合",
  },
  liveMode: {
    en: "Live Sync",
    "zh-Hans": "实时同步",
    "zh-Hant": "實時同步",
    ja: "リアルタイム更新",
  },
  offlineMode: {
    en: "Curated Reference",
    "zh-Hans": "精选参考案例",
    "zh-Hant": "精選參考案例",
    ja: "厳選リファレンス",
  },
  topicHotLabel: {
    en: "Zhihu Hot · Renovation",
    "zh-Hans": "知乎热榜 · 家装相关",
    "zh-Hant": "知乎熱榜 · 家裝相關",
    ja: "知乎トレンド · 住まい関連",
  },
  topicSearchLabel: {
    en: "Zhihu Verified",
    "zh-Hans": "知乎实测",
    "zh-Hant": "知乎實測",
    ja: "知乎実体験",
  },
  topicOfflineLabel: {
    en: "Curated Pitfall Guide",
    "zh-Hans": "精选避坑指南",
    "zh-Hant": "精選避坑指南",
    ja: "厳選ガイド",
  },
  capLiveTag: {
    en: "Live",
    "zh-Hans": "实时",
    "zh-Hant": "實時",
    ja: "ライブ",
  },
  capOfflineTag: {
    en: "Reference",
    "zh-Hans": "参考",
    "zh-Hant": "參考",
    ja: "参考",
  },
  sourceLink: {
    en: "Official source ↗",
    "zh-Hans": "查看官方信源 ↗",
    "zh-Hant": "查看官方信源 ↗",
    ja: "公式ソース ↗",
  },
  loading: {
    en: "Loading Zhihu community insights…",
    "zh-Hans": "正在加载知乎真实讨论与政策核验…",
    "zh-Hant": "正在載入知乎真實討論與政策核驗…",
    ja: "知乎のトレンドと規制情報を読み込み中…",
  },
  countryLabel: {
    en: "Focus market",
    "zh-Hans": "核验市场",
    "zh-Hant": "核驗市場",
    ja: "対象市場",
  },
  liveCheckPill: {
    en: "✓ Official Verified",
    "zh-Hans": "✓ 官方信源核验",
    "zh-Hant": "✓ 官方信源核驗",
    ja: "✓ 公式ソース確認済",
  },
  offlineCheckPill: {
    en: "Official Reference",
    "zh-Hans": "官方政策基准",
    "zh-Hant": "官方政策基準",
    ja: "公式基準",
  },
} satisfies Record<string, Record<Lang, string>>;

const FEATURE_PILLARS: Record<
  ZhihuCapabilityId,
  {
    title: Record<Lang, string>;
    desc: Record<Lang, string>;
  }
> = {
  hot_list: {
    title: {
      en: "Community Pulse",
      "zh-Hans": "知乎热榜风向",
      "zh-Hant": "知乎熱榜風向",
      ja: "知乎トレンド",
    },
    desc: {
      en: "Tracks trending renovation & direct-sourcing pitfalls",
      "zh-Hans": "实时追踪家装与出海直采热门避坑话题",
      "zh-Hant": "實時追蹤家裝與出海直採熱門避坑話題",
      ja: "住まい・越境調達の注目トピックを追跡",
    },
  },
  zhihu_search: {
    title: {
      en: "Verified Discussions",
      "zh-Hans": "知乎真实讨论",
      "zh-Hant": "知乎真實討論",
      ja: "知乎リアル体験談",
    },
    desc: {
      en: "Matches top-voted homeowner answers to your plan",
      "zh-Hans": "按户型与风险点匹配高赞业主实测经验",
      "zh-Hant": "按戶型與風險點匹配高讚業主實測經驗",
      ja: "間取りとリスクに合う高評価の体験談を抽出",
    },
  },
  global_search: {
    title: {
      en: "Policy Verification",
      "zh-Hans": "官方政策核验",
      "zh-Hant": "官方政策核驗",
      ja: "公式ルール照合",
    },
    desc: {
      en: "Cross-checks SG, US, HK, JP & CN renovation and safety rules",
      "zh-Hans": "对照新/美/港/日/内地五地税率与装修法规信源，减少合规返工",
      "zh-Hant": "對照新/美/港/日/內地五地稅率與裝修法規信源，減少合規返工",
      ja: "SG・米国・香港・日本・中国の5地域の建築・安全規制を照合",
    },
  },
  zhida: {
    title: {
      en: "Smart Synthesis",
      "zh-Hans": "知乎直答提炼",
      "zh-Hant": "知乎直答提煉",
      ja: "要点サマリー",
    },
    desc: {
      en: "Extracts verbatim pros & cons while filtering out ads",
      "zh-Hans": "逐字核对避坑原话与正反观点，自动过滤软广",
      "zh-Hant": "逐字核對避坑原話與正反觀點，自動過濾軟廣",
      ja: "原文一致の要点と賛否を抽出し広告を除外",
    },
  },
};

function fmtVerifiedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function resolveTopicSourceBadge(topic: ZhihuHotTopicCard, country: string, lang: Lang): string {
  if (topic.source === "curated_fallback" || topic.mode === "offline_fallback") {
    return COPY.topicOfflineLabel[lang];
  }
  if (lang === "zh-Hans" && topic.sourceLabel) {
    return topic.sourceLabel;
  }
  if (topic.source === "hot_list") {
    return COPY.topicHotLabel[lang];
  }
  const regionKey = (INSIGHT_REGIONS.includes(country as InsightRegionCode) ? country : "SG") as InsightRegionCode;
  const regionName = REGION_LABELS[regionKey][lang].replace(/\s+[A-Z]{2}$/, "");
  return `${COPY.topicSearchLabel[lang]} · ${regionName}`;
}

export function ZhihuInsightsCard({ lang }: { lang: Lang }) {
  const [country, setCountry] = useState<InsightRegionCode>("SG");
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

  const liveCount = data?.capabilities.liveCount ?? 0;
  const isAnyLive = liveCount > 0;
  const capBadgeText = isAnyLive ? COPY.capBadgeLive[lang] : COPY.capBadgeOffline[lang];

  return (
    <section
      id="zhihu-insights"
      className="kh-band kh-band-white s3-zhihu-band"
      aria-labelledby="s3-zhihu-insights-h"
      data-testid="zhihu-insights-section"
    >
      <div className="kh-container">
        <div
          className="s3-zhihu-card"
          data-testid="zhihu-insights-card"
          data-country={data?.country ?? country}
          aria-busy={loading ? "true" : "false"}
        >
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
              <div
                className="s3-zhihu-country-switch"
                role="group"
                aria-label={COPY.countryLabel[lang]}
                data-testid="zhihu-country-switch"
              >
                {INSIGHT_REGIONS.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={country === code ? "on" : ""}
                    aria-pressed={country === code}
                    data-testid={`zhihu-country-${code.toLowerCase()}`}
                    onClick={() => setCountry(code)}
                  >
                    {REGION_LABELS[code][lang]}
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
              {/* Two-Column Insights Grid */}
              <div className="s3-zhihu-grid">
                {/* Left Column: Renovation & Direct-Sourcing Community Pulse */}
                <div className="s3-zhihu-col" data-testid="zhihu-hot-topics-col">
                  <div className="s3-zhihu-col-head">
                    <h3>{COPY.hotHeading[lang]}</h3>
                  </div>
                  <div className="s3-zhihu-topic-list">
                    {data.hotTopics.map((topic) => (
                      <a
                        key={`${data.country}-${topic.rank}-${topic.title}`}
                        href={topic.url}
                        target="_blank"
                        rel="noreferrer"
                        className="s3-zhihu-topic-item"
                      >
                        <div className="s3-zhihu-topic-top">
                          <span className="s3-zhihu-rank">#{topic.rank}</span>
                          <span className="s3-zhihu-topic-tag">{topic.tag}</span>
                          {(topic.sourceLabel || topic.source) && (
                            <span
                              className={`s3-zhihu-status-pill ${topic.mode === "live" ? "live" : "offline"}`}
                              data-testid="zhihu-topic-source-label"
                              data-topic-source={topic.source ?? (topic.mode === "live" ? "zhihu_search" : "curated_fallback")}
                            >
                              {resolveTopicSourceBadge(topic, data.country, lang)}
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

                {/* Right Column: Cross-Border Regulatory Verification */}
                <div className="s3-zhihu-col" data-testid="zhihu-global-checks-col">
                  <div className="s3-zhihu-col-head">
                    <h3>{COPY.globalHeading[lang]}</h3>
                  </div>
                  <div className="s3-zhihu-check-list" data-country={data.country}>
                    {data.globalChecks.map((chk) => (
                      <article
                        key={chk.id}
                        className="s3-zhihu-check-card"
                        data-testid="zhihu-check-card"
                        data-check-country={chk.country}
                        data-check-code={chk.code}
                      >
                        <div className="s3-zhihu-check-head">
                          <div className="s3-zhihu-check-codes">
                            <span className="s3-zhihu-country-chip">{chk.country}</span>
                            <span className="s3-zhihu-anchor-code">{chk.code}</span>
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

              {/* Consumer-facing feature highlights (no internal API IDs, quotas, or endpoints) */}
              <div className="s3-zhihu-cap-strip" data-testid="zhihu-capabilities-strip">
                {data.capabilities.capabilities.map((cap) => {
                  const pillar = FEATURE_PILLARS[cap.id];
                  return (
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
                          {pillar ? pillar.title[lang] : lang === "en" ? cap.nameEn : cap.name}
                        </b>
                        <span className={`s3-zhihu-status-pill ${cap.active ? "live" : "offline"}`}>
                          {cap.active ? COPY.capLiveTag[lang] : COPY.capOfflineTag[lang]}
                        </span>
                      </div>
                      <span className="s3-zhihu-cap-wired">
                        {pillar ? pillar.desc[lang] : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
