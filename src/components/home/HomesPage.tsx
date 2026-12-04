"use client";

// Modern Kujiale / Coohom Product Homepage + 3D Showroom Gallery + My Projects
import { useEffect, useMemo, useState } from "react";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import type { Lang } from "@/lib/home/types";
import { fmtArea } from "@/lib/home/units";
import { appendDemoQuery } from "@/lib/home/demoScript"; // Demo Mode
import { useActionDialog } from "./ActionDialog";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { useAuth } from "@/components/auth/AuthProvider";
import { ZhihuInsightsCard } from "./ZhihuInsightsCard";
import { Brand, Icon, LangSwitch, PlanOutlineSvg, ago, checkLabel, count, displayHomeName, money, useLang, type IconName, type Translate } from "./ui";

const HACKATHON_S3_PLAZA_URL =
  process.env.NEXT_PUBLIC_S3_PLAZA_URL ||
  "https://hackathon-s3.event.zhihu.com/?utm_source=kanshan_home&utm_medium=homepage";

const HACKATHON_PLAZA_COPY: Record<Lang, string> = {
  en: "Zhihu Hackathon S3 Entry · Try, Feedback & Upvote on Event Plaza ↗",
  "zh-Hans": "知乎黑客松 S3 参赛作品 · 去活动广场体验反馈 / 点赞评论 ↗",
  "zh-Hant": "知乎黑客松 S3 參賽作品 · 去活動廣場體驗反饋 / 點讚評論 ↗",
  ja: "知乎ハッカソン S3 応募作品 · イベント広場で体験・応援 ↗",
};

const QUICK_TRY_COPY = {
  pill: {
    en: "⚡ 30s Demo Tour (Read-Only 3D Showcase · Sign In to Edit)",
    "zh-Hans": "⚡ 30 秒 3D 样板间导览（只读浏览 · 评委一键体验）",
    "zh-Hant": "⚡ 30 秒 3D 樣板間導覽（唯讀瀏覽 · 評委一鍵體驗）",
    ja: "⚡ 30秒 3D デモ見学（閲覧専用・ログインで編集）",
  },
  opening: {
    en: "Launching 30s Read-Only Demo Tour…",
    "zh-Hans": "正在进入 30 秒只读样板间导览…",
    "zh-Hant": "正在進入 30 秒唯讀樣板間導覽…",
    ja: "30秒デモツアーを起動中…",
  },
  hint: {
    en: "Passive read-only 3D showcase · Sign in via Zhihu or 1-Click Judge Sandbox to edit & AI-design",
    "zh-Hans": "支持只读浏览官方 3D 样板间 · 登录后或评委一键沙盒解锁全套编辑、AI 设计与导出",
    "zh-Hant": "支援唯讀瀏覽官方 3D 樣板間 · 登入後或評委一鍵沙盒解鎖全套編輯、AI 設計與匯出",
    ja: "公式 3D モデルルームを閲覧可能・ログインまたは審査員サンドボックスで全機能解放",
  },
} satisfies Record<string, Record<Lang, string>>;

const latestPlan = (h: HomeSummary) => [...h.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0] as PlanSummary | undefined;
const planTitle = (h: HomeSummary, p: PlanSummary, t: Translate) => p.title || `${t("plan")} ${h.plans.indexOf(p) + 1}`;
const homeName = (h: HomeSummary, lang: Lang, t: Translate) => displayHomeName(h.name, h.planName, lang, t("untitledHome"));
const homeLink = (h: HomeSummary, p?: PlanSummary) => `/h/${h.id}${p ? `?plan=${p.id}` : ""}`;

type ShowroomCardSpec = {
  id: string;
  image: string;
  titleKey: "sr1Title" | "sr2Title" | "sr3Title";
  tagKey: "sr1Tag" | "sr2Tag" | "sr3Tag";
  metaKey: "sr1Meta" | "sr2Meta" | "sr3Meta";
  floorplanId: string;
  market: string;
  starterStyle: string;
  occupants: "couple" | "family" | "solo";
};

