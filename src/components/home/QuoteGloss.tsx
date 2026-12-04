"use client";

// 知乎原话下的一行译文：仅已登录英文 / 日文用户懒加载；未登录跳过 LLM 请求。标注「译文」，核对仍以中文原文为准。
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { T } from "./i18n";
import type { Lang } from "@/lib/home/types";

export function QuoteGloss({ text, lang }: { text: string; lang: Lang }) {
  const { user } = useAuth();
  const [gloss, setGloss] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!user) return;
    if (lang !== "en" && lang !== "ja") return;
    let live = true;
    setLoading(true);
    fetch("/api/gloss", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live && j?.gloss) setGloss(j.gloss); })
      .catch(() => {})
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [user, text, lang]);
  if (!user || (lang !== "en" && lang !== "ja")) return null;
  if (!gloss && !loading) return null;
  return (
    <span className="zh-gloss">
      <span className="gloss-tag">{T.glossLabel[lang]}</span>
      {loading ? T.glossLoading[lang] : gloss}
    </span>
  );
}