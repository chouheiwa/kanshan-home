// Shared 4-language dictionary & pure helpers for Auth UI (AccountMenu, AuthModal, AuthProvider, LoginPage).
import type { Lang } from "@/lib/home/types";

export const AUTH_UI_COPY = {
  // AccountMenu
  loginSave: {
    en: "Sign in · Free 3D Plan",
    "zh-Hans": "登录 · 免费做我家 3D 方案",
    "zh-Hant": "登入 · 免費做我家 3D 方案",
    ja: "ログイン・無料3D設計",
  },
  loginSaveShort: {
    en: "Free 3D · Sign in",
    "zh-Hans": "免费设计 · 登录",
    "zh-Hant": "免費設計 · 登入",
    ja: "無料設計・ログイン",
  },
  guestLoginSave: {
    en: "Guest · Sign in",
    "zh-Hans": "未登录 · 登录保存",
    "zh-Hant": "未登入 · 登入儲存",
    ja: "未ログイン · 保存",
  },
  loginSaveTitle: {
    en: "Sign in to save & sync your 3D plans across devices",
    "zh-Hans": "登录以云端保存并跨设备同步方案",
    "zh-Hant": "登入以雲端儲存並跨裝置同步方案",
    ja: "ログインして3Dプランをクラウド保存・同期",
  },
  loginSaveAction: {
    en: "Sign in with Zhihu to cloud-sync",
    "zh-Hans": "知乎登录云端保存",
    "zh-Hant": "知乎登入雲端儲存",
    ja: "知乎ログインでクラウド保存",
  },
  loginSaveReason: {
    en: "Sign in with your Zhihu account to create and cloud-sync your homes, 3D plans, AI design, and CAD exports.",
    "zh-Hans": "使用知乎账号登录后，即可创建并云端同步你的专属房屋与 3D 方案，解锁完整 AI 设计与导出功能。",
    "zh-Hant": "使用知乎帳號登入後，即可建立並雲端同步你的專屬房屋與 3D 方案，解鎖完整 AI 設計與匯出功能。",
    ja: "知乎アカウントでログインすると、住まい・3Dプランのクラウド同期、AI設計、施工図出力が利用できます。",
  },
  factoryPortalPill: {
    en: "Factory",
    "zh-Hans": "佛山工厂",
    "zh-Hant": "佛山工廠",
    ja: "仏山工場",
  },
  judgeBadge: {
    en: "Temp Demo",
    "zh-Hans": "临时体验",
    "zh-Hant": "臨時體驗",
    ja: "一時体験",
  },
  judgeBadgeTitle: {
    en: "Temporary trial session. Click to bind a Zhihu account and migrate your current plans.",
    "zh-Hans": "当前为临时体验会话，点击可前往知乎账号登录绑定并自动迁移当前方案",
    "zh-Hant": "目前為臨時體驗工作階段，點擊可前往知乎帳號登入綁定並自動遷移目前方案",
    ja: "一時的な体験セッションです。クリックして知乎アカウントに連携しプランを移行できます。",
  },
  logout: {
    en: "Log out",
    "zh-Hans": "退出",
    "zh-Hant": "登出",
    ja: "ログアウト",
  },

  // AuthModal
  mascotAlt: {
    en: "Kanshan AI Home Advisor",
    "zh-Hans": "刘看山 AI 家装顾问",
    "zh-Hant": "劉看山 AI 家裝顧問",
    ja: "劉看山 AI 住まいアドバイザー",
  },
  modalEyebrowDefault: {
    en: "Kanshan Home · AI 3D Interior Design & Foshan Direct",
    "zh-Hans": "看山家装：AI 3D全屋设计与佛山直采",
    "zh-Hant": "看山家裝：AI 3D全屋設計與佛山直採",
    ja: "看山ホーム：AI 3D全室設計＆仏山工場直採",
  },
  modalEyebrowContinue: {
    en: "Continue: {action}",
    "zh-Hans": "继续：{action}",
    "zh-Hant": "繼續：{action}",
    ja: "続行：{action}",
  },
  modalTitle: {
    en: "Sign in with Zhihu to continue",
    "zh-Hans": "使用知乎账号登录继续",
    "zh-Hant": "使用知乎帳號登入繼續",
    ja: "知乎アカウントでログインして続行",
  },
  modalCloseLabel: {
    en: "Close sign-in dialog",
    "zh-Hans": "关闭登录弹窗",
    "zh-Hant": "關閉登入彈窗",
    ja: "ログインダイアログを閉じる",
  },
  modalDefaultReason: {
    en: "You are viewing in read-only guest mode. Sign in with your Zhihu account to continue.",
    "zh-Hans": "当前为未登录只读预览，请使用知乎账号登录后继续操作。",
    "zh-Hant": "目前為未登入唯讀預覽，請使用知乎帳號登入後繼續操作。",
    ja: "現在は閲覧専用ゲストモードです。続行するには知乎アカウントでログインしてください。",
  },
  zhihuPrimaryBtn: {
    en: "Sign in with Zhihu",
    "zh-Hans": "知乎账号一键登录",
    "zh-Hant": "知乎帳號一鍵登入",
    ja: "知乎アカウントでログイン",
  },
  zhihuPendingBadge: {
    en: "Unavailable",
    "zh-Hans": "暂未开放",
    "zh-Hant": "暫未開放",
    ja: "準備中",
  },
  zhihuReadyHint: {
    en: "Official Zhihu OAuth real-name sign-in · Cloud sync for your homes and 3D plans.",
    "zh-Hans": "知乎官方 OAuth 实名登录，云端同步你的专属房屋与 3D 方案。",
    "zh-Hant": "知乎官方 OAuth 實名登入，雲端同步你的專屬房屋與 3D 方案。",
    ja: "知乎公式 OAuth 実名ログインで住まいと3Dプランをクラウド同期します。",
  },
  zhihuUnavailableHint: {
    en: "Zhihu sign-in is not enabled yet. You can continue exploring the official 3D demo in read-only mode.",
    "zh-Hans": "知乎登录暂未开放，可先只读体验 3D 示范屋。",
    "zh-Hant": "知乎登入暫未開放，可先唯讀體驗 3D 示範屋。",
    ja: "知乎ログインは現在準備中です。公式3Dモデルルームは閲覧専用で体験できます。",
  },
  zhihuDevMissingPrefix: {
    en: "Dev diagnostic — missing env:",
    "zh-Hans": "开发诊断 · 缺失环境变量：",
    "zh-Hant": "開發診斷 · 缺少環境變數：",
    ja: "開発診断 · 未設定の環境変数：",
  },
  modalFactoryLink: {
    en: "Foshan partner factory staff (2B)? Sign in to Factory Portal →",
    "zh-Hans": "佛山合作工厂员工（2B）？前往工厂工作台登录 →",
    "zh-Hant": "佛山合作工廠員工（2B）？前往工廠工作台登入 →",
    ja: "仏山提携工場スタッフ（2B）？工場ポータルへログイン →",
  },

  // AuthProvider Toasts
  claimedToast: {
    en: "Synced {n} previously previewed home plan(s) to your account.",
    "zh-Hans": "已自动将你此前体验的 {n} 套房屋方案同步至当前账号。",
    "zh-Hant": "已自動將你先前體驗的 {n} 套房屋方案同步至目前帳號。",
    ja: "以前体験した {n} 件の住まいプランを現在のアカウントに同期しました。",
  },
  resumedIntentToast: {
    en: "Signed in — you can continue: {action}",
    "zh-Hans": "已登录，你可以继续：{action}",
    "zh-Hant": "已登入，你可以繼續：{action}",
    ja: "ログイン完了 — 続行できます：{action}",
  },
  resumedDraftToast: {
    en: "Signed in and restored your AI prompt draft.",
    "zh-Hans": "已登录，并为你恢复了此前的 AI 输入草稿。",
    "zh-Hant": "已登入，並為你恢復了先前的 AI 輸入草稿。",
    ja: "ログイン完了。入力中の AI プロンプト下書きを復元しました。",
  },
  factoryNeedsZhihuReason: {
    en: "You are signed in with a Foshan partner factory (2B) account. To create or edit homeowner (2C) 3D designs, please switch to a Zhihu account.",
    "zh-Hans": "当前已登录佛山合作工厂账号，如需体验 C 端业主设计请切换使用知乎账号登录。",
    "zh-Hant": "目前已登入佛山合作工廠帳號，如需體驗 C 端業主設計請切換使用知乎帳號登入。",
    ja: "現在は仏山提携工場（2B）アカウントでログイン中です。オーナー（2C）設計を利用するには知乎アカウントへ切り替えてください。",
  },
} as const;

