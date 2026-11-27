"use client";

// 对话气泡：工具调用标签 + 轻量 Markdown（段落、标题、列表、表格、粗体、行内代码）+ 按房间对话的范围标签 + 术语白话。从 Studio.tsx 拆出。
import { Fragment, useEffect, useState } from "react";
import { AI_DIVISION_POLICY } from "@/lib/home/anchors";
import { parseInlineTokens, parseMarkdownBlocks } from "@/lib/home/markdown";
import { isDomesticMarket } from "@/lib/home/markets";
import {
  decodeNumericGuardTrace,
  NUMERIC_GUARD_TRACE_NAME,
  type NumericGuardSummary,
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

function formatNumericGuardBadge(guard: NumericGuardSummary, lang: Lang): string {
  if (guard.correctedCount > 0) {
    if (lang === "en") return `Engine Values Corrected (${guard.correctedCount})`;
    if (lang === "ja") return `エンジン数値補正済 (${guard.correctedCount} 件)`;
    if (lang === "zh-Hant") return `引擎數值已糾偏 (${guard.correctedCount} 處)`;
    return `引擎数值已纠偏 (${guard.correctedCount} 处)`;
  }
  if (lang === "en") return `Numeric Consistency ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  if (lang === "ja") return `数値整合性検証 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  if (lang === "zh-Hant") return `金額一致性校驗 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
  return `金额一致性校验 ✓ (${guard.matchedCount}/${guard.checkedCount})`;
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
        {content ? <Markdownish text={content} lang={role === "assistant" && !domestic ? lang : undefined} /> : working ? <Working text={working} tools={visibleTools} since={since} lang={lang} domestic={domestic} /> : null}
        {(verifiedTools || activeGuard) && (
          <details className="ai-trust-audit" data-testid="ai-trust-audit">
            <summary className="ai-trust-summary">
              <span className="ai-trust-badge">✓ {AI_DIVISION_POLICY.badge[lang]}</span>
              {activeGuard ? (
                <span
                  className="ai-trust-zero"
                  data-testid="numeric-guard-badge"
                  data-corrected={activeGuard.correctedCount}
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
                      ? ` · ${activeGuard.mismatches.map((m) => `${m.label}: ${m.found} → ${m.expected}`).join("；")}`
                      : ""}
                  </span>
                </div>
              )}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

/** 轻量 Markdown 渲染：段落、标题、无序/有序列表、GFM 表格、粗体、行内代码；传了 lang 就给术语加白话解释（每条回复每个术语只标一次） */
function Markdownish({ text, lang }: { text: string; lang?: Lang }) {
  const blocks = parseMarkdownBlocks(text);
  const seen = new Set<string>();
  const plain = (s: string) => (lang ? gloss(s, lang, seen) : s);
  const inline = (s: string) =>
    parseInlineTokens(s).map((tok, i) => {
      if (tok.type === "bold") return <b key={i}>{plain(tok.text)}</b>;
      if (tok.type === "italic") return <em key={i}>{plain(tok.text)}</em>;
      if (tok.type === "code") return <code key={i}>{tok.text}</code>;
      return <Fragment key={i}>{plain(tok.text)}</Fragment>;
    });

  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          return (
            <div key={i} className={`md-h md-h-${Math.min(4, b.level)}`}>
              {inline(b.text)}
            </div>
          );
        }
        if (b.type === "blockquote") {
          return (
            <blockquote key={i} className="md-quote">
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inline(l)}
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
                <li key={j}>{inline(item)}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "ol") {
          return (
            <ol key={i}>
              {b.items.map((item, j) => (
                <li key={j}>{inline(item)}</li>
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
                        {inline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} style={b.aligns[ci] !== "left" ? { textAlign: b.aligns[ci] } : undefined}>
                          {inline(cell)}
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
                {inline(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
