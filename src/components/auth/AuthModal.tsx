"use client";

// 场景化知乎一键登录弹窗（2C 业主端严格仅支持知乎 OAuth 登录，无 2C 账号密码、注册表单或免密沙盒）：
// - 支持按场景 intent（ai_render / ai_chat / create_home / kids_room / fengshui / style_swap / general）呈现价值导向标题与 3 枚低摩擦信任徽章；
// - 自动识别微信内置浏览器（MicroMessenger）并在按钮下方给出友好授权提示；
// - 跳转知乎 OAuth 前通过 sessionStorage（5 分钟 TTL）保存当前待续跑意图与 AI 输入草稿，回调返回原页后自动恢复；
// - 动态探测 /api/auth/zhihu/status，未配置时向终端用户展示友好只读体验提示，非生产环境可选展示真实 missingEnv；
// - 底部提供轻量 2B 佛山合作工厂工作台登录直达链接（/login?tab=factory）。
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { KanshanLogo } from "@/components/home/KanshanLogo";
import { KanshanMascot } from "@/components/home/KanshanMascot";
import { useLangValue } from "@/components/home/langContext";
import {
  AUTH_TRUST_BADGES,
  WECHAT_OAUTH_TIP,
  isWeChatBrowser,
  resolveAuthScenario,
} from "@/lib/authGrowth";
import { authCopy } from "@/lib/authI18n";
import { saveAuthIntent } from "@/lib/authIntent";
import type { Lang } from "@/lib/home/types";
import type { AuthModalOptions } from "./AuthProvider";

const IS_DEV_ENV = process.env.NODE_ENV !== "production";

const MODAL_COPY: Record<
  "zhihuBtn" | "factoryLink",
  Record<Lang, string>
> = {
  zhihuBtn: {
    en: "Sign in with Zhihu",
    "zh-Hans": "知乎账号一键登录",
    "zh-Hant": "知乎帳號一鍵登入",
    ja: "知乎アカウントでログイン",
  },
  factoryLink: {
    en: "Foshan partner factory staff (2B)? Sign in to Factory Portal →",
    "zh-Hans": "佛山合作工厂员工（2B）？前往工厂工作台登录 →",
    "zh-Hant": "佛山合作工廠員工（2B）？前往工廠工作台登入 →",
    ja: "仏山提携工場スタッフ（2B）？工場ポータルへログイン →",
  },
};

