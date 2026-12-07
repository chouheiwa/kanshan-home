"use client";

import { useMemo, useState } from "react";
import { AccountMenu } from "@/components/auth/AccountMenu";
import {
  GITHUB_ISSUES_URL,
  GITHUB_LICENSE_URL,
  GITHUB_NOTICES_URL,
  GITHUB_PULLS_URL,
  GITHUB_REPO_URL,
  OPEN_SOURCE_PAGE_PATH,
  OSS_COPY,
  OSS_LICENSE_NAME,
} from "@/lib/openSource";
import {
  filterDirectDependencies,
  getDistinctDirectLicenses,
  getOpenSourceStats,
  OPEN_SOURCE_CATEGORIES,
  OPEN_SOURCE_INSPIRATIONS,
  OPEN_SOURCE_PAGE_COPY,
  type DependencyScopeFilter,
  type OpenSourceCategoryId,
  type OpenSourceInspirationItem,
  type OpenSourceItemKind,
} from "@/lib/openSourceCredits";
import { KanshanLogo } from "./KanshanLogo";
import { Brand, GitHubIcon, Icon, LangSwitch, useLang, type IconName } from "./ui";

const CATEGORY_ICONS: Record<OpenSourceCategoryId, IconName> = {
  "web-core": "layers",
  "spatial-3d": "cube",
  "ui-assets": "palette",
  "storage-qa": "shield",
  "open-ecosystem": "spark",
};

function licenseToneClass(license: string): string {
  const norm = license.toLowerCase();
  if (norm.startsWith("mit")) return "is-mit";
  if (norm.includes("apache")) return "is-apache";
  if (norm.includes("isc") || norm.includes("zlib") || norm.includes("bsd")) return "is-permissive";
  if (norm.includes("ofl") || norm.includes("cc0") || norm.includes("public domain")) return "is-open-data";
  return "is-custom";
}

function inspirationLicenseTone(kind: OpenSourceInspirationItem["licenseKind"]): string {
  switch (kind) {
    case "mit":
      return "is-mit";
    case "apache":
      return "is-apache";
    case "cc0":
      return "is-open-data";
    case "inspiration-only":
      return "is-guardrail";
  }
}

