"use client";

// 术语白话：给第一次出现的术语加虚线，悬停、聚焦或点一下显示一句大白话解释。
// 解释框用 fixed 定位并夹在视口内，不会被卡片的边界或滚动区裁掉。
import { useId, useRef, useState, type ReactNode } from "react";
import { GLOSSARY, findTerm, splitTerms } from "@/lib/home/glossary";
import type { Lang } from "@/lib/home/types";

const TIP_W = 280;

export function Term({ id, text, lang }: { id: string; text: string; lang: Lang }) {
  const tip = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const term = findTerm(id);
  if (!term) return <>{text}</>;
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(TIP_W, innerWidth - 16);
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    // 下方放不下就放到上方
    setPos(r.bottom + 160 > innerHeight ? { left, bottom: innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
  };
  return (
    <span ref={ref} className="term" tabIndex={0} aria-describedby={tip} onMouseEnter={show} onFocus={show} onMouseLeave={() => setPos(null)} onBlur={() => setPos(null)}
      onClick={(e) => {
        // 在可点的 summary / 按钮里，点术语只看解释，不触发外层
        e.preventDefault();
        e.stopPropagation();
        if (pos) setPos(null);
        else show();
      }}>
      {text}
      <span role="tooltip" id={tip} className="term-tip" hidden={!pos} style={pos ? { ...pos, width: Math.min(TIP_W, typeof innerWidth === "number" ? innerWidth - 16 : TIP_W) } : undefined}>
        <b>{term.label[lang]}</b>
        {term.plain[lang]}
      </span>
    </span>
  );
}

/**
 * 把文字里的术语换成 <Term>。seen 在同一块内容里共享（每个术语只标第一次），
 * 由调用方在每次渲染时新建，渲染结果是确定的。
 */
export function gloss(text: string, lang: Lang, seen: Set<string> = new Set()): ReactNode[] {
  return splitTerms(text, seen).map((piece, i) => (typeof piece === "string" ? piece : <Term key={i} id={piece.term} text={piece.text} lang={lang} />));
}

export function Glossed({ text, lang }: { text: string; lang: Lang }) {
  return <>{gloss(text, lang)}</>;
}

/** 全部术语的白话表 */
export function GlossaryCard({ lang, title, hint }: { lang: Lang; title: string; hint: string }) {
  return (
    <details className="soft-card glossary">
      <summary><h3 className="serif">{title}</h3></summary>
      <p className="muted tiny">{hint}</p>
      <dl>
        {GLOSSARY.map((t) => (
          <div key={t.id}>
            <dt>{t.label[lang]}</dt>
            <dd>{t.plain[lang]}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
