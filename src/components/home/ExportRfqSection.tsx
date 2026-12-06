"use client";

// /d/[id] 导出页的显式发单交互组件：
// - 渲染导出页时仅展示中文询价单预览，绝不隐式写库污染 /factory 收件箱；
// - 点击「正式发送询价单给佛山工厂 / 生成回价链接」时要求 C 端已登录（支持后续接入 AuthModal 原位续跑），
//   调用 POST /api/designs/[id]/rfq/issue 才签发 rfq_tokens 并推送至工厂工作台。
import { useState } from "react";
import { MATERIAL_FACTORY_NAME } from "@/lib/home/factoryCatalog";
import type { Lang } from "@/lib/home/types";
import { useAuth } from "@/components/auth/AuthProvider";
import { CopyButton } from "./ExportActions";

export type ExportRfqItem = {
  no: string;
  factory: string;
  city: string;
  text: string;
  replyPath: string | null;
};

const L = {
  issueBtn: {
    en: "Send RFQ to Foshan Factory / Generate Reply Link",
    "zh-Hans": "正式发送询价单给佛山工厂 / 生成回价链接",
    "zh-Hant": "正式發送詢價單給佛山工廠 / 生成回價連結",
    ja: "仏山工場へ見積依頼を送信・返信リンク発行",
  },
  issuing: {
    en: "Sending to factory…",
    "zh-Hans": "正在发单…",
    "zh-Hant": "正在發單…",
    ja: "送信中…",
  },
  issuedBadge: {
    en: "Sent to Foshan Factory Inbox",
    "zh-Hans": "已正式发单至佛山工厂",
    "zh-Hant": "已正式發單至佛山工廠",
    ja: "仏山工場へ送信済み",
  },
  previewBadge: {
    en: "Preview Only (Not sent to factory yet)",
    "zh-Hans": "仅预览（尚未发单至工厂）",
    "zh-Hant": "僅預覽（尚未發單至工廠）",
    ja: "プレビュー（未送信）",
  },
  openReply: {
    en: "Factory reply form",
    "zh-Hans": "工厂在线回价",
    "zh-Hant": "工廠網上回價",
    ja: "工場の返信フォーム",
  },
  copyLink: {
    en: "Copy reply link",
    "zh-Hans": "复制回价链接",
    "zh-Hant": "複製回價連結",
    ja: "返信リンクをコピー",
  },
  copyRfq: {
    en: "Copy RFQ",
    "zh-Hans": "复制询价单",
    "zh-Hant": "複製詢價單",
    ja: "コピー",
  },
  copied: {
    en: "Copied ✓",
    "zh-Hans": "已复制 ✓",
    "zh-Hant": "已複製 ✓",
    ja: "コピーしました ✓",
  },
  loginHint: {
    en: "Sign in to send official RFQs to Foshan factories.",
    "zh-Hans": "登录后即可正式发单至佛山工厂并追踪回价与排产进度。",
    "zh-Hant": "登入後即可正式發單至佛山工廠並追蹤回價與排產進度。",
    ja: "ログインすると仏山工場へ正式に見積依頼を送信できます。",
  },
} satisfies Record<string, Record<Lang, string>>;

export function ExportRfqSection({
  designId,
  origin,
  lang,
  items: initialItems,
  onRequireAuth,
}: {
  designId: string;
  origin: string;
  lang: Lang;
  items: ExportRfqItem[];
  onRequireAuth?: (retry: () => Promise<void>) => void;
}) {
  const { handleAuthRequired } = useAuth();
  const [items, setItems] = useState<ExportRfqItem[]>(initialItems);
  const [busyNo, setBusyNo] = useState<string | null>(null);
  const [error, setError] = useState("");
  const t = (k: keyof typeof L) => L[k][lang];

  async function issueRfq(rfqNo: string) {
    setBusyNo(rfqNo);
    setError("");
    try {
      const res = await fetch(`/api/designs/${encodeURIComponent(designId)}/rfq/issue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rfqNo }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data.code === "AUTH_REQUIRED") {
        if (onRequireAuth) {
          onRequireAuth(async () => {
            await issueRfq(rfqNo);
          });
          return;
        }
        handleAuthRequired(res, data, {
          actionLabel: t("issueBtn"),
          reason: t("loginHint"),
          onAuthed: async () => {
            await issueRfq(rfqNo);
          },
        });
        return;
      }
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
        return;
      }
      const issuedList = Array.isArray(data.issued)
        ? (data.issued as { no: string; replyPath: string; text: string }[])
        : [];
      setItems((prev) =>
        prev.map((item) => {
          const hit = issuedList.find((x) => x.no === item.no);
          return hit ? { ...item, replyPath: hit.replyPath, text: hit.text } : item;
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyNo(null);
    }
  }

  return (
    <>
      {error && (
        <p className="error no-print" role="alert">
          {error}
        </p>
      )}
      {items.map((r) => {
        const isIssued = Boolean(r.replyPath);
        const isMaterialRfq = r.factory === MATERIAL_FACTORY_NAME;
        const fullReplyUrl = r.replyPath ? `${origin}${r.replyPath}` : "";
        return (
          <div key={r.no} className="ex-rfq" data-testid={`export-rfq-${r.no}`}>
            <div className="ex-rfq-head">
              <div>
                <b>
                  {r.no} · {r.factory}（{r.city}）
                </b>{" "}
                {isMaterialRfq && (
                  <span className="chip no-print" data-testid="export-material-rfq-badge">
                    {lang === "en" ? "🧱 Foshan Material & Window Direct RFQ" : "🧱 硬装主材/拼花/门窗直采"}
                  </span>
                )}{" "}
                <span className={`chip no-print ${isIssued ? "ok" : "plain"}`}>
                  {isIssued ? t("issuedBadge") : t("previewBadge")}
                </span>
              </div>
              <span className="ex-actions">
                {isIssued && r.replyPath ? (
                  <>
                    <a
                      className="btn small-btn no-print"
                      href={r.replyPath}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`rfq-reply-link-${r.no}`}
                    >
                      {t("openReply")} ↗
                    </a>
                    <CopyButton text={fullReplyUrl} label={t("copyLink")} done={t("copied")} />
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn small-btn primary no-print"
                    disabled={busyNo !== null}
                    data-testid="issue-rfq-btn"
                    onClick={() => void issueRfq(r.no)}
                  >
                    {busyNo === r.no ? t("issuing") : t("issueBtn")}
                  </button>
                )}
                <CopyButton text={r.text} label={t("copyRfq")} done={t("copied")} />
              </span>
            </div>
            <pre>{r.text}</pre>
          </div>
        );
      })}
    </>
  );
}
