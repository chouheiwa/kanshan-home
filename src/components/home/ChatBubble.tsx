"use client";

// 对话气泡：工具调用标签 + 轻量 Markdown（段落、列表、粗体）。从 Studio.tsx 拆出。
import { TOOL_LABEL } from "./i18n";
import type { Lang, ToolTrace } from "@/lib/home/types";

/** 这些工具的摘要（件数、金额等）直接显示在标签上 */
const SHOW_SUMMARY = ["place_item", "replace_item", "get_budget", "zhihu_experience", "set_market", "set_move_in", "fit_budget", "pool_estimate", "find_similar", "zhihu_perspectives", "estate_insights", "review_reno_quote"];

export function Bubble({ role, content, tools, lang, working }: { role: "user" | "assistant"; content: string; tools?: ToolTrace[]; lang: Lang; working?: string }) {
  return (
    <div className={`bubble-row ${role}`}>
      {role === "assistant" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={working ? "/kanshan/sway.gif" : "/kanshan/idle.gif"} width={34} height={34} alt="" />
      )}
      <div className={`bubble ${role}`}>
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
        {content ? <Markdownish text={content} /> : working ? <span className="muted">{working}</span> : null}
      </div>
    </div>
  );
}

/** 轻量渲染：段落、列表、粗体 */
function Markdownish({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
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
