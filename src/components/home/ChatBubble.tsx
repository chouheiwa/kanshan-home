"use client";

// 对话气泡：工具调用标签 + 轻量 Markdown（段落、列表、粗体）+ 按房间对话的范围标签 + 术语白话。从 Studio.tsx 拆出。
import { TOOL_LABEL } from "./i18n";
import { gloss } from "./Gloss";
import type { Lang, ToolTrace } from "@/lib/home/types";

/** 这些工具的摘要（件数、金额等）直接显示在标签上 */
const SHOW_SUMMARY = ["place_item", "place_items", "clear_room", "replace_item", "get_budget", "zhihu_experience", "set_market", "set_move_in", "fit_budget", "pool_estimate", "find_similar", "zhihu_perspectives", "estate_insights", "review_reno_quote", "review_freight_quote", "set_household"];

export function Bubble({ role, content, tools, lang, working, rooms, onlyLabel }: { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; lang: Lang; working?: string; rooms?: string[]; onlyLabel?: string }) {
  return (
    <div className={`bubble-row ${role}`}>
      {role === "assistant" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={working ? "/kanshan/sway.gif" : "/kanshan/idle.gif"} width={34} height={34} alt="" />
      )}
      <div className={`bubble ${role}`}>
        {rooms && rooms.length > 0 && <span className="bubble-scope">{onlyLabel} · {rooms.join(lang === "en" ? ", " : "、")}</span>}
        {tools && tools.length > 0 && (
          <div className="tools">
            {tools.map((x, i) => (
              <span key={i} className={`tool ${x.ok ? "" : "fail"}`} title={x.summary}>
                {TOOL_LABEL[x.name]?.[lang] ?? x.name}
                {x.summary && SHOW_SUMMARY.includes(x.name) ? ` · ${x.summary}` : ""}
              </span>
            ))}
          </div>
        )}
        {content ? <Markdownish text={content} lang={role === "assistant" ? lang : undefined} /> : working ? <span className="muted">{working}</span> : null}
      </div>
    </div>
  );
}

/** 轻量渲染：段落、列表、粗体；传了 lang 就给术语加白话解释（每条回复每个术语只标一次） */
function Markdownish({ text, lang }: { text: string; lang?: Lang }) {
  const blocks = text.split(/\n{2,}/);
  const seen = new Set<string>();
  const plain = (s: string) => (lang ? gloss(s, lang, seen) : s);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{plain(p.slice(2, -2))}</b> : <span key={i}>{plain(p)}</span>));
  return (
    <div className="md">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l)))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""))}</li>
              ))}
            </ul>
          );
        return <p key={i}>{lines.map((l, j) => [j > 0 && <br key={`b${j}`} />, ...inline(l.replace(/^#+\s*/, ""))])}</p>;
      })}
    </div>
  );
}
