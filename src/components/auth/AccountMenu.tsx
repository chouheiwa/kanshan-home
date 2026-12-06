"use client";

// 全站统一顶栏账号胶囊：挂载于 /、/h/[id]、/homes/new、/d/[id]、/e/[id]、/help、/s/[token]。
// - 完整支持四语国际化（zh-Hans / zh-Hant / en / ja）；
// - 未登录：显示清晰的「登录保存」按钮（工作台内带“未登录 · 登录保存”轻提示）；
// - 临时评委账号（judge_*）：清晰标识「临时体验」徽章并提供前往知乎账号登录绑定并迁移当前方案的入口；
// - 已登录：显示用户名胶囊、工厂工作台入口（若是工厂成员）与退出按钮。
import { useEffect, useState } from "react";
import { useLangValue } from "@/components/home/langContext";
import { authCopy } from "@/lib/authI18n";
import { redirectAfterPrivateLogout } from "@/lib/authSync";
import type { Lang } from "@/lib/home/types";
import { useAuth } from "./AuthProvider";

export function AccountMenu({
  compact = false,
  loginMode = "link",
  showSyncHint = false,
  lang: langOverride,
  privateRoute = false,
  onAfterLogout,
}: {
  compact?: boolean;
  loginMode?: "link" | "modal";
  showSyncHint?: boolean;
  lang?: Lang;
  /** True on private auth-gated pages (/d/[id], private /h/[id], /homes/new): clears DOM & replaces location to /login on logout (and on cross-tab logout). */
  privateRoute?: boolean;
  onAfterLogout?: () => void | Promise<void>;
}) {
  const { user, isJudge, factory, loading, logout, openAuthModal, registerProtectedRoute } = useAuth();
  const [clientLang] = useLangValue();
  const lang = langOverride ?? clientLang;
  const [nextPath, setNextPath] = useState("/");
  const [busy, setBusy] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    return registerProtectedRoute(privateRoute);
  }, [privateRoute, registerProtectedRoute]);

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
  const loginText = showSyncHint ? authCopy("guestLoginSave", lang) : authCopy("loginSave", lang);
  const loginShortText = showSyncHint ? authCopy("loginSaveShort", lang) : authCopy("loginSaveShort", lang);

  if (!user) {
    if (loginMode === "modal") {
      return (
        <button
          type="button"
          className={`btn-pill ghost small account-login-btn${compact ? " compact" : ""}`}
          data-testid="account-login-btn"
          title={authCopy("loginSaveTitle", lang)}
          onClick={() =>
            openAuthModal({
              intent: "general",
              actionLabel: authCopy("loginSaveAction", lang),
              reason: authCopy("loginSaveReason", lang),
            })
          }
        >
          <span className="account-sync-dot" aria-hidden="true" />
          <span className="account-login-full">{loginText}</span>
          <span className="account-login-short" aria-hidden="true">{loginShortText}</span>
        </button>
      );
    }
    return (
      <a
        className={`btn-pill ghost small kh-nav-login account-login-btn${compact ? " compact" : ""}`}
        href={loginHref}
        data-testid="account-login-btn"
      >
        <span className="account-login-full">{loginText}</span>
        <span className="account-login-short" aria-hidden="true">{loginShortText}</span>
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
          {authCopy("factoryPortalPill", lang)}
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
            title={authCopy("judgeBadgeTitle", lang)}
            data-testid="account-judge-badge"
          >
            {authCopy("judgeBadge", lang)}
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
              const afterLogout =
                onAfterLogout ??
                (privateRoute
                  ? () => {
                      redirectAfterPrivateLogout(window.location.pathname);
                    }
                  : undefined);
              await logout({ onAfterLogout: afterLogout });
            } finally {
              setBusy(false);
            }
          }}
        >
          {authCopy("logout", lang)}
        </button>
      </div>
    </div>
  );
}