export type AuthUiCopyKey = keyof typeof AUTH_UI_COPY;

export function authCopy(key: AuthUiCopyKey, lang: Lang, vars?: Record<string, string | number>): string {
  let out: string = AUTH_UI_COPY[key][lang] ?? AUTH_UI_COPY[key]["zh-Hans"];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

/** Structured error codes returned by /api/auth/login and /api/factory/auth/register */
export const AUTH_API_ERROR_COPY: Record<string, Record<Lang, string>> = {
  INVALID_REQUEST: {
    en: "Invalid request payload. Please try again.",
    "zh-Hans": "请求格式无效，请重试。",
    "zh-Hant": "請求格式無效，請重試。",
    ja: "リクエスト形式が無効です。再度お試しください。",
  },
  MISSING_CREDENTIALS: {
    en: "Please enter both your username and password.",
    "zh-Hans": "请输入账号和密码。",
    "zh-Hant": "請輸入帳號和密碼。",
    ja: "ユーザー名とパスワードを入力してください。",
  },
  INVALID_CREDENTIALS: {
    en: "Invalid username or password.",
    "zh-Hans": "账号或密码错误，请重新输入。",
    "zh-Hant": "帳號或密碼錯誤，請重新輸入。",
    ja: "ユーザー名またはパスワードが正しくありません。",
  },
  OWNER_PASSWORD_LOGIN_DISABLED: {
    en: "Homeowners must sign in with Zhihu OAuth. Password login is restricted to Foshan partner factories (2B).",
    "zh-Hans": "业主端请使用知乎账号登录；账号密码登录仅限佛山合作工厂（2B）。",
    "zh-Hant": "業主端請使用知乎帳號登入；帳號密碼登入僅限佛山合作工廠（2B）。",
    ja: "オーナーは知乎 OAuth でログインしてください。パスワードログインは仏山提携工場（2B）専用です。",
  },
  FACTORY_ONLY_LOGIN: {
    en: "Password login is restricted to Foshan partner factories (2B). Homeowners please use Zhihu OAuth.",
    "zh-Hans": "账号密码登录仅限佛山合作工厂（2B）；业主端请使用知乎账号登录。",
    "zh-Hant": "帳號密碼登入僅限佛山合作工廠（2B）；業主端請使用知乎帳號登入。",
    ja: "パスワードログインは仏山提携工場（2B）専用です。オーナーは知乎 OAuth でログインしてください。",
  },
  FACTORY_ACCOUNT_CANNOT_ACCESS_OWNER_API: {
    en: "Foshan partner factory (2B) accounts cannot access homeowner (2C) APIs. Please switch to a Zhihu account.",
    "zh-Hans": "当前已登录佛山合作工厂账号，如需体验 C 端业主设计请切换使用知乎账号登录。",
    "zh-Hant": "目前已登入佛山合作工廠帳號，如需體驗 C 端業主設計請切換使用知乎帳號登入。",
    ja: "仏山提携工場（2B）アカウントではオーナー（2C）機能を利用できません。知乎アカウントへ切り替えてください。",
  },
  FACTORY_REQUIRED: {
    en: "This account is not linked to an active Foshan factory. Please use a factory account or register your factory.",
    "zh-Hans": "该账号未绑定合作工厂，请使用工厂账号登录或切换至「新厂入驻注册」。",
    "zh-Hant": "該帳號未綁定合作工廠，請使用工廠帳號登入或切換至「新廠入駐註冊」。",
    ja: "このアカウントは工場に紐付いていません。工場アカウントでログインしてください。",
  },
  FACTORY_NAME_INVALID: {
    en: "Factory name must be between 2 and 60 characters.",
    "zh-Hans": "工厂名称需为 2–60 个字符。",
    "zh-Hant": "工廠名稱需為 2–60 個字元。",
    ja: "工場名は2〜60文字で入力してください。",
  },
  USERNAME_INVALID: {
    en: "Admin username must be 3–32 characters (letters, digits, underscore, hyphen, or CJK).",
    "zh-Hans": "管理员账号需为 3–32 位字母、数字、下划线、横线或中文。",
    "zh-Hant": "管理員帳號需為 3–32 位字母、數字、底線、橫線或中文。",
    ja: "管理者IDは3〜32文字で入力してください。",
  },
  PASSWORD_INVALID: {
    en: "Password must be between 6 and 128 characters.",
    "zh-Hans": "密码长度需为 6–128 位。",
    "zh-Hant": "密碼長度需為 6–128 位。",
    ja: "パスワードは6〜128文字で入力してください。",
  },
  USERNAME_TAKEN: {
    en: "This admin username is already taken. Please choose another.",
    "zh-Hans": "该管理员账号已被注册，请更换用户名。",
    "zh-Hant": "該管理員帳號已被註冊，請更換使用者名稱。",
    ja: "この管理者IDは既に使用されています。別のIDをお試しください。",
  },
};

export function localizeAuthApiError(
  code: string | undefined | null,
  fallbackServerMessage: string | undefined | null,
  lang: Lang,
  genericFallback: string,
): string {
  if (code && AUTH_API_ERROR_COPY[code]) {
    return AUTH_API_ERROR_COPY[code][lang];
  }
  if (fallbackServerMessage && fallbackServerMessage.trim()) {
    return fallbackServerMessage;
  }
  return genericFallback;
}

export type LoginNoticeKind =
  | "none"
  | "zhihu_unconfigured"
  | "zhihu_account_unverified"
  | "zhihu_invalid_state"
  | "zhihu_access_denied"
  | "zhihu_error"
  | "session_expired"
  | "auth_required"
  | "private"
  | "factory_needs_zhihu"
  | "generic_error";

export type ResolvedLoginNotice = {
  kind: LoginNoticeKind;
  severity: "info" | "error";
  isZhihuOAuth: boolean;
};

/**
 * Pure decoupled resolver for /login query parameters (`zhihu_oauth`, `error`, `reason`).
 * Ensures arbitrary `?error=<unknown>` NEVER blames Zhihu OAuth real-name verification.
 */
export function resolveLoginNotice(params: {
  zhihuOAuth?: string | null;
  errorParam?: string | null;
  reason?: string | null;
}): ResolvedLoginNotice {
  const zo = (params.zhihuOAuth ?? "").trim().toLowerCase();
  const err = (params.errorParam ?? "").trim().toLowerCase();
  const reason = (params.reason ?? "").trim().toLowerCase();

  // 1. Explicit Zhihu OAuth callback status takes priority only when zhihu_oauth is set
  if (zo === "unconfigured") {
    return { kind: "zhihu_unconfigured", severity: "info", isZhihuOAuth: true };
  }
  if (zo) {
    if (reason === "account_unverified") {
      return { kind: "zhihu_account_unverified", severity: "error", isZhihuOAuth: true };
    }
    if (reason === "invalid_state" || reason === "state_invalid") {
      return { kind: "zhihu_invalid_state", severity: "error", isZhihuOAuth: true };
    }
    if (reason === "access_denied") {
      return { kind: "zhihu_access_denied", severity: "info", isZhihuOAuth: true };
    }
    return { kind: "zhihu_error", severity: "error", isZhihuOAuth: true };
  }

  // 2. Generic ?error= query param mapped explicitly; unknown values fall back to neutral prompt
  if (err) {
    if (err === "session_expired") {
      return { kind: "session_expired", severity: "info", isZhihuOAuth: false };
    }
    if (err === "auth_required") {
      return { kind: "auth_required", severity: "info", isZhihuOAuth: false };
    }
    if (err === "private") {
      return { kind: "private", severity: "info", isZhihuOAuth: false };
    }
    if (err === "factory_needs_zhihu") {
      return { kind: "factory_needs_zhihu", severity: "info", isZhihuOAuth: false };
    }
    if (err === "account_unverified") {
      return { kind: "zhihu_account_unverified", severity: "error", isZhihuOAuth: true };
    }
    if (err === "invalid_state" || err === "state_invalid") {
      return { kind: "zhihu_invalid_state", severity: "error", isZhihuOAuth: true };
    }
    if (err === "access_denied") {
      return { kind: "zhihu_access_denied", severity: "info", isZhihuOAuth: true };
    }
    return { kind: "generic_error", severity: "info", isZhihuOAuth: false };
  }

  // 3. Redirect ?reason= param (independent of Zhihu OAuth)
  if (reason === "private") {
    return { kind: "private", severity: "info", isZhihuOAuth: false };
  }
  if (reason === "auth_required") {
    return { kind: "auth_required", severity: "info", isZhihuOAuth: false };
  }
  if (reason === "session_expired") {
    return { kind: "session_expired", severity: "info", isZhihuOAuth: false };
  }
  if (reason === "factory_needs_zhihu") {
    return { kind: "factory_needs_zhihu", severity: "info", isZhihuOAuth: false };
  }

  return { kind: "none", severity: "info", isZhihuOAuth: false };
}
