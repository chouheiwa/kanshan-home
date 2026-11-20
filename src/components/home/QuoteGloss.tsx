"use client";

// 知乎原话下的一行译文：仅英文 / 日文界面懒加载；标注「译文」，核对仍以中文原文为准。
import { useEffect, useState } from "react";
import { T } from "./i18n";
import type { Lang } from "@/lib/home/types";

export function QuoteGloss({ text, lang }: { text: string; lang: Lang }) {
  const [gloss, setGloss] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (lang !== "en" && lang !== "ja") return;
    let live = true;
    setLoading(true);
    fetch("/api/gloss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live && j?.gloss) setGloss(j.gloss); })
      .catch(() => {})
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [text, lang]);
  if (lang !== "en" && lang !== "ja") return null;
  if (!gloss && !loading) return null;
  return (
    <span className="zh-gloss">
      <span className="gloss-tag">{T.glossLabel[lang]}</span>
      {loading ? T.glossLoading[lang] : gloss}
    </span>
  );
}