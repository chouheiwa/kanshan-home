"use client";

import { useMemo, useState } from "react";
import { GITHUB_REPO_URL, OPEN_SOURCE_PAGE_PATH, OSS_COPY } from "@/lib/openSource";
import { Brand, GitHubIcon, Icon, LangSwitch, useLang } from "./ui";
import { AccountMenu } from "@/components/auth/AccountMenu";
import {
  filterHelpFeatures,
  HELP_CATEGORIES,
  HELP_FAQS,
  HELP_PROMPTS,
  HELP_STEPS,
  type HelpCategoryId,
} from "./helpData";

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for non-secure HTTP contexts
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function HelpPage() {
  const [lang, setLang, t] = useLang();
  const [category, setCategory] = useState<HelpCategoryId>("all");
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(HELP_FAQS[0].id);

  const filteredFeatures = useMemo(
    () => filterHelpFeatures(query, category, lang),
    [category, query, lang],
  );

  async function handleCopy(id: string, text: string) {
    await copyTextToClipboard(text);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
    }, 2000);
  }

  return (
    <div className="kh-page kh-help-page">
      {/* Sticky Pure-White Navbar (60px) matching HomesPage */}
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
              <a href="/help" className="active" aria-current="page">
                {t("navHelp")}
              </a>
              <a href={OPEN_SOURCE_PAGE_PATH} data-testid="help-nav-open-source-link">
                {OSS_COPY[lang].creditsNavLabel}
              </a>
            </nav>
          </div>

          <div className="kh-nav-right">
            <LangSwitch lang={lang} onChange={setLang} />
            <AccountMenu loginMode="link" />
            <a className="btn-pill ghost small kh-nav-login" href="/#projects">
              {t("navOpenStudio")}
            </a>
            <a className="btn-pill primary small kh-nav-cta" href="/homes/new">
              <Icon name="plus" size={14} />
              <span>{t("navNewProject")}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="kh-main">
        {/* Hero Band (#FFFFFF) */}
        <section className="kh-help-hero">
          <div className="kh-container kh-help-hero-inner">
            <span className="kh-eyebrow-pill">
              <span className="kh-eyebrow-dot" aria-hidden="true" />
              {t("helpEyebrow")}
            </span>
            <h1>{t("helpHeroTitle")}</h1>
            <p className="kh-help-hero-sub">{t("helpHeroSub")}</p>

            {/* Quick Jump Anchor Pills */}
            <nav className="kh-help-anchors" aria-label={t("navHelp")}>
              <a href="#quickstart" className="kh-help-anchor">
                <Icon name="spark" size={14} />
                <span>{t("helpJumpQuickstart")}</span>
              </a>
              <a href="#features" className="kh-help-anchor">
                <Icon name="layers" size={14} />
                <span>{t("helpJumpFeatures")}</span>
              </a>
              <a href="#prompts" className="kh-help-anchor">
                <Icon name="chat" size={14} />
                <span>{t("helpJumpPrompts")}</span>
              </a>
              <a href="#faq" className="kh-help-anchor">
                <Icon name="help" size={14} />
                <span>{t("helpJumpFaq")}</span>
              </a>
            </nav>

            {/* Live Keyword Search Bar */}
            <div className="kh-help-search-wrap">
              <span className="kh-help-search-icon" aria-hidden="true">
                <Icon name="search" size={17} />
              </span>
              <input
                type="search"
                className="kh-help-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("helpSearchPlaceholder")}
                aria-label={t("helpSearchPlaceholder")}
                data-testid="help-search-input"
              />
              {query && (
                <button
                  type="button"
                  className="kh-help-search-clear"
                  onClick={() => setQuery("")}
                  aria-label={t("helpSearchClear")}
                >
                  <Icon name="close" size={14} />
                  <span>{t("helpSearchClear")}</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Section 1: 4-Step Homeowner Quickstart (#F5F6F8 band) */}
        <section id="quickstart" className="kh-band kh-band-muted kh-help-section" aria-labelledby="quickstart-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="quickstart-h">{t("helpQuickstartTitle")}</h2>
                <p>{t("helpQuickstartSub")}</p>
              </div>
            </div>

            <div className="kh-help-steps-grid">
              {HELP_STEPS.map((item) => (
                <article key={item.step} className="kh-help-step-card">
                  <div className="kh-help-step-top">
                    <span className="kh-help-step-num">{item.step}</span>
                    <span className="kh-cap-icon">
                      <Icon name={item.icon} size={18} />
                    </span>
                  </div>
                  <h3>{item.title[lang]}</h3>
                  <p>{item.desc[lang]}</p>
                  <div className="kh-help-where-pill">
                    <Icon name="arrow" size={12} />
                    <span>{item.pathHint[lang]}</span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Section 2: Filterable Feature Directory (#FFFFFF band) */}
        <section id="features" className="kh-band kh-band-white kh-help-section" aria-labelledby="features-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="features-h">{t("helpDirectoryTitle")}</h2>
                <p>{t("helpDirectorySub")}</p>
              </div>
              <span className="kh-help-result-count" data-testid="help-results-count">
                {t("helpResultsCount").replace("{n}", String(filteredFeatures.length))}
              </span>
            </div>

            {/* Category Filter Pills */}
            <div className="kh-help-cats" role="tablist" aria-label={t("helpDirectoryTitle")}>
              {HELP_CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`kh-help-cat-pill${active ? " active" : ""}`}
                    data-help-cat={cat.id}
                    onClick={() => setCategory(cat.id)}
                  >
                    <Icon name={cat.icon} size={14} />
                    <span>{cat.label[lang]}</span>
                  </button>
                );
              })}
            </div>

            {filteredFeatures.length === 0 ? (
              <div className="kh-help-empty" role="status" data-testid="help-empty-state">
                <span className="kh-cap-icon">
                  <Icon name="search" size={18} />
                </span>
                <h3>{t("helpEmptyTitle")}</h3>
                <p>{t("helpEmptySub")}</p>
                <button
                  type="button"
                  className="btn-pill primary small"
                  onClick={() => {
                    setCategory("all");
                    setQuery("");
                  }}
                >
                  {t("helpResetFilters")}
                </button>
              </div>
            ) : (
              <div className="kh-help-features-grid" data-testid="help-features-grid">
                {filteredFeatures.map((feat) => (
                  <article key={feat.id} className="kh-help-feat-card" data-feat-id={feat.id} data-feat-cat={feat.category}>
                    <div className="kh-help-feat-head">
                      <span className="kh-cap-icon">
                        <Icon name={feat.icon} size={18} />
                      </span>
                      <h3>{feat.title[lang]}</h3>
                    </div>
                    <div className="kh-help-where-pill">
                      <b>{t("helpWhereToFind")}:</b>
                      <span>{feat.where[lang]}</span>
                    </div>
                    <p className="kh-help-feat-desc">{feat.desc[lang]}</p>
                    <div className="kh-help-tags">
                      {feat.tags.map((tag, idx) => (
                        <span key={idx} className="kh-help-tag">
                          {tag[lang]}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Section 3: AI Copilot Prompt Cheat Sheet (#F5F6F8 band) */}
        <section id="prompts" className="kh-band kh-band-muted kh-help-section" aria-labelledby="prompts-h">
          <div className="kh-container">
            <div className="kh-section-head">
              <div>
                <h2 id="prompts-h">{t("helpPromptsTitle")}</h2>
                <p>{t("helpPromptsSub")}</p>
              </div>
            </div>

            <div className="kh-help-prompts-grid">
              {HELP_PROMPTS.map((item) => {
                const isCopied = copiedId === item.id;
                return (
                  <article key={item.id} className="kh-help-prompt-card" data-prompt-id={item.id}>
                    <div className="kh-help-prompt-top">
                      <span className="kh-help-prompt-badge">{item.badge[lang]}</span>
                      <button
                        type="button"
                        className={`kh-help-copy-btn${isCopied ? " copied" : ""}`}
                        onClick={() => void handleCopy(item.id, item.prompt[lang])}
                        data-testid={`copy-prompt-${item.id}`}
                      >
                        <Icon name={isCopied ? "check" : "copy"} size={14} />
                        <span>{isCopied ? t("helpCopiedPrompt") : t("helpCopyPrompt")}</span>
                      </button>
                    </div>
                    <h3>{item.title[lang]}</h3>
                    <blockquote className="kh-help-prompt-quote">“{item.prompt[lang]}”</blockquote>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Homeowner FAQ Accordion (#FFFFFF band) */}
        <section id="faq" className="kh-band kh-band-white kh-help-section" aria-labelledby="faq-h">
          <div className="kh-container kh-help-faq-wrap">
            <div className="kh-section-head">
              <div>
                <h2 id="faq-h">{t("helpFaqTitle")}</h2>
                <p>{t("helpFaqSub")}</p>
              </div>
            </div>

            <div className="kh-help-faq-list" data-testid="help-faq-list">
              {HELP_FAQS.map((item) => {
                const open = openFaqId === item.id;
                return (
                  <div key={item.id} className={`kh-help-faq-item${open ? " open" : ""}`} data-faq-id={item.id}>
                    <button
                      type="button"
                      className="kh-help-faq-q"
                      aria-expanded={open}
                      aria-controls={`faq-panel-${item.id}`}
                      onClick={() => setOpenFaqId(open ? null : item.id)}
                    >
                      <span>{item.question[lang]}</span>
                      <span className="kh-help-faq-chevron" aria-hidden="true">
                        <Icon name="chevron" size={16} />
                      </span>
                    </button>
                    <div id={`faq-panel-${item.id}`} className="kh-help-faq-a" hidden={!open}>
                      <p>{item.answer[lang]}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA Banner */}
        <section className="kh-band kh-band-muted kh-help-cta-band">
          <div className="kh-container">
            <div className="kh-help-cta-card">
              <div className="kh-help-cta-copy">
                <h2>{t("helpCtaTitle")}</h2>
                <p>{t("helpCtaSub")}</p>
              </div>
              <div className="kh-help-cta-actions">
                <a className="btn-pill ghost large kh-help-cta-ghost" href="/">
                  <Icon name="home" size={16} />
                  <span>{t("helpCtaShowroom")}</span>
                </a>
                <a className="btn-pill primary large" href="/homes/new">
                  <Icon name="plus" size={16} />
                  <span>{t("helpCtaCreate")}</span>
                </a>
              </div>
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
            <a href={OPEN_SOURCE_PAGE_PATH} data-testid="help-footer-open-source-link">
              {OSS_COPY[lang].creditsLinkLabel}
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="kh-footer-oss-inline"
              data-testid="help-footer-github-oss-link"
              title={OSS_COPY[lang].heroBadgeTitle}
            >
              <GitHubIcon size={14} />
              <span>{OSS_COPY[lang].compactLinkText}</span>
            </a>
            <span className="muted">{t("demoData")}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
