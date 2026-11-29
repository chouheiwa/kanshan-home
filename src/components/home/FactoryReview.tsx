"use client";

// 工厂评价：显示聚合口碑（★ 平均分 · n 条评价 · 标签），采用过报价后可提交匿名评价。
import { useEffect, useState } from "react";
import { T } from "./i18n";
import { REVIEW_TAGS, type ReviewTag } from "@/lib/home/reviewTags";
import type { FactoryStats } from "@/lib/home/factoryReviews";
import type { Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";

const TAG_KEY: Record<ReviewTag, keyof typeof T> = {
  onTime: "tagOnTime", goodPack: "tagGoodPack", asDescribed: "tagAsDescribed", responsive: "tagResponsive", fairPrice: "tagFairPrice",
};

export function FactoryReview({ designId, factory, lang, canReview }: { designId: string; factory: string; lang: Lang; canReview: boolean }) {
  const t = (k: keyof typeof T) => T[k][lang];
  const { handleAuthRequired } = useAuth();
  const [stats, setStats] = useState<FactoryStats | null>(null);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    fetch(`/api/factory-reviews?factory=${encodeURIComponent(factory)}`).then((r) => r.json()).then((j) => live && setStats(j.count > 0 ? j : null)).catch(() => {});
    return () => { live = false; };
  }, [factory, done]);

  async function submit() {
    if (!rating || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/designs/${designId}/factory-review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ factory, rating, tags, comment }) });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel: t("submitReview"),
          onAuthed: () => {
            void submit();
          },
        })
      ) {
        return;
      }
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setDone(true);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="factory-review">
      {stats ? (
        <span className="small">★ {stats.avg} · {stats.count} {t("reviewsN")}{stats.tags.slice(0, 3).map((x) => ` · ${t(TAG_KEY[x.tag])}×${x.n}`).join("")}</span>
      ) : (
        <span className="muted tiny">{t("noReviews")}</span>
      )}
      {canReview && !done && (
        <button type="button" className="btn-pill ghost small" onClick={() => setOpen(!open)}>{t("reviewFactory")}</button>
      )}
      {done && <span className="chip ok">{t("reviewed")}</span>}
      {open && !done && (
        <div className="review-form">
          <div className="qs-row" role="radiogroup" aria-label={t("ratingLabel")}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" className={`qs-opt${rating >= n ? " picked" : ""}`} aria-pressed={rating === n} onClick={() => setRating(n)}>{"★".repeat(n)}</button>
            ))}
          </div>
          <div className="qs-row">
            {REVIEW_TAGS.map((tag) => (
              <button key={tag} type="button" className={`qs-opt${tags.includes(tag) ? " picked" : ""}`} aria-pressed={tags.includes(tag)}
                onClick={() => setTags(tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag])}>
                {t(TAG_KEY[tag])}
              </button>
            ))}
          </div>
          <input value={comment} maxLength={200} onChange={(e) => setComment(e.target.value)} placeholder={t("commentPh")} aria-label={t("commentPh")} />
          <p className="muted tiny">{t("reviewHint")}</p>
          <button type="button" className="btn-pill primary small" disabled={!rating || busy} onClick={() => void submit()}>{t("submitReview")}</button>
          {error && <p className="error small" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}