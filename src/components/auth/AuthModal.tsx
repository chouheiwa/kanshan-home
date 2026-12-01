"use client";

// 轻量原位登录/注册弹窗：
// - 在工作台/导出页/新建页触发 L1/L2 拦截时弹出，绝不刷新丢失当前草稿与 DOM 状态；
// - 首推「评委一键隔离体验（独立沙盒，不串数据）」调用 POST /api/auth/judge-session 并自动认领匿名体验屋；
// - 支持账号密码登录/注册，知乎 OAuth 动态探测状态（未配置时置灰提示不跳离当前工作台）；
// - 生产环境隐藏共享 admin/123456 快捷填入，防止多评委误入同一共享账号串数据。
import { useEffect, useState, type FormEvent } from "react";
import type { AuthUser } from "@/lib/auth";
import type { AuthModalOptions } from "./AuthProvider";

const SHOW_DEV_DEMO_FILL = process.env.NODE_ENV !== "production";

export function AuthModal({
  options,
  onClose,
  onSuccess,
}: {
  options: AuthModalOptions;
  onClose: () => void;
  onSuccess: (payload: { user: AuthUser; claimedHomesCount?: number }) => void | Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "register">(options.initialMode ?? "login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [judgeBusy, setJudgeBusy] = useState(false);
  const [error, setError] = useState("");
  const [zhihuConfigured, setZhihuConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !judgeBusy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, judgeBusy, onClose]);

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
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        setError(typeof data.error === "string" ? data.error : "无法创建评委独立沙盒，请稍后重试。");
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
      });
    } catch {
      setError("网络请求失败，请重试。");
    } finally {
      setJudgeBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "register" && password !== confirmPass) {
      setError("两次输入的密码不一致。");
      return;
    }
    setBusy(true);
    try {
      const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, remember }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "登录失败，请检查账号或密码。");
        return;
      }
      await onSuccess({
        user: data.user as AuthUser,
        claimedHomesCount: typeof data.claimedHomesCount === "number" ? data.claimedHomesCount : 0,
      });
    } catch {
      setError("网络请求失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  function fillDemoOwner() {
    setMode("login");
    setUsername("admin");
    setPassword("123456");
    setError("");
  }

  const anyBusy = busy || judgeBusy;

  return (
    <div
      className="auth-modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!anyBusy) onClose();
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
          <div>
            <span className="auth-modal-eyebrow">
              {options.actionLabel ? `继续：${options.actionLabel}` : "看山家装 · 云端同步"}
            </span>
            <h2 id="auth-modal-title">
              {mode === "register" ? "免费注册并继续" : "登录保存方案并继续"}
            </h2>
          </div>
          <button
            type="button"
            className="auth-modal-close"
            aria-label="关闭登录弹窗"
            disabled={anyBusy}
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

        {/* 评委一键独立沙盒体验：零注册、零冲突、自动认领当前正在编辑的匿名房屋并原位续跑 */}
        <div
          className="auth-modal-judge-box"
          style={{
            background: "linear-gradient(135deg, rgba(14,165,233,0.08) 0%, rgba(16,185,129,0.08) 100%)",
            border: "1px solid rgba(14,165,233,0.28)",
            borderRadius: 12,
            padding: "10px 12px",
            marginBottom: 12,
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <button
            type="button"
            className="btn-pill primary large auth-modal-submit"
            disabled={anyBusy}
            data-testid="auth-modal-judge-btn"
            onClick={() => void handleJudgeSandbox()}
          >
            {judgeBusy ? "正在生成独立沙盒…" : "评委一键隔离体验（独立沙盒，不串数据）"}
          </button>
          <span className="muted tiny" style={{ lineHeight: 1.4 }}>
            自动分配专属 judge_* 临时沙盒并保留你正在编辑的方案，多位评委同时评测互不干扰。
          </span>
        </div>

        <div className="auth-modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            data-testid="auth-modal-tab-login"
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            账号密码登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            data-testid="auth-modal-tab-register"
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            快速注册新账号
          </button>
        </div>

        <form className="auth-modal-form" onSubmit={(e) => void handleSubmit(e)}>
          <input
            type="text"
            name="username"
            autoComplete="username"
            required
            maxLength={32}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="请输入账号 / 用户名（3–32 位）"
            aria-label="用户名"
            data-testid="auth-modal-username"
          />
          <input
            type="password"
            name="password"
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            required
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="请输入密码（6 位以上）"
            aria-label="密码"
            data-testid="auth-modal-password"
          />
          {mode === "register" && (
            <input
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              required
              maxLength={128}
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="请再次确认密码"
              aria-label="确认密码"
              data-testid="auth-modal-confirm"
            />
          )}

          <label className="auth-modal-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>记住登录状态（30 天免重登）</span>
          </label>

          {error && (
            <p className="login-alert error" role="alert" data-testid="auth-modal-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            className="btn-pill primary large auth-modal-submit"
            disabled={anyBusy}
            data-testid="auth-modal-submit"
          >
            {busy ? "正在处理…" : mode === "register" ? "注册并立即继续 →" : "登录并立即继续 →"}
          </button>
        </form>

        <div className="auth-modal-footer-actions">
          {SHOW_DEV_DEMO_FILL && mode === "login" && (
            <button
              type="button"
              className="login-demo-fill small"
              data-testid="auth-modal-demo-fill"
              onClick={fillDemoOwner}
            >
              本地开发快捷填入（admin / 123456）
            </button>
          )}
          <div className="auth-modal-secondary-row">
            {zhihuConfigured === true ? (
              <a
                className="btn-pill ghost small"
                href={`/api/auth/zhihu/start?next=${encodeURIComponent(currentPath)}`}
                data-testid="auth-modal-zhihu"
              >
                <span className="zhihu-icon" aria-hidden="true">知</span>
                <span>知乎登录</span>
              </a>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <button
                  type="button"
                  className="btn-pill ghost small"
                  disabled
                  aria-disabled="true"
                  data-testid="auth-modal-zhihu"
                  data-zhihu-configured="false"
                  style={{ opacity: 0.55, cursor: "not-allowed" }}
                >
                  <span className="zhihu-icon" aria-hidden="true">知</span>
                  <span>知乎登录（暂未开放）</span>
                </button>
                <span className="muted tiny" data-testid="auth-modal-zhihu-hint">
                  知乎 OAuth 暂未开放，请用一键评委体验或账号登录
                </span>
              </div>
            )}
            <a
              className="link-btn tiny"
              href={`/login?next=${encodeURIComponent(currentPath)}`}
            >
              完整登录页（含评委/工厂入口）→
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
