"use client";

// 对话气泡：工具调用标签 + 轻量 Markdown（段落、标题、列表、表格、粗体、行内代码）+ 按房间对话的范围标签 + 术语白话。从 Studio.tsx 拆出。
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { AI_DIVISION_POLICY } from "@/lib/home/anchors";
import { parseInlineTokens, parseMarkdownBlocks } from "@/lib/home/markdown";
import { isDomesticMarket } from "@/lib/home/markets";
import {
  decodeNumericGuardTrace,
  NUMERIC_GUARD_TRACE_NAME,
  type NumericGuardSummary,
  type VerifiedNumericItem,
} from "@/lib/numericGuard";
import { TOOL_LABEL } from "./i18n";
import { gloss } from "./Gloss";
import { Kanshan } from "./Kanshan";
import type { Lang, ToolTrace } from "@/lib/home/types";

/** 这些工具的摘要（件数、金额等）直接显示在标签上 */
const SHOW_SUMMARY = [
  "place_item",
  "place_items",
  "clear_room",
  "replace_item",
  "get_budget",
  "zhihu_experience",
  "set_market",
  "set_move_in",
  "fit_budget",
  "pool_estimate",
  "find_similar",
  "zhihu_perspectives",
  "estate_insights",
  "review_reno_quote",
  "review_freight_quote",
  "set_household",
  "auto_electrical",
  "auto_plumbing",
  // Stage 2–8 tools
  "set_room_tiling",
  "set_wall_tiling",
  "auto_tiling",
  "estimate_materials",
  "auto_heating",
  "audit_contract",
  "add_cabinet",
  "auto_cabinets",
  "get_cabinet_bom",
  "check_spatial_clearance",
  "set_room_ceiling",
  "set_feature_wall",
  "auto_ceiling_wall",
  "set_lighting_mood",
  "simulate_lighting",
  "sun_study",
  "apply_style_theme",
  "compare_style_themes",
  "optimize_budget_sandbox",
  "configure_opening",
  "auto_openings",
  "audit_balcony_enclosure",
  "add_level_staircase",
];

const DOING: Record<Lang, (s: string) => string> = {
  en: (s) => `Kanshan is on it: ${s}…`,
  "zh-Hans": (s) => `看山师傅正在：${s}…`,
  "zh-Hant": (s) => `看山師傅做緊：${s}…`,
  ja: (s) => `看山が作業中：${s}…`,
};
const SECONDS: Record<Lang, (n: number) => string> = { en: (n) => `${n}s`, "zh-Hans": (n) => `${n} 秒`, "zh-Hant": (n) => `${n} 秒`, ja: (n) => `${n} 秒` };

const TOOL_LABEL_CN: Record<string, Record<Lang, string>> = {
  get_budget: { en: "Domestic factory-direct cost", "zh-Hans": "核算国内直采总价", "zh-Hant": "核算國內直採總價", ja: "国内直買総額の算出" },
  pool_estimate: { en: "Compound group-buy", "zh-Hans": "小区团购拼单", "zh-Hant": "小區團購拼單", ja: "同マンション共同購入" },
};

function toolLabelFor(name: string, lang: Lang, domestic: boolean): string {
  if (domestic && TOOL_LABEL_CN[name]) return TOOL_LABEL_CN[name][lang];
  return TOOL_LABEL[name]?.[lang] ?? name;
}