const SHOWROOMS: readonly ShowroomCardSpec[] = [
  {
    id: "cream-living",
    image: "/showcase/showroom-cream.jpg",
    titleKey: "sr1Title",
    tagKey: "sr1Tag",
    metaKey: "sr1Meta",
    floorplanId: "sg-hdb-4rm",
    market: "SG",
    starterStyle: "japandi",
    occupants: "family",
  },
  {
    id: "minimal-kitchen",
    image: "/showcase/showroom-kitchen.jpg",
    titleKey: "sr2Title",
    tagKey: "sr2Tag",
    metaKey: "sr2Meta",
    floorplanId: "sg-hdb-5rm",
    market: "SG",
    starterStyle: "modern",
    occupants: "couple",
  },
  {
    id: "french-bedroom",
    image: "/showcase/showroom-bedroom.jpg",
    titleKey: "sr3Title",
    tagKey: "sr3Tag",
    metaKey: "sr3Meta",
    floorplanId: "sg-condo-2br",
    market: "SG",
    starterStyle: "classic",
    occupants: "couple",
  },
];

const CAPABILITIES: readonly {
  icon: IconName;
  titleKey: "cap1Title" | "cap2Title" | "cap3Title" | "cap4Title" | "cap5Title" | "cap6Title";
  descKey: "cap1Desc" | "cap2Desc" | "cap3Desc" | "cap4Desc" | "cap5Desc" | "cap6Desc";
}[] = [
  { icon: "plan", titleKey: "cap1Title", descKey: "cap1Desc" },
  { icon: "layers", titleKey: "cap2Title", descKey: "cap2Desc" },
  { icon: "cabinet", titleKey: "cap3Title", descKey: "cap3Desc" },
  { icon: "sun", titleKey: "cap4Title", descKey: "cap4Desc" },
  { icon: "bolt", titleKey: "cap5Title", descKey: "cap5Desc" },
  { icon: "download", titleKey: "cap6Title", descKey: "cap6Desc" },
];

