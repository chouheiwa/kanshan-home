"use client";

// 轻量原位登录弹窗（2C 业主端收敛为知乎 OAuth + 一键独立体验沙盒，彻底移除 2C 账号密码与注册表单）：
// - 在工作台/导出页/新建页触发 L1/L2 拦截时原位弹出，绝不刷新丢失当前草稿与 DOM 状态；
// - 首选「知乎账号一键登录」（动态探测 /api/auth/zhihu/status，未配置时原位温和禁用提示，绝不跳离工作台）；
// - 备用「⚡ 一键开启独立体验沙盒（免费解锁全部功能）」调用 POST /api/auth/judge-session 并自动认领匿名体验屋，原位续跑；
// - 底部提供轻量 2B 佛山合作工厂工作台登录直达链接（/login?tab=factory）。
import { useEffect, useState } from "react";
import type { AuthUser } from "@/lib/auth";
import { KanshanLogo } from "@/components/home/KanshanLogo";
import { KanshanMascot } from "@/components/home/KanshanMascot";
import type { AuthModalOptions } from "./AuthProvider";

export function AuthModal({
  options,
  onClose,
  onSuccess,
}: {
  options: AuthModalOptions;
  onClose: () => void;
  onSuccess: (payload: {
    user: AuthUser;
    claimedHomesCount?: number;
    homeId?: string;
    designId?: string;
  }) => void | Promise<void>;
}) {
  const [judgeBusy, setJudgeBusy] = useState(false);
  const [error, setError] = useState("");
  const [zhihuConfigured, setZhihuConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !judgeBusy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [judgeBusy, onClose]);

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

  async function handleJudgeSandbox() {
    setError("");
    setJudgeBusy(true);
    try {
      const res = await fetch("/api/auth/judge-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options.homeId ? { homeId: options.homeId } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        setError(typeof data.error === "string" ? data.error : "无法开启独立体验沙盒，请稍后重试。");
        return;
      }
      const judgeUser: AuthUser = {
        id: String(data.user.id),
        username: String(data.user.username),
        displayName: String(data.user.displayName ?? data.user.username),
        role: data.user.role === "admin" ? "admin" : "owner",
      };
      await onSuccess({
        user: judgeUser,
        claimedHomesCount: typeof data.claimedHomesCount === "number" ? data.claimedHomesCount : 0,
        homeId: typeof data.homeId === "string" ? data.homeId : undefined,
        designId: typeof data.designId === "string" ? data.designId : undefined,
      });
    } catch {
      setError("网络请求失败，请重试。");
    } finally {
      setJudgeBusy(false);
    }
  }

  const isZhihuReady = zhihuConfigured === true;

  return (
    <div
      className="auth-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!judgeBusy) onClose();
      }}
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
            <div className="auth-modal-mascot-lockup" aria-hidden="true">
              <KanshanLogo size={32} variant="badge" animated />
              <KanshanMascot variant="avatar" mood="wave" size={36} className="auth-modal-fox" />
            </div>
            <div>
              <span className="auth-modal-eyebrow">
                {options.actionLabel ? `继续：${options.actionLabel}` : "看山家装 · 云端同步"}
              </span>
              <h2 id="auth-modal-title">登录保存方案并继续</h2>
            </div>
          </div>
          <button
            type="button"
            className="auth-modal-close"
            aria-label="关闭登录弹窗"
            disabled={judgeBusy}
            data-testid="auth-modal-close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <p className="auth-modal-reason" data-testid="auth-modal-reason">
          {options.reason ||
            "登录后将自动认领当前浏览器的体验房屋并云端同步，你的设计进度不会丢失。"}
        </p>

        {/* 1. 知乎账号一键登录（已配置时亮蓝主按钮；未配置时温和禁用 + 原位提示，不跳离当前工作台） */}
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
              ? "知乎官方 OAuth 实名登录，自动认领当前方案并跨设备同步。"
              : "知乎 OAuth 待配置官方凭证，请点击下方一键独立沙盒继续体验"}
          </span>
        </div>

        {/* 2. ⚡ 一键开启独立体验沙盒（免费解锁全部功能）— 原位调用 judge-session 并续跑 onAuthed() */}
        <div className="login-judge-banner auth-modal-judge-box">
          <button
            type="button"
            className={`btn-pill ${isZhihuReady ? "ghost" : "primary"} large auth-modal-submit`}
            disabled={judgeBusy}
            data-testid="auth-modal-judge-btn"
            onClick={() => void handleJudgeSandbox()}
          >
            {judgeBusy ? "正在开启独立体验沙盒…" : "⚡ 一键开启独立体验沙盒（免费解锁全部功能）"}
          </button>
          <span className="muted tiny login-judge-hint">
            免密秒进 · 自动分配专属 judge_* 沙盒并保留你正在编辑的方案，多位评委并发互不干扰。
          </span>
        </div>

        {error && (
          <p className="login-alert error" role="alert" data-testid="auth-modal-error">
            {error}
          </p>
        )}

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