export default function OpenSourceCreditsPage() {
  const [lang, setLang, t] = useLang();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<DependencyScopeFilter>("all");
  const [licenseFilter, setLicenseFilter] = useState<string>("all");

  const copy = OPEN_SOURCE_PAGE_COPY[lang];
  const ossCopy = OSS_COPY[lang];
  const stats = useMemo(() => getOpenSourceStats(), []);
  const licenses = useMemo(() => getDistinctDirectLicenses(), []);

  const filteredDeps = useMemo(
    () => filterDirectDependencies(query, scope, licenseFilter, lang),
    [query, scope, licenseFilter, lang],
  );

  function kindLabel(kind: OpenSourceItemKind): string {
    switch (kind) {
      case "npm":
        return copy.kindNpm;
      case "runtime":
        return copy.kindRuntime;
      case "asset":
        return copy.kindAsset;
      case "ecosystem":
        return copy.kindEcosystem;
    }
  }

  return (
    <div className="kh-page kh-oss-page" data-testid="open-source-page">
      {/* Sticky Pure-White Navbar (60px) matching /help */}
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
              <a href="/">{t("navHome")}</a>
              <a href="/help">{t("navHelp")}</a>
              <a
                href={OPEN_SOURCE_PAGE_PATH}
                className="active"
                aria-current="page"
                data-testid="oss-page-nav-current"
              >
                {ossCopy.creditsNavLabel}
              </a>
            </nav>
          </div>

          <div className="kh-nav-right">
            <a
              className="kh-nav-oss-pill"
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="oss-page-nav-github"
              title={ossCopy.navTitle}
              aria-label={ossCopy.navTitle}
            >
              <GitHubIcon size={14} className="kh-nav-oss-icon" />
              <span className="kh-nav-oss-label">GitHub MIT ↗</span>
            </a>
            <LangSwitch lang={lang} onChange={setLang} />
            <AccountMenu loginMode="link" />
            <a className="btn-pill primary small kh-nav-cta" href="/homes/new">
              <Icon name="plus" size={14} />
              <span>{t("navNewProject")}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="kh-main">
        {/* Hero Acknowledgement Band (#FFFFFF with subtle emerald/blue radial glow) */}
        <section className="kh-oss-hero" aria-labelledby="oss-hero-h">
          <div className="kh-container kh-oss-hero-inner">
            <div className="kh-oss-hero-badges">
              <span className="kh-oss-hero-mit-pill" data-testid="oss-hero-mit-badge">
                <span className="kh-oss-hero-dot" aria-hidden="true" />
                <span>{copy.heroBadge}</span>
              </span>
              <a href="/" className="kh-oss-back-chip">
                <Icon name="back" size={13} />
                <span>{copy.navBackHome}</span>
              </a>
            </div>

            <h1 id="oss-hero-h" className="kh-oss-hero-title">
              <span>{copy.heroTitleLine1}</span>
              <span className="kh-oss-hero-accent">{copy.heroTitleLine2}</span>
            </h1>

            <p className="kh-oss-hero-sub">{copy.heroSubtitle}</p>

            {/* Dual Primary Actions */}
            <div className="kh-oss-hero-actions">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="kh-oss-primary-btn"
                data-testid="oss-hero-repo-btn"
              >
                <GitHubIcon size={16} />
                <span>{copy.heroCtaRepo}</span>
              </a>
              <a
                href={GITHUB_LICENSE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="kh-oss-secondary-btn"
                data-testid="oss-hero-license-btn"
              >
                <Icon name="shield" size={15} />
                <span>{copy.heroCtaLicense}</span>
              </a>
            </div>

            {/* Core Stats Strip */}
            <div className="kh-oss-stats-grid" data-testid="oss-stats-strip">
              <div className="kh-oss-stat-card">
                <strong className="kh-oss-stat-num">{stats.runtimeCount}</strong>
                <span className="kh-oss-stat-label">{copy.statRuntimeLabel}</span>
              </div>
              <div className="kh-oss-stat-card">
                <strong className="kh-oss-stat-num">{stats.totalDirectCount}</strong>
                <span className="kh-oss-stat-label">{copy.statDirectLabel}</span>
              </div>
              <div className="kh-oss-stat-card">
                <div className="kh-oss-stat-licenses">
                  {stats.licenseDistribution.map((entry) => (
                    <span
                      key={entry.license}
                      className={`kh-oss-lic-chip ${licenseToneClass(entry.license)}`}
                    >
                      {entry.license} · {entry.count}
                    </span>
                  ))}
                </div>
                <span className="kh-oss-stat-label">{copy.statLicenseLabel}</span>
              </div>
              <div className="kh-oss-stat-card is-mit-highlight">
                <strong className="kh-oss-stat-num">{OSS_LICENSE_NAME}</strong>
                <span className="kh-oss-stat-label">{copy.statOwnLabel}</span>
              </div>
            </div>

            {/* Quick Category Jump Anchors */}
            <nav className="kh-oss-anchors" aria-label={ossCopy.creditsLinkLabel}>
              {OPEN_SOURCE_CATEGORIES.map((cat) => (
                <a key={cat.id} href={`#cat-${cat.id}`} className="kh-help-anchor">
                  <Icon name={CATEGORY_ICONS[cat.id]} size={14} />
                  <span>{cat.title[lang]}</span>
                </a>
              ))}
              <a href="#inspirations" className="kh-help-anchor kh-oss-anchor-featured">
                <Icon name="compass" size={14} />
                <span>{copy.jumpInspirations}</span>
              </a>
              <a href="#dependencies" className="kh-help-anchor">
                <Icon name="plan" size={14} />
                <span>{copy.jumpDeps}</span>
              </a>
              <a href="#contribute" className="kh-help-anchor">
                <Icon name="check" size={14} />
                <span>{copy.jumpContribute}</span>
              </a>
            </nav>
          </div>
        </section>

        {/* 5 Curated Engineering Domain Sections */}
        {OPEN_SOURCE_CATEGORIES.map((category, idx) => {
          const bandTone = idx % 2 === 0 ? "kh-band-muted" : "kh-band-white";
          return (
            <section
              key={category.id}
              id={`cat-${category.id}`}
              className={`kh-band ${bandTone} kh-oss-section`}
              aria-labelledby={`cat-h-${category.id}`}
              data-testid={`oss-category-${category.id}`}
            >
              <div className="kh-container">
                <div className="kh-oss-cat-head">
                  <div className="kh-oss-cat-title-row">
                    <span className="kh-cap-icon kh-oss-cat-icon">
                      <Icon name={CATEGORY_ICONS[category.id]} size={18} />
                    </span>
                    <div>
                      <h2 id={`cat-h-${category.id}`}>{category.title[lang]}</h2>
                      <p>{category.subtitle[lang]}</p>
                    </div>
                  </div>
                  <span className="kh-oss-cat-count">{category.items.length}</span>
                </div>

                <div className="kh-oss-cards-grid">
                  {category.items.map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="kh-oss-card"
                      data-testid={`oss-card-${item.id}`}
                    >
                      <div className="kh-oss-card-top">
                        <div className="kh-oss-card-title-wrap">
                          <h3>{item.name}</h3>
                          <span className="kh-oss-ext-arrow" aria-hidden="true">
                            ↗
                          </span>
                        </div>
                        <span className={`kh-oss-lic-pill ${licenseToneClass(item.license)}`}>
                          {item.license}
                        </span>
                      </div>

                      <div className="kh-oss-card-meta">
                        <code className="kh-oss-pkg-code">{item.packageName}</code>
                        <span className={`kh-oss-kind-tag is-${item.kind}`}>
                          {kindLabel(item.kind)}
                        </span>
                      </div>

                      <p className="kh-oss-card-role">{item.role[lang]}</p>

                      <span className="kh-oss-card-foot">{copy.visitProject}</span>
                    </a>
                  ))}
                </div>
              </div>
            </section>
          );
        })}

        {/* Dedicated Section: Open-Source Architectural Inspirations & Clean-Room Self-Built Acknowledgements */}
        <section
          id="inspirations"
          className="kh-band kh-band-white kh-oss-section kh-oss-insp-band"
          aria-labelledby="insp-h"
          data-testid="oss-inspirations-section"
        >
          <div className="kh-container">
            <div className="kh-oss-insp-head">
              <span className="kh-oss-insp-eyebrow">
                <Icon name="compass" size={14} />
                <span>{copy.inspirationsEyebrow}</span>
              </span>
              <div className="kh-oss-cat-head kh-oss-insp-title-bar">
                <div>
                  <h2 id="insp-h">{copy.inspirationsTitle}</h2>
                  <p>{copy.inspirationsSubtitle}</p>
                </div>
                <span className="kh-oss-cat-count">{OPEN_SOURCE_INSPIRATIONS.length}</span>
              </div>
            </div>

            {/* Clean-Room & Open-Source License Compliance Statement Card */}
            <div className="kh-oss-compliance-card" data-testid="oss-cleanroom-compliance-card">
              <div className="kh-oss-compliance-head">
                <span className="kh-oss-compliance-icon" aria-hidden="true">
                  <Icon name="shield" size={18} />
                </span>
                <div>
                  <h3>{copy.complianceTitle}</h3>
                  <p>{copy.complianceBody}</p>
                </div>
              </div>
              <div className="kh-oss-compliance-points">
                <span>
                  <Icon name="check" size={13} />
                  {copy.compliancePoint1}
                </span>
                <span>
                  <Icon name="check" size={13} />
                  {copy.compliancePoint2}
                </span>
                <span>
                  <Icon name="check" size={13} />
                  {copy.compliancePoint3}
                </span>
              </div>
            </div>

            {/* 9 Verified Open-Source Inspirations Grid */}
            <div className="kh-oss-insp-grid">
              {OPEN_SOURCE_INSPIRATIONS.map((item) => (
                <a
                  key={item.id}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`kh-oss-insp-card${item.licenseKind === "inspiration-only" ? " is-guardrail-card" : ""}`}
                  data-testid={`oss-insp-card-${item.id}`}
                >
                  <div className="kh-oss-card-top">
                    <div className="kh-oss-card-title-wrap">
                      <h3>{item.repoSlug}</h3>
                      <span className="kh-oss-ext-arrow" aria-hidden="true">
                        ↗
                      </span>
                    </div>
                    <span className={`kh-oss-lic-pill ${inspirationLicenseTone(item.licenseKind)}`}>
                      {item.licenseLabel ? item.licenseLabel[lang] : item.license}
                    </span>
                  </div>

                  <div className="kh-oss-insp-badges">
                    <span
                      className={`kh-oss-cleanroom-pill ${
                        item.cleanRoomBuilt ? "is-cleanroom" : "is-cc0-asset"
                      }`}
                    >
                      <Icon name={item.cleanRoomBuilt ? "shield" : "palette"} size={12} />
                      <span>
                        {item.cleanRoomBuilt ? copy.inspirationsCleanRoomTag : copy.inspirationsAssetTag}
                      </span>
                    </span>
                  </div>

                  <p className="kh-oss-card-role">{item.direction[lang]}</p>

                  <div className="kh-oss-insp-foot">
                    <span className="kh-oss-insp-mod-label">{copy.inspirationsModuleLabel}</span>
                    <code className="kh-oss-pkg-code">{item.kanshanModule}</code>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Complete Direct Dependencies License Table synced from package.json */}
        <section
          id="dependencies"
          className="kh-band kh-band-muted kh-oss-section"
          aria-labelledby="deps-h"
          data-testid="oss-dependencies-section"
        >
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="deps-h">{copy.depsTitle}</h2>
                <p>{copy.depsSubtitle}</p>
              </div>
              <span className="kh-help-result-count" data-testid="oss-deps-count">
                {copy.depsCountTemplate.replace("{n}", String(filteredDeps.length))}
              </span>
            </div>

            {/* Filter & Search Bar */}
            <div className="kh-oss-deps-toolbar">
              <div className="kh-oss-deps-search">
                <span className="kh-oss-deps-search-icon" aria-hidden="true">
                  <Icon name="search" size={16} />
                </span>
                <input
                  type="search"
                  className="kh-oss-deps-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={copy.depsSearchPlaceholder}
                  aria-label={copy.depsSearchPlaceholder}
                  data-testid="oss-deps-search"
                />
                {query && (
                  <button
                    type="button"
                    className="kh-help-search-clear"
                    onClick={() => setQuery("")}
                  >
                    <Icon name="close" size={13} />
                    <span>{copy.depsSearchClear}</span>
                  </button>
                )}
              </div>

              <div className="kh-oss-filter-row">
                <div className="kh-oss-filter-group" role="group" aria-label={copy.depsColScope}>
                  {(
                    [
                      ["all", copy.depsFilterAll],
                      ["dependencies", copy.depsFilterRuntime],
                      ["devDependencies", copy.depsFilterDev],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`kh-oss-filter-pill${scope === val ? " active" : ""}`}
                      aria-pressed={scope === val}
                      data-testid={`oss-scope-${val}`}
                      onClick={() => setScope(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="kh-oss-filter-group" role="group" aria-label={copy.depsColLicense}>
                  <button
                    type="button"
                    className={`kh-oss-filter-pill${licenseFilter === "all" ? " active" : ""}`}
                    aria-pressed={licenseFilter === "all"}
                    onClick={() => setLicenseFilter("all")}
                  >
                    {copy.depsFilterAll}
                  </button>
                  {licenses.map((lic) => (
                    <button
                      key={lic}
                      type="button"
                      className={`kh-oss-filter-pill${licenseFilter === lic ? " active" : ""}`}
                      aria-pressed={licenseFilter === lic}
                      onClick={() => setLicenseFilter(lic)}
                    >
                      {lic}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredDeps.length === 0 ? (
              <div className="kh-help-empty" role="status" data-testid="oss-deps-empty">
                <span className="kh-cap-icon">
                  <Icon name="search" size={18} />
                </span>
                <h3>{copy.depsEmptyTitle}</h3>
                <p>{copy.depsEmptySub}</p>
                <button
                  type="button"
                  className="btn-pill primary small"
                  onClick={() => {
                    setQuery("");
                    setScope("all");
                    setLicenseFilter("all");
                  }}
                >
                  {copy.depsResetFilters}
                </button>
              </div>
            ) : (
              <div className="kh-oss-table-shell" data-testid="oss-deps-table">
                <table className="kh-oss-table">
                  <thead>
                    <tr>
                      <th scope="col">{copy.depsColPackage}</th>
                      <th scope="col">{copy.depsColVersion}</th>
                      <th scope="col">{copy.depsColScope}</th>
                      <th scope="col">{copy.depsColLicense}</th>
                      <th scope="col">{copy.depsColPurpose}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDeps.map((dep) => (
                      <tr key={dep.name} data-dep-name={dep.name}>
                        <td data-label={copy.depsColPackage}>
                          <a
                            href={dep.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="kh-oss-dep-link"
                          >
                            <code>{dep.name}</code>
                            <span aria-hidden="true">↗</span>
                          </a>
                        </td>
                        <td data-label={copy.depsColVersion}>
                          <code className="kh-oss-ver-code">{dep.version}</code>
                        </td>
                        <td data-label={copy.depsColScope}>
                          <span
                            className={`kh-oss-scope-badge ${
                              dep.scope === "dependencies" ? "is-runtime" : "is-dev"
                            }`}
                          >
                            {dep.scope === "dependencies"
                              ? copy.depsScopeRuntime
                              : copy.depsScopeDev}
                          </span>
                        </td>
                        <td data-label={copy.depsColLicense}>
                          <span className={`kh-oss-lic-pill ${licenseToneClass(dep.license)}`}>
                            {dep.license}
                          </span>
                        </td>
                        <td data-label={copy.depsColPurpose} className="kh-oss-dep-purpose">
                          {dep.purpose[lang]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Bottom MIT Open Source & Community Co-Creation Card */}
        <section
          id="contribute"
          className="kh-band kh-band-white kh-oss-section kh-oss-mit-band"
          aria-labelledby="mit-h"
          data-testid="oss-mit-contribute-card"
        >
          <div className="kh-container">
            <div className="kh-oss-mit-card">
              <div className="kh-oss-mit-top">
                <div className="kh-oss-mit-brand">
                  <KanshanLogo size={46} variant="badge" animated />
                  <div>
                    <span className="kh-footer-mit-pill">{copy.mitBadge}</span>
                    <h2 id="mit-h">{copy.mitTitle}</h2>
                  </div>
                </div>
                <p className="kh-oss-mit-body">{copy.mitBody}</p>
                <div className="kh-oss-mit-pills">
                  <span>
                    <Icon name="check" size={14} />
                    {copy.mitPill1}
                  </span>
                  <span>
                    <Icon name="check" size={14} />
                    {copy.mitPill2}
                  </span>
                  <span>
                    <Icon name="check" size={14} />
                    {copy.mitPill3}
                  </span>
                </div>
              </div>

              <div className="kh-oss-mit-actions">
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kh-oss-primary-btn"
                >
                  <GitHubIcon size={15} />
                  <span>{copy.heroCtaRepo}</span>
                </a>
                <a
                  href={GITHUB_ISSUES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kh-oss-secondary-btn"
                >
                  <Icon name="chat" size={14} />
                  <span>{copy.mitCtaIssue}</span>
                </a>
                <a
                  href={GITHUB_PULLS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kh-oss-secondary-btn"
                >
                  <Icon name="spark" size={14} />
                  <span>{copy.mitCtaPr}</span>
                </a>
                <a
                  href={GITHUB_NOTICES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="kh-oss-secondary-btn"
                >
                  <Icon name="shield" size={14} />
                  <span>{copy.mitCtaNotices}</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="kh-footer">
        <div className="kh-container kh-footer-inner">
          <span className="kh-footer-brand">
            <KanshanLogo size={24} variant="badge" animated />
            <b>{t("title")}</b>
            <span className="muted">· {t("tagline")}</span>
          </span>
          <div className="kh-footer-links">
            <a href="/">{copy.footerHome}</a>
            <a href="/help">{copy.footerHelp}</a>
            <a href="/login">{copy.footerLogin}</a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="kh-footer-oss-inline"
              data-testid="oss-page-footer-github"
            >
              <GitHubIcon size={14} />
              <span>{copy.footerGithub}</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