export default function HomesPage() {
  const [lang, setLang, t] = useLang();
  const { user, requireAuth, handleAuthRequired } = useAuth();
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const [homes, setHomes] = useState<HomeSummary[] | null>(null);
  const [cloning, setCloning] = useState<string | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function reloadHomes() {
    const r = await fetch("/api/homes", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    setHomes((await r.json()).homes);
  }

  function openNewHome(e?: { preventDefault: () => void }, label?: string) {
    e?.preventDefault();
    void requireAuth({
      actionLabel: label ?? t("navNewProject"),
      reason: "请先登录后再新建房屋或上传户型图（支持知乎登录或评委一键独立沙盒）。",
      onAuthed: () => {
        location.href = "/homes/new";
      },
    });
  }

  useEffect(() => {
    (async () => {
      const params = new URLSearchParams(location.search);
      // Legacy link /?d=<design> redirects straight to its home Studio
      const legacy = params.get("d");
      if (legacy) {
        const r = await fetch(`/api/designs/${legacy}`);
        if (r.ok) {
          const { design } = await r.json();
          if (design.homeId) return location.replace(`/h/${design.homeId}?plan=${design.id}`);
        }
      }
      // Direct guided demo link /?demo=1 launches the 8-step read-only live 3D Studio walkthrough
      if (params.get("demo") === "1") {
        setLaunching("guided-demo");
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          const list = ((await r.json()).homes ?? []) as HomeSummary[];
          setHomes(list);
          const existingDemo =
            list.find((h) => h.isDemo && h.market === "SG") ??
            list.find((h) => h.isDemo) ??
            list[0];
          if (existingDemo) {
            location.replace(appendDemoQuery(homeLink(existingDemo, latestPlan(existingDemo))));
            return;
          }
        }
        setLaunching(null);
      }
      await reloadHomes();
    })().catch((e) => setError(String(e)));
  }, []);

  useEffect(() => {
    if (user?.id) {
      void reloadHomes().catch(() => {});
    }
  }, [user?.id]);

  async function rename(h: HomeSummary) {
    await requireAuth({
      actionLabel: t("renameHome"),
      reason: "请先登录后再重命名房屋。",
      onAuthed: async () => {
        const name = await askPrompt(t("namePrompt"), homeName(h, lang, t));
        if (name === null) return;
        const r = await fetch(`/api/homes/${h.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        const j = await r.json().catch(() => ({}));
        if (
          handleAuthRequired(r, j, {
            actionLabel: t("renameHome"),
            onAuthed: () => {
              void rename(h);
            },
          })
        ) {
          return;
        }
        if (r.ok) {
          const next = j as HomeSummary;
          setHomes((list) => list?.map((x) => (x.id === h.id ? next : x)) ?? null);
        }
      },
    });
  }

  async function remove(h: HomeSummary) {
    await requireAuth({
      actionLabel: t("deleteHome"),
      reason: "请先登录后再删除房屋。",
      onAuthed: async () => {
        if (!(await askConfirm(t("confirmDeleteHome"), { danger: true }))) return;
        const r = await fetch(`/api/homes/${h.id}`, { method: "DELETE" });
        const j = await r.json().catch(() => ({}));
        if (
          handleAuthRequired(r, j, {
            actionLabel: t("deleteHome"),
            onAuthed: () => {
              void remove(h);
            },
          })
        ) {
          return;
        }
        if (r.ok) setHomes((list) => list?.filter((x) => x.id !== h.id) ?? null);
      },
    });
  }

  async function cloneDemo(h: HomeSummary) {
    if (cloning) return;
    await requireAuth({
      actionLabel: "复制示范屋为我的房屋",
      reason: "请先登录后再复制官方示范屋到个人空间进行自由编辑（支持知乎登录或评委一键独立沙盒）。",
      homeId: h.isDemo ? h.id : undefined,
      onAuthed: async (_u, meta) => {
        if (meta?.homeId) {
          location.href = `/h/${meta.homeId}${meta.designId ? `?plan=${meta.designId}` : ""}`;
          return;
        }
        setCloning(h.id);
        try {
          const r = await fetch(`/api/homes/${h.id}/clone`, { method: "POST" });
          const j = await r.json().catch(() => ({}));
          if (
            handleAuthRequired(r, j, {
              actionLabel: "复制示范屋为我的房屋",
              homeId: h.isDemo ? h.id : undefined,
              onAuthed: () => {
                void cloneDemo(h);
              },
            })
          ) {
            setCloning(null);
            return;
          }
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          location.href = `/h/${j.home.id}?plan=${j.design.id}`;
        } catch (e) {
          setError((e as Error).message);
          setCloning(null);
        }
      },
    });
  }

  async function launchShowroom(spec: ShowroomCardSpec, opts?: { demo?: boolean; launchKey?: string }) {
    if (launching) return;
    await requireAuth({
      actionLabel: `创建样板间：${t(spec.titleKey)}`,
      reason: "请先登录后再基于样板间创建你的可编辑 3D 方案（支持知乎登录或评委一键独立沙盒）。",
      onAuthed: async () => {
        setLaunching(opts?.launchKey ?? spec.id);
        setError("");
        try {
          const createRes = await fetch("/api/homes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: t(spec.titleKey),
              market: spec.market,
              lang,
              floorplanId: spec.floorplanId,
            }),
          });
          const created = await createRes.json().catch(() => ({}));
          if (
            handleAuthRequired(createRes, created, {
              actionLabel: "创建新样板间方案",
              onAuthed: () => {
                void launchShowroom(spec, opts);
              },
            })
          ) {
            setLaunching(null);
            return;
          }
          if (!createRes.ok) throw new Error(created.error ?? `HTTP ${createRes.status}`);

          const starterRes = await fetch(`/api/homes/${created.home.id}/starter`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              style: spec.starterStyle,
              occupants: spec.occupants,
              lang,
            }),
          });
          const baseUrl = starterRes.ok
            ? `/h/${created.home.id}?plan=${(await starterRes.json()).design.id}`
            : `/h/${created.home.id}?plan=${created.design.id}`;
          location.href = opts?.demo ? appendDemoQuery(baseUrl) : baseUrl;
        } catch (e) {
          setError((e as Error).message);
          setLaunching(null);
        }
      },
    });
  }

  async function openHeroDemo() {
    if (launching) return;
    setLaunching("hero-demo");
    setError("");
    try {
      let list = homes;
      if (list === null) {
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          list = (await r.json()).homes as HomeSummary[];
          setHomes(list);
        }
      }
      const existingDemo = list?.find((h) => h.isDemo) ?? list?.[0];
      if (existingDemo) {
        location.href = homeLink(existingDemo, latestPlan(existingDemo));
        return;
      }
      setLaunching(null);
      await launchShowroom(SHOWROOMS[0]);
    } catch (e) {
      setError((e as Error).message);
      setLaunching(null);
    }
  }

  // Demo Mode: one-click entry into the live 8-step read-only guided interactive Studio walkthrough
  async function openGuidedDemo() {
    if (launching) return;
    setLaunching("guided-demo");
    setError("");
    try {
      let list = homes;
      if (list === null) {
        const r = await fetch("/api/homes", { cache: "no-store" });
        if (r.ok) {
          list = (await r.json()).homes as HomeSummary[];
          setHomes(list);
        }
      }
      const existingDemo = list?.find((h) => h.isDemo) ?? list?.[0];
      if (existingDemo) {
        location.href = appendDemoQuery(homeLink(existingDemo, latestPlan(existingDemo)));
        return;
      }
      setLaunching(null);
      await launchShowroom(SHOWROOMS[0], { demo: true, launchKey: "guided-demo" });
    } catch (e) {
      setError((e as Error).message);
      setLaunching(null);
    }
  }

  const recent = useMemo(
    () =>
      (homes ?? [])
        .flatMap((h) => h.plans.map((p) => ({ h, p })))
        .filter(({ p }) => p.items || p.messages)
        .sort((a, b) => b.p.updatedAt - a.p.updatedAt)
        .slice(0, 6),
    [homes],
  );

  return (
    <div className="kh-page">
      {actionDialog}

      {/* Sticky Pure-White Navbar (60px) */}
      <header className="kh-nav">
        <div className="kh-nav-inner">
          <div className="kh-nav-left">
            <div className="kh-brand-wrap">
              <Brand label={t("title")} />
              <a className="kh-brand-name" href="/">
                <b>{t("title")}</b>
              </a>
            </div>
            <nav className="kh-nav-links" aria-label="Primary">
              <a href="#showroom">{t("navShowroom")}</a>
              <a href="#projects">{t("navMyProjects")}</a>
              <a href="/e/sg-tengah-a" target="_blank" rel="noreferrer">
                {t("navGroupBuy")}
              </a>
              <a href="/factory">{t("navFactory")}</a>
              <a href="/help">{t("navHelp")}</a>
            </nav>
          </div>

          <div className="kh-nav-right">
            <LangSwitch lang={lang} onChange={setLang} />
            <AccountMenu
              loginMode="link"
              onAfterLogout={async () => {
                setHomes(null);
                await reloadHomes().catch((e) => setError(String(e)));
              }}
            />
            <a className="btn-pill primary small kh-nav-cta" href="/homes/new" onClick={(e) => openNewHome(e, t("navNewProject"))}>
              <Icon name="plus" size={14} />
              <span>{t("navNewProject")}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="kh-main">
        {error && (
          <div className="kh-container">
            <p className="kh-error-banner" role="alert">
              {error}
            </p>
          </div>
        )}

        {/* Section 1: Full-Width Modern Split Hero (#FFFFFF band) */}
        <section className="kh-hero-band">
          <div className="kh-container kh-hero-grid">
            <div className="kh-hero-copy">
              <span className="kh-eyebrow-pill">
                <span className="kh-eyebrow-dot" aria-hidden="true" />
                {t("heroEyebrow")}
              </span>
              <h1>{t("heroHeadline")}</h1>
              <p className="kh-hero-sub">{t("heroSubtitle")}</p>
              <div className="kh-hero-actions">
                <a className="btn-pill primary large" href="/homes/new" onClick={(e) => openNewHome(e, t("heroCtaPrimary"))}>
                  <Icon name="plus" size={16} />
                  <span>{t("heroCtaPrimary")}</span>
                </a>
                <button
                  type="button"
                  className="btn-pill dark large"
                  disabled={launching !== null}
                  onClick={() => void openHeroDemo()}
                >
                  <Icon name="cube" size={16} />
                  <span>{launching === "hero-demo" || launching === SHOWROOMS[0].id ? t("heroOpeningDemo") : t("heroCtaDemo")}</span>
                </button>
                {/* Demo Mode */}
                <button
                  type="button"
                  className="btn-pill ghost large kh-hero-demo-btn"
                  disabled={launching !== null}
                  data-testid="hero-guided-demo-btn"
                  onClick={() => void openGuidedDemo()}
                >
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M7 4.8v14.4c0 .7.8 1.1 1.4.7l11.2-7.2a.85.85 0 0 0 0-1.4L8.4 4.1A.85.85 0 0 0 7 4.8z" />
                  </svg>
                  <span>{launching === "guided-demo" ? t("heroOpeningGuidedDemo") : t("heroCtaGuidedDemo")}</span>
                </button>
              </div>
              {/* S3 Frictionless 30-Second Quick-Try Entry & Popularity Award Funnel */}
              <div className="s3-zhihu-quicktry-row">
                <button
                  type="button"
                  className="s3-zhihu-quicktry-pill"
                  disabled={launching !== null}
                  data-testid="hero-quick-try-btn"
                  onClick={() => void openGuidedDemo()}
                >
                  <span className="s3-zhihu-quicktry-text">
                    {launching === "guided-demo" ? QUICK_TRY_COPY.opening[lang] : QUICK_TRY_COPY.pill[lang]}
                  </span>
                  <span className="s3-zhihu-quicktry-arrow" aria-hidden="true">→</span>
                </button>
                <a
                  href={HACKATHON_S3_PLAZA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="hackathon-s3-plaza-pill"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "7px 13px",
                    borderRadius: "999px",
                    border: "1px solid #E2E8F0",
                    background: "#FFFFFF",
                    color: "#111827",
                    fontSize: "12.5px",
                    fontWeight: 600,
                    textDecoration: "none",
                    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
                  }}
                >
                  <span aria-hidden="true" style={{ color: "#2563EB" }}>★</span>
                  <span>{HACKATHON_PLAZA_COPY[lang]}</span>
                </a>
                <span className="s3-zhihu-quicktry-hint">{QUICK_TRY_COPY.hint[lang]}</span>
              </div>
              <div className="kh-hero-badges">
                <span>
                  <Icon name="plan" size={14} /> {t("heroBadge1")}
                </span>
                <span>
                  <Icon name="tour" size={14} /> {t("heroBadge2")}
                </span>
                <span>
                  <Icon name="download" size={14} /> {t("heroBadge3")}
                </span>
                <span>
                  <Icon name="wallet" size={14} /> {t("heroBadge4")}
                </span>
              </div>
            </div>

            <div className="kh-hero-media">
              <div className="kh-hero-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/showcase/hero-living.jpg"
                  alt={t("heroHeadline")}
                  className="kh-hero-img"
                />
                <div className="kh-hero-chips">
                  <span className="kh-glass-chip">
                    <i className="kh-chip-dot blue" aria-hidden="true" />
                    {t("heroChipRender")}
                  </span>
                  <span className="kh-glass-chip">
                    <i className="kh-chip-dot ok" aria-hidden="true" />
                    {t("heroChipSheets")}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: 3D Showroom Gallery (#F5F6F8 band) */}
        <section id="showroom" className="kh-band kh-band-muted" aria-labelledby="showroom-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="showroom-h">{t("showroomTitle")}</h2>
                <p>{t("showroomLead")}</p>
              </div>
            </div>

            <div className="kh-showroom-grid">
              {SHOWROOMS.map((sr) => {
                const busy = launching === sr.id;
                return (
                  <article key={sr.id} className="kh-sr-card">
                    <div className="kh-sr-cover">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sr.image} alt={t(sr.titleKey)} className="kh-sr-img" loading="lazy" />
                      <span className="kh-sr-tag">{t(sr.tagKey)}</span>
                    </div>
                    <div className="kh-sr-body">
                      <h3>{t(sr.titleKey)}</h3>
                      <p className="kh-sr-meta">{t(sr.metaKey)}</p>
                      <button
                        type="button"
                        className="kh-sr-cta"
                        disabled={launching !== null}
                        onClick={() => void launchShowroom(sr)}
                      >
                        <span>{busy ? t("showroomOpening") : t("showroomOpenCta")}</span>
                        <Icon name="arrow" size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 2.5: Zhihu S3 4-API Ecosystem Insights Strip (#FFFFFF band) */}
        <ZhihuInsightsCard lang={lang} />

        {/* Section 3: My Projects (#FFFFFF band) */}
        <section id="projects" className="kh-band kh-band-white" aria-labelledby="homes-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="homes-h">{homes && homes.length > 0 ? t("myHomes") : t("quickStartTitle")}</h2>
                <p>{t("homesLead")}</p>
              </div>
              <a className="btn-pill primary small" href="/homes/new" onClick={(e) => openNewHome(e, t("addHome"))}>
                <Icon name="plus" size={14} /> {t("addHome")}
              </a>
            </div>

            {!homes && !error && (
              <div className="kh-loading-row muted">
                <span className="kh-spinner" aria-hidden="true" />
                <span>{t("homeLoading")}</span>
              </div>
            )}

            {homes && homes.length === 0 && (
              <div className="kh-quickstart-strip">
                <a className="kh-qs-item" href="/homes/new" onClick={(e) => openNewHome(e, t("quickStartUpload"))}>
                  <span className="kh-qs-icon">
                    <Icon name="upload" size={20} />
                  </span>
                  <span className="kh-qs-copy">
                    <b>{t("quickStartUpload")}</b>
                    <small>{t("quickStartUploadSub")}</small>
                  </span>
                  <Icon name="arrow" size={16} />
                </a>
                <a className="kh-qs-item" href="/homes/new" onClick={(e) => openNewHome(e, t("quickStartTemplate"))}>
                  <span className="kh-qs-icon">
                    <Icon name="plan" size={20} />
                  </span>
                  <span className="kh-qs-copy">
                    <b>{t("quickStartTemplate")}</b>
                    <small>{t("quickStartTemplateSub")}</small>
                  </span>
                  <Icon name="arrow" size={16} />
                </a>
                <a className="kh-qs-item" href="/e/sg-tengah-a" target="_blank" rel="noreferrer">
                  <span className="kh-qs-icon">
                    <Icon name="home" size={20} />
                  </span>
                  <span className="kh-qs-copy">
                    <b>{t("quickStartGroup")}</b>
                    <small>{t("quickStartGroupSub")}</small>
                  </span>
                  <Icon name="arrow" size={16} />
                </a>
              </div>
            )}

            {homes && homes.length > 0 && (
              <>
                <div className="home-grid">
                  {homes.map((h) => (
                    <HomeCard
                      key={h.id}
                      h={h}
                      lang={lang}
                      t={t}
                      cloning={cloning === h.id}
                      onClone={() => void cloneDemo(h)}
                      onRename={() => rename(h)}
                      onDelete={() => remove(h)}
                    />
                  ))}
                  <a className="home-card add" href="/homes/new" onClick={(e) => openNewHome(e, t("addHome"))}>
                    <span className="add-icon">
                      <Icon name="plus" size={26} />
                    </span>
                    <b>{t("addHome")}</b>
                    <span>{t("dropPlanHint")}</span>
                  </a>
                </div>

                {recent.length > 0 && (
                  <div className="recent kh-recent">
                    <h3 className="kh-sub-heading">{t("recentPlans")}</h3>
                    <div className="table-card">
                      <table>
                        <thead>
                          <tr>
                            <th>{t("colPlan")}</th>
                            <th>{t("colHome")}</th>
                            <th className="num">{t("colTotal")}</th>
                            <th>{t("colChecks")}</th>
                            <th>{t("colUpdated")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recent.map(({ h, p }) => (
                            <tr key={p.id}>
                              <td>
                                <a href={homeLink(h, p)}>{planTitle(h, p, t)}</a>
                              </td>
                              <td>{homeName(h, lang, t)}</td>
                              <td className="num">{money(p.currency, p.totalLocal)}</td>
                              <td className={`${checkLabel(p.risks, p.warns, lang, t).tone}-text`}>
                                {checkLabel(p.risks, p.warns, lang, t).text}
                              </td>
                              <td className="muted">{ago(p.updatedAt, lang)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Section 4: Core Capabilities Strip (#F5F6F8 band) */}
        <section className="kh-band kh-band-muted" aria-labelledby="caps-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="caps-h">{t("capsTitle")}</h2>
                <p>{t("capsLead")}</p>
              </div>
            </div>
            <div className="kh-caps-grid">
              {CAPABILITIES.map((cap) => (
                <div key={cap.titleKey} className="kh-cap-card">
                  <span className="kh-cap-icon">
                    <Icon name={cap.icon} size={18} />
                  </span>
                  <h3>{t(cap.titleKey)}</h3>
                  <p>{t(cap.descKey)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="kh-footer">
        <div className="kh-container kh-footer-inner">
          <span>
            <b>{t("title")}</b> · {t("tagline")}
          </span>
          <div className="kh-footer-links">
            <a href="/help">{t("navHelp")}</a>
            <span className="muted">{t("demoData")}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Cover({ h, lang, t, className }: { h: HomeSummary; lang: Lang; t: Translate; className: string }) {
  if (h.cover) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={className} src={h.cover} alt="" />;
  }
  return (
    <div className={`${className} cover-plan`}>
      {h.outline ? (
        <PlanOutlineSvg outline={h.outline} label={homeName(h, lang, t)} />
      ) : (
        <span className="cover-empty">
          <Icon name="upload" size={30} />
        </span>
      )}
    </div>
  );
}

function status(h: HomeSummary, t: Translate): { label: string; tone: string } {
  if (h.awaitingFloorplan) return { label: t("awaitingPlan"), tone: "warn" };
  if (h.plans.some((p) => p.items || p.messages)) return { label: t("designing"), tone: "ok" };
  return { label: t("notStarted"), tone: "plain" };
}

function HomeCard({
  h,
  lang,
  t,
  cloning,
  onClone,
  onRename,
  onDelete,
}: {
  h: HomeSummary;
  lang: Lang;
  t: Translate;
  cloning: boolean;
  onClone: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const s = status(h, t);
  const p = latestPlan(h);
  const check = checkLabel(
    h.plans.reduce((n, x) => n + x.risks, 0),
    h.plans.reduce((n, x) => n + x.warns, 0),
    lang,
    t,
  );
  const priced = h.plans.filter((x) => x.totalLocal > 0);
  const cheapest = priced.length ? Math.min(...priced.map((x) => x.totalLocal)) : 0;
  return (
    <article className="home-card">
      <a className="home-card-link" href={homeLink(h, p)}>
        <div className="home-card-cover">
          <Cover h={h} lang={lang} t={t} className="home-card-img" />
          <span className={`chip floating ${h.isDemo ? "ok" : s.tone}`}>{h.isDemo ? t("demoBadge") : s.label}</span>
        </div>
        <div className="home-card-body">
          <div className="row-between">
            <b className="home-card-title">{homeName(h, lang, t)}</b>
            <span className="muted small nowrap">
              {[h.market, h.outline ? fmtArea(h.outline.area, h.units) : null].filter(Boolean).join(" · ")}
            </span>
          </div>
          <div className="row-between small">
            <span className="muted">
              {count(h.plans.length, t("plansN"), lang)}
              {p?.items ? ` · ${money(p.currency, cheapest)}` : ""}
            </span>
            {!h.awaitingFloorplan && <span className={`${check.tone}-text`}>{check.text}</span>}
          </div>
        </div>
      </a>
      {h.isDemo ? (
        <div className="home-card-foot">
          <button type="button" className="btn-pill primary small" disabled={cloning} onClick={onClone}>
            {cloning ? t("cloningDemo") : t("cloneDemo")}
          </button>
        </div>
      ) : (
        <details className="card-menu">
          <summary aria-label={t("planActions")}>
            <Icon name="more" />
          </summary>
          <div>
            <button type="button" onClick={onRename}>
              {t("renameHome")}
            </button>
            <button type="button" className="danger" onClick={onDelete}>
              {t("deleteHome")}
            </button>
          </div>
        </details>
      )}
    </article>
  );
}
