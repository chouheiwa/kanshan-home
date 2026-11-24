"use client";

// 我的房屋：入口页。每间屋一张卡，最近那间放大做主角。
import { useEffect, useMemo, useState } from "react";
import { MARKETS } from "@/lib/home/markets";
import type { HomeSummary, PlanSummary } from "@/lib/home/summary";
import type { Lang } from "@/lib/home/types";
import { fmtArea } from "@/lib/home/units";
import { useActionDialog } from "./ActionDialog";
import { Kanshan } from "./Kanshan";
import { Brand, Icon, LangSwitch, PlanOutlineSvg, ago, checkLabel, count, money, useLang, type Translate } from "./ui";

const marketName = (code: string, lang: Lang) => MARKETS.find((m) => m.code === code)?.name[lang] ?? code;
const latestPlan = (h: HomeSummary) => [...h.plans].sort((a, b) => b.updatedAt - a.updatedAt)[0] as PlanSummary | undefined;
const planTitle = (h: HomeSummary, p: PlanSummary, t: Translate) => p.title || `${t("plan")} ${h.plans.indexOf(p) + 1}`;
const homeName = (h: HomeSummary, lang: Lang, t: Translate) => h.name || h.planName?.[lang] || t("untitledHome");
const homeLink = (h: HomeSummary, p?: PlanSummary) => `/h/${h.id}${p ? `?plan=${p.id}` : ""}`;