export function AuthModal({
  options,
  onClose,
}: {
  options: AuthModalOptions;
  onClose: () => void;
}) {
  const [lang] = useLangValue();
  const [zhihuConfigured, setZhihuConfigured] = useState<boolean | null>(null);
  const [missingEnv, setMissingEnv] = useState<string[]>([]);
  const [inWeChat, setInWeChat] = useState(false);

  useEffect(() => {
    setInWeChat(isWeChatBrowser());
  }, []);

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
      .then((j: { configured?: boolean; enabled?: boolean; missingEnv?: unknown } | null) => {
        if (!live) return;
        setZhihuConfigured(Boolean(j && (j.configured === true || j.enabled === true)));
        setMissingEnv(
          Array.isArray(j?.missingEnv)
            ? j.missingEnv.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            : [],
        );
      })
      .catch(() => {
        if (live) {
          setZhihuConfigured(false);
          setMissingEnv([]);
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const currentPath =
    typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";
  const targetNextPath =
    options.nextPath && options.nextPath.startsWith("/") && !options.nextPath.startsWith("//")
      ? options.nextPath
      : currentPath;

  const scenario = resolveAuthScenario(options.intent);
  const isZhihuReady = zhihuConfigured === true;
  const zhihuClickGuardRef = useRef(0);

  const handleZhihuStartClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const now = Date.now();
    if (now - zhihuClickGuardRef.current < 3000) {
      e.preventDefault();
      return;
    }
    zhihuClickGuardRef.current = now;
    saveAuthIntent({
      actionLabel: options.actionLabel,
      path: targetNextPath,
      intent: options.intent ?? scenario.scenario,
      draftText: options.draftText,
      homeId: options.homeId,
    });
  };

  const eyebrowText = options.actionLabel
    ? authCopy("modalEyebrowContinue", lang, { action: options.actionLabel })
    : scenario.badge[lang];

  return (
    <div
      className="auth-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="auth-modal-card auth-modal-contextual"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        data-testid="auth-modal"
        data-auth-intent={scenario.scenario}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="auth-modal-head">
          <div className="auth-modal-brand-row">
            <KanshanMascot
              variant="guide"
              action="greet"
              size={58}
              alt={authCopy("mascotAlt", lang)}
              className="auth-modal-mascot"
            />
            <div className="auth-modal-title-group">
              <span className="auth-modal-eyebrow auth-modal-scenario-pill" data-testid="auth-modal-scenario-badge">
                <KanshanLogo size={15} variant="badge" />
                <span>{eyebrowText}</span>
              </span>
              <h2 id="auth-modal-title" data-testid="auth-modal-title">
                {scenario.title[lang]}
              </h2>
            </div>
          </div>
          <button
            type="button"
            className="auth-modal-close"
            aria-label={authCopy("modalCloseLabel", lang)}
            data-testid="auth-modal-close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <p className="auth-modal-reason" data-testid="auth-modal-reason">
          {options.reason || scenario.subtitle[lang]}
        </p>

        {/* 3 Low-Friction Trust Badges */}
        <ul className="auth-modal-trust-badges" data-testid="auth-modal-trust-badges">
          {AUTH_TRUST_BADGES.map((b) => (
            <li key={b.id} className="auth-modal-trust-chip">
              <span aria-hidden="true">{b.icon}</span>
              <span>{b.label[lang]}</span>
            </li>
          ))}
        </ul>

        {/* 唯一 2C 登录方式：知乎账号一键登录（高质感知乎蓝渐变主按钮；未配置时友好提示只读体验） */}
        <div className={`login-zhihu-block auth-modal-zhihu-box${isZhihuReady ? " is-ready" : " is-pending"}`}>
          {isZhihuReady ? (
            <a
              className="btn-pill large auth-modal-submit login-zhihu-primary auth-modal-zhihu-gradient"
              href={`/api/auth/zhihu/start?next=${encodeURIComponent(targetNextPath)}`}
              rel="nofollow"
              data-testid="auth-modal-zhihu"
              data-zhihu-configured="true"
              onClick={handleZhihuStartClick}
            >
              <span className="zhihu-icon inverted" aria-hidden="true">知</span>
              <span>{MODAL_COPY.zhihuBtn[lang]}</span>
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
              <span>{MODAL_COPY.zhihuBtn[lang]}</span>
              <span className="login-zhihu-badge">{authCopy("zhihuPendingBadge", lang)}</span>
            </button>
          )}
          {inWeChat && (
            <p className="wechat-oauth-tip" data-testid="wechat-oauth-tip" role="note">
              <span aria-hidden="true">💬</span>
              <span>{WECHAT_OAUTH_TIP[lang]}</span>
            </p>
          )}
          <span className="muted tiny login-zhihu-sub" data-testid="auth-modal-zhihu-hint">
            {isZhihuReady
              ? authCopy("zhihuReadyHint", lang)
              : authCopy("zhihuUnavailableHint", lang)}
          </span>
          {!isZhihuReady && IS_DEV_ENV && missingEnv.length > 0 && (
            <span className="muted tiny login-zhihu-dev-diag" data-testid="auth-modal-zhihu-dev-missing">
              {authCopy("zhihuDevMissingPrefix", lang)} <code>{missingEnv.join(", ")}</code>
            </span>
          )}
        </div>

        <div className="auth-modal-footer-actions auth-modal-factory-footer">
          <a
            className="auth-modal-factory-link"
            href="/login?tab=factory"
            data-testid="auth-modal-factory-link"
          >
            {MODAL_COPY.factoryLink[lang]}
          </a>
        </div>
      </div>
    </div>
  );
}