/** 等回复时：看山师傅正在做的那一步 + 已用时间（单轮可能要一两分钟，让人知道没卡住） */
function Working({ text, tools, since, lang, domestic = false }: { text: string; tools?: ToolTrace[]; since?: number; lang: Lang; domestic?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  const last = tools?.[tools.length - 1];
  const step = last ? toolLabelFor(last.name, lang, domestic) : undefined;
  const secs = since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
  return (
    <span className="muted working-note">
      {step ? DOING[lang](step) : text}
      {since && secs >= 3 ? <small> · {SECONDS[lang](secs)}</small> : null}
    </span>
  );
}

const VERIFIED_TOOLTIP: Record<Lang, string> = {
  en: "Verified by deterministic engine",
  "zh-Hans": "确定性引擎核定",
  "zh-Hant": "確定性引擎核定",
  ja: "決定論エンジン検証済み",
};

const DIFF_LABELS: Record<Lang, { original: string; verified: string }> = {
  en: { original: "Original", verified: "Engine Verified" },
  "zh-Hans": { original: "原输出", verified: "引擎核定值" },
  "zh-Hant": { original: "原輸出", verified: "引擎核定值" },
  ja: { original: "元出力", verified: "エンジン確定値" },
};

function formatNumericGuardBadge(guard: NumericGuardSummary, lang: Lang): string {
  if (guard.correctedCount > 0) {
    if (lang === "en") return `Auto-corrected ${guard.correctedCount} by deterministic engine`;
    if (lang === "ja") return `決定論エンジンが ${guard.correctedCount} 箇所を自動補正`;
    if (lang === "zh-Hant") return `已由確定性引擎自動糾偏 ${guard.correctedCount} 處`;
    return `已由确定性引擎自动纠偏 ${guard.correctedCount} 处`;
  }
  if (lang === "en") return `Numeric Consistency ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  if (lang === "ja") return `数値整合性検証 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  if (lang === "zh-Hant") return `金額一致性校驗 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  return `金额一致性校验 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
}

const FALLBACK_MONEY_PCT_RE =
  /((?:S\$|SG\$|US\$|HK\$|A\$|SGD|CNY|RMB|USD|MYR|AUD|JPY|HKD|AED|¥|￥)\s*\d[\d,]*(?:\.\d+)?(?:\s*万)?|\d[\d,]*(?:\.\d+)?\s*(?:万元|元|新币|%)(?![A-Za-z]))/g;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightVerifiedSegment(
  text: string,
  guard: NumericGuardSummary | null,
  lang: Lang,
  keyPrefix: string,
): ReactNode {
  if (!guard || guard.checkedCount <= 0 || !text) return text;
  const items: VerifiedNumericItem[] = guard.verifiedItems ?? [];
  let re: RegExp;
  const labelByToken = new Map<string, string>();

  if (items.length > 0) {
    const tokens = [...new Set(items.map((x) => x.text).filter((t) => t.length >= 2))].sort(
      (a, b) => b.length - a.length,
    );
    if (!tokens.length) return text;
    for (const it of items) {
      if (!labelByToken.has(it.text)) labelByToken.set(it.text, it.label);
    }
    re = new RegExp(`(${tokens.map(escapeRegex).join("|")})`, "g");
  } else if (guard.matchedCount > 0 || guard.correctedCount > 0) {
    re = FALLBACK_MONEY_PCT_RE;
  } else {
    return text;
  }

  const parts = text.split(re);
  if (parts.length <= 1) return text;

  const baseTip = VERIFIED_TOOLTIP[lang];
  return parts.map((part, idx) => {
    if (idx % 2 === 1 && part) {
      const metricLabel = labelByToken.get(part);
      const tip = metricLabel ? `${metricLabel} · ${baseTip}` : baseTip;
      return (
        <span
          key={`${keyPrefix}-${idx}`}
          className="ng-verified-num"
          data-testid="numeric-guard-inline-verified"
          title={tip}
          style={{
            textDecorationLine: "underline",
            textDecorationStyle: "dotted",
            textDecorationColor: "#059669",
            textDecorationThickness: "2px",
            textUnderlineOffset: "3px",
            background: "rgba(16, 185, 129, 0.08)",
            borderRadius: "3px",
            padding: "0 2px",
            cursor: "help",
          }}
        >
          {part}
        </span>
      );
    }
    return <Fragment key={`${keyPrefix}-${idx}`}>{part}</Fragment>;
  });
}

export function Bubble({
  role,
  content,
  tools,
  numericGuard,
  lang,
  market,
  working,
  streaming,
  since,
  rooms,
  onlyLabel,
}: {
  role: "user" | "assistant";
  content: string;
  tools?: ToolTrace[];
  numericGuard?: NumericGuardSummary;
  lang: Lang;
  market?: string;
  working?: string;
  streaming?: boolean;
  since?: number;
  rooms?: string[];
  onlyLabel?: string;
}) {
  const [showGuardDiff, setShowGuardDiff] = useState(false);
  const domestic = isDomesticMarket(market);
  const guardTrace = tools?.find((x) => x.name === NUMERIC_GUARD_TRACE_NAME);
  const resolvedGuard: NumericGuardSummary | null =
    numericGuard ?? (guardTrace ? decodeNumericGuardTrace(guardTrace.summary) : null);
  const visibleTools = tools?.filter((x) => x.name !== NUMERIC_GUARD_TRACE_NAME);
  const verifiedTools = role === "assistant" && !working && !streaming && visibleTools && visibleTools.length > 0 ? visibleTools : null;
  const distinctToolLabels = verifiedTools
    ? [...new Set(verifiedTools.map((x) => toolLabelFor(x.name, lang, domestic)))]
    : [];
  const activeGuard = resolvedGuard && resolvedGuard.checkedCount > 0 ? resolvedGuard : null;
  const hasCorrections = Boolean(activeGuard && activeGuard.correctedCount > 0);
  const diffLbl = DIFF_LABELS[lang];

  return (
    <div className={`bubble-row ${role}`}>
      {role === "assistant" && <Kanshan mood={working ? "working" : "idle"} size={34} className="avatar" />}
      <div className={`bubble ${role}`}>
        {rooms && rooms.length > 0 && <span className="bubble-scope">{onlyLabel} · {rooms.join(lang === "en" ? ", " : "、")}</span>}
        {visibleTools && visibleTools.length > 0 && (
          <div className="tools">
            {visibleTools.map((x, i) => (
              <span key={i} className={`tool ${x.ok ? "" : "fail"}`} title={x.summary}>
                {toolLabelFor(x.name, lang, domestic)}
                {x.summary && SHOW_SUMMARY.includes(x.name) ? ` · ${x.summary}` : ""}
              </span>
            ))}
          </div>
        )}
        {content ? (
          <Markdownish
            text={content}
            lang={role === "assistant" && !domestic ? lang : undefined}
            guard={role === "assistant" && !working && !streaming ? activeGuard : null}
            guardLang={lang}
          />
        ) : working ? (
          <Working text={working} tools={visibleTools} since={since} lang={lang} domestic={domestic} />
        ) : null}
        {(verifiedTools || activeGuard) && (
          <div className="ai-trust-wrap">
            {hasCorrections && activeGuard && (
              <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "6px" }}>
                <button
                  type="button"
                  data-testid="numeric-guard-diff-toggle"
                  aria-expanded={showGuardDiff}
                  onClick={() => setShowGuardDiff((v) => !v)}
                  style={{
                    alignSelf: "flex-start",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    border: "1px solid rgba(5, 150, 105, 0.35)",
                    background: "rgba(16, 185, 129, 0.1)",
                    color: "#047857",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <span>🛡 {formatNumericGuardBadge(activeGuard, lang)}</span>
                  <span style={{ opacity: 0.8 }}>{showGuardDiff ? "▴" : "▾"}</span>
                </button>
                {showGuardDiff && activeGuard.mismatches && activeGuard.mismatches.length > 0 && (
                  <div
                    data-testid="numeric-guard-diff-panel"
                    style={{
                      border: "1px solid rgba(5, 150, 105, 0.28)",
                      background: "#f0fdf4",
                      borderRadius: "8px",
                      padding: "8px 10px",
                      fontSize: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "5px",
                    }}
                  >
                    {activeGuard.mismatches.map((mm, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: "6px",
                          lineHeight: 1.45,
                        }}
                      >
                        <strong style={{ color: "#111827" }}>{mm.label}</strong>
                        <span style={{ color: "#6b7280" }}>{diffLbl.original}</span>
                        <span
                          style={{
                            color: "#b91c1c",
                            background: "rgba(239, 68, 68, 0.1)",
                            padding: "1px 5px",
                            borderRadius: "4px",
                            textDecoration: "line-through",
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                          }}
                        >
                          {mm.found}
                        </span>
                        <span style={{ color: "#059669", fontWeight: 700 }}>→</span>
                        <span style={{ color: "#6b7280" }}>{diffLbl.verified}</span>
                        <span
                          style={{
                            color: "#047857",
                            background: "rgba(16, 185, 129, 0.16)",
                            padding: "1px 6px",
                            borderRadius: "4px",
                            fontWeight: 700,
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                          }}
                        >
                          {mm.expected}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <details className="ai-trust-audit" data-testid="ai-trust-audit">
              <summary className="ai-trust-summary">
                <span className="ai-trust-badge">✓ {AI_DIVISION_POLICY.badge[lang]}</span>
                {activeGuard ? (
                  <span
                    className="ai-trust-zero"
                    data-testid="numeric-guard-badge"
                    data-corrected={activeGuard.correctedCount}
                    style={
                      activeGuard.correctedCount > 0
                        ? { color: "#047857", fontWeight: 600 }
                        : undefined
                    }
                  >
                    {formatNumericGuardBadge(activeGuard, lang)}
                  </span>
                ) : (
                  <span className="ai-trust-zero">{AI_DIVISION_POLICY.zeroHallucination[lang]}</span>
                )}
              </summary>
              <div className="ai-trust-body">
                {verifiedTools && (
                  <div className="ai-trust-row">
                    <span className="ai-trust-tag ai">{AI_DIVISION_POLICY.aiRoleLabel[lang]}</span>
                    <span>
                      {AI_DIVISION_POLICY.aiRoleDesc[lang]}{" "}
                      <b>{distinctToolLabels.join(lang === "en" ? ", " : "、")}</b>
                    </span>
                  </div>
                )}
                <div className="ai-trust-row">
                  <span className="ai-trust-tag engine">{AI_DIVISION_POLICY.engineRoleLabel[lang]}</span>
                  <span>{AI_DIVISION_POLICY.engineRoleDesc[lang]}</span>
                </div>
                {activeGuard && (
                  <div className="ai-trust-row" data-testid="numeric-guard-detail">
                    <span className="ai-trust-tag engine">
                      {lang === "en" ? "Guard" : lang === "ja" ? "数値検証" : "数值护栏"}
                    </span>
                    <span>
                      {formatNumericGuardBadge(activeGuard, lang)}
                      {activeGuard.mismatches?.length
                        ? ` · ${activeGuard.mismatches
                            .map((m) => `${m.label}（${diffLbl.original} ${m.found} → ${diffLbl.verified} ${m.expected}）`)
                            .join("；")}`
                        : ""}
                    </span>
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}

/** 轻量 Markdown 渲染：段落、标题、无序/有序列表、GFM 表格、粗体、行内代码；传了 lang 就给术语加白话解释（每条回复每个术语只标一次） */
function Markdownish({
  text,
  lang,
  guard,
  guardLang = "zh-Hans",
}: {
  text: string;
  lang?: Lang;
  guard?: NumericGuardSummary | null;
  guardLang?: Lang;
}) {
  const blocks = parseMarkdownBlocks(text);
  const seen = new Set<string>();
  const plain = (s: string, keyPrefix: string): ReactNode => {
    const glossed = lang ? gloss(s, lang, seen) : s;
    if (!guard || guard.checkedCount <= 0) return glossed;
    if (typeof glossed === "string") {
      return highlightVerifiedSegment(glossed, guard, guardLang, keyPrefix);
    }
    if (Array.isArray(glossed)) {
      return glossed.map((node, idx) =>
        typeof node === "string" ? (
          <Fragment key={`${keyPrefix}-g-${idx}`}>
            {highlightVerifiedSegment(node, guard, guardLang, `${keyPrefix}-g-${idx}`)}
          </Fragment>
        ) : (
          <Fragment key={`${keyPrefix}-g-${idx}`}>{node}</Fragment>
        ),
      );
    }
    return glossed;
  };
  const inline = (s: string, prefix: string) =>
    parseInlineTokens(s).map((tok, i) => {
      if (tok.type === "bold") return <b key={i}>{plain(tok.text, `${prefix}-b${i}`)}</b>;
      if (tok.type === "italic") return <em key={i}>{plain(tok.text, `${prefix}-i${i}`)}</em>;
      if (tok.type === "code") return <code key={i}>{tok.text}</code>;
      return <Fragment key={i}>{plain(tok.text, `${prefix}-t${i}`)}</Fragment>;
    });

  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          return (
            <div key={i} className={`md-h md-h-${Math.min(4, b.level)}`}>
              {inline(b.text, `h${i}`)}
            </div>
          );
        }
        if (b.type === "blockquote") {
          return (
            <blockquote key={i} className="md-quote">
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inline(l, `q${i}-${j}`)}
                </Fragment>
              ))}
            </blockquote>
          );
        }
        if (b.type === "hr") {
          return <hr key={i} className="md-hr" />;
        }
        if (b.type === "ul") {
          return (
            <ul key={i}>
              {b.items.map((item, j) => (
                <li key={j}>{inline(item, `ul${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "ol") {
          return (
            <ol key={i}>
              {b.items.map((item, j) => (
                <li key={j}>{inline(item, `ol${i}-${j}`)}</li>
              ))}
            </ol>
          );
        }
        if (b.type === "table") {
          return (
            <div key={i} className="md-table-wrap">
              <table className="md-table">
                <thead>
                  <tr>
                    {b.headers.map((h, ci) => (
                      <th key={ci} style={b.aligns[ci] !== "left" ? { textAlign: b.aligns[ci] } : undefined}>
                        {inline(h, `th${i}-${ci}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} style={b.aligns[ci] !== "left" ? { textAlign: b.aligns[ci] } : undefined}>
                          {inline(cell, `td${i}-${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l, `p${i}-${j}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
