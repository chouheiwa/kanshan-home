"use client";

// 全站统一顶栏账号胶囊：挂载于 /、/h/[id]、/homes/new、/d/[id]、/e/[id]、/help。
// - 未登录：显示清晰的「登录保存」按钮（工作台内带“未登录 · 云端同步”轻提示）；
// - 临时评委账号（judge_*）：清晰标识「临时体验」徽章并提供前往知乎账号登录绑定并迁移当前方案的入口；
// - 已登录：显示用户名胶囊、工厂工作台入口（若是工厂成员）与退出按钮（退出后自动刷新页面数据）。
import { useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";

export function AccountMenu({
  compact = false,
  loginMode = "link",
  showSyncHint = false,
  onAfterLogout,
}: {
  compact?: boolean;
  loginMode?: "link" | "modal";
  showSyncHint?: boolean;
  onAfterLogout?: () => void | Promise<void>;
}) {
  const { user, isJudge, factory, loading, logout, openAuthModal } = useAuth();
  const [nextPath, setNextPath] = useState("/");
  const [busy, setBusy] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    try {
      setNextPath(`${window.location.pathname}${window.location.search}` || "/");
    } catch {
      setNextPath("/");
    }
  }, []);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.avatarUrl]);

  if (loading) return null;

  const loginHref = `/login?next=${encodeURIComponent(nextPath)}`;

  if (!user) {
    if (loginMode === "modal") {
      return (
        <button
          type="button"
          className={`btn-pill ghost small account-login-btn${compact ? " compact" : ""}`}
          data-testid="account-login-btn"
          title="登录以云端保存并跨设备同步方案"
          onClick={() =>
            openAuthModal({
              actionLabel: "知乎登录云端保存",
              reason: "使用知乎账号登录后，即可创建并云端同步你的专属房屋与 3D 方案，解锁完整 AI 设计与导出功能。",
            })
          }
        >
          <span className="account-sync-dot" aria-hidden="true" />
          <span>{showSyncHint ? "未登录 · 登录保存" : "登录保存"}</span>
        </button>
      );
    }
    return (
      <a
        className={`btn-pill ghost small kh-nav-login account-login-btn${compact ? " compact" : ""}`}
        href={loginHref}
        data-testid="account-login-btn"
      >
        <span>{showSyncHint ? "未登录 · 登录保存" : "登录保存"}</span>
      </a>
    );
  }

  const hasValidAvatar = Boolean(user.avatarUrl && /^https?:\/\//i.test(user.avatarUrl) && !avatarFailed);
  const labelText =
    user.authProvider === "zhihu" || !compact
      ? user.displayName || user.username
      : user.username;
  const labelTitle = user.headline
    ? `${user.displayName || user.username} · ${user.headline}`
    : user.displayName || user.username;

  return (
    <div className={`account-menu-wrap${compact ? " compact" : ""}`} data-testid="account-menu">
      {factory && !compact && (
        <a className="btn-pill ghost small kh-factory-pill" href="/factory" data-testid="account-factory-link">
          佛山工厂
        </a>
      )}
      <div className={`auth-pill${compact ? " compact" : ""}`}>
        {hasValidAvatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.avatarUrl}
            alt=""
            className="auth-avatar auth-avatar-img"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            data-testid="account-avatar-img"
          />
        ) : (
          <span className="auth-avatar" aria-hidden="true">
            {(user.displayName || user.username).slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="small account-user-label" title={labelTitle}>
          {labelText}
        </span>
        {isJudge && (
          <a
            href={loginHref}
            className="account-judge-badge"
            title="当前为临时体验会话，点击可前往知乎账号登录绑定并自动迁移当前方案"
            data-testid="account-judge-badge"
          >
            临时体验
          </a>
        )}
        <button
          type="button"
          className="auth-logout"
          disabled={busy}
          data-testid="account-logout-btn"
          onClick={async () => {
            setBusy(true);
            try {
              await logout({ onAfterLogout });
            } finally {
              setBusy(false);
            }
          }}
        >
          退出
        </button>
      </div>
    </div>
  );
}
