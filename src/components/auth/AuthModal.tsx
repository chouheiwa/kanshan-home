"use client";

// 轻量原位登录弹窗（2C 业主端严格仅支持知乎 OAuth 登录，彻底移除 2C 账号密码、注册表单与免密沙盒）：
// - 在工作台/导出页/新建页触发 L1/L2 拦截时原位弹出，绝不刷新丢失当前草稿与 DOM 状态；
// - 唯一 2C 主行动「知乎账号一键登录」（动态探测 /api/auth/zhihu/status，未配置时原位温和禁用提示，绝不跳离工作台）；
// - 底部提供轻量 2B 佛山合作工厂工作台登录直达链接（/login?tab=factory）。
import { useEffect, useState } from "react";
import type { AuthUser } from "@/lib/auth";
import { KanshanMascot } from "@/components/home/KanshanMascot";
import type { AuthModalOptions } from "./AuthProvider";

export function AuthModal({
  options,
  onClose,
}: {
  options: AuthModalOptions;
  onClose: () => void;
  onSuccess?: (payload: {
    user: AuthUser;
    claimedHomesCount?: number;
    homeId?: string;
    designId?: string;
  }) => void | Promise<void>;
}) {
  const [zhihuConfigured, setZhihuConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/zhihu/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { configured?: boolean; enabled?: boolean } | null) => {
        if (!live) return;
        setZhihuConfigured(Boolean(j && (j.configured === true || j.enabled === true)));
      })
      .catch(() => {
        if (live) setZhihuConfigured(false);
      });
    return () => {
      live = false;
    };
  }, []);

  const currentPath =
    typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";

  const isZhihuReady = zhihuConfigured === true;

  return (
    <div
      className="auth-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="auth-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        data-testid="auth-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-head">
          <div className="auth-modal-brand-row">
            <KanshanMascot variant="guide" action="greet" size={56} alt="刘看山 AI 家装顾问" className="auth-modal-mascot" />
            <div>
              <span className="auth-modal-eyebrow">
                {options.actionLabel ? `继续：${options.actionLabel}` : "看山家装 · 云端同步"}
              </span>
              <h2 id="auth-modal-title">使用知乎账号登录继续</h2>
            </div>
          </div>
          <button
            type="button"
            className="auth-modal-close"
            aria-label="关闭登录弹窗"
            data-testid="auth-modal-close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <p className="auth-modal-reason" data-testid="auth-modal-reason">
          {options.reason || "当前为未登录只读预览，请使用知乎账号登录后继续操作。"}
        </p>

        {/* 唯一 2C 登录方式：知乎账号一键登录（已配置时亮蓝 #0066FF 主按钮；未配置时清晰提示待配置凭证） */}
        <div className={`login-zhihu-block auth-modal-zhihu-box${isZhihuReady ? " is-ready" : " is-pending"}`}>
          {isZhihuReady ? (
            <a
              className="btn-pill large auth-modal-submit login-zhihu-primary"
              href={`/api/auth/zhihu/start?next=${encodeURIComponent(currentPath)}`}
              data-testid="auth-modal-zhihu"
              data-zhihu-configured="true"
            >
              <span className="zhihu-icon inverted" aria-hidden="true">知</span>
              <span>知乎账号一键登录</span>
            </a>
          ) : (
            <button
              type="button"
              className="btn-pill large auth-modal-submit login-zhihu-pending"
              disabled
              aria-disabled="true"
              data-testid="auth-modal-zhihu"
              data-zhihu-configured={zhihuConfigured === false ? "false" : "pending"}
            >
              <span className="zhihu-icon" aria-hidden="true">知</span>
              <span>知乎账号一键登录</span>
              <span className="login-zhihu-badge">待配置</span>
            </button>
          )}
          <span className="muted tiny login-zhihu-sub" data-testid="auth-modal-zhihu-hint">
            {isZhihuReady
              ? "知乎官方 OAuth 实名登录，云端同步你的专属房屋与 3D 方案。"
              : "知乎 OAuth 待配置官方凭证（ZHIHU_OAUTH_CLIENT_ID / SECRET）"}
          </span>
        </div>

        <div className="auth-modal-footer-actions auth-modal-factory-footer">
          <a
            className="auth-modal-factory-link"
            href="/login?tab=factory"
            data-testid="auth-modal-factory-link"
          >
            佛山合作工厂员工（2B）？前往工厂工作台登录 →
          </a>
        </div>
      </div>
    </div>
  );
}