export default function HomesPage() {
  const [lang, setLang, t] = useLang();
  const { confirm: askConfirm, prompt: askPrompt, dialog: actionDialog } = useActionDialog(t);
  const [homes, setHomes] = useState<HomeSummary[] | null>(null);
  const [authUser, setAuthUser] = useState<{ username: string; displayName: string } | null | undefined>(undefined);
  const [cloning, setCloning] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((j: { user: { username: string; displayName: string } | null }) => {
        if (live) setAuthUser(j.user ?? null);
      })
      .catch(() => {
        if (live) setAuthUser(null);
      });
    return () => {
      live = false;
    };
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setAuthUser(null);
  }

  useEffect(() => {
    (async () => {
      // 旧链接 /?d=<方案> 跳到它所在的房屋
      const legacy = new URLSearchParams(location.search).get("d");
      if (legacy) {
        const r = await fetch(`/api/designs/${legacy}`);
        if (r.ok) {
          const { design } = await r.json();
          if (design.homeId) return location.replace(`/h/${design.homeId}?plan=${design.id}`);
        }
      }
      const r = await fetch("/api/homes");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setHomes((await r.json()).homes);
    })().catch((e) => setError(String(e)));
  }, []);

  async function rename(h: HomeSummary) {
    const name = await askPrompt(t("namePrompt"), homeName(h, lang, t));
    if (name === null) return;
    const r = await fetch(`/api/homes/${h.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    if (r.ok) {
      const next: HomeSummary = await r.json();
      setHomes((list) => list?.map((x) => (x.id === h.id ? next : x)) ?? null);
    }
  }

  async function remove(h: HomeSummary) {
    if (!(await askConfirm(t("confirmDeleteHome"), { danger: true }))) return;
    const r = await fetch(`/api/homes/${h.id}`, { method: "DELETE" });
    if (r.ok) setHomes((list) => list?.filter((x) => x.id !== h.id) ?? null);
  }

  async function cloneDemo(h: HomeSummary) {
    if (cloning) return;
    setCloning(h.id);
    try {
      const r = await fetch(`/api/homes/${h.id}/clone`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      location.href = `/h/${j.home.id}?plan=${j.design.id}`;
    } catch (e) {
      setError((e as Error).message);
      setCloning(null);
    }
  }

  const featured = homes?.[0];
  const reminders = useMemo(() => {
    const out: { tone: "risk" | "warn" | "ok"; title: string; sub: string; href: string }[] = [];
    for (const h of homes ?? []) {
      const name = homeName(h, lang, t);
      if (h.awaitingFloorplan) out.push({ tone: "warn", title: t("remindPlan"), sub: name, href: homeLink(h) });
      for (const p of h.plans) {
        if (p.risks) out.push({ tone: "risk", title: `${planTitle(h, p, t)} · ${count(p.risks, t("risksN"), lang)}`, sub: `${name} · ${t("remindRisk")}`, href: homeLink(h, p) });
      }
      if (!h.awaitingFloorplan && h.plans.every((p) => !p.messages && !p.items)) out.push({ tone: "ok", title: t("remindBrief"), sub: name, href: homeLink(h, latestPlan(h)) });
    }
    return out.slice(0, 4);
  }, [homes, lang, t]);

  const recent = useMemo(
    () => (homes ?? []).flatMap((h) => h.plans.map((p) => ({ h, p }))).filter(({ p }) => p.items || p.messages).sort((a, b) => b.p.updatedAt - a.p.updatedAt).slice(0, 6),
    [homes],
  );

  return (
    <div className="page">
      {actionDialog}
      <header className="site-head">
        <div className="site-brand">
          <Brand label={t("myHomes")} />
          <div>
            <b>{t("title")}</b>
            <span>{t("tagline")}</span>
          </div>
        </div>
        <div className="site-head-end">
          <LangSwitch lang={lang} onChange={setLang} />
          {authUser ? (
            <div className="auth-pill">
              <span className="auth-avatar" aria-hidden="true">{authUser.displayName.slice(0, 1).toUpperCase()}</span>
              <span className="small">{authUser.username}</span>
              <button type="button" className="auth-logout" onClick={() => void logout()}>{t("signOut")}</button>
            </div>
          ) : authUser === null ? (
            <a className="btn-pill ghost small" href="/login">{t("signIn")}</a>
          ) : null}
        </div>
      </header>

      <main className="page-main">
        {error && <p className="error" role="alert">{error}</p>}
        {!homes && !error && <div className="muted page-loading"><Kanshan mood="working" size={72} /><p>{t("homeLoading")}</p></div>}

        {homes && (
          <section className="quick-bar soft-card" aria-label={t("estateCommunity")}>
            <div className="quick-bar-copy">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/kanshan/wave.gif" width={36} height={36} alt="" className="chat-avatar" />
              <span className="small muted">{t("quickShowcaseHint")}</span>
            </div>
            <div className="quick-bar-actions">
              <a className="btn-pill ghost small" href="/e/sg-tengah-a" target="_blank" rel="noreferrer">{t("quickCommunity")}</a>
              <a className="btn-pill primary small" href="/homes/new"><Icon name="plus" size={14} /> {t("addHome")}</a>
            </div>
          </section>
        )}

        {homes && !featured && (
          <section className="empty-hero">
            <Kanshan mood="wave" size={160} className="empty-kanshan" alt={t("kanshan")} />
            <div>
              <h1>{t("noHomes")}</h1>
              <p>{t("noHomesLead")}</p>
              <a className="btn-pill primary large" href="/homes/new">
                <Icon name="plus" /> {t("addHome")}
              </a>
            </div>
            <ol className="empty-steps">
              <li><span>1</span>{t("afterCreate1")}</li>
              <li><span>2</span>{t("afterCreate2")}</li>
              <li><span>3</span>{t("afterCreate3")}</li>
            </ol>
          </section>
        )}

        {featured && (
          <section className="feature" aria-label={t("continueDesign")}>
            <FeatureHero h={featured} lang={lang} t={t} />
            <div className="feature-side">
              <FeatureBudget h={featured} lang={lang} t={t} />
              <div className="dark-card reminders">
                <div className="reminders-head">
                  <Kanshan mood="idle" size={36} className="reminder-kanshan" />
                  <b>{t("reminders")}</b>
                </div>
                {reminders.length ? (
                  <ul>
                    {reminders.map((r, i) => (
                      <li key={i}>
                        <a href={r.href}>
                          <i className={`dot ${r.tone}`} aria-hidden="true" />
                          <span>
                            <span>{r.title}</span>
                            <small>{r.sub}</small>
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="reminders-none">{t("remindNone")}</p>
                )}
              </div>
            </div>
          </section>
        )}

        {homes && featured && (
          <section className="homes" aria-labelledby="homes-h">
            <div className="section-head">
              <div>
                <h2 id="homes-h">{t("myHomes")}</h2>
                <p>{t("homesLead")}</p>
              </div>
              <a className="btn-pill primary" href="/homes/new">
                <Icon name="plus" /> {t("addHome")}
              </a>
            </div>
            <div className="home-grid">
              {homes.map((h) => (
                <HomeCard key={h.id} h={h} lang={lang} t={t} cloning={cloning === h.id} onClone={() => void cloneDemo(h)} onRename={() => rename(h)} onDelete={() => remove(h)} />
              ))}
              <a className="home-card add" href="/homes/new">
                <span className="add-icon"><Icon name="upload" size={30} /></span>
                <b>{t("addHome")}</b>
                <span>{t("dropPlanHint")}</span>
              </a>
            </div>
          </section>
        )}

        {recent.length > 0 && (
          <section className="recent" aria-labelledby="recent-h">
            <h2 id="recent-h">{t("recentPlans")}</h2>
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
                      <td><a href={homeLink(h, p)}>{planTitle(h, p, t)}</a></td>
                      <td>{homeName(h, lang, t)}</td>
                      <td className="num">{money(p.currency, p.totalLocal)}</td>
                      <td className={`${checkLabel(p.risks, p.warns, lang, t).tone}-text`}>{checkLabel(p.risks, p.warns, lang, t).text}</td>
                      <td className="muted">{ago(p.updatedAt, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <p className="page-foot muted">{t("demoData")}</p>
      </main>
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
      {h.outline ? <PlanOutlineSvg outline={h.outline} label={homeName(h, lang, t)} /> : <span className="cover-empty"><Icon name="upload" size={34} /></span>}
    </div>
  );
}

function meta(h: HomeSummary, lang: Lang) {
  return [marketName(h.market, lang), h.outline ? fmtArea(h.outline.area, h.units) : null, h.planName?.[lang]].filter(Boolean).join(" · ");
}

function status(h: HomeSummary, t: Translate): { label: string; tone: string } {
  if (h.awaitingFloorplan) return { label: t("awaitingPlan"), tone: "warn" };
  if (h.plans.some((p) => p.items || p.messages)) return { label: t("designing"), tone: "ok" };
  return { label: t("notStarted"), tone: "plain" };
}

function FeatureHero({ h, lang, t }: { h: HomeSummary; lang: Lang; t: Translate }) {
  const p = latestPlan(h);
  return (
    <div className={`feature-hero ${h.cover ? "has-photo" : ""}`}>
      <Cover h={h} lang={lang} t={t} className="feature-cover" />
      <span className="chip light feature-chip">{t("lastEdited")} · {ago(h.updatedAt, lang)}</span>
      <div className="feature-copy">
        <span className="eyebrow">{meta(h, lang)}</span>
        <h1>{homeName(h, lang, t)}</h1>
        {p && <p>{planTitle(h, p, t)} · {count(p.items, t("itemsN"), lang)}</p>}
        <div className="feature-actions">
          <a className="btn-pill light large" href={homeLink(h, p)}>
            {t("continueDesign")} <Icon name="arrow" />
          </a>
        </div>
      </div>
    </div>
  );
}

function FeatureBudget({ h, lang, t }: { h: HomeSummary; lang: Lang; t: Translate }) {
  const p = latestPlan(h);
  if (!p) return null;
  return (
    <div className="soft-card budget-mini">
      <div className="row-between">
        <span className="muted">{t("landedTotal")}</span>
        <span className={`chip ${checkLabel(p.risks, p.warns, lang, t).tone}`}>{checkLabel(p.risks, p.warns, lang, t).text}</span>
      </div>
      <div className="big-money">
        <small>{p.currency}</small>
        <b>{Math.round(p.totalLocal).toLocaleString("en")}</b>
      </div>
      <div className="mini-stats">
        <span>{count(h.plans.length, t("plansN"), lang)}</span>
        <span>{count(p.items, t("itemsN"), lang)}</span>
      </div>
    </div>
  );
}

function HomeCard({ h, lang, t, cloning, onClone, onRename, onDelete }: { h: HomeSummary; lang: Lang; t: Translate; cloning: boolean; onClone: () => void; onRename: () => void; onDelete: () => void }) {
  const s = status(h, t);
  const p = latestPlan(h);
  const check = checkLabel(h.plans.reduce((n, x) => n + x.risks, 0), h.plans.reduce((n, x) => n + x.warns, 0), lang, t);
  const cheapest = h.plans.length ? Math.min(...h.plans.map((x) => x.totalLocal)) : 0;
  return (
    <article className="home-card">
      <a className="home-card-link" href={homeLink(h, p)}>
        <div className="home-card-cover">
          <Cover h={h} lang={lang} t={t} className="home-card-img" />
          <span className={`chip floating ${h.isDemo ? "ok" : s.tone}`}>{h.isDemo ? t("demoBadge") : s.label}</span>
        </div>
        <div className="home-card-body">
          <div className="row-between">
            <b className="serif">{homeName(h, lang, t)}</b>
            <span className="muted small nowrap">{[h.market, h.outline ? fmtArea(h.outline.area, h.units) : null].filter(Boolean).join(" · ")}</span>
          </div>
          <div className="row-between small">
            <span className="muted">{count(h.plans.length, t("plansN"), lang)}{p?.items ? ` · ${money(p.currency, cheapest)}` : ""}</span>
            {!h.awaitingFloorplan && <span className={`${check.tone}-text`}>{check.text}</span>}
          </div>
        </div>
      </a>
      {h.isDemo ? (
        <div style={{ padding: "0 20px 16px" }}>
          <button type="button" className="btn-pill primary small" disabled={cloning} onClick={onClone}>
            {cloning ? t("cloningDemo") : t("cloneDemo")}
          </button>
        </div>
      ) : (
        <details className="card-menu">
          <summary aria-label={t("planActions")}><Icon name="more" /></summary>
          <div>
            <button type="button" onClick={onRename}>{t("renameHome")}</button>
            <button type="button" className="danger" onClick={onDelete}>{t("deleteHome")}</button>
          </div>
        </details>
      )}
    </article>
  );
}
