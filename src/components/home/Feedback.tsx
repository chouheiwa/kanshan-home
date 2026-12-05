"use client";

// 家人反馈：分享页（带 token）可以对每件家具 👍/👎、留一句话；业主侧（无 token）只读展示。
// 投票按浏览器 localStorage 去重（每台设备一票），服务端只计数。
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { T } from "./i18n";
import type { ItemFeedback, Lang } from "@/lib/home/types";

const EMPTY: ItemFeedback = { up: 0, down: 0, comments: [] };

export function FeedbackWidget({ token, itemId, initial, lang, compact = false }: { token?: string; itemId: string; initial?: ItemFeedback; lang: Lang; compact?: boolean }) {
  const { requireAuth, handleAuthRequired } = useAuth();
  const t = (k: keyof typeof T) => T[k][lang];
  const [fb, setFb] = useState<ItemFeedback>(initial ?? EMPTY);
  const [voted, setVoted] = useState<"up" | "down" | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);
  const voteKey = token ? `kanshan-vote:${token}:${itemId}` : "";

  useEffect(() => {
    if (!voteKey) return;
    try {
      setVoted(localStorage.getItem(voteKey) as "up" | "down" | null);
    } catch {}
  }, [voteKey]);

  async function post(body: Record<string, unknown>) {
    if (!token || busy) return false;
    setBusy(true);
    try {
      const r = await fetch(`/api/share/${token}/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (
        handleAuthRequired(r, j, {
          actionLabel:
            lang === "en"
              ? "Submit feedback"
              : lang === "ja"
                ? "フィードバックを送信"
                : lang === "zh-Hant"
                  ? "提交分享頁回饋"
                  : "提交分享页反馈",
          onAuthed: () => {
            void post(body);
          },
        })
      ) {
        return false;
      }
      if (r.ok) {
        setFb(j.feedback);
        setThanks(true);
        setTimeout(() => setThanks(false), 1500);
        return true;
      }
    } catch {} finally {
      setBusy(false);
    }
    return false;
  }

  async function vote(v: "up" | "down") {
    if (voted) return;
    await requireAuth({
      actionLabel:
        lang === "en"
          ? v === "up" ? "Like item" : "Downvote item"
          : lang === "ja"
            ? v === "up" ? "おすすめに投票" : "見送りとして投票"
            : lang === "zh-Hant"
              ? v === "up" ? "點讚傢俬推薦" : "標記暫不考慮"
              : v === "up" ? "点赞家具推荐" : "标记暂不考虑",
      reason:
        lang === "en"
          ? "Please sign in with Zhihu to vote or comment on this shared plan."
          : lang === "ja"
            ? "共有プランに投票・コメントするには知乎アカウントでログインしてください。"
            : lang === "zh-Hant"
              ? "請先登入後再對分享方案發表投票或留言。"
              : "请先登录后再对分享方案发表投票或留言。",
      onAuthed: async () => {
        if (await post({ vote: v })) {
          setVoted(v);
          try {
            localStorage.setItem(voteKey, v);
          } catch {}
        }
      },
    });
  }

  const total = fb.up + fb.down;
  const hasComments = fb.comments.length > 0;
  if (compact && !token && total === 0 && !hasComments) return null;

  return (
    <div className={`fb-widget${compact ? " compact" : ""}`}>
      <span className="fb-votes">
        {token ? (
          <>
            <button type="button" className={`fb-btn${voted === "up" ? " picked" : ""}`} disabled={!!voted || busy} onClick={() => void vote("up")} aria-pressed={voted === "up"}>👍 {fb.up}</button>
            <button type="button" className={`fb-btn${voted === "down" ? " picked" : ""}`} disabled={!!voted || busy} onClick={() => void vote("down")} aria-pressed={voted === "down"}>👎 {fb.down}</button>
          </>
        ) : (
          <span className="fb-count">👍 {fb.up} · 👎 {fb.down}</span>
        )}
        {(Boolean(token) || total > 0 || hasComments) && (
          <button type="button" className="fb-link" data-testid="feedback-comment-toggle" onClick={() => setOpen(!open)}>
            {t("commentsLabel")}{hasComments ? ` (${fb.comments.length})` : ""}
          </button>
        )}
        {thanks && <span className="fb-thanks">{t("feedbackThanks")}</span>}
      </span>
      {open && (
        <div className="fb-comments">
          {fb.comments.map((c, i) => (
            <p key={i} className="fb-comment">{c.text}</p>
          ))}
          {token && (
            <form onSubmit={(e) => {
              e.preventDefault();
              const trimmed = text.trim();
              if (!trimmed) return;
              void requireAuth({
                actionLabel: t("sendComment"),
                reason:
                  lang === "en"
                    ? "Please sign in with Zhihu to leave a comment on this shared plan."
                    : lang === "ja"
                      ? "共有プランにコメントするには知乎アカウントでログインしてください。"
                      : lang === "zh-Hant"
                        ? "請先登入後再對分享方案留言。"
                        : "请先登录后再对分享方案留言。",
                draftText: trimmed,
                onAuthed: async () => {
                  if (await post({ comment: trimmed })) setText("");
                },
              });
            }}>
              <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder={t("commentPh")} aria-label={t("commentPh")} disabled={busy} />
              <button className="btn-pill ghost small" disabled={busy || !text.trim()}>{t("sendComment")}</button>
            </form>
          )}
          {token && <p className="muted tiny">{t("voteHint")}</p>}
        </div>
      )}
    </div>
  );
}